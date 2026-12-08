import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CRAFT_GEM_DAILY_CAP, CRAFT_RECIPES, EXP_BLOOD_DAILY_CAP, EXPEDITION_MAX_TIER,
  FEATURE_NAMES, PORTAL_FOCUS_PAY, PORTAL_GEM_DAILY_CAP, PORTAL_MAX_DEPTH,
  PORTAL_RECORD_GEMS, RUN_WAVES, ZONES,
} from "./data";
import { getStats, migrateState, newGame, portalFocusDepth, reducer, runStats, todayStr } from "./logic";
import type { GameState } from "./types";
import { useGame } from "./useGame";
import { CraftSeg } from "../ui/CraftScreen";
import { RunScreen } from "../ui/RunScreen";

vi.mock("./useGame", () => ({ useGame: vi.fn() }));
vi.mock("../ui/AdButton", () => ({ AdButton: () => null }));
vi.mock("../ui/art", () => ({ HeroArt: () => null, MonsterArt: () => null }));
vi.mock("../ui/BattleStage", () => ({ BattleStage: () => null }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
  vi.spyOn(Math, "random").mockReturnValue(0.5);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function state(): GameState {
  const s = newGame();
  s.modal = null;
  s.hero.level = 24;
  s.activity.lastClaimDate = todayStr();
  s.campaign.opened = Object.keys(FEATURE_NAMES);
  s.resources = { ...s.resources, gem: 1000, crystal: 1000 };
  s.portalDepth = PORTAL_MAX_DEPTH;
  s.portalCleared = PORTAL_MAX_DEPTH;
  return s;
}

function readyRun(s: GameState, kind: "exp" | "portal", depth: number, wave = RUN_WAVES): GameState {
  const rs = runStats(s);
  return {
    ...s, modal: null,
    run: {
      ...s.run, active: true, kind, depth, wave, bosses: 3, heroT: 1, enemyT: 0, spawnT: 0,
      cds: { fireball: 100, frost: 100, meteor: 100 }, vulnPct: 0, vulnT: 0, hp: rs.maxHp, maxHp: rs.maxHp, goldEarned: 0,
      enemy: { key: "slime", name: "Тварь", hp: 1, maxHp: 1, dmg: 1, as: 1, boss: kind === "exp", gold: 0, xp: 0 },
    },
  };
}
const clear = (s: GameState, depth: number) => reducer(readyRun(s, "portal", depth), { type: "TICK", dt: 0.1 });
const craft = (s: GameState) => reducer(s, { type: "CRAFT", id: "c_gem" });
const focusPaid = (s: GameState) => s.modal?.t === "runover" ? s.modal.focus ?? 0 : 0;
const recordPaid = (s: GameState) => s.modal?.t === "runover" ? s.modal.record ?? 0 : 0;

function bindUi(s: GameState) {
  vi.mocked(useGame).mockReturnValue({
    s, d: vi.fn(), stats: getStats(s), cloudBooted: true, cloudUnreachable: false,
    playOffline: vi.fn(), enhanceSkill: vi.fn(async () => {}), enhancementPending: false,
    enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
  });
}
const text = (html: string) => html.replace(/<[^>]+>/g, "");

describe("суточный бюджет конвертации", () => {
  it("выдаёт ровно 50 кристаллов и не списывает ресурсы за лишний крафт", () => {
    const initial = state();
    let s = initial;
    for (let i = 0; i < 10; i++) s = craft(s);
    expect(s.hero.gems - initial.hero.gems).toBe(CRAFT_GEM_DAILY_CAP);
    expect(s.daily.craftGems).toBe(50);
    expect(initial.daily.craftGems).toBeUndefined();
    expect(s.resources.gem).toBe(900);
    expect(s.resources.crystal).toBe(900);
    const blocked = craft(s);
    expect(blocked.hero).toEqual(s.hero);
    expect(blocked.resources).toEqual(s.resources);
    expect(blocked.daily.craftGems).toBe(50);
  });

  it("отклоняет целый рецепт, если остатка недостаточно для полной выплаты", () => {
    const s = state();
    s.daily.craftGems = 46;
    const out = craft(s);
    expect(out.hero.gems).toBe(s.hero.gems);
    expect(out.resources).toEqual(s.resources);
    expect(out.daily.craftGems).toBe(46);
  });

  it("не расходует бюджет при нехватке ресурсов и не ограничивает другие рецепты", () => {
    const s = state();
    s.resources.crystal = 0;
    expect(craft(s)).toBe(s);
    expect(s.daily.craftGems).toBeUndefined();
    s.daily.craftGems = 50;
    const recipe = CRAFT_RECIPES.find(r => r.result.kind === "gold")!;
    for (const mat of recipe.mats) s.resources[mat.type] = mat.amount;
    const out = reducer(s, { type: "CRAFT", id: recipe.id });
    expect(out.hero.gold - s.hero.gold).toBe(recipe.result.value);
    expect(out.daily.craftGems).toBe(50);
  });

  it("обновляет день до крафта без ожидания TICK и не сбрасывает выплату повторно", () => {
    const s = state();
    s.daily = { ...s.daily, craftGems: 50, expBlood: 6, portalGems: 400 };
    vi.setSystemTime(new Date("2026-12-07T00:00:01Z"));
    const out = craft(s);
    expect(out.daily.date).toBe(todayStr());
    expect(out.daily.craftGems).toBe(5);
    expect(out.hero.gems - s.hero.gems).toBe(5);
    expect(out.daily.expBlood || 0).toBe(0);
    expect(out.daily.portalGems || 0).toBe(0);
    expect(reducer(out, { type: "TICK", dt: 0 }).daily.craftGems).toBe(5);
  });
});

describe("суточный бюджет крови Экспедиции", () => {
  it("делит шесть капель между всеми этапами и сохраняет прочую добычу", () => {
    vi.mocked(Math.random).mockReturnValue(0.01);
    let s = state();
    const blood = s.blood;
    const total = s.totals.blood;
    for (let tier = 1; tier <= EXPEDITION_MAX_TIER; tier++) {
      const before = s.blood;
      s = reducer(readyRun(s, "exp", tier, 5), { type: "TICK", dt: 0.1 });
      expect(s.blood - before).toBe(tier <= EXP_BLOOD_DAILY_CAP ? 1 : 0);
      expect(s.run.wave).toBe(6);
    }
    expect(s.blood - blood).toBe(EXP_BLOOD_DAILY_CAP);
    expect(s.totals.blood - total).toBe(EXP_BLOOD_DAILY_CAP);
    expect(s.daily.expBlood).toBe(EXP_BLOOD_DAILY_CAP);
    const resources = s.daily.resources;
    const out = reducer(readyRun(s, "exp", 1), { type: "TICK", dt: 0.1 });
    expect(out.blood).toBe(s.blood);
    expect(out.daily.resources).toBeGreaterThan(resources);
    expect(out.daily.expRuns).toBe(1);
  });

  it("считает только выпавшую кровь", () => {
    const out = reducer(readyRun(state(), "exp", 1, 5), { type: "TICK", dt: 0.1 });
    expect(out.daily.expBlood || 0).toBe(0);
    expect(out.blood).toBe(0);
  });

  it("возвращает бюджет на следующую дату даже при ручном добивании до TICK", () => {
    vi.mocked(Math.random).mockReturnValue(0.01);
    const s = readyRun(state(), "exp", 1, 5);
    s.run.cds.fireball = 0;
    s.daily.expBlood = 6;
    vi.setSystemTime(new Date("2026-12-07T00:00:01Z"));
    const out = reducer(s, { type: "RUN_CAST", id: "fireball" });
    expect(out.daily.date).toBe(todayStr());
    expect(out.daily.expBlood).toBe(1);
    expect(out.blood - s.blood).toBe(1);
    expect(out.daily.resources).toBeGreaterThan(0);
  });
});

describe("суточный бюджет повторяемых кристаллов Портала", () => {
  it("ограничивает сумму дистанции и фокуса, показывая фактически выплаченный фокус", () => {
    const s = state();
    const depth = portalFocusDepth(s.portalDepth, todayStr());
    const base = 12 + depth * 3;
    s.daily.portalGems = PORTAL_GEM_DAILY_CAP - base - 2;
    const out = clear(s, depth);
    expect(out.hero.gems - s.hero.gems).toBe(base + 2);
    expect(out.daily.portalGems).toBe(PORTAL_GEM_DAILY_CAP);
    expect(focusPaid(out)).toBe(2);
    expect(out.daily.portalFocusDate).toBe(todayStr());
    const again = clear(out, depth);
    expect(again.hero.gems).toBe(out.hero.gems);
    expect(focusPaid(again)).toBe(0);
  });

  it.each([0, 2])("не снимает фокус без выплаты надбавки (остаток %i)", remaining => {
    const s = state();
    s.daily.portalGems = PORTAL_GEM_DAILY_CAP - remaining;
    const depth = portalFocusDepth(s.portalDepth, todayStr());
    const out = clear(s, depth);
    expect(out.hero.gems - s.hero.gems).toBe(remaining);
    expect(out.daily.portalGems).toBe(PORTAL_GEM_DAILY_CAP);
    expect(out.daily.portalFocusDate).toBeUndefined();
    expect(focusPaid(out)).toBe(0);
    expect(out.inv.length).toBeGreaterThan(s.inv.length);
  });

  it("суммирует повторные выплаты до 400 без фокуса и не переполняется", () => {
    const initial = state();
    initial.daily.portalFocusDate = todayStr();
    let s = initial;
    for (let i = 0; i < 30; i++) s = clear(s, 1);
    expect(s.hero.gems - initial.hero.gems).toBe(PORTAL_GEM_DAILY_CAP);
    expect(s.daily.portalGems).toBe(PORTAL_GEM_DAILY_CAP);
  });

  it.each(["retreat", "death"] as const)("соблюдает остаток бюджета при %s", outcome => {
    const s = state();
    s.daily.portalGems = 399;
    const ready = readyRun(s, "portal", 1, 10);
    let out: GameState;
    if (outcome === "retreat") out = reducer(ready, { type: "ABANDON_RUN" });
    else {
      ready.run.hp = 1;
      ready.run.heroT = 0;
      ready.run.enemyT = 1;
      ready.run.enemy = { ...ready.run.enemy!, hp: 1e9, maxHp: 1e9, dmg: 1e9 };
      out = reducer(ready, { type: "TICK", dt: 0.1 });
    }
    expect(out.run.active).toBe(false);
    expect(out.hero.gems - s.hero.gems).toBe(1);
    expect(out.daily.portalGems).toBe(400);
  });

  it.each([0, PORTAL_GEM_DAILY_CAP])("не включает разовое первопрохождение в бюджет (израсходовано %i)", used => {
    const s = state();
    s.portalDepth = 1;
    s.portalCleared = 0;
    s.daily.portalGems = used;
    s.daily.portalFocusDate = todayStr();
    const out = clear(s, 1);
    const repeatable = used === 0 ? 15 : 0;
    expect(out.hero.gems - s.hero.gems).toBe(PORTAL_RECORD_GEMS + repeatable);
    expect(recordPaid(out)).toBe(PORTAL_RECORD_GEMS);
    expect(out.daily.portalGems).toBe(used + repeatable);
    const again = clear(out, 1);
    expect(recordPaid(again)).toBe(0);
    expect(again.hero.gems - out.hero.gems).toBe(repeatable);
  });

  it("обновляет дату и фокус при отступлении до первого TICK нового дня", () => {
    const s = state();
    s.daily = { ...s.daily, portalGems: 400, portalFocusDate: todayStr() };
    vi.setSystemTime(new Date("2026-12-07T00:00:01Z"));
    const depth = portalFocusDepth(s.portalDepth, todayStr());
    const out = reducer(readyRun(s, "portal", depth, 10), { type: "ABANDON_RUN" });
    expect(out.daily.date).toBe(todayStr());
    expect(out.daily.portalGems).toBeGreaterThan(0);
    expect(out.daily.portalGems).toBe(out.hero.gems - s.hero.gems);
    expect(out.daily.portalFocusDate).toBe(todayStr());
    expect(focusPaid(out)).toBe(out.daily.portalGems! / PORTAL_FOCUS_PAY);
    expect(reducer(out, { type: "TICK", dt: 0 }).daily.portalGems).toBe(out.daily.portalGems);
  });
});

describe("сохранение и нормализация дневных бюджетов", () => {
  it("престиж и загрузка сохраняют все три бюджета", () => {
    const s = state();
    s.zones = ZONES.length;
    s.daily = { ...s.daily, craftGems: 50, expBlood: 6, portalGems: 400 };
    const out = reducer(s, { type: "PRESTIGE_DO" });
    expect(out.prestige.count).toBe(s.prestige.count + 1);
    const restored = migrateState(JSON.parse(JSON.stringify(out)));
    for (const result of [out, restored]) {
      expect(result.daily).toMatchObject({ craftGems: 50, expBlood: 6, portalGems: 400 });
      expect(craft(result).hero.gems).toBe(result.hero.gems);
    }
  });

  it.each([
    [undefined, 0], [-10, 0], [NaN, 0], [Infinity, 0], [2.4, 2], [1e9, "cap"],
  ] as const)("нормализует счётчики %s", (value, expected) => {
    const s = state();
    s.daily = { ...s.daily, craftGems: value, expBlood: value, portalGems: value };
    const out = reducer(s, { type: "HYDRATE_STATE", state: s });
    expect(out.daily.craftGems).toBe(expected === "cap" ? CRAFT_GEM_DAILY_CAP : expected);
    expect(out.daily.expBlood).toBe(expected === "cap" ? EXP_BLOOD_DAILY_CAP : expected);
    expect(out.daily.portalGems).toBe(expected === "cap" ? PORTAL_GEM_DAILY_CAP : expected);
  });

  it("штатный дневной TICK сбрасывает все бюджеты", () => {
    const s = state();
    s.daily = { ...s.daily, craftGems: 50, expBlood: 6, portalGems: 400 };
    vi.setSystemTime(new Date("2026-12-07T00:00:01Z"));
    const out = reducer(s, { type: "TICK", dt: 0 });
    expect(out.daily.date).toBe(todayStr());
    for (const key of ["craftGems", "expBlood", "portalGems"] as const) expect(out.daily[key] || 0).toBe(0);
  });
});

describe("отображение бюджетов", () => {
  it.each([0, 46, 50])("оставляет кнопку конвертации видимой при расходе %i", used => {
    const s = state();
    s.daily.craftGems = used;
    bindUi(s);
    const html = renderToStaticMarkup(createElement(CraftSeg));
    expect(text(html)).toContain(`Конвертация: осталось ${50 - used}/50 кристаллов сегодня`);
    const cardButton = html.slice(html.indexOf("Кристальная крошка")).match(/<button\b[^>]*>[\s\S]*?<\/button>/)?.[0];
    expect(cardButton).toContain("Создать");
    expect(cardButton?.includes('disabled=""')).toBe(used > 45);
  });

  it.each(["start", "exp", "portal"] as const)("показывает дневной лимит на экране %s", screen => {
    const s = state();
    s.daily.expBlood = 6;
    s.daily.portalGems = 400;
    bindUi(screen === "start" ? s : readyRun(s, screen, 1));
    const html = text(renderToStaticMarkup(createElement(RunScreen)));
    if (screen !== "portal") expect(html).toContain("Кровь Экспедиции: 6/6 сегодня");
    if (screen !== "exp") expect(html).toContain("Кристаллы за дистанцию и фокус: 400/400 сегодня · первопрохождение вне лимита");
  });

  it("не показывает вчерашний расход и разрешает конвертацию на новой дате", () => {
    const s = state();
    s.daily = { ...s.daily, craftGems: 50, expBlood: 6, portalGems: 400 };
    vi.setSystemTime(new Date("2026-12-07T00:00:01Z"));
    bindUi(s);
    const html = renderToStaticMarkup(createElement(CraftSeg));
    expect(text(html)).toContain("Конвертация: осталось 50/50 кристаллов сегодня");
    const button = html.slice(html.indexOf("Кристальная крошка")).match(/<button\b[^>]*>[\s\S]*?<\/button>/)?.[0];
    expect(button).toBeDefined();
    expect(button).not.toContain('disabled=""');
    const run = text(renderToStaticMarkup(createElement(RunScreen)));
    expect(run).toContain("Кровь Экспедиции: 0/6 сегодня");
    expect(run).toContain("Кристаллы за дистанцию и фокус: 0/400 сегодня");
  });
});
