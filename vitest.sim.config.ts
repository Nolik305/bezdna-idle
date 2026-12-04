import { defineConfig } from "vitest/config";

// Отдельный конфиг для балансовых прогонов: основной `npm test` намеренно
// не видит tools/, иначе симуляция месяца каждый раз замедляла бы CI.
export default defineConfig({
  test: {
    include: ["tools/**/*.sim.ts"],
    testTimeout: 1_800_000,
    hookTimeout: 600_000,
  },
});
