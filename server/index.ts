import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import { Pool } from "pg";

// Серверный симулятор (tsx loader нужен для импорта .ts файлов)
import { isProgressSafe, getOfflineIncome, maxGains, campaignLevelGrant, sanitizeRaid, auditProgress, saveWindowSec } from "./state-simulator.ts";
import { clientIpOf } from "./client-ip.ts";
import { checkMessage, checkGuildName, hasBadWords, hasLink } from "./text-filter.ts";
import { transactSkillEnhancement } from "./skill-enhancement.ts";
import { tournamentState, registerGuild, closeRegistration, fightDuel, guildLevel as tournamentGuildLevel, ensurePhase } from "./tournament.ts";
import {
  isModerator, roleOf, isProtected, listReports, resolveReport, listBans, listModerators,
  dmThreads, dmMessages, dmInsert, dmDelete, dmForReport, playerExists,
} from "./moderation.ts";
import { OFFLINE_CAP_SEC, OFFLINE_MIN_SEC } from "../src/game/data.ts";
import { nextGuildGoal } from "../src/game/guildGoalRules.ts";
import { readBuildInfo } from "../tools/build-info.mjs";

// Оттиск того, что реально крутится под PM2: по нему с телефона видно, долетел
// деплой до сервера или игрок всё ещё играет на прошлой сборке.
const BUILD = readBuildInfo();
const STARTED_AT = Date.now();

// Load .env into process.env so the server does not depend on pm2/process manager env_file.
try {
  const envPath = new URL("./.env", import.meta.url);
  for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch { /* .env optional */ }

const port = Number(process.env.PORT || 3001);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  query_timeout: 10000,
  statement_timeout: 10000,
  max: 10,
});
// Без слушателя 'error' на Pool обрыв idle-соединения с БД роняет весь процесс.
// Логируем и продолжаем — сервер останется живым, новые запросы переподключат пул.
pool.on("error", (err) => console.error("[pool] connection error:", err.message));
const allowedOrigins = (process.env.CORS_ORIGIN || "").split(",").filter(Boolean).map(s => s.trim());
const ALLOWED_ORIGINS = allowedOrigins.length > 0 ? allowedOrigins : ["https://vk.ru", "https://nolik305.github.io", "https://195.208.93.20.nip.io"];
const rateBuckets = new Map();
// За nginx адрес клиента приходит в X-Forwarded-For/X-Real-IP: если считать по
// remoteAddress, все игроки делят одну корзину (адрес прокси) и вместе упираются
// в лимит. TRUST_PROXY=0 отключает доверие заголовкам (например, при прямом
// доступе к порту без прокси — иначе клиент подделает себе лимит).
const TRUST_PROXY = (process.env.TRUST_PROXY || "1") !== "0";
function clientIp(req): string {
  return clientIpOf(req.headers, req.socket.remoteAddress, TRUST_PROXY);
}
const lastDuelAt = new Map(); // vk_user_id -> timestamp последнего отчёта дуэли (анти-фарм MMR)
const DUEL_MIN_INTERVAL_MS = 10_000;
/*---- Билеты дуэлей ----
   Без них /api/duel/result принимает голое «я победил» от любого клиента: MMR,
   место в таблице и суточные награды за ранг рисовались из воздуха, а пару
   «id соперника + win» можно было крутить хоть против первого попавшегося
   аккаунта. Билет выдаётся на выдаче противника, живёт 5 минут и гасится после
   использования. Хранится в памяти: после рестарта клиент просто берёт нового
   соперника — это дешевле, чем таблица ради защиты, которая нужна раз в сутки. */
const duelTickets = new Map(); // token -> { userId, opponentId, expiresAt }
const DUEL_TICKET_TTL_MS = 5 * 60_000;
const DUEL_DAILY_LIMIT = 40;
const duelDaily = new Map(); // userId -> { day, count }

function duelSecret(): string | null {
  return process.env.DUEL_TICKET_SECRET || process.env.VK_APP_SECRET || null;
}

function signDuelPayload(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

function issueDuelTicket(userId: number, opponentId: number): string | null {
  const secret = duelSecret();
  if (!secret) return null;
  const now = Date.now();
  if (duelTickets.size > 5000) {
    for (const [token, t] of duelTickets) { if ((t as { expiresAt: number }).expiresAt < now) duelTickets.delete(token); }
  }
  const payload = Buffer.from(`${userId}|${opponentId}|${now}|${crypto.randomBytes(8).toString("hex")}`).toString("base64url");
  const token = `${payload}.${signDuelPayload(payload, secret)}`;
  duelTickets.set(token, { userId, opponentId, expiresAt: now + DUEL_TICKET_TTL_MS });
  return token;
}

/** Возвращает причину отказа либо null, если билет genuine, свежий и ещё не погашен. */
function consumeDuelTicket(token: unknown, userId: number, opponentId: number): string | null {
  const secret = duelSecret();
  if (!secret) return "duel_tickets_disabled";
  if (typeof token !== "string" || !token.includes(".")) return "missing_duel_ticket";
  const [payload, sig] = token.split(".");
  const expected = signDuelPayload(payload, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return "bad_duel_ticket";
  let body: string;
  try { body = Buffer.from(payload, "base64url").toString("utf8"); } catch { return "bad_duel_ticket"; }
  const [owner, foe, issuedAt] = body.split("|");
  if (Number(owner) !== userId || Number(foe) !== opponentId) return "duel_ticket_mismatch";
  const entry = duelTickets.get(token);
  if (!entry) return "duel_ticket_used";
  duelTickets.delete(token);
  if ((entry as { expiresAt: number }).expiresAt < Date.now() || !Number.isFinite(Number(issuedAt)) || Date.now() - Number(issuedAt) > DUEL_TICKET_TTL_MS) return "duel_ticket_expired";
  return null;
}

function duelDailyReached(userId: number): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const rec = duelDaily.get(userId);
  if (!rec || rec.day !== day) { duelDaily.set(userId, { day, count: 0 }); return false; }
  return rec.count >= DUEL_DAILY_LIMIT;
}

function countDuel(userId: number) {  const day = new Date().toISOString().slice(0, 10);
  const rec = duelDaily.get(userId);
  if (!rec || rec.day !== day) duelDaily.set(userId, { day, count: 1 });
  else rec.count += 1;
  if (duelDaily.size > 5000) {
    for (const [key, value] of duelDaily) { if (value.day !== day) duelDaily.delete(key); }
  }
}
/*---- Реклама: whitelist слотов ----
   Ключ = reward_kind. Раньше любой незнакомый kind молча падал в offline_bonus,
   то есть подписанный запрос с выдуманным названием получал золото из крана
   2000/500. Теперь вне списка — 400. Оффлайн-слот намеренно без сумм: их
   считает сервер по запомненному окну простоя, иначе «меня не было 8 часов»
   после десяти минут захода превращается в фарм. */
type AdSlot = { daily: number; cooldownSec: number; potions?: number; blood?: number; ticket?: number 
  bpXp?: number;
  mats?: Record<string, number>;
};
const REWARDED_AD_REWARDS: Record<string, AdSlot> = {
  offline_bonus: { daily: 1, cooldownSec: 60 },
  potions: { daily: 2, cooldownSec: 60, potions: 3 },
  // Слот «осколки» снят с выдачи: Алтарь больше не кормится с ролика.
  blood: { daily: 2, cooldownSec: 60, blood: 3 },
  party_ticket: { daily: 2, cooldownSec: 60, ticket: 1 },
  /* Опыт пропуска, материалы крафта, сундук и подъём после смерти. Платит за
     них клиент по своему сейву, поэтому сервер держит только суточный лимит и
     кулдаун — как и у зелий с осколками. Сундук предмет не выдаёт: вещь
     генерирует клиентский редьюсер, а сервер лишь разрешает попытку. */
  bp_xp: { daily: 2, cooldownSec: 60, bpXp: 400 },
  craft_mats: { daily: 2, cooldownSec: 60, mats: { ore: 25, crystal: 12, herb: 15, wood: 15, bone: 12, essence: 4 } },
  chest: { daily: 2, cooldownSec: 60 },
  revive: { daily: 3, cooldownSec: 60 },
  spark: { daily: 1, cooldownSec: 60 },
  shop_refresh: { daily: 2, cooldownSec: 60 },
};
// Выдач на игрока в сутки по всем слотам вместе: потолок держит и спам одной
// кнопки, и перебор по списку kind'ов.
const AD_DAILY_TOTAL = 16;
/*---- Гильдия: потолок общей цели ----
   target задаёт владелец и награда больше от него не зависит, но лимит всё равно
   нужен: вклад в цель идёт из клиентских дельт, а огромная цель = вечная
   «ещё не достигнуто» и обнулённые награды. Смена цели — раз в сутки. */
const GUILD_GOAL_MAX = 100_000;
const GUILD_GOAL_COOLDOWN_MS = 24 * 3600_000;
const goalSetAt = new Map(); // guild_id -> timestamp последней постановки цели
// Суточный бюджет вклада одного участника (поверх капа на один вызов API).
const GUILD_DAILY_KILLS = 20_000;
const GUILD_DAILY_GOLD = 2_000_000;
const guildContrib = new Map(); // userId -> { day, kills, gold }

function guildBudget(userId: number) {
  const day = new Date().toISOString().slice(0, 10);
  const rec = guildContrib.get(userId);
  if (!rec || rec.day !== day) {
    if (guildContrib.size > 5000) guildContrib.clear();
    const fresh = { day, kills: 0, gold: 0 };
    guildContrib.set(userId, fresh);
    return fresh;
  }
  return rec;
}
// Держим вровень с INVITE_REWARD_GEMS в src/game/data.ts: клиенту верим только
// в пределах этой суммы, остальное — полномочия сервера.
const INVITE_REWARD_GEMS = 50;
const INVITE_MAX_PER_DAY = 3;
const LOGIN_REWARDS = [
  { gold: 500, gems: 5, potions: 2 },
  { gold: 1200, gems: 10, potions: 2 },
  { gold: 2500, gems: 15, potions: 3 },
  { gold: 5000, gems: 25, potions: 4 },
  { gold: 9000, gems: 40, potions: 5 },
  { gold: 15000, gems: 60, potions: 7 },
  { gold: 30000, gems: 150, potions: 10 },
];

function allowedRequest(key, limit = 600) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.startedAt >= 60_000) {
    rateBuckets.set(key, { startedAt: now, count: 1 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

function safeText(value, maxLength = 80) {
  return String(value || "").replace(/[<>]/g, "").trim().slice(0, maxLength);
}

function safeAvatar(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.toString().slice(0, 500) : null;
  } catch { return null; }
}

function profileBody(body) {
  const classId = body?.class_id === "archer" ? "archer" : body?.class_id === "mage" ? "mage" : null;
  const level = Number(body?.level);
  if (!classId || !Number.isInteger(level) || level < 1 || level > 9999) return null;
  const classFactor = classId === "archer" ? 0.94 : 1;
  const power = Math.round(10 * classFactor * Math.pow(1.16, level - 1));
  return { classId, level, power };
}

/** Множество допустимых ключей оборудования для валидации сейва. */
const VALID_SLOTS = new Set(["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring1", "ring2"]);
const VALID_STAT_KEYS = new Set(["dmg", "dmgPct", "hp", "hpPct", "armor", "crit", "critDmg", "as", "goldPct", "xpPct", "luck", "regen"]);

/** Проверяет, что значение — конечное неотрицательное число. */
function finiteNonNegative(v: unknown): boolean {
  return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/** Проверяет, что значение — целое число в допустимом диапазоне. */
function safeInteger(v: unknown, min = 0, max = 9999): boolean {
  return Number.isInteger(v as number) && (v as number) >= min && (v as number) <= max;
}

/** Проверяет, что строка — допустимый класс. */
function validClassId(v: unknown): boolean {
  return v === "mage" || v === "archer";
}

/** Ленивая валидация произвольного объекта-рекорда (Record<string, unknown>).
 *  Не бросает ошибку при отсутствии полей — просто пропускает. */
function isValidRecord(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === "object" && !Array.isArray(v));
}

/** Полная валидация состояния игры с учётом всех новых систем. */
function validGameState(game: unknown): boolean {
  if (!game || typeof game !== "object") return false;
  const g = game as Record<string, unknown>;
  if (g["v"] !== 1) return false;

  const hero = g["hero"];
  if (!hero || typeof hero !== "object") return false;
  const h = hero as Record<string, unknown>;

  // Базовые поля героя
  if (!validClassId(h["classId"])) return false;
  if (!safeInteger(h["level"], 1, 9999)) return false;
  if (!finiteNonNegative(h["gold"])) return false;
  if (!finiteNonNegative(h["gems"])) return false;
  if (!finiteNonNegative(h["potions"])) return false;

  // Инвентарь
  if (!Array.isArray(g["inv"]) || (g["inv"] as unknown[]).length > 40) return false;

  // Базовые подсистемы (обязательные)
  for (const key of ["battle", "daily", "activity", "totals", "equip", "skills", "passives", "buffs", "toasts"]) {
    if (!g[key]) return false;
  }
  if (!Array.isArray(g["buffs"])) return false;
  if (!isValidRecord(g["equip"])) return false;
  if (!isValidRecord(g["skills"])) return false;
  if (!isValidRecord(g["passives"])) return false;

  // Проверка equip: ключи — допустимые слоты
  const equip = g["equip"] as Record<string, unknown> | null;
  if (equip) {
    for (const slot of Object.keys(equip)) {
      if (!VALID_SLOTS.has(slot)) return false;
    }
  }

  // Новые системы — валидируем если присутствуют (лениво)
  if (g["prestige"] != null && typeof g["prestige"] !== "object") return false;
  if (g["bestiary"] != null && typeof g["bestiary"] !== "object") return false;
  if (g["guildBoss"] != null && typeof g["guildBoss"] !== "object") return false;
  if (g["battlePass"] != null && typeof g["battlePass"] !== "object") return false;
  if (g["pet"] != null && typeof g["pet"] !== "object") return false;
  if (g["tournament"] != null && typeof g["tournament"] !== "object") return false;
  if (g["runes"] != null && typeof g["runes"] !== "object") return false;
  if (g["base"] != null && typeof g["base"] !== "object") return false;
  if (g["social"] != null && typeof g["social"] !== "object") return false;

  // Duel — если присутствует, проверяем структуру
  const duel = g["duel"] as Record<string, unknown> | null;
  if (duel && typeof duel === "object") {
    if (!safeInteger(duel["mmr"], 0)) return false;
    if (!safeInteger(duel["tokens"], 0)) return false;
    if (!safeInteger(duel["wins"], 0)) return false;
    if (!safeInteger(duel["losses"], 0)) return false;
  }

  // Run — если присутствует, проверяем
  const run = g["run"] as Record<string, unknown> | null;
  if (run && typeof run === "object") {
    if (!safeInteger(run["depth"], 0)) return false;
    if (!safeInteger(run["wave"], 0)) return false;
    if (!finiteNonNegative(run["goldEarned"])) return false;
  }

  // Party — если присутствует
  const party = g["party"];
  if (party != null && typeof party !== "object") return false;

  // Мета-поля
  if (!isValidRecord(g["meta"])) return false;
  if (!isValidRecord(g["resources"])) return false;
  if (!isValidRecord(g["autoSellRarities"])) return false;
  if (!isValidRecord(g["slotLevel"])) return false;
  if (!Array.isArray(g["bossDone"])) return false;
  if (!safeInteger(g["shards"], 0, Number.MAX_SAFE_INTEGER)) return false;
  if (g["godstone"] !== null && !safeInteger(g["godstone"], 0, Infinity)) return false;
  if (!safeInteger(g["portalDepth"], 0)) return false;
  if (!isValidRecord(g["atlas"])) return false;
  if (!finiteNonNegative(g["pathXp"] as unknown)) return false;
  if (!isValidRecord(g["seasonal"])) return false;
  if (!isValidRecord(g["shopBuys"])) return false;

  // Totals — обязательные поля
  const totals = g["totals"] as Record<string, unknown> | null;
  if (totals) {
    for (const k of ["kills", "bosses", "crits", "goldEarned", "dmgDealt", "items", "deaths", "casts"]) {
      if (!safeInteger(totals[k], 0, Number.MAX_SAFE_INTEGER)) return false;
    }
  }

  // Hero — дополнительные поля
  if (!finiteNonNegative(h["xp"])) return false;
  if (!finiteNonNegative(h["skillPoints"])) return false;

  return true;
}

function gameStateValidationDetail(game: unknown): string {
  if (!game || typeof game !== "object") return "state is not an object";
  const g = game as Record<string, any>;
  if (g.v !== 1) return `v=${String(g.v)}`;
  const h = g.hero;
  if (!h || typeof h !== "object") return "hero missing";
  if (!validClassId(h.classId)) return `hero.classId=${String(h.classId)}`;
  if (!safeInteger(h.level, 1, 9999)) return `hero.level=${String(h.level)}`;
  if (!finiteNonNegative(h.gold)) return `hero.gold=${String(h.gold)}`;
  if (!finiteNonNegative(h.gems)) return `hero.gems=${String(h.gems)}`;
  if (!finiteNonNegative(h.potions)) return `hero.potions=${String(h.potions)}`;
  if (!Array.isArray(g.inv) || g.inv.length > 40) return "inv missing or too large";
  for (const key of ["battle", "daily", "activity", "totals", "equip", "skills", "passives", "buffs", "toasts"]) {
    if (!g[key]) return `${key} missing`;
  }
  if (!Array.isArray(g.buffs)) return "buffs is not an array";
  if (!isValidRecord(g.equip)) return "equip is not an object";
  if (!isValidRecord(g.skills)) return "skills is not an object";
  if (!isValidRecord(g.passives)) return "passives is not an object";
  const equip = g.equip as Record<string, unknown>;
  for (const slot of Object.keys(equip)) if (!VALID_SLOTS.has(slot)) return `equip.${slot} is invalid`;
  for (const key of ["prestige", "bestiary", "guildBoss", "battlePass", "pet", "tournament", "runes", "base", "social"]) {
    if (g[key] != null && typeof g[key] !== "object") return `${key} is not an object`;
  }
  if (g.duel && typeof g.duel === "object") {
    for (const key of ["mmr", "tokens", "wins", "losses"]) if (!safeInteger(g.duel[key], 0)) return `duel.${key}=${String(g.duel[key])}`;
  }
  if (g.run && typeof g.run === "object") {
    if (!safeInteger(g.run.depth, 0)) return `run.depth=${String(g.run.depth)}`;
    if (!safeInteger(g.run.wave, 0)) return `run.wave=${String(g.run.wave)}`;
    if (!finiteNonNegative(g.run.goldEarned)) return `run.goldEarned=${String(g.run.goldEarned)}`;
  }
  if (g.party != null && typeof g.party !== "object") return "party is not an object";
  for (const key of ["meta", "resources", "autoSellRarities", "slotLevel", "atlas", "seasonal", "shopBuys"]) {
    if (!isValidRecord(g[key])) return `${key} is not an object`;
  }
  if (!Array.isArray(g.bossDone)) return "bossDone is not an array";
  if (!safeInteger(g.shards, 0, Number.MAX_SAFE_INTEGER)) return `shards=${String(g.shards)}`;
  if (g.godstone !== null && !safeInteger(g.godstone, 0, Infinity)) return `godstone=${String(g.godstone)}`;
  if (!safeInteger(g.portalDepth, 0)) return `portalDepth=${String(g.portalDepth)}`;
  if (!finiteNonNegative(g.pathXp)) return `pathXp=${String(g.pathXp)}`;
  const totals = g.totals as Record<string, unknown>;
  for (const key of ["kills", "bosses", "crits", "goldEarned", "dmgDealt", "items", "deaths", "casts"]) {
    if (!safeInteger(totals[key], 0, Number.MAX_SAFE_INTEGER)) return `totals.${key}=${String(totals[key])}`;
  }
  if (!finiteNonNegative(h.xp)) return `hero.xp=${String(h.xp)}`;
  if (!finiteNonNegative(h.skillPoints)) return `hero.skillPoints=${String(h.skillPoints)}`;
  return "unknown validation mismatch";
}

function json(res, status, payload) {
  const requestOrigin = (res as any)._corsOrigin;
  let allowOrigin;
  if (requestOrigin && (ALLOWED_ORIGINS.includes("*") || ALLOWED_ORIGINS.includes(requestOrigin))) {
    allowOrigin = requestOrigin;
  } else {
    allowOrigin = ALLOWED_ORIGINS[0] || "*";
  }
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": allowOrigin,
    "access-control-allow-headers": "content-type, x-vk-launch-params, x-session-token",
    "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
    // Без этого браузер не отдаст заголовок скрипту на другом источнике, и клиент
    // никогда не узнает про выданный токен.
    "access-control-expose-headers": "x-session-token",
  };
  if ((res as any)._sessionToken) headers[SESSION_HEADER] = (res as any)._sessionToken;
  res.writeHead(status, headers);
  res.end(JSON.stringify(payload));
}

// Максимальный размер тела — согласован с лимитом сейва (PUT /api/state допускает
// до 512КБ). Раньше readBody резал на 64КБ, из-за чего заявленный лимит сейва был
// недостижим и крупные сейвы падали с ошибкой.
const MAX_BODY = 640 * 1024;
function readBody(req): Promise<any> {
  return new Promise((resolve, reject) => {
    let body = "";
    let tooLarge = false;
    const onData = (chunk) => {
      if (tooLarge) return; // не копим тело после превышения лимита
      body += chunk;
      if (body.length > MAX_BODY) {
        tooLarge = true;
        body = "";
        const err = new Error("payload too large") as Error & { status: number };
        err.status = 413;
        cleanup();
        reject(err);
        // Разрываем соединение: клиент перестанет слать остаток, слушатели уже сняты.
        req.destroy();
      }
    };
    const onEnd = () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch { const e = new Error("invalid json") as Error & { status: number }; e.status = 400; cleanup(); reject(e); }
    };
    const onError = (e) => { cleanup(); reject(e); };
    const cleanup = () => {
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", onError);
    };
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

function verifyLaunchParams(raw) {
  const params = new URLSearchParams(raw || "");
  const sign = params.get("sign");
  const appSecret = process.env.VK_APP_SECRET;
  if (!sign || !appSecret) return null;
  const signed = [...params.entries()]
    .filter(([key]) => key.startsWith("vk_"))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const expected = crypto.createHmac("sha256", appSecret).update(signed).digest("base64url");
  const actual = Buffer.from(sign);
  const calculated = Buffer.from(expected);
  const validSignature = actual.length === calculated.length && crypto.timingSafeEqual(actual, calculated);
  const appIdMatches = Number(params.get("vk_app_id")) === Number(process.env.VK_APP_ID);
  const timestamp = Number(params.get("vk_ts"));
  const timestampFresh = Number.isFinite(timestamp) && Math.abs(Date.now() / 1000 - timestamp) < 24 * 3600;
  return validSignature && appIdMatches && timestampFresh ? Number(params.get("vk_user_id")) || null : null;
}

function userId(req) {
  const fromSession = verifySessionToken(req.headers[SESSION_HEADER]);
  if (fromSession) return fromSession;
  // Подпись VK по-прежнему опознаёт игрока: REQUIRE_SESSION_TOKEN решает не это,
  // а то, имеет ли эта личность право писать (см. проверку session_required ниже).
  // Раздельные ответы важны клиенту: "session_required" он лечит перевыпуском
  // токена, а "invalid_vk_launch_params" — нет.
  return verifyLaunchParams(req.headers["x-vk-launch-params"]);
}

/*---- Сессионный токен ----
   Подпись VK игрок носит в заголовке на каждом запросе и живёт она сутки: строка
   из логов nginx, из истории ссылок или из чужого сниффера = полный доступ к
   аккаунту на остаток суток, а отозвать её нечем — выпускает её VK, не мы.
   Токен подписываем мы: 12 часов скользящего окна, продлевается самим фактом
   запроса, отдаётся только в ответе авторизованному клиенту и снимается админкой.
   Хранится в памяти: рестарт = все перелогинятся через launch params, игра от
   этого не ломается (клиент берёт новый токен на первом же ответе). */
const SESSION_HEADER = "x-session-token";
const SESSION_TTL_MS = 12 * 3600_000;
const REQUIRE_SESSION_TOKEN = process.env.REQUIRE_SESSION_TOKEN === "1";
const sessionTokens = new Map(); // token -> { userId, expiresAt }
const liveTokenByUser = new Map(); // userId -> token

function dropSession(token: string, user: number) {
  sessionTokens.delete(token);
  if (liveTokenByUser.get(user) === token) liveTokenByUser.delete(user);
}

/* Долечение дефицита, который создаёт сам кламп.
   Окно догона = время с прошлого ПРИНЯТОГО сейва. Если сервер ОТКЛОНИЛ сейв
   (дельта не влезла в окно), облако осталось беднее устройства, а следующее
   сохранение пришло в то же крошечное окно — и получило тот же отказ. Замкнутый
   круг: окно «облако или устройство» возникало не из-за второго устройства, а из-
   за собственной поправки сервера.
   Поэтому отказ выдаёт игроку окно догона. Ширина его ограничена сутками дохода
   (см. HEAL_CATCHUP_SEC), опора — прошлый принятый сейв, якорь — 1. Раньше окно
   выдавалось и за каждую поправку клампа, а якорился возраст аккаунта: подделал
   раздутое золото → получил кламп → получил окно → следующей поделкой забрал уже
   клампнутый потолок ×120. Поправка — это и есть отказ в лишнем, выдавать за неё
   право на лишнее нельзя. */
const HEAL_TTL_MS = 30 * 60_000;
const HEAL_COOLDOWN_MS = 60_000;
// Сколько окон долечения игрок может получить за сутки. В памяти процесса держать
// нельзя: рестарт PM2 обнулил бы счётчик.
const HEAL_DAILY_LIMIT = 3;
const healGranted = new Map<number, number>(); // userId -> unix ms выдачи окна
const healConsumed = new Map<number, number>(); // userId -> unix ms последнего расходования

function takeHealWindow(user: number): boolean {
  const grantedAt = healGranted.get(user);
  if (grantedAt === undefined) return false;
  const now = Date.now();
  if (now - grantedAt > HEAL_TTL_MS) {
    healGranted.delete(user);
    return false;
  }
  // Не чаще раза в минуту: иначе отказ кормил бы сам себя на каждом автосейве.
  if (now - (healConsumed.get(user) || 0) < HEAL_COOLDOWN_MS) return false;
  healGranted.delete(user);
  healConsumed.set(user, now);
  return true;
}

function grantHealWindow(user: number) {
  healGranted.set(user, Date.now());
}

// Суточный лимит считается по колонке (см. heal_claim_date в schema.sql): окна
// выдаются в том же ответе, где сервер сам отказал сейву.
function healQuotaLeft(row: { heal_today: boolean; heal_claims_today: number | string } | undefined): boolean {
  return (row?.heal_today ? Number(row.heal_claims_today) : 0) < HEAL_DAILY_LIMIT;
}

/* Полное удаление персонажа: как часто игрок может сжигать героя.
   Удаление сбрасывает и суточную награду за ранг, и отметку «цель забрана», и
   весь дневной цикл ивента. Без паузы «удалить → начать заново» превращается в
   конвейер: раз в несколько минут вместо раз в сутки. */
const DELETE_COOLDOWN_SEC = 24 * 3600;

/* Перенос сейва «поверх облака»: серверное разрешение вместо клиентского флага.
   Право объявлял сам игрок — `meta.cloudReset` внутри блоба, который сервер всё
   равно принимает целиком. Подмешав ключ, получали разом откат счётчиков, окно
   догона по возрасту аккаунта и якорь ×120, а клампы считались от той же
   подделки. Теперь PUT признаёт сброс только по одноразовому nonce, выданному
   ниже, и разрешает по нему один ОТКАТ вниз: ставки и строгость аудитов не меняются. */
const RESET_INTENT_TTL_SEC = 15 * 60;
const RESET_INTENT_COOLDOWN_SEC = 3600;

function sessionSecret(): string | null {
  return process.env.SESSION_SECRET || process.env.VK_APP_SECRET || null;
}

function issueSessionToken(user: number): string | null {
  const secret = sessionSecret();
  if (!secret) return null;
  const now = Date.now();
  // Один живой токен на игрока, а не на запрос: выметаются только просроченные,
  // а живут они 12 часов, так что каждый «запрос по подписи без заголовка» иначе
  // оседает в памяти новой записью. Продление заодно обновляет окно.
  const held = liveTokenByUser.get(user);
  if (held) {
    const entry = sessionTokens.get(held) as { expiresAt: number } | undefined;
    if (entry && entry.expiresAt > now) {
      entry.expiresAt = now + SESSION_TTL_MS;
      return held;
    }
    sessionTokens.delete(held);
    liveTokenByUser.delete(user);
  }
  if (sessionTokens.size > 20_000) {
    for (const [token, entry] of sessionTokens) {
      const rec = entry as { expiresAt: number; userId: number };
      if (rec.expiresAt < now) dropSession(token, rec.userId);
    }
  }
  const payload = Buffer.from(`${user}|${now}|${crypto.randomBytes(12).toString("hex")}`).toString("base64url");
  const token = `${payload}.${crypto.createHmac("sha256", secret).update(payload).digest("base64url")}`;
  sessionTokens.set(token, { userId: user, expiresAt: now + SESSION_TTL_MS });
  liveTokenByUser.set(user, token);
  return token;
}

function verifySessionToken(token: unknown): number | null {
  const secret = sessionSecret();
  if (!secret || typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const entry = sessionTokens.get(token) as { userId: number; expiresAt: number } | undefined;
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) { dropSession(token, entry.userId); return null; }
  entry.expiresAt = Date.now() + SESSION_TTL_MS;
  return entry.userId;
}

/** Отдаёт клиенту токен: тот же, если он уже предъявлен, иначе новый. */
function ensureSession(req, res, user: number) {
  if (req.headers[SESSION_HEADER]) return;
  const token = issueSessionToken(user);
  if (token) (res as any)._sessionToken = token;
}

/** Маршруты-бутстрепа: им подпись VK разрешена даже при REQUIRE_SESSION_TOKEN=1,
    иначе игроку нечем было бы получить первый токен. */
function isBootstrapRoute(req) {
  return req.method === "POST" && (req.url === "/api/session" || req.url === "/api/auth/vk");
}

const adminIds = new Set((process.env.ADMIN_VK_IDS || "835693694").split(",").map(s => Number(s.trim())).filter(Boolean));
const adminIdList = [...adminIds];
function isAdmin(id) {
  return adminIds.has(Number(id));
}
/** Владелец или модератор: право удалять чужие сообщения и разбирать жалобы. */
async function canModerate(id) {
  return isAdmin(id) || await isModerator(pool, id);
}
/** Кто смотрит очередь жалоб: модератор не видит жалобы на модераторов и владельцев. */
const viewerOf = (id) => ({ id, admin: isAdmin(id), adminIds: adminIdList });

/* ---- Чат: лимиты и модерация ---- */
const chatThrottle = new Map(); // vk_user_id -> { last, hourStart, hourCount }
let chatLastPrune = 0; // для периодической уборки старых сообщений
const CHAT_MIN_INTERVAL_MS = 2000;
const CHAT_MAX_PER_HOUR = 90;

// Разрешает сообщение только тогда, когда оно будет принято. Прежняя версия
// двигала last и тратила почасовую квоту и на отказах: повторная попытка
// отодвигала кулдаун, а лимит в 90 сообщений съедался отклонёнными запросами.
function chatAllowed(userId) {
  const now = Date.now();
  const rec = chatThrottle.get(userId);
  const fresh = !rec || now - rec.hourStart >= 3600_000;
  const hourStart = fresh ? now : rec.hourStart;
  const hourCount = fresh ? 0 : rec.hourCount;
  if (rec && now - rec.last < CHAT_MIN_INTERVAL_MS) {
    return { ok: false, code: "too_fast", retryInMs: CHAT_MIN_INTERVAL_MS - (now - rec.last) };
  }
  if (hourCount >= CHAT_MAX_PER_HOUR) return { ok: false, code: "hourly_limit" };
  chatThrottle.set(userId, { last: now, hourStart, hourCount: hourCount + 1 });
  // Карта живёт всё время работы процесса: чистим старые ключи, иначе после
  // нескольких недель накопится запись на каждого когда-либо писавшего.
  if (chatThrottle.size > 2000) {
    for (const [k, v] of chatThrottle) if (now - v.last > 3600_000) chatThrottle.delete(k);
  }
  return { ok: true };
}

// Проверка бана: вернуть время окончания бана (мс) или 0, если не забанен.
async function chatBanUntil(pool, userId) {
  const res = await pool.query(
    "SELECT banned_until FROM chat_bans WHERE vk_user_id = $1 AND (banned_until IS NULL OR banned_until > now()) ORDER BY banned_until DESC NULLS FIRST LIMIT 1",
    [userId]
  );
  if (!res.rowCount) return 0;
  const until = res.rows[0].banned_until;
  return until == null ? Infinity : new Date(until).getTime();
}

const server = http.createServer(async (req, res) => {
  (res as any)._corsOrigin = req.headers.origin;
  if (req.method === "OPTIONS") return json(res, 204, {});
  if (req.method === "GET" && req.url === "/health") return json(res, 200, { ok: true });
  // Публичный: какая сборка сейчас на сервере. Держим рядом с /health — до
  // лимитера и до БД, чтобы версию было видно даже когда всё остальное лежит.
  if (req.method === "GET" && req.url === "/api/version") {
    return json(res, 200, { ...BUILD, uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000) });
  }
  if (req.url?.startsWith("/api/") && !allowedRequest(clientIp(req))) {
    return json(res, 429, { error: "rate_limited" });
  }

  try {
    if (req.method === "POST" && req.url === "/api/auth/vk") {
      const id = userId(req);
      if (!id) return json(res, 401, { error: "invalid_vk_launch_params" });
      ensureSession(req, res, id);
      const body = await readBody(req);
      const result = await pool.query(`
        INSERT INTO players (vk_user_id, first_name, last_name, avatar_url)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (vk_user_id) DO UPDATE SET
          first_name = EXCLUDED.first_name,
          last_name = EXCLUDED.last_name,
          avatar_url = EXCLUDED.avatar_url,
          updated_at = now()
        RETURNING vk_user_id, first_name, last_name, avatar_url, mmr, wins, losses, state
      `, [id, safeText(body.first_name, 80), safeText(body.last_name, 80), safeAvatar(body.avatar_url)]);
      return json(res, 200, result.rows[0]);
    }

    // Публичный: кастомный контент для пула дропа игры (без авторизации).
    if (req.method === "GET" && req.url === "/api/custom/items") {
      const result = await pool.query(
        "SELECT id, kind, name, data, drop_chance FROM custom_content WHERE enabled = true ORDER BY kind, name"
      );
      return json(res, 200, { items: result.rows });
    }

    // Публичный: серверный конфиг баланса (без авторизации). Клиент качает при старте.
    if (req.method === "GET" && req.url === "/api/balance") {
      const result = await pool.query("SELECT config FROM game_config WHERE id = 1");
      return json(res, 200, { config: result.rows[0]?.config || {} });
    }

    const id = userId(req);
    if (!id) return json(res, 401, { error: "invalid_vk_launch_params" });
    // Подпись VK опознаёт игрока, но писать ею разрешено только до тех пор, пока
    // старые бандлы не перезагрузились. Флаг включаю, когда новый бандл разошёлся:
    // тогда все запросы обязаны идти с нашим отзываемым токеном, кроме выдачи этого
    // токена и входа — без подписи там авторизоваться было бы нечем.
    if (REQUIRE_SESSION_TOKEN && !isBootstrapRoute(req) && !verifySessionToken(req.headers[SESSION_HEADER])) {
      return json(res, 401, { error: "session_required" });
    }
    ensureSession(req, res, id);

    // Явная перевыдача токена: клиент зовёт его на 401 session_required.
    if (req.method === "POST" && req.url === "/api/session") {
      const token = (res as any)._sessionToken || issueSessionToken(id);
      if (!token) return json(res, 503, { error: "sessions_disabled" });
      (res as any)._sessionToken = token;
      return json(res, 200, { ok: true, expires_in_sec: SESSION_TTL_MS / 1000 });
    }

    /* Полное удаление персонажа. Семантика, которую просил дизайн: игрок
       начинает как в первый раз, но аккаунт остаётся. Значит сгорает всё, что
       принадлежит герою, и выживает всё, что защищает экономику и модерацию:

       сгорает — игровой блоб (уровень, достижения, квесты, ивенты, Летопись,
       гильдейский вклад), членство в гильдии (своя гильдия распадается),
       незабранные письма, личная почта, MMR/победы/сезонный лучший результат;
       остаётся — баны (chat_bans), реестр рекламных наград (reward_events),
       реферальные выплаты (referrals), написанные сообщения, created_at.

       Бан оставляем намеренно: уезжая вместе с персонажем, он сделал бы из
       удаления кнопку обхода модерации. reward_events тоже оставляем: это
       суточный бюджет удвоений за рекламу, и его обнуление превратило бы
       удаление в конвейер валюты. */
    if (req.method === "POST" && req.url === "/api/account/delete") {
      const body = await readBody(req);
      if (await chatBanUntil(pool, id) > 0) return json(res, 403, { error: "banned" });
      const row = await pool.query(`
        SELECT (state->'game'->'hero'->>'level')::int AS level,
               EXTRACT(EPOCH FROM (now() - last_delete_at))::int AS since_delete
        FROM players WHERE vk_user_id = $1
      `, [id]);
      if (!row.rowCount) return json(res, 404, { error: "player_not_found" });
      const actual = Number(row.rows[0].level) || 0;
      const since = row.rows[0].since_delete;
      if (since != null && since < DELETE_COOLDOWN_SEC) {
        return json(res, 429, { error: "delete_cooldown", retry_after_sec: DELETE_COOLDOWN_SEC - since });
      }
      // Уровень в подтверждении — не проверка прав (игрок опознаётся подписью VK
      // и может сжечь только своё), а защита от устаревшего экрана: второе
      // устройство успело наиграть, а кнопка всё ещё обещает «уровень 40».
      const expected = Math.floor(Number(body?.expectedLevel));
      if (!Number.isSafeInteger(expected) || expected < 0) return json(res, 400, { error: "expected_level_required" });
      if (expected !== actual && !(actual === 0 && expected === 1)) {
        return json(res, 409, { error: "state_changed", level: actual });
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Те же правила, что при уходе из гильдии: состав получает старейшего
        // владельцем, и только одиночка уносит гильдию с собой. Иначе удаление
        // персонажа стало бы кнопкой «растворить чужую гильдию».
        const owned = await client.query("SELECT id FROM guilds WHERE owner_id = $1", [id]);
        for (const guild of owned.rows) {
          const next = await client.query(
            `SELECT vk_user_id FROM guild_members WHERE guild_id = $1 AND vk_user_id <> $2 ORDER BY joined_at ASC LIMIT 1`,
            [guild.id, id]
          );
          if (next.rows.length) {
            await client.query(`UPDATE guild_members SET role = 'owner' WHERE guild_id = $1 AND vk_user_id = $2`, [guild.id, next.rows[0].vk_user_id]);
            await client.query(`UPDATE guilds SET owner_id = $1 WHERE id = $2`, [next.rows[0].vk_user_id, guild.id]);
          } else {
            await client.query(`DELETE FROM guilds WHERE id = $1`, [guild.id]);
          }
        }
        await client.query("DELETE FROM guild_members WHERE vk_user_id = $1", [id]);
        await client.query("DELETE FROM inbox WHERE vk_user_id = $1", [id]);
        // Личную почту уносим вместе с персонажем: это переписка, а не архив чата.
        await client.query("DELETE FROM private_messages WHERE from_vk_id = $1 OR to_vk_id = $1", [id]);
        await client.query(`
          UPDATE players
          SET state = '{}'::jsonb,
              mmr = 1000, wins = 0, losses = 0,
              rank_reward_date = NULL, mmr_season = '', season_best_mmr = 0,
              activity_claim_date = NULL, activity_claim_day = 0,
              reset_nonce = NULL, reset_expires_at = NULL,
              state_revision = state_revision + 1,
              last_delete_at = now(),
              updated_at = now()
          WHERE vk_user_id = $1
        `, [id]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
      // Долечное окно относилось к сожжённому сейву: с новым облаком оно значило
      // бы «разреши откат», которого больше нет.
      healGranted.delete(id);
      healConsumed.delete(id);
      console.warn(`[account] delete user=${id} level=${actual}: гильдия/письма/прогресс сожжены, бан и бюджет рекламы сохранены`);
      return json(res, 200, { ok: true, level: actual });
    }

    if (req.method === "GET" && req.url === "/api/me") {
      const result = await pool.query("SELECT vk_user_id, first_name, last_name, avatar_url, mmr, wins, losses, state FROM players WHERE vk_user_id = $1", [id]);
      return result.rowCount ? json(res, 200, result.rows[0]) : json(res, 404, { error: "player_not_found" });
    }

    // Роль игрока: владелец, модератор или обычный игрок. Клиент рисует по ней
    // блок модерации; права всё равно проверяет сервер на каждом запросе.
    if (req.method === "GET" && req.url === "/api/role") {
      return json(res, 200, { role: await roleOf(pool, id, isAdmin(id)) });
    }

    if (req.method === "GET" && req.url === "/api/profile") {
      const result = await pool.query("SELECT state->'profile' AS profile FROM players WHERE vk_user_id = $1", [id]);
      const profile = result.rows[0]?.profile;
      return result.rowCount ? json(res, 200, { profile: profile || null }) : json(res, 404, { error: "player_not_found" });
    }

    if (req.method === "GET" && req.url === "/api/state") {
      // saved_at — серверное время последнего принятого сейва, server_now — текущее.
      // По ним клиент считает офлайн: локальные метки игрок переписывает сам.
      const result = await pool.query(
        "SELECT state->'game' AS game, state_revision, EXTRACT(EPOCH FROM updated_at) * 1000 AS saved_at FROM players WHERE vk_user_id = $1",
        [id]
      );
      return result.rowCount
        ? json(res, 200, {
            state: result.rows[0].game || null,
            revision: Number(result.rows[0].state_revision) || 0,
            saved_at: result.rows[0].saved_at == null ? null : Number(result.rows[0].saved_at),
            server_now: Date.now(),
          })
        : json(res, 404, { error: "player_not_found" });
    }

    if (req.method === "PUT" && req.url === "/api/state") {
      const body = await readBody(req);
      const game = body?.state;
      const baseRevision = Number(body?.baseRevision);
      if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) {
        return json(res, 400, { error: "invalid_revision" });
      }
      if (!validGameState(game) || JSON.stringify(game).length > 512 * 1024) {
        const detail = JSON.stringify(game).length > 512 * 1024 ? "state too large" : gameStateValidationDetail(game);
        console.warn(`[state] invalid_game_state user=${id}: ${detail}`);
        return json(res, 400, { error: "invalid_game_state", detail });
      }
      // Защита от потери прогресса (двухступенчатая, работает независимо от клиента):
      //
      // 1) Пустой "новый" сейв не должен затирать реальный прогресс. Это защищает
      //    от ситуации, когда на устройстве очистился localStorage / открылся новый
      //    домен и игра предложила создать персонажа — такой пустой сейв НЕ должен
      //    перезаписать существующее облачное состояние. Исключение — перенос,
      //    разрешение на который выдал СЕРВЕР: игрок нажал «записать поверх облака»
      //    и получил одноразовый nonce в /api/state/reset-intent.
      const isEmptySave = (g) => {
        const level = Number(g?.hero?.level) || 0;
        const kills = Number(g?.totals?.kills) || 0;
        const inv = Array.isArray(g?.inv) ? g.inv.length : 0;
        const gold = Number(g?.hero?.gold) || 0;
        return level <= 1 && kills <= 0 && inv === 0 && gold <= 100;
      };
      const incomingEmpty = isEmptySave(game);
      const requestedNonce = typeof body?.resetNonce === "string" && /^[0-9a-f]{32}$/i.test(body.resetNonce) ? body.resetNonce.toLowerCase() : "";
      const currentState = await pool.query(
        `SELECT state->'game' AS game, state_revision,
                EXTRACT(EPOCH FROM updated_at) * 1000 AS saved_at,
                EXTRACT(EPOCH FROM now() - created_at) AS age_sec,
                reset_nonce, EXTRACT(EPOCH FROM reset_expires_at - now()) AS reset_ttl,
                (heal_claim_date = CURRENT_DATE) AS heal_today, heal_claims_today
         FROM players WHERE vk_user_id = $1`,
        [id]
      );
      if (!currentState.rows.length) return json(res, 404, { error: "player_not_found" });
      const cloudRow = currentState.rows[0];
      if (Number(cloudRow.state_revision) !== baseRevision) {
        return json(res, 409, { error: "state_revision_conflict", revision: Number(cloudRow.state_revision) });
      }
      const prevGame = cloudRow.game || null;
      const savedAt = Number(cloudRow.saved_at);
      const ageSec = Number(cloudRow.age_sec);
      const elapsedSec = () => (Number.isFinite(savedAt) ? Math.max(0, (Date.now() - savedAt) / 1000) : 0);
      // Ключ в блобе больше ничего не значит — и в принятое состояние попадать не
      // должен: иначе следующая загрузка из облака вернула бы привилегию игроку.
      if (game.meta?.cloudReset !== undefined) delete game.meta.cloudReset;
      const resetGranted = Boolean(requestedNonce) && requestedNonce === cloudRow.reset_nonce && Number(cloudRow.reset_ttl) > 0;
      if (resetGranted) console.warn(`[state] перенос поверх облака user=${id}: откат разрешён серверным nonce`);
      // 2) Потолок приростов по СЕРВЕРНЫМ часам. Доход считает клиент, и метки
      //    времени в сейве (lastSeen, meta.savedAt) он же и пишет: без этой
      //    отсечки перемотка «сна» печатала золото на каждой перезагрузке, а
      //    PUT с ручным телом — вообще без перемотки.
      const corrections: string[] = [];
      // Долечение выдаётся ДО расчёта окна и снимается при первом же чтении:
      // право на один догон после отказа сервера, а не постоянная поблажка.
      const healing = Boolean(prevGame) && takeHealWindow(id);
      // Окно = серверные часы с прошлого ПРИНЯТОГО сейва, поэтому автосейв каждые
      // 15 секунд сам потолок не разгоняет. Первый сейв в облако — это перенос
      // локального прогресса неизвестной давности: там окно равно возрасту
      // аккаунта, иначе ветеран потерял бы банк на первом же синхроне.
      const windowSec = saveWindowSec({
        hasCloud: Boolean(prevGame),
        elapsedSec: elapsedSec(),
        ageSec,
        heal: healing,
      });
      // Опора для аудитов и клампов — прошлый принятый сейв ВСЕГДА, даже при
      // переносе: разрешение nonce отменяет только запрет отката вниз. Ставка,
      // посчитанная от присланного состояния, кормится самой подделкой.
      const basis = prevGame;
      // Сначала сверяем структуру (зона, валюты, предметы, пассивки), потом по уже
      // почищенному состоянию считаем потолок золота — иначе кламп кормится тем,
      // что подделано в этом же PUT.
      corrections.push(...auditProgress(game, basis, windowSec, prevGame));
      const caps = maxGains(game, windowSec, basis ?? game);
      // Первая принята запись (облака ещё нет) — это миграция: у игрока локальный
      // сейв неизвестной давности. Потолок растянется на возраст аккаунта, иначе
      // ветеран потерял бы банк и уровень на первом же синхроне. Структуру при этом
      // чистит auditProgress, так что «заякорить» можно максимум прокачанного, но
      // честного персонажа, и только один раз.
      const anchor = basis ? 1 : Math.min(120, Math.max(1, Math.ceil(windowSec / 86400)));
      // Уровень: честный опыт по часам сервера ИЛИ авторизованный пол акта похода
      // (сданный впервые и подтверждённый возрастом аккаунта). Без второй части
      // кламп срезал бы сдачу «Трона Пустоты» до +10 уровней.
      const prevLevel = Number(basis?.hero?.level) || 1;
      // Уровни в maxGains считаются ОТ состояния-опоры. При первом сейве опоры нет,
      // и потолок превращался бы в «1 + сколько уровней даётся выше 30-го» —
      // локального ветерана сбрасывало до 13-го уровня вместо переноса. Для переноса
      // считаем бюджет от новичка: тогда потолок = уровень, которого аккаунт этого
      // возраста мог достичь за свою жизнь.
      const levelBudget = basis
        ? caps.levels
        : maxGains(game, windowSec, { ...game, hero: { ...game.hero, level: 1 } }).levels;
      const levelMax = Math.max(prevLevel + levelBudget * anchor, campaignLevelGrant(basis, game, ageSec));
      // Уровень — единственное поле, которое кламп опускает НИЖЕ того, что клиент
      // честным образом пришлёт и в следующий раз: опыт капает на каждом автосейве.
      // Отсекать сейв с «лишним» уровнем нельзя — устройство раз за разом ловило бы
      // «в облаке больше прогресса», и окно конфликта появлялось бы по кругу.
      // Поэтому режем до потолка здесь, а isProgressSafe смотрит уже на почищенное.
      if (Number(game.hero.level) > levelMax) {
        corrections.push(`level ${game.hero.level}→${Math.max(1, Math.floor(levelMax))}`);
        game.hero.level = Math.max(1, Math.floor(levelMax));
      }
      // Откат уровня/счётчиков вниз — единственное, что даёт разрешение переноса;
      // выше по прошлому принятому сейву оно не поднимает ничего.
      if (!resetGranted && !isProgressSafe(game, basis, levelMax)) {
        // Отказ по дельте = прогресс устройства впереди облака настолько, что в
        // честное окно не влезает. Повтор этого же сейва ничего бы не изменил,
        // поэтому отказ сразу выдаёт долечное окно: сервер сам признаёт, что
        // дефицит создал свой прошлой поправкой, а не вторым устройством.
        // Долечить можно только отказ по уровню — он единственное, что ограничено
        // окном догона (счётчики и зоны уже почищены auditProgress'ом). Если сейв
        // падает и на бесконечном потолке, это откат счётчиков или +3 зоны за две
        // секунды: окно тут не поможет, игрока обманывать «догоняем облако…»
        // нельзя, а лишняя щедрость сервера тем более.
        const healHelps = isProgressSafe(game, basis, Number.MAX_SAFE_INTEGER);
        const granted = !healing && healHelps && healQuotaLeft(cloudRow);
        if (granted) {
          grantHealWindow(id);
          // Счётчик живёт на строке аккаунта: в памяти процесса его обнулил бы
          // рестарт PM2, а окно выдаёт валюту.
          await pool.query(`
            UPDATE players
            SET heal_claim_date = CURRENT_DATE,
                heal_claims_today = CASE WHEN heal_claim_date = CURRENT_DATE THEN heal_claims_today + 1 ELSE 1 END
            WHERE vk_user_id = $1
          `, [id]);
        }
        console.warn(`[state] reject user=${id} elapsed=${Math.round(windowSec)}s: дельта не влезла${granted ? ", выдано долечное окно" : healHelps ? ", долечение уже израсходовано" : ", окно не поможет"}`);
        return json(res, 400, { error: "invalid_progress_delta", heal: granted });
      }
      if (incomingEmpty && !resetGranted && prevGame && !isEmptySave(prevGame)) {
        // В облаке реальный прогресс, а пришёл пустой сейв без серверного
        // разрешения — отклоняем, чтобы не потерять прогресс.
        const revision = await pool.query("SELECT state_revision FROM players WHERE vk_user_id = $1", [id]);
        return json(res, 409, { error: "empty_save_conflict", revision: Number(revision.rows[0]?.state_revision) || 0 });
      }
      {
        const over = (value: unknown, max: number) => Number.isFinite(Number(value)) && Number(value) > max;
        const prevGold = (Number(basis?.hero?.gold) || 0) + caps.gold * anchor;
        const prevGems = (Number(basis?.hero?.gems) || 0) + caps.gems * anchor;
        const prevEarned = (Number(basis?.totals?.goldEarned) || 0) + caps.gold * anchor;
        if (over(game.hero.gold, prevGold)) { corrections.push(`gold ${Math.round(game.hero.gold)}→${Math.round(prevGold)}`); game.hero.gold = Math.floor(prevGold); }
        if (over(game.hero.gems, prevGems)) { corrections.push(`gems ${Math.round(game.hero.gems)}→${Math.round(prevGems)}`); game.hero.gems = Math.floor(prevGems); }
        if (over(game.totals?.goldEarned, prevEarned)) { corrections.push(`goldEarned→${Math.round(prevEarned)}`); game.totals.goldEarned = Math.floor(prevEarned); }
        // Эндгейм-тиры, Очки Бездны и проходки пишет клиент — их тоже сверяем
        // с прошлым принятым сейвом, иначе «Поход 20» станет множителем лута.
        if (game.campaign) {
          corrections.push(...sanitizeRaid(basis, game, ageSec));
        }
        if (corrections.length) console.warn(`[state] clamp user=${id} elapsed=${Math.round(windowSec)}s: ${corrections.join(" ")}`);
      }
      // Кламп — это тоже «облако осталось беднее устройства», просто вежливое. Раньше
      // за каждую поправку сервер выдавал долечное окно, и цепочка «подделал →
      // получил кламп → получил окно → забрал клампнутый потолок ×120» становилась
      // конвейером. Теперь окно даёт только настоящий отказ.
      // Окно простоя для «×2 за рекламу»: по серверным часам между принятыми
      // сейвами. Прежний источник записи — мёртвый /api/settle — считал его от
      // клиентского lastTick, поэтому слот не платил вообще (или платил за простой,
      // которого не было). Пишем только настоящий уход: автосейв каждые 15 секунд не
      // должен стирать окно раньше, чем игрок досмотрит ролик.
      const awaySec = Math.min(OFFLINE_CAP_SEC, Math.round(elapsedSec()));
      const offline = prevGame && awaySec >= OFFLINE_MIN_SEC
        ? { sec: awaySec, ...getOfflineIncome(game, awaySec), at: Date.now() }
        : null;
      const updated = await pool.query(`
        UPDATE players
        SET state = CASE WHEN $5::boolean
                THEN jsonb_set(jsonb_set(state, '{game}', $2::jsonb, true), '{offline}', $6::jsonb, true)
                ELSE jsonb_set(state, '{game}', $2::jsonb, true) END,
            state_revision = state_revision + 1,
            updated_at = now(),
            reset_nonce = CASE WHEN $4::boolean THEN NULL ELSE reset_nonce END,
            reset_expires_at = CASE WHEN $4::boolean THEN NULL ELSE reset_expires_at END
        WHERE vk_user_id = $1 AND state_revision = $3
        RETURNING state_revision
      `, [id, JSON.stringify(game), baseRevision, resetGranted, Boolean(offline), JSON.stringify(offline ?? {})]);
      if (!updated.rowCount) {
        const current = await pool.query("SELECT state_revision FROM players WHERE vk_user_id = $1", [id]);
        if (!current.rowCount) return json(res, 404, { error: "player_not_found" });
        return json(res, 409, { error: "state_revision_conflict", revision: Number(current.rows[0].state_revision) || 0 });
      }
      return json(res, 200, { ok: true, revision: Number(updated.rows[0].state_revision), corrected: corrections.length ? corrections : undefined });
    }

    /* Право перезаписать облако локальным сейвом — ответ на диалог конфликта
       «записать этот прогресс поверх облака». Живёт 15 минут и выдаётся не чаще
       раза в час: без паузы кнопка стала бы постоянным пропуском к откату
       счётчиков. Незаряженный nonce отдаётся повторно, чтобы второй вызов из того
       же диалога не упирался в кулдаун. Разрешает сервер по нему только ОТКАТ
       вниз — ставки клампов и строгость аудитов остаются обычными. */
    if (req.method === "POST" && req.url === "/api/state/reset-intent") {
      const row = await pool.query(`
        SELECT reset_nonce,
               EXTRACT(EPOCH FROM reset_expires_at - now())::int AS ttl_sec,
               EXTRACT(EPOCH FROM (now() - reset_issued_at))::int AS since_issue
        FROM players WHERE vk_user_id = $1
      `, [id]);
      if (!row.rowCount) return json(res, 404, { error: "player_not_found" });
      const held = row.rows[0];
      if (held.reset_nonce && Number(held.ttl_sec) > 0) {
        return json(res, 200, { nonce: held.reset_nonce, expires_in_sec: Number(held.ttl_sec) });
      }
      const since = Number(held.since_issue);
      if (Number.isFinite(since) && held.since_issue != null && since < RESET_INTENT_COOLDOWN_SEC) {
        return json(res, 429, { error: "reset_cooldown", retry_after_sec: RESET_INTENT_COOLDOWN_SEC - since });
      }
      const nonce = crypto.randomUUID().replace(/-/g, "");
      await pool.query(`
        UPDATE players
        SET reset_nonce = $2, reset_issued_at = now(),
            reset_expires_at = now() + make_interval(secs => $3)
        WHERE vk_user_id = $1
      `, [id, nonce, RESET_INTENT_TTL_SEC]);
      console.warn(`[state] reset-intent user=${id}: перенос поверх облака разрешён на ${RESET_INTENT_TTL_SEC}с`);
      return json(res, 200, { nonce, expires_in_sec: RESET_INTENT_TTL_SEC });
    }

    if (req.method === "POST" && req.url === "/api/skills/enhance") {
      const result = await transactSkillEnhancement(pool, id, await readBody(req));
      return json(res, result.status, result.body);
    }

    if (req.method === "POST" && req.url === "/api/activity/claim") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // «Сегодня», «вчера» и номер дня берутся из часов PostgreSQL и с колонки
        // аккаунта: раньше гейт читал activity.lastClaimDate из того же блоба,
        // который игрок пишет сам, — награда капала столько раз, сколько успевали
        // переписать поле, и мимо клампов на золото с гемами.
        const result = await client.query(`
          SELECT state->'game' AS game,
                 CURRENT_DATE::text AS today,
                 (activity_claim_date = CURRENT_DATE) AS claimed_today,
                 CASE WHEN activity_claim_date = CURRENT_DATE - 1
                      THEN LEAST(7, activity_claim_day + 1) ELSE 1 END AS next_day
          FROM players WHERE vk_user_id = $1 FOR UPDATE
        `, [id]);
        if (!result.rowCount || !result.rows[0].game) {
          await client.query("ROLLBACK");
          return json(res, 409, { error: "game_state_not_initialized" });
        }
        const game = result.rows[0].game;
        const { today, claimed_today: claimedToday, next_day: nextDay } = result.rows[0];
        if (claimedToday) {
          await client.query("ROLLBACK");
          return json(res, 409, { error: "already_claimed" });
        }
        const day = Math.max(1, Math.min(7, Number(nextDay) || 1));
        // Без сети клиент выдаёт дневную награду сам и пишет дату в блоб. Как
        // разрешение это поле не годится, как отказ — вполне: день уже получен,
        // платить второй раз сервер не должен. Потолок 6 держим нарочно, чтобы
        // клиентским блобом нельзя было выставить себе день 7 на завтра.
        if (String(game.activity?.lastClaimDate ?? "") === today) {
          const localDay = Math.max(1, Math.min(6, Math.floor(Number(game.activity?.day) || 1) - 1));
          await client.query(
            "UPDATE players SET activity_claim_date = CURRENT_DATE, activity_claim_day = $2 WHERE vk_user_id = $1",
            [id, localDay]
          );
          await client.query("COMMIT");
          return json(res, 409, { error: "already_claimed", day: localDay });
        }
        const activity = game.activity || { claimed: [] };
        const reward = LOGIN_REWARDS[day - 1];
        game.hero.gold += reward.gold;
        game.hero.gems += reward.gems;
        game.hero.potions += reward.potions;
        game.totals.goldEarned += reward.gold;
        // Копия для интерфейса: полоска дней читает эти поля, но решение о выплате
        // теперь принимает колонка, а не они.
        game.activity = { day: day >= 7 ? 1 : day + 1, claimed: day >= 7 ? [] : [...(activity.claimed || []), day], lastClaimDate: today };
        game.modal = null;
        const updated = await client.query(`
          UPDATE players
          SET state = jsonb_set(state, '{game}', $2::jsonb, true),
              activity_claim_date = CURRENT_DATE,
              activity_claim_day = $3,
              state_revision = state_revision + 1,
              updated_at = now()
          WHERE vk_user_id = $1
          RETURNING state_revision
        `, [id, JSON.stringify(game), day]);
        await client.query("COMMIT");
        return json(res, 200, { state: game, day, reward, revision: Number(updated.rows[0].state_revision) });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    if (req.method === "GET" && req.url === "/api/leaderboard") {
      const result = await pool.query("SELECT vk_user_id, first_name, last_name, avatar_url, mmr, wins, losses FROM players ORDER BY mmr DESC, updated_at ASC LIMIT 100");
      return json(res, 200, { items: result.rows });
    }

    if (req.method === "POST" && req.url === "/api/profile/sync") {
      const body = await readBody(req);
      const profile = profileBody(body);
      if (!profile) return json(res, 400, { error: "invalid_profile" });
      const current = await pool.query("SELECT state->'profile' AS profile FROM players WHERE vk_user_id = $1", [id]);
      if (!current.rowCount) return json(res, 404, { error: "player_not_found" });
      const previous = current.rows[0].profile || {};
      const previousLevel = Number.isInteger(previous.level) ? previous.level : 1;
      const acceptedLevel = Math.max(previousLevel, Math.min(profile.level, previousLevel + 5));
      const acceptedClass = previous.classId === "mage" || previous.classId === "archer" ? previous.classId : profile.classId;
      const acceptedProfile = profileBody({ class_id: acceptedClass, level: acceptedLevel });
      await pool.query(`
        UPDATE players
        SET state = jsonb_set(state, '{profile}', $2::jsonb, true), updated_at = now()
        WHERE vk_user_id = $1
      `, [id, JSON.stringify(acceptedProfile)]);
      return json(res, 200, { ok: true, profile: acceptedProfile });
    }

    if (req.method === "GET" && req.url?.startsWith("/api/party/bots")) {
      const url = new URL(req.url, "http://localhost");
      const tier = Math.max(1, Math.min(5, Number(url.searchParams.get("tier") || 1)));
      const minLevel = [12, 18, 25, 32, 40][tier - 1];
      const result = await pool.query(`
        SELECT first_name, last_name, state->'profile' AS profile
        FROM players
        WHERE vk_user_id <> $1
          AND updated_at > now() - interval '30 days'
          AND (state->'profile'->>'level') ~ '^[0-9]+$'
          AND ((state->'profile'->>'level')::int) >= $2
        ORDER BY random()
        LIMIT 3
      `, [id, minLevel]);
      const bots = result.rows.map(row => ({
        name: safeText(`${row.first_name} ${row.last_name}`, 40) || "Герой",
        classId: row.profile?.classId === "archer" ? "archer" : "mage",
        level: Number(row.profile?.level) || minLevel,
        power: Number(row.profile?.power) || 0,
        source: "server",
      }));
      return json(res, 200, { bots });
    }

    if (req.method === "POST" && req.url === "/api/rewards/claim") {
      const body = await readBody(req);
      const eventId = String(body.event_id || "");
      const rewardKind = String(body.reward_kind || "").slice(0, 40);
      const slot = REWARDED_AD_REWARDS[rewardKind];
      if (!crypto.randomUUID || !/^[0-9a-f-]{36}$/i.test(eventId)) return json(res, 400, { error: "invalid_event_id" });
      if (!slot) return json(res, 400, { error: "unknown_reward_kind" });
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const player = await client.query(
          "SELECT state->'offline' AS offline FROM players WHERE vk_user_id = $1 FOR UPDATE",
          [id],
        );
        if (!player.rowCount) {
          await client.query("ROLLBACK");
          return json(res, 404, { error: "player_not_found" });
        }
        // Один запрос на весь бюджет: суточный тотал по всем слотам, потолок слота, кулдаун слота.
        const limits = await client.query(`
          SELECT COUNT(*)::int AS used,
                 COUNT(*) FILTER (WHERE reward->>'kind' = $2)::int AS in_slot,
                 EXTRACT(EPOCH FROM (now() - MAX(created_at) FILTER (WHERE reward->>'kind' = $2)))::int AS since_last
          FROM reward_events
          WHERE vk_user_id = $1 AND kind = 'rewarded_ad' AND created_at > now() - interval '24 hours'
        `, [id, rewardKind]);
        const row = limits.rows[0] || { used: 0, in_slot: 0, since_last: null };
        const remaining = Math.max(0, AD_DAILY_TOTAL - row.used);
        if (remaining <= 0) {
          await client.query("ROLLBACK");
          return json(res, 429, { error: "ad_budget_exhausted", remaining: 0 });
        }
        if (row.in_slot >= slot.daily) {
          await client.query("ROLLBACK");
          return json(res, 429, { error: "ad_daily_limit", remaining });
        }
        const sinceLast = row.since_last;
        if (sinceLast != null && sinceLast < slot.cooldownSec) {
          await client.query("ROLLBACK");
          return json(res, 429, { error: "ad_cooldown", retry_after: slot.cooldownSec - sinceLast, remaining });
        }
        let reward: { gold?: number; xp?: number; potions?: number; blood?: number; ticket?: number; bpXp?: number; mats?: Record<string, number> };
        if (rewardKind === "offline_bonus") {
          const off = player.rows[0].offline;
          const sec = Number(off?.sec) || 0;
          const paid = Number(off?.adPaid) || 0;
          const gold = Math.round(Number(off?.gold) || 0);
          const xp = Math.round(Number(off?.xp) || 0);
          const ageMs = Date.now() - (Number(off?.at) || 0);
          // Удваивать можно свежий уход: недельной давности окно — это награда за
          // прошлую жизнь, а не за этот простой.
          const fresh = ageMs >= 0 && ageMs < 24 * 3600_000;
          if (sec < OFFLINE_MIN_SEC || !fresh || paid >= 1 || gold <= 0 || xp <= 0) {
            await client.query("ROLLBACK");
            return json(res, 409, { error: "no_offline_grant" });
          }
          reward = { gold, xp };
          await client.query(`
            UPDATE players
            SET state = jsonb_set(state, '{offline,adPaid}', to_jsonb(1))
            WHERE vk_user_id = $1
          `, [id]);
        } else {
          reward = {};
          if (slot.potions) reward.potions = slot.potions;
          if (slot.blood) reward.blood = slot.blood;
          if (slot.ticket) reward.ticket = slot.ticket;
          if (slot.bpXp) reward.bpXp = slot.bpXp;
          if (slot.mats) reward.mats = slot.mats;
        }
        const result = await client.query(`
          INSERT INTO reward_events (event_id, vk_user_id, kind, reward)
          VALUES ($1, $2, 'rewarded_ad', $3::jsonb)
          ON CONFLICT (event_id) DO NOTHING
          RETURNING event_id
        `, [eventId, id, JSON.stringify({ kind: rewardKind, ...reward })]);
        await client.query("COMMIT");
        return json(res, result.rowCount ? 201 : 409, {
          granted: Boolean(result.rowCount),
          reward: result.rowCount ? reward : null,
          remaining: Math.max(0, remaining - (result.rowCount ? 1 : 0)),
        });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    /* ---- Реферальная награда: платит сервер, а не слово игрока ---- */
    if (req.method === "POST" && req.url === "/api/social/invite") {
      const body = await readBody(req);
      const invitee = Number(body.invitee_vk_id);
      if (!Number.isInteger(invitee) || invitee <= 0) return json(res, 400, { error: "invalid_invitee" });
      if (invitee === id) return json(res, 400, { error: "self_invite" });
      // Приглашённый должен быть новым игроком, иначе «пригласить» можно
      // любого из списка друзей, который играет годами.
      const target = await pool.query(
        `SELECT vk_user_id FROM players
          WHERE vk_user_id = $1 AND created_at > now() - interval '7 days'`,
        [invitee],
      );
      if (!target.rowCount) return json(res, 404, { error: "invitee_not_new" });
      const paid = await pool.query(
        `SELECT COUNT(*)::int AS n FROM referrals WHERE inviter_vk_id = $1 AND created_at > now() - interval '1 day'`,
        [id],
      );
      if ((paid.rows[0]?.n || 0) >= INVITE_MAX_PER_DAY) {
        return json(res, 429, { error: "invite_daily_limit", limit: INVITE_MAX_PER_DAY });
      }
      const granted = await pool.query(
        `INSERT INTO referrals (invitee_vk_id, inviter_vk_id, gems)
          VALUES ($1, $2, $3) ON CONFLICT (invitee_vk_id) DO NOTHING RETURNING gems`,
        [invitee, id, INVITE_REWARD_GEMS],
      );
      if (!granted.rowCount) return json(res, 409, { error: "already_referred" });
      return json(res, 201, { ok: true, gems: INVITE_REWARD_GEMS, invitee_vk_id: invitee });
    }

    /* ---- Дуэли: сезоны и награды за ранг ---- */
    // id сезона = 'YYYY-MM' (совпадает с сезонными ивентами)
    const seasonId = () => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    };
    // ранг по MMR и дневная награда за него
    const rankDefs = [
      { min: 0,    name: "Новичок",       gold: 300,  gems: 0 },
      { min: 900,  name: "Боец",          gold: 600,  gems: 0 },
      { min: 1150, name: "Гладиатор",     gold: 1000, gems: 1 },
      { min: 1400, name: "Чемпион",       gold: 1500, gems: 2 },
      { min: 1650, name: "Мастер",        gold: 2200, gems: 3 },
      { min: 1900, name: "Легенда Бездны", gold: 3500, gems: 5 },
    ];
    const rankOf = (mmr) => { for (let i = rankDefs.length - 1; i >= 0; i--) if (mmr >= rankDefs[i].min) return rankDefs[i]; return rankDefs[0]; };
    // Проверка смены сезона: если сезон изменился — сброс MMR до 1000, награда за лучший ранг сезона в inbox.
    const checkSeason = async (client, id) => {
      const res = await client.query("SELECT mmr, mmr_season, season_best_mmr FROM players WHERE vk_user_id = $1 FOR UPDATE", [id]);
      if (!res.rowCount) return { seasonChanged: false };
      const row = res.rows[0];
      const nowSeason = seasonId();
      if (row.mmr_season && row.mmr_season !== nowSeason) {
        const best = Math.max(Number(row.season_best_mmr) || 1000, Number(row.mmr) || 1000);
        const r = rankOf(best);
        // награда за лучший ранг сезона
        await client.query("INSERT INTO inbox (vk_user_id, item) VALUES ($1, $2::jsonb)", [id, JSON.stringify({ kind: "season_rank", rank: r.name, gold: r.gold, gems: r.gems })]);
        await client.query("UPDATE players SET mmr = 1000, mmr_season = $2, season_best_mmr = 1000 WHERE vk_user_id = $1", [id, nowSeason]);
        return { seasonChanged: true, reward: r, best };
      }
      if (!row.mmr_season) {
        await client.query("UPDATE players SET mmr_season = $2, season_best_mmr = GREATEST($3, COALESCE(season_best_mmr, 0)) WHERE vk_user_id = $1", [id, nowSeason, Number(row.mmr) || 1000]);
      }
      return { seasonChanged: false };
    };

    if (req.method === "GET" && req.url?.startsWith("/api/duel/opponent")) {
      const url = new URL(req.url, "http://localhost");
      const myMmr = Number(url.searchParams.get("mmr") || 1000);
      const band = Math.max(120, Math.min(500, Number(url.searchParams.get("band") || 250)));
      // Реальный игрок (не сам), активный недавно, с профилем, MMR в диапазоне ±band.
      // Сначала пробуем узкий диапазон, если пусто — расширяем, чтобы чаще попадались реальные игроки.
      let result = await pool.query(`
        SELECT vk_user_id, first_name, last_name, avatar_url, mmr,
               state->'profile' AS profile, wins, losses
        FROM players
        WHERE vk_user_id <> $1
          AND updated_at > now() - interval '14 days'
          AND state->'profile'->>'level' ~ '^[0-9]+$'
          AND mmr BETWEEN $2 AND $3
        ORDER BY abs(mmr - $4) ASC, updated_at DESC
        LIMIT 8
      `, [id, myMmr - band, myMmr + band, myMmr]);
      if (!result.rows.length) {
        const wide = band + 550; // расширенный поиск (±800)
        result = await pool.query(`
          SELECT vk_user_id, first_name, last_name, avatar_url, mmr,
                 state->'profile' AS profile, wins, losses
          FROM players
          WHERE vk_user_id <> $1
            AND updated_at > now() - interval '14 days'
            AND state->'profile'->>'level' ~ '^[0-9]+$'
            AND mmr BETWEEN $2 AND $3
          ORDER BY abs(mmr - $4) ASC, updated_at DESC
          LIMIT 8
        `, [id, myMmr - wide, myMmr + wide, myMmr]);
      }
      let opponent = null;
      if (result.rows.length) {
        const pick = result.rows[Math.floor(Math.random() * result.rows.length)];
        const profile = pick.profile || {};
        const classId = profile.classId === "archer" ? "archer" : "mage";
        const level = Number.isInteger(profile.level) ? Math.min(9999, Math.max(1, profile.level)) : 1;
        const power = Number(profile.power) || Math.round(10 * (classId === "archer" ? 0.94 : 1) * Math.pow(1.16, level - 1));
        opponent = {
          id: pick.vk_user_id,
          name: safeText(`${pick.first_name} ${pick.last_name}`, 40) || "Герой",
          classId,
          level,
          power,
          mmr: Number(pick.mmr) || 1000,
          wins: Number(pick.wins) || 0,
          losses: Number(pick.losses) || 0,
          // Одноразовый пропуск на результат: выдаётся здесь, гасится в /api/duel/result.
          ticket: issueDuelTicket(id, Number(pick.vk_user_id)) || undefined,
        };
      }
      return json(res, 200, { opponent });
    }

    if (req.method === "POST" && req.url === "/api/duel/result") {
      const body = await readBody(req);
      const opponentId = Number(body?.opponent_id);
      if (typeof body?.win !== "boolean") return json(res, 400, { error: "invalid_result" });
      const win = body.win;
      if (!Number.isInteger(opponentId) || opponentId <= 0) return json(res, 400, { error: "invalid_opponent" });
      // Анти-фарм MMR: нельзя дуэлить сам с собой и нельзя слать отчёты чаще, чем
      // раз в DUEL_MIN_INTERVAL_MS (клиент не может провести честную дуэль быстрее).
      if (opponentId === id) return json(res, 400, { error: "cannot_duel_self" });
      const nowMs = Date.now();
      const lastDuel = lastDuelAt.get(id);
      if (lastDuel && nowMs - lastDuel < DUEL_MIN_INTERVAL_MS) {
        return json(res, 429, { error: "duel_too_fast" });
      }
      // Результат принимается только по билету, выданному вместе с этим соперником.
      const ticketError = consumeDuelTicket(body?.ticket, id, opponentId);
      if (ticketError) return json(res, 403, { error: ticketError });
      if (duelDailyReached(id)) return json(res, 429, { error: "duel_daily_limit" });
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const firstId = Math.min(id, opponentId);
        const secondId = Math.max(id, opponentId);
        const locked = await client.query("SELECT vk_user_id, mmr FROM players WHERE vk_user_id IN ($1, $2) ORDER BY vk_user_id FOR UPDATE", [firstId, secondId]);
        if (locked.rowCount !== 2) { await client.query("ROLLBACK"); return json(res, 404, { error: "opponent_not_found" }); }
        const mine = locked.rows.find(row => Number(row.vk_user_id) === id);
        const foe = locked.rows.find(row => Number(row.vk_user_id) === opponentId);

        const myMmr = mine.mmr;
        const foeMmr = foe.mmr;
        // ELO: ожидаемый результат, дельта для меня; соперник получает зеркальную.
        const expected = 1 / (1 + Math.pow(10, (foeMmr - myMmr) / 400));
        const K = 24;
        const myDelta = Math.round(K * (win ? 1 : 0) - K * expected);
        const myNew = Math.max(0, myMmr + myDelta);
        const foeNew = Math.max(0, foeMmr - myDelta);
        const actualDelta = myNew - myMmr;

        await client.query(`
          UPDATE players
          SET mmr = $2, wins = wins + $3, losses = losses + $4, season_best_mmr = GREATEST(COALESCE(season_best_mmr, 0), $2), updated_at = now()
          WHERE vk_user_id = $1
        `, [id, myNew, win ? 1 : 0, win ? 0 : 1]);
        await client.query(`
          UPDATE players
          SET mmr = $2, wins = wins + $3, losses = losses + $4, season_best_mmr = GREATEST(COALESCE(season_best_mmr, 0), $2), updated_at = now()
          WHERE vk_user_id = $1
        `, [opponentId, foeNew, win ? 0 : 1, win ? 1 : 0]);
        await client.query("COMMIT");
        lastDuelAt.set(id, Date.now());
        countDuel(id);
        return json(res, 200, {
          delta: actualDelta,
          mmr: myNew,
          opponent_mmr: foeNew,
        });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    // Проверка смены сезона MMR (клиент зовёт при входе в арену). Если сезон сменился — сброс + награда.
    if (req.method === "POST" && req.url === "/api/duel/season-check") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const info = await checkSeason(client, id);
        const row = await client.query("SELECT mmr, mmr_season, season_best_mmr FROM players WHERE vk_user_id = $1", [id]);
        const mmr = row.rows[0]?.mmr ?? 1000;
        const season = row.rows[0]?.mmr_season ?? seasonId();
        const best = row.rows[0]?.season_best_mmr ?? mmr;
        await client.query("COMMIT");
        return json(res, 200, {
          seasonChanged: Boolean(info.seasonChanged),
          reward: info.reward ?? null,
          mmr,
          season,
          best: Math.max(best, mmr),
        });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    // Ежедневная награда за текущий ранг MMR (раз в сутки).
    if (req.method === "POST" && req.url === "/api/duel/rank-reward") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await checkSeason(client, id);
        const row = await client.query("SELECT mmr, to_char(rank_reward_date, 'YYYY-MM-DD') AS rank_reward_date FROM players WHERE vk_user_id = $1 FOR UPDATE", [id]);
        if (!row.rowCount) { await client.query("ROLLBACK"); return json(res, 404, { error: "player_not_found" }); }
        const today = new Date().toISOString().slice(0, 10);
        if (row.rows[0].rank_reward_date === today) { await client.query("ROLLBACK"); return json(res, 409, { error: "already_claimed" }); }
        const r = rankOf(Number(row.rows[0].mmr) || 1000);
        await client.query("INSERT INTO inbox (vk_user_id, item) VALUES ($1, $2::jsonb)", [id, JSON.stringify({ kind: "rank_reward", rank: r.name, gold: r.gold, gems: r.gems })]);
        await client.query("UPDATE players SET rank_reward_date = $2 WHERE vk_user_id = $1", [id, today]);
        await client.query("COMMIT");
        return json(res, 200, { ok: true, rank: r.name, gold: r.gold, gems: r.gems });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    /* ================= КАСТОМНЫЙ КОНТЕНТ (админка) ================= */

    // Публично: выданные игроку предметы
    if (req.method === "GET" && req.url === "/api/inbox") {      const result = await pool.query(
        "SELECT id, item FROM inbox WHERE vk_user_id = $1 AND claimed = false ORDER BY created_at ASC",
        [id]
      );
      return json(res, 200, { items: result.rows.map(r => r.item) });
    }

    // Забрать предметы из inbox
    if (req.method === "POST" && req.url === "/api/inbox/claim") {
      const result = await pool.query(
        "UPDATE inbox SET claimed = true WHERE vk_user_id = $1 AND claimed = false RETURNING item",
        [id]
      );
      return json(res, 200, { items: result.rows.map(r => r.item) });
    }

    /* ---- Чат ---- */
    if (req.method === "GET" && req.url === "/api/chat/messages") {
      const result = await pool.query(`
        SELECT m.id, m.vk_user_id, m.user_name, m.text, m.created_at, p.avatar_url,
               (md.vk_user_id IS NOT NULL) AS is_mod
        FROM chat_messages m
        LEFT JOIN players p ON p.vk_user_id = m.vk_user_id
        LEFT JOIN moderators md ON md.vk_user_id = m.vk_user_id
        ORDER BY m.id DESC LIMIT 100
      `);
      const messages = result.rows.reverse().map(r => ({
        id: Number(r.id),
        userId: Number(r.vk_user_id),
        userName: r.user_name,
        avatar: r.avatar_url || null,
        text: r.text,
        ts: new Date(r.created_at).getTime(),
        me: Number(r.vk_user_id) === id,
        admin: isAdmin(Number(r.vk_user_id)),
        mod: Boolean(r.is_mod),
      }));
      return json(res, 200, { messages });
    }

    if (req.method === "POST" && req.url === "/api/chat/send") {
      const banUntil = await chatBanUntil(pool, id);
      if (banUntil > 0) {
        const forever = banUntil === Infinity;
        return json(res, 403, { error: "banned", until: forever ? null : banUntil });
      }
      const throttle = chatAllowed(id);
      if (!throttle.ok) return json(res, 429, { error: throttle.code });
      const body = await readBody(req);
      const check = checkMessage(body?.text);
      if (!check.ok) return json(res, 400, { error: check.code });
      const text = check.text;
      // имя и аватар из профиля игрока (если есть)
      const nameRes = await pool.query(
        "SELECT first_name, last_name, avatar_url FROM players WHERE vk_user_id = $1", [id]
      );
      const row = nameRes.rows[0];
      const userName = [row?.first_name, row?.last_name].filter(Boolean).join(" ").trim().slice(0, 40) || "Бродяга";
      const inserted = await pool.query(`
        INSERT INTO chat_messages (vk_user_id, user_name, text) VALUES ($1, $2, $3) RETURNING id, created_at
      `, [id, userName, text]);
      // умеренная уборка: раз в час удаляем сообщения старше 3 дней
      if (!chatLastPrune || Date.now() - chatLastPrune > 3600_000) {
        chatLastPrune = Date.now();
        await pool.query(`DELETE FROM chat_messages WHERE created_at < now() - interval '3 days'`).catch(() => {});
      }
      const created = new Date(inserted.rows[0].created_at).getTime();
      // text обязателен: клиент вставляет этот ответ как своё сообщение сразу, и без
      // текста пузырь показывал имя, а содержимое доезжало только со следующим опросом.
      return json(res, 200, { ok: true, id: Number(inserted.rows[0].id), ts: created, userId: id, userName, avatar: row?.avatar_url || null, text, me: true, admin: isAdmin(id) });
    }

    if (req.method === "DELETE" && req.url?.startsWith("/api/chat/message")) {
      const url = new URL(req.url, "http://localhost");
      const mid = Number(url.searchParams.get("id"));
      if (!Number.isInteger(mid) || mid <= 0) return json(res, 400, { error: "missing_id" });
      // удалить можно своё сообщение (или любое — модератору и владельцу)
      const result = await canModerate(id)
        ? await pool.query("DELETE FROM chat_messages WHERE id = $1 RETURNING id", [mid])
        : await pool.query("DELETE FROM chat_messages WHERE id = $1 AND vk_user_id = $2 RETURNING id", [mid, id]);
      return json(res, 200, { ok: result.rowCount > 0 });
    }

    /* ---- Гильдии ---- */
    // Уровень гильдии из опыта: level = floor(sqrt(xp/40)) + 1. Формула живёт в
    // tournament.ts, чтобы допуск в сетку и уровень в /api/guild/* не разъехались.
    const guildLevel = (xp) => tournamentGuildLevel(xp);

    // Моя гильдия (с участниками) или null
    if (req.method === "GET" && req.url === "/api/guild/mine") {
      const mem = await pool.query(
        `SELECT gm.guild_id, gm.role, gm.goal_claimed FROM guild_members gm WHERE gm.vk_user_id = $1`,
        [id]
      );
      if (!mem.rows.length) return json(res, 200, { guild: null });
      const gid = mem.rows[0].guild_id;
      const g = await pool.query(
        `SELECT id, name, tag, owner_id, xp, goal_key, goal_value, goal_target, created_at FROM guilds WHERE id = $1`, [gid]
      );
      const guild = g.rows[0];
      if (!guild) return json(res, 200, { guild: null });
      const members = await pool.query(
        `SELECT gm.vk_user_id, gm.role, gm.goal_claimed, p.first_name, p.last_name, p.avatar_url,
                (p.state->'profile'->>'level')::int AS level
         FROM guild_members gm JOIN players p ON p.vk_user_id = gm.vk_user_id
         WHERE gm.guild_id = $1 ORDER BY (gm.role = 'owner') DESC, gm.joined_at ASC`,
        [gid]
      );
      return json(res, 200, {
        guild: {
          id: guild.id,
          name: guild.name,
          tag: guild.tag,
          ownerId: Number(guild.owner_id),
          xp: Number(guild.xp),
          level: guildLevel(Number(guild.xp)),
          goalKey: guild.goal_key,
          goalValue: Number(guild.goal_value),
          goalTarget: Number(guild.goal_target),
          goalClaimed: mem.rows[0].goal_claimed,
          myRole: mem.rows[0].role,
          members: members.rows.map(r => ({
            vk_user_id: Number(r.vk_user_id),
            name: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || "Бродяга",
            avatar_url: r.avatar_url,
            role: r.role,
            level: Number.isFinite(Number(r.level)) ? Number(r.level) : 1,
          })),
        },
      });
    }

    // Поиск гильдий по названию/тегу (для вступления)
    if (req.method === "GET" && req.url?.startsWith("/api/guild/search")) {
      const url = new URL(req.url, "http://localhost");
      const q = safeText(url.searchParams.get("q"), 30);
      if (q.length < 2) return json(res, 200, { items: [] });
      const result = await pool.query(
        `SELECT g.id, g.name, g.tag, g.xp, g.goal_key, g.goal_value, g.goal_target,
                (SELECT count(*) FROM guild_members gm WHERE gm.guild_id = g.id)::int AS members
         FROM guilds g WHERE g.name ILIKE $1 ORDER BY g.xp DESC LIMIT 20`,
        [`%${q}%`]
      );
      return json(res, 200, { items: result.rows.map(r => ({ id: r.id, name: r.name, tag: r.tag, level: guildLevel(Number(r.xp)), members: Number(r.members), goalKey: r.goal_key })) });
    }

    // Создать гильдию
    if (req.method === "POST" && req.url === "/api/guild/create") {
      const body = await readBody(req);
      // Название гильдии видно всем в поиске и в клауне, поэтому мат здесь
      // не цензуруется звёздочками, как в чате, а отвергается целиком.
      const nameCheck = checkGuildName(body?.name);
      if (!nameCheck.ok) return json(res, 400, { error: nameCheck.code });
      const name = nameCheck.text;
      const tag = safeText(body?.tag, 6);
      if (hasBadWords(tag) || hasLink(tag)) return json(res, 400, { error: "name_profanity" });
      const inGuild = await pool.query("SELECT 1 FROM guild_members WHERE vk_user_id = $1", [id]);
      if (inGuild.rows.length) return json(res, 400, { error: "already_in_guild" });
      const dup = await pool.query("SELECT 1 FROM guilds WHERE name = $1", [name]);
      if (dup.rows.length) return json(res, 400, { error: "name_taken" });
      // Гильдия и её владелец появляются одной транзакцией: проигравший гонку за
      // уникальный индекс по vk_user_id иначе остался бы владельцем гильдии без
      // строки в составе.
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // Гарантируем существование игрока в players: FK guilds_owner_id_fkey ссылается
        // на players(vk_user_id). Если игрок ещё не проходил auth (апи редко, но может
        // вызвать создание раньше), INSERT упадёт на FK — upsert создаёт строку заранее.
        await client.query(
          `INSERT INTO players (vk_user_id, first_name, last_name, state)
           VALUES ($1, '', '', '{}'::jsonb)
           ON CONFLICT (vk_user_id) DO NOTHING`,
          [id]
        );
        const created = await client.query(
          `INSERT INTO guilds (name, tag, owner_id) VALUES ($1, $2, $3) RETURNING id`,
          [name, tag, id]
        );
        const member = await client.query(
          `INSERT INTO guild_members (guild_id, vk_user_id, role) VALUES ($1, $2, 'owner') ON CONFLICT DO NOTHING`,
          [created.rows[0].id, id]
        );
        if (!member.rowCount) {
          await client.query("ROLLBACK");
          return json(res, 400, { error: "already_in_guild" });
        }
        await client.query("COMMIT");
        return json(res, 200, { ok: true, guildId: created.rows[0].id });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    // Вступить в гильдию
    if (req.method === "POST" && req.url === "/api/guild/join") {
      const body = await readBody(req);
      const gid = Number(body?.guildId);
      if (!Number.isInteger(gid) || gid <= 0) return json(res, 400, { error: "invalid_guild" });
      const inGuild = await pool.query("SELECT 1 FROM guild_members WHERE vk_user_id = $1", [id]);
      if (inGuild.rows.length) return json(res, 400, { error: "already_in_guild" });
      const g = await pool.query("SELECT id FROM guilds WHERE id = $1", [gid]);
      if (!g.rows.length) return json(res, 400, { error: "not_found" });
      // Гарантируем существование игрока в players (FK guild_members_vk_user_id_fkey).
      await pool.query(
        `INSERT INTO players (vk_user_id, first_name, last_name, state)
         VALUES ($1, '', '', '{}'::jsonb)
         ON CONFLICT (vk_user_id) DO NOTHING`,
        [id]
      );
      const joined = await pool.query(
        `INSERT INTO guild_members (guild_id, vk_user_id, role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING`,
        [gid, id]
      );
      // Строка не вставилась, если игрок уже в гильдии: проверка выше — отдельный
      // запрос, и параллельный join/create мог успеть раньше.
      if (!joined.rowCount) return json(res, 400, { error: "already_in_guild" });
      return json(res, 200, { ok: true });
    }

    // Покинуть гильдию (владелец может передать владение или распустить)
    if (req.method === "POST" && req.url === "/api/guild/leave") {
      const mem = await pool.query("SELECT guild_id, role FROM guild_members WHERE vk_user_id = $1", [id]);
      if (!mem.rows.length) return json(res, 400, { error: "not_in_guild" });
      const gid = mem.rows[0].guild_id;
      if (mem.rows[0].role === "owner") {
        // передать владение старейшему участнику, либо распустить гильдию
        const next = await pool.query(
          `SELECT vk_user_id FROM guild_members WHERE guild_id = $1 AND vk_user_id <> $2 ORDER BY joined_at ASC LIMIT 1`,
          [gid, id]
        );
        if (next.rows.length) {
          // Преемник тоже должен существовать в players (FK guilds_owner_id_fkey).
          await pool.query(
            `INSERT INTO players (vk_user_id, first_name, last_name, state)
             VALUES ($1, '', '', '{}'::jsonb)
             ON CONFLICT (vk_user_id) DO NOTHING`,
            [next.rows[0].vk_user_id]
          );
          await pool.query(`UPDATE guild_members SET role = 'owner' WHERE guild_id = $1 AND vk_user_id = $2`, [gid, next.rows[0].vk_user_id]);
          await pool.query(`UPDATE guilds SET owner_id = $1 WHERE id = $2`, [next.rows[0].vk_user_id, gid]);
        } else {
          await pool.query(`DELETE FROM guilds WHERE id = $1`, [gid]);
          return json(res, 200, { ok: true, disbanded: true });
        }
      }
      await pool.query(`DELETE FROM guild_members WHERE guild_id = $1 AND vk_user_id = $2`, [gid, id]);
      return json(res, 200, { ok: true });
    }

    // Исключить участника (только владелец). Роль officer в схеме есть, но её
    // никто не выдаёт, поэтому до этого момента из гильдии нельзя было выгнать
    // никого — только распустить её уходом владельца.
    if (req.method === "POST" && req.url === "/api/guild/kick") {
      const body = await readBody(req);
      const target = Number(body?.vkUserId);
      if (!Number.isInteger(target) || target <= 0) return json(res, 400, { error: "invalid_user" });
      const mem = await pool.query("SELECT guild_id, role FROM guild_members WHERE vk_user_id = $1", [id]);
      if (!mem.rows.length) return json(res, 400, { error: "not_in_guild" });
      if (mem.rows[0].role !== "owner") return json(res, 403, { error: "not_owner" });
      if (target === id) return json(res, 400, { error: "cannot_kick_self" });
      const removed = await pool.query(
        "DELETE FROM guild_members WHERE guild_id = $1 AND vk_user_id = $2 RETURNING vk_user_id",
        [mem.rows[0].guild_id, target]
      );
      return json(res, 200, { ok: removed.rowCount > 0 });
    }

    // Отчёт о прогрессе (клиент шлёт приросты убийств/золота для общей цели и опыта)
    if (req.method === "POST" && req.url === "/api/guild/progress") {
      const body = await readBody(req);
      const eventId = String(body?.event_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(eventId)) return json(res, 400, { error: "invalid_event_id" });
      // Кап приростов за вызов: клиент шлёт "дельты" убийств/золота, и без потолка
      // можно накрутить гильдейский прогресс до бесконечности и фармить награды.
      // Легитимный игрок никогда не наберёт больше за один отчёт, но кап блокирует
      // ручное дёрганье API с огромными числами.
      let dkills = Math.max(0, Math.floor(Number(body?.kills) || 0));
      let dgold = Math.max(0, Math.floor(Number(body?.gold) || 0));
      if (dkills > 500) dkills = 500;
      if (dgold > 50000) dgold = 50000;
      // Суточный бюджет на участника: кап «на вызов» сам по себе превращается в
      // конвейер (автосейв каждые 15 секунд = 500 убийств × 5760 раз в сутки).
      {
        const budget = guildBudget(id);
        dkills = Math.min(dkills, Math.max(0, GUILD_DAILY_KILLS - budget.kills));
        dgold = Math.min(dgold, Math.max(0, GUILD_DAILY_GOLD - budget.gold));
        if (dkills || dgold) { budget.kills += dkills; budget.gold += dgold; }
      }
      if (!dkills && !dgold) return json(res, 200, { ok: true });
      const mem = await pool.query(
        "SELECT guild_id, role FROM guild_members WHERE vk_user_id = $1", [id]
      );
      if (!mem.rows.length) return json(res, 200, { ok: true, noGuild: true });
      const gid = mem.rows[0].guild_id;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const event = await client.query(
          "INSERT INTO reward_events (event_id, vk_user_id, kind, reward) VALUES ($1, $2, 'game_event', $3::jsonb) ON CONFLICT (event_id) DO NOTHING RETURNING event_id",
          [eventId, id, JSON.stringify({ kind: "guild_progress", kills: dkills, gold: dgold })]
        );
        if (!event.rowCount) {
          await client.query("ROLLBACK");
          return json(res, 200, { ok: true, duplicate: true });
        }
        const g = await client.query("SELECT goal_key, goal_target, goal_value, xp FROM guilds WHERE id = $1 FOR UPDATE", [gid]);
      const guild = g.rows[0];
      if (!guild) { await client.query("ROLLBACK"); return json(res, 200, { ok: true, noGuild: true }); }
      let goalValue = Number(guild.goal_value);
      if (guild.goal_target > 0) {
        const add = guild.goal_key === "gold" ? dgold : dkills;
        goalValue = Math.min(Number(guild.goal_target), goalValue + add);
      }
      const xp = Number(guild.xp) + dkills * 2 + Math.floor(dgold / 50);
      await client.query(
        `UPDATE guilds SET goal_value = $1, xp = $2 WHERE id = $3`,
        [goalValue, xp, gid]
      );
      await client.query("COMMIT");
      return json(res, 200, { ok: true });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    // Задать общую цель гильдии (только владелец)
    if (req.method === "POST" && req.url === "/api/guild/goal/set") {
      const body = await readBody(req);
      const key = body?.goalKey === "gold" ? "gold" : "kills";
      const target = Math.floor(Number(body?.target) || 0);
      if (target < 1) return json(res, 400, { error: "bad_target" });
      // Потолок и раз в сутки: награда за цель больше не зависит от target, но
      // переключение цели обнуляет goal_claimed у всех — без очереди владелец
      // крутил бы «50 кристаллов каждому» каждые несколько секунд.
      if (target > GUILD_GOAL_MAX) return json(res, 400, { error: "target_too_big", max: GUILD_GOAL_MAX });
      const mem = await pool.query("SELECT guild_id, role FROM guild_members WHERE vk_user_id = $1", [id]);
      if (!mem.rows.length) return json(res, 400, { error: "not_in_guild" });
      if (mem.rows[0].role !== "owner") return json(res, 403, { error: "not_owner" });
      const gid = mem.rows[0].guild_id;
      const lastSet = goalSetAt.get(gid);
      if (lastSet && Date.now() - lastSet < GUILD_GOAL_COOLDOWN_MS) {
        return json(res, 429, { error: "goal_too_often", retry_after_sec: Math.ceil((GUILD_GOAL_COOLDOWN_MS - (Date.now() - lastSet)) / 1000) });
      }
      // сброс: новая цель, обнуляем прогресс и флаги получения наград
      await pool.query(
        `UPDATE guilds SET goal_key = $1, goal_target = $2, goal_value = 0 WHERE id = $3`, [key, target, gid]
      );
      await pool.query(`UPDATE guild_members SET goal_claimed = false WHERE guild_id = $1`, [gid]);
      goalSetAt.set(gid, Date.now());
      return json(res, 200, { ok: true });
    }

    // Забрать награду общей цели (когда цель достигнута)
    if (req.method === "POST" && req.url === "/api/guild/goal/claim") {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const mem = await client.query(
          "SELECT guild_id, goal_claimed FROM guild_members WHERE vk_user_id = $1 FOR UPDATE", [id]
        );
        if (!mem.rows.length) { await client.query("ROLLBACK"); return json(res, 400, { error: "not_in_guild" }); }
        const gid = mem.rows[0].guild_id;
        const g = await client.query("SELECT goal_key, goal_value, goal_target, xp FROM guilds WHERE id = $1 FOR UPDATE", [gid]);
        const guild = g.rows[0];
        if (!guild || guild.goal_target <= 0 || Number(guild.goal_value) < Number(guild.goal_target)) {
          await client.query("ROLLBACK");
          return json(res, 400, { error: "goal_not_met" });
        }
        if (mem.rows[0].goal_claimed) {
          await client.query("ROLLBACK");
          return json(res, 400, { error: "already_claimed" });
        }
        // Награда цели привязана к УРОВНЮ гильдии, а не к target: иначе «цель =
        // 1 убийство» выдавалась по target*10 золота, и любой владелец крутил
        // её хоть каждый час (100к цель = миллион золота каждому).
      const level = guildLevel(Number(guild.xp));
      const goalGold = 2_000 * level * level;
      const goalGems = 5 + level;
      await client.query("UPDATE guild_members SET goal_claimed = true WHERE guild_id = $1 AND vk_user_id = $2", [gid, id]);
      await client.query(
        `INSERT INTO inbox (vk_user_id, item) VALUES ($1, $2::jsonb)`,
        [id, JSON.stringify({ kind: "guild_goal", gold: goalGold, gems: goalGems })]
      );
      // Последняя награда → цель обновляется сама: тип чередуется, порог растёт.
      // Кулдаун ручной постановки тоже обновляем, иначе владелец мог бы сразу
      // переставить цель и обнулить прогресс только что заработанной копилки.
      const rest = await client.query(
        "SELECT count(*)::int AS n FROM guild_members WHERE guild_id = $1 AND goal_claimed = false", [gid]
      );
      let renewed: { key: "kills" | "gold"; target: number } | null = null;
      if (Number(rest.rows[0].n) === 0) {
        renewed = nextGuildGoal(guild.goal_key, Number(guild.goal_target));
        await client.query(
          "UPDATE guilds SET goal_key = $1, goal_target = $2, goal_value = 0 WHERE id = $3",
          [renewed.key, renewed.target, gid]
        );
        await client.query("UPDATE guild_members SET goal_claimed = false WHERE guild_id = $1", [gid]);
        goalSetAt.set(gid, Date.now());
      }
      await client.query("COMMIT");
      return json(res, 200, { ok: true, gold: goalGold, gems: goalGems, renewed });
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    // Гилдейский чат
    const myGuild = async () => {
      const mem = await pool.query("SELECT guild_id FROM guild_members WHERE vk_user_id = $1", [id]);
      return mem.rows.length ? mem.rows[0].guild_id : null;
    };

    if (req.method === "GET" && req.url === "/api/guild/chat/messages") {
      const gid = await myGuild();
      if (!gid) return json(res, 200, { messages: [] });
      const result = await pool.query(
        `SELECT m.id, m.vk_user_id, m.user_name, m.text, m.created_at, p.avatar_url,
                (md.vk_user_id IS NOT NULL) AS is_mod
         FROM guild_chat_messages m
         LEFT JOIN players p ON p.vk_user_id = m.vk_user_id
         LEFT JOIN moderators md ON md.vk_user_id = m.vk_user_id
         WHERE m.guild_id = $1 ORDER BY m.id DESC LIMIT 100`, [gid]
      );
      const messages = result.rows.reverse().map(r => ({
        id: Number(r.id),
        userId: Number(r.vk_user_id),
        userName: r.user_name,
        avatar: r.avatar_url || null,
        text: r.text,
        ts: new Date(r.created_at).getTime(),
        me: Number(r.vk_user_id) === id,
        admin: isAdmin(Number(r.vk_user_id)),
        mod: Boolean(r.is_mod),
      }));
      return json(res, 200, { messages });
    }

    if (req.method === "POST" && req.url === "/api/guild/chat/send") {
      const gid = await myGuild();
      if (!gid) return json(res, 403, { error: "not_in_guild" });
      const banUntil = await chatBanUntil(pool, id);
      if (banUntil > 0) {
        const forever = banUntil === Infinity;
        return json(res, 403, { error: "banned", until: forever ? null : banUntil });
      }
      const throttle = chatAllowed(`g${id}`);
      if (!throttle.ok) return json(res, 429, { error: throttle.code });
      const body = await readBody(req);
      const check = checkMessage(body?.text);
      if (!check.ok) return json(res, 400, { error: check.code });
      const text = check.text;
      const nameRes = await pool.query("SELECT first_name, last_name, avatar_url FROM players WHERE vk_user_id = $1", [id]);
      const row = nameRes.rows[0];
      const userName = [row?.first_name, row?.last_name].filter(Boolean).join(" ").trim().slice(0, 40) || "Бродяга";
      const inserted = await pool.query(
        `INSERT INTO guild_chat_messages (guild_id, vk_user_id, user_name, text) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
        [gid, id, userName, text]
      );
      // text — как в глобальном чате: optimistic-пузырь без него пустой до опроса.
      return json(res, 200, {
        ok: true, id: Number(inserted.rows[0].id), userId: id,
        ts: new Date(inserted.rows[0].created_at).getTime(), userName, avatar: row?.avatar_url || null, text, me: true, admin: isAdmin(id),
      });
    }

    if (req.method === "DELETE" && req.url?.startsWith("/api/guild/chat/message")) {
      const url = new URL(req.url, "http://localhost");
      const mid = Number(url.searchParams.get("id"));
      if (!Number.isInteger(mid) || mid <= 0) return json(res, 400, { error: "missing_id" });
      const gid = await myGuild();
      if (!gid) return json(res, 403, { error: "not_in_guild" });
      // своё сообщение, либо модератор/владелец
      const result = await canModerate(id)
        ? await pool.query("DELETE FROM guild_chat_messages WHERE id = $1 AND guild_id = $2 RETURNING id", [mid, gid])
        : await pool.query("DELETE FROM guild_chat_messages WHERE id = $1 AND guild_id = $2 AND vk_user_id = $3 RETURNING id", [mid, gid, id]);
      return json(res, 200, { ok: result.rowCount > 0 });
    }

    /* ---- Гильдейский турнир: сетка между гильдиями, бои по снимкам билда ---- */
    // Исход считает сервер по сиду пары, поэтому «нажать бой» — это просмотр уже
    // проигранного боя, а не попытка его выиграть. Фазы переводит тик ensurePhase
    // ниже, плюс тот же вызов остаётся на запросах состояния и боя.
    if (req.method === "GET" && req.url === "/api/tournament/state") {
      if (!allowedRequest(`tourn:${id}`, 120)) return json(res, 429, { error: "too_many" });
      return json(res, 200, await tournamentState(pool, id));
    }

    if (req.method === "POST" && req.url === "/api/tournament/register") {
      if (!allowedRequest(`tourn_reg:${id}`, 20)) return json(res, 429, { error: "too_many" });
      // Бан не даёт ни заявить гильдию, ни сыграть бой: иначе удаление и новая
      // гильдия превращались бы в обход модерации через турнирные награды.
      if (await chatBanUntil(pool, id) > 0) return json(res, 403, { error: "banned" });
      const result = await registerGuild(pool, id);
      return json(res, result.ok ? 200 : 400, result);
    }

    if (req.method === "POST" && req.url === "/api/tournament/start") {
      if (!allowedRequest(`tourn_start:${id}`, 20)) return json(res, 429, { error: "too_many" });
      if (await chatBanUntil(pool, id) > 0) return json(res, 403, { error: "banned" });
      const result = await closeRegistration(pool, id);
      return json(res, result.ok ? 200 : 400, result);
    }

    if (req.method === "POST" && req.url === "/api/tournament/fight") {
      if (!allowedRequest(`tourn_fight:${id}`, 60)) return json(res, 429, { error: "too_many" });
      if (await chatBanUntil(pool, id) > 0) return json(res, 403, { error: "banned" });
      const body = await readBody(req);
      const duelId = Number(body?.duelId);
      if (!Number.isInteger(duelId) || duelId <= 0) return json(res, 400, { error: "missing_duel" });
      const result = await fightDuel(pool, id, duelId);
      if (!result.ok) return json(res, 400, { error: result.error });
      return json(res, 200, { ok: true, duel: result.duel, result: result.result ?? null, fighters: result.fighters ?? null });
    }

    /* ---- Жалобы игроков (правила VK Mini Apps 2.5.2–2.5.3) ---- */
    // Автоматического фильтра недостаточно: при постмодерации обязана быть
    // возможность пожаловаться, а разбор — уложиться в 48 часов. Текст
    // сохраняется снимком: сообщение живёт 3 дня, жалоба может прийти позже.
    if (req.method === "POST" && req.url === "/api/chat/report") {
      if (!allowedRequest(`report:${id}`, 20)) return json(res, 429, { error: "too_many" });
      const body = await readBody(req);
      const kind = body?.kind === "guild" ? "guild" : body?.kind === "chat" ? "chat" : body?.kind === "dm" ? "dm" : null;
      const mid = Number(body?.messageId);
      if (!kind || !Number.isInteger(mid) || mid <= 0) return json(res, 400, { error: "bad_request" });
      let authorId = 0;
      let text = "";
      if (kind === "chat") {
        const found = await pool.query("SELECT vk_user_id, text FROM chat_messages WHERE id = $1", [mid]);
        if (!found.rows[0]) return json(res, 404, { error: "not_found" });
        authorId = Number(found.rows[0].vk_user_id);
        text = String(found.rows[0].text);
      } else if (kind === "guild") {
        const gid = await myGuild();
        if (!gid) return json(res, 403, { error: "not_in_guild" });
        const found = await pool.query("SELECT vk_user_id, text FROM guild_chat_messages WHERE id = $1 AND guild_id = $2", [mid, gid]);
        if (!found.rows[0]) return json(res, 404, { error: "not_found" });
        authorId = Number(found.rows[0].vk_user_id);
        text = String(found.rows[0].text);
      } else {
        // Личное сообщение: жаловаться может только участник диалога, иначе любой
        // игрок «сдавал» бы чужую переписку по угаданному id.
        const msg = await dmForReport(pool, mid);
        if (!msg) return json(res, 404, { error: "not_found" });
        if (msg.fromId !== id && msg.toId !== id) return json(res, 403, { error: "not_participant" });
        authorId = msg.fromId;
        text = msg.text;
      }
      if (authorId === id) return json(res, 400, { error: "self" });
      await pool.query(`
        INSERT INTO content_reports (kind, message_id, reporter_vk_id, author_vk_id, content, reason)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (kind, message_id, reporter_vk_id) DO NOTHING
      `, [kind, mid, id, authorId, text.slice(0, 200), safeText(body?.reason, 120)]);
      return json(res, 200, { ok: true });
    }

    /* ---- Личная почта: диалоги 1:1 между игроками ---- */
    // Правила те же, что в чате: бан, троттлинг, фильтр мата и ссылок. Жалоба на
    // сообщение уходит модераторам, а если автор — модератор, то владельцу.
    if (req.method === "GET" && req.url === "/api/dm/threads") {
      if (!allowedRequest(`dm_threads:${id}`, 120)) return json(res, 429, { error: "too_many" });
      return json(res, 200, { threads: await dmThreads(pool, id) });
    }

    if (req.method === "GET" && req.url?.startsWith("/api/dm/messages")) {
      const url = new URL(req.url, "http://localhost");
      const peer = Number(url.searchParams.get("with"));
      if (!Number.isInteger(peer) || peer <= 0) return json(res, 400, { error: "bad_request" });
      return json(res, 200, { messages: await dmMessages(pool, id, peer) });
    }

    if (req.method === "POST" && req.url === "/api/dm/send") {
      const banUntil = await chatBanUntil(pool, id);
      if (banUntil > 0) {
        const forever = banUntil === Infinity;
        return json(res, 403, { error: "banned", until: forever ? null : banUntil });
      }
      const throttle = chatAllowed(`d${id}`);
      if (!throttle.ok) return json(res, 429, { error: throttle.code });
      const body = await readBody(req);
      const to = Number(body?.to);
      if (!Number.isInteger(to) || to <= 0) return json(res, 400, { error: "bad_request" });
      if (to === id) return json(res, 400, { error: "self" });
      const check = checkMessage(body?.text);
      if (!check.ok) return json(res, 400, { error: check.code });
      if (!(await playerExists(pool, to))) return json(res, 404, { error: "no_such_player" });
      const inserted = await dmInsert(pool, id, to, check.text);
      return json(res, 200, { ok: true, id: inserted.id, ts: inserted.ts, fromId: id, toId: to, text: check.text, me: true });
    }

    if (req.method === "DELETE" && req.url?.startsWith("/api/dm/message")) {
      const url = new URL(req.url, "http://localhost");
      const mid = Number(url.searchParams.get("id"));
      if (!Number.isInteger(mid) || mid <= 0) return json(res, 400, { error: "missing_id" });
      return json(res, 200, { ok: await dmDelete(pool, id, mid, await canModerate(id)) });
    }

    /* ---- Админка: владельцу всё, модератору — только модерация ---- */
    if (req.url?.startsWith("/api/admin/")) {
      // Модератору открыт короткий список маршрутов; всё новое по умолчанию
      // закрыто, поэтому новый админский роут не станет модераторским сам собой.
      const moderationRoute = (req.method === "GET" && (req.url === "/api/admin/reports" || req.url?.startsWith("/api/admin/bans")))
        || (req.method === "POST" && (req.url === "/api/admin/reports/resolve" || req.url === "/api/admin/ban"))
        || (req.method === "DELETE" && (req.url?.startsWith("/api/admin/ban")
          || req.url?.startsWith("/api/admin/chat")
          || req.url?.startsWith("/api/admin/guild-chat")
          || req.url?.startsWith("/api/admin/dm")));
      const admin = isAdmin(id);
      if (!admin && !(moderationRoute && await isModerator(pool, id))) return json(res, 403, { error: "forbidden" });

      // Снять все сессионные токены игрока (например, после жалобы на угнанный
      // аккаунт). Пока REQUIRE_SESSION_TOKEN=0 это снимает только токены: клиент
      // старого бандла вернётся по подписи VK и получит новый токен.
      if (req.method === "POST" && req.url === "/api/admin/sessions/revoke") {
        const body = await readBody(req);
        const target = Number(body?.vk_user_id) || id;
        let revoked = 0;
        for (const [token, entry] of sessionTokens) {
          if ((entry as { userId: number }).userId === target) { dropSession(token, target); revoked++; }
        }
        liveTokenByUser.delete(target);
        console.warn(`[admin] sessions revoked admin=${id} target=${target} count=${revoked}`);
        return json(res, 200, { ok: true, revoked });
      }

      // Счётчик rewarded-ads. У VK нет серверного postback'а за показ, так что
      // это единственный точный источник по выдачам; показы и eCPM смотрятся в
      // кабинете рекламы. kind пишется как его прислал клиент, поэтому сюда же
      // падают и попытки выдумать слот (белого списка reward_kind пока нет).
      if (req.method === "GET" && req.url === "/api/admin/ads") {
        const kinds = await pool.query(`
          SELECT COALESCE(reward->>'kind', '?') AS kind,
                 COUNT(*)::int AS claims,
                 COUNT(DISTINCT vk_user_id)::int AS players,
                 COALESCE(SUM((reward->>'gold')::int), 0)::int AS gold,
                 COALESCE(SUM((reward->>'xp')::int), 0)::int AS xp,
                 COALESCE(SUM((reward->>'potions')::int), 0)::int AS potions,
                 COALESCE(SUM((reward->>'shards')::int), 0)::int AS shards,
                 to_char(MAX(created_at), 'YYYY-MM-DD HH24:MI') AS last
            FROM reward_events
           WHERE kind = 'rewarded_ad'
           GROUP BY 1
           ORDER BY claims DESC`);
        const days = await pool.query(`
          SELECT to_char(created_at::date, 'MM-DD') AS day,
                 COALESCE(reward->>'kind', '?') AS kind,
                 COUNT(*)::int AS claims,
                 COUNT(DISTINCT vk_user_id)::int AS players
            FROM reward_events
           WHERE kind = 'rewarded_ad' AND created_at > now() - interval '14 days'
           GROUP BY 1, 2
           ORDER BY 1 DESC, claims DESC`);
        const last24 = await pool.query(`
          SELECT COUNT(*)::int AS claims, COUNT(DISTINCT vk_user_id)::int AS players
            FROM reward_events
           WHERE kind = 'rewarded_ad' AND created_at > now() - interval '24 hours'`);
        return json(res, 200, {
          kinds: kinds.rows,
          days: days.rows,
          last24: last24.rows[0] ?? { claims: 0, players: 0 },
        });
      }

      // Прочитать конфиг баланса
      if (req.method === "GET" && req.url === "/api/admin/balance") {
        const result = await pool.query("SELECT config FROM game_config WHERE id = 1");
        return json(res, 200, { config: result.rows[0]?.config || {} });
      }

      // Сохранить конфиг баланса (баланс + пулы дропа)
      if (req.method === "POST" && req.url === "/api/admin/balance") {
        const body = await readBody(req);
        const config = body?.config && typeof body.config === "object" ? body.config : {};
        if (JSON.stringify(config).length > 256 * 1024) return json(res, 400, { error: "config_too_large" });
        await pool.query(`
          INSERT INTO game_config (id, config, updated_at)
          VALUES (1, $1::jsonb, now())
          ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = now()
        `, [JSON.stringify(config)]);
        return json(res, 200, { ok: true });
      }

      if (req.method === "GET" && req.url === "/api/admin/content") {
        const result = await pool.query(
          "SELECT id, kind, name, data, drop_chance, enabled, updated_at FROM custom_content ORDER BY updated_at DESC"
        );
        return json(res, 200, { items: result.rows });
      }

      if (req.method === "POST" && req.url === "/api/admin/content") {
        const body = await readBody(req);
        const cid = safeText(body.id, 40) || `c${Date.now()}`;
        const kind = body.kind === "set" ? "set" : "item";
        const name = safeText(body.name, 60);
        const data = body.data && typeof body.data === "object" ? body.data : {};
        const dropChance = Math.max(0, Math.min(100, Number(body.drop_chance) || 0));
        const enabled = body.enabled !== false;
        if (!name || !data) return json(res, 400, { error: "invalid_content" });
        if (JSON.stringify(data).length > 16 * 1024) return json(res, 400, { error: "content_too_large" });
        await pool.query(`
          INSERT INTO custom_content (id, kind, name, data, drop_chance, enabled, updated_at)
          VALUES ($1, $2, $3, $4::jsonb, $5, $6, now())
          ON CONFLICT (id) DO UPDATE SET
            kind = EXCLUDED.kind, name = EXCLUDED.name, data = EXCLUDED.data,
            drop_chance = EXCLUDED.drop_chance, enabled = EXCLUDED.enabled,
            updated_at = now()
        `, [cid, kind, name, JSON.stringify(data), dropChance, enabled]);
        return json(res, 200, { ok: true, id: cid });
      }

      if (req.method === "DELETE" && req.url?.startsWith("/api/admin/content")) {
        const url = new URL(req.url, "http://localhost");
        const cid = url.searchParams.get("id");
        if (!cid) return json(res, 400, { error: "missing_id" });
        await pool.query("DELETE FROM custom_content WHERE id = $1", [cid]);
        return json(res, 200, { ok: true });
      }

      // Модерация чата: удалить любое сообщение (владелец или модератор)
      if (req.method === "DELETE" && req.url?.startsWith("/api/admin/chat")) {
        const url = new URL(req.url, "http://localhost");
        const mid = Number(url.searchParams.get("id"));
        if (!Number.isInteger(mid) || mid <= 0) return json(res, 400, { error: "missing_id" });
        const result = await pool.query("DELETE FROM chat_messages WHERE id = $1 RETURNING id", [mid]);
        return json(res, 200, { ok: result.rowCount > 0 });
      }

      // Чат гильдии: жалоба может прийти из гильдии, в которой модератора нет,
      // поэтому удаление идёт отдельным маршрутом, а не через /api/guild/chat.
      if (req.method === "DELETE" && req.url?.startsWith("/api/admin/guild-chat")) {
        const url = new URL(req.url, "http://localhost");
        const mid = Number(url.searchParams.get("id"));
        if (!Number.isInteger(mid) || mid <= 0) return json(res, 400, { error: "missing_id" });
        const result = await pool.query("DELETE FROM guild_chat_messages WHERE id = $1 RETURNING id", [mid]);
        return json(res, 200, { ok: result.rowCount > 0 });
      }

      // Личная почта: удалить сообщение, на которое пожаловались.
      if (req.method === "DELETE" && req.url?.startsWith("/api/admin/dm")) {
        const url = new URL(req.url, "http://localhost");
        const mid = Number(url.searchParams.get("id"));
        if (!Number.isInteger(mid) || mid <= 0) return json(res, 400, { error: "missing_id" });
        return json(res, 200, { ok: await dmDelete(pool, id, mid, true) });
      }

      // Баны чата: по умолчанию активные, ?all=1 — история (включая истёкшие).
      if (req.method === "GET" && req.url?.startsWith("/api/admin/bans")) {
        const url = new URL(req.url, "http://localhost");
        return json(res, 200, { items: await listBans(pool, url.searchParams.get("all") === "1") });
      }

      // Жалобы игроков: сначала открытые, свежайшие сверху. Модератору приходят
      // только жалобы на обычных игроков: на модераторов и на владельца их видит
      // владелец, поэтому модератор не может «разобрать» жалобу на себя.
      if (req.method === "GET" && req.url === "/api/admin/reports") {
        return json(res, 200, { items: await listReports(pool, viewerOf(id)) });
      }

      // Разобрать жалобу: { id }. Сообщение удаляется своим DELETE-роутом,
      // здесь только закрывается обращение, чтобы оно не висело в списке.
      if (req.method === "POST" && req.url === "/api/admin/reports/resolve") {
        const body = await readBody(req);
        const rid = Number(body?.id);
        if (!Number.isInteger(rid) || rid <= 0) return json(res, 400, { error: "bad_request" });
        return json(res, 200, { ok: await resolveReport(pool, rid, viewerOf(id)) });
      }

      // Забанить: { vk_user_id, days?, reason? } (days = 0/null → вечно)
      if (req.method === "POST" && req.url === "/api/admin/ban") {
        const body = await readBody(req);
        const targetId = Number(body.vk_user_id);
        if (!Number.isInteger(targetId) || targetId <= 0) return json(res, 400, { error: "invalid_target" });
        if (targetId === id) return json(res, 400, { error: "cannot_ban_self" });
        // Модератор не банит владельца и других модераторов: иначе модератор
        // мог бы убрать из чата того, кто его назначил.
        if (!admin && await isProtected(pool, targetId, adminIdList)) return json(res, 403, { error: "protected_target" });
        const days = Math.floor(Number(body.days) || 0);
        const reason = safeText(body.reason, 120);
        await pool.query(`
          INSERT INTO players (vk_user_id, first_name, last_name, state)
          VALUES ($1, '', '', '{}'::jsonb)
          ON CONFLICT (vk_user_id) DO NOTHING
        `, [targetId]);
        const bannedUntil = days > 0 ? new Date(Date.now() + days * 86400000) : null;
        await pool.query(`
          INSERT INTO chat_bans (vk_user_id, banned_until, reason, admin_id) VALUES ($1, $2, $3, $4)
        `, [targetId, bannedUntil, reason, id]);
        return json(res, 200, { ok: true, until: bannedUntil ? bannedUntil.getTime() : null });
      }

      // Разбанить
      if (req.method === "DELETE" && req.url?.startsWith("/api/admin/ban")) {
        const url = new URL(req.url, "http://localhost");
        const targetId = Number(url.searchParams.get("vk_user_id"));
        if (!Number.isInteger(targetId) || targetId <= 0) return json(res, 400, { error: "invalid_target" });
        if (!admin && await isProtected(pool, targetId, adminIdList)) return json(res, 403, { error: "protected_target" });
        await pool.query("DELETE FROM chat_bans WHERE vk_user_id = $1", [targetId]);
        return json(res, 200, { ok: true });
      }

      // Модераторы: назначает и снимает только владелец, без правки .env и рестарта.
      if (req.method === "GET" && req.url === "/api/admin/moderators") {
        return json(res, 200, { items: await listModerators(pool) });
      }

      if (req.method === "POST" && req.url === "/api/admin/moderators") {
        const body = await readBody(req);
        const targetId = Number(body?.vk_user_id);
        if (!Number.isInteger(targetId) || targetId <= 0) return json(res, 400, { error: "invalid_target" });
        if (targetId === id) return json(res, 400, { error: "already_admin" });
        // Строка игрока нужна для внешнего ключа: модератором может стать и тот,
        // кто ещё ни разу не заходил в игру.
        await pool.query(`
          INSERT INTO players (vk_user_id, first_name, last_name, state)
          VALUES ($1, '', '', '{}'::jsonb)
          ON CONFLICT (vk_user_id) DO NOTHING
        `, [targetId]);
        await pool.query(
          "INSERT INTO moderators (vk_user_id, added_by) VALUES ($1, $2) ON CONFLICT (vk_user_id) DO NOTHING",
          [targetId, id]
        );
        return json(res, 200, { ok: true, items: await listModerators(pool) });
      }

      if (req.method === "DELETE" && req.url?.startsWith("/api/admin/moderators")) {
        const url = new URL(req.url, "http://localhost");
        const targetId = Number(url.searchParams.get("vk_user_id"));
        if (!Number.isInteger(targetId) || targetId <= 0) return json(res, 400, { error: "invalid_target" });
        await pool.query("DELETE FROM moderators WHERE vk_user_id = $1", [targetId]);
        return json(res, 200, { ok: true });
      }

      // Поиск игроков по имени/VK ID
      if (req.method === "GET" && req.url?.startsWith("/api/admin/players")) {
        const url = new URL(req.url, "http://localhost");
        const q = safeText(url.searchParams.get("q"), 40);
        if (q.length < 2) return json(res, 200, { items: [] });
        const isNum = /^\d+$/.test(q);
        const result = await pool.query(`
          SELECT vk_user_id, first_name, last_name, avatar_url, mmr, wins, losses
          FROM players
          WHERE ${isNum ? "vk_user_id::text LIKE $1" : "(first_name || ' ' || last_name) ILIKE $1"}
          ORDER BY updated_at DESC LIMIT 10
        `, [`%${q}%`]);
        return json(res, 200, { items: result.rows });
      }

      // Выдать предмет игроку (кладёт в inbox)
      if (req.method === "POST" && req.url === "/api/admin/grant") {
        const body = await readBody(req);
        const targetId = Number(body.vk_user_id);
        const item = body.item && typeof body.item === "object" ? body.item : null;
        if (!Number.isInteger(targetId) || targetId <= 0 || !item) return json(res, 400, { error: "invalid_grant" });
        if (JSON.stringify(item).length > 16 * 1024) return json(res, 400, { error: "item_too_large" });
        // Создаём строку игрока, если её ещё нет (чтобы можно было дарить по VK ID даже новичку,
        // который ещё ни разу не заходил в игру). Остальные поля — дефолты.
        await pool.query(`
          INSERT INTO players (vk_user_id, first_name, last_name, state)
          VALUES ($1, '', '', '{}'::jsonb)
          ON CONFLICT (vk_user_id) DO NOTHING
        `, [targetId]);
        await pool.query("INSERT INTO inbox (vk_user_id, item) VALUES ($1, $2::jsonb)", [targetId, JSON.stringify(item)]);
        return json(res, 200, { ok: true });
      }
    }

    return json(res, 404, { error: "not_found" });
  } catch (error) {
    const status = Number(error?.status) || (error?.message === "invalid json" ? 400 : error?.message === "payload too large" ? 413 : 500);
    console.error(`[api] ${req.method} ${req.url} → ${status}:`, error?.message || error);
    return json(res, status, { error: status === 500 ? "internal_error" : (error?.message || "bad_request") });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Abyss API listening on 127.0.0.1:${port}`);
  console.log(`[api] сборка ${BUILD.commit}${BUILD.dirty ? "-dirty" : ""} · ${BUILD.branch} · коммит от ${BUILD.commitDate || "?"}`);
  // Порт слушает только localhost, поэтому X-Forwarded-For приходит от nginx и
  // доверять ему можно. Если сервер когда-нибудь выедет наружу без прокси,
  // TRUST_PROXY=0 обязан быть в окружении — иначе лимит 600 запросов/мин
  // считается по подделанному заголовку и не защищает ни от чего.
  if (!TRUST_PROXY) console.log("[api] TRUST_PROXY=0: rate limit считается по сокету");
  if (!process.env.ADMIN_VK_IDS) {
    console.warn("[api] ADMIN_VK_IDS не задан — админкой считается запасной VK ID из кода. Задайте переменную окружения, список админов попадает в логи и бандл.");
  }
  if (!process.env.VK_APP_SECRET) console.warn("[api] VK_APP_SECRET не задан — авторизация отключена, все приватные эндпоинты вернут 401.");
  if (!process.env.DUEL_TICKET_SECRET) console.log("[api] DUEL_TICKET_SECRET не задан — билеты дуэлей подписываются VK_APP_SECRET.");
  console.log(REQUIRE_SESSION_TOKEN
    ? "[api] REQUIRE_SESSION_TOKEN=1: писать по подписи VK нельзя, только отзываемыми сессионными токенами"
    : "[api] REQUIRE_SESSION_TOKEN=0: принимаем и подпись VK (старые бандлы). Когда все игроки перезагрузятся — ставь 1, и тогда токены можно будет отзывать по-настоящему.");
});

// Периодическая чистка throttles (memory leak fix)
setInterval(() => {
  const now = Date.now();
  for (const [key] of rateBuckets) {
    const bucket = rateBuckets.get(key);
    if (now - bucket.startedAt > 120_000) rateBuckets.delete(key);
  }
  for (const [token, entry] of sessionTokens) {
    const rec = entry as { expiresAt: number; userId: number };
    if (now - rec.expiresAt > 0) dropSession(token, rec.userId);
  }
  for (const [key] of chatThrottle) {
    const rec = chatThrottle.get(key);
    if (now - rec.hourStart > 7200_000) chatThrottle.delete(key);
  }
}, 3600_000);

// Гильдейский турнир: фазы двигаются и по запросам, но если дедлайн раунда
// пришёлся на время без игроков, сетка встанет до чьего-нибудь открытия экрана.
// Тик раз в минуту стоит один короткий транзакт и не даёт машине фаз встать.
setInterval(() => {
  ensurePhase(pool).catch((e) => console.error("[tournament] ensurePhase failed:", e?.message || e));
}, 60_000).unref();

// Graceful shutdown
function shutdown(signal) {
  console.log(`[shutdown] ${signal} received, closing server...`);
  server.close(() => {
    console.log("[shutdown] HTTP server closed.");
    pool.end().then(() => {
      console.log("[shutdown] PostgreSQL pool closed.");
      process.exit(0);
    }).catch((err) => {
      console.error("[shutdown] Error closing pool:", err);
      process.exit(1);
    });
  });
  // Force exit after 10s
  setTimeout(() => {
    console.error("[shutdown] Forced exit after timeout");
    process.exit(1);
  }, 10000);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
