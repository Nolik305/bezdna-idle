import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ITEM_PLUS_MAX, SHOP, SHOP_CARDS, SHOP_ROTATION_MS, itemPlusGold, itemPlusSparks, shopRefreshCost,
} from "../game/data";
import { currentShopOffers, fmt, getStats, newGame, reducer } from "../game/logic";
import { useGame } from "../game/useGame";
import { ItemPopup } from "./HeroScreens";
import { ItemRow } from "./bits";
import { MoreScreen } from "./MoreScreen";
import type { GameState, Item } from "../game/types";

vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
// Портал всплывающей карточки просит document.body, а DOM-окружения в проекте нет:
// в статическом рендере пусть просто отдаёт своё содержимое.
vi.mock("react-dom", () => ({
  createPortal: (children: unknown) => children,
  flushSync: (fn: () => void) => fn(),
}));
// Мишень портала вычисляется до вызова createPortal, поэтому без неё падает и мок.
(globalThis as unknown as { document: unknown }).document = { body: {} };
vi.mock("../platform/vk", () => ({ useVk: () => ({ isAdmin: false }), API_URL: "", DEV_VK_ID: 1 }));
vi.mock("./art", () => ({ HeroArt: () => null, MonsterArt: () => null }));
vi.mock("./BattleStage", () => ({ BattleStage: () => null }));
vi.mock("./AdButton", () => ({
  AdButton: ({ kind, label, disabled }: { kind: string; label?: string; disabled?: boolean }) => (
    <button data-kind={kind} disabled={disabled}>{label}</button>
  ),
}));

// В DOM-тестах нет браузера: проверяем статическую разметку и то, какие кнопки
// экран отдаёт задизейбленными — ровно их пользователь видит неактивными.
const NOW = Math.floor(Date.now() / SHOP_ROTATION_MS) * SHOP_ROTATION_MS + 60_000;
const htmlText = (html: string) => html.replace(/<[^>]+>/g, "");
const buttonWith = (html: string, needle: string) =>
  (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(b => b.includes(needle));

let state: GameState;

function bind() {
  vi.mocked(useGame).mockReturnValue({
    s: state, stats: getStats(state), d: vi.fn(),
    cloudBooted: true, cloudUnreachable: false, playOffline: vi.fn(),
    enhanceSkill: vi.fn(async () => {}), enhancementPending: false,
    enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
  });
}

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  const fresh = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Тест" });
  state = { ...fresh, hero: { ...fresh.hero, gold: 5_000_000, gems: 5_000 } };
  bind();
});

afterEach(() => vi.restoreAllMocks());

describe("экран лавки: витрина", () => {
  it("каждая карточка названа и оценена, ротация подписана", () => {
    const view = currentShopOffers(state, NOW);
    expect(view.offers).toHaveLength(SHOP_CARDS);
    const text = htmlText(renderToStaticMarkup(<MoreScreen initialSeg="shop" />));
    for (const offer of view.offers) {
      expect(text, offer.name).toContain(offer.name);
      expect(text, offer.name).toContain(fmt(offer.cost));
    }
    expect(text).toContain("ВИТРИНА");
    expect(text).toContain("смена через");
    expect(text).toContain("ПОСТОЯННЫЕ ТОВАРЫ");
    expect(text).toContain("Искр Пустоты: 0");
    expect(text).toContain("Обновить за " + shopRefreshCost(0));
  });

  it("постоянный ассортимент остался, а ящик с шмотом из него ушёл", () => {
    const text = htmlText(renderToStaticMarkup(<MoreScreen initialSeg="shop" />));
    for (const def of SHOP) expect(text, def.name).toContain(def.name);
    expect(text).not.toContain("Сундук");
  });

  it("купленная карточка гаснет и не зовёт купить её снова", () => {
    const offer = currentShopOffers(state, NOW).offers[0]!;
    state = { ...state, shop: { ...state.shop!, bought: [offer.id] } };
    bind();
    const html = renderToStaticMarkup(<MoreScreen initialSeg="shop" />);
    const btn = buttonWith(html, `Уже куплено: ${offer.name}`);
    expect(btn).toBeTruthy();
    expect(btn).toContain('disabled=""');
    expect(htmlText(html)).toContain("Куплено");
  });

  it("кнопка обновления глуха без кристаллов, ролик доступен всегда", () => {
    state = { ...state, hero: { ...state.hero, gems: shopRefreshCost(0) - 1 } };
    bind();
    let html = renderToStaticMarkup(<MoreScreen initialSeg="shop" />);
    expect(buttonWith(html, "Обновить за")).toContain('disabled=""');
    state = { ...state, hero: { ...state.hero, gems: shopRefreshCost(0) } };
    bind();
    html = renderToStaticMarkup(<MoreScreen initialSeg="shop" />);
    expect(buttonWith(html, "Обновить за")).not.toContain('disabled=""');
    expect(html).toContain('data-kind="shop_refresh"');
    expect(html).toContain('data-kind="spark"');
  });

  it("шмотка Бездны показывается по своей цене и глушится бедному", () => {
    let found: { name: string; cost: number } | null = null;
    for (let salt = 1; salt < 60 && !found; salt++) {
      state = { ...state, shop: { ...state.shop!, salt } };
      bind();
      const html = renderToStaticMarkup(<MoreScreen initialSeg="shop" />);
      const offer = currentShopOffers(state, NOW).offers.find(o => o.kind === "abyss");
      if (!offer) continue;
      expect(htmlText(html)).toContain(offer.name);
      expect(buttonWith(html, `Купить: ${offer.name}`)).not.toContain('disabled=""');
      found = { name: offer.name, cost: offer.cost };
    }
    expect(found, "за 60 соли ни одной карточки Бездны — витрина сломалась").toBeTruthy();
    state = { ...state, hero: { ...state.hero, gems: found!.cost - 1 } };
    bind();
    expect(buttonWith(renderToStaticMarkup(<MoreScreen initialSeg="shop" />), `Купить: ${found!.name}`)).toContain('disabled=""');
  });
});

describe("карточка предмета: точка", () => {
  const gear = (over: Partial<Item> = {}): Item => ({
    uid: 501, base: "armor", name: "Пустотная мантия", rarity: 2, ilvl: 40,
    stats: { hp: 120 }, sell: 30, ...over,
  });

  it("показывает прогресс точки и цену следующего шага", () => {
    state = { ...state, resources: { ...state.resources, voidspark: 20 } };
    bind();
    const text = htmlText(renderToStaticMarkup(<ItemPopup it={gear()} onClose={() => {}} />));
    expect(text).toContain("ТОЧКА ПРЕДМЕТА");
    expect(text).toContain(`+0 / +${ITEM_PLUS_MAX}`);
    expect(text).toContain(`✨ ${itemPlusSparks(0)}`);
    expect(text).toContain(fmt(itemPlusGold(0)));
    expect(text).toContain("(20)");
  });

  it("без искр кнопка задизейблена, а не исчезает", () => {
    bind();
    const html = renderToStaticMarkup(<ItemPopup it={gear()} onClose={() => {}} />);
    const btn = buttonWith(html, `✨ ${itemPlusSparks(0)}`);
    expect(btn).toBeTruthy();
    expect(btn).toContain('disabled=""');
  });

  it("на потолке точки цены нет", () => {
    state = { ...state, resources: { ...state.resources, voidspark: 500 } };
    bind();
    const text = htmlText(renderToStaticMarkup(<ItemPopup it={gear({ plus: ITEM_PLUS_MAX })} onClose={() => {}} />));
    expect(text).toContain(`+${ITEM_PLUS_MAX} / +${ITEM_PLUS_MAX}`);
    expect(text).toContain("Предмет на максимальной точке");
    expect(text).not.toContain("✨ ");
  });

  it("инструмент точку не качает", () => {
    bind();
    const text = htmlText(renderToStaticMarkup(<ItemPopup it={gear({ isTool: true })} onClose={() => {}} />));
    expect(text).not.toContain("ТОЧКА ПРЕДМЕТА");
  });

  it("строка рюкзака несёт бейдж точки", () => {
    expect(renderToStaticMarkup(<ItemRow it={gear({ plus: 3 })} />)).toContain("+3</span>");
    expect(renderToStaticMarkup(<ItemRow it={gear()} />)).not.toContain("+0</span>");
  });
});
