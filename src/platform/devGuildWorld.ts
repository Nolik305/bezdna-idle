/**
 * Dev-мир гильдейского турнира: тестовые гильдии с ботами, чтобы сетку можно
 * было пощупать в браузере — без сервера и без VK-авторизации.
 *
 * Составы придуманы, а остальное настоящее: бои считает `resolveDuel` по
 * снимкам билдов, сетку и тай-брейки — общие правила из `tournamentRules.ts`.
 * От прод-машины отличаются только сроки фаз (секунды вместо суток) и тем, что
 * после финала сразу стартует новый цикл: иначе проверку пришлось бы
 * перезапускать руками каждые пять минут.
 */
import { duelPower, duelSeed, resolveDuel, type SimFighter } from "../game/duelSim";
import { mulberry32, skillsFor } from "../game/data";
import { duelSnapshot, loadGame, newGame } from "../game/logic";
import { buildBracket, guildLevel, matchWinner, MIN_ROSTER, pairRoster, rosterCap } from "../game/tournamentRules";
import type { ClassId } from "../game/types";
import type { FriendRow, GuildInfo, GuildMember, PlayerCardData, PlayerGearRow, TournDuel, TournFightResult, TournGuild, TournMatch, TournState } from "./vk";

const SAVED_V = 3;
const KEY = "bezdna-dev-tournament-v1";
const WORLD_SEED = 20261209;

/** Фаза в минутах, а не в сутках: сутки на раунд в браузере не высиживают. */
const REG_SEC = 180;
const ROUND_SEC = 90;
/** Досрочное закрытие разрешено не раньше, чем все боты успели подать: раньше
 *  сетка закрывалась бы без половины гильдий. */
const EARLY_SEC = 120;
/** Пауза после финала: экран чемпиона нужно успеть разобрать руками. */
const FINAL_SEC = 180;
const ME_VK = 1_000_000_001;
const MY_GUILD_ID = 1;
/** Сетка из восьми гильдий — всегда три раунда, от этого зависит длина цикла. */
const ROUNDS_IN_CYCLE = 3;
const CYCLE_SEC = REG_SEC + ROUNDS_IN_CYCLE * ROUND_SEC + FINAL_SEC;

interface GuildDef {
  name: string;
  tag: string;
  /** Уровень гильдии задаёт кап отряда: cap = 10 + 5 * (level - 1). */
  level: number;
  count: number;
  /** Разброс уровней бойцов: от слабого поля к сильному. */
  from: number;
  to: number;
}

const GUILD_DEFS: GuildDef[] = [
  { name: "Твой Отряд", tag: "MINE", level: 4, count: 9, from: 8, to: 18 },
  { name: "Пепельный Легион", tag: "ASH", level: 3, count: 8, from: 12, to: 22 },
  { name: "Ржавый Клинок", tag: "RUST", level: 4, count: 10, from: 16, to: 28 },
  { name: "Ночная Смена", tag: "NIGHT", level: 3, count: 7, from: 20, to: 32 },
  { name: "Стеклянная Стена", tag: "GLASS", level: 5, count: 12, from: 24, to: 38 },
  { name: "Орден Трещины", tag: "CRACK", level: 4, count: 9, from: 28, to: 44 },
  { name: "Пыль и Зубы", tag: "DUST", level: 6, count: 13, from: 34, to: 52 },
  { name: "Клан Тяжёлого Дна", tag: "BOTTOM", level: 5, count: 11, from: 40, to: 60 },
];

const NAMES = [
  "Громобой", "Кинжал", "Зубр", "Седой", "Вьюга", "Искра", "Шило", "Гравий",
  "Молот", "Клякса", "Барсук", "Свинец", "Дробовик", "Пеленгас", "Овод", "Пиксель",
  "Krav", "miron4ik", "NoName137", "Тень_На_Стене", "xX_Танк_Xx", "Бублик", "Сопля", "Енош",
  "Лис", "Мрак", "Фарш", "Компрессия", "Юпитер", "Пыж", "mishanya", "Гильотика",
  "Тихий Ветер", "Кабан", "Ведьмак", "Пельмень", "Сова", "Ржавый", "Анекдот", "Гоблин_93",
];

const MAGE_PATHS = [null, "pyro", "cryo"];
const ARCHER_PATHS = [null, "hunt", "beast"];

interface DevBot {
  vk: number;
  name: string;
  classId: ClassId;
  path: string | null;
  level: number;
  seed: number;
}

interface DevGuild {
  id: number;
  name: string;
  tag: string;
  xp: number;
  members: DevBot[];
}

interface DevDuel {
  /** Ключ боя сквозной и переживает цикл, чтобы «просмотренный» бой не сбился. */
  key: string;
  id: number;
  matchId: number;
  idx: number;
  round: number;
  a: number;
  b: number;
  seed: number;
  winner: number;
}

interface DevMatch {
  id: number;
  round: number;
  slot: number;
  guildA: number;
  guildB: number | null;
  bye: boolean;
  scoreA: number;
  scoreB: number;
  winnerGuild: number;
  duels: DevDuel[];
}

interface Saved {
  v: number;
  /** Момент старта первого цикла: от него считаются все фазы. */
  epoch: number;
  /** Мой снимок на момент заявки: с него играется турнир, даже если я переоденусь. */
  frozen: SimFighter | null;
  frozenCycle: number;
  /** Номера циклов, где регистрацию закрыли досрочно. */
  early: number[];
  /** Ключи боёв, которые я уже посмотрел. */
  played: string[];
}

interface Bracket {
  matches: DevMatch[];
  roundCount: number;
  champion: number | null;
}

let worldCache: DevGuild[] | null = null;
let savedCache: Saved | null = null;
let bracketCache: { key: string; value: Bracket } | null = null;
const fighterCache = new Map<number, SimFighter>();
let mySnapCache: { at: number; snap: SimFighter | null } | null = null;

function world(): DevGuild[] {
  if (worldCache) return worldCache;
  const rnd = mulberry32(WORLD_SEED);
  const me = loadGame();
  worldCache = GUILD_DEFS.map((def, gi) => {
    const members: DevBot[] = [];
    if (gi === MY_GUILD_ID - 1) {
      members.push({
        vk: ME_VK,
        name: me.hero?.name || "Герой",
        classId: me.hero?.classId || "mage",
        path: me.path || null,
        level: me.hero?.level || 1,
        seed: 0,
      });
    }
    for (let j = members.length; j < def.count; j++) {
      const classId: ClassId = rnd() < 0.5 ? "mage" : "archer";
      const paths = classId === "mage" ? MAGE_PATHS : ARCHER_PATHS;
      members.push({
        vk: 900_000_000 + gi * 100 + j,
        name: NAMES[(gi * 7 + j * 3) % NAMES.length],
        classId,
        path: paths[Math.floor(rnd() * paths.length)],
        level: Math.max(5, Math.round(def.from + rnd() * (def.to - def.from))),
        seed: duelSeed(`b${gi}:${j}`),
      });
    }
    return { id: gi + 1, name: def.name, tag: def.tag, xp: 40 * (def.level - 1) ** 2, members };
  });
  return worldCache;
}

function guild(id: number): DevGuild | undefined {
  return world().find(g => g.id === id);
}

function memberByVk(vk: number): DevBot | null {
  for (const g of world()) for (const bot of g.members) if (bot.vk === vk) return bot;
  return null;
}

/**
 * Голый билд уровня N слабее игрока с шмотом примерно в 1.6 раза, поэтому бот
 * получает множитель экипировки: он поднимает здоровье и урон, но не задирать
 * крит и скорость вверх, иначе бой превращался бы в проверку формул, а не в турнир.
 */
function botFighter(bot: DevBot): SimFighter {
  const rnd = mulberry32(bot.seed);
  const s = newGame();
  s.hero.classId = bot.classId;
  s.hero.name = bot.name;
  s.hero.level = bot.level;
  s.path = bot.path;
  for (const k of skillsFor(bot.classId, bot.path, bot.level)) s.skills[k.id] = 1 + Math.floor(rnd() * 3);
  const base = duelSnapshot(s);
  const gear = 1 + Math.pow(rnd(), 1.6) * 1.15;
  const roll = rnd();
  const cap = (v: number, max: number) => Math.min(max, v);
  return {
    ...base,
    maxHp: Math.round(base.maxHp * gear * (0.9 + roll * 0.3)),
    dmg: Math.round(base.dmg * gear * (0.9 + roll * 0.2)),
    as: cap(base.as * (0.92 + roll * 0.18), 12),
    crit: cap(base.crit + roll * 0.05, 0.75),
    critDmg: base.critDmg + roll * 0.5,
    lifesteal: cap(base.lifesteal + roll * 0.03, 0.5),
    dodge: cap(base.dodge + roll * 0.04, 0.45),
    block: cap((base.block ?? 0) + roll * 0.04, 0.45),
    armor: Math.round(base.armor * (0.8 + roll * 0.6)),
    resist: cap(base.resist + roll * 0.04, 0.7),
    armorPen: base.armorPen + roll * 0.08,
    magicPen: base.magicPen + roll * 0.08,
    regen: Math.round(base.regen * gear),
    cooldownPct: cap(base.cooldownPct + roll * 0.1, 0.6),
    extraSkillDamagePct: base.extraSkillDamagePct + roll * 0.3,
  };
}

/** Мой настоящий билд: берётся из локального сейва и переснимается не чаще, чем раз в 5 с. */
function myFighter(now = Date.now()): SimFighter | null {
  if (mySnapCache && now - mySnapCache.at < 5000) return mySnapCache.snap;
  let snap: SimFighter | null = null;
  try {
    const s = duelSnapshot(loadGame());
    snap = s.maxHp > 0 && s.as > 0 ? s : null;
  } catch {
    snap = null;
  }
  mySnapCache = { at: now, snap };
  return snap;
}

function fighterOf(bot: DevBot, frozen: SimFighter | null, now: number): SimFighter | null {
  const me = bot.vk === ME_VK;
  if (me && frozen) return frozen;
  const hit = fighterCache.get(bot.vk);
  if (hit) return hit;
  let f: SimFighter | null;
  try {
    f = me ? myFighter(now) : botFighter(bot);
  } catch {
    f = null;
  }
  if (f) fighterCache.set(bot.vk, f);
  return f;
}

function fighterByVk(vk: number, frozen: SimFighter | null, now: number): SimFighter | null {
  const bot = memberByVk(vk);
  return bot ? fighterOf(bot, frozen, now) : null;
}

/** Отряд гильдии на турнир: сильнейшие по мощности, но не больше капа уровня. */
function rosterOf(g: DevGuild, frozen: SimFighter | null, now: number) {
  const rows: { vk: number; power: number; name: string; snapshot: SimFighter }[] = [];
  for (const bot of g.members) {
    const snap = fighterOf(bot, frozen, now);
    if (!snap) continue;
    rows.push({ vk: bot.vk, power: duelPower(snap), name: snap.name, snapshot: snap });
  }
  rows.sort((a, b) => b.power - a.power || a.vk - b.vk);
  return rows.slice(0, rosterCap(guildLevel(g.xp)));
}

function load(): Saved {
  if (savedCache) return savedCache;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) as Saved : null;
    if (parsed && parsed.v === SAVED_V && Number.isFinite(parsed.epoch)) {
      const fill: Partial<Saved> = { frozen: null, frozenCycle: -1, early: [], played: [] };
      savedCache = { ...fill, ...parsed };
      return savedCache;
    }
  } catch { /* битое хранилище = чистый мир */ }
  savedCache = { v: SAVED_V, epoch: Date.now(), frozen: null, frozenCycle: -1, early: [], played: [] };
  persist(savedCache);
  return savedCache;
}

function persist(s: Saved): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* квота: мир и так одноразовый */ }
}

function cycleIndex(now: number): number {
  return Math.max(0, Math.floor((now - load().epoch) / 1000 / CYCLE_SEC));
}

/** Начало текущего цикла и дедлайн регистрации с учётом досрочного закрытия. */
function cycle(now: number): { k: number; start: number; closedAt: number } {
  const s = load();
  const k = cycleIndex(now);
  const start = s.epoch + k * CYCLE_SEC * 1000;
  return { k, start, closedAt: start + (s.early.includes(k) ? EARLY_SEC : REG_SEC) * 1000 };
}

/** Актуальное состояние цикла: замороженный снимок живёт ровно одну сетку. */
function saved(now: number): Saved {
  const s = load();
  if (s.frozen && s.frozenCycle !== cycleIndex(now)) {
    s.frozen = null;
    s.frozenCycle = -1;
    s.played = [];
    persist(s);
    invalidate();
  }
  return s;
}

function invalidate(): void {
  fighterCache.clear();
  bracketCache = null;
}

/**
 * Гильдии, подавшие заявку к моменту `at`: боты — по своему таймеру, я — если
 * заморозился. Список заявок зовётся с `now`, а состав сетки — с дедлайна
 * закрытия: досрочный выключатель не имеет права стирать уже подавших.
 */
function registeredIds(s: Saved, at: number, k: number, start: number): number[] {
  const out: number[] = [];
  for (const g of world()) {
    if (g.id === MY_GUILD_ID) {
      if (s.frozen && s.frozenCycle === k) out.push(g.id);
    } else if (at >= start + g.id * 12_000) out.push(g.id);
  }
  return out;
}

function duelResult(d: { a: { vk: number }; b: { vk: number }; seed: number }, frozen: SimFighter | null, now: number) {
  const fa = fighterByVk(d.a.vk, frozen, now);
  const fb = fighterByVk(d.b.vk, frozen, now);
  if (!fa || !fb) return { winner: d.a.vk, result: null as ReturnType<typeof resolveDuel> | null };
  try {
    const result = resolveDuel(fa, fb, d.seed);
    return { winner: result.winner === 0 ? d.a.vk : d.b.vk, result };
  } catch {
    return { winner: mulberry32(d.seed)() < 0.5 ? d.a.vk : d.b.vk, result: null };
  }
}

/** Полная сетка цикла: исходы детерминированы сидами, поэтому их не надо хранить. */
function bracket(s: Saved, k: number, field: number[], now: number): Bracket {
  const frozen = s.frozen;
  const matches: DevMatch[] = [];
  let matchId = 1;
  let duelId = 1;
  let cur = [...field].sort((a, b) => a - b);
  let round = 1;
  while (cur.length > 1 && round <= 8) {
    const winners: number[] = [];
    for (const [slot, p] of buildBracket(cur, duelSeed(`t${k}:r${round}`)).entries()) {
      const id = matchId++;
      if (p.b == null) {
        matches.push({ id, round, slot, guildA: p.a, guildB: null, bye: true, scoreA: 1, scoreB: 0, winnerGuild: p.a, duels: [] });
        winners.push(p.a);
        continue;
      }
      const ga = guild(p.a)!;
      const gb = guild(p.b)!;
      const ra = rosterOf(ga, frozen, now);
      const rb = rosterOf(gb, frozen, now);
      const duels: DevDuel[] = pairRoster(ra, rb, duelSeed(`m${k}m${id}`)).map((x, idx) => {
        const pair = duelResult(x, frozen, now);
        return { key: `${k}:${id}:${idx}`, id: duelId++, matchId: id, idx, round, a: x.a.vk, b: x.b.vk, seed: x.seed, winner: pair.winner };
      });
      let sa = 0;
      let sb = 0;
      for (const d of duels) (d.winner === d.a ? sa++ : sb++);
      const powerOf = (r: typeof ra) => r.reduce((n, e) => n + e.power, 0);
      const win = matchWinner(sa, sb, powerOf(ra), powerOf(rb), duelSeed(`m${k}m${id}:tie`));
      matches.push({
        id, round, slot, guildA: p.a, guildB: p.b, bye: false,
        scoreA: sa, scoreB: sb,
        winnerGuild: win === 0 ? p.a : p.b, duels,
      });
      winners.push(win === 0 ? p.a : p.b);
    }
    cur = winners;
    round++;
  }
  return { matches, roundCount: Math.max(1, round - 1), champion: cur[0] ?? null };
}

interface Phase {
  status: "registration" | "bracket" | "finished";
  round: number;
  endsAt: number;
  b: Bracket;
  frozen: SimFighter | null;
  field: number[];
  k: number;
}

function phase(now: number): Phase {
  const s = saved(now);
  const { k, start, closedAt } = cycle(now);
  const field = registeredIds(s, now, k, start);
  const closed = registeredIds(s, closedAt, k, start);
  const key = `${k}:${closed.join(",")}:${s.frozen ? duelPower(s.frozen) : 0}`;
  if (bracketCache?.key !== key) bracketCache = { key, value: bracket(s, k, closed, now) };
  const b = bracketCache.value;
  if (now < closedAt) return { status: "registration", round: 0, endsAt: closedAt, b, frozen: s.frozen, field, k };
  const idx = Math.floor((now - closedAt) / 1000 / ROUND_SEC);
  if (idx >= b.roundCount) return { status: "finished", round: b.roundCount, endsAt: start + CYCLE_SEC * 1000, b, frozen: s.frozen, field, k };
  return { status: "bracket", round: idx + 1, endsAt: closedAt + (idx + 1) * ROUND_SEC * 1000, b, frozen: s.frozen, field, k };
}

export function tournamentStateDev(now = Date.now()): TournState {
  const p = phase(now);
  const s = load();
  const guildIds = p.status === "registration" ? p.field : guildsIn(p.b);
  const guilds: TournGuild[] = [];
  for (const g of world()) {
    if (!guildIds.includes(g.id)) continue;
    const roster = rosterOf(g, p.frozen, now);
    guilds.push({ id: g.id, name: g.name, tag: g.tag, members: roster.length, power: roster.reduce((n, e) => n + e.power, 0) });
  }

  const matches: TournMatch[] = [];
  const myDuels: TournDuel[] = [];
  for (const m of p.b.matches) {
    if (p.status !== "finished" && m.round > p.round) continue;
    const hidden = p.status === "bracket" && m.round === p.round;
    matches.push({
      id: m.id,
      round: m.round,
      slot: m.slot,
      guildA: m.guildA,
      guildB: m.guildB,
      scoreA: hidden ? 0 : m.scoreA,
      scoreB: hidden ? 0 : m.scoreB,
      winnerGuild: hidden ? null : m.winnerGuild,
      bye: m.bye,
      resolved: !hidden,
    });
    for (const d of m.duels) {
      if (d.a !== ME_VK && d.b !== ME_VK) continue;
      const foeVk = d.a === ME_VK ? d.b : d.a;
      const foe = fighterByVk(foeVk, p.frozen, now);
      // Раунд ещё не закрыт: бой показывается неразрешённым, пока я сам его не посмотрел.
      const shown = !hidden || s.played.includes(d.key);
      myDuels.push({
        id: d.id,
        idx: d.idx,
        round: m.round,
        matchId: m.id,
        seed: d.seed,
        mySide: (d.a === ME_VK ? 0 : 1) as 0 | 1,
        me: p.frozen ?? myFighter(now),
        foe: { vk: foeVk, name: memberByVk(foeVk)?.name ?? "Боец", power: foe ? duelPower(foe) : 0, snapshot: foe },
        resolved: shown,
        winnerVk: shown ? d.winner : null,
        won: shown && d.winner === ME_VK,
        tech: false,
      });
    }
  }

  const myGuild = guild(MY_GUILD_ID)!;
  return {
    tournament: {
      id: 1,
      status: p.status,
      round: p.round,
      simVersion: 1,
      championGuildId: p.status === "finished" ? p.b.champion : null,
      registrationEndsAt: new Date(cycle(now).closedAt).toISOString(),
      roundEndsAt: p.status === "finished" ? null : new Date(p.endsAt).toISOString(),
      myGuildId: myGuild.id,
      rosterCap: rosterCap(guildLevel(myGuild.xp)),
    },
    guilds: guilds.sort((a, b) => a.id - b.id),
    matches,
    myDuels: myDuels.sort((a, b) => a.round - b.round || a.idx - b.idx),
  };
}

function guildsIn(b: Bracket): number[] {
  const out: number[] = [];
  for (const m of b.matches) for (const id of [m.guildA, m.guildB]) if (id != null && !out.includes(id)) out.push(id);
  return out;
}

export function tournamentRegisterDev(now = Date.now()): { ok: boolean; error?: string } {
  const p = phase(now);
  if (p.status !== "registration") return { ok: false, error: "tournament_in_progress" };
  const g = guild(MY_GUILD_ID)!;
  if (guildLevel(g.xp) < 3) return { ok: false, error: "guild_level_low" };
  const snap = myFighter(now);
  if (!snap) return { ok: false, error: "snapshot_missing" };
  if (rosterOf(g, snap, now).length < MIN_ROSTER) return { ok: false, error: "roster_small" };
  const s = saved(now);
  s.frozen = snap;
  s.frozenCycle = p.k;
  s.played = [];
  persist(s);
  invalidate();
  return { ok: true };
}

export function tournamentStartDev(now = Date.now()): { ok: boolean; error?: string } {
  const p = phase(now);
  if (p.status !== "registration") return { ok: false, error: "no_registration" };
  if (p.field.length < 2) return { ok: false, error: "need_two_guilds" };
  const { k, start } = cycle(now);
  if (now < start + EARLY_SEC * 1000) return { ok: false, error: "too_early" };
  const s = saved(now);
  if (!s.early.includes(k)) s.early = [...s.early.filter(i => i >= k - 3), k];
  persist(s);
  invalidate();
  return { ok: true };
}

export function tournamentFightDev(duelId: number, now = Date.now()): TournFightResult {
  const p = phase(now);
  const duel = p.b.matches.flatMap(m => m.duels).find(d => d.id === duelId);
  if (!duel) return { ok: false, error: "not_found" };
  if (duel.a !== ME_VK && duel.b !== ME_VK) return { ok: false, error: "not_your_duel" };
  if (p.status !== "bracket" || duel.round !== p.round) return { ok: false, error: "tournament_not_active" };
  const fa = fighterByVk(duel.a, p.frozen, now);
  const fb = fighterByVk(duel.b, p.frozen, now);
  if (!fa || !fb) return { ok: false, error: "snapshot_missing" };
  const result = resolveDuel(fa, fb, duel.seed);
  const s = saved(now);
  if (!s.played.includes(duel.key)) {
    s.played = [...s.played.filter(x => !x.startsWith(`${p.k}:`)).slice(-40), duel.key];
    persist(s);
  }
  return {
    ok: true,
    duel: { winnerVk: duel.winner, tech: false, resolved: true, mySide: (duel.a === ME_VK ? 0 : 1) as 0 | 1, won: duel.winner === ME_VK },
    result,
    fighters: [fa, fb],
  };
}

/** Та же гильдия, что в сетке: иначе вкладка в браузере показывала бы «нет соединения». */
export function guildMineDev(): { ok: boolean; guild: GuildInfo | null } {
  const g = guild(MY_GUILD_ID)!;
  const me = loadGame();
  const members: GuildMember[] = g.members.map((b, i) => ({
    vk_user_id: b.vk,
    name: b.vk === ME_VK ? (me.hero?.name || "Я") : b.name,
    avatar_url: null,
    role: b.vk === ME_VK ? ("owner" as const) : i === 1 ? ("officer" as const) : ("member" as const),
    level: b.vk === ME_VK ? (me.hero?.level || 1) : b.level,
  }));
  return {
    ok: true,
    guild: {
      id: g.id,
      name: g.name,
      tag: g.tag,
      ownerId: ME_VK,
      xp: g.xp,
      level: guildLevel(g.xp),
      goalKey: "kills",
      goalValue: 14_800,
      goalTarget: 40_000,
      goalClaimed: false,
      myRole: "owner",
      members,
    },
  };
}

const DEV_SLOT_BASES: Record<string, string> = {
  weapon: "Клинок", helm: "Шлем", amulet: "Амулет", armor: "Кираса",
  gloves: "Рукавицы", boots: "Сапоги", ring1: "Кольцо", ring2: "Перстень",
};
const DEV_QUALITIES = ["Ржавый", "Пробитый", "Пепельный", "Костяной", "Рунный", "Заклятый"];
const DEV_SLOTS = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring1", "ring2"] as const;

/** Друзья тестового мира лежат в localStorage: список должен переживать перезагрузку вкладки. */
const FRIENDS_KEY = "bezdna-dev-friends-v1";
const devFriends = new Set<number>(readDevFriends());

function readDevFriends(): number[] {
  try {
    const raw = localStorage.getItem(FRIENDS_KEY);
    return raw ? (JSON.parse(raw) as number[]).filter(n => Number.isFinite(n)) : [];
  } catch { return []; }
}

function writeDevFriends(): void {
  try { localStorage.setItem(FRIENDS_KEY, JSON.stringify([...devFriends])); } catch { /* приватный режим — и так сойдёт */ }
}

/**
 * Анкета для dev-предпросмотра: вне VK сервер недоступен (нужны подписанные
 * launch-params), а карточку надо видеть в браузере. Поля совпадают с тем, что
 * отдаёт buildCard, имя/класс/гильдия берутся из этого же тестового мира.
 */
export function playerCardDev(uid: number, name = ""): PlayerCardData {
  let bot: DevBot | null = null;
  let guildOf: DevGuild | null = null;
  for (const g of world()) {
    const found = g.members.find(b => b.vk === uid);
    if (found) { bot = found; guildOf = g; break; }
  }
  const rnd = mulberry32((uid >>> 0) || 7);
  const level = bot?.level ?? Math.max(1, Math.round(5 + rnd() * 60));
  const classId: ClassId = bot?.classId ?? (rnd() < 0.5 ? "mage" : "archer");
  const gear: PlayerGearRow[] = [];
  for (const slot of DEV_SLOTS) {
    // Часть слотов пустая: сетка обязана держать место, как и в бою.
    if (rnd() < 0.2) continue;
    const rarity = Math.min(5, Math.floor(rnd() * 6));
    gear.push({
      slot,
      name: `${DEV_QUALITIES[Math.floor(rnd() * DEV_QUALITIES.length)]} ${DEV_SLOT_BASES[slot]}`,
      rarity,
      ilvl: Math.max(5, Math.round(level * (1.4 + rnd() * 1.2))),
      uniqueId: rarity >= 4 && rnd() < 0.4 ? "ember_band" : null,
    });
  }
  const online = uid === ME_VK ? true : rnd() < 0.45;
  return {
    uid,
    name: bot?.name || name || "Бродяга",
    avatar: null,
    level,
    classId,
    power: Math.round(level ** 2 * (6 + rnd() * 8)),
    online,
    lastSeen: online ? Date.now() : Date.now() - Math.round(60_000 * (5 + rnd() * 400)),
    guild: guildOf ? { name: guildOf.name, tag: guildOf.tag, role: bot?.vk === ME_VK ? "owner" : "member" } : null,
    mmr: Math.round(900 + rnd() * 900),
    wins: Math.round(rnd() * 120),
    losses: Math.round(rnd() * 90),
    gear,
    isFriend: devFriends.has(uid),
  };
}

export function friendsDev(): FriendRow[] {
  return [...devFriends].map(uid => {
    const card = playerCardDev(uid);
    return { uid, name: card.name, avatar: null, level: card.level, online: card.online };
  });
}

export function addFriendDev(uid: number): { ok: boolean; error?: string } {
  if (uid === ME_VK) return { ok: false, error: "self" };
  if (devFriends.size >= 100) return { ok: false, error: "friend_limit" };
  devFriends.add(uid);
  writeDevFriends();
  return { ok: true };
}

export function removeFriendDev(uid: number): boolean {
  devFriends.delete(uid);
  writeDevFriends();
  return true;
}

export function unfriendsDev(uid: number): boolean {
  devFriends.delete(uid);
  return true;
}

/**
 * Ручное управление фазами для проверки: `__devGuild.skip()` перемотать дедлайн
 * текущей фазы, `__devGuild.restart()` перезапустить цикл с заявки.
 */export function devControls(): Record<string, () => unknown> {
  return {
    skip: () => {
      const now = Date.now();
      const s = load();
      const p = phase(now);
      // В финале перемотка ведёт к началу паузы, а не к её концу: иначе экран
      // чемпиона сменялся бы новым циклом раньше, чем его успеешь прочитать.
      const target = p.status === "finished" ? p.endsAt - FINAL_SEC * 1000 + 1000 : p.endsAt - 500;
      const want = Math.max(0, target - now);
      // Перемотка не должна перескакивать в следующий цикл: там заявка сгорает,
      // и вместо финала пользователь получал бы новую сетку на том же экране.
      const room = (cycleIndex(now) + 1) * CYCLE_SEC * 1000 - 1000 - (now - s.epoch);
      s.epoch -= Math.min(want, Math.max(0, room));
      persist(s);
      return tournamentStateDev();
    },
    restart: () => {
      const s = load();
      s.epoch = Date.now();
      s.frozen = null;
      s.frozenCycle = -1;
      s.early = [];
      s.played = [];
      persist(s);
      invalidate();
      return tournamentStateDev();
    },
    state: () => tournamentStateDev(),
  };
}

// Ручной доступ из консоли: `__devGuild.skip()` перемотать фазу, не дожидаясь таймера.
if (typeof window !== "undefined" && import.meta.env.DEV) {
  (window as unknown as { __devGuild?: unknown }).__devGuild = devControls();
}
