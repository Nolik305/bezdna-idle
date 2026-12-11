import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { feedRows } from "./ChatPanel";
import { MailPanel } from "./MailPanel";
import type { ChatMessage, DmThread } from "../platform/vk";

// ЛС живут внутри чата, поэтому тест проверяет склейку ленты и то, что у почты
// больше нет собственного окна поверх сцены.
vi.mock("@vkontakte/vk-bridge", () => ({
  default: { send: vi.fn(async () => ({})), subscribe: vi.fn(), unsubscribe: vi.fn(), isWebView: () => false },
}));
vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
vi.mock("react-dom", () => ({
  createPortal: (children: unknown) => children,
  flushSync: (fn: () => void) => fn(),
}));
(globalThis as unknown as { document: unknown }).document = { body: {} };
const vkMock = vi.hoisted(() => ({
  inVk: true, launchParams: {}, canModerate: false, cloudStatus: "ok",
  dmMessages: async () => [], dmSend: async () => ({ ok: false }),
  dmDelete: async () => true, dmDeleteDialog: async () => true,
  gameFriends: async () => [], reportMessage: async () => ({ ok: true }),
}));
vi.mock("../platform/vk", () => ({ useVk: () => vkMock, API_URL: "", DEV_VK_ID: 0 }));

const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: 1, userId: 10, userName: "Игрок", text: "привет", ts: 1000, me: false, admin: false, ...over,
});
const thread = (over: Partial<DmThread>): DmThread => ({
  peerId: 77, name: "Марфа", avatar: null, lastText: "глянь мой билд", lastTs: 1500, lastFromMe: false, unread: 1, ...over,
});

describe("личная переписка внутри общего чата", () => {
  it("весточка встаёт в ленту по времени, между сообщениями чата", () => {
    const rows = feedRows([msg({ id: 1, ts: 1000 }), msg({ id: 2, ts: 2000 })], [thread({ lastTs: 1500 })], new Map());
    expect(rows.map(r => r.kind)).toEqual(["chat", "dm", "chat"]);
  });

  it("открытый диалог перестаёт звать, но позовёт на следующее сообщение", () => {
    const t = thread({ lastTs: 1500 });
    const seen = new Map<number, number>([[t.peerId, t.lastTs]]);
    expect(feedRows([], [t], seen)).toHaveLength(0);
    expect(feedRows([], [{ ...t, lastTs: 1600, unread: 2 }], seen)).toHaveLength(1);
  });

  it("своё сообщение и прочитанный диалог в ленте не появляются", () => {
    expect(feedRows([], [thread({ lastFromMe: true })], new Map())).toHaveLength(0);
    expect(feedRows([], [thread({ unread: 0 })], new Map())).toHaveLength(0);
    expect(feedRows([], null, new Map())).toHaveLength(0);
  });

  it("у почты нет второго окна: она отдаёт только список диалогов", () => {
    const html = renderToStaticMarkup(<MailPanel threads={[thread({})]} peer={null} onPeer={vi.fn()} />);
    expect(html).toContain("Марфа");
    expect(html).toContain("глянь мой билд");
    // Плавающая кнопка ✉️ с счётчиком мешала бою — её быть не должно.
    expect(html).not.toContain("✉");
    expect(html).not.toContain("fixed");
    expect(html).not.toContain("z-40");
  });

  it("новый диалог начинается с друзей, а не с ввода VK ID", () => {
    const html = renderToStaticMarkup(<MailPanel threads={[]} peer={null} onPeer={vi.fn()} />);
    expect(html).not.toContain("VK ID");
    expect(html).toContain("Написать другу");
    expect(html).toContain("сутки после прочтения");
  });

  it("собеседника узнают по имени: номеров в списке и в шапке нет", () => {
    const list = renderToStaticMarkup(<MailPanel threads={[thread({})]} peer={null} onPeer={vi.fn()} />);
    expect(list).not.toContain("(id 77)");
    const dialog = renderToStaticMarkup(
      <MailPanel threads={[thread({})]} peer={{ id: 77, name: "Марфа" }} onPeer={vi.fn()} />,
    );
    expect(dialog).not.toContain("id77");
  });

  it("диалог удаляется целиком и только после подтверждения", () => {
    const dialog = renderToStaticMarkup(
      <MailPanel threads={[thread({})]} peer={{ id: 77, name: "Марфа" }} onPeer={vi.fn()} />,
    );
    expect(dialog).toContain("Удалить диалог");
    // Первого нажатия мало: стёртая переписка не возвращается.
    expect(dialog).not.toContain("Точно удалить?");
  });
});
