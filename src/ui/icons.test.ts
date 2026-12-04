/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";
import { ICON_NAMES } from "./bits";
import * as D from "../game/data";
import { RESOURCE_ICON } from "../game/data";

// Icon рисует P.spark для любого неизвестного имени, поэтому опечатка в
// data.ts или в экране не падает — она тихо делает всех мобов одинаковыми.
// Часть полей icon — эмодзи, их рисует текст, а не <Icon>; проверяем только
// идентификаторы глифов.
const isGlyphName = (s: string) => /^[A-Za-z][A-Za-z0-9_]*$/.test(s);

const collectFromData = () => {
  const names = new Set<string>();
  const walk = (v: unknown, depth = 0) => {
    if (depth > 6 || v == null) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (typeof v !== "object") return;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if ((k === "icon" || k === "i") && typeof x === "string" && isGlyphName(x)) names.add(x);
      else walk(x, depth + 1);
    }
  };
  for (const value of Object.values(D)) walk(value);
  for (const value of Object.values(RESOURCE_ICON)) if (typeof value === "string" && isGlyphName(value)) names.add(value);
  return names;
};

const collectFromSource = () => {
  const modules = {
    ...(import.meta.glob("./*.{ts,tsx}", { eager: true, query: "?raw", import: "default" }) as Record<string, string>),
    ...(import.meta.glob("../game/*.{ts,tsx}", { eager: true, query: "?raw", import: "default" }) as Record<string, string>),
  };
  const names = new Set<string>();
  const patterns = [
    /\bn="([A-Za-z0-9_]+)"/g,
    /\bn=\{"([A-Za-z0-9_]+)"\}/g,
    /\bicon:\s*"([A-Za-z0-9_]+)"/g,
    /\bi:\s*"([A-Za-z0-9_]+)"/g,
  ];
  for (const [file, src] of Object.entries(modules)) {
    if (file.endsWith("bits.tsx") || file.includes(".test.")) continue;
    for (const re of patterns) for (const x of src.matchAll(re)) if (isGlyphName(x[1])) names.add(x[1]);
  }
  return names;
};

describe("иконки", () => {
  it("каждое имя из игровых данных есть в карте иконок", () => {
    expect([...collectFromData()].filter(n => !ICON_NAMES.has(n)).sort()).toEqual([]);
  });

  it("каждое имя, написанное в исходниках, есть в карте иконок", () => {
    expect([...collectFromSource()].filter(n => !ICON_NAMES.has(n)).sort()).toEqual([]);
  });
});
