// Pages отдаёт index.html с max-age=600, webview VK кэширует дольше: после пуша
// игрок остаётся на старом бандле. Сверяем имя входного скрипта в свежем HTML с
// реально загруженным и при расхождении перезапускаем страницу с ?__v=<имя>.
//
// Лишняя пара в query подпись VK не задевает: сервер берёт в HMAC только пары с
// префиксом vk_ (server/index.ts:407). В нативном клиенте параметры лежат во
// фрагменте, а его URLSearchParams не трогает.
export const BUST_PARAM = "__v";

const RELOAD_COUNT_KEY = "bezdna.update.reloads";
// Без капа CDN, отдающий по очереди две версии, загоняет игру в цикл перезапусков.
const MAX_RELOADS = 3;
const CHECK_EVERY_MS = 60_000;
// Сейв пишется с задержкой 1.2 с (useGame.flushKey).
const RELOAD_GRACE_MS = 1_500;

/** Имя файла, а не путь целиком: базы у запроса и у документа различаются. */
export function assetName(url: string): string {
  const clean = url.split(/[?#]/)[0];
  return clean.slice(clean.lastIndexOf("/") + 1);
}

/** Хэш CSS может не измениться, по нему обновления не поймать. */
export function entryAsset(html: string): string | null {
  for (const tag of html.match(/<script\b[^>]*>/g) ?? []) {
    if (!/type="module"/.test(tag)) continue;
    const src = tag.match(/\bsrc="([^"]+)"/);
    if (src) return assetName(src[1]);
  }
  return null;
}

/** Пустая сторона — не обновление, а отсутствие ответа: остаёмся на живом бандле. */
export function needsReload(fresh: string | null, current: string | null): boolean {
  return !!fresh && !!current && fresh !== current;
}

/** Другой ключ кэша на том же адресе. */
export function withBust(href: string, target: string): string {
  const url = new URL(href);
  url.searchParams.set(BUST_PARAM, target);
  return url.toString();
}

interface ReloadStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** false — слоты исчерпаны. */
export function takeReloadSlot(store: ReloadStore): boolean {
  const used = Number(store.getItem(RELOAD_COUNT_KEY) || "0");
  if (!Number.isFinite(used) || used >= MAX_RELOADS) return false;
  store.setItem(RELOAD_COUNT_KEY, String(used + 1));
  return true;
}

/** Версии совпали — бандл здоров, кап обнуляется. */
export function resetReloadSlots(store: ReloadStore): void {
  store.setItem(RELOAD_COUNT_KEY, "0");
}

function documentUrl(): URL {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  return url;
}

/** В dev входной скрипт — /src/main.tsx, сравнивать нечего. Возвращает отмену. */
export function startUpdateCheck(): () => void {
  if (import.meta.env.DEV || typeof window === "undefined") return () => {};
  const store = window.sessionStorage;
  let inflight = false;
  let lastCheck = 0;
  let grace: number | null = null;

  const check = (force: boolean) => {
    const now = Date.now();
    if (inflight || (!force && now - lastCheck < CHECK_EVERY_MS)) return;
    inflight = true;
    lastCheck = now;
    void (async () => {
      try {
        const url = documentUrl();
        url.searchParams.set("_cb", String(now)); // и кэш CDN заодно
        const res = await fetch(url.toString(), { cache: "no-store" });
        if (!res.ok) return;
        const fresh = entryAsset(await res.text());
        const tag = document.querySelector("script[type=module][src]");
        const current = tag ? assetName(tag.getAttribute("src") || "") : "";
        if (!needsReload(fresh, current)) { resetReloadSlots(store); return; }
        if (!fresh || document.visibilityState !== "visible") return;
        grace = window.setTimeout(() => {
          if (takeReloadSlot(store)) window.location.replace(withBust(window.location.href, fresh));
        }, RELOAD_GRACE_MS);
      } catch {
        // офлайн или запрос заблокирован
      } finally {
        inflight = false;
      }
    })();
  };

  const onVisibility = () => { if (document.visibilityState === "visible") check(true); };
  check(false);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    if (grace !== null) clearTimeout(grace);
  };
}