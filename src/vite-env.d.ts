/// <reference types="vite/client" />

/** Оттиск сборки из vite.config.js: какой коммит лежит в этом бандле. */
declare const __BUILD__: {
  commit: string;
  branch: string;
  commitDate: string;
  dirty: boolean;
  builtAt: string;
};
