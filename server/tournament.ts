/**
 * Гильдейский турнир: сетка между гильдиями, внутри пары — личные бои по
 * замороженным снимкам билда.
 *
 * Исход всегда считает сервер (resolveDuel по сиду пары), поэтому:
 *  - шмот, снятый или улучшенный после регистрации, на розданные пары не влияет;
 *  - «нажать бой» ничего не выигрывает и не проигрывает: игрок смотрит тот бой,
 *    который сервер уже проиграл по сиду;
 *  - ничью в раунде ломает сумма силы составов, а при полном равенстве — жребий
 *    от сида матча, поэтому сетка всегда сходится.
 *
 * Фазы двигает ensurePhase(): тик на сервере зовёт его раз в минуту, плюс он
 * остаётся ленивым на запросах состояния и боя — так сетка не стоит, если
 * дедлайн пришёлся на ночь и никто не открыл экран.
 */
import { resolveDuel, duelSeed, duelPower, type SimFighter, type SimResult } from "../src/game/duelSim.ts";
import { duelSnapshot } from "../src/game/logic.ts";
import { mulberry32 } from "../src/game/data.ts";
import { validateClientState } from "./state-simulator.ts";
import {
  EARLY_CLOSE_AFTER_SEC, MIN_GUILD_LEVEL, MIN_ROSTER, ROUND_SEC, REGISTRATION_SEC,
  buildBracket, guildLevel, matchWinner, pairRoster, rosterCap,
} from "../src/game/tournamentRules.ts";

export {
  EARLY_CLOSE_AFTER_SEC, MIN_GUILD_LEVEL, MIN_ROSTER, MAX_ROSTER, ROUND_SEC, REGISTRATION_SEC,
  buildBracket, guildLevel, matchWinner, pairRoster, rosterCap, shuffleWith,
} from "../src/game/tournamentRules.ts";
export type { RosterEntry } from "../src/game/tournamentRules.ts";

export const SIM_VERSION = 1;
/** Ключ advisory-лока: гонка двух капитанов не должна создать две активные сетки. */
const LOCK_KEY = 740231;

const FIGHTER_NUMBERS = [
  "maxHp", "dmg", "as", "crit", "critDmg", "lifesteal", "dodge", "armor", "resist",
  "armorPen", "magicPen", "regen", "cooldownPct", "extraSkillDamagePct", "vulnBonus",
] as const;

/** Снимок пригоден для сима? Один NaN утёк бы в счёт пары и решил её молча. */
export function isFighterUsable(f: SimFighter | null | undefined): boolean {
  if (!f || typeof f !== "object") return false;
  if (!(f.maxHp > 0) || !(f.as > 0) || !(f.dmg >= 0)) return false;
  return FIGHTER_NUMBERS.every(k => Number.isFinite(f[k] as number));
}

/** Снимок билда из игрового блоба сейва; null — блоб в турнир не годится. */
export function snapshotFor(game: unknown): SimFighter | null {
  if (!game || typeof game !== "object") return null;
  if (validateClientState(game as any)) return null;
  let f: SimFighter;
  try {
    f = duelSnapshot(game as any);
  } catch {
    return null;
  }
  return isFighterUsable(f) ? f : null;
}

type Query = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

async function activeOn(q: Query): Promise<any | null> {
  const r = await q.query(
    `SELECT * FROM guild_tournaments WHERE status IN ('registration', 'bracket') ORDER BY id DESC LIMIT 1`
  );
  return r.rows[0] || null;
}

/** Активный турнир или null. */
export async function activeTournament(pool: any): Promise<any | null> {
  return activeOn(pool);
}

export interface RegisterResult {
  ok: boolean;
  error?: string;
  detail?: Record<string, unknown>;
  tournamentId?: number;
  roster?: number;
}

/**
 * Регистрация гильдии: снимки бойцов замораживаются здесь. Повторный вызов в окне
 * регистрации пересоставляет отряд (ушедшие выпадают, вернувшиеся получают
 * свежий снимок), после старта сетки состав не меняется вовсе.
 */
export async function registerGuild(pool: any, vkId: number): Promise<RegisterResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);

    const mem = await client.query(
      `SELECT gm.guild_id, gm.role, g.name, g.tag, g.xp
         FROM guild_members gm JOIN guilds g ON g.id = gm.guild_id
        WHERE gm.vk_user_id = $1`,
      [vkId]
    );
    if (!mem.rows.length) {
      await client.query("ROLLBACK");
      return { ok: false, error: "not_in_guild" };
    }
    const guild = mem.rows[0];
    if (guild.role === "member") {
      await client.query("ROLLBACK");
      return { ok: false, error: "not_officer" };
    }
    const level = guildLevel(Number(guild.xp));
    if (level < MIN_GUILD_LEVEL) {
      await client.query("ROLLBACK");
      return { ok: false, error: "guild_level_low", detail: { level } };
    }

    let t = await activeOn(client);
    if (t && t.status === "bracket") {
      await client.query("ROLLBACK");
      return { ok: false, error: "tournament_in_progress" };
    }
    if (!t) {
      const created = await client.query(
        `INSERT INTO guild_tournaments (status, sim_version, registration_ends_at)
         VALUES ('registration', $1, now() + make_interval(secs => $2::int))
         RETURNING *`,
        [SIM_VERSION, REGISTRATION_SEC]
      );
      t = created.rows[0];
    }
    if (t.status === "registration" && new Date(t.registration_ends_at).getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      return { ok: false, error: "registration_closed" };
    }

    const cap = rosterCap(level);
    const members = await client.query(
      `SELECT gm.vk_user_id, p.state->'game' AS game
         FROM guild_members gm JOIN players p ON p.vk_user_id = gm.vk_user_id
        WHERE gm.guild_id = $1`,
      [guild.guild_id]
    );
    const roster: { vk: number; power: number; name: string; snapshot: SimFighter }[] = [];
    for (const m of members.rows) {
      const snap = snapshotFor(m.game);
      if (!snap) continue;
      roster.push({ vk: Number(m.vk_user_id), power: duelPower(snap), name: snap.name, snapshot: snap });
    }
    roster.sort((x, y) => y.power - x.power || x.vk - y.vk);
    const cut = roster.slice(0, cap);
    if (cut.length < MIN_ROSTER) {
      await client.query("ROLLBACK");
      return { ok: false, error: "roster_small", detail: { have: cut.length, need: MIN_ROSTER, cap, level } };
    }

    // Состав пересобирается целиком: ушедшие и выпавшие из топа исчезают из сетки.
    await client.query(
      `DELETE FROM guild_tournament_entries WHERE tournament_id = $1 AND guild_id = $2`,
      [t.id, guild.guild_id]
    );
    // Боец, ушедший к сопернику, остаётся строкой в старом составе, а PK
    // (tournament_id, vk_user_id) не даёт ему заявиться второй раз: без этой чистки
    // одна такая пересылка навсегда блокировала бы регистрацию новой гильдии.
    await client.query(
      `DELETE FROM guild_tournament_entries
        WHERE tournament_id = $1 AND guild_id <> $2 AND vk_user_id = ANY($3::bigint[])`,
      [t.id, guild.guild_id, cut.map(e => e.vk)]
    );
    for (const e of cut) {
      await client.query(
        `INSERT INTO guild_tournament_entries (tournament_id, guild_id, vk_user_id, name, snapshot, power)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [t.id, guild.guild_id, e.vk, e.name.slice(0, 40), JSON.stringify(e.snapshot), e.power]
      );
    }
    await client.query("COMMIT");
    return {
      ok: true,
      tournamentId: Number(t.id),
      roster: cut.length,
      detail: { level, cap, guildId: Number(guild.guild_id), registrationEndsAt: t.registration_ends_at },
    };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* транзакция уже снята */ }
    throw e;
  } finally {
    client.release();
  }
}

/** Пары раунда с личными боями; нечётная гильдия получает тех-переход. */
async function insertRound(q: Query, tournamentId: number, round: number, guildIds: number[], seedKey: string) {
  const pairs = buildBracket(guildIds, duelSeed(seedKey));
  for (let i = 0; i < pairs.length; i++) {
    const { a, b } = pairs[i];
    const bye = b == null;
    const ins = await q.query(
      `INSERT INTO guild_tournament_matches (tournament_id, round, slot, guild_a, guild_b, bye, winner_guild, score_a, score_b, resolved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [tournamentId, round, i, a, b, bye, bye ? a : null, bye ? 1 : 0, 0, bye ? new Date().toISOString() : null]
    );
    if (!bye) await createMatchDuels(q, ins.rows[0]);
  }
  return pairs.length;
}

/** Личные бои пары: отряды гильдий укорачиваются до меньшего. */
async function createMatchDuels(q: Query, match: any) {
  const rosters = await q.query(
    `SELECT guild_id, vk_user_id, power FROM guild_tournament_entries
      WHERE tournament_id = $1 AND guild_id = ANY($2::int[])`,
    [match.tournament_id, [match.guild_a, match.guild_b]]
  );
  const side = (gid: number) => rosters.rows
    .filter(r => Number(r.guild_id) === Number(gid))
    .map(r => ({ vk: Number(r.vk_user_id), power: Number(r.power) }));
  const pairs = pairRoster(side(match.guild_a), side(match.guild_b), duelSeed(`m${match.id}`));
  if (!pairs.length) return;
  const params: unknown[] = [match.id];
  const values = pairs.map((p, i) => {
    params.push(p.a.vk, p.b.vk, p.seed);
    return `($1, ${i}, $${params.length - 2}, $${params.length - 1}, $${params.length})`;
  }).join(",");
  await q.query(
    `INSERT INTO guild_tournament_duels (match_id, idx, vk_user_id_a, vk_user_id_b, seed) VALUES ${values}`,
    params
  );
}

/** Капитан закрывает регистрацию досрочно: сетка строится сразу, если гильдий хотя бы две. */
export async function closeRegistration(pool: any, vkId: number): Promise<RegisterResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const t = await activeOn(client);
    if (!t || t.status !== "registration") {
      await client.query("ROLLBACK");
      return { ok: false, error: "no_registration" };
    }
    const mem = await client.query(
      `SELECT gm.role FROM guild_members gm
        JOIN guild_tournament_entries e ON e.guild_id = gm.guild_id AND e.tournament_id = $1
       WHERE gm.vk_user_id = $2 LIMIT 1`,
      [t.id, vkId]
    );
    if (!mem.rows.length || mem.rows[0].role === "member") {
      await client.query("ROLLBACK");
      return { ok: false, error: "not_officer" };
    }
    const n = await client.query(
      `SELECT count(DISTINCT guild_id)::int AS n FROM guild_tournament_entries WHERE tournament_id = $1`,
      [t.id]
    );
    if (Number(n.rows[0].n) < 2) {
      await client.query("ROLLBACK");
      return { ok: false, error: "need_two_guilds", detail: { guilds: Number(n.rows[0].n) } };
    }
    const openedAt = new Date(t.created_at).getTime();
    const earlyAllowed = !Number.isFinite(openedAt) || Date.now() - openedAt >= EARLY_CLOSE_AFTER_SEC * 1000;
    if (!earlyAllowed) {
      await client.query("ROLLBACK");
      return {
        ok: false,
        error: "too_early",
        detail: { waitSec: Math.ceil((openedAt + EARLY_CLOSE_AFTER_SEC * 1000 - Date.now()) / 1000) },
      };
    }
    await client.query(`UPDATE guild_tournaments SET registration_ends_at = now() WHERE id = $1`, [t.id]);
    await startBracket(client, t);
    await client.query("COMMIT");
    return { ok: true, detail: { round: 1 } };
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* транзакция уже снята */ }
    throw e;
  } finally {
    client.release();
  }
}

/** Регистрация → сетка: раунд 1 из всех зарегистрированных гильдий. */
async function startBracket(q: Query, t: any) {
  const rows = await q.query(
    `SELECT guild_id FROM guild_tournament_entries WHERE tournament_id = $1 GROUP BY guild_id ORDER BY guild_id`,
    [t.id]
  );
  const ids = rows.rows.map(r => Number(r.guild_id));
  await insertRound(q, Number(t.id), 1, ids, `t${t.id}:r1`);
  await q.query(
    `UPDATE guild_tournaments SET status = 'bracket', round = 1,
            round_ends_at = now() + make_interval(secs => $2::int) WHERE id = $1`,
    [t.id, ROUND_SEC]
  );
}

/** Разрешить все неразрешённые дуэли раунда и посчитать пары. */
async function resolveRound(q: Query, tournamentId: number, round: number) {
  const matches = await q.query(
    `SELECT * FROM guild_tournament_matches WHERE tournament_id = $1 AND round = $2 AND resolved_at IS NULL ORDER BY slot`,
    [tournamentId, round]
  );
  for (const m of matches.rows) await resolveMatch(q, m);
}

async function resolveMatch(q: Query, match: any) {
  if (match.bye) return;
  if (match.guild_a == null || match.guild_b == null) {
    // Гильдию расформировали по ходу раунда: пара закрывается в пользу уцелевшей,
    // бои проигрывать некому.
    await q.query(
      `UPDATE guild_tournament_matches SET winner_guild = $1, resolved_at = now() WHERE id = $2`,
      [match.guild_a ?? match.guild_b ?? null, match.id]
    );
    return;
  }
  const duels = await q.query(
    `SELECT * FROM guild_tournament_duels WHERE match_id = $1 AND resolved_at IS NULL ORDER BY idx`,
    [match.id]
  );
  if (duels.rows.length) {
    const vks = Array.from(new Set(
      duels.rows.flatMap((d: any) => [Number(d.vk_user_id_a), Number(d.vk_user_id_b)])
    ));
    const mem = await q.query(
      `SELECT vk_user_id, guild_id FROM guild_members WHERE vk_user_id = ANY($1::bigint[])`,
      [vks]
    );
    const memberGuild = new Map(mem.rows.map((r: any) => [Number(r.vk_user_id), Number(r.guild_id)]));
    const snaps = await q.query(
      `SELECT vk_user_id, snapshot FROM guild_tournament_entries
        WHERE tournament_id = $1 AND vk_user_id = ANY($2::bigint[])`,
      [match.tournament_id, vks]
    );
    const snapMap = new Map(snaps.rows.map((r: any) => [Number(r.vk_user_id), r.snapshot]));

    for (const d of duels.rows) {
      const a = Number(d.vk_user_id_a);
      const b = Number(d.vk_user_id_b);
      const inA = memberGuild.get(a) === Number(match.guild_a);
      const inB = memberGuild.get(b) === Number(match.guild_b);
      let winner: number | null = null;
      let tech = false;
      if (inA && !inB) { winner = a; tech = true; }
      else if (inB && !inA) { winner = b; tech = true; }
      else if (!inA && !inB) {
        // Оба ушли из гильдий: пару решает сила составов, бой не проигрывается.
        const pw = await q.query(
          `SELECT guild_id, coalesce(sum(power), 0)::int AS p FROM guild_tournament_entries
            WHERE tournament_id = $1 AND guild_id = ANY($2::int[]) GROUP BY guild_id`,
          [match.tournament_id, [match.guild_a, match.guild_b]]
        );
        const pa = Number(pw.rows.find((r: any) => Number(r.guild_id) === Number(match.guild_a))?.p ?? 0);
        const pb = Number(pw.rows.find((r: any) => Number(r.guild_id) === Number(match.guild_b))?.p ?? 0);
        winner = matchWinner(1, 0, pa, pb, duelSeed(`m${match.id}:void`)) === 0 ? a : b;
        tech = true;
      } else {
        const fa = snapMap.get(a) as SimFighter | undefined;
        const fb = snapMap.get(b) as SimFighter | undefined;
        if (!isFighterUsable(fa) || !isFighterUsable(fb)) {
          winner = a;
          tech = true;
        } else {
          // Один упавший сим не имеет права вешать закрытие всего раунда:
          // бой решает жребий его же сида, и раунд сходится.
          let w: 0 | 1;
          try {
            w = resolveDuel(fa, fb!, Number(d.seed)).winner;
          } catch {
            w = mulberry32(duelSeed(`d${d.id}:broken`))() < 0.5 ? 0 : 1;
            tech = true;
          }
          winner = w === 0 ? a : b;
        }
      }
      await q.query(
        `UPDATE guild_tournament_duels SET winner_vk = $1, tech = $2, resolved_at = now() WHERE id = $3`,
        [winner, tech, d.id]
      );
    }
  }

  const score = await q.query(
    `SELECT count(*) FILTER (WHERE winner_vk = vk_user_id_a)::int AS a,
            count(*) FILTER (WHERE winner_vk = vk_user_id_b)::int AS b
       FROM guild_tournament_duels WHERE match_id = $1`,
    [match.id]
  );
  const scoreA = Number(score.rows[0].a);
  const scoreB = Number(score.rows[0].b);
  const power = await q.query(
    `SELECT guild_id, coalesce(sum(power), 0)::int AS p FROM guild_tournament_entries
      WHERE tournament_id = $1 AND guild_id = ANY($2::int[]) GROUP BY guild_id`,
    [match.tournament_id, [match.guild_a, match.guild_b]]
  );
  const powerOf = (gid: number) => Number(power.rows.find((r: any) => Number(r.guild_id) === Number(gid))?.p ?? 0);
  const win = matchWinner(scoreA, scoreB, powerOf(match.guild_a), powerOf(match.guild_b), duelSeed(`m${match.id}:tie`));
  await q.query(
    `UPDATE guild_tournament_matches SET score_a = $1, score_b = $2, winner_guild = $3, resolved_at = now() WHERE id = $4`,
    [scoreA, scoreB, win === 0 ? match.guild_a : match.guild_b, match.id]
  );
}

/** Раунд закрыт: кто выиграл сетку — финал, иначе следующий раунд из победителей. */
async function advanceRound(q: Query, t: any) {
  const winners = await q.query(
    `SELECT winner_guild FROM guild_tournament_matches
      WHERE tournament_id = $1 AND round = $2 AND winner_guild IS NOT NULL ORDER BY slot`,
    [t.id, t.round]
  );
  // Расформированную гильдию в следующий раунд не тащим: пустой победитель в сетке
  // сломал бы вставку пары на внешнем ключе.
  const ids = winners.rows
    .map((r: any) => Number(r.winner_guild))
    .filter(n => Number.isInteger(n) && n > 0);
  if (ids.length <= 1) {
    await q.query(
      `UPDATE guild_tournaments SET status = 'finished', champion_guild_id = $1, finished_at = now(), round_ends_at = NULL WHERE id = $2`,
      [ids.length ? ids[0] : null, t.id]
    );
    return;
  }
  const round = Number(t.round) + 1;
  await insertRound(q, Number(t.id), round, ids, `t${t.id}:r${round}`);
  await q.query(
    `UPDATE guild_tournaments SET round = $1, round_ends_at = now() + make_interval(secs => $2::int) WHERE id = $3`,
    [round, ROUND_SEC, t.id]
  );
}

/**
 * Ленивая машина фаз: закрытие регистрации, разбор раунда и следующий раунд
 * происходят на первом запросе после дедлайна. Под advisory-локом, иначе два
 * параллельных запроса вдвоём построили бы один раунд дважды.
 */
export async function ensurePhase(pool: any): Promise<void> {
  const client = await pool.connect();
  let done = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [LOCK_KEY]);
    const t = await activeOn(client);
    if (t) {
      const now = Date.now();
      if (t.status === "registration" && new Date(t.registration_ends_at).getTime() <= now) {
        const n = await client.query(
          `SELECT count(DISTINCT guild_id)::int AS n FROM guild_tournament_entries WHERE tournament_id = $1`,
          [t.id]
        );
        if (Number(n.rows[0].n) < 2) {
          await client.query(`UPDATE guild_tournaments SET status = 'cancelled', finished_at = now() WHERE id = $1`, [t.id]);
        } else {
          await startBracket(client, t);
        }
      } else if (t.status === "bracket" && t.round_ends_at && new Date(t.round_ends_at).getTime() <= now) {
        await resolveRound(client, Number(t.id), Number(t.round));
        await advanceRound(client, t);
      }
    }
    await client.query("COMMIT");
    done = true;
  } finally {
    if (!done) { try { await client.query("ROLLBACK"); } catch { /* транзакция уже снята */ } }
    client.release();
  }
}

export interface StateOptions {
  /** Разобрать дедлайны и построить следующий раунд перед выдачей состояния. */
  lazy?: boolean;
}

/** Дедлайн фазы уже прошёл? Опрос состояния ходит часто, поэтому транзакцию с
 *  advisory-локом открываем только когда двигать действительно нужно. */
async function deadlinePassed(pool: any): Promise<boolean> {
  const t = await activeTournament(pool);
  if (!t) return false;
  const now = Date.now();
  if (t.status === "registration") return new Date(t.registration_ends_at).getTime() <= now;
  if (t.status === "bracket" && t.round_ends_at) return new Date(t.round_ends_at).getTime() <= now;
  return false;
}

/** Всё, что нужно клиенту: фаза, сетка, мои бои и составы гильдий. */
export async function tournamentState(pool: any, vkId: number, opts: StateOptions = {}): Promise<any> {
  if (opts.lazy !== false && await deadlinePassed(pool)) {
    // Фаза не должна утаскивать за собой экран: если пересчёт раунда упал,
    // игроку показываем текущую сетку, а тик на сервере попробует ещё раз.
    try { await ensurePhase(pool); } catch (e) { console.error("[tournament] lazy ensurePhase:", (e as Error)?.message || e); }
  }
  const t = await activeTournament(pool);
  if (!t) return { tournament: null };

  const mem = await pool.query(`SELECT guild_id, role FROM guild_members WHERE vk_user_id = $1`, [vkId]);
  const myGuildId = mem.rows.length ? Number(mem.rows[0].guild_id) : null;

  const entries = await pool.query(
    `SELECT e.guild_id, e.vk_user_id, e.name, e.power, g.name AS guild_name, g.tag
       FROM guild_tournament_entries e JOIN guilds g ON g.id = e.guild_id
      WHERE e.tournament_id = $1`,
    [t.id]
  );
  const guilds = new Map<number, { id: number; name: string; tag: string; members: number; power: number }>();
  for (const e of entries.rows) {
    const gid = Number(e.guild_id);
    const cur = guilds.get(gid) || { id: gid, name: e.guild_name, tag: e.tag, members: 0, power: 0 };
    cur.members += 1;
    cur.power += Number(e.power);
    guilds.set(gid, cur);
  }

  const matches = await pool.query(
    `SELECT * FROM guild_tournament_matches WHERE tournament_id = $1 ORDER BY round, slot`,
    [t.id]
  );

  let myDuels: any[] = [];
  let mySnap: SimFighter | null = null;
  if (myGuildId) {
    const d = await pool.query(
      `SELECT d.id, d.idx, d.seed, d.winner_vk, d.tech, d.resolved_at, d.vk_user_id_a, m.round, m.id AS match_id,
              m.guild_a, m.guild_b, m.score_a, m.score_b, m.winner_guild, m.bye,
              fe.vk_user_id AS foe_vk, fe.name AS foe_name, fe.power AS foe_power, fe.snapshot AS foe_snapshot
         FROM guild_tournament_duels d
         JOIN guild_tournament_matches m ON m.id = d.match_id
         LEFT JOIN guild_tournament_entries fe ON fe.tournament_id = m.tournament_id
               AND fe.vk_user_id = CASE WHEN d.vk_user_id_a = $2 THEN d.vk_user_id_b ELSE d.vk_user_id_a END
        WHERE m.tournament_id = $1 AND (d.vk_user_id_a = $2 OR d.vk_user_id_b = $2)
        ORDER BY m.round, d.idx`,
      [t.id, vkId]
    );
    myDuels = d.rows;
    // Свой снимок отдаём вместе с чужим: без него клиент не знает, от какой
    // maxHp отсчитывать полосу здоровья в проигрывании боя.
    const me = await pool.query(
      `SELECT snapshot FROM guild_tournament_entries WHERE tournament_id = $1 AND vk_user_id = $2`,
      [t.id, vkId]
    );
    const snap = me.rows[0]?.snapshot;
    mySnap = isFighterUsable(snap) ? snap : null;
  }

  const myLevel = myGuildId ? await guildLevelFor(pool, myGuildId) : 1;

  return {
    tournament: {
      id: Number(t.id),
      status: t.status,
      round: Number(t.round),
      simVersion: Number(t.sim_version),
      championGuildId: t.champion_guild_id == null ? null : Number(t.champion_guild_id),
      registrationEndsAt: t.registration_ends_at,
      roundEndsAt: t.round_ends_at,
      myGuildId,
      rosterCap: myGuildId ? rosterCap(myLevel) : 0,
    },
    guilds: [...guilds.values()],
    matches: matches.rows.map((m: any) => ({
      id: Number(m.id),
      round: Number(m.round),
      slot: Number(m.slot),
      guildA: m.guild_a == null ? null : Number(m.guild_a),
      guildB: m.guild_b == null ? null : Number(m.guild_b),
      scoreA: Number(m.score_a),
      scoreB: Number(m.score_b),
      winnerGuild: m.winner_guild == null ? null : Number(m.winner_guild),
      bye: !!m.bye,
      resolved: !!m.resolved_at,
    })),
    myDuels: myDuels.map((d: any) => ({
      id: Number(d.id),
      idx: Number(d.idx),
      round: Number(d.round),
      matchId: Number(d.match_id),
      seed: Number(d.seed),
      /** 0 — я боец A, 1 — боец B: по этому числу клиент читает исход и лог сима. */
      mySide: (Number(d.vk_user_id_a) === vkId ? 0 : 1) as 0 | 1,
      me: mySnap,
      foe: {
        vk: d.foe_vk == null ? null : Number(d.foe_vk),
        name: d.foe_name || "Боец",
        power: d.foe_power == null ? 0 : Number(d.foe_power),
        snapshot: d.foe_snapshot || null,
      },
      resolved: !!d.resolved_at,
      winnerVk: d.winner_vk == null ? null : Number(d.winner_vk),
      /** Исход именно для меня: клиент не знает свой vk id вне профиля VK, а кнопка красится по нему. */
      won: d.winner_vk != null && Number(d.winner_vk) === vkId,
      tech: !!d.tech,
    })),
  };
}

async function guildLevelFor(pool: any, guildId: number): Promise<number> {
  const r = await pool.query(`SELECT xp FROM guilds WHERE id = $1`, [guildId]);
  return r.rows.length ? guildLevel(Number(r.rows[0].xp)) : 1;
}

/**
 * Бой игрока: сервер проигрывает его по сиду и отдаёт исход с полной хронологией,
 * чтобы клиент показывал ровно то, что посчитал сервер. Разрешение идемпотентно —
 * повторный вызов того же боя даёт тот же результат.
 */
export async function fightDuel(pool: any, vkId: number, duelId: number): Promise<{ ok: boolean; error?: string; duel?: any; result?: SimResult; fighters?: [SimFighter, SimFighter] | null }> {
  // Фазу двигаем только когда дедлайн реально наступил: боёв много, а ensurePhase
  // на каждый запрос превращает просмотр дуэли в очередь на advisory-лок.
  if (await deadlinePassed(pool)) {
    try { await ensurePhase(pool); } catch (e) { console.error("[tournament] fight ensurePhase:", (e as Error)?.message || e); }
  }
  const q = await pool.query(
    `SELECT d.*, m.tournament_id, m.round, m.guild_a, m.guild_b
       FROM guild_tournament_duels d JOIN guild_tournament_matches m ON m.id = d.match_id
      WHERE d.id = $1`,
    [duelId]
  );
  if (!q.rows.length) return { ok: false, error: "not_found" };
  const row = q.rows[0];
  const a = Number(row.vk_user_id_a);
  const b = Number(row.vk_user_id_b);
  if (vkId !== a && vkId !== b) return { ok: false, error: "not_your_duel" };

  const t = await pool.query(`SELECT status, sim_version FROM guild_tournaments WHERE id = $1`, [row.tournament_id]);
  if (!t.rows.length) return { ok: false, error: "not_found" };
  if (t.rows[0].status !== "bracket") return { ok: false, error: "tournament_not_active" };
  if (Number(t.rows[0].sim_version) !== SIM_VERSION) return { ok: false, error: "sim_version_mismatch" };

  const mem = await pool.query(
    `SELECT vk_user_id, guild_id FROM guild_members WHERE vk_user_id = ANY($1::bigint[])`,
    [[a, b]]
  );
  const memberGuild = new Map(mem.rows.map((r: any) => [Number(r.vk_user_id), Number(r.guild_id)]));
  const inA = memberGuild.get(a) === Number(row.guild_a);
  const inB = memberGuild.get(b) === Number(row.guild_b);
  const tech = !inA || !inB;
  const mySide: 0 | 1 = vkId === a ? 0 : 1;

  if (tech) {
    const winner = inA ? a : b;
    if (!row.resolved_at) {
      await pool.query(`UPDATE guild_tournament_duels SET winner_vk = $1, tech = true, resolved_at = now() WHERE id = $2`, [winner, duelId]);
    }
    return { ok: true, duel: { winnerVk: winner, tech: true, resolved: true, mySide, won: winner === vkId }, result: undefined, fighters: null };
  }

  const snaps = await pool.query(
    `SELECT vk_user_id, snapshot FROM guild_tournament_entries
      WHERE tournament_id = $1 AND vk_user_id = ANY($2::bigint[])`,
    [row.tournament_id, [a, b]]
  );
  const snapMap = new Map(snaps.rows.map((r: any) => [Number(r.vk_user_id), r.snapshot]));
  const fa = snapMap.get(a) as SimFighter | undefined;
  const fb = snapMap.get(b) as SimFighter | undefined;
  if (!isFighterUsable(fa) || !isFighterUsable(fb)) {
    return { ok: false, error: "snapshot_missing" };
  }
  const result = resolveDuel(fa!, fb!, Number(row.seed));
  const winner = result.winner === 0 ? a : b;
  if (!row.resolved_at) {
    await pool.query(`UPDATE guild_tournament_duels SET winner_vk = $1, tech = false, resolved_at = now() WHERE id = $2`, [winner, duelId]);
  }
  // Снимки обоих боёв уходят клиенту вместе с логом: без них полосы здоровья в
  // проигрывании не от чего мерить, а пересчёт на клиенте разошёлся бы с сервером.
  return { ok: true, duel: { winnerVk: winner, tech: false, resolved: true, mySide, won: winner === vkId }, result, fighters: [fa!, fb!] };
}