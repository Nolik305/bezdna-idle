import { describe, expect, it } from "vitest";
import {
  CHAT_MAX_LEN, checkGuildName, checkMessage, filterText, hasBadWords, hasLink, normalizeStr,
} from "./text-filter.ts";

describe("нормализация текста", () => {
  it("«ё» сводится к «е», поэтому одного основания достаточно", () => {
    expect(normalizeStr("ХУЁВЫЙ")).toBe(normalizeStr("хуевый"));
    expect(normalizeStr("ё")).toBe("е");
  });

  it("объединяющая диакритика не помогает обойти фильтр", () => {
    // «ё» = «е» + надстрочная; написанное вручную «ё» приводит к тому же основанию.
    expect(normalizeStr("е\u0308")).toBe("е");
    expect(normalizeStr("ё")).toBe("е");
    expect(hasBadWords("хуе\u0308")).toBe(true);
  });
});

describe("запрещённые слова", () => {
  it("ловит формы по корню и любой регистр", () => {
    expect(hasBadWords("Ну ты и ПИЗДЕЦ")).toBe(true);
    expect(hasBadWords("гандоном")).toBe(true);
    expect(hasBadWords("пошёл на ХУЙ")).toBe(true);
  });

  it("обычная игровая речь не считается матом", () => {
    for (const line of ["го в рейд?", "сколько дроп с босса", "ветеран бездны", "сухари к чаю", "уникальный set"]) {
      expect(hasBadWords(line), line).toBe(false);
    }
  });

  it("пустое и нестроковое — не мат", () => {
    expect(hasBadWords("")).toBe(false);
    expect(hasBadWords(undefined)).toBe(false);
    expect(hasBadWords(42)).toBe(false);
  });
});

describe("ссылки", () => {
  it("узнаёт полные адреса, www и «домен/путь»", () => {
    expect(hasLink("https://vk.com/id1")).toBe(true);
    expect(hasLink("http://a.ru/x")).toBe(true);
    expect(hasLink("www.point.ru")).toBe(true);
    expect(hasLink("заходи myshop.net/buy")).toBe(true);
  });

  it("не цепляется к обычному тексту", () => {
    expect(hasLink("2 + 2 = 4")).toBe(false);
    expect(hasLink("зашёл в 12.30")).toBe(false);
    expect(hasLink("бездна.ру")).toBe(false);
    expect(hasLink(undefined)).toBe(false);
  });
});

describe("цензура текста", () => {
  it("заменяет мат и снимает угловые скобки", () => {
    expect(filterText("хуй")).toBe("***");
    expect(filterText("<script> alert(1)")).toBe("script alert(1)");
  });

  it("режет длину по лимиту чата", () => {
    expect(filterText("а".repeat(500))).toHaveLength(CHAT_MAX_LEN);
  });

  it("цензура не ломает остальной текст", () => {
    expect(filterText("говно дело")).toBe("*** дело");
    // Нормализация только для поиска: «й» и «ё» остаются как написаны.
    expect(filterText("ещё твой ход, мой дроп")).toBe("ещё твой ход, мой дроп");
    expect(filterText("ёлочка")).toBe("ёлочка");
  });
});

describe("проверка сообщения", () => {
  it("мат не повод отказать: он закрывается звёздочками", () => {
    const res = checkMessage("бля, где мой дроп");
    expect(res.ok).toBe(true);
    expect(res.text).toBe("***, где мой дроп");
  });

  it("ссылка — отказ с кодом links", () => {
    const res = checkMessage("залетай https://example.com/x");
    expect(res).toEqual({ ok: false, text: "", code: "links" });
  });

  it("пусто и мусор после очистки — отказ с кодом empty", () => {
    expect(checkMessage("   ")).toMatchObject({ ok: false, code: "empty" });
    expect(checkMessage(undefined)).toMatchObject({ ok: false, code: "empty" });
    expect(checkMessage("<>")).toMatchObject({ ok: false, code: "empty" });
  });
});

describe("название гильдии", () => {
  it("короче двух символов не пускаем", () => {
    expect(checkGuildName("Ж")).toMatchObject({ ok: false, code: "name_short" });
    expect(checkGuildName("  ")).toMatchObject({ ok: false, code: "name_short" });
  });

  it("мат в названии отвергаем целиком, а не цензурим", () => {
    expect(checkGuildName("Пидорасы Бездны")).toMatchObject({ ok: false, code: "name_profanity" });
    expect(checkGuildName("Гандон")).toMatchObject({ ok: false, code: "name_profanity" });
  });

  it("ссылка в названии отвергается", () => {
    expect(checkGuildName("клуб vk.com/shop")).toMatchObject({ ok: false, code: "name_link" });
  });

  it("обычное название проходит и урезается до 24 символов", () => {
    expect(checkGuildName("Соседи по Бездне")).toEqual({ ok: true, text: "Соседи по Бездне" });
    const long = checkGuildName("Г".repeat(40));
    expect(long.ok).toBe(true);
    expect(long.text).toHaveLength(24);
  });
});
