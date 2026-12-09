import { describe, expect, it } from "vitest";
import {
  fightDuel, registerGuild, closeRegistration, ensurePhase,
  SIM_VERSION, MIN_ROSTER, EARLY_CLOSE_AFTER_SEC,
} from "./tournament.ts";
import { resolveDuel, duelSeed } from "../src/game/duelSim.ts";
import { newGame, reducer, getStats, duelSnapshot } from "../src/game/logic.ts";
import type { GameState } from "../src/game/types";

/**
 * Проверка допуска: как простой игрок пытается получить чужой бой, чужую заявку
 * или лишнее начисление. БД подставная — она отвечает строками и записывает весь
 * SQL, поэтому видно не только код ошибки, но и то, что сервер ничего не записал.
 */

const saveAt = (level: number, name: string): GameState => {
  let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name });
  s.hero.level = level;
  s.hero.hp = getStats(s).maxHp;
  return s;
};

const snap = (level: number, name: string) => duelSnapshot(saveAt(level, name));
const inSec = (sec: number) => new Date(Date.now() + sec * 1000).toISOString();

type Handler = { re: RegExp; rows?: any[] | ((params?: any[]) => any[]) };

function fakeDb(handlers: Handler[]) {
  const calls: { sql: string; params?: any[] }[] = [];
  const run = async (sql: string, params?: any[]) => {
    calls.push({ sql, params });
    for (const h of handlers) {
      if (h.re.test(sql)) {
        const rows = typeof h.rows === "function" ? h.rows(params) : h.rows ?? [];
        return { rows, rowCount: rows.length };
      }
    }
    return { rows: [], rowCount: 0 };
  };
  const writes = () => calls.filter(c => !/^\s*(SELECT|BEGIN|COMMIT|ROLLBACK)/i.test(c.sql) && !/advisory/i.test(c.sql));
  const touched = (re: RegExp) => calls.some(c => re.test(c.sql));
  return {
    calls,
    writes,
    touched,
    query: run,
    connect: async () => ({ query: run, release: () => {} }),
  };
}

const guildRow = { guild_id: 7, role: "officer", name: "Бездна", tag: "BDN", xp: 6400 };
const member = (vk: number, level = 30) => ({ vk_user_id: vk, game: saveAt(level, `Герой ${vk}`) });
const roster = (from: number, n = MIN_ROSTER) => Array.from({ length: n }, (_, i) => member(from + i));

const tRegistration = {
  id: 1, status: "registration", round: 0, sim_version: SIM_VERSION,
  registration_ends_at: inSec(3600), round_ends_at: null, created_at: inSec(-3600 * 30),
};
const tBracket = {
  id: 1, status: "bracket", round: 1, sim_version: SIM_VERSION,
  registration_ends_at: inSec(-10), round_ends_at: inSec(3600), created_at: inSec(-3600 * 30),
};
const duelRow = (extra: Record<string, unknown> = {}) => ({
  id: 5, match_id: 3, idx: 0, vk_user_id_a: 1001, vk_user_id_b: 2002,
  seed: duelSeed("t1:1:p0:d0"), resolved_at: null, winner_vk: null,
  tournament_id: 1, round: 1, guild_a: 7, guild_b: 8, ...extra,
});

/** Боец пары: A — 1001 из гильдии 7, B — 2002 из гильдии 8. */
const fightDb = (duel: any, opts: { members?: any[]; snaps?: any[]; tournament?: any } = {}) => fakeDb([
  { re: /FROM guild_tournaments WHERE status IN/, rows: [opts.tournament ?? tBracket] },
  { re: /FROM guild_tournaments WHERE id = \$1/, rows: [opts.tournament ?? tBracket] },
  { re: /FROM guild_tournament_duels d JOIN/, rows: [duel] },
  { re: /FROM guild_members WHERE vk_user_id = ANY/, rows: opts.members ?? [{ vk_user_id: 1001, guild_id: 7 }, { vk_user_id: 2002, guild_id: 8 }] },
  { re: /FROM guild_tournament_entries[\s\S]*vk_user_id = ANY/, rows: opts.snaps ?? [{ vk_user_id: 1001, snapshot: snap(30, "Я") }, { vk_user_id: 2002, snapshot: snap(30, "Враг") }] },
]);

describe("tournament: чужие бои", () => {
  it("бой из другой пары не отдаёт исход и ничего не пишет", async () => {
    const db = fightDb(duelRow());
    const res = await fightDuel(db, 3003, 5);
    expect(res.ok).toBe(false);
    expect(res.error).toBe("not_your_duel");
    expect(res.result).toBeUndefined();
    expect(db.writes()).toEqual([]);
  });

  it("несуществующий duelId — not_found, без записи", async () => {
    const db = fakeDb([{ re: /FROM guild_tournaments WHERE status IN/, rows: [] }, { re: /FROM guild_tournament_duels d JOIN/, rows: [] }]);
    const res = await fightDuel(db, 1001, 999);
    expect(res).toEqual({ ok: false, error: "not_found" });
    expect(db.writes()).toEqual([]);
  });

  it("в фазе регистрации и после финала бой недоступен", async () => {
    for (const status of ["registration", "finished", "cancelled"]) {
      const db = fightDb(duelRow(), {
        tournament: { ...tBracket, status, registration_ends_at: inSec(3600), round_ends_at: status === "bracket" ? inSec(3600) : null },
      });
      const res = await fightDuel(db, 1001, 5);
      expect(res.ok).toBe(false);
      expect(res.error).toBe("tournament_not_active");
      expect(db.writes()).toEqual([]);
    }
  });

  it("сбой пересчёта фазы не лишает игрока его боя", async () => {
    const past = { ...tBracket, round_ends_at: inSec(-10) };
    const db = fakeDb([
      { re: /FROM guild_tournaments WHERE status IN/, rows: [past] },
      { re: /FROM guild_tournaments WHERE id = \$1/, rows: [tBracket] },
      { re: /count\(DISTINCT guild_id\)/, rows: [{ n: 2 }] },
      { re: /guild_id FROM guild_tournament_entries WHERE tournament_id = \$1 GROUP BY/, rows: [{ guild_id: 7 }, { guild_id: 8 }] },
      { re: /INSERT INTO guild_tournament_matches/, rows: () => { throw new Error("deadlock detected"); } },
      { re: /FROM guild_tournament_duels d JOIN/, rows: [duelRow()] },
      { re: /FROM guild_members WHERE vk_user_id = ANY/, rows: [{ vk_user_id: 1001, guild_id: 7 }, { vk_user_id: 2002, guild_id: 8 }] },
      { re: /FROM guild_tournament_entries[\s\S]*vk_user_id = ANY/, rows: [{ vk_user_id: 1001, snapshot: snap(30, "Я") }, { vk_user_id: 2002, snapshot: snap(30, "Враг") }] },
    ]);
    const res = await fightDuel(db, 1001, 5);
    expect(res.ok).toBe(true);
    expect(res.result!.winner === 0 || res.result!.winner === 1).toBe(true);
  });

  it("сим другой версии не решает бой руками клиента", async () => {
    const db = fightDb(duelRow(), { tournament: { ...tBracket, sim_version: SIM_VERSION + 1 } });
    const res = await fightDuel(db, 1001, 5);
    expect(res.error).toBe("sim_version_mismatch");
    expect(db.writes()).toEqual([]);
  });

  it("ушедший из гильдии получает техническое поражение, а не победу", async () => {
    const db = fightDb(duelRow(), { members: [{ vk_user_id: 1001, guild_id: 99 }, { vk_user_id: 2002, guild_id: 8 }] });
    const res = await fightDuel(db, 1001, 5);
    expect(res.ok).toBe(true);
    expect(res.duel.tech).toBe(true);
    expect(res.duel.winnerVk).toBe(2002);
    expect(res.duel.won).toBe(false);
    const upd = db.writes().find(c => /UPDATE guild_tournament_duels/.test(c.sql));
    expect(upd?.params?.[0]).toBe(2002);
  });

  it("обе стороны ушли — победителя делит сила составов, а не тот, кто раньше нажал", async () => {
    const db = fightDb(duelRow(), { members: [{ vk_user_id: 1001, guild_id: 99 }, { vk_user_id: 2002, guild_id: 98 }] });
    const res = await fightDuel(db, 1001, 5);
    expect(res.ok).toBe(true);
    expect(res.duel.tech).toBe(true);
    expect(res.duel.winnerVk).toBe(2002);
  });

  it("без снимка бой не решается: сервер доведёт его при закрытии раунда", async () => {
    const db = fightDb(duelRow(), { snaps: [{ vk_user_id: 1001, snapshot: snap(30, "Я") }] });
    const res = await fightDuel(db, 1001, 5);
    expect(res.error).toBe("snapshot_missing");
    expect(db.writes()).toEqual([]);
  });

  it("снимок с NaN не проходит: бой не решается из битого снимка", async () => {
    const broken = { ...snap(30, "Я"), dmg: Number.NaN };
    const db = fightDb(duelRow(), { snaps: [{ vk_user_id: 1001, snapshot: broken }, { vk_user_id: 2002, snapshot: snap(30, "Враг") }] });
    expect((await fightDuel(db, 1001, 5)).error).toBe("snapshot_missing");
    expect(db.writes()).toEqual([]);
  });

  it("повторный вызов того же боя даёт тот же исход и больше ничего не пишет", async () => {
    const a = snap(30, "Я");
    const b = snap(30, "Враг");
    const row = duelRow();
    const truth = resolveDuel(a, b, Number(row.seed));
    const first = await fightDuel(fightDb(row, { snaps: [{ vk_user_id: 1001, snapshot: a }, { vk_user_id: 2002, snapshot: b }] }), 1001, 5);
    expect(first.ok).toBe(true);
    expect(first.result!.winner).toBe(truth.winner);

    const again = fightDb({ ...row, resolved_at: inSec(-60), winner_vk: truth.winner === 0 ? 1001 : 2002 }, { snaps: [{ vk_user_id: 1001, snapshot: a }, { vk_user_id: 2002, snapshot: b }] });
    const second = await fightDuel(again, 1001, 5);
    expect(second.result!.winner).toBe(truth.winner);
    expect(second.duel.winnerVk).toBe(first.duel.winnerVk);
    expect(again.writes().filter(c => /UPDATE guild_tournament_duels/.test(c.sql))).toEqual([]);
  });

  it("победа принадлежит тому, кого выбрал сим, а не тому, кто зовёт API", async () => {
    const a = { ...snap(30, "Я"), dmg: 1, maxHp: 100 };
    const b = { ...snap(30, "Враг"), dmg: 900, maxHp: 900000 };
    const db = fightDb(duelRow(), { snaps: [{ vk_user_id: 1001, snapshot: a }, { vk_user_id: 2002, snapshot: b }] });
    const res = await fightDuel(db, 1001, 5);
    expect(res.duel.winnerVk).toBe(2002);
    expect(res.duel.won).toBe(false);
  });

  it("бой не открывает advisory-лок, пока дедлайн раунда впереди", async () => {
    const db = fightDb(duelRow());
    await fightDuel(db, 1001, 5);
    expect(db.touched(/advisory/i)).toBe(false);
  });

  it("после дедлайна фаза всё-таки переводится, и бой берётся из новой сетки", async () => {
    const past = { ...tBracket, round_ends_at: inSec(-10) };
    const db = fakeDb([
      { re: /FROM guild_tournaments WHERE status IN/, rows: [past] },
      { re: /FROM guild_tournaments WHERE id = \$1/, rows: [{ ...past, status: "bracket", round_ends_at: inSec(3600) }] },
      { re: /FROM guild_tournament_matches WHERE tournament_id = \$1 AND round = \$2 AND resolved_at IS NULL/, rows: [] },
      { re: /winner_guild FROM guild_tournament_matches/, rows: [{ winner_guild: 7 }] },
      { re: /FROM guild_tournament_duels d JOIN/, rows: [duelRow()] },
      { re: /FROM guild_members WHERE vk_user_id = ANY/, rows: [{ vk_user_id: 1001, guild_id: 7 }, { vk_user_id: 2002, guild_id: 8 }] },
      { re: /FROM guild_tournament_entries[\s\S]*vk_user_id = ANY/, rows: [{ vk_user_id: 1001, snapshot: snap(30, "Я") }, { vk_user_id: 2002, snapshot: snap(30, "Враг") }] },
    ]);
    const res = await fightDuel(db, 1001, 5);
    expect(res.ok).toBe(true);
    expect(db.touched(/advisory/i)).toBe(true);
    // Один победитель раунда — турнир закрыт, поэтому боя в новой сетке нет.
    expect(db.touched(/SET status = 'finished'/i)).toBe(true);
  });
});

describe("tournament: чужие заявки", () => {
  it("игрок без гильдии, простой member и слабый уровень не создают состав", async () => {
    const cases: [any, string][] = [
      [[], "not_in_guild"],
      [[{ ...guildRow, role: "member" }], "not_officer"],
      [[{ ...guildRow, xp: 40 }], "guild_level_low"],
    ];
    for (const [rows, error] of cases) {
      const db = fakeDb([
        { re: /FROM guild_members gm JOIN guilds g/, rows },
        { re: /FROM guild_tournaments WHERE status IN/, rows: [tRegistration] },
        { re: /FROM guild_members gm JOIN players p/, rows: roster(100, 8) },
      ]);
      const res = await registerGuild(db, 1001);
      expect(res.error).toBe(error);
      expect(db.writes()).toEqual([]);
    }
  });

  it("после старта сетки состав не пересобирается", async () => {
    const db = fakeDb([
      { re: /FROM guild_members gm JOIN guilds g/, rows: [guildRow] },
      { re: /FROM guild_tournaments WHERE status IN/, rows: [{ ...tRegistration, status: "bracket" }] },
    ]);
    const res = await registerGuild(db, 1001);
    expect(res.error).toBe("tournament_in_progress");
    expect(db.writes()).toEqual([]);
  });

  it("просроченное окно регистрации не принимает заявку", async () => {
    const db = fakeDb([
      { re: /FROM guild_members gm JOIN guilds g/, rows: [guildRow] },
      { re: /FROM guild_tournaments WHERE status IN/, rows: [{ ...tRegistration, registration_ends_at: inSec(-10) }] },
      { re: /FROM guild_members gm JOIN players p/, rows: roster(100, 8) },
    ]);
    const res = await registerGuild(db, 1001);
    expect(res.error).toBe("registration_closed");
    expect(db.writes()).toEqual([]);
  });

  it("меньше 5 боёв с валидным снимком — гильдия не заявлена", async () => {
    const db = fakeDb([
      { re: /FROM guild_members gm JOIN guilds g/, rows: [guildRow] },
      { re: /FROM guild_tournaments WHERE status IN/, rows: [tRegistration] },
      { re: /FROM guild_members gm JOIN players p/, rows: [...roster(100, 4), { vk_user_id: 900, game: null }] },
    ]);
    const res = await registerGuild(db, 1001);
    expect(res.error).toBe("roster_small");
    expect(db.writes()).toEqual([]);
  });

  it("отряд не больше потолка гильдии: лишние снимки в сетку не попадают", async () => {
    const db = fakeDb([
      { re: /FROM guild_members gm JOIN guilds g/, rows: [{ ...guildRow, xp: 160 }] },
      { re: /FROM guild_tournaments WHERE status IN/, rows: [tRegistration] },
      { re: /FROM guild_members gm JOIN players p/, rows: roster(100, 25) },
    ]);
    const res = await registerGuild(db, 1001);
    expect(res.ok).toBe(true);
    expect(res.roster).toBe(20);
    expect(db.writes().filter(c => /INSERT INTO guild_tournament_entries/.test(c.sql)).length).toBe(20);
  });

  it("ушедший к сопернику не блокирует заявку новой гильдии своим снимком", async () => {
    const db = fakeDb([
      { re: /FROM guild_members gm JOIN guilds g/, rows: [{ ...guildRow, guild_id: 8 }] },
      { re: /FROM guild_tournaments WHERE status IN/, rows: [tRegistration] },
      { re: /FROM guild_members gm JOIN players p/, rows: roster(100, 6) },
    ]);
    const res = await registerGuild(db, 1001);
    expect(res.ok).toBe(true);
    const cross = db.writes().find(c => /DELETE FROM guild_tournament_entries/.test(c.sql) && /guild_id <> \$2/.test(c.sql));
    expect(cross, "заявка должна снять строки этих бойцов в чужих составах").toBeTruthy();
    expect(cross?.params?.[1]).toBe(8);
    expect(cross?.params?.[2]).toHaveLength(6);
  });

  it("закрыть регистрацию может только офицер заявившейся гильдии", async () => {
    const db = fakeDb([
      { re: /FROM guild_tournaments WHERE status IN/, rows: [tRegistration] },
      { re: /SELECT gm\.role FROM guild_members gm/, rows: [] },
    ]);
    const res = await closeRegistration(db, 4004);
    expect(res.error).toBe("not_officer");
    expect(db.writes()).toEqual([]);
  });

  it("одной гильдии мало: сетка не строится", async () => {
    const db = fakeDb([
      { re: /FROM guild_tournaments WHERE status IN/, rows: [tRegistration] },
      { re: /SELECT gm\.role FROM guild_members gm/, rows: [{ role: "officer" }] },
      { re: /count\(DISTINCT guild_id\)/, rows: [{ n: 1 }] },
    ]);
    const res = await closeRegistration(db, 1001);
    expect(res.error).toBe("need_two_guilds");
    expect(db.writes()).toEqual([]);
  });

  it("досрочное закрытие раньше половины окна — отказ, иначе строится раунд", async () => {
    const fresh = { ...tRegistration, created_at: inSec(-60) };
    const early = fakeDb([
      { re: /FROM guild_tournaments WHERE status IN/, rows: [fresh] },
      { re: /SELECT gm\.role FROM guild_members gm/, rows: [{ role: "officer" }] },
      { re: /count\(DISTINCT guild_id\)/, rows: [{ n: 2 }] },
    ]);
    const denied = await closeRegistration(early, 1001);
    expect(denied.error).toBe("too_early");
    expect(early.writes()).toEqual([]);
    expect(Number(denied.detail?.waitSec)).toBeGreaterThan(0);
    expect(Number(denied.detail?.waitSec)).toBeLessThanOrEqual(EARLY_CLOSE_AFTER_SEC);

    const old = { ...tRegistration, created_at: inSec(-EARLY_CLOSE_AFTER_SEC - 60) };
    const okDb = fakeDb([
      { re: /FROM guild_tournaments WHERE status IN/, rows: [old] },
      { re: /SELECT gm\.role FROM guild_members gm/, rows: [{ role: "officer" }] },
      { re: /count\(DISTINCT guild_id\)/, rows: [{ n: 2 }] },
      { re: /guild_id FROM guild_tournament_entries WHERE tournament_id = \$1 GROUP BY/, rows: [{ guild_id: 7 }, { guild_id: 8 }] },
      { re: /INSERT INTO guild_tournament_matches/, rows: [{ id: 31, tournament_id: 1, round: 1, guild_a: 7, guild_b: 8, bye: false }] },
      { re: /guild_id, vk_user_id, power FROM guild_tournament_entries/, rows: [{ guild_id: 7, vk_user_id: 1001, power: 700 }, { guild_id: 8, vk_user_id: 2002, power: 690 }] },
    ]);
    const started = await closeRegistration(okDb, 1001);
    expect(started.ok).toBe(true);
    expect(okDb.touched(/INSERT INTO guild_tournament_duels/)).toBe(true);
    expect(okDb.touched(/SET status = 'bracket'/)).toBe(true);
  });

  it("тик фаз не трогает ничего, пока дедлайны впереди", async () => {
    const db = fakeDb([{ re: /FROM guild_tournaments WHERE status IN/, rows: [tBracket] }]);
    await ensurePhase(db);
    expect(db.touched(/INSERT INTO guild_tournament/)).toBe(false);
    expect(db.touched(/UPDATE guild_tournament/)).toBe(false);
  });

  it("тик закрывает раунд и доигрывает неоткрытые бои сам", async () => {
    const row = duelRow({ resolved_at: null });
    const a = snap(30, "Я");
    const b = snap(30, "Враг");
    const truth = resolveDuel(a, b, Number(row.seed));
    const db = fakeDb([
      { re: /FROM guild_tournaments WHERE status IN/, rows: [{ ...tBracket, round_ends_at: inSec(-10) }] },
      { re: /FROM guild_tournament_matches WHERE tournament_id = \$1 AND round = \$2 AND resolved_at IS NULL/, rows: [{ id: 3, tournament_id: 1, round: 1, guild_a: 7, guild_b: 8, bye: false }] },
      { re: /FROM guild_tournament_duels WHERE match_id = \$1 AND resolved_at IS NULL/, rows: [row] },
      { re: /FROM guild_members WHERE vk_user_id = ANY/, rows: [{ vk_user_id: 1001, guild_id: 7 }, { vk_user_id: 2002, guild_id: 8 }] },
      { re: /FROM guild_tournament_entries[\s\S]*vk_user_id = ANY/, rows: [{ vk_user_id: 1001, snapshot: a }, { vk_user_id: 2002, snapshot: b }] },
      { re: /count\(\*\) FILTER/, rows: [{ a: truth.winner === 0 ? 1 : 0, b: truth.winner === 1 ? 1 : 0 }] },
      { re: /winner_guild FROM guild_tournament_matches/, rows: [{ winner_guild: 7 }, { winner_guild: 8 }] },
      { re: /INSERT INTO guild_tournament_matches/, rows: [{ id: 44, tournament_id: 1, round: 2, guild_a: 7, guild_b: 8, bye: false }] },
    ]);
    await ensurePhase(db);
    const upd = db.writes().find(c => /UPDATE guild_tournament_duels/.test(c.sql));
    expect(upd?.params?.[0], "неоткрытый бой должен решить тот же сим").toBe(truth.winner === 0 ? 1001 : 2002);
    expect(db.touched(/UPDATE guild_tournament_matches SET score_a/)).toBe(true);
    expect(db.touched(/SET round = \$1, round_ends_at/)).toBe(true);
  });
});
