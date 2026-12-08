import { afterEach, describe, expect, it, vi } from "vitest";
import { AD_DAILY_TOTAL, AD_SLOTS, ATLAS_NODES, BATTLE_PASS_REWARDS_FREE, BATTLE_PASS_REWARDS_PREMIUM,
  HERO_ATLAS_CAP, PATH_LEVEL_CAP, RARITY_SOURCE_CAP, genItem, rollRarity } from "./data";
import { rarityWeight } from "./balanceConfig";
import { newGame, reducer, todayStr } from "./logic";
import type { GameState } from "./types";

afterEach(() => vi.restoreAllMocks());

/** Один и тот же ролл между запусками: редкость не должна плавать от теста к тесту. */
function seeded(seed: number) {
  let value = seed >>> 0;
  return vi.spyOn(Math, "random").mockImplementation(() => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  });
}

function base(): GameState {
  const s = newGame();
  s.campaign.opened = ["run", "portal", "craft", "battlepass"];
  s.hero.level = 40;
  s.adClaims = { day: todayStr(), kinds: {} };
  return s;
}

describe("Потолок редкости по источнику", () => {
  it("кольцо фермы не даёт легендарку, Портал не даёт Бездну", () => {
    seeded(7);
    for (let i = 0; i < 3000; i++) {
      expect(rollRarity(0, 500, RARITY_SOURCE_CAP.trash)).toBeLessThanOrEqual(2);
      expect(rollRarity(0, 500, RARITY_SOURCE_CAP.boss)).toBeLessThanOrEqual(3);
      expect(rollRarity(0, 500, RARITY_SOURCE_CAP.shop)).toBeLessThanOrEqual(4);
      expect(rollRarity(0, 500, RARITY_SOURCE_CAP.abyss)).toBeLessThanOrEqual(4);
      expect(rollRarity(0, 500, RARITY_SOURCE_CAP.raid)).toBeLessThanOrEqual(5);
    }
  });

  it("genItem держит потолок источника и не режет легендарку там, где она положена", () => {
    seeded(11);
    let legendary = 0;
    for (let i = 0; i < 3000; i++) {
      expect(genItem(40, 0, "mage", 200, i, undefined, undefined, RARITY_SOURCE_CAP.trash).rarity).toBeLessThanOrEqual(2);
      expect(genItem(40, 0, "mage", 200, i, undefined, 5).rarity).toBeLessThanOrEqual(4);
      if (genItem(40, 3, "mage", 0, i, undefined, 5).rarity === 4) legendary += 1;
    }
    expect(legendary).toBeGreaterThan(0);
  });

  it("удача выше потолка не меняет распределение", () => {
    const atCap = [0, 1, 2, 3, 4, 5].map(i => rarityWeight(i, 120));
    const aboveCap = [0, 1, 2, 3, 4, 5].map(i => rarityWeight(i, 9999));
    expect(aboveCap).toEqual(atCap);
    expect(rarityWeight(4, 0)).toBeGreaterThan(rarityWeight(5, 0));
  });
});

describe("Подарки Боевого пропуска", () => {
  function ready(premium: boolean): GameState {
    const s = base();
    s.battlePass = { ...s.battlePass, level: 50, xp: 0, premium, claimedFree: [], claimedPremium: [] };
    return s;
  }

  it("бесплатный трек выдаёт каждый тип подарка", () => {
    seeded(3);
    let s = ready(false);
    const before = { gold: s.hero.gold, gems: s.hero.gems, shards: s.shards, potions: s.hero.potions, inv: s.inv.length };
    for (const reward of BATTLE_PASS_REWARDS_FREE) s = reducer(s, { type: "BATTLE_PASS_CLAIM_FREE", tier: reward.tier });
    expect(s.battlePass.claimedFree).toHaveLength(BATTLE_PASS_REWARDS_FREE.length);
    expect(s.hero.gold).toBeGreaterThan(before.gold);
    expect(s.hero.gems).toBeGreaterThan(before.gems);
    expect(s.shards).toBeGreaterThan(before.shards);
    expect(s.hero.potions).toBeGreaterThan(before.potions);
    expect(s.resources.stone_rare).toBeGreaterThan(0);
    expect(s.resources.stone_epic).toBeGreaterThan(0);
    expect(s.inv.length).toBe(before.inv + 1);
    expect(s.inv[0]!.rarity).toBe(3);
    expect(s.titles?.owned).toContain("season_keeper");
    expect(s.totals.legendaries).toBe(0);
  });

  it("премиум-трек даёт питомцев, титулы и предмет Бездны", () => {
    seeded(5);
    let s = ready(true);
    for (const reward of BATTLE_PASS_REWARDS_PREMIUM) s = reducer(s, { type: "BATTLE_PASS_CLAIM_PREMIUM", tier: reward.tier });
    expect(s.battlePass.claimedPremium).toHaveLength(BATTLE_PASS_REWARDS_PREMIUM.length);
    for (const pet of ["wisp", "golem", "raven", "dragon_whelp"]) expect(s.pet.owned).toContain(pet);
    expect(s.titles?.owned).toEqual(expect.arrayContaining(["firelord", "voidwalker"]));
    expect(s.inv.some(item => item.rarity === 5)).toBe(true);
    expect(s.totals.legendaries).toBeGreaterThan(0);
  });

  it("премиум-трек закрыт без премиума", () => {
    const s = ready(false);
    expect(reducer(s, { type: "BATTLE_PASS_CLAIM_PREMIUM", tier: 5 })).toBe(s);
  });

  it("дубликаты питомца и титула возвращают кристаллы", () => {
    let s = ready(true);
    s.pet = { ...s.pet, owned: ["wisp"] };
    const gemsWithPet = s.hero.gems;
    s = reducer(s, { type: "BATTLE_PASS_CLAIM_PREMIUM", tier: 5 });
    expect(s.hero.gems).toBe(gemsWithPet + 40);
    expect(s.pet.owned.filter(id => id === "wisp")).toHaveLength(1);

    let t = ready(true);
    t.titles = { owned: ["firelord"], active: null };
    const gemsWithTitle = t.hero.gems;
    t = reducer(t, { type: "BATTLE_PASS_CLAIM_PREMIUM", tier: 3 });
    expect(t.hero.gems).toBe(gemsWithTitle + 25);
    expect(t.titles!.owned).toEqual(["firelord"]);
  });

  it("титул надевается и снимается, чужой не берётся", () => {
    let s = base();
    s.titles = { owned: ["firelord", "voidwalker"], active: null };
    s = reducer(s, { type: "TITLE_SET", id: "voidwalker" });
    expect(s.titles!.active).toBe("voidwalker");
    s = reducer(s, { type: "TITLE_SET", id: null });
    expect(s.titles!.active).toBeNull();
    s = reducer(s, { type: "TITLE_SET", id: "season_keeper" });
    expect(s.titles!.active).toBeNull();
  });
});

describe("Рекламные слоты", () => {
  it("опыт пропуска клампится значением слота", () => {
    let s = base();
    s.battlePass = { ...s.battlePass, level: 5, xp: 0 };
    s = reducer(s, { type: "CLAIM_AD", kind: "bp_xp", bpXp: 999_999 });
    expect(s.battlePass.xp).toBe(AD_SLOTS.bp_xp.bpXp!);
    expect(s.battlePass.level).toBe(5);
    expect(s.adClaims!.kinds.bp_xp).toBe(1);
  });

  it("материалы приходят только из списка слота", () => {
    let s = base();
    const ore = s.resources.ore || 0;
    const gem = s.resources.gem || 0;
    s = reducer(s, { type: "CLAIM_AD", kind: "craft_mats", mats: { ore: 999_999, gem: 500, darkmatter: 500 } });
    expect(s.resources.ore || 0).toBe(ore + (AD_SLOTS.craft_mats.mats!.ore || 0));
    expect(s.resources.gem || 0).toBe(gem);
    expect(s.resources.darkmatter || 0).toBe(0);
  });

  it("сундук генерирует вещь в редьюсере, а не принимает её от клиента", () => {
    seeded(21);
    const s = reducer(base(), { type: "CLAIM_AD", kind: "chest" });
    expect(s.inv).toHaveLength(1);
    expect(s.inv[0]!.rarity).toBeGreaterThanOrEqual(AD_SLOTS.chest.chest!.minRarity);
    expect(s.inv[0]!.rarity).toBeLessThanOrEqual(AD_SLOTS.chest.chest!.cap);
  });

  it("воскрешение работает только во время отлёжки", () => {
    const alive = base();
    expect(reducer(alive, { type: "CLAIM_AD", kind: "revive" })).toBe(alive);

    const dead: GameState = { ...alive, battle: { ...alive.battle, respawnT: 20, deathStreak: 3 }, hero: { ...alive.hero, hp: 0 } };
    const revived = reducer(dead, { type: "CLAIM_AD", kind: "revive" });
    expect(revived.battle.respawnT).toBe(0);
    expect(revived.battle.deathStreak).toBe(0);
    expect(revived.hero.hp).toBeGreaterThan(0);
    expect(revived.adClaims!.kinds.revive).toBe(1);
  });

  it("суточный бюджет закрывает все слоты сразу", () => {
    const s = base();
    s.adClaims = { day: todayStr(), kinds: { shards: AD_DAILY_TOTAL } };
    expect(reducer(s, { type: "CLAIM_AD", kind: "shards", shards: 10 })).toBe(s);
    expect(reducer(s, { type: "CLAIM_AD", kind: "chest" })).toBe(s);
    const sum = Object.values(AD_SLOTS).reduce((n, slot) => n + slot.daily, 0);
    expect(sum).toBeGreaterThanOrEqual(AD_DAILY_TOTAL);
  });

  it("ни один слот не продаёт вечные статы", () => {
    for (const slot of Object.values(AD_SLOTS)) {
      expect(slot).not.toHaveProperty("atlas");
      expect(slot).not.toHaveProperty("godstone");
    }
  });
});

describe("Атлас", () => {
  it("рангов в дереве больше, чем очков: выбор ветки имеет смысл", () => {
    const ranks = ATLAS_NODES.reduce((n, node) => n + node.max, 0);
    expect(ranks).toBeGreaterThan(HERO_ATLAS_CAP + PATH_LEVEL_CAP);
  });

  it("узлы не дублируются и лежат в существующих ветках", () => {
    const ids = ATLAS_NODES.map(node => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const node of ATLAS_NODES) {
      expect(["dmg", "life", "loot"]).toContain(node.branch);
      expect(Object.keys(node.mods).length).toBeGreaterThan(0);
    }
  });
});
