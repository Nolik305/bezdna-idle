import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BattleScreen } from "./BattleScreen";
import { useGame } from "../game/useGame";
import { getStats, newGame, reducer, spawnEnemy } from "../game/logic";
import { SKILLS } from "../game/data";
import type { GameState } from "../game/types";

vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
vi.mock("./AdButton", () => ({ AdButton: () => null }));
vi.mock("./art", () => ({ HeroArt: () => null, MonsterArt: () => null }));

function inFight(skillFx: GameState["battle"]["skillFx"]): GameState {
  const s = newGame();
  s.hero = { ...s.hero, classId: "mage", level: 30 };
  s.modal = null;
  s.battle = {
    ...s.battle,
    enemy: { ...spawnEnemy(0, 3), hp: 5e5, maxHp: 5e5 },
    skillFx,
  };
  return s;
}

function render(s: GameState) {
  vi.mocked(useGame).mockReturnValue({
    s, stats: getStats(s), d: vi.fn(), cloudBooted: true, cloudUnreachable: false,
    playOffline: vi.fn(), enhanceSkill: vi.fn(async () => {}), enhancementPending: false,
    enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
  });
  return renderToStaticMarkup(<BattleScreen />).replace(/<!--[^>]*-->/g, "");
}

const cast = (id: number, over: Partial<GameState["battle"]["skillFx"][number]> = {}) => ({
  id, name: "Огненный шар", icon: "flame", path: null, effect: "fire" as const,
  motion: "strike" as const, x: 80, y: 44, life: 1.2, ...over,
});

describe("визуал каста навыков", () => {
  it("подписывает каст именем навыка и темой, отличной от обычного удара", () => {
    const html = render(inFight([cast(1)]));
    expect(html).toContain("Огненный шар");
    expect(html).toContain("skill-badge skill-fire");
    expect(html).toContain("skill-burst skill-fire");
    // Ударный навык получает ещё и росчерк: силуэт действия свой у темы.
    expect(html).toContain("skill-slash skill-fire");
  });

  it("не рисует ничего, пока кастов не было", () => {
    expect(render(inFight([]))).not.toContain("skill-badge");
  });

  it("подписывает путь восхождения отдельным цветом", () => {
    const pyro = SKILLS.find(k => k.id === "pyro_detonate")!;
    const html = render(inFight([cast(2, {
      name: pyro.name, icon: pyro.icon, path: pyro.path ?? null, effect: pyro.effect,
    })]));
    expect(html).toContain("skill-badge-path");
    expect(html).toContain("Пиромант");
  });

  it("даёт залпу свой класс темы, а не огненный", () => {
    const html = render(inFight([cast(3, { name: "Ледяной раскол", icon: "snow", effect: "ice", motion: "salvo" })]));
    expect(html).toContain("skill-badge skill-ice");
    expect(html).not.toContain("skill-fire");
    expect(html).not.toContain("skill-slash");
  });

  it("CAST записывает в канал кастов имя, иконку и тему навыка", () => {
    let s = newGame();
    s = reducer(s, { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
    s.hero.level = 30;
    s.battle.enemy = { ...spawnEnemy(0, 3), hp: 1e9, maxHp: 1e9 };
    const next = reducer(s, { type: "CAST", id: "fireball" });
    const fx = next.battle.skillFx[0];
    expect(fx.name).toBe("Огненный шар");
    expect(fx.icon).toBe("flame");
    expect(fx.effect).toBe("fire");
    expect(fx.motion).toBe("strike");
    // Атака идёт своим каналом: цифра урона скилла (синяя, kind «skill») не
    // подменяет плашку каста, но и молнии на экране быть не должно.
    expect(next.battle.fx.some(f => f.kind === "dmg" || f.kind === "crit" || f.kind === "skill")).toBe(true);
  });
});