import { describe, expect, it } from "vitest";
import { genItem, pityLimit, RARITY_SOURCE_CAP } from "./data";
import { reducer, newGame, dismantleShards, DISMANTLE_DAILY_CAP } from "./logic";
import type { Item } from "./types";

/* =========================================================================
   Pity и распуск шмота. Проверки намеренно статистические: редкость крутит
   Math.random, но разброс выборки в 1500 дропов перекрывает его нацело.
   ========================================================================= */

const item = (rarity: number, ilvl: number, uid: number): Item =>
  ({ uid, base: "weapon", name: "Вещь", rarity, ilvl, stats: {}, sell: 10 } as Item);

describe("pity: сухая серия дропов", () => {
  it("пределы стоят по капу источника", () => {
    expect(pityLimit(RARITY_SOURCE_CAP.trash)).toBe(40);
    expect(pityLimit(RARITY_SOURCE_CAP.boss)).toBe(12);
    expect(pityLimit(RARITY_SOURCE_CAP.abyss)).toBe(25);
    expect(pityLimit(RARITY_SOURCE_CAP.raid)).toBe(6);
    expect(pityLimit(0)).toBe(0);
  });

  it("на пределе дроп зажимается на ступень ниже потолка", () => {
    for (let i = 0; i < 150; i++) {
      const it = genItem(20, 0, "mage", 0, i, undefined, undefined, RARITY_SOURCE_CAP.trash, 40);
      expect(it.rarity, `дроп ${i}`).toBeGreaterThanOrEqual(1);
    }
  });

  it("без серии редкость всё ещё может быть обычной", () => {
    let low = 0;
    for (let i = 0; i < 400; i++) {
      if (genItem(20, 0, "mage", 0, i, undefined, undefined, RARITY_SOURCE_CAP.trash, 0).rarity === 0) low++;
    }
    expect(low).toBeGreaterThan(0);
  });

  it("сухая серия поднимает среднюю редкость источника", () => {
    const mean = (dry: number) => {
      let sum = 0;
      for (let i = 0; i < 1500; i++) sum += genItem(20, 0, "mage", 0, i, undefined, undefined, RARITY_SOURCE_CAP.boss, dry).rarity;
      return sum / 1500;
    };
    expect(mean(12)).toBeGreaterThan(mean(0));
  });
});

describe("распуск шмота в осколки", () => {
  it("ставка растёт с редкостью и айлвлом", () => {
    expect(dismantleShards(item(0, 10, 1))).toBeLessThan(dismantleShards(item(4, 60, 1)));
  });

  it("уникалки не распускаются", () => {
    let s = newGame();
    s = { ...s, inv: [{ uid: 1, uniqueId: "u1", rarity: 4, ilvl: 50, base: "ring", name: "Уникалка", stats: {}, sell: 100 } as unknown as Item] };
    const before = s.shards;
    s = reducer(s, { type: "DISMANTLE", uid: 1 });
    expect(s.shards).toBe(before);
    expect(s.inv).toHaveLength(1);
  });

  it("суточный потолок осколков держит рюкзак-станок", () => {
    let s = newGame();
    s = { ...s, inv: Array.from({ length: 60 }, (_, i) => item(4, 80, i + 1)) };
    for (let i = 0; i < 60; i++) s = reducer(s, { type: "DISMANTLE", uid: i + 1 });
    expect(s.dismantle!.shards).toBeLessThanOrEqual(DISMANTLE_DAILY_CAP);
    expect(s.inv.length).toBeGreaterThan(0);
  });

  it("счётчик за день обнуляется новым днём", () => {
    let s = newGame();
    s = { ...s, inv: [item(2, 40, 1)], dismantle: { day: "2000-01-01", shards: DISMANTLE_DAILY_CAP } };
    s = reducer(s, { type: "DISMANTLE", uid: 1 });
    expect(s.dismantle!.shards).toBe(dismantleShards(item(2, 40, 1)));
  });
});
