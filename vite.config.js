import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { collectBuildInfo } from "./tools/build-info.mjs";

export default defineConfig({
  // VK Hosting serves the app as a static bundle; relative assets also keep
  // the production build portable for the hosting preview.
  base: "./",
  // Оттиск сборки попадает в бандл: по нему в игре видно, какой коммит лежит на
  // Pages, а не «примерно тот, что мы пушили вчера».
  define: { __BUILD__: JSON.stringify(collectBuildInfo()) },
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    hmr: {
      port: 3000,
    },
  },
  test: {
    // Тесты лежат только в клиенте (src) и на сервере (server).
    // Иначе vitest подхватывал бы копии логики из удалённых каталогов
    // (shared/, game-fixes/) и прогонял одни и те же проверки трижды.
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "server/**/*.test.ts"],
  },
});
