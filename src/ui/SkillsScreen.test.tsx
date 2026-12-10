import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SkillsScreen } from "./SkillsScreen";
import { useGame } from "../game/useGame";
import { getStats, newGame } from "../game/logic";
import { procsFor, skillsFor } from "../game/data";

vi.mock("../game/useGame", () => ({ useGame: vi.fn() }));
let context: ReturnType<typeof useGame>;
const skills = skillsFor("mage", null);
const buttons = (html: string) => html.match(/<button[^>]*aria-label="Усилить[^>]*>/g) ?? [];

beforeEach(() => {
  const s = newGame();
  s.hero.classId = "mage";
  s.hero.level = 80;
  s.hero.gold = 1_000_000;
  s.hero.gems = 1000;
  context = {
    s, d: vi.fn(), stats: getStats(s), cloudBooted: true, cloudUnreachable: false,
    playOffline: vi.fn(), enhanceSkill: vi.fn(), enhancementPending: false,
    enhancementBusy: false, enhancementOnline: true, enhancementMessage: "",
  };
  vi.mocked(useGame).mockImplementation(() => context);
});

describe("SkillsScreen crystal enhancements", () => {
  it("describes cost, chance, failure and additive current/next benefits", () => {
    context.s.skillEnhancements = { [skills[0].id]: 3 };
    const html = renderToStaticMarkup(<SkillsScreen />);
    expect(html).toContain("шанс 15%");
    expect(html).toContain("500 кристаллов за каждую попытку");
    expect(html).toContain("не снижает ранг");
    expect(html).toContain("Усиление +3/10: урон +6%");
    expect(html).toContain("При успехе: +4, урон +8%");
    expect(buttons(html)).toHaveLength(skills.length);
    expect(buttons(html).every(button => !button.includes("disabled"))).toBe(true);
  });

  it.each(["offline", "busy", "pending", "funds", "locked", "max"])("keeps enhancement buttons present and disabled for %s", reason => {
    if (reason === "offline") context.enhancementOnline = false;
    if (reason === "busy") context.enhancementBusy = true;
    if (reason === "pending") context.enhancementPending = true;
    if (reason === "funds") context.s.hero.gems = 499;
    if (reason === "locked") context.s.hero.level = 0;
    if (reason === "max") context.s.skillEnhancements = Object.fromEntries(skills.map(sk => [sk.id, 10]));
    const html = renderToStaticMarkup(<SkillsScreen />);
    expect(buttons(html)).toHaveLength(skills.length);
    expect(buttons(html).every(button => button.includes("disabled"))).toBe(true);
    if (reason === "offline") expect(html).toContain("только онлайн");
  });

  it("retains gold upgrades with the level-20 cap and shows server results", () => {
    context.s.skills = Object.fromEntries(skills.map(sk => [sk.id, 20]));
    context.enhancementMessage = "Неудача: ранг +3 сохранён. Потрачено 500 кристаллов.";
    const html = renderToStaticMarkup(<SkillsScreen />);
    expect(html.match(/Уровень 20 — максимум/g)).toHaveLength(skills.length);
    expect(html).toContain('role="status"');
    expect(html).toContain(context.enhancementMessage);
  });

  it.each(["pyro", "cryo"] as const)("показывает эксклюзивы пути %s в своём наборе", path => {
    context.s.path = path;
    const html = renderToStaticMarkup(<SkillsScreen />);
    // Карточка прока тоже стоит ранг и усиление, поэтому кнопок больше, чем
    // активных навыков: три кнопки ротации плюс два прока пути.
    expect(buttons(html)).toHaveLength(skillsFor("mage", path).length + procsFor("mage", path).length);
    expect(procsFor("mage", path).length).toBe(2);
    expect(html).toContain(path === "pyro" ? "Жаровня" : "Град сосулек");
    expect(html).toContain("путь");
    if (path === "pyro") expect(html).not.toContain("Лёд на");
  });

  it.each(["steel", "venom"] as const)("ветка %s у лучницы — такой же набор, а не пустые карточки", path => {
    context.s.hero.classId = "archer";
    context.s.path = path;
    const kit = skillsFor("archer", path, context.s.hero.level);
    const html = renderToStaticMarkup(<SkillsScreen />);
    // Паритет с магом: пять активных навыков на ветке.
    expect(kit).toHaveLength(5);
    expect(buttons(html)).toHaveLength(kit.length);
    expect(html).toContain(path === "steel" ? "Скорострел" : "Кровавый пир");
    expect(html).toContain("путь");
    // «Скорострел» реально садится в слот «Тройного выстрела», а не лежит рядом.
    if (path === "steel") expect(html).not.toContain("Одна — в цель, две — для стиля");
  });
});
