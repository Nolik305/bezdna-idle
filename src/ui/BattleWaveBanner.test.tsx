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
vi.mock("./BattleStage", () => ({ BattleStage: ({ children }: { children?: ReactNode }) => createElement("div", null, children) }));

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

describe("граница волны на ферме", () => {
  it("показывает номер волны, пока новая тварь входит, и прячет её в бою", () => {
    expect(render(onFarm(FARM_SPAWN_GAP))).toContain("ВОЛНА 5");
    const fight = render(onFarm(0));
    expect(fight).toContain("Волна ");
    expect(fight).not.toContain("ВОЛНА 5");
  });

  it("на боссе подписывает плашку", () => {
    expect(render(onFarm(FARM_SPAWN_GAP, 10, true))).toContain("ВОЛНА 10 · БОСС");
  });
});
