import { afterEach, describe, expect, it, vi } from "vitest";
import { SKILL_GCD, SKILLS, skillsFor } from "./data";
import { getStats, newGame, reducer, spawnEnemy, spawnRunEnemy, todayStr } from "./logic";
import type { GameState } from "./types";

/**
 * Глобальная перезарядка навыка: каст запирает и руки, и ротацию, чтобы на экране
 * числа не сливались в кашу. Тесты держат именно это — иначе правка «просто
 * cosmetics» молча превращается в «скил снова бьёт вместе с замахом».
 */

afterEach(() => vi.restoreAllMocks());

function hero(classId: "mage" | "archer", path: string | null, level = 40): GameState {
  let s = reducer(newGame(), { type: "CHOOSE_CLASS", classId, name: "Тест" });
  s = {
    ...s,
    hero: { ...s.hero, level },
    path: path as GameState["path"],
    activity: { ...s.activity, lastClaimDate: todayStr() },
    modal: null,
  };
  for (const skill of skillsFor(classId, s.path)) s.skills[skill.id] = 10;
  return s;
}

/** Фарм с бесконечным врагом: считать удобно по таймерам, а не по трупу. */
function farm(s: GameState): GameState {
  const stats = getStats(s);
  return {
    ...s,
    hero: { ...s.hero, hp: stats.maxHp },
    battle: { ...s.battle, zone: 0, wave: 1, heroT: 0, enemyT: 0, paused: false, spawnT: 0, gcdT: 0,
      cds: Object.fromEntries(SKILLS.map(k => [k.id, 0])),
      enemy: { ...spawnEnemy(0, 1), hp: 1e9, maxHp: 1e9, dmg: 0 } },
  };
}

function run(s: GameState, depth = 1): GameState {
  // Портал gating-условия (акт + лестница глубин) удовлетворяем руками: иначе
  // START_RUN вежливо возвращается тем же состоянием, и тест меряет молчание.
  const open: GameState = { ...s, campaign: { ...s.campaign, opened: [...(s.campaign.opened || []), "run", "portal"] },
    portalDepth: Math.max(depth, s.portalDepth || 1), blood: Math.max(20, s.blood || 0), modal: null };
  const started = reducer(open, { type: "START_RUN", kind: "portal", depth });
  expect(started.run.active).toBe(true);
  return {
    ...started,
    run: { ...started.run, hp: started.run.maxHp, heroT: 0, enemyT: 0, spawnT: 0, gcdT: 0,
      cds: Object.fromEntries(SKILLS.map(k => [k.id, 0])),
      enemy: { ...spawnRunEnemy(1, "portal", depth), hp: 1e9, maxHp: 1e9, dmg: 0 } },
  };
}

describe("Глобальная перезарядка навыка", () => {
  it("за один тик отпускает ровно один навык, остальные ждут", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99); // без крита: сверка точная
    const s = farm(hero("mage", "pyro"));
    const ready = skillsFor("mage", "pyro", 40).filter(k => k.unlockLevel <= 40);
    expect(ready.length).toBeGreaterThan(1);
    const first = reducer(s, { type: "TICK", dt: 0.1 });
    expect(first.totals.casts).toBe(1);
    expect(first.battle.gcdT).toBe(SKILL_GCD);
    // Второй готовый навык в этом же тике не стреляет: касты идут друг за другом.
    const castIds = Object.entries(first.battle.cds).filter(([, cd]) => cd > 0).map(([id]) => id);
    expect(castIds).toHaveLength(1);
  });

  it("пока идёт перезарядка, автоатака не накапливает замах", () => {
    const s = farm(hero("archer", "steel"));
    const locked: GameState = { ...s, battle: { ...s.battle, gcdT: SKILL_GCD, heroT: 0.999,
      cds: Object.fromEntries(SKILLS.map(k => [k.id, 999])) } };
    const hp = locked.battle.enemy!.hp;
    const next = reducer(locked, { type: "TICK", dt: 0.1 });
    expect(next.battle.heroT).toBe(0.999);
    expect(next.battle.enemy!.hp).toBe(hp);
    expect(next.battle.fx.filter(f => f.kind === "dmg" || f.kind === "crit")).toHaveLength(0);
  });

  it("сразу после перезарядки замах возвращается в работу", () => {
    const base = farm(hero("archer", "steel"));
    let s: GameState = { ...base, battle: { ...base.battle, gcdT: 0.05, heroT: 0.99,
      cds: Object.fromEntries(SKILLS.map(k => [k.id, 999])) } };
    s = reducer(s, { type: "TICK", dt: 0.1 });
    expect(s.battle.gcdT || 0).toBe(0);
    // Накопленное не потерялось: остаток замама сразу уходит в удар, без простоя.
    expect(s.battle.fx.some(f => f.kind === "dmg" || f.kind === "crit")).toBe(true);
    expect(s.totals.casts).toBe(0);
  });

  it("урон скилла выходит синим числом, а не белым как у руки", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const s = farm(hero("mage", "pyro"));
    const next = reducer(s, { type: "TICK", dt: 0.1 });
    const skill = next.battle.fx.find(f => f.kind === "skill");
    expect(skill, "авто-каст обязан показать цифру").toBeDefined();
    expect(Number(String(skill!.text).replace(/\D/g, ""))).toBeGreaterThan(0);
  });

  it("ручной каст ставит блок и не проходит, пока блок держит", () => {
    const s = farm(hero("mage", null));
    const id = skillsFor("mage", null, 40)[0].id;
    const cast = reducer(s, { type: "CAST", id });
    expect(cast.battle.gcdT).toBe(SKILL_GCD);
    expect(cast.totals.casts).toBe(s.totals.casts + 1);
    expect(cast.battle.fx.some(f => f.kind === "skill")).toBe(true);
    // Второй тап в окне перезарядки — молча мимо, КД не тратится зря.
    const blocked = reducer({ ...cast, battle: { ...cast.battle, cds: { ...cast.battle.cds, [id]: 0 } } }, { type: "CAST", id });
    expect(blocked.battle.gcdT).toBeGreaterThan(0);
    expect(blocked.totals.casts).toBe(cast.totals.casts);
  });

  it("в забеге урон тоже показывает числа: Портал не немой экран", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const s = run(hero("mage", "pyro"));
    const swinging: GameState = { ...s, run: { ...s.run, heroT: 1,
      cds: Object.fromEntries(SKILLS.map(k => [k.id, 999])) } };
    const next = reducer(swinging, { type: "TICK", dt: 0.1 });
    expect(next.run.fx.length, "замах обязан оставить число").toBeGreaterThan(0);
    expect(next.run.fx[0].kind).toBe("dmg");
    const cast = reducer({ ...s, run: { ...s.run, gcdT: SKILL_GCD } }, { type: "RUN_CAST", id: "fireball" });
    expect(cast.totals.casts).toBe(s.totals.casts);
  });

  it("скилл в забеге даёт синий номер и запирает ротацию", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const s = run(hero("mage", "pyro"));
    const next = reducer(s, { type: "TICK", dt: 0.1 });
    expect(next.totals.casts).toBe(1);
    expect(next.run.gcdT).toBe(SKILL_GCD);
    expect(next.run.fx.some(f => f.kind === "skill")).toBe(true);
  });
});
