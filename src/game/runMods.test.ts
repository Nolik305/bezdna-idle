import { describe, expect, it } from "vitest";
import { reducer, newGame, spawnRunEnemy, getMetric, refundLegacyAltar } from "./logic";
import { RUN_MODS, runModCost, RUN_MOD_STACK_MAX, RUN_MOD_LOADOUT_MAX, META } from "./data";

const mod = (id: string) => RUN_MODS.find(m => m.id === id)!;
// Рогалик гейтится актом, а в свежем сейве акт не пройден: открываем фичу напрямую.
const unlocked = (s: ReturnType<typeof newGame>): ReturnType<typeof newGame> =>
  ({ ...s, campaign: { ...s.campaign, opened: [...(s.campaign?.opened || []), "run"] } });

describe("алтарь-модификаторы", () => {
  it("цена связки растёт: первый мод по базе, каждый следующий дороже", () => {
    expect(runModCost(mod("rage"), 0)).toBe(30);
    expect(runModCost(mod("rage"), 1)).toBe(48);
    expect(runModCost(mod("rage"), 2)).toBe(77);
  });

  it("покупка строит связку, вход в забег сжигает её в run.mods", () => {
    let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s = unlocked(s);
    s.hero.level = 20;
    s.shards = 10_000;
    s = reducer(s, { type: "BUY_RUN_MOD", id: "rage" });
    s = reducer(s, { type: "BUY_RUN_MOD", id: "rare" });
    expect(s.runMods.rage).toBe(1);
    expect(s.runMods.rare).toBe(1);
    expect(s.modUses.rage).toBe(1);
    expect(getMetric(s, "altar")).toBe(2);

    s = reducer(s, { type: "START_RUN", kind: "exp", depth: 1 });
    expect(s.run.active).toBe(true);
    expect(s.runMods.rage).toBeUndefined();
    expect(s.runMods.rare).toBeUndefined();
    expect(s.run.mods.rage).toBe(1);
    expect(s.run.mods.rare).toBe(1);
  });

  it("стоп связки и капа отряда отказывают в покупке без списания осколков", () => {
    let s = unlocked(newGame());
    s.hero.level = 20;
    s.shards = 1_000_000;
    for (let i = 0; i < RUN_MOD_STACK_MAX; i++) s = reducer(s, { type: "BUY_RUN_MOD", id: "rage" });
    expect(s.runMods.rage).toBe(RUN_MOD_STACK_MAX);
    const before = s.shards;
    s = reducer(s, { type: "BUY_RUN_MOD", id: "rage" });
    expect(s.shards).toBe(before);
    expect(s.runMods.rage).toBe(RUN_MOD_STACK_MAX);

    let t = unlocked(newGame());
    t.hero.level = 20;
    t.shards = 1_000_000;
    // Кап связки общий: добиваем его двумя модами, т.к. один упирается в кап стека.
    for (let i = 0; i < RUN_MOD_STACK_MAX; i++) t = reducer(t, { type: "BUY_RUN_MOD", id: "greed" });
    for (let i = 0; i < RUN_MOD_LOADOUT_MAX - RUN_MOD_STACK_MAX; i++) t = reducer(t, { type: "BUY_RUN_MOD", id: "thick" });
    const total = Object.values(t.runMods).reduce((a: number, n) => a + n, 0);
    expect(total).toBe(RUN_MOD_LOADOUT_MAX);
  });

  it("спавн масштабирует моба сгоревшими модификаторами", () => {
    const plain = spawnRunEnemy(5, "portal", 3);
    const modded = spawnRunEnemy(5, "portal", 3, { rage: 1, thick: 1 });
    expect(modded.hp).toBeCloseTo(plain.hp * 1.5, 3);
    expect(modded.dmg).toBeCloseTo(plain.dmg * 1.3, 3);
    const elite = spawnRunEnemy(5, "portal", 3, { elite: 1 });
    expect(elite.lvl).toBe((plain.lvl ?? 0) + 5);
    expect(elite.hp).toBeCloseTo(plain.hp * 1.2, 3);
  });

  it("старые ранги Алтаря возвращаются осколками ровно один раз", () => {
    let s = newGame();
    s.meta = { unlockV: 1, temper: 2 };
    const want = META.find(m => m.id === "temper")!.cost(0) + META.find(m => m.id === "temper")!.cost(1);
    s = refundLegacyAltar(s);
    expect(s.shards).toBe(want);
    expect(s.metaRefunded).toBe(true);
    expect(s.meta.temper).toBe(0);
    expect(refundLegacyAltar(s).shards).toBe(want);
  });
});