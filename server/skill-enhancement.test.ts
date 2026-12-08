import { describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { newGame } from "../src/game/logic.ts";
import { SKILLS } from "../src/game/data.ts";
import type { GameState } from "../src/game/types.ts";
import { auditProgress, normalizeGoldSkills, normalizeSkillEnhancements } from "./state-simulator.ts";
import { transactSkillEnhancement, type SkillEnhancementRequest } from "./skill-enhancement.ts";

const own = SKILLS.find(s => s.classId === "mage")!;
const other = SKILLS.find(s => s.classId === "archer")!;
const pathSkill = SKILLS.find(s => s.path === "pyro")!;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const request = (n = 1, baseRevision = 0): SkillEnhancementRequest => ({ event_id: uuid(n), skill_id: own.id, baseRevision });
function game() {
  const s = newGame();
  s.hero.classId = "mage";
  s.hero.level = 80;
  s.hero.gems = 1000;
  return s;
}

// Модель блокировки строки и отката; сами SQL-запросы исполняет тестируемая транзакция.
function database(initial = game()) {
  const db = { game: initial as GameState | null, revision: 0, events: new Map<string, any>(), writes: 0, failReceipt: false };
  let lock = Promise.resolve();
  const pool = {
    async connect() {
      let unlock: (() => void) | undefined;
      let snapshot: { game: GameState | null; revision: number; events: Map<string, any>; writes: number } | undefined;
      return {
        release: vi.fn(),
        async query(sql: string, args: any[] = []) {
          const rows = (values: any[]) => ({ rows: values, rowCount: values.length });
          if (sql === "BEGIN") return rows([]);
          if (sql.includes("FOR UPDATE")) {
            const before = lock;
            lock = new Promise<void>(resolve => { unlock = resolve; });
            await before;
            snapshot = structuredClone({ game: db.game, revision: db.revision, events: db.events, writes: db.writes });
            return rows([{ game: structuredClone(db.game), state_revision: db.revision }]);
          }
          if (sql === "COMMIT") { unlock?.(); return rows([]); }
          if (sql === "ROLLBACK") {
            if (snapshot) Object.assign(db, snapshot);
            unlock?.();
            return rows([]);
          }
          if (sql.startsWith("INSERT INTO reward_events")) {
            if (db.events.has(args[0])) return rows([]);
            db.events.set(args[0], { vk_user_id: args[1], kind: "game_event", reward: {} });
            return rows([{ event_id: args[0] }]);
          }
          if (sql.startsWith("SELECT vk_user_id, kind, reward")) return rows([structuredClone(db.events.get(args[0]))]);
          if (sql.startsWith("UPDATE players")) {
            db.game = JSON.parse(args[1]);
            db.revision++;
            db.writes++;
            return rows([{ state_revision: db.revision }]);
          }
          if (sql.startsWith("UPDATE reward_events")) {
            if (db.failReceipt) throw new Error("receipt_write_failed");
            db.events.get(args[0]).reward = JSON.parse(args[1]);
            return rows([]);
          }
          throw new Error(`Unexpected SQL: ${sql}`);
        },
      };
    },
  } as unknown as Pick<Pool, "connect">;
  return { db, pool };
}

describe("skill enhancement transaction", () => {
  it("charges exactly 500 and increases only the chosen rank on a server success", async () => {
    const { db, pool } = database();
    const rng = vi.fn(() => 0.14999);
    const res = await transactSkillEnhancement(pool, 1, request(), rng);
    expect(res.status).toBe(200);
    expect(res.body.outcome).toMatchObject({ success: true, rankBefore: 0, rankAfter: 1, cost: 500 });
    expect(db.game?.hero.gems).toBe(500);
    expect(db.game?.skillEnhancements).toEqual({ [own.id]: 1 });
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it("failure consumes gems without rank loss; exactly 15% is outside success", async () => {
    const state = game();
    state.skillEnhancements = { [own.id]: 5 };
    const { db, pool } = database(state);
    const res = await transactSkillEnhancement(pool, 1, request(), () => 0.15);
    expect(res.body.outcome).toMatchObject({ success: false, rankBefore: 5, rankAfter: 5 });
    expect(db.game?.hero.gems).toBe(500);
  });

  it("replays the original outcome after reaching cap and exhausting gems", async () => {
    const state = game();
    state.hero.gems = 500;
    state.skillEnhancements = { [own.id]: 9 };
    const { db, pool } = database(state);
    const rng = vi.fn(() => 0);
    const first = await transactSkillEnhancement(pool, 1, request(), rng);
    const retry = await transactSkillEnhancement(pool, 1, request(), rng);
    expect(retry.body.outcome).toEqual(first.body.outcome);
    expect(retry.body.replayed).toBe(true);
    expect(db.game?.hero.gems).toBe(0);
    expect(db.game?.skillEnhancements?.[own.id]).toBe(10);
    expect(db.writes).toBe(1);
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it("rejects changed payload and cross-account UUID reuse", async () => {
    const { pool } = database();
    await transactSkillEnhancement(pool, 1, request(), () => 0);
    expect((await transactSkillEnhancement(pool, 1, { ...request(), skill_id: other.id })).body.error).toBe("event_payload_conflict");
    expect((await transactSkillEnhancement(pool, 1, { ...request(), baseRevision: 1 })).body.error).toBe("event_payload_conflict");
    expect((await transactSkillEnhancement(pool, 2, request())).body.error).toBe("event_payload_conflict");
  });

  it("serializes concurrent retries and independent requests with the same revision", async () => {
    const { db, pool } = database();
    const rng = vi.fn(() => 0);
    const results = await Promise.all([
      transactSkillEnhancement(pool, 1, request(), rng),
      transactSkillEnhancement(pool, 1, request(), rng),
      transactSkillEnhancement(pool, 1, request(2), rng),
    ]);
    expect(results.map(r => r.status)).toEqual([200, 200, 409]);
    expect(results[2].body.error).toBe("state_revision_conflict");
    expect(db.writes).toBe(1);
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it("a rejected attempt remains rejected after a later top-up", async () => {
    const state = game();
    state.hero.gems = 499;
    const { db, pool } = database(state);
    const rng = vi.fn(() => 0);
    expect((await transactSkillEnhancement(pool, 1, request(), rng)).body.error).toBe("insufficient_gems");
    db.game!.hero.gems = 1000;
    expect((await transactSkillEnhancement(pool, 1, request(), rng)).body.error).toBe("insufficient_gems");
    expect(db.game?.hero.gems).toBe(1000);
    expect(rng).not.toHaveBeenCalled();
  });

  it("replays without restoring a deleted character", async () => {
    const { db, pool } = database();
    const first = await transactSkillEnhancement(pool, 1, request(), () => 0);
    db.game = null;
    db.revision++;
    const retry = await transactSkillEnhancement(pool, 1, request());
    expect(retry.body.outcome).toEqual(first.body.outcome);
    expect(retry.body.state).toBeNull();
    expect(db.writes).toBe(1);
    db.game = game();
    const newCharacterReplay = await transactSkillEnhancement(pool, 1, request());
    expect(newCharacterReplay.body.state?.skillEnhancements ?? {}).toEqual({});
  });

  it("rolls back both state and event when receipt writing fails", async () => {
    const { db, pool } = database();
    db.failReceipt = true;
    await expect(transactSkillEnhancement(pool, 1, request(), () => 0)).rejects.toThrow("receipt_write_failed");
    expect(db.game?.hero.gems).toBe(1000);
    expect(db.events.size).toBe(0);
    expect(db.revision).toBe(0);
  });

  it("checks class, path, unlock, cap and revision before any random draw", async () => {
    for (const scenario of ["class", "path", "locked", "cap", "revision"] as const) {
      const state = game();
      if (scenario === "locked") state.hero.level = 0;
      if (scenario === "cap") state.skillEnhancements = { [own.id]: 10 };
      const { db, pool } = database(state);
      const rng = vi.fn(() => 0);
      const body = { ...request(), ...(scenario === "class" ? { skill_id: other.id } : {}), ...(scenario === "path" ? { skill_id: pathSkill.id } : {}), ...(scenario === "revision" ? { baseRevision: 99 } : {}) };
      expect((await transactSkillEnhancement(pool, 1, body, rng)).status).toBe(409);
      expect(db.game?.hero.gems).toBe(1000);
      expect(rng).not.toHaveBeenCalled();
    }
  });

  it("allows a path skill once that ascendancy is chosen", async () => {
    const state = game();
    state.path = "pyro";
    const { db, pool } = database(state);
    const res = await transactSkillEnhancement(pool, 1, { ...request(), skill_id: pathSkill.id }, () => 0);
    expect(res.status).toBe(200);
    expect(db.game?.skillEnhancements?.[pathSkill.id]).toBe(1);
  });

  it("does not connect for malformed UUID/revision", async () => {
    const { pool } = database();
    const connect = vi.spyOn(pool, "connect");
    expect((await transactSkillEnhancement(pool, 1, { ...request(), event_id: "bad" })).status).toBe(400);
    expect((await transactSkillEnhancement(pool, 1, { ...request(), baseRevision: -1 })).status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe("server-owned skill ranks in saves", () => {
  it("strips forged ranks on initial upload and after deletion", () => {
    const incoming = game();
    incoming.skillEnhancements = { [own.id]: 10 };
    auditProgress(incoming, null, 86400);
    expect(incoming.skillEnhancements).toEqual({});
  });

  it("preserves prior ranks for old clients, forged PUTs and explicit resets", () => {
    const prior = game();
    prior.skillEnhancements = { [own.id]: 3 };
    for (const reset of [false, true]) {
      for (const claimed of [undefined, { [own.id]: 10 }, {}]) {
        const incoming = game();
        incoming.skillEnhancements = claimed;
        auditProgress(incoming, reset ? null : prior, 86400, prior);
        expect(incoming.skillEnhancements).toEqual({ [own.id]: 3 });
      }
    }
  });

  it.each([false, true])("keeps paid ranks across an archer-to-mage import and the next ordinary save (reset=%s)", reset => {
    const prior = game();
    prior.hero.classId = "archer";
    prior.skillEnhancements = { [other.id]: 4.9, unknown: 9 };
    const incoming = game();
    incoming.skillEnhancements = { [own.id]: 10, [other.id]: 10, forged: 10 };
    const expected = { [other.id]: 4 };
    auditProgress(incoming, reset ? null : prior, 86400, prior);
    expect(incoming.skillEnhancements).toEqual(expected);
    expect(incoming.hero.classId).toBe("mage");

    const next = structuredClone(incoming);
    next.skillEnhancements = { [own.id]: 9, forged: 10 };
    auditProgress(next, incoming, 15);
    expect(next.skillEnhancements).toEqual(expected);
    expect(prior.skillEnhancements).toEqual({ [other.id]: 4.9, unknown: 9 });
  });

  it("never grants incoming cross-class ranks without server authority on either audit", () => {
    const incoming = game();
    incoming.skillEnhancements = { [own.id]: 10, [other.id]: 10, unknown: 9 };
    auditProgress(incoming, null, 86400);
    expect(incoming.skillEnhancements).toEqual({});
    const next = structuredClone(incoming);
    next.skillEnhancements = { [own.id]: 10, [other.id]: 10, unknown: 9 };
    auditProgress(next, incoming, 15);
    expect(next.skillEnhancements).toEqual({});
  });

  it("normalizes all known server ranks but only current-class gold ranks safely", () => {
    expect(normalizeSkillEnhancements(null)).toEqual({});
    expect(normalizeSkillEnhancements(undefined)).toEqual({});
    const state = game();
    state.skillEnhancements = { [own.id]: 23.9, [other.id]: 9, unknown: 8 };
    expect(normalizeSkillEnhancements(state)).toEqual({ [own.id]: 10, [other.id]: 9 });
    for (const value of [NaN, Infinity, -Infinity, -1]) {
      state.skillEnhancements[own.id] = value;
      expect(normalizeSkillEnhancements(state)).toEqual({ [other.id]: 9 });
    }
    for (const [value, expected] of [[Infinity, 0], [NaN, 0], [-8, 0], [0, 0], [2.9, 2], [999, 20]]) {
      state.skills = { [own.id]: value, [other.id]: 8, unknown: 8 };
      normalizeGoldSkills(state);
      expect(state.skills).toEqual({ [own.id]: expected });
    }
  });
});
