import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseSlot, Item, Rarity, StatKey } from "./types";
import {
  GEAR_VERSION, UNIQUE_ITEMS, itemDefenseKey, itemStatRange, lootTier, migrateEquipment, normalizeEquipment,
  normalizeLootDepth, portalItemLevel, rollEquipmentStats, statPrecision, uniqueDefinition,
} from "./equipment";
import {
  AFFIX_CAP, SKILLS, SKILL_ENHANCE_CAP, SKILL_ENHANCE_CHANCE, SKILL_ENHANCE_COST,
  SKILL_ENHANCE_STEP, SKILL_LEVEL_CAP, affixCapAt, clampItemAffixes, flatCapAt,
  genItem, sellCeiling, skillCost,
} from "./data";
import { loadBalanceConfig } from "./balanceConfig";
import { getStats, newGame, reducer } from "./logic";

const bases: BaseSlot[] = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring"];
const signature: Record<BaseSlot, StatKey> = {
  weapon: "dmg", helm: "hp", amulet: "critDmg", armor: "armor", gloves: "crit", boots: "armor", ring: "dmgPct",
};
const keys: StatKey[] = ["dmg", "dmgPct", "hp", "hpPct", "armor", "crit", "critDmg", "as", "goldPct", "xpPct", "luck", "regen", "resist", "armorPen", "magicPen", "dodge", "block", "defFlat", "defPct"];
const ARMOUR: BaseSlot[] = ["helm", "armor", "boots"];
const gear = (overrides: Partial<Item> = {}): Item => ({
  uid: 7, base: "weapon", name: "Test", rarity: 4, ilvl: 100, lootDepth: 1,
  stats: { dmg: 90 }, sell: 20, gearVersion: GEAR_VERSION, ...overrides,
});
function seeded(seed: number) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}
function assertBounded(item: Item) {
  expect(Object.keys(item.stats).length).toBeLessThanOrEqual(1 + Math.min(4, item.rarity));
  // gear v3: у броневого слота база — архетип (armor|dodge|block), а не фиксированный стат.
  const def = itemDefenseKey(item);
  expect(item.stats[def ?? signature[item.base]]).toBeGreaterThan(0);
  for (const [raw, value] of Object.entries(item.stats)) {
    const key = raw as StatKey;
    const [lo, hi] = itemStatRange(item, key);
    expect(hi).toBeGreaterThan(0);
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(lo);
    expect(value).toBeLessThanOrEqual(hi);
    expect(value).toBeLessThanOrEqual(Math.min(
      affixCapAt(key, item.ilvl, item.rarity, item.lootDepth),
      flatCapAt(key, item.ilvl, item.rarity, item.lootDepth),
    ));
  }
}
afterEach(() => { vi.restoreAllMocks(); loadBalanceConfig({}); });

describe("equipment source ranges", () => {
  it("normalizes depths and item levels without using campaign progression", () => {
    for (const bad of [NaN, Infinity, -Infinity, -10, 0]) {
      expect(normalizeLootDepth(bad)).toBe(1);
      expect(portalItemLevel(bad)).toBe(100);
    }
    expect(normalizeLootDepth(6.9)).toBe(6);
    expect(normalizeLootDepth(500)).toBe(20);
    expect(portalItemLevel(20)).toBe(195);
    expect(portalItemLevel(500)).toBe(195);
    for (let depth = 1; depth <= 20; depth++) {
      expect(lootTier(depth)).toBe(1 + Math.floor((depth - 1) / 5));
      expect(portalItemLevel(depth)).toBe(100 + (depth - 1) * 5);
    }
  });

  it.each([
    ["weapon", "dmg", [[80, 120], [120, 175], [175, 245], [245, 340]]],
    ["armor", "armor", [[45, 65], [66, 92], [89, 124], [116, 153]]],
    ["armor", "hp", [[200, 300], [300, 450], [450, 650], [650, 900]]],
  ] as const)("bounds %s %s by its tier AND within-block depth", (base, key, ranges) => {
    for (let depth = 1; depth <= 20; depth++) {
      const [lo, hi] = ranges[lootTier(depth) - 1];
      const step = (depth - 1) % 5;
      const span = step < 2 ? 0.6 : step < 4 ? 0.85 : 1;
      expect(itemStatRange({ base, ilvl: 1e9, lootDepth: depth }, key))
        .toEqual([lo, lo + (hi - lo) * span]);
    }
  });

  it("caps percentage points, including partial-depth subranges", () => {
    const damageRanges = [[4, 8], [7, 11], [10, 14], [13, 18]];
    for (let tier = 1; tier <= 4; tier++) {
      expect(itemStatRange({ base: "weapon", ilvl: 0, lootDepth: tier * 5 }, "dmgPct"))
        .toEqual(damageRanges[tier - 1]);
    }
    expect(itemStatRange(gear(), "dmgPct")).toEqual([4, 6.4]);
    expect(itemStatRange(gear(), "resist")).toEqual([2, 4.4]);
    expect(itemStatRange(gear(), "armorPen")).toEqual([1, 2.2]);
    expect(itemStatRange(gear({ lootDepth: 5 }), "resist")).toEqual([2, 6]);
    expect(itemStatRange(gear({ lootDepth: 20 }), "resist")).toEqual([8, 15]);
    expect(itemStatRange(gear({ lootDepth: 20 }), "magicPen")).toEqual([4, 8]);
    for (const base of bases) for (const key of keys) for (let depth = 1; depth <= 20; depth++) {
      const range = itemStatRange({ base, ilvl: 1e12, lootDepth: depth }, key);
      if (AFFIX_CAP[key] !== undefined) expect(range[1]).toBeLessThanOrEqual(AFFIX_CAP[key]!);
    }
  });

  it("never infers Portal ranges from campaign, raid, or crafted ilvl", () => {
    expect(itemStatRange({ base: "weapon", ilvl: 1 }, "dmg")).toEqual([2, 5]);
    expect(itemStatRange({ base: "weapon", ilvl: 80 }, "dmg")).toEqual([45, 75]);
    for (const ilvl of [80, 100, 195, 400, 1e9]) {
      expect(itemStatRange({ base: "weapon", ilvl }, "dmg")).toEqual([45, 75]);
      expect(itemStatRange({ base: "armor", ilvl }, "armor")).toEqual([36, 58]);
      expect(itemStatRange({ base: "armor", ilvl }, "hp")).toEqual([120, 190]);
    }
    const middle = itemStatRange({ base: "weapon", ilvl: 40 }, "dmg");
    expect(middle[0]).toBeGreaterThan(2);
    expect(middle[1]).toBeLessThan(75);
    for (const base of bases.filter(base => base !== "weapon")) {
      expect(itemStatRange({ base, ilvl: 195, lootDepth: 20 }, "dmg")).toEqual([0, 0]);
    }
    expect(itemStatRange(gear(), "forged" as StatKey)).toEqual([0, 0]);
  });
});

describe("independent equipment rolls", () => {
  it("seeded rolls obey all slot, rarity and source budgets", () => {
    vi.spyOn(Math, "random").mockImplementation(seeded(42019));
    for (const base of bases) for (const rarity of [0, 1, 2, 3, 4, 5] as const) {
      for (const depth of [undefined, ...Array.from({ length: 20 }, (_, i) => i + 1)]) {
        for (let i = 0; i < 6; i++) {
          const item = gear({ base, rarity, ilvl: 1 + i * 70, lootDepth: depth });
          item.stats = rollEquipmentStats(base, rarity, item.ilvl, i % 2 ? "mage" : "archer", depth);
          expect(Object.keys(item.stats)).toHaveLength(1 + Math.min(rarity, 4));
          assertBounded(item);
          const normalized = normalizeEquipment(item);
          expect(normalized.stats).toEqual(item.stats);
          expect(normalizeEquipment(normalized)).toBe(normalized);
        }
      }
    }
  });

  it("rarity adds affixes but never multiplies the base or existing rolls; classes share raw rolls", () => {
    const random = vi.spyOn(Math, "random");
    for (let seed = 1; seed <= 40; seed++) for (const base of bases) {
      random.mockImplementation(seeded(seed));
      const legendary = rollEquipmentStats(base, 4, 195, "mage", 20);
      for (const rarity of [0, 1, 2, 3, 4, 5] as const) {
        random.mockImplementation(seeded(seed));
        const stats = rollEquipmentStats(base, rarity, 195, "archer", 20);
        for (const [key, value] of Object.entries(stats)) expect(value).toBe(legendary[key as StatKey]);
      }
    }
  });

  it("independently rolls affix quality; armour rolls a defence archetype, pen lives off-armor", () => {
    vi.spyOn(Math, "random").mockImplementation(seeded(722));
    for (const base of bases) {
      const seen = new Set<string>();
      const qualities = new Set<number>();
      const archetypes = new Set<string>();
      for (let i = 0; i < 150; i++) {
        const stats = rollEquipmentStats(base, 4, 100, "mage", 5);
        for (const [key, value] of Object.entries(stats)) {
          seen.add(key);
          const [lo, hi] = itemStatRange({ base, ilvl: 100, lootDepth: 5, stats }, key as StatKey);
          qualities.add(Math.round((value! - lo) / (hi - lo) * 100));
        }
        const def = itemDefenseKey({ base, stats });
        if (def) archetypes.add(def);
      }
      if (ARMOUR.includes(base)) {
        // Три архетипа обязаны выпадать, а база защиты — присутствовать на каждом предмете.
        expect([...archetypes].sort()).toEqual(["armor", "block", "dodge"]);
        expect(seen.has("resist")).toBe(true);
        expect(seen.has("defPct")).toBe(true);
        expect(seen.has("armorPen")).toBe(false);
        expect(seen.has("magicPen")).toBe(false);
        expect(seen.has("as")).toBe(false);
      } else {
        expect(seen.has(signature[base])).toBe(true);
        expect(seen.has("resist")).toBe(base !== "weapon");
        if (base === "weapon" || base === "amulet" || base === "ring") {
          expect(seen.has("armorPen")).toBe(true);
          expect(seen.has("magicPen")).toBe(true);
        }
        expect(itemDefenseKey({ base, stats: {} })).toBeNull();
      }
      expect(qualities.size).toBeGreaterThan(20);
      expect(seen.has("dmg")).toBe(base === "weapon");
    }
  });

  it("hits exact endpoints without rounding beyond a subrange", () => {
    const random = vi.spyOn(Math, "random");
    for (const roll of [0, 1 - Number.EPSILON]) {
      random.mockReturnValue(roll);
      for (const base of bases) for (let depth = 1; depth <= 20; depth++) {
        const stats = rollEquipmentStats(base, 4, 1e9, "mage", depth);
        for (const [raw, value] of Object.entries(stats)) {
          const range = itemStatRange({ base, ilvl: 1e9, lootDepth: depth, stats }, raw as StatKey);
          const p = statPrecision(raw as StatKey);
          const endpoint = roll === 0 ? Math.ceil(range[0] * p - 1e-8) / p : Math.floor(range[1] * p + 1e-8) / p;
          expect(value).toBeCloseTo(endpoint, 8);
        }
      }
    }
  });

  it("уклонение и блок не схлопнуты в пару ступеней", () => {
    // Процентный ряд 6–7,2 целым шагом давал две ступени: лут не различался, а
    // переливка архетипа роняла квантиль ролла до 45 п.п. (tools/grainprobe.ts).
    const random = vi.spyOn(Math, "random").mockImplementation(seeded(404));
    for (const key of ["dodge", "block"] as StatKey[]) {
      const vals = new Set<number>();
      for (let i = 0; i < 1500; i++) {
        const stats = rollEquipmentStats("helm", 4, 40, "mage", 11);
        const value = stats[key];
        if (typeof value === "number") vals.add(value);
      }
      expect(vals.size).toBeGreaterThanOrEqual(8);
    }
    random.mockRestore();
  });

  it("ignores old rarity multipliers and server stat overrides", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(seeded(211));
    const before = rollEquipmentStats("weapon", 4, 195, "mage", 20);
    loadBalanceConfig({ balance: { rarityMult: [100, 100, 100, 100, 100, 100], statRollMin: 100,
      statRollMax: 100, statBase: { dmg: { base: 1e9, perIlvl: 1e9 } } } });
    random.mockImplementation(seeded(211));
    expect(rollEquipmentStats("weapon", 4, 195, "mage", 20)).toEqual(before);
  });
});

describe("normalization and migration", () => {
  it("normalizes malformed/missing stats without RNG or invented affixes", () => {
    vi.spyOn(Math, "random").mockImplementation(() => { throw new Error("normalization rerolled"); });
    for (const stats of [undefined, null, {}, { dmg: NaN, crit: Infinity, armorPen: -1, magicPen: "8", forged: 100 }]) {
      const normalized = normalizeEquipment(gear({ stats: stats as Item["stats"] }));
      expect(normalized.stats).toEqual({ dmg: 80 });
      expect(normalizeEquipment(normalized)).toBe(normalized);
    }
    expect(normalizeEquipment(gear({ stats: { dmg: -Infinity, crit: -10, dmgPct: 0 } })).stats).toEqual({ dmg: 80 });
    expect(normalizeEquipment(gear({ stats: { dmg: 0, crit: 0.01 } })).stats).toEqual({ dmg: 80, crit: 4 });
  });

  it("bounds every key/count, rejects flat damage off weapon, and does not mutate input", () => {
    const stats = Object.fromEntries(keys.map(key => [key, 1e12]));
    for (const base of bases) for (const rarity of [0, 1, 2, 3, 4, 5] as const) {
      const input = gear({ base, rarity, ilvl: 1e9, stats });
      const output = normalizeEquipment(input);
      expect(input.ilvl).toBe(1e9);
      expect(input.stats).toBe(stats);
      expect(output.ilvl).toBe(100);
      expect(Object.keys(output.stats)).toHaveLength(1 + Math.min(4, rarity));
      assertBounded(output);
      if (base !== "weapon") expect(output.stats.dmg).toBeUndefined();
      expect(normalizeEquipment(output)).toBe(output);
    }
  });

  it("normalizes bad source metadata conservatively", () => {
    expect(normalizeEquipment(gear({ lootDepth: 500 })).lootDepth).toBe(20);
    for (const bad of [NaN, Infinity, -Infinity, -10]) {
      const result = normalizeEquipment(gear({ lootDepth: bad, rarity: bad as Rarity }));
      expect(result.lootDepth).toBe(1);
      expect(result.rarity).toBe(0);
      assertBounded(result);
    }
    const campaign = normalizeEquipment(gear({ lootDepth: undefined, ilvl: 1e9 }));
    expect(campaign.ilvl).toBe(80);
    expect(campaign).not.toHaveProperty("lootDepth");
    expect(campaign.stats.dmg).toBe(75);
  });

  it("legacy abyss of unknown depth defaults to depth one, not its former ilvl", () => {
    vi.spyOn(Math, "random").mockImplementation(() => { throw new Error("migration rerolled"); });
    const old = gear({ gearVersion: undefined, rarity: 5, lootDepth: undefined, abyss: true,
      ilvl: 400, stats: { dmg: 1500, crit: 60, dmgPct: 130 }, set: "old-set", isTool: true });
    const migrated = migrateEquipment(old);
    expect(migrated.lootDepth).toBe(1);
    expect(migrated.ilvl).toBe(100);
    expect(migrated.rarity).toBe(5);
    expect(migrated.stats.dmg).toBe(92);
    for (const key of ["uid", "set", "name", "isTool"] as const) expect(migrated[key]).toBe(old[key]);
    expect(migrateEquipment(migrated)).toBe(migrated);
    expect(migrateEquipment(old)).toEqual(migrated);
    expect(migrateEquipment(gear({ gearVersion: undefined, rarity: 5, lootDepth: undefined })).lootDepth).toBe(1);
    expect(migrateEquipment({ ...old, lootDepth: 7 }).lootDepth).toBe(7);
  });

  it("recovers legacy roll quantiles instead of making every old item perfect", () => {
    const level = 40;
    const oldCenter = (9 + 2.1 * level) * 3.2;
    const values = [0.85, 1, 1.15].map(roll => {
      const old = gear({ gearVersion: undefined, base: "helm", lootDepth: undefined,
        ilvl: level, stats: { hp: Math.round(oldCenter * roll) } });
      const migrated = migrateEquipment(old);
      expect(migrateEquipment(migrated)).toBe(migrated);
      return migrated.stats.hp!;
    });
    expect(values[0]).toBeLessThan(values[1]);
    expect(values[1]).toBeLessThan(values[2]);
    const [lo, hi] = itemStatRange({ base: "helm", ilvl: level }, "hp");
    expect(values[0]).toBeCloseTo(lo, 0);
    // Старое сохранённое значение и новый плоский стат округлены до целых.
    expect(Math.abs(values[1] - (lo + hi) / 2)).toBeLessThanOrEqual(1);
    expect(values[2]).toBeCloseTo(hi, 0);
  });

  it("recovers percentage roll quality, but uses midquality when the old cap erased it", () => {
    const center = (3 + 0.12 * 40) * (0.55 + 0.45 * 40 / 100) * 3.2;
    const values = [0.85, 1, 1.15].map(roll => migrateEquipment(gear({
      gearVersion: undefined, base: "ring", lootDepth: undefined, ilvl: 40,
      stats: { dmgPct: Math.round(center * roll * 10) / 10 },
    })).stats.dmgPct!);
    expect(values[0]).toBeLessThan(values[1]);
    expect(values[1]).toBeLessThan(values[2]);
    const capped = migrateEquipment(gear({ gearVersion: undefined, base: "armor",
      lootDepth: undefined, ilvl: 80, stats: { armor: 100, regen: 0.4 } }));
    expect(capped.stats.regen).toBeCloseTo(0.06);
    expect(migrateEquipment(capped)).toBe(capped);
  });

  it("переводит вещи gear v3 в v4 по проценту ролла, а не обрезкой по новому потолку", () => {
    const top = gear({ gearVersion: 3, base: "armor", ilvl: 1, lootDepth: 20, stats: { armor: 220, defFlat: 110, defPct: 60 } });
    const migrated = migrateEquipment(top);
    expect(migrated.gearVersion).toBe(GEAR_VERSION);
    // Вершина старого диапазона = вершина нового: качество ролла не потеряно.
    expect(migrated.stats.armor).toBeCloseTo(itemStatRange(migrated, "armor")[1], 0);
    expect(migrated.stats.armor!).toBeLessThan(220);
    const flat = itemStatRange(migrated, "defFlat");
    expect(migrated.stats.defFlat!).toBeGreaterThanOrEqual(flat[0]);
    expect(migrated.stats.defFlat!).toBeLessThanOrEqual(flat[1]);

    const mid = migrateEquipment(gear({ gearVersion: 3, base: "boots", ilvl: 1, lootDepth: 8, stats: { dodge: 7, defFlat: 7 } }));
    const [mlo, mhi] = itemStatRange(mid, "dodge");
    expect(mid.stats.dodge!).toBeGreaterThanOrEqual(mlo);
    expect(mid.stats.dodge!).toBeLessThanOrEqual(mhi);
    // 7 из старого [6; 7.2] — это 83% ролла, в новом [5; 6.2] те же 83%.
    expect(mid.stats.dodge!).toBeCloseTo(6, 0);
  });

  it("keeps old nonabyss at ilvl80 and unknown/inflated rolls at deterministic midquality", () => {
    const old = gear({ gearVersion: undefined, base: "armor", lootDepth: undefined, ilvl: 1e9,
      stats: { armor: 1e12, hp: 1e12, dmg: 1e12, resist: 12 } });
    const migrated = migrateEquipment(old);
    expect(migrated.ilvl).toBe(80);
    expect(migrated).not.toHaveProperty("lootDepth");
    expect(migrated.stats.armor).toBe(47);
    expect(migrated.stats.hp).toBe(155);
    expect(migrated.stats.dmg).toBeUndefined();
    expect(migrateEquipment(migrated)).toBe(migrated);
  });

  it("validates IDs against unique slots and preserves valid definitions", () => {
    expect(UNIQUE_ITEMS.map(def => [def.id, def.base, def.name])).toEqual([
      ["venom_oath", "ring", "Клятва берсерка"], ["ember_clock", "amulet", "Пепельные часы"],
      ["iron_covenant", "armor", "Железный завет"],
    ]);
    for (const def of UNIQUE_ITEMS) {
      const item = gear({ base: def.base, uniqueId: def.id });
      expect(uniqueDefinition(item)).toBe(def);
      expect(normalizeEquipment(item).uniqueId).toBe(def.id);
      expect(def.minDepth).toBe(1);
      expect(def.description.length).toBeGreaterThan(30);
      const wrongSlot = gear({ base: "weapon", uniqueId: def.id });
      expect(uniqueDefinition(wrongSlot)).toBeUndefined();
      expect(normalizeEquipment(wrongSlot)).not.toHaveProperty("uniqueId");
    }
    for (const uniqueId of ["made_up", "__proto__", "constructor"]) {
      const item = gear({ uniqueId: uniqueId as Item["uniqueId"] });
      expect(uniqueDefinition(item)).toBeUndefined();
      expect(normalizeEquipment(item)).not.toHaveProperty("uniqueId");
      expect(migrateEquipment({ ...item, gearVersion: undefined })).not.toHaveProperty("uniqueId");
    }
  });
});

describe("data integration", () => {
  it("generates Portal rarity 2..4 with explicit provenance and no mandatory set", () => {
    const random = vi.spyOn(Math, "random").mockImplementation(seeded(711));
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const item = genItem(1e9, 0, "mage", 0, i, undefined, 3);
      expect(item.lootDepth).toBe(3);
      expect(item.ilvl).toBe(110);
      expect(item.abyss).toBe(true);
      expect(item.set).toBeUndefined();
      expect(item.gearVersion).toBe(GEAR_VERSION);
      expect(item.rarity).toBeGreaterThanOrEqual(2);
      expect(item.rarity).toBeLessThanOrEqual(4);
      seen.add(item.rarity);
      assertBounded(item);
    }
    expect([...seen].sort()).toEqual([2, 3, 4]);
    random.mockReturnValue(0);
    expect(genItem(100, 0, "mage", 0, 1, "weapon", 1).rarity).toBe(2);
    expect(genItem(100, NaN, "mage", 0, 1, "weapon", 1).rarity).toBe(2);
  });

  it("caps campaign generators and keeps public maxima truthful, rarity-independent", () => {
    vi.spyOn(Math, "random").mockImplementation(seeded(991));
    for (const base of bases) for (const ilvl of [1, 40, 80, 400, 1e9, Infinity, NaN]) {
      const item = genItem(ilvl, 4, "archer", 0, 1, base);
      expect(item.ilvl).toBeLessThanOrEqual(80);
      expect(item.lootDepth).toBeUndefined();
      assertBounded(item);
    }
    for (const key of keys) {
      expect(affixCapAt(key, 100, 0, 1)).toBe(affixCapAt(key, 100, 4, 1));
      expect(flatCapAt(key, 100, 0, 1)).toBe(flatCapAt(key, 100, 4, 1));
    }
    expect(flatCapAt("dmg", 1e9)).toBe(75);
    expect(flatCapAt("dmg", 1e9, 4, 1)).toBe(104);
    expect(flatCapAt("dmg", 1e9, 4, 5)).toBe(120);
    expect(affixCapAt("dmgPct", 1e9, 5, 3)).toBe(7.4);
  });

  it("keeps tools out of combat and strips forged equipment properties", () => {
    const tool = gear({ base: "ring", isTool: true, uniqueId: "venom_oath", stats: { dmg: 1e9, crit: 90 } });
    const normalized = clampItemAffixes(tool);
    expect(normalized.stats).toEqual({});
    expect(normalized).not.toHaveProperty("uniqueId");
    expect(normalized).not.toHaveProperty("lootDepth");
    expect(clampItemAffixes(normalized)).toBe(normalized);
    expect(uniqueDefinition(tool)).toBeUndefined();
    const s = newGame();
    s.inv = [tool];
    expect(reducer(s, { type: "EQUIP", uid: tool.uid })).toBe(s);
    const before = getStats(s);
    s.equip.ring1 = tool;
    expect(getStats(s)).toEqual(before);
  });

  it("bulk selling preserves uniques and tools", () => {
    const s = newGame();
    const unique = gear({ uid: 1, base: "ring", uniqueId: "venom_oath" });
    const tool = gear({ uid: 2, isTool: true });
    const junk = gear({ uid: 3 });
    s.inv = [unique, tool, junk];
    s.autoSellRarities = { "4": true };
    const out = reducer(s, { type: "SELL_JUNK" });
    expect(out.inv.map(item => item.uid)).toEqual([1, 2]);
    expect(out.hero.gold).toBe(s.hero.gold + junk.sell);
    expect(s.inv).toHaveLength(3);
  });

  it("retains finite sell boundaries, strips stale sockets and keeps references stable", () => {
    for (const bad of [NaN, Infinity, -Infinity, -3, 1e12]) {
      const item = clampItemAffixes({ ...gear({ sell: bad }), sockets: bad } as Item);
      expect(item).not.toHaveProperty("sockets");
      expect(Number.isFinite(item.sell)).toBe(true);
      expect(item.sell).toBeGreaterThanOrEqual(0);
      expect(item.sell).toBeLessThanOrEqual(sellCeiling(item.rarity, item.ilvl));
      expect(clampItemAffixes(item)).toBe(item);
    }
    const legacy = gear({ gearVersion: undefined, lootDepth: undefined, stats: { dmg: 100 } });
    expect(clampItemAffixes(legacy).gearVersion).toBe(GEAR_VERSION);
  });
});

describe("skill foundation", () => {
  it("exports enhancement constants and prices a capped skill at five million", () => {
    expect([SKILL_LEVEL_CAP, SKILL_ENHANCE_COST, SKILL_ENHANCE_CHANCE, SKILL_ENHANCE_CAP, SKILL_ENHANCE_STEP])
      .toEqual([20, 500, 0.15, 10, 0.02]);
    for (const rank of [1, 10, 20, 30]) expect(skillCost(rank)).toBe(Math.round(60 * rank ** 2 * 1.28 ** Math.max(0, rank - 1)));
    // Цена капа — контракт, а не побочный эффект кривой: пять миллионов на один
    // навык, иначе прокачка превращается в клик, а не в выбор, куда лить золото.
    const toCap = Array.from({ length: SKILL_LEVEL_CAP - 1 }, (_, i) => skillCost(i + 1)).reduce((a, b) => a + b, 0);
    expect(toCap).toBeGreaterThanOrEqual(5_000_000);
    expect(toCap).toBeLessThan(10_000_000);
  });

  it("divides each direct multiplier by three and caps ranks", () => {
    const old: Record<string, [number, number]> = {
      fireball: [2.1, 0.45], frost: [3, 0.6], meteor: [6.5, 1.1],
      pyro_flame: [0.9, 0.16], pyro_erupt: [0.95, 0.17], pyro_detonate: [1.5, 0.21],
      cryo_hail: [0.5, 0.08], cryo_zero: [0.75, 0.11],
      triple: [1.05, 0.22], poison: [1.6, 0.24], rain: [0.7, 0.13],
      steel_flurry: [0.48, 0.08], steel_pierce: [1.5, 0.29], steel_barrage: [0.22, 0.05],
      venom_rip: [0.85, 0.06], venom_feast: [1.9, 0.2],
    };
    for (const skill of SKILLS) {
      for (const rank of [1, 3, 20]) expect(skill.mult(rank)).toBeCloseTo((old[skill.id][0] + old[skill.id][1] * rank) / 3);
      expect(skill.mult(1000)).toBe(skill.mult(20));
      expect(skill.desc(1000)).toBe(skill.desc(20));
      for (const rank of [0, -5, NaN, Infinity, -Infinity]) {
        expect(skill.mult(rank)).toBe(skill.mult(1));
        expect(skill.desc(rank)).toBe(skill.desc(1));
      }
    }
    const poison = SKILLS.find(skill => skill.id === "poison")!;
    // Ранг = зажатый уровень навыка (1..20), поэтому уязвимость известна точно:
    // 9 + 1.2·ранг. NaN и завышенный уровень обязаны схлопнуться в край шкалы.
    expect(poison.vuln!(1)).toBeCloseTo(10.2);
    expect(poison.vuln!(1000)).toBeCloseTo(33);
    expect(poison.vuln!(NaN)).toBeCloseTo(10.2);
  });
});
