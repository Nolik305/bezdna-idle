import { describe, expect, it } from "vitest";
import { newGame, reducer, spawnEnemy } from "./logic";
import { SKILLS } from "./data";
import type { GameState } from "./types";

/* =========================================================================
   Горение капает каждый тик, поэтому число от него ставим только на
   добивание: иначе экран тонет в цифрах, а «чем умерла волна» снова не
   читается. Синий вид fx — он же канал кастов, он и подписывает прок.
   ========================================================================= */

function burning(): GameState {
  const s = newGame();
  s.hero = { ...s.hero, classId: "mage", level: 30 };
  s.modal = null;
  s.procs = { shardsT: 0, burnT: 6, burnPct: 4000, burnAcc: 0 };
  // Все КД заняты: авто-каст дал бы синюю цифру своими руками, и проверка
  // «горение молчит, пока цель жива» ловила бы не то, что должна ловить.
  s.battle = {
    ...s.battle,
    enemy: { ...spawnEnemy(0, 3), hp: 4e6, maxHp: 4e6 },
    heroT: 0, spawnT: 0,
    cds: Object.fromEntries(SKILLS.map(k => [k.id, 99])),
  };
  return s;
}

describe("число добивающего горения", () => {
  it("тикает молча, пока цель жива", () => {
    const s = burning();
    const next = reducer(s, { type: "TICK", dt: 0.1 });
    expect(next.battle.enemy!.hp).toBeLessThan(4e6);
    expect(next.totals.kills).toBe(s.totals.kills);
    expect(next.battle.fx.filter(f => f.kind === "skill")).toHaveLength(0);
  });

  it("ставит синюю цифру, когда полосу снимает именно горение", () => {
    const s = burning();
    s.battle.enemy = { ...s.battle.enemy!, hp: 1 };
    const next = reducer(s, { type: "TICK", dt: 0.1 });
    expect(next.totals.kills).toBe(s.totals.kills + 1);
    expect(next.battle.fx.some(f => f.kind === "skill")).toBe(true);
  });
});
