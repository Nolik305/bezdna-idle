import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BattleScreen } from "./BattleScreen";
import { useGame } from "../game/useGame";
import { getStats, newGame, spawnEnemy } from "../game/logic";
import { FARM_SPAWN_GAP, SKILLS } from "../game/data";
import type { GameState } from "../game/types";

vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
vi.mock("./AdButton", () => ({ AdButton: () => null }));
vi.mock("./art", () => ({ HeroArt: () => null, MonsterArt: () => null }));
// Плашка живёт внутри BattleStage: арена сквозным контейнером, проверяем разметку экрана.
// Номер даёт кадр сцены (в SSR эффектов нет, поэтому он приходит через глобальный стаб).
vi.mock("./BattleStage", () => ({
  BattleStage: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
}));
vi.mock("./wavePlaque", () => ({
  useWavePlaque: () => ({ id: (globalThis as any).__plaque ?? null, onPlaque: () => {} }),
}));

function onFarm(spawnT: number, wave = 5, boss = false): GameState {
  const s = newGame();
  s.hero = { ...s.hero, classId: "mage", level: 30 };
  s.modal = null;
  s.battle = {
    ...s.battle,
    wave,
    spawnT,
    cds: Object.fromEntries(SKILLS.map(k => [k.id, 0])),
    enemy: { ...spawnEnemy(0, wave), hp: 5e5, maxHp: 5e5, boss },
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

describe("плашка волны на ферме", () => {
  it("печатает номер, который сообщила сцена, а не живой счётчик", () => {
    (globalThis as any).__plaque = 5;
    expect(render(onFarm(FARM_SPAWN_GAP))).toContain("ВОЛНА 5");
    expect(render(onFarm(0, 9))).toContain("ВОЛНА 5");
  });

  it("молчит, пока кадр не показал живую тварь", () => {
    (globalThis as any).__plaque = null;
    const quiet = render(onFarm(FARM_SPAWN_GAP, 5));
    expect(quiet).toContain("Волна ");
    expect(quiet).not.toContain("ВОЛНА");
  });

  it("на боссе подписывает плашку", () => {
    (globalThis as any).__plaque = 10;
    expect(render(onFarm(FARM_SPAWN_GAP, 10, true))).toContain("ВОЛНА 10 · БОСС");
  });
});
