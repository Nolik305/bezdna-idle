import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ConsentScreen, PRIVACY_URL, AGREEMENT_URL, readConsent, writeConsent } from "./ConsentScreen";
import { HelpSeg } from "./HelpScreen";
import { MsgRow } from "./bits";
import { MoreScreen } from "./MoreScreen";
import { ModerationPanel } from "./ModerationPanel";
import type { ChatMessage } from "../platform/vk";

// Мост трогаем только моком: в node нет window, а экран согласия зовёт
// VKWebAppClose по кнопке «НЕ ПРИНИМАЮ».
vi.mock("@vkontakte/vk-bridge", () => ({
  default: { send: vi.fn(async () => ({})), subscribe: vi.fn(), unsubscribe: vi.fn(), isWebView: () => false },
}));
vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
// Портал всплывающей карточки просит document.body, DOM-окружения в проекте нет.
vi.mock("react-dom", () => ({
  createPortal: (children: unknown) => children,
  flushSync: (fn: () => void) => fn(),
}));
(globalThis as unknown as { document: unknown }).document = { body: {} };
const vkMock = vi.hoisted(() => ({ isAdmin: false, isModerator: false, copyText: vi.fn(async () => true) }));
vi.mock("../platform/vk", () => ({
  useVk: () => vkMock,
  API_URL: "",
  DEV_VK_ID: 835693694,
}));
vi.mock("./art", () => ({ HeroArt: () => null, MonsterArt: () => null }));
vi.mock("./BattleStage", () => ({ BattleStage: () => null }));
vi.mock("./AdButton", () => ({
  AdButton: ({ kind, label, disabled }: { kind: string; label?: string; disabled?: boolean }) => (
    <button data-kind={kind} disabled={disabled}>{label}</button>
  ),
}));

const htmlText = (html: string) => html.replace(/<[^>]+>/g, "");
const buttonWith = (html: string, needle: string) =>
  (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(b => b.includes(needle));

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: 1, userId: 10, userName: "Игрок", text: "привет", ts: Date.now(), me: false, admin: false,
  ...over,
});

describe("экран согласия при входе", () => {
  it("без галочки войти нельзя", () => {
    const html = renderToStaticMarkup(<ConsentScreen onAccept={vi.fn()} />);
    expect(buttonWith(html, "ВОЙТИ В БЕЗДНУ")).toContain('disabled=""');
    expect(htmlText(html)).toContain("НЕ ПРИНИМАЮ");
  });

  it("названы данные, цели сбора и сроки модерации", () => {
    const text = htmlText(renderToStaticMarkup(<ConsentScreen onAccept={vi.fn()} />));
    expect(text).toContain("ЧТО МЫ БЕРЁМ И ЗАЧЕМ");
    expect(text).toContain("НЕПРИЕМЛЕМЫЙ КОНТЕНТ");
    expect(text).toContain("48 часов");
    expect(text).toContain("7 дней");
  });

  it("документы VK и страница поддержки открываются ссылкой, а не картинкой", () => {
    const html = renderToStaticMarkup(<ConsentScreen onAccept={vi.fn()} />);
    expect(html).toContain(`href="${AGREEMENT_URL}"`);
    expect(html).toContain(`href="${PRIVACY_URL}"`);
    expect(html).toContain('href="https://vk.com/id835693694"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("принятое условие запоминается, а без localStorage считается непринятым", () => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(readConsent()).toBe(0);
    const ts = writeConsent();
    expect(ts).toBeGreaterThan(0);
    expect(readConsent()).toBe(ts);
  });
});

describe("строка сообщения: жалоба и удаление", () => {
  const noop = () => {};

  it("на чужое сообщение есть ⚑", () => {
    const html = renderToStaticMarkup(<MsgRow m={msg({})} isAdmin={false} reported={false} onRemove={noop} onReport={noop} />);
    expect(buttonWith(html, "⚑")).toBeDefined();
    expect(buttonWith(html, "⚑")).not.toContain('disabled=""');
    // Своё чужой не удалит — кнопки ✕ нет.
    expect(buttonWith(html, "✕")).toBeUndefined();
  });

  it("на своё сообщение ⚑ не нужна, а ✕ есть", () => {
    const html = renderToStaticMarkup(<MsgRow m={msg({ me: true })} isAdmin={false} reported={false} onRemove={noop} onReport={noop} />);
    expect(buttonWith(html, "⚑")).toBeUndefined();
    expect(buttonWith(html, "✕")).toBeDefined();
  });

  it("отправленную жалобу повторить нельзя — кнопка задизейблена", () => {
    const html = renderToStaticMarkup(<MsgRow m={msg({})} isAdmin={false} reported onRemove={noop} onReport={noop} />);
    expect(buttonWith(html, "⚑")).toContain('disabled=""');
  });

  it("админ видит ✕ на чужом сообщении", () => {
    const html = renderToStaticMarkup(<MsgRow m={msg({})} isAdmin reported={false} onRemove={noop} onReport={noop} />);
    expect(buttonWith(html, "✕")).toBeDefined();
  });
});

describe("раздел «Помощь»", () => {
  const render = () => renderToStaticMarkup(<HelpSeg onBack={vi.fn()} />);

  it("есть канал поддержки и обещанный срок ответа", () => {
    const html = render();
    const text = htmlText(html);
    expect(text).toContain("ПОДДЕРЖКА");
    expect(text).toContain("7 дней");
    expect(html).toContain('href="https://vk.com/id835693694"');
    expect(text).toContain("Скопировать адрес страницы");
  });

  it("правила общения и порядок разбора жалоб описаны", () => {
    const text = htmlText(render());
    expect(text).toContain("ПРАВИЛА ОБЩЕНИЯ");
    expect(text).toContain("⚑");
    expect(text).toContain("48 часов");
  });

  it("ссылки на соглашение и политику повторяются, как на экране входа", () => {
    const html = render();
    expect(html).toContain(`href="${AGREEMENT_URL}"`);
    expect(html).toContain(`href="${PRIVACY_URL}"`);
  });

  it("удаление данных показано действием в игре, а не обещанием", () => {
    expect(htmlText(render())).toContain("Удалить персонажа");
  });
});

describe("раздел доступен из «Ещё»", () => {
  it("таб «Помощь» ведёт в раздел, а не в заглушку", () => {
    const html = renderToStaticMarkup(<MoreScreen initialSeg="help" />);
    const text = htmlText(html);
    expect(text).toContain("ПОМОЩЬ");
    expect(text).toContain("ЧАСТЫЕ ВОПРОСЫ");
    expect(text).toContain("ПОДДЕРЖКА");
  });
});

describe("модератор в чате", () => {
  const noop = () => {};

  it("у модератора значок 🛡, а имя открывает личный диалог", () => {
    const html = renderToStaticMarkup(<MsgRow m={msg({ mod: true })} isAdmin={false} reported={false} onRemove={noop} onReport={noop} onUser={noop} />);
    expect(htmlText(html)).toContain("🛡");
    expect(buttonWith(html, "Игрок")).toBeDefined();
  });
});

describe("блок модерации", () => {
  it("владельцу — ещё и модераторы, модератору — только жалобы и баны", () => {
    const owner = htmlText(renderToStaticMarkup(<ModerationPanel showModerators />));
    expect(owner).toContain("ЖАЛОБЫ ИГРОКОВ");
    expect(owner).toContain("БАНЫ В ЧАТЕ");
    expect(owner).toContain("МОДЕРАТОРЫ");
    const mod = htmlText(renderToStaticMarkup(<ModerationPanel />));
    expect(mod).toContain("ЖАЛОБЫ ИГРОКОВ");
    expect(mod).toContain("история");
    expect(mod).not.toContain("МОДЕРАТОРЫ");
  });

  it("в «Ещё» у модератора своя вкладка, у игрока её нет", () => {
    vkMock.isModerator = true;
    const mod = htmlText(renderToStaticMarkup(<MoreScreen initialSeg="mod" />));
    expect(mod).toContain("Модер");
    expect(mod).toContain("ЖАЛОБЫ ИГРОКОВ");
    vkMock.isModerator = false;
    expect(htmlText(renderToStaticMarkup(<MoreScreen initialSeg="help" />))).not.toContain("Модер");
  });
});

afterEach(() => {
  vkMock.isAdmin = false;
  vkMock.isModerator = false;
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
});
