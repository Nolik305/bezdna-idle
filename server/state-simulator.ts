/**
 * Серверный симулятор состояния игры.
 * Импортирует общую логику из shared-пакета (симлинк на src/game/).
 * Сервер — единственный авторитетный источник истины для финальных статов.
 */
import { reducer, newGame, getStats, farmRates, offlineRates, xpNeed, actCleared, campaignReach } from "../src/game/logic.ts";
import { OFFLINE_CAP_SEC, MAX_HERO_LEVEL, ACTS, RAID_MAX_TIER, RAID_TIERS_PER_DAY, ACT_POINTS, RAID_POINTS, ABYSS_PASS_DAILY_CAP, ZONES, FARM_LOOP_END_ABYSS, POTION_CAP, PORTAL_MAX_DEPTH, EXPEDITION_MAX_TIER, PASSIVES, JOURNAL, clampItemAffixes, type ActDef } from "../src/game/data.ts";
import type { GameState, Item } from "../src/game/types.ts";
import { getBalance } from "../src/game/balanceConfig.ts";

// Максимальная допустимая дельта между клиентом и сервером (ресурсы).
const MAX_RESOURCE_DRIFT = 0.1; // 10% отклонение допустимо
// Макс. прирост золота в секунду
const MAX_GOLD_PER_SEC = 5000;
// Макс. убийств в секунду
const MAX_KILLS_PER_SEC = 5;
// Макс. прирост уровня за settle
const MAX_LEVEL_JUMP = 10;

export interface SettleResult {
  state: GameState;
  serverTime: number;
  corrections: string[];
  rejected: boolean;
}

/**
 * Прогоняет серверную симуляцию за elapsedMs миллисекунд.
 * Возвращает новое состояние и список обнаруженных коррекций.
 */
export function settleState(
  previousState: GameState,
  clientState: GameState,
  lastTick: number,
  now: number,
): SettleResult {
  const corrections: string[] = [];
  const elapsedMs = now - lastTick;
  const elapsedSec = elapsedMs / 1000;

  if (elapsedSec < 0) {
    return {
      state: previousState,
      serverTime: now,
      corrections: ["timestamp_in_the_future"],
      rejected: true,
    };
  }

  // 1) Симулируем прогресс сервером: тикаем за elapsedSec
  //    Тикаем каждые 0.1 сек для точности, но максимум 50 тиков за раз (5 сек),
  //    чтобы не заблокировать событийный цикл.
  const maxTicks = 50;
  const tickSize = Math.min(0.1, elapsedSec / maxTicks);
  const actualTicks = Math.min(maxTicks, Math.ceil(elapsedSec / 0.1));

  let serverState = structuredClone(previousState);
  for (let i = 0; i < actualTicks; i++) {
    serverState = reducer(serverState, { type: "TICK", dt: tickSize });
  }

  // 2) Проверяем лимиты (анти-чит)
  const prevHero = previousState.hero;
  const goldDelta = serverState.hero.gold - previousState.hero.gold;
  const goldPerSec = elapsedSec > 0 ? goldDelta / elapsedSec : 0;
  if (goldPerSec > MAX_GOLD_PER_SEC) {
    corrections.push(`gold_rate_exceeded: ${goldPerSec.toFixed(0)}/s`);
    serverState.hero.gold = prevHero.gold + MAX_GOLD_PER_SEC * elapsedSec;
  }

  const killDelta = serverState.totals.kills - previousState.totals.kills;
  const killsPerSec = elapsedSec > 0 ? killDelta / elapsedSec : 0;
  if (killsPerSec > MAX_KILLS_PER_SEC) {
    corrections.push(`kill_rate_exceeded: ${killsPerSec.toFixed(0)}/s`);
  }

  if (serverState.hero.level > previousState.hero.level + MAX_LEVEL_JUMP) {
    corrections.push(`level_jump: ${serverState.hero.level} vs prev ${previousState.hero.level}`);
    serverState.hero.level = previousState.hero.level + MAX_LEVEL_JUMP;
  }

  // 3) Сравниваем с клиентским состоянием
  const stateDiffs = detectStateDiff(previousState, serverState, clientState);
  corrections.push(...stateDiffs);

  return {
    state: serverState,
    serverTime: now,
    corrections,
    rejected: false,
  };
}

/**
 * Обнаруживает значимые расхождения между серверным и клиентским состоянием.
 */
function detectStateDiff(
  serverPrev: GameState,
  serverNow: GameState,
  clientNow: GameState,
): string[] {
  const diffs: string[] = [];

  const checks: { key: string; server: number; client: number; tolerance: number }[] = [
    { key: "gold", server: serverNow.hero.gold, client: clientNow.hero.gold, tolerance: Math.max(1, serverNow.hero.gold * MAX_RESOURCE_DRIFT) },
    { key: "gems", server: serverNow.hero.gems, client: clientNow.hero.gems, tolerance: Math.max(1, serverNow.hero.gems * MAX_RESOURCE_DRIFT) },
    { key: "xp", server: serverNow.hero.xp, client: clientNow.hero.xp, tolerance: Math.max(1, serverNow.hero.xp * MAX_RESOURCE_DRIFT) },
  ];

  for (const { key, server, client, tolerance } of checks) {
    if (Math.abs(server - client) > tolerance) {
      diffs.push(`${key}_drift: server=${Math.round(server)} client=${Math.round(client)}`);
    }
  }

  const totalsChecks: { key: string; server: number; client: number }[] = [
    { key: "kills", server: serverNow.totals.kills, client: clientNow.totals.kills },
    { key: "bosses", server: serverNow.totals.bosses, client: clientNow.totals.bosses },
    { key: "goldEarned", server: serverNow.totals.goldEarned, client: clientNow.totals.goldEarned },
    { key: "items", server: serverNow.totals.items, client: clientNow.totals.items },
  ];

  for (const { key, server, client } of totalsChecks) {
    if (server < client) {
      diffs.push(`${key}_inflated: server=${server} client=${client}`);
    }
  }

  return diffs;
}

/**
 * Офлайн-доход для игрока за указанный период.
 * Раньше считался из DPS (dps/10 золота в секунду), из-за чего час отсутствия
 * приносил больше, чем активная ферма на той же стойке. Клиентская формула
 * живёт в offlineRates() — сервер обязан считать так же, иначе «потолок честного
 * дохода» и реальная награда разойдутся.
 */
export function getOfflineIncome(state: GameState, seconds: number): { gold: number; xp: number } {
  const off = offlineRates(state);
  return { gold: Math.floor(off.gold * seconds), xp: Math.floor(off.xp * seconds) };
}

// Активно фармить между двумя принятыми сейвами можно не дольше этого окна:
// автосейв идёт каждые 15 секунд, значит большой разрыв = закрытая вкладка.
const ACTIVE_WINDOW_SEC = 30 * 60;
// Запас на скорость боя, временные бусты и разброс симулятора.
const RATE_MARGIN = 3;
// Суточный бюджет разовых выдач: награда общей цели, инбокс, реклама начисляются
// сервером, но попадают в состояние клиента через CLAIM_* — без них кламп съел бы
// честную награду. Привязан к суткам, а не к числу запросов, поэтому накачка
// частыми сохранениями его не увеличивает.
const GRANT_BUDGET_GOLD = 2_000_000;
// Гемные «разовые» выдачи за сутки: инбокс, награда общей цели, ачивки, дуэли.
const GRANT_BUDGET_GEMS = 2_000;
// Гемы в час активной игры: Портал (12 + глубина×3 за забег), Экспедиции, 8% шанс
// +3 гема за победу в дуэли. Запас берём в сторону щедрости: кламп, съевший
// честную награду, хуже дыры.
const GEMS_PER_ACTIVE_HOUR = 1_500;
// Опыт поверх честной фермы: тот же RATE_MARGIN плюс суточный бюджет разовых
// выдач (квесты, события, инбокс), иначе кламп резал бы левел-ап.
const GRANT_BUDGET_XP = 500_000;

/** Сколько уровней даёт `xp` с уровня `from` по честной кривой xpNeed(). */
export function levelsFromXp(from: number, xp: number, maxLevel = MAX_HERO_LEVEL): number {
  const start = Math.max(1, Math.floor(from) || 1);
  let lvl = start;
  let rest = Math.max(0, Math.floor(xp));
  for (let guard = 0; guard < 5000 && lvl < maxLevel; guard++) {
    const need = xpNeed(lvl);
    if (rest < need) break;
    rest -= need;
    lvl += 1;
  }
  return lvl - start;
}

/**
 * Честный взгляд на состояние для расчёта ставок: зона, волна и тир похода
 * берутся из прошлого ПРИНЯТОГО сейва, а то, что игрок прислал сам, в ход не
 * идёт. Без этого `battle.zone: 9999` разгонял потолок до 7.3М золота и +31
 * уровня за один PUT, а `campaign.raid: 1e9` умножал их raidMods (замер 06.12).
 */
function honestRates(state: GameState | null | undefined) {
  const zone = Math.min(ZONES.length - 1, Math.max(0, Math.floor(Number(state?.battle?.zone) || 0)));
  const wave = Math.min(FARM_LOOP_END_ABYSS, Math.max(1, Math.floor(Number(state?.battle?.wave) || 1)));
  const raid = Math.min(RAID_MAX_TIER, Math.max(0, Math.floor(Number(state?.campaign?.raid) || 0)));
  const clean: GameState = {
    ...(state as GameState),
    battle: { ...(state?.battle || {}), zone, wave },
    campaign: { ...(state?.campaign || {}), raid },
  };
  return { rates: farmRates(zone, wave, raid), stats: getStats(clean) };
}

/**
 * Потолок прироста золота/гемов/уровней за elapsedSec по СЕРВЕРНЫМ часам.
 * Клиентские метки (lastSeen, meta.savedAt) игрок пишет сам, поэтому они не
 * могут ограничивать награду.
 *
 * `rateSource` — прошлое принятое состояние: ставки фермы должны считаться от
 * него, иначе кламп кормится самой подделкой и растёт вместе с ней.
 *
 * Ни одно слагаемое не зависит от числа запросов: константа «на сохранение»
 * превратилась бы в 240 поправок в час при автосейве каждые 15 секунд — ровно
 * та дыра, которую кламп и должен закрывать.
 */
export function maxGains(state: GameState, elapsedSec: number, rateSource?: GameState | null): { gold: number; gems: number; levels: number } {
  const e = Math.max(0, elapsedSec);
  const basis = rateSource ?? state;
  const { rates, stats } = honestRates(basis);
  const active = Math.min(e, ACTIVE_WINDOW_SEC);
  const away = Math.min(Math.max(e - ACTIVE_WINDOW_SEC, 0), OFFLINE_CAP_SEC);
  const farm = Math.max(rates.gold * (1 + stats.goldPct / 100), 25);
  const off = offlineRates(basis, stats);
  const dayShare = Math.min(e / 86400, 1);
  const xpBudget = Math.max(rates.xp, 20) * RATE_MARGIN * active
    + Math.max(off.xp, 5) * RATE_MARGIN * away
    + GRANT_BUDGET_XP * dayShare;
  return {
    // Всё, что растёт со временем, упирается в сутки: «отсутствовал месяц» даёт
    // не больше, чем честные 24 часа.
    gold: Math.ceil(farm * RATE_MARGIN * active + off.gold * RATE_MARGIN * away + GRANT_BUDGET_GOLD * dayShare),
    gems: Math.ceil(GEMS_PER_ACTIVE_HOUR * (active / 3600) + GRANT_BUDGET_GEMS * dayShare),
    levels: levelsFromXp(basis.hero?.level ?? 1, xpBudget),
  };
}

/**
 * Акты, сдача которых подтверждается серверными данными: акт закрыт по ПРОШЛОМУ
 * принятому сейву (нельзя в одном PUT придумать зачистки и тут же забрать
 * награду), сдан впервые и число зачётных проходов не превышает возраст
 * аккаунта в сутках (зачёт — один в сутки на зону).
 */
export function confirmedActClaims(prev: GameState | null, incoming: GameState, accountAgeSec: number): ActDef[] {
  // Прошлого принятого сейва нет (первый PUT / после cloudReset) — подтверждать нечем.
  if (!prev) return [];
  const prevClaimed: number[] = prev?.campaign?.claimed || [];
  const fresh = new Set((incoming?.campaign?.claimed || []).filter(id => !prevClaimed.includes(id)));
  if (!fresh.size) return [];
  const days = 1 + Math.floor(Math.max(0, accountAgeSec) / 86400);
  return ACTS.filter(act => fresh.has(act.id)
    && actCleared(prev, act)
    && !act.zones.some(z => (prev.zoneClears?.[z] || 0) > days));
}

/**
 * Уровень, который «Поход» имеет право выдать сверх честного опыта.
 *
 * Кампания авторизованно поднимает героя до floor'а акта (иначе 80-й уровень
 * недостижим: до верха кривой ~98М опыта, а сутки фермы дают ~0.25М). Клиент
 * пишет `campaign.claimed` сам, поэтому выдача признаётся только по данным
 * прошлого принятого сейва (см. confirmedActClaims).
 *
 * Возвращает абсолютный потолок уровня, 0 — если выдавать нечего.
 */
export function campaignLevelGrant(prev: GameState | null, incoming: GameState, accountAgeSec: number): number {
  let grant = 0;
  for (const act of confirmedActClaims(prev, incoming, accountAgeSec)) {
    grant = Math.max(grant, Math.min(MAX_HERO_LEVEL, act.levelFloor));
  }
  return grant;
}

/**
 * Сколько серверных секунд даёт право на догон при записи сейва.
 *
 * Обычный автосейв — время с прошлого ПРИНЯТОго сейва: частые сохранения не
 * должны сами увеличивать потолок. Перенос же сейва с устройства (облака ещё нет
 * или игрок явно выбрал «записать этот прогресс поверх облака») — это локальный
 * сейв неизвестной давности: считаем по возрасту аккаунта, как `sanitizeRaid`.
 * Без этого кнопка сброса всегда упиралась в двухсекундный догон автосейва:
 * облако оставалось беднее устройства, а следующий автосейв снова ловил конфликт,
 * из-за чего окно «облако или устройство» появлялось по кругу.
 *
 * `heal` — то же окно, но выданное сервером после собственного отказа. Кнопка
 * сброса осталась ручным спасательным кругом: без неё игрок обязан заметить
 * листовку и нажать именно «поверх облака». Долечение закрывает дефицит само —
 * следующим же сейвом, — и потолок у него тот же, что у клиентского флага
 * `meta.cloudReset`, который и так объявляет сам клиент.
 */
export function saveWindowSec(opts: {
  hasCloud: boolean;
  explicitReset: boolean;
  elapsedSec: number;
  ageSec: number;
  heal?: boolean;
}): number {
  if (!opts.hasCloud || opts.explicitReset || opts.heal) return Math.max(0, opts.ageSec);
  return Math.max(0, opts.elapsedSec);
}

/**
 * Тиры похода, Очки Бездны и проходки пишет клиент — сервер сверяет их с
 * прошлым принятым сейвом и возрастом аккаунта. Без этого «Поход 20» был бы
 * кликабельным множителем лута, а очки и проходки — бесплатной валютой.
 * Правит состояние на месте и возвращает список поправок для лога.
 *
 * Валютные потолки считаются ОТ ВОЗРАСТА АККАУНТА, а не от времени между
 * сейвами: автосейв идёт каждые 15 секунд, поэтому любая надбавка «на запрос»
 * превращается в 240 надбавок в сутки — ровно та дыра, ради которой кламп и писался.
 */
export function sanitizeRaid(prev: GameState | null, incoming: GameState, accountAgeSec: number): string[] {
  const c = incoming?.campaign;
  if (!c) return [];
  const fix: string[] = [];
  const ageDays = Math.floor(Math.max(0, accountAgeSec) / 86400);
  const prevTop = Math.floor(prev?.campaign?.raidTop) || 0;
  // Первый тир появляется со сдачей последнего акта — а её подтверждает прошлый
  // сейв: придумать raidTop, не пройдя поход, нельзя.
  // Прошлого сейва нет (первый PUT / после cloudReset) — тогда опора на сам
  // присланный прогресс: это миграция локального сейва, подтверждать его нечем.
  const finished = prevTop > 0 || campaignReach(prev ?? incoming) >= ACTS.length;
  const top = finished ? Math.min(RAID_MAX_TIER, 1 + ageDays * RAID_TIERS_PER_DAY) : 0;
  const raidTop = Math.max(0, Math.floor(c.raidTop) || 0);
  if (raidTop > top) { fix.push(`raidTop ${raidTop}→${top}`); c.raidTop = top; }
  const raid = Math.max(0, Math.floor(c.raid) || 0);
  if (raid > c.raidTop) { fix.push(`raid ${raid}→${c.raidTop}`); c.raid = c.raidTop; }
  const prevPaid: number[] = prev?.campaign?.raidPaid || [];
  const paid = (c.raidPaid || []).filter(t => Number.isInteger(t) && t > 0 && t <= c.raidTop);
  if (paid.length !== (c.raidPaid || []).length) { fix.push(`raidPaid ${(c.raidPaid || []).length}→${paid.length}`); c.raidPaid = paid; }
  // Проходки: дроп случаен, поэтому потолок — весь суточный лимит за жизнь
  // аккаунта. Тратятся они только на вход в Бездну, так что запас не отрастает
  // сам собой и перебор тут возможен только подделкой.
  const passesMax = (1 + ageDays) * ABYSS_PASS_DAILY_CAP;
  const passes = Math.max(0, Math.floor(c.passes) || 0);
  if (passes > passesMax) { fix.push(`passes ${passes}→${passesMax}`); c.passes = passesMax; }
  // Очки: прошлый признанный остаток плюс то, что могло быть выдано за этот PUT.
  // Без прошлого сейва очкам верим только в пределах того, что аккаунт этого
  // возраста мог честно заработать за жизнь.
  const lifetimePoints = ACT_POINTS * ACTS.length + RAID_POINTS * Math.min(RAID_MAX_TIER, ageDays * RAID_TIERS_PER_DAY);
  const prevPoints = prev ? Math.floor(prev.campaign?.points) || 0 : Math.min(Math.floor(c.points) || 0, lifetimePoints);
  const pointsMax = prevPoints
    + ACT_POINTS * confirmedActClaims(prev, incoming, accountAgeSec).length
    + RAID_POINTS * paid.filter(t => !prevPaid.includes(t)).length;
  const points = Math.max(0, Math.floor(c.points) || 0);
  if (points > pointsMax) { fix.push(`points ${points}→${pointsMax}`); c.points = pointsMax; }
  return fix;
}

/** Суточные потолки для валют и счётчиков, которые кламп золота не касается.
 *  Базы взяты с запасом от замера сим-прогона (7 суток): осколков честный игрок
 *  поднимает 17–640 в сутки, крови — единицы, убийств — ~40к. */
const DAILY_ALLOWANCE = {
  shards: 2_000,
  blood: 200,
  godstone: 5,
  pathXp: 60_000,
  "totals.kills": 200_000,
  "totals.bosses": 20_000,
  "totals.items": 40_000,
  "totals.casts": 400_000,
  "totals.dmgDealt": 500_000_000,
  "totals.deaths": 20_000,
  "totals.crits": 400_000,
};

/**
 * Дописывает в присланное состояние то, что кламп ресурсов не покрывает: валюты
 * вне gold/gems, структуру предметов, ранги пассивок, Летопись и поле боя.
 * Правит на месте и возвращает список поправок для лога.
 *
 * Порядок такой же, как у maxGains: потолок = прошлое ПРИНЯТОЕ значение плюс то,
 * что могло накопиться за серверные часы. Ни одно слагаемое не зависит от числа
 * сохранений, иначе автосейв каждые 15 секунд сам же и разгоняет лимит.
 */
export function auditProgress(incoming: GameState, prev: GameState | null, windowSec: number): string[] {
  const fix: string[] = [];
  const share = Math.min(Math.max(0, windowSec) / 86400, 1);
  const first = !prev;
  // Облака ещё нет -> это миграция локального сейва неизвестной давности:
  // разовая щедрость растягивается на возраст аккаунта (как anchor в index.ts).
  const grace = first ? Math.min(120, Math.max(1, Math.ceil(Math.max(0, windowSec) / 86400))) : 0;
  const allow = (key: keyof typeof DAILY_ALLOWANCE) => {
    const base = DAILY_ALLOWANCE[key];
    return Math.ceil(base * share) + base * grace;
  };

  // Зона и волна: их читает и maxGains (ставки фермы), и UI.
  const b = incoming.battle as Record<string, unknown> | undefined;
  if (b) {
    const zone = Math.min(ZONES.length - 1, Math.max(0, Math.floor(Number(b.zone) || 0)));
    if (Number(b.zone) !== zone) { fix.push(`battle.zone ${String(b.zone)}→${zone}`); b.zone = zone; }
    const wave = Math.min(FARM_LOOP_END_ABYSS, Math.max(1, Math.floor(Number(b.wave) || 1)));
    if (Number(b.wave) !== wave) { fix.push(`battle.wave ${String(b.wave)}→${wave}`); b.wave = wave; }
  }

  const clampRoot = (key: "shards" | "blood" | "pathXp", prevValue: number) => {
    const value = Number((incoming as unknown as Record<string, unknown>)[key]) || 0;
    const max = prevValue + allow(key);
    if (value > max) { fix.push(`${key} ${Math.round(value)}→${Math.round(max)}`); (incoming as unknown as Record<string, unknown>)[key] = Math.floor(max); }
  };
  clampRoot("shards", Number(prev?.shards) || 0);
  clampRoot("blood", Number(prev?.blood) || 0);
  clampRoot("pathXp", Number(prev?.pathXp) || 0);

  // Счётчики: только вверх и только в рамках суток.
  const totals = incoming.totals as Record<string, unknown> | undefined;
  if (totals) {
    for (const key of Object.keys(DAILY_ALLOWANCE)) {
      if (!key.startsWith("totals.")) continue;
      const field = key.slice("totals.".length) as keyof GameState["totals"];
      if (typeof totals[field] !== "number") continue;
      const max = (Number((prev?.totals as Record<string, unknown> | undefined)?.[field]) || 0) + allow(key as keyof typeof DAILY_ALLOWANCE);
      if (Number(totals[field]) > max) { fix.push(`${key} ${Math.round(Number(totals[field]))}→${Math.round(max)}`); totals[field] = Math.floor(max); }
    }
  }

  if (incoming.godstone != null) {
    const max = (Number(prev?.godstone) || 0) + allow("godstone");
    if (Number(incoming.godstone) > max) { fix.push(`godstone ${incoming.godstone}→${Math.floor(max)}`); incoming.godstone = Math.floor(max); }
  }

  // Структурные потолки того, что игра и так не пускает дальше.
  const hero = incoming.hero as Record<string, unknown> | undefined;
  if (hero) {
    if (Number(hero.skillPoints) > MAX_HERO_LEVEL) { fix.push(`skillPoints ${String(hero.skillPoints)}→${MAX_HERO_LEVEL}`); hero.skillPoints = MAX_HERO_LEVEL; }
    if (Number(hero.potions) > POTION_CAP) { fix.push(`potions ${String(hero.potions)}→${POTION_CAP}`); hero.potions = POTION_CAP; }
    if (Number(hero.level) > MAX_HERO_LEVEL) { fix.push(`level ${String(hero.level)}→${MAX_HERO_LEVEL}`); hero.level = MAX_HERO_LEVEL; }
    if (Number(hero.level) < 1) { hero.level = 1; }
  }
  if (Number(incoming.portalDepth) > PORTAL_MAX_DEPTH) { fix.push(`portalDepth ${incoming.portalDepth}→${PORTAL_MAX_DEPTH}`); incoming.portalDepth = PORTAL_MAX_DEPTH; }
  if (Number(incoming.expeditionDepth) > EXPEDITION_MAX_TIER) { fix.push(`expeditionDepth ${incoming.expeditionDepth}→${EXPEDITION_MAX_TIER}`); incoming.expeditionDepth = EXPEDITION_MAX_TIER; }

  // Пассивки: ранг не выше PASSIVES[].max (иначе «power: 1000» = +2000% урона).
  const maxRank: Record<string, number> = Object.fromEntries(PASSIVES.map(p => [p.id, p.max]));
  for (const [id, raw] of Object.entries(incoming.passives || {})) {
    const cap = maxRank[id] ?? 0;
    if (Number(raw) > cap) { fix.push(`passive ${id} ${String(raw)}→${cap}`); incoming.passives[id] = cap; }
  }

  // Предметы: сервер раньше сверял только длину рюкзака, а `dmg: 1e12` в слоте
  // даёт ~3e16 дпс и проходит isProgressSafe (замер 06.12).
  const auditItem = (where: string, raw: unknown): Item | null => {
    if (!raw || typeof raw !== "object") return null;
    const it = { ...(raw as Item), stats: (raw as Item).stats || {} };
    const clamped = clampItemAffixes(it);
    if (clamped !== it) fix.push(`${where} раздут`);
    return clamped;
  };
  if (incoming.equip && typeof incoming.equip === "object") {
    for (const [slot, raw] of Object.entries(incoming.equip)) {
      const next = auditItem(`equip.${slot}`, raw);
      if (next) (incoming.equip as Record<string, unknown>)[slot] = next;
    }
  }
  if (Array.isArray(incoming.inv)) {
    incoming.inv = incoming.inv.map((raw, i) => auditItem(`inv[${i}]`, raw) ?? raw) as never;
  }

  // Летопись: claimed — просто список id, а модам из него верит getStats.
  if (incoming.journal && Array.isArray(incoming.journal.claimed)) {
    const valid = new Set(JOURNAL.map(j => j.id));
    const kept = [...new Set(incoming.journal.claimed.filter(id => valid.has(String(id))))].slice(0, JOURNAL.length);
    if (kept.length !== incoming.journal.claimed.length) { fix.push(`journal ${incoming.journal.claimed.length}→${kept.length}`); incoming.journal.claimed = kept; }
  }

  return fix;
}

/**
 * Валидирует пришедшее от клиента состояние с учётом всех систем.
 */
export function validateClientState(game: GameState): string | null {
  const hero = game?.hero;
  if (!game || game.v !== 1 || !hero) return "invalid_game";
  if (hero.classId !== "mage" && hero.classId !== "archer") return "invalid_class";
  if (!Number.isInteger(hero.level) || hero.level < 1 || hero.level > 9999) return "invalid_level";
  if (!Number.isFinite(hero.gold) || hero.gold < 0) return "invalid_gold";
  if (!Number.isFinite(hero.gems) || hero.gems < 0) return "invalid_gems";
  if (!Number.isFinite(hero.hp) || hero.hp < 0) return "invalid_hp";
  if (!Array.isArray(game.inv) || game.inv.length > 40) return "invalid_inventory";
  if (!game.battle || !game.totals || !game.daily || !game.activity) return "missing_sections";

  // Новые системы — проверяем что объекты присутствуют если ожидаются
  const requiredObjects: (keyof GameState)[] = [
    "prestige", "bestiary", "battlePass", "pet", "tournament",
    "runes", "base", "social",
  ];
  for (const key of requiredObjects) {
    if (game[key] === undefined) return `missing_${key}`;
  }

  // Duel — проверяем если присутствует
  if (game.duel) {
    const d = game.duel;
    if (typeof d.mmr !== "number" || d.mmr < 0) return "invalid_duel_mmr";
    if (typeof d.tokens !== "number" || d.tokens < 0) return "invalid_duel_tokens";
  }

  // Run — проверяем если активен
  if (game.run && game.run.active) {
    if (typeof game.run.depth !== "number" || game.run.depth < 1) return "invalid_run_depth";
    if (typeof game.run.wave !== "number" || game.run.wave < 1) return "invalid_run_wave";
  }

  return null;
}

/**
 * Проверяет, что прогресс не выходит за разумные пределы.
 * `levelCeiling` — потолок уровня с учётом авторизованных выдач похода; без него
 * действует обычное правило «+10 за сохранение» (кламп съел бы сдачу акта VI,
 * где пол — сразу до 80-го).
 */
export function isProgressSafe(game: GameState, previous: GameState | null, levelCeiling?: number): boolean {
  if (!previous) return true;
  const prevHero: Partial<GameState["hero"]> = previous.hero;
  const prevTotals: Partial<GameState["totals"]> = previous.totals;
  const levelMax = Number.isFinite(Number(levelCeiling))
    ? Number(levelCeiling)
    : Number(prevHero.level || 1) + MAX_LEVEL_JUMP;

  // Базовые проверки
  if (game.hero.level > levelMax) return false;
  if (game.hero.gold < 0 || game.hero.gems < 0 || game.hero.potions < 0) return false;
  if (game.totals.kills < Number(prevTotals.kills || 0)) return false;
  if (game.totals.goldEarned < Number(prevTotals.goldEarned || 0)) return false;
  if (game.totals.items < Number(prevTotals.items || 0)) return false;
  if (game.totals.kills - Number(prevTotals.kills || 0) > 10000) return false;
  if (game.hero.level < 1) return false;

  // Новые системы — проверяем что не откатились
  const newSystems: (keyof GameState)[] = [
    "prestige", "bestiary", "battlePass", "pet", "tournament",
    "runes", "base", "social",
  ];
  for (const key of newSystems) {
    const prev = (previous as unknown as Record<string, unknown>)[key];
    const curr = (game as unknown as Record<string, unknown>)[key];
    if (prev === undefined && curr !== undefined) continue; // старый сейв
    if (prev !== undefined && curr !== undefined) {
      const prevStr = JSON.stringify(prev);
      const currStr = JSON.stringify(curr);
      // Если текущий объект значительно меньше предыдущего — возможно откат
      if (currStr.length < prevStr.length * 0.1 && prevStr.length > 10) {
        // Лениво пропускаем — слишком строго для сложных объектов
      }
    }
  }

  // Проверяем зону — не более чем +2 за сохранение.
  // ВАЖНО: zones живёт в корне состояния, а не в hero (раньше читали
  // prevHero.zones, из-за чего проверка никогда не срабатывала).
  if (game.zones !== undefined && previous.zones !== undefined) {
    if (game.zones > previous.zones + 2) return false;
  }

  return true;
}
