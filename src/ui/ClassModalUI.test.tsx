import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Modals } from "./Modals";
import { useGame } from "../game/useGame";
import { newGame } from "../game/logic";

vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
vi.mock("../platform/vk", () => ({
  useVk: () => ({ isAdmin: false, copyText: vi.fn(async () => true) }),
  API_URL: "",
  DEV_VK_ID: 835693694,
}));
vi.mock("./art", () => ({ HeroArt: () => null, MonsterArt: () => null }));
vi.mock("./AdButton", () => ({ AdButton: () => null }));
// Портал оверлея просит document.body, DOM-окружения в проекте нет.
vi.mock("react-dom", () => ({
  createPortal: (children: unknown) => children,
  flushSync: (fn: () => void) => fn(),
}));
(globalThis as unknown as { document: unknown }).document = { body: {} };

const buttons = (html: string) => html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
const card = (html: string, needle: string) => buttons(html).find(b => b.includes(needle));

/**
 * Лучница ещё не открыта: в выборе класса она висит тёмной карточкой с «СКОРО»
 * и не нажимается — иначе игрок упирается в полурабочий набор.
 */
describe("выбор класса: лучница под «Скоро»", () => {
  it("держит карточку лучницы тёмной, неактивной и с надписью «СКОРО»", () => {
    const s = newGame();
    vi.mocked(useGame).mockReturnValue({
      s, d: vi.fn(), stats: {} as never, cloudBooted: true, cloudUnreachable: false,
      playOffline: vi.fn(), enhanceSkill: vi.fn(), enhancementPending: false,
      enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
    } as never);
    const html = renderToStaticMarkup(<Modals />);
    const archer = card(html, "Лучница");
    const mage = card(html, "Маг");
    expect(archer).toBeDefined();
    expect(archer).toContain('disabled=""');
    expect(archer).toContain("СКОРО");
    expect(archer).toContain("saturate-0");
    expect(mage).toBeDefined();
    expect(mage).not.toContain('disabled=""');
    // Играть всё равно во что: маг остаётся выбранным и старт разрешён.
    expect(html).toContain("НА БАЗУ");
  });
});
