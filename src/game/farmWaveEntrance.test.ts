import { describe, expect, it } from "vitest";
import { getStats, newGame, reducer, spawnEnemy } from "./logic";
import { FARM_SPAWN_GAP } from "./data";
import type { GameState } from "./types";

function farmed(): GameState {
  const s = newGame();
  s.hero = { ...s.hero, classId: "mage", level: 30 };
  s.modal = null;
  return s;
}

describe("плавный вход волны на ферме", () => {
  it("убийство волны ставит новую тварь на паузу входа", () => {
    let s = farmed();
    s.battle = { ...s.battle, enemy: { ...spawnEnemy(0, 3), hp: 1, maxHp: 1 } };
    for (let i = 0; i < 600 && s.totals.kills === 0; i++) s = reducer(s, { type: "TICK", dt: 0.1 });
    expect(s.totals.kills).toBeGreaterThan(0);
    expect(s.battle.spawnT).toBeGreaterThan(0);
    expect(s.battle.spawnT).toBeLessThanOrEqual(FARM_SPAWN_GAP);
    expect(s.battle.enemy).not.toBeNull();
  });

  it("пока тварь входит, она не замахивается, но герой долбит сразу", () => {
    let s = farmed();
    const stats = getStats(s);
    s.hero.hp = stats.maxHp;
    s.battle = {
      ...s.battle,
      spawnT: 10, // намеренно длинная пауза: за 1 с тиканий она не кончится
      enemy: { ...spawnEnemy(0, 3), hp: 5e5, maxHp: 5e5, as: 2 },
      enemyT: 0,
    };
    const hp0 = s.hero.hp;
    for (let i = 0; i < 10; i++) s = reducer(s, { type: "TICK", dt: 0.1 });
    expect(s.battle.enemyT).toBe(0); // босс/тварь не копила замах
    expect(s.hero.hp).toBe(hp0);     // и не ударила
    expect(s.battle.enemy!.hp).toBeLessThan(5e5); // герой бил с первого тика
  });

  it("после окончания паузы тварь возвращается в бой", () => {
    let s = farmed();
    const stats = getStats(s);
    s.hero = { ...s.hero, hp: stats.maxHp };
    s.battle = {
      ...s.battle,
      spawnT: 0.05,
      enemy: { ...spawnEnemy(0, 3), hp: 5e5, maxHp: 5e5, as: 2 },
      enemyT: 0,
    };
    for (let i = 0; i < 30; i++) s = reducer(s, { type: "TICK", dt: 0.1 });
    // Замахов не было только пока шёл отсчёт: дальше enemyT снова копится и бьёт.
    expect(s.battle.enemyT > 0 || s.hero.hp < stats.maxHp).toBe(true);
  });
});
