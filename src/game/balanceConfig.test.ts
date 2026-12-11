import { describe, expect, it } from "vitest";
import { DEFAULT_BALANCE, loadBalanceConfig, getBalance, rarityWeight } from "./balanceConfig";

/**
 * Загрузчик конфига — единственное место, где решения админки доходят до игры.
 * Он же единственное место, где правка может потеряться молча: массив не той
 * длины отбрасывается целиком, а сохранение при этом проходит успешно.
 */

const weights = (v: number[]) => ({ balance: { rarityWeights: v } });

describe("конфиг: продакшн", () => {
  it("пустой конфиг (то, что реально лежит в game_config) даёт дефолты", () => {
    loadBalanceConfig({});
    expect(getBalance().rarityWeights).toEqual(DEFAULT_BALANCE.rarityWeights);
    expect(getBalance().rarityLuckScale).toEqual(DEFAULT_BALANCE.rarityLuckScale);
  });

  it("обе шкалы редкости шестимерные: Бездна — шестая ступень", () => {
    loadBalanceConfig({});
    expect(DEFAULT_BALANCE.rarityWeights).toHaveLength(6);
    expect(DEFAULT_BALANCE.rarityLuckScale).toHaveLength(6);
    expect(DEFAULT_BALANCE.rarityMult).toHaveLength(6);
  });
});

describe("конфиг: длина массивов", () => {
  it("сохранённые веса доходят до игры, а не отбрасываются", () => {
    // Регресс: потолок был 5, поэтому шестимерный массив из админки не проходил
    // проверку, подставлялся дефолт, а панель показывала «Сохранено ✓».
    const saved = [50, 25, 13, 4, 2, 0.5];
    loadBalanceConfig(weights(saved));
    expect(getBalance().rarityWeights).toEqual(saved);
  });

  it("массив другой длины отбрасывается целиком, а не обрезается", () => {
    for (const bad of [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6, 7], []]) {
      loadBalanceConfig(weights(bad));
      expect(getBalance().rarityWeights).toEqual(DEFAULT_BALANCE.rarityWeights);
    }
  });

  it("не число внутри массива роняет его до дефолта, а не до NaN", () => {
    loadBalanceConfig(weights([50, Number.NaN, 13, 4, 2, 0.5]));
    expect(getBalance().rarityWeights).toEqual(DEFAULT_BALANCE.rarityWeights);
    expect(Number.isFinite(getBalance().rarityWeights[1])).toBe(true);
  });

  it("множитель удачи принимает шесть значений и работает на шестой редкости", () => {
    loadBalanceConfig({ balance: { rarityWeights: [0, 0, 0, 0, 0, 1], rarityLuckScale: [0, 0, 0, 0, 0, 2] } });
    // Индекс 5 — Бездна. Раньше массив длины 6 отбрасывался, и здесь стоял бы
    // дефолтный вес, а не выданный.
    expect(rarityWeight(5, 100)).toBe(3);
    expect(rarityWeight(0, 100)).toBe(0);
  });

  it("удача обрезается потолком, а отрицательный вес не уходит в минус", () => {
    loadBalanceConfig({ balance: { rarityWeights: [10, 0, 0, 0, 0, 0], rarityLuckScale: [-1, 0, 0, 0, 0, 0] } });
    // 500 удачи обрезается до RARITY_LUCK_CAP=120, то есть до множителя ×(-0.2), а
    // Math.max(0, …) не даёт весу стать отрицательным: редкость обнуляется, а не
    // «вычитается из дропа».
    expect(rarityWeight(0, 50)).toBeCloseTo(5, 6);
    expect(rarityWeight(0, 500)).toBe(0);
  });
});

describe("конфиг: числа", () => {
  it("отсутствующее поле берётся из дефолта, а не из undefined", () => {
    loadBalanceConfig({ balance: {} });
    expect(getBalance().enemyHpBase).toBe(DEFAULT_BALANCE.enemyHpBase);
    expect(getBalance().enemyDmgBase).toBe(DEFAULT_BALANCE.enemyDmgBase);
  });

  it("нечисловое поле отбрасывается", () => {
    loadBalanceConfig({ balance: { enemyHpBase: "много" } });
    expect(getBalance().enemyHpBase).toBe(DEFAULT_BALANCE.enemyHpBase);
  });
});