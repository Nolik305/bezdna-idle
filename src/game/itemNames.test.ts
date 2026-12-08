import { afterEach, describe, expect, it, vi } from "vitest";
import { NOUN_GENDER, agreePrefix, fixItemName, genItem } from "./data";
import type { BaseSlot, Item } from "./types";

afterEach(() => vi.restoreAllMocks());

function seeded(seed: number) {
  let value = seed >>> 0;
  return vi.spyOn(Math, "random").mockImplementation(() => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 0x100000000;
  });
}

const BASES: BaseSlot[] = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring"];

// Независимая опись родов: если в BASE_NAMES появится новое слово, тест
// потребует добавить его и сюда, а не молча оставит мужской род по умолчанию.
const EXPECTED_GENDER: Record<string, "m" | "f" | "n" | "pl"> = {
  клинок: "m", жезл: "m", посох: "m", лук: "m", кинжал: "m", молот: "m",
  шлем: "m", капюшон: "m", венец: "m", каска: "f", тиара: "f",
  амулет: "m", кулон: "m", оберег: "m", медальон: "m",
  кираса: "f", мантия: "f", кольчуга: "f", нагрудник: "m",
  перчатки: "pl", рукавицы: "pl", наручи: "pl",
  сапоги: "pl", ботинки: "pl", поножи: "pl",
  кольцо: "n", перстень: "m", печатка: "f",
};

/** Все 18 префиксов из PREFIX и их правильные формы — сверяются буквально. */
const PREFIX_FORMS: Record<string, { m: string; f: string; n: string; pl: string }> = {
  "Ржавый": { m: "Ржавый", f: "Ржавая", n: "Ржавое", pl: "Ржавые" },
  "Потрёпанный": { m: "Потрёпанный", f: "Потрёпанная", n: "Потрёпанное", pl: "Потрёпанные" },
  "Б/у": { m: "Б/у", f: "Б/у", n: "Б/у", pl: "Б/у" },
  "Крепкий": { m: "Крепкий", f: "Крепкая", n: "Крепкое", pl: "Крепкие" },
  "Ладный": { m: "Ладный", f: "Ладная", n: "Ладное", pl: "Ладные" },
  "Смазанный": { m: "Смазанный", f: "Смазанная", n: "Смазанное", pl: "Смазанные" },
  "Зачарованный": { m: "Зачарованный", f: "Зачарованная", n: "Зачарованное", pl: "Зачарованные" },
  "Сияющий": { m: "Сияющий", f: "Сияющая", n: "Сияющее", pl: "Сияющие" },
  "Грозный": { m: "Грозный", f: "Грозная", n: "Грозное", pl: "Грозные" },
  "Проклятый": { m: "Проклятый", f: "Проклятая", n: "Проклятое", pl: "Проклятые" },
  "Древний": { m: "Древний", f: "Древняя", n: "Древнее", pl: "Древние" },
  "Бездонный": { m: "Бездонный", f: "Бездонная", n: "Бездонное", pl: "Бездонные" },
  "Легендарный": { m: "Легендарный", f: "Легендарная", n: "Легендарное", pl: "Легендарные" },
  "Божественный": { m: "Божественный", f: "Божественная", n: "Божественное", pl: "Божественные" },
  "Хтонический": { m: "Хтонический", f: "Хтоническая", n: "Хтоническое", pl: "Хтонические" },
  "Пустотный": { m: "Пустотный", f: "Пустотная", n: "Пустотное", pl: "Пустотные" },
  "Пожравший": { m: "Пожравший", f: "Пожравшая", n: "Пожравшее", pl: "Пожравшие" },
  "Безымянный": { m: "Безымянный", f: "Безымянная", n: "Безымянное", pl: "Безымянные" },
};

// Слово-образец каждого рода: прогоняет все префиксы по всем четырём формам.
const SAMPLE: Record<"m" | "f" | "n" | "pl", string> = { m: "посох", f: "мантия", n: "кольцо", pl: "перчатки" };

describe("Названия предметов согласуются с родом", () => {
  it("таблица родов совпадает с описью", () => {
    expect(NOUN_GENDER).toEqual(EXPECTED_GENDER);
  });

  it("каждый префикс склоняется во всех четырёх формах", () => {
    for (const [masculine, forms] of Object.entries(PREFIX_FORMS)) {
      for (const gender of ["m", "f", "n", "pl"] as const) {
        expect(agreePrefix(masculine, SAMPLE[gender]), `${masculine} + ${SAMPLE[gender]}`).toBe(forms[gender]);
      }
    }
  });

  it("неизвестное слово остаётся в мужском роде", () => {
    expect(agreePrefix("Хтонический", "печать")).toBe("Хтонический");
  });

  it("genItem не выпускает рассогласованных названий", () => {
    seeded(4242);
    const valid = Object.values(PREFIX_FORMS);
    for (const classId of ["mage", "archer"] as const) {
      for (const base of BASES) {
        for (let i = 0; i < 400; i++) {
          const item = genItem(40, 0, classId, 0, i, base, undefined, 5);
          const [prefix, noun] = item.name.split(" ");
          const gender = NOUN_GENDER[noun!];
          expect(gender, item.name).toBeTruthy();
          expect(valid.some(forms => forms[gender!] === prefix), item.name).toBe(true);
        }
      }
    }
  });

  it("оружие называется по классу", () => {
    seeded(77);
    for (let i = 0; i < 400; i++) {
      const mage = genItem(40, 0, "mage", 0, i, "weapon", undefined, 5).name.split(" ")[1];
      expect(["лук", "кинжал", "молот", "клинок"], `маг: ${mage}`).not.toContain(mage);
      const archer = genItem(40, 0, "archer", 0, i, "weapon", undefined, 5).name.split(" ")[1];
      expect(["посох", "жезл", "молот"], `лучница: ${archer}`).not.toContain(archer);
    }
  });
});

// Сейвы, написанные до согласования родов, живут у игроков и сейчас: миграция
// обязана чинить их имена, не задев уникальные, сетовые и инструменты.
describe("переименование предметов в старых сейвах", () => {
  const gear = (over: Partial<Item>): Item => ({
    uid: 1, base: "armor", name: "Пустотный мантия", rarity: 1, ilvl: 20, stats: {}, sell: 10, ...over,
  });

  it("чинит род и сохраняет остаток названия", () => {
    expect(fixItemName(gear({ name: "Пустотный мантия" })).name).toBe("Пустотная мантия");
    expect(fixItemName(gear({ name: "Древний кираса великого пончика" })).name).toBe("Древняя кираса великого пончика");
    expect(fixItemName(gear({ name: "Сияющий кольцо" })).name).toBe("Сияющее кольцо");
    expect(fixItemName(gear({ name: "Смазанный перчатки" })).name).toBe("Смазанные перчатки");
  });

  it("подбирает оружие под класс героя", () => {
    expect(fixItemName(gear({ base: "weapon", name: "Ржавый лук" }), "mage").name).toBe("Ржавый посох");
    expect(fixItemName(gear({ base: "weapon", name: "Древний посох" }), "archer").name).toBe("Древний лук");
    // Не оружие — существительное остаётся, правится только окончание.
    expect(fixItemName(gear({ base: "boots", name: "Смазанный сапоги" }), "mage").name).toBe("Смазанные сапоги");
  });

  it("идемпотентен: второй проход ничего не меняет", () => {
    const names = ["Пустотный мантия", "Ржавый лук", "Сияющий кольцо", "Б/у перчатки", "Хтонический каска", "Древний посох"];
    for (const classId of ["mage", "archer"] as const) {
      for (const base of BASES) {
        for (const name of names) {
          const once = fixItemName(gear({ name, base }), classId);
          const twice = fixItemName(once, classId);
          expect(twice.name, `${classId}/${base}/${name}`).toBe(once.name);
        }
      }
    }
  });

  it("не трогает уникальные, сетовые, инструменты и нераспознанные слова", () => {
    const broken = "Пустотный мантия";
    expect(fixItemName(gear({ name: broken, isTool: true })).name).toBe(broken);
    expect(fixItemName(gear({ name: broken, set: "venom" })).name).toBe(broken);
    expect(fixItemName(gear({ name: broken, uniqueId: "venom_oath" })).name).toBe(broken);
    expect(fixItemName(gear({ name: "Уникальный: Клятва яда" })).name).toBe("Уникальный: Клятва яда");
    expect(fixItemName(gear({ name: "Мифрильный мантия" })).name).toBe("Мифрильный мантия");
    expect(fixItemName(gear({ name: "Кольцо" })).name).toBe("Кольцо");
    expect(fixItemName(gear({ name: "Пустотный Мантия" })).name).toBe("Пустотный Мантия");
  });

  it("genItem и после миграции даёт только согласованные имена", () => {
    seeded(90210);
    const forms = Object.values(PREFIX_FORMS);
    for (const classId of ["mage", "archer"] as const) {
      for (const base of BASES) {
        for (let i = 0; i < 200; i++) {
          const item = fixItemName(genItem(40, 0, classId, 0, i, base, undefined, 5), classId);
          const [prefix, noun] = item.name.split(" ");
          const gender = NOUN_GENDER[noun!];
          expect(gender, item.name).toBeTruthy();
          expect(forms.some(f => f[gender!] === prefix), item.name).toBe(true);
        }
      }
    }
  });
});
