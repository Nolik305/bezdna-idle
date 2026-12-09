import { describe, expect, it } from "vitest";
import {
  rosterCap, guildLevel, buildBracket, pairRoster, matchWinner,
  snapshotFor, isFighterUsable, shuffleWith, SIM_VERSION,
} from "./tournament.ts";
import { resolveDuel, duelSeed, duelPower } from "../src/game/duelSim.ts";
import { newGame, reducer, getStats } from "../src/game/logic.ts";
import { mulberry32 } from "../src/game/data.ts";
import type { GameState } from "../src/game/types.ts";

const saveAt = (level: number, name = "Тест"): GameState => {
  let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name });
  s.hero.level = level;
  s.hero.hp = getStats(s).maxHp;
  return s;
};

describe("tournament: допуск и состав", () => {
  it("отряд растёт с уровнем гильдии и упирается в потолок", () => {
    expect(rosterCap(1)).toBe(10);
    expect(rosterCap(3)).toBe(20);
    expect(rosterCap(5)).toBe(30);
    expect(rosterCap(9)).toBe(30);
    expect(rosterCap(0)).toBe(10);
  });

  it("уровень гильдии — та же формула, что в /api/guild/*", () => {
    expect(guildLevel(0)).toBe(1);
    expect(guildLevel(39)).toBe(1);
    expect(guildLevel(40)).toBe(2);
    expect(guildLevel(160)).toBe(3);
    expect(guildLevel(-5)).toBe(1);
  });

  it("снимок из сейва годен, из мусора — нет", () => {
    const snap = snapshotFor(saveAt(30));
    expect(isFighterUsable(snap)).toBe(true);
    expect(snap!.maxHp).toBeGreaterThan(0);
    expect(snap!.skills.length).toBeGreaterThan(0);
    expect(snapshotFor(null)).toBeNull();
    expect(snapshotFor("мусор")).toBeNull();
    expect(snapshotFor({ v: 2 })).toBeNull();
    const broken = { ...saveAt(30), hero: { ...saveAt(30).hero, hp: Number.NaN } };
    expect(snapshotFor(broken)).toBeNull();
  });
});

describe("tournament: сетка и пары", () => {
  it("чётное число гильдий даёт равные пары, нечётное — один тех-переход", () => {
    const ids = [1, 2, 3, 4, 5, 6, 7, 8];
    const pairs = buildBracket(ids, duelSeed("t1:r1"));
    expect(pairs.length).toBe(4);
    const used = pairs.flatMap(p => (p.b == null ? [p.a] : [p.a, p.b]));
    expect(used.sort((a, b) => a - b)).toEqual(ids);
    expect(pairs.every(p => p.b != null)).toBe(true);

    const odd = buildBracket([1, 2, 3, 4, 5], duelSeed("t2:r1"));
    expect(odd.length).toBe(3);
    expect(odd.filter(p => p.b == null).length).toBe(1);
  });

  it("одна и та же сетка пересобирается одинаково", () => {
    const ids = Array.from({ length: 12 }, (_, i) => i + 1);
    expect(JSON.stringify(buildBracket(ids, 777))).toBe(JSON.stringify(buildBracket(ids, 777)));
    expect(JSON.stringify(buildBracket(ids, 777))).not.toBe(JSON.stringify(buildBracket(ids, 778)));
  });

  it("перемешивание не теряет и не дублирует элементы", () => {
    const out = shuffleWith([1, 2, 3, 4, 5, 6], mulberry32(42));
    expect([...out].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("отряды пары укорачиваются до меньшего, и каждый боец меньшей стороны играет ровно раз", () => {
    const a = Array.from({ length: 12 }, (_, i) => ({ vk: 100 + i, power: 100 + i }));
    const b = Array.from({ length: 7 }, (_, i) => ({ vk: 200 + i, power: 90 + i }));
    const pairs = pairRoster(a, b, duelSeed("m1"));
    expect(pairs.length).toBe(7);
    expect(new Set(pairs.map(p => p.a.vk)).size).toBe(pairs.length);
    expect(new Set(pairs.map(p => p.b.vk)).size).toBe(pairs.length);
    expect(pairs.every(p => p.seed > 0)).toBe(true);
  });

  it("та же пара даёт тот же список боёв с теми же сидами", () => {
    const a = Array.from({ length: 8 }, (_, i) => ({ vk: 100 + i, power: 100 + i }));
    const b = Array.from({ length: 8 }, (_, i) => ({ vk: 200 + i, power: 200 - i }));
    const one = pairRoster(a, b, 555);
    const two = pairRoster(a, b, 555);
    expect(JSON.stringify(one)).toBe(JSON.stringify(two));
    expect(new Set(one.map(p => p.seed)).size).toBe(one.length);
  });
});

describe("tournament: счёт пары", () => {
  it("победил тот, у кого больше личных боев", () => {
    expect(matchWinner(4, 2, 100, 900, 1)).toBe(0);
    expect(matchWinner(1, 5, 900, 100, 1)).toBe(1);
  });

  it("при равенстве счёта решает сила составов, а потом жребий", () => {
    expect(matchWinner(3, 3, 500, 400, 1)).toBe(0);
    expect(matchWinner(3, 3, 400, 500, 1)).toBe(1);
    const coin = matchWinner(3, 3, 400, 400, 99);
    expect(coin).toBe(matchWinner(3, 3, 400, 400, 99));
    expect([0, 1]).toContain(coin);
  });
});

describe("tournament: сквозной прогон пары", () => {
  it("снимки из двух сейвов доводят пару до счёта без NaN", () => {
    const rosterA = Array.from({ length: 6 }, (_, i) => {
      const f = snapshotFor(saveAt(30, `А${i}`))!;
      return { vk: 100 + i, power: duelPower(f), snapshot: f };
    });
    const rosterB = Array.from({ length: 5 }, (_, i) => {
      const f = snapshotFor(saveAt(30, `Б${i}`))!;
      return { vk: 200 + i, power: duelPower(f), snapshot: f };
    });
    const pairs = pairRoster(rosterA, rosterB, duelSeed("m9"));
    expect(pairs.length).toBe(5);
    let scoreA = 0;
    let scoreB = 0;
    for (const p of pairs) {
      const r = resolveDuel(p.a.snapshot, p.b.snapshot, p.seed);
      expect(Number.isFinite(r.secs)).toBe(true);
      expect(r.events.every(e => Number.isFinite(e.value))).toBe(true);
      if (r.winner === 0) scoreA++; else scoreB++;
    }
    const win = matchWinner(scoreA, scoreB, 1, 1, duelSeed("m9:tie"));
    expect([0, 1]).toContain(win);
    expect(SIM_VERSION).toBe(1);
  });
});