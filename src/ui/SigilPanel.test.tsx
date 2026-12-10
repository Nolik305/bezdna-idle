import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ARCHETYPE_LABEL, DEFENCE_SIGILS, SIGIL_BY_TARGET, SWAP_SIGIL_STEPS, swapCost } from "../game/data";
import { GEAR_VERSION, itemStatRange, normalizeEquipment } from "../game/equipment";
import type { DefKey } from "../game/equipment";
import { fmt, getStats, mobLevel, newGame, raidTier, reducer, swapPreview, todayStr } from "../game/logic";
import { useGame } from "../game/useGame";
import type { GameState, Item, Slot } from "../game/types";
import { SigilPanel } from "./SigilPanel";

// Выбранный архетип живёт в useState панели, а DOM-окружения в проекте нет.
// Заглушка отдаёт наружу то же значение, что игрок получил бы тапом по плитке,
// поэтому нижний блок (цена, дельта сета, кнопка) проверяется статическим рендером.
let mockSel: DefKey | null = null;
vi.mock("react", async (importOriginal) => {
  const actual = await (importOriginal() as Promise<Record<string, unknown>>);
  return { ...actual, useState: () => [mockSel, () => {}] };
});
vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));

let state: GameState;
const htmlText = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const buttons = (html: string) => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
const lastButton = (html: string) => buttons(html)[buttons(html).length - 1] ?? "";
const pct = (v: number) => (v * 100).toFixed(0);

function armour(slot: Slot, key: DefKey, over: Partial<Item> = {}): Item {
  const src = { base: slot, ilvl: 1, lootDepth: 6, stats: { [key]: 1 } } as never;
  const stats: Record<string, number> = {};
  for (const k of [key, "defFlat", "defPct"]) {
    const [lo, hi] = itemStatRange(src, k as never);
    stats[k] = Math.round((lo + (hi - lo) * 0.6) * 10) / 10;
  }
  return normalizeEquipment({
    uid: 701, base: slot, name: "Пробный шлем", rarity: 3, ilvl: 1, lootDepth: 6,
    stats, sell: 1, gearVersion: GEAR_VERSION, ...over,
  } as Item);
}

function world(over: Partial<GameState> = {}): GameState {
  const fresh = reducer(newGame(), { type: "CHOOSE_CLASS", classId: "mage", name: "Проба" });
  return {
    ...fresh,
    modal: null,
    activity: { ...fresh.activity, lastClaimDate: todayStr() },
    campaign: { ...fresh.campaign, opened: [...fresh.campaign.opened, "craft"] },
    hero: { ...fresh.hero, level: 40, gold: 4_000_000 },
    resources: { ...fresh.resources, sigil_iron: 4, sigil_wind: 4, sigil_oath: 4, leather: 600, crystal: 600, darkmatter: 600 },
    ...over,
  };
}

const level = (s: GameState) => s.battle.enemy?.lvl ?? mobLevel(s.battle.zone, s.battle.wave, raidTier(s));

function bind(s: GameState) {
  state = s;
  vi.mocked(useGame).mockReturnValue({
    s, stats: getStats(s), d: vi.fn(),
    cloudBooted: true, cloudUnreachable: false, playOffline: vi.fn(),
    enhanceSkill: vi.fn(async () => {}), enhancementPending: false,
    enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
  });
}

const render = (it: Item) => renderToStaticMarkup(<SigilPanel it={it} />);

beforeEach(() => {
  mockSel = null;
  bind(world());
});

describe("панель печатей архетипов", () => {
  it("показана на броне и скрыта на вещи без защиты", () => {
    const html = render(armour("helm", "armor"));
    expect(html).toContain("ПЕЧАТЬ АРХЕТИПОВ");
    expect(htmlText(html)).toContain("Переливается только защита");
    expect(htmlText(html)).toContain("главари Портала Бездны");
    // Оружие и инструмент архетипа не носят — панели там не место.
    const blade = normalizeEquipment({ uid: 702, base: "weapon", name: "Клинок", rarity: 3, ilvl: 12, stats: { dmg: 10 }, sell: 1 } as Item);
    expect(render(blade)).toBe("");
    expect(render({ ...blade, isTool: true, name: "Инструмент" })).toBe("");
  });

  it("текущий архетип заглушён, остальные два зовут на число сета, а не вещи", () => {
    const item = armour("helm", "armor");
    const lvl = level(state);
    const html = render(item);
    const tiles = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
    expect(tiles).toHaveLength(3);
    const now = tiles.find(t => t.includes("сейчас"))!;
    expect(now).toContain('disabled=""');
    expect(htmlText(now)).toContain(`сейчас · ${pct(swapPreview(state, item, "armor", lvl).before)}%`);
    for (const key of ["dodge", "block"] as DefKey[]) {
      const { before, after } = swapPreview(state, item, key, lvl);
      const tile = tiles.find(t => t.includes(ARCHETYPE_LABEL[key]))!;
      expect(htmlText(tile)).toContain(`${pct(before)}% → ${pct(after)}%`);
      // Разрыв «один предмет против твари» здесь был бы в разы больше — следим,
      // что в тайтле живёт ровно та же сет-дельта, что и на плитке.
      const need = swapCost(item, key).sigil.amount;
      expect(tile).toContain(`Перелить в ${ARCHETYPE_LABEL[key]} · нужно ${need}× ${SIGIL_BY_TARGET[key].name}`);
      expect(tile).toContain(`сет ${pct(before)}% → ${pct(after)}%`);
    }
  });

  it("без выбора молчит о цене, но кнопка не исчезает: запертый крафт виден", () => {
    bind(world({ campaign: { ...state.campaign, opened: [] } }));
    const html = render(armour("helm", "armor"));
    expect(html).toContain("ПЕЧАТЬ АРХЕТИПОВ");
    expect(htmlText(html)).toContain("Выберите, во что переливать защиту");
    expect(html).not.toContain("btn-gold");
  });

  it("выбор называет цену и дельту сета, а кнопка считает снижение", () => {
    const item = armour("helm", "armor");
    mockSel = "block";
    const html = render(item);
    const cost = swapCost(item, "block");
    const lvl = level(state);
    const { before, after } = swapPreview(state, item, "block", lvl);
    const step = (after - before) * 100;
    const text = htmlText(html);
    expect(text).toContain(`${cost.sigil.amount}`);
    expect(text).toContain(`💰`);
    expect(text).toContain(`снижение сетом ${pct(before)}% → ${pct(after)}% (${step >= 0 ? "+" : ""}${step.toFixed(1)} п.п.)`);
    const button = lastButton(html);
    expect(button).not.toContain('disabled=""');
    expect(htmlText(button)).toContain(`Перелить в ${ARCHETYPE_LABEL.block}`);
  });

  it("дефицит не прячет кнопку, а называет её глушителем", () => {
    const item = armour("helm", "armor");
    mockSel = "block";
    bind(world({ resources: { ...state.resources, sigil_oath: 0 } }));
    const missing = render(item);
    const button = lastButton(missing);
    expect(button).toContain('disabled=""');
    expect(htmlText(button)).toContain(`Нет: 1× ${SIGIL_BY_TARGET.block.name}`);

    // Печать уже в руках, кончилось только золото — дефицит называется тот,
    // который игрок реально увидит первым в списке нехватки.
    bind(world({ hero: { ...state.hero, gold: 0 } }));
    const broke = render(item);
    const brokeButton = lastButton(broke);
    expect(brokeButton).toContain('disabled=""');
    expect(htmlText(brokeButton)).toContain(`Нет: ${fmt(swapCost(item, "block").gold)} золота`);
    expect(broke).toContain("btn-gold");
  });

  it("счётчик смен обещает следующую цену и держит уникалку вне игры", () => {
    const worn = armour("helm", "armor", { swaps: 1 });
    const html = render(worn);
    expect(htmlText(html)).toContain(`смен: 1 · далее ${SWAP_SIGIL_STEPS[1]}× печать`);
    expect(DEFENCE_SIGILS.length).toBe(3);

    bind(world());
    mockSel = "block";
    const uniqueHtml = render(armour("armor", "armor", { uniqueId: "iron_covenant", name: "Железный завет" }));
    const unique = htmlText(uniqueHtml);
    expect(unique).toContain("Уникальная вещь держит свой архетип");
    expect(unique).not.toContain("снижение сетом");
    expect(uniqueHtml).not.toContain("btn-gold");
  });
});
