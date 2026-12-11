import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RunScreen } from "./RunScreen";
import { useGame } from "../game/useGame";
import { getStats, newGame, spawnRunEnemy } from "../game/logic";
import { RUN_SPAWN_GAP, SKILLS } from "../game/data";
import type { GameState } from "../game/types";

vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
vi.mock("./AdButton", () => ({ AdButton: () => null }));
vi.mock("./art", () => ({ HeroArt: () => null, MonsterArt: () => null }));
// Плашка волны живёт внутри BattleStage, поэтому подменяем арену сквозным
// контейнером: проверяем именно разметку экрана, а не canvас тварей. Номер
// сообщает кадр сцены — в SSR эффектов нет, поэтому он приходит через стаб.
vi.mock("./BattleStage", () => ({
  BattleStage: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
}));
vi.mock("./wavePlaque", () => ({
  useWavePlaque: () => ({ id: (globalThis as any).__plaque ?? null, onPlaque: () => {} }),
}));

function inRun(spawnT: number, wave = 7, boss = false): GameState {
  const s = newGame();
  s.hero = { ...s.hero, classId: "mage", level: 30 };
  s.modal = null;
  s.campaign.opened = ["run", "portal"];
  s.portalDepth = 5;
  s.run = {
    ...s.run, active: true, kind: "portal", depth: 5, wave, bosses: boss ? 1 : 0,
    hp: 1e6, maxHp: 1e6, heroT: 0, enemyT: 0, vulnPct: 0, vulnT: 0, frozenT: 0, spawnT,
    cds: Object.fromEntries(SKILLS.map(k => [k.id, 0])),
    enemy: { ...spawnRunEnemy(wave, "portal", 5), hp: 5e5, maxHp: 5e5, boss },
  };
  return s;
}

function render(s: GameState) {
  vi.mocked(useGame).mockReturnValue({
    s, stats: getStats(s), d: vi.fn(), cloudBooted: true, cloudUnreachable: false,
    playOffline: vi.fn(), enhanceSkill: vi.fn(async () => {}), enhancementPending: false,
    enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
  });
  return renderToStaticMarkup(<RunScreen />).replace(/<!--[^>]*-->/g, "");
}

describe("плашка волны на экране забега", () => {
  it("печатает номер, который сообщила сцена, а не живой счётчик", () => {
    (globalThis as any).__plaque = 7;
    expect(render(inRun(RUN_SPAWN_GAP))).toContain("ВОЛНА 7");
    expect(render(inRun(0, 12))).toContain("ВОЛНА 7");
  });

  it("молчит, пока кадр не показал живую тварь", () => {
    (globalThis as any).__plaque = null;
    const quiet = render(inRun(RUN_SPAWN_GAP, 7));
    expect(quiet).toContain("Волна ");
    expect(quiet).not.toContain("ВОЛНА");
  });

  it("на боссе подписывает плашку", () => {
    (globalThis as any).__plaque = 10;
    expect(render(inRun(RUN_SPAWN_GAP, 10, true))).toContain("ВОЛНА 10 · БОСС");
  });
});