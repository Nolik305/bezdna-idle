import { describe, expect, it } from "vitest";
import { nextGuildGoal, GUILD_GOAL_MAX, GUILD_GOAL_MIN } from "./guildGoalRules.ts";
import { ACHS } from "./data.ts";
import { newGame, getMetric } from "./logic.ts";

describe("общая цель гильдии: автообновление", () => {
  it("тип чередуется, порог растёт на 40% и округляется до 5 000", () => {
    expect(nextGuildGoal("kills", 10_000)).toEqual({ key: "gold", target: 15_000 });
    expect(nextGuildGoal("gold", 15_000)).toEqual({ key: "kills", target: 20_000 });
    expect(nextGuildGoal("kills", 14_999)).toEqual({ key: "gold", target: 20_000 });
  });

  it("цель не растёт дальше потолка и не падает ниже пола", () => {
    expect(nextGuildGoal("kills", GUILD_GOAL_MAX)).toEqual({ key: "gold", target: GUILD_GOAL_MAX });
    expect(nextGuildGoal("gold", 1)).toEqual({ key: "kills", target: GUILD_GOAL_MIN });
    expect(nextGuildGoal(null, 0)).toEqual({ key: "gold", target: GUILD_GOAL_MIN });
  });
});

describe("достижения: большая лестница", () => {
  it("id уникальны, цели положительные, награды только в кристаллах", () => {
    expect(ACHS.length).toBe(120);
    const ids = new Set(ACHS.map(a => a.id));
    expect(ids.size).toBe(ACHS.length);
    for (const a of ACHS) {
      expect(a.target).toBeGreaterThan(0);
      expect(a.reward.gems).toBeGreaterThan(0);
      expect(a.reward.gold).toBeUndefined();
      expect(a.reward.tokens).toBeUndefined();
    }
  });

  it("каждая метрика разрешается getMetric (нет опечаток в ключах)", () => {
    const s = newGame();
    const seen = new Set<string>();
    for (const a of ACHS) {
      expect(Number.isFinite(getMetric(s, a.metric))).toBe(true);
      seen.add(a.metric);
    }
    // Ключевые метрики лестницы должны хотя бы присутствовать.
    for (const m of ["kills", "bosses", "crits", "goldEarned", "level", "maxWave", "prestige", "bestiary", "duelWins", "wkills"]) {
      expect(seen.has(m)).toBe(true);
    }
  });

  it("пороги внутри одной метрики строго возрастают", () => {
    const byMetric = new Map<string, number[]>();
    for (const a of ACHS) {
      const list = byMetric.get(a.metric) ?? [];
      list.push(a.target);
      byMetric.set(a.metric, list);
    }
    for (const [m, targets] of byMetric) {
      const sorted = [...targets].sort((x, y) => x - y);
      expect(new Set(sorted).size, `дубли порога у ${m}`).toBe(sorted.length);
    }
  });
});