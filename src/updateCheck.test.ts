import { describe, expect, it } from "vitest";
import { BUST_PARAM, assetName, entryAsset, needsReload, resetReloadSlots, takeReloadSlot, withBust } from "./updateCheck";

// Копия фильтра из server/index.ts:407 — на ней держится весь ответ за безопасность перезапуска.
const signedString = (raw: string) =>
  [...new URLSearchParams(raw).entries()]
    .filter(([key]) => key.startsWith("vk_"))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");

const BUILT_HTML = `<!doctype html><html><head>
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate" />
<script type="module" crossorigin src="./assets/index-9Z4OKxoc.js"></script>
<link rel="stylesheet" crossorigin href="./assets/index-CAmsIGU1.css">
</head><body><div id="root"></div></body></html>`;

describe("имя входного скрипта", () => {
  it("берётся из прод-разметки, а не из таблицы стилей", () => {
    expect(entryAsset(BUILT_HTML)).toBe("index-9Z4OKxoc.js");
  });

  it("ловится независимо от порядка атрибутов", () => {
    expect(entryAsset('<script src="./assets/index-A1.js" type="module"></script>')).toBe("index-A1.js");
    expect(entryAsset('<link rel="stylesheet" href="./assets/index-A1.css"><script type="module" src="./assets/main-B2.js"></script>')).toBe("main-B2.js");
  });

  it("без модульного скрипта обновления не видно", () => {
    expect(entryAsset('<script src="./assets/legacy.js"></script>')).toBeNull();
    expect(entryAsset("")).toBeNull();
  });

  it("имя отрезается от пути, query и фрагмента", () => {
    expect(assetName("./assets/index-9Z4OKxoc.js")).toBe("index-9Z4OKxoc.js");
    expect(assetName("https://host/bezdna-idle/assets/index-A.js?v=2")).toBe("index-A.js");
    expect(assetName("index-B.js#frag")).toBe("index-B.js");
  });
});

describe("решение о перезапуске", () => {
  it("расхождение имён — обновление; молчание сети им не является", () => {
    expect(needsReload("index-NEW.js", "index-OLD.js")).toBe(true);
    expect(needsReload("index-OLD.js", "index-OLD.js")).toBe(false);
    expect(needsReload(null, "index-OLD.js")).toBe(false);
    expect(needsReload("index-NEW.js", null)).toBe(false);
    expect(needsReload(null, null)).toBe(false);
  });

  it("сценарий игрока: в кэше старый хэш, на Pages уже новый", () => {
    const cached = BUILT_HTML.replace("index-9Z4OKxoc.js", "index-DVflfO-w.js");
    expect(needsReload(entryAsset(BUILT_HTML), entryAsset(cached))).toBe(true);
    expect(needsReload(entryAsset(cached), entryAsset(cached))).toBe(false);
  });
});

describe("перезапуск не задевает подпись VK", () => {
  const LAUNCH = "vk_app_id=54071751&vk_user_id=42&vk_ts=1765459200&sign=abcDEF_-12";

  it("в HMAC уходят те же пары, что и до перезапуска", () => {
    const href = `https://vk.com/app54071751?${LAUNCH}`;
    expect(signedString(new URL(withBust(href, "index-NEW.js")).search)).toBe(signedString(new URL(href).search));
  });

  it("даже с + и / в sign: перекодировка не меняет значения", () => {
    const href = "https://vk.com/app54071751?vk_app_id=1&vk_user_id=42&sign=ab+cd/ef";
    const busted = new URL(withBust(href, "index-NEW.js")).search;
    expect(signedString(busted)).toBe(signedString(new URL(href).search));
    expect(new URLSearchParams(busted).get("sign")).toBe("ab cd/ef");
  });

  it("параметры доезжают до сервера в том же виде", () => {
    const p = new URL(withBust(`https://vk.com/app54071751?${LAUNCH}`, "index-NEW.js")).searchParams;
    expect(p.get("vk_app_id")).toBe("54071751");
    expect(p.get("vk_user_id")).toBe("42");
    expect(p.get("vk_ts")).toBe("1765459200");
    expect(p.get("sign")).toBe("abcDEF_-12");
  });

  it("в нативном клиенте фрагмент с параметрами остаётся нетронутым", () => {
    const hash = "#vk_app_id=54071751&vk_user_id=42&sign=abcDEF_-12";
    const busted = new URL(withBust(`https://nolik305.github.io/bezdna-idle/${hash}`, "index-NEW.js"));
    expect(busted.hash).toBe(hash);
    expect(busted.searchParams.get(BUST_PARAM)).toBe("index-NEW.js");
    expect(signedString(busted.hash.slice(1))).toBe(signedString(hash.slice(1)));
  });

  it("повторный перезапуск не копит параметр", () => {
    const twice = withBust(withBust("https://host/game/", "index-A.js"), "index-B.js");
    expect([...new URL(twice).searchParams.getAll(BUST_PARAM)]).toHaveLength(1);
    expect(new URL(twice).searchParams.get(BUST_PARAM)).toBe("index-B.js");
  });
});

describe("защита от петли перезапусков", () => {
  const memoryStore = () => {
    const mem = new Map<string, string>();
    return { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) };
  };

  it("три перезапуска за сессию, четвёртый уже не проходит", () => {
    const store = memoryStore();
    expect([takeReloadSlot(store), takeReloadSlot(store), takeReloadSlot(store), takeReloadSlot(store)])
      .toEqual([true, true, true, false]);
  });

  it("совпавшие версии обнуляют счётчик: следующий пуш снова доходит", () => {
    const store = memoryStore();
    takeReloadSlot(store);
    takeReloadSlot(store);
    resetReloadSlots(store);
    expect(takeReloadSlot(store)).toBe(true);
  });

  it("мусор в хранилище не открывает бесконечный перезапуск", () => {
    const store = { getItem: () => "не число", setItem: () => {} };
    expect(takeReloadSlot(store)).toBe(false);
  });
});