import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RARITY } from "../game/data";
import type { PlayerCardData } from "../platform/vk";
import { CardBody } from "./PlayerCard";

// DOM-окружения в проекте нет, поэтому моки те же, что в ModerationUI.test:
// портал Overlay — насквозь, мост VK — заглушкой. CardBody ходит только по пропсам.
vi.mock("@vkontakte/vk-bridge", () => ({
  default: { send: vi.fn(async () => ({})), subscribe: vi.fn(), unsubscribe: vi.fn(), isWebView: () => false },
}));
vi.mock("../platform/vk", () => ({ useVk: () => ({}) }));
vi.mock("react-dom", () => ({
  createPortal: (children: unknown) => children,
  flushSync: (fn: () => void) => fn(),
}));

const htmlText = (html: string) => html.replace(/<[^>]+>/g, " ");
const buttonWith = (html: string, needle: string) =>
  (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(b => b.includes(needle));

const card = (over: Partial<PlayerCardData> = {}): PlayerCardData => ({
  uid: 77,
  name: "Марфа Платьева",
  avatar: "https://sun99.userapi.com/a.jpg",
  level: 42,
  classId: "mage",
  power: 5000,
  online: false,
  lastSeen: Date.now() - 10 * 60_000,
  guild: { name: "Пепел", tag: "PPL", role: "member" },
  mmr: 1450,
  wins: 30,
  losses: 12,
  gear: [
    { slot: "weapon", name: "Посох Безмолвия", rarity: 4, ilvl: 118, uniqueId: null },
    { slot: "armor", name: "Кираса Углей", rarity: 2, ilvl: 64, uniqueId: "ember_band" },
  ],
  isFriend: false,
  ...over,
});

const emptyCard = () =>
  renderToStaticMarkup(<CardBody card={card()} isSelf={false} onWrite={() => {}} onFriend={() => {}} />);

describe("анкета игрока", () => {
  it("показывает имя, уровень, класс, гильдию и арену", () => {
    const text = htmlText(emptyCard());
    expect(text).toContain("Марфа Платьева");
    expect(text).toContain("42");
    expect(text).toContain("Маг");
    expect(text).toContain("[PPL]");
    expect(text).toContain("Пепел");
    expect(text).toContain("1450 MMR");
    expect(text).toContain("был 10 мин назад");
  });

  it("слоты без вещи остаются в сетке: восемь клеток", () => {
    const html = emptyCard();
    expect(html).toContain("Шлем");
    expect(html).toContain("Амулет");
    expect(html).toContain("Перчатки");
    expect(html).toContain("Сапоги");
    // Два кольца — одна подпись на оба, но восемь ячеек сетки.
    expect(html).toContain("Кольцо");
    expect((html.match(/class="rounded-lg border p-1\.5/g) ?? [])).toHaveLength(8);
    const text = htmlText(html);
    expect(text).toContain("Посох Безмолвия");
    expect(text).toContain("Кираса Углей");
  });

  it("цвет предмета берётся из его редкости", () => {
    const html = emptyCard();
    expect(html).toContain(RARITY[4].color);
    expect(html).toContain(RARITY[2].color);
    expect(html).toContain("118");
    expect(html).toContain("64");
  });

  it("у себя нет кнопок «В друзья» и «Написать»", () => {
    const self = renderToStaticMarkup(<CardBody card={card()} isSelf onWrite={() => {}} onFriend={() => {}} />);
    expect(buttonWith(self, "ДРУЗ")).toBeUndefined();
    expect(buttonWith(self, "НАПИСАТЬ")).toBeUndefined();
    const other = emptyCard();
    expect(buttonWith(other, "ДРУЗЬЯ")).toBeDefined();
    expect(buttonWith(other, "НАПИСАТЬ")).toBeDefined();
  });

  it("друг показывает «В ДРУЗЬЯХ», а не пропадание кнопки", () => {
    const html = renderToStaticMarkup(<CardBody card={card({ isFriend: true })} isSelf={false} onWrite={() => {}} onFriend={() => {}} />);
    expect(buttonWith(html, "В ДРУЗЬЯХ")).toBeDefined();
  });

  it("в игре и без гильдии подписи честные", () => {
    const html = renderToStaticMarkup(<CardBody
      card={card({ online: true, lastSeen: 0, guild: null, classId: null })}
      isSelf={false} onWrite={() => {}} onFriend={() => {}} />);
    const text = htmlText(html);
    expect(text).toContain("в игре");
    expect(text).toContain("без гильдии");
    expect(text).not.toContain("был ");
  });
});
