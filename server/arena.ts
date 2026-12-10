/**
 * Арена с серверным судом.
 *
 * Раньше `/api/duel/result` принимал голое `{opponent_id, win}`: билет гарантировал,
 * что пара существовала, но не то, что в ней победили. Значит любой клиент мог
 * нарисовать себе верх таблицы лидеров, суточные награды ранга и сезонные призы.
 * Здесь исход считает сервер: снимки билдов берутся из его копий сейвов, бой
 * проигрывает `resolveDuel` с серверным сидом, и игрок получает уже готовый
 * реплей — как в гильдейском турнире.
 *
 * Второй дырой был бесплатный reroll: если выдавать противника до решения,
 * игрок может перебирать пары, пока не найдёт выигрышную. Поэтому рейтинг
 * применяется в момент выдачи соперника, а не в момент просмотра боя.
 */
import { resolveDuel, duelSeed, type SimFighter, type SimResult } from "../src/game/duelSim.ts";
import { snapshotFor, SIM_VERSION } from "./tournament.ts";
import {
  DUEL_DAILY_LIMIT, PLACEMENT_MATCHES, REMATCH_DAILY, applyDuel, decayCharge, decayChargedDays, duelReward,
  prizeForPlace, rankOf, seasonDaysLeft, seasonId, softReset,
} from "../src/game/rating.ts";

export type Query = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

/** TIMESTAMPTZ приходит то Date, то строкой — в тестах и вовсе null. */
function msOf(value: unknown): number | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  const parsed = Date.parse(String(value));
  return Number.isNaN(parsed) ? null : parsed;
}

export interface ArenaRow {
  id: number;
  mmr: number;
  wins: number;
  losses: number;
  season: string;
  best: number;
  placementLeft: number;
  streak: number;
  bestStreak: number;
  lastDuelAt: number | null;
  seasonPlace: number | null;
  decayDays: number;
  game: unknown;
}

const ARENA_COLUMNS = `mmr, wins, losses, mmr_season, season_best_mmr, placement_left, streak,
       best_streak, last_duel_at, season_place, decay_days, state->'game' AS game`;

function toRow(id: number, row: any): ArenaRow {
  return {
    id,
    mmr: Number(row?.mmr) || 0,
    wins: Number(row?.wins) || 0,
    losses: Number(row?.losses) || 0,
    season: String(row?.mmr_season ?? ""),
    best: Number(row?.season_best_mmr) || 0,
    placementLeft: Number.isInteger(row?.placement_left) ? row.placement_left : PLACEMENT_MATCHES,
    streak: Number(row?.streak) || 0,
    bestStreak: Number(row?.best_streak) || 0,
    lastDuelAt: msOf(row?.last_duel_at),
    seasonPlace: Number.isInteger(row?.season_place) ? row.season_place : null,
    decayDays: Number(row?.decay_days) || 0,
    game: row?.game ?? null,
  };
}

export async function loadArena(db: Query, id: number, lock = false): Promise<ArenaRow | null> {
  const res = await db.query(
    `SELECT ${ARENA_COLUMNS} FROM players WHERE vk_user_id = $1${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  return res.rowCount ? toRow(id, res.rows[0]) : null;
}

/** Место в текущем сезоне считается по лучшему рейтингу, а не по сегодняшнему. */
export async function seasonPlace(db: Query, id: number): Promise<number> {
  const res = await db.query(
    `SELECT (SELECT COUNT(*) FROM players p WHERE COALESCE(p.season_best_mmr, 0) > COALESCE(m.season_best_mmr, 0)) + 1 AS place
       FROM players m WHERE m.vk_user_id = $1`,
    [id],
  );
  return Number(res.rows[0]?.place) || 1;
}

/** Место в живой таблице: строго выше меня + я сам. */
export async function livePlace(db: Query, mmr: number): Promise<number> {
  const res = await db.query("SELECT COUNT(*)::int + 1 AS place FROM players WHERE mmr > $1", [mmr]);
  return Number(res.rows[0]?.place) || 1;
}

export interface SeasonRollover {
  changed: boolean;
  mmr: number;
  place: number | null;
  prize: { title: string; gold: number; gems: number } | null;
  rank: string | null;
  best: number;
}

/**
 * Смена сезона: награда в inbox, мягкий сброс, новый комплект калибровки.
 * Вызывается лениво из любой операции с ареной, поэтому опаздывающий игрок
 * получает свой приз при следующем заходе, а не теряет его.
 */
export async function ensureSeason(db: Query, id: number, now: Date = new Date()): Promise<SeasonRollover> {
  const current = seasonId(now);
  const row = await loadArena(db, id, true);
  if (!row) return { changed: false, mmr: 0, place: null, prize: null, rank: null, best: 0 };
  if (row.season === current) {
    return { changed: false, mmr: row.mmr, place: row.seasonPlace, prize: null, rank: null, best: Math.max(row.best, row.mmr) };
  }

  // Пустой сезон — это новый или сброшенный аккаунт: он ни в каком месяце не играл,
  // поэтому место в таблице ему не платят, а просто привязывают к текущему сезону.
  // Без этой ветки каждый новичок получал конверт «Чемпион сезона».
  if (!row.season) {
    await db.query(
      "UPDATE players SET mmr_season = $2, season_best_mmr = GREATEST(COALESCE(season_best_mmr, 0), mmr), updated_at = now() WHERE vk_user_id = $1",
      [id, current],
    );
    return { changed: false, mmr: row.mmr, place: row.seasonPlace, prize: null, rank: null, best: Math.max(row.best, row.mmr) };
  }

  const best = Math.max(row.best, row.mmr, 1000);
  const place = await seasonPlace(db, id);
  const prize = prizeForPlace(place);
  const rank = rankOf(best);
  // Один конверт на сезон: место даёт главную награду, ранг — страховку для тех,
  // кто силён, но в сотню не влез.
  await db.query("INSERT INTO inbox (vk_user_id, item) VALUES ($1, $2::jsonb)", [
    id,
    JSON.stringify({
      kind: "season_prize",
      season: row.season || current,
      place,
      title: prize?.title ?? `${place}-е место`,
      gold: (prize?.gold ?? 0) + rank.gold,
      gems: (prize?.gems ?? 0) + rank.gems,
      rank: rank.name,
      best,
    }),
  ]);
  const fresh = softReset(best);
  await db.query(
    `UPDATE players
        SET mmr = $2, mmr_season = $3, season_best_mmr = $2, placement_left = $4, streak = 0,
            season_place = $5, last_duel_at = NULL, decay_days = 0, updated_at = now()
      WHERE vk_user_id = $1`,
    [id, fresh, current, PLACEMENT_MATCHES, place],
  );
  return {
    changed: true, mmr: fresh, place, best,
    prize: prize ? { title: prize.title, gold: prize.gold + rank.gold, gems: prize.gems + rank.gems } : { title: rank.name, gold: rank.gold, gems: rank.gems },
    rank: rank.name,
  };
}

export interface DecayResult { mmr: number; lost: number; daysIdle: number }

/** Спад за простой: один запрос = одна запись, повторный вызов ничего не снимает. */
export async function applyDecay(db: Query, id: number, now: Date = new Date()): Promise<DecayResult> {
  const row = await loadArena(db, id, true);
  if (!row || !row.lastDuelAt) return { mmr: row?.mmr ?? 0, lost: 0, daysIdle: 0 };
  const daysIdle = Math.floor((now.getTime() - row.lastDuelAt) / 86_400_000);
  const lost = decayCharge(row.mmr, daysIdle, row.decayDays);
  if (lost <= 0) return { mmr: row.mmr, lost: 0, daysIdle };
  await db.query(
    "UPDATE players SET mmr = $2, decay_days = $3, updated_at = now() WHERE vk_user_id = $1",
    [id, row.mmr - lost, decayChargedDays(daysIdle)],
  );
  return { mmr: row.mmr - lost, lost, daysIdle };
}

export interface OpponentCandidate {
  id: number;
  name: string;
  avatar?: string;
  mmr: number;
  wins: number;
  losses: number;
  placementLeft: number;
  streak: number;
  fighter: SimFighter;
}

/**
 * Свежие соперники с пригодным снимком билда; пустой список — арена сейчас офлайн.
 * Пары, отфулфилленные `REMATCH_DAILY` раз за сутки, исключаются на уровне запроса:
 * иначе фарм одного слабого аккаунта обходит суточный потолок рейтинга.
 */
export async function pickOpponents(
  db: Query, me: number, mmr: number, band: number,
): Promise<OpponentCandidate[]> {
  const res = await db.query(`
    SELECT p.vk_user_id, p.first_name, p.last_name, p.avatar_url, p.mmr, p.wins, p.losses,
           p.placement_left, p.streak, p.state->'game' AS game
      FROM players p
     WHERE p.vk_user_id <> $1
       AND p.updated_at > now() - interval '14 days'
       AND p.mmr BETWEEN $2 AND $3
       AND (SELECT COUNT(*) FROM duel_history h
             WHERE h.vk_user_id = $1 AND h.opponent_id = p.vk_user_id
               AND h.created_at > date_trunc('day', now())) < $4
     ORDER BY abs(p.mmr - $5) ASC, p.updated_at DESC
     LIMIT 12
  `, [me, mmr - band, mmr + band, REMATCH_DAILY, mmr]);
  const out: OpponentCandidate[] = [];
  for (const row of res.rows) {
    const fighter = snapshotFor(row.game);
    if (!fighter) continue;
    out.push({
      id: Number(row.vk_user_id),
      name: `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim().slice(0, 40) || "Герой",
      avatar: row.avatar_url ?? undefined,
      mmr: Number(row.mmr) || 1000,
      wins: Number(row.wins) || 0,
      losses: Number(row.losses) || 0,
      placementLeft: Number.isInteger(row.placement_left) ? row.placement_left : 0,
      streak: Number(row.streak) || 0,
      fighter,
    });
  }
  return out;
}

export async function duelsToday(db: Query, me: number): Promise<number> {
  const res = await db.query(
    "SELECT COUNT(*)::int AS n FROM duel_history WHERE vk_user_id = $1 AND created_at > date_trunc('day', now())",
    [me],
  );
  return Number(res.rows[0]?.n) || 0;
}

export interface RatedDuel {
  ok: boolean;
  error?: string;
  won?: boolean;
  delta?: number;
  mmr?: number;
  place?: number;
  streak?: number;
  bestStreak?: number;
  placementLeft?: number;
  provisional?: boolean;
  reward?: { gold: number; gems: number; tokens: number };
  season?: string;
  result?: SimResult;
  fighters?: [SimFighter, SimFighter];
  foe?: { id: number; name: string; mmr: number; before: number; after: number };
}

/**
 * Один вызов = один сыгранный и уже решённый бой.
 * `db` — клиент транзакции: вызывающий обязан открыть и закрыть её сам.
 */
async function pairRows(db: Query, me: number, foeId: number) {
  const res = await db.query(
    `SELECT vk_user_id, first_name, last_name, ${ARENA_COLUMNS} FROM players WHERE vk_user_id IN ($1, $2) ORDER BY vk_user_id FOR UPDATE`,
    [Math.min(me, foeId), Math.max(me, foeId)],
  );
  if (res.rowCount !== 2) return null;
  const raw = new Map<number, any>(res.rows.map(r => [Number(r.vk_user_id), r]));
  const mine = toRow(me, raw.get(me));
  const foe = toRow(foeId, raw.get(foeId));
  return mine && foe ? { mine, foe, raw } : null;
}

export async function fightRated(
  db: Query,
  me: number,
  foeId: number,
  now: Date = new Date(),
): Promise<RatedDuel> {
  let pair = await pairRows(db, me, foeId);
  if (!pair) return { ok: false, error: "opponent_not_found" };

  const rolled = [(await ensureSeason(db, me, now)).changed, (await ensureSeason(db, foeId, now)).changed];
  // Мягкий сброс сезона меняет в базе mmr и placement_left. Без перечитки бой
  // посчитался бы от старого рейтинга, а запись боя затёрла бы сброс обратно.
  if (rolled.some(Boolean)) pair = (await pairRows(db, me, foeId)) ?? pair;
  const { mine, foe } = pair;

  // Лимиты перепроверяются под замком: две параллельные заявки иначе прошли бы
  // мимо суточного потолка и мимо ограничения на реванш.
  if (await duelsToday(db, me) >= DUEL_DAILY_LIMIT) return { ok: false, error: "duel_daily_limit" };
  const rematches = await db.query(
    "SELECT COUNT(*)::int AS n FROM duel_history WHERE vk_user_id = $1 AND opponent_id = $2 AND created_at > date_trunc('day', now())",
    [me, foeId],
  );
  if ((Number(rematches.rows[0]?.n) || 0) >= REMATCH_DAILY) return { ok: false, error: "rematch_limit" };

  const myFighter = snapshotFor(mine.game);
  const foeFighter = snapshotFor(foe.game);
  if (!myFighter) return { ok: false, error: "no_snapshot" };
  if (!foeFighter) return { ok: false, error: "foe_snapshot" };

  // Сид привязан к паре и к количеству сыгранных боёв: игрок не может ни выбрать
  // его, ни повторить удачный.
  const seed = duelSeed(`arena:${me}:${foeId}:${mine.wins + mine.losses}:${now.getTime()}`);
  const sim = resolveDuel(myFighter, foeFighter, seed, { maxSecs: 60 });
  const won = sim.winner === 0;

  const my = applyDuel({ mmr: mine.mmr, placementLeft: mine.placementLeft, streak: mine.streak }, foe.mmr, won);
  const theirs = applyDuel({ mmr: foe.mmr, placementLeft: foe.placementLeft, streak: foe.streak }, mine.mmr, !won);
  const season = seasonId(now);
  const reward = duelReward(won, my.mmr, my.streak);

  await writeDuel(db, me, my, season);
  await writeDuel(db, foeId, theirs, season);
  await db.query(
    "INSERT INTO duel_history (vk_user_id, season, opponent_id, won, mmr_before, mmr_after, delta, sim_version) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [me, season, foeId, won, mine.mmr, my.mmr, my.delta, SIM_VERSION],
  );
  await db.query(
    "INSERT INTO duel_history (vk_user_id, season, opponent_id, won, mmr_before, mmr_after, delta, sim_version) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    [foeId, season, me, !won, foe.mmr, theirs.mmr, theirs.delta, SIM_VERSION],
  );

  const place = await livePlace(db, my.mmr);
  const foeRow = pair.raw.get(foeId);
  const foeName = `${foeRow?.first_name ?? ""} ${foeRow?.last_name ?? ""}`.trim().slice(0, 40) || "Герой";
  return {
    ok: true,
    won,
    delta: my.delta,
    mmr: my.mmr,
    place,
    streak: my.streak,
    bestStreak: Math.max(mine.bestStreak, my.streak),
    placementLeft: my.placementLeft,
    provisional: my.provisional,
    reward,
    season,
    result: sim,
    fighters: [myFighter, foeFighter],
    foe: { id: foeId, name: foeName, mmr: theirs.mmr, before: foe.mmr, after: theirs.mmr },
  };
}

/** Обновление строки игрока после решённого боя. */
async function writeDuel(
  db: Query,
  id: number,
  out: { mmr: number; won: boolean; streak: number; placementLeft: number },
  season: string,
): Promise<void> {
  await db.query(
    `UPDATE players
        SET mmr = $2, wins = wins + $3, losses = losses + $4, streak = $5,
            best_streak = GREATEST(COALESCE(best_streak, 0), $5),
            placement_left = $6, season_best_mmr = GREATEST(COALESCE(season_best_mmr, 0), $2),
            mmr_season = $7, last_duel_at = now(), decay_days = 0, updated_at = now()
      WHERE vk_user_id = $1`,
    [id, out.mmr, out.won ? 1 : 0, out.won ? 0 : 1, out.streak, out.placementLeft, season],
  );
}

export interface ArenaSummary {
  mmr: number;
  rank: string;
  rankColor: string;
  wins: number;
  losses: number;
  streak: number;
  bestStreak: number;
  best: number;
  place: number;
  seasonPlace: number | null;
  season: string;
  daysLeft: number;
  placementLeft: number;
  duelsToday: number;
  dailyLimit: number;
  rematchLimit: number;
  decayDaysIdle: number;
  history: { opponentId: number; won: boolean; delta: number; mmr: number; at: string }[];
}

/** Всё, что нужно экрану рейтинга, одним запросом на чтение. */
export async function arenaSummary(db: Query, id: number, now: Date = new Date()): Promise<ArenaSummary | null> {
  const row = await loadArena(db, id);
  if (!row) return null;
  const history = await db.query(
    `SELECT opponent_id, won, delta, mmr_after, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS at
       FROM duel_history WHERE vk_user_id = $1 ORDER BY id DESC LIMIT 12`,
    [id],
  );
  const daysIdle = row.lastDuelAt ? Math.floor((now.getTime() - row.lastDuelAt) / 86_400_000) : 0;
  const rank = rankOf(row.mmr);
  return {
    mmr: row.mmr,
    rank: rank.name,
    rankColor: rank.color,
    wins: row.wins,
    losses: row.losses,
    streak: row.streak,
    bestStreak: row.bestStreak,
    best: Math.max(row.best, row.mmr),
    place: await livePlace(db, row.mmr),
    seasonPlace: row.seasonPlace,
    season: seasonId(now),
    daysLeft: seasonDaysLeft(now),
    placementLeft: row.placementLeft,
    duelsToday: await duelsToday(db, id),
    dailyLimit: DUEL_DAILY_LIMIT,
    rematchLimit: REMATCH_DAILY,
    decayDaysIdle: daysIdle,
    history: history.rows.map(r => ({
      opponentId: Number(r.opponent_id),
      won: Boolean(r.won),
      delta: Number(r.delta) || 0,
      mmr: Number(r.mmr_after) || 0,
      at: String(r.at ?? ""),
    })),
  };
}
