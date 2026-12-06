// Оттиск сборки для диагностики кэша VK. Раньше номер правился руками и к
// декабрю показывал «1.2.0 · 2026-09-07»: по нему нельзя было понять, какой
// коммит реально лежит на Pages. Теперь его подставляет vite (см.
// vite.config.js и tools/build-info.mjs) — это sha коммита и его дата.
// Если на телефоне внутри VK-приложения виден старый коммит — это кэш webview,
// а не проблема кода/сервера.
export const BUILD_VERSION = `${__BUILD__.commit}${__BUILD__.dirty ? "-dirty" : ""}`;
export const BUILD_DATE = (__BUILD__.commitDate || __BUILD__.builtAt || "").slice(0, 10);
