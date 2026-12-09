import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GEAR_VERSION, UNIQUE_ITEMS, itemStatRange, lootTier } from "../game/equipment";
import { getStats, newGame } from "../game/logic";
import { useGame } from "../game/useGame";
import type { GameState, Item } from "../game/types";
import { ItemDetails, ItemRow } from "./bits";
import { HeroTab, InventoryTab } from "./HeroScreens";
import { RunScreen } from "./RunScreen";

vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
vi.mock("./AdButton", () => ({ AdButton: () => null }));
vi.mock("./art", () => ({ HeroArt: () => null, MonsterArt: () => null }));
vi.mock("./BattleStage", () => ({ BattleStage: () => null }));

let state: GameState;
const fixture = (overrides: Partial<Item> = {}): Item => ({
  uid: 901, base: "armor", name: "Пробный доспех", rarity: 2, ilvl: 125,
  stats: { armor: 85, resist: 5, armorPen: 3, magicPen: 2 }, sell: 100,
  abyss: true, lootDepth: 6, gearVersion: GEAR_VERSION, ...overrides,
});
const htmlText = (html: string) => html.replace(/<[^>]+>/g, "");
const numberText = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });

function bindState() {
  vi.mocked(useGame).mockReturnValue({
    s: state, stats: getStats(state), d: vi.fn(),
    cloudBooted: true, cloudUnreachable: false, playOffline: vi.fn(),
    enhanceSkill: vi.fn(async () => {}), enhancementPending: false,
    enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
  });
}

beforeEach(() => {
  state = newGame();
  state.modal = null;
  bindState();
});

describe("карточка экипировки", () => {
  it.each([1, 5, 6, 10, 11, 15, 16, 20])("показывает источник и диапазон для глубины %i", depth => {
    const item = fixture({ lootDepth: depth });
    const text = htmlText(renderToStaticMarkup(<ItemDetails it={item} />));
    const [lo, hi] = itemStatRange(item, "armor");
    expect(text).toContain(`Бездна · тир ${lootTier(depth)} · глубина ${depth}`);
    expect(text).toContain("+85");
    expect(text).toContain(`${numberText(lo)}–${numberText(hi)}`);
    expect(text).toContain("Сопротивление");
    expect(text).toContain("Пробивание брони");
    expect(text).toContain("Пробивание магии");
    expect(text).toContain("не бонус за комплект");
  });

  it.each(UNIQUE_ITEMS)("использует описание эффекта и цены: $name", def => {
    const text = htmlText(renderToStaticMarkup(<ItemDetails it={fixture({ base: def.base, uniqueId: def.id, name: def.name })} />));
    expect(text).toContain("УНИКАЛЬНЫЙ ЭФФЕКТ");
    expect(text).toContain(def.description);
  });

  it("отличает кампанию от Портала без выдуманной глубины", () => {
    const item = fixture({ abyss: undefined, lootDepth: undefined, ilvl: 40 });
    const text = htmlText(renderToStaticMarkup(<ItemDetails it={item} />));
    const [lo, hi] = itemStatRange(item, "armor");
    expect(text).toContain("Кампания · уровень добычи 40");
    expect(text).toContain(`${numberText(lo)}–${numberText(hi)}`);
    expect(text).not.toContain("Бездна · тир");
  });

  it("не приписывает старой вещи современные диапазоны", () => {
    const text = htmlText(renderToStaticMarkup(<ItemDetails it={fixture({ gearVersion: undefined, lootDepth: undefined })} />));
    expect(text).toContain("исходная глубина неизвестна");
    expect(text).toContain("исходные диапазоны не сохранены");
    expect(text).not.toContain("мин.–макс.");
  });

  it("оставляет список компактным и даёт кнопку подробностей", () => {
    const item = fixture({ uniqueId: "iron_covenant" });
    const html = renderToStaticMarkup(<ItemRow it={item} delta={-15} onInspect={() => {}} />);
    expect(html).toContain('aria-label="Подробнее: Пробный доспех"');
    expect(html).toContain("Уникальный");
    expect(html).not.toContain("УНИКАЛЬНЫЙ ЭФФЕКТ");
    expect(html).not.toContain("мин.–макс.");
    expect(html).not.toContain("+-15");
    expect(htmlText(html)).toContain("-15");
  });

  it("не показывает диапазоны и источник экипировки для инструмента", () => {
    const html = renderToStaticMarkup(<ItemDetails it={fixture({ isTool: true, stats: {} })} />);
    expect(html).toContain("Инструмент крафта");
    expect(html).not.toContain("мин.–макс.");
    expect(html).not.toContain("Бездна · тир");
    expect(html).not.toContain("Гнёзд");
  });
});

describe("экраны экипировки и Портала", () => {
  it("сохраняет действия рюкзака и добавляет просмотр свойств", () => {
    state.inv = [fixture()];
    bindState();
    const html = renderToStaticMarkup(<InventoryTab />);
    expect(html).toContain("Подробнее: Пробный доспех");
    expect(html).toContain("Надеть");
    expect(html).toContain("Хлам");
    expect(html).not.toContain("УНИКАЛЬНЫЙ ЭФФЕКТ");
  });

  it("показывает защиту и пробивание героя без бонуса происхождения", () => {
    state.equip.armor = fixture();
    bindState();
    const html = renderToStaticMarkup(<HeroTab />);
    expect(html).toContain("Сопротивление магии");
    expect(html).toContain("Пробивание брони");
    expect(html).toContain("Пробивание магии");
    expect(html).toContain("Уязвимость");
    expect(html).toContain("не более 60%");
    expect(html).not.toContain("Сет Бездны:");
  });

  it.each([false, true])("не скрывает вход при нехватке крови (Портал открыт: %s)", open => {
    state.blood = 0;
    state.portalDepth = 20;
    if (open) state.campaign.opened.push("portal");
    bindState();
    const html = renderToStaticMarkup(<RunScreen />);
    const entryButton = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)?.find(button => button.includes("ВОЙТИ В ПОРТАЛ 1"));
    expect(entryButton).toContain('disabled=""');
    expect(html).toContain("БЕЗДНА 20");
    expect(html).toContain("тир добычи 4");
    expect(html).toContain("не подстраиваются под героя");
    expect(html).not.toContain("Давление Бездны");
    expect(html).not.toContain("Сет держит глубину");
    expect(html).not.toContain("пояса за бой");
  });

  it("не обещает повторное первопрохождение после престижа", () => {
    state.campaign.opened.push("portal");
    state.portalDepth = 1;
    state.portalCleared = 20;
    bindState();
    const html = renderToStaticMarkup(<RunScreen />);
    expect(html).not.toContain("Первопрохождение Бездны 1 оплатит");
  });

  it.each(["magic", "physical"] as const)("показывает защиты и тип урона врага: %s", damageType => {
    state.run.active = true;
    state.run.kind = "portal";
    state.run.depth = 16;
    state.run.enemy = {
      key: "goblin", name: "Тестовый враг", hp: 100, maxHp: 100, dmg: 42, as: 1,
      boss: false, gold: 0, xp: 0, armor: 250, resist: 25, damageType,
    };
    bindState();
    const text = htmlText(renderToStaticMarkup(<RunScreen />));
    expect(text).toContain(damageType === "magic" ? "Магический урон: 42" : "Физический урон: 42");
    expect(text).toContain("Броня: 250");
    expect(text).toContain("Сопротивление: 25.0%");
    expect(text).toContain("Глубина 16 · тир добычи 4");
    expect(text).toContain("Сбежать из Портала");
    expect(text).not.toContain("давление");
  });
});
