import { describe, expect, it } from "vitest";
import { clamp01, DEFAULT_AUDIO_PREFS, parseAudioPrefs, toastCooldownMs } from "./engine";

describe("clamp01", () => {
  it("держит громкость в диапазоне 0..1", () => {
    expect(clamp01(0.5, 0)).toBe(0.5);
    expect(clamp01(5, 0)).toBe(1);
    expect(clamp01(-3, 1)).toBe(0);
  });
  it("не-числа откатывает к запасному значению", () => {
    expect(clamp01("громко", 0.3)).toBe(0.3);
    expect(clamp01(NaN, 0.7)).toBe(0.7);
    expect(clamp01(Infinity, 0.2)).toBe(0.2);
  });
});

describe("parseAudioPrefs", () => {
  it("пустые настройки — дефолт", () => {
    expect(parseAudioPrefs(null)).toEqual(DEFAULT_AUDIO_PREFS);
  });
  it("мусор в localStorage не роняет звук", () => {
    expect(parseAudioPrefs("не json")).toEqual(DEFAULT_AUDIO_PREFS);
  });
  it("частичный объект добирает дефолтами", () => {
    const p = parseAudioPrefs(JSON.stringify({ music: 0.8 }));
    expect(p.music).toBe(0.8);
    expect(p.sfx).toBe(DEFAULT_AUDIO_PREFS.sfx);
    expect(p.muted).toBe(false);
  });
  it("muted строгий: только true включает", () => {
    expect(parseAudioPrefs(JSON.stringify({ muted: "да" })).muted).toBe(false);
    expect(parseAudioPrefs(JSON.stringify({ muted: true })).muted).toBe(true);
  });
});

describe("toastCooldownMs", () => {
  it("важные события звучат чаще фоновых", () => {
    expect(toastCooldownMs("gem")).toBeLessThan(toastCooldownMs("loot"));
    expect(toastCooldownMs("warn")).toBeLessThan(toastCooldownMs("gold"));
  });
  it("неизвестный тип получает разумную паузу", () => {
    expect(toastCooldownMs("что-то")).toBeGreaterThan(0);
  });
});
