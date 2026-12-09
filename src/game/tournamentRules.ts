/**
 * Чистые правила гильдейского турнира: допуск, сетка, личные бои пары и
 * тай-брейки. Их считает и сервер (`server/tournament.ts`), и dev-мир в браузере
 * (`src/platform/devGuildWorld.ts`) — если бы формулы жили в двух местах, локальная
 * проверка показывала бы не тот механизм, который играет на проде.
 */
import { duelSeed } from "./duelSim";
import { mulberry32 } from "./data";

export const REGISTRATION_SEC = 48 * 3600;
export const ROUND_SEC = 24 * 3600;
/** Без этого допуска в сетку не попасть: слабая гильдия проиграла бы все бои подряд. */
export const MIN_GUILD_LEVEL = 3;
export const MIN_ROSTER = 5;
export const MAX_ROSTER = 30;
/**
 * Раньше этого окна досрочно закрывать регистрацию нельзя: любой капитан с
 * пятью бойцами иначе закрыл бы набор в первую минуту и оставил остальные
 * гильдии без турнира.
 */
export const EARLY_CLOSE_AFTER_SEC = 24 * 3600;

/** Отряд гильдии на турнир: 10 человек на первом уровне, +5 за уровень, потолок 30. */
export function rosterCap(guildLevel: number): number {
  return Math.min(MAX_ROSTER, 10 + 5 * (Math.max(1, Math.floor(guildLevel)) - 1));
}

/** Уровень гильдии из опыта — та же формула, что в /api/guild/*. */
export function guildLevel(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 40)) + 1;
}

export function shuffleWith<T>(items: T[], rnd: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Пары раунда; нечётная гильдия остаётся с парой без соперника (bye). */
export function buildBracket(guildIds: number[], seed: number): { a: number; b: number | null }[] {
  const ids = shuffleWith(guildIds, mulberry32(seed >>> 0));
  const out: { a: number; b: number | null }[] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) out.push({ a: ids[i], b: ids[i + 1] });
  if (ids.length % 2 === 1) out.push({ a: ids[ids.length - 1], b: null });
  return out;
}

export interface RosterEntry {
  vk: number;
  power: number;
}

/**
 * Личные бои пары: отряды укорачиваются до меньшего, поэтому у большей гильдии
 * лишние бойцы ждут следующего раунда. Сид каждого боя выводится от сида матча,
 * так что пересчёт пары всегда даёт те же бои в том же порядке.
 */
export function pairRoster<T extends RosterEntry>(a: T[], b: T[], seed: number): { a: T; b: T; seed: number }[] {
  const k = Math.min(a.length, b.length);
  if (k <= 0) return [];
  const sa = shuffleWith(a, mulberry32(duelSeed(`${seed}:a`)));
  const sb = shuffleWith(b, mulberry32(duelSeed(`${seed}:b`)));
  return sa.slice(0, k).map((x, i) => ({ a: x, b: sb[i], seed: duelSeed(`${seed}:d${i}`) }));
}

/** Счёт пары: больше личных побед; при равенстве — сила составов, потом жребий. */
export function matchWinner(scoreA: number, scoreB: number, powerA: number, powerB: number, tieSeed: number): 0 | 1 {
  if (scoreA !== scoreB) return scoreA > scoreB ? 0 : 1;
  if (powerA !== powerB) return powerA > powerB ? 0 : 1;
  return mulberry32(tieSeed >>> 0)() < 0.5 ? 0 : 1;
}
