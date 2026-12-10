/**
 * Рейтинг арены: одни правила на клиент и сервер.
 *
 * До появления этого файла лестница жила в трёх местах одновременно — пороги
 * рангов в `server/index.ts` и ещё одна копия в `DuelScreen.tsx`, а дельту ELO
 * клиент считал сам (K=32) и показывал игроку одно число, тогда как сервер
 * записывал другое (K=24). Игрок видел «+18», на сервере было «+11».
 *
 * Здесь только арифметика рейтинга: кто какой ранг, сколько прибавится, когда
 * наступает спад и что получает сезон. Исход боя считает `resolveDuel`,
 * а решает его сервер (`server/arena.ts`).
 */

/** Стартовая точка сезона и «нейтральный» уровень игры. */
export const MMR_BASE = 1000;
/** Ниже этого порога рейтинг не падает: слив первых боёв не должен запирать новичка. */
export const MMR_FLOOR = 600;
/** Сколько калибровочных боёв играется в начале сезона с увеличенным шагом. */
export const PLACEMENT_MATCHES = 4;
/** Шаг ELO на калибровке: пара боёв возвращает игрока к его настоящему уровню. */
export const PLACEMENT_K = 60;
/** Сколько побед подряд нужно, чтобы получить надбавку к положительной дельте. */
export const STREAK_STEP = 3;
/** Надбавка за серию (в очках ELO), максимум за 3 серии подряд. */
export const STREAK_BONUS = 2;
/** Разрыв в рейтинге, после которого победа над слабым наказывается налогом. */
export const STOMP_GAP = 250;
/** Налог на «быка»: засчитывается половина прибавки против сильно слабого. */
export const STOMP_TAX = 0.5;
/** Андердог платит половину шага за поражение от сильно сильного. */
export const UNDERDOG_SHIELD = 0.5;
/** Минимальная дельта: бой не должен стоить нуля очков. */
export const MIN_DELTA = 4;
/** Сколько суток без рейтинговых боёв, после чего рейтинг начинает сползать. */
export const DECAY_AFTER_DAYS = 5;
/** Сколько очков снимает один день простоя. */
export const DECAY_STEP = 25;
/** Спад не утаскивает ниже этого порога (и ниже текущего значения, разумеется). */
export const DECAY_FLOOR = 900;
/** Сколько боёв с одним и тем же соперником разрешено за сутки. */
export const REMATCH_DAILY = 2;
/** Потолок рейтинговых боёв в сутки на одного человека. */
export const DUEL_DAILY_LIMIT = 40;

export interface RankDef {
  /** Нижний порог рейтинга для ранга. */
  min: number;
  name: string;
  /** Суточная награда за ранг. */
  gold: number;
  gems: number;
  /** Цвет для полос и значков: у каждого ранга свой, чтобы прогресс был виден боком. */
  color: string;
}

export const RANKS: RankDef[] = [
  { min: 0, name: "Новичок", gold: 300, gems: 0, color: "#8b98a9" },
  { min: 900, name: "Боец", gold: 600, gems: 0, color: "#4ade80" },
  { min: 1150, name: "Гладиатор", gold: 1000, gems: 1, color: "#3fd0b6" },
  { min: 1400, name: "Чемпион", gold: 1500, gems: 2, color: "#f0b429" },
  { min: 1650, name: "Мастер", gold: 2200, gems: 3, color: "#c77dff" },
  { min: 1900, name: "Легенда Бездны", gold: 3500, gems: 5, color: "#e5484d" },
];

export interface SeasonPrize {
  /** Верхняя граница места включительно. */
  maxPlace: number;
  title: string;
  gold: number;
  gems: number;
}

/** Награда сезона по итоговому месту — топ всегда тонкий, хвост широкий. */
export const SEASON_PRIZES: SeasonPrize[] = [
  { maxPlace: 1, title: "Чемпион сезона", gold: 60000, gems: 80 },
  { maxPlace: 3, title: "Призёр сезона", gold: 36000, gems: 50 },
  { maxPlace: 10, title: "Десяточка", gold: 20000, gems: 30 },
  { maxPlace: 50, title: "Элита арены", gold: 12000, gems: 18 },
  { maxPlace: 100, title: "сотня", gold: 7000, gems: 10 },
];

/** Идентификатор сезона = календарный месяц в той же схеме, что и сезонные ивенты. */
export function seasonId(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** Момент конца сезона: первое число следующего месяца, локальная полночь. */
export function seasonEndsAt(now: Date = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0).getTime();
}

/** Сколько целых суток осталось до конца сезона (для обратного отсчёта в UI). */
export function seasonDaysLeft(now: Date = new Date()): number {
  const ms = seasonEndsAt(now) - now.getTime();
  return Math.max(0, Math.ceil(ms / 86_400_000));
}

export function rankIndex(mmr: number): number {
  for (let i = RANKS.length - 1; i >= 0; i--) if (mmr >= RANKS[i].min) return i;
  return 0;
}

export function rankOf(mmr: number): RankDef {
  return RANKS[rankIndex(mmr)];
}

/** Следующий ранг и сколько до него очков; null — дальше только таблица легенд. */
export function nextRank(mmr: number): { name: string; at: number } | null {
  const next = RANKS[rankIndex(mmr) + 1];
  return next ? { name: next.name, at: next.min } : null;
}

/** Прогресс внутри текущего ранга: 0 на пороге, 1 прямо перед следующим. */
export function rankProgress(mmr: number): { from: number; to: number; frac: number } {
  const i = rankIndex(mmr);
  const from = RANKS[i].min;
  const next = RANKS[i + 1];
  if (!next) return { from, to: from, frac: 1 };
  return { from, to: next.min, frac: Math.max(0, Math.min(1, (mmr - from) / (next.min - from))) };
}

/** Ожидаемая вероятность победы по ELO. */
export function expected(myMmr: number, foeMmr: number): number {
  return 1 / (1 + Math.pow(10, (foeMmr - myMmr) / 400));
}

/** Шаг K: на калибровке крупный, на верху лестницы мелкий — иначе топ шумит. */
export function kFactor(mmr: number, placementLeft: number): number {
  if (placementLeft > 0) return PLACEMENT_K;
  if (mmr >= 1900) return 12;
  if (mmr >= 1650) return 16;
  return 24;
}

export interface RatingState {
  mmr: number;
  /** Осталось калибровочных боёв в сезоне. */
  placementLeft: number;
  /** Текущая серия побед (положительная) или поражений (отрицательная). */
  streak: number;
}

/**
 * Дельта ELO за один бой. Единственная реализация: сервер по ней пишет рейтинг,
 * клиент по ней же рисует «+12» до того, как запрос уйдёт.
 */
export function eloDelta(state: RatingState, foeMmr: number, won: boolean): number {
  const exp = expected(state.mmr, foeMmr);
  const k = kFactor(state.mmr, state.placementLeft);
  let delta = won ? k * (1 - exp) : -k * exp;
  // Победа над сильно слабым стоит половины: иначе рейтинг набивается битьём ботов-карликов.
  if (won && state.mmr - foeMmr > STOMP_GAP) delta *= STOMP_TAX;
  // Поражение от сильно сильного тоже половинное: риск против топа не должен стоить карьеры.
  if (!won && foeMmr - state.mmr > STOMP_GAP) delta *= UNDERDOG_SHIELD;
  const sign = won ? 1 : -1;
  let amount = Math.max(MIN_DELTA, Math.round(Math.abs(delta)));
  if (won && state.streak >= STREAK_STEP) {
    amount += Math.min(STREAK_BONUS * 3, STREAK_BONUS * Math.floor(state.streak / STREAK_STEP));
  }
  return sign * amount;
}

export interface DuelOutcome extends RatingState {
  delta: number;
  won: boolean;
  /** true, пока бой ещё калибровочный. */
  provisional: boolean;
}

/**
 * Применить результат боя к состоянию рейтинга. Держимся MMR_FLOOR так, чтобы
 * откат вниз не отнимал больше, чем игрок реально имел до боя.
 */
export function applyDuel(state: RatingState, foeMmr: number, won: boolean): DuelOutcome {
  const raw = eloDelta(state, foeMmr, won);
  const target = state.mmr + raw;
  // Проигрывание не должно утаскивать ниже пола: берём меньшее по модулю из
  // шага боя и дистанции до MMR_FLOOR.
  const mmr = target < MMR_FLOOR ? state.mmr + Math.max(raw, MMR_FLOOR - state.mmr) : target;
  const delta = mmr - state.mmr;
  return {
    mmr,
    delta,
    won,
    provisional: state.placementLeft > 0,
    placementLeft: Math.max(0, state.placementLeft - 1),
    streak: won ? Math.max(1, state.streak + 1) : Math.min(-1, state.streak - 1),
  };
}

export interface DuelReward {
  gold: number;
  gems: number;
  /** Возврат жетона: каждый STREAK_STEP-й выигрыш серии. */
  tokens: number;
}

/** Награда за один рейтинговый бой. Детерминированная: случайность уже потратил сим. */
export function duelReward(won: boolean, mmr: number, streakAfter: number): DuelReward {
  if (won) {
    return {
      gold: Math.round(120 + mmr * 0.15),
      gems: streakAfter >= 10 ? 2 : 0,
      tokens: streakAfter > 0 && streakAfter % STREAK_STEP === 0 ? 1 : 0,
    };
  }
  return { gold: Math.round(25 + mmr * 0.03), gems: 0, tokens: 0 };
}

/**
 * Начало нового сезона: мягкий сброс от лучшего рейтинга сезона. Полностью
 * обнулять нельзя — игрок, дошедший до Мастера, терял бы сезон впустую.
 */
export function softReset(bestMmr: number): number {
  const fromBest = Math.round(Math.max(MMR_BASE, bestMmr) * 0.6 + 400);
  return Math.max(MMR_BASE, Math.min(1800, fromBest));
}

/** Сколько дней спада уже начислено при простое в `daysIdle` суток. */
export function decayChargedDays(daysIdle: number): number {
  return Math.max(0, daysIdle - (DECAY_AFTER_DAYS - 1));
}

/**
 * Сколько очков снимает очередной заход в арену. `chargedDays` — сколько дней
 * уже списано: без него повторный визит снимал бы полную сумму за весь простой,
 * и игрок терял рейтинг, просто открывая игру.
 */
export function decayCharge(mmr: number, daysIdle: number, chargedDays = 0): number {
  const pending = decayChargedDays(daysIdle) - chargedDays;
  if (pending <= 0) return 0;
  const available = mmr - Math.min(mmr, DECAY_FLOOR);
  return Math.min(available, pending * DECAY_STEP);
}

/** До какого значения сползает рейтинг после `daysIdle` суток простоя. */
export function decayTarget(mmr: number, daysIdle: number): number {
  return mmr - decayCharge(mmr, daysIdle, 0);
}

/** Награда, положенная за итоговое место сезона; null — места вне сотни. */
export function prizeForPlace(place: number): SeasonPrize | null {
  return SEASON_PRIZES.find(p => place <= p.maxPlace) ?? null;
}

/** Полоса подбора соперника: чем выше рейтинг, тем уже честный диапазон. */
export function pairingBand(mmr: number): number {
  return mmr >= 1650 ? 350 : 250;
}

/** Числовой id ранга для инбоксов и статистики (0..N-1). */
export const rankId = (mmr: number) => rankIndex(mmr);
