import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { gearSprite, itemSprite, slotItemSprite } from "./sprites";
import { RARITY } from "./data";
import type { BaseSlot, Item } from "./types";

/* =========================================================================
   Иконки экипировки. Тест читает настоящие файлы из public/: сэт выбирается
   по слоту и редкости, и опечатка в имени grade превращается в 404 только
   на проде, где его никто не увидит.
   ========================================================================= */

const BASES: BaseSlot[] = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring"];
const PUBLIC = new URL("../../public/", import.meta.url);
/** Путь из спрайтов (BASE_URL "./" в проде, "/" в dev) → файл в public/. */
const file = (p: string) => new URL(p.replace(/^(\.\/|\/)/, ""), PUBLIC);

const item = (base: BaseSlot, rarity: number, uid = 5): Item =>
  ({ uid, base, name: "Вещь", rarity, ilvl: 10, stats: {}, sell: 10 } as Item);

describe("сэт иконок экипировки", () => {
  it("каждая пара слот × редкость лежит на диске", () => {
    for (const base of BASES) {
      for (let r = 0; r < RARITY.length; r++) {
        const path = gearSprite(base, r);
        if (!path) continue;
        expect(existsSync(file(path)), `${base}/${r} → ${path}`).toBe(true);
      }
    }
  });

  it("редкость меняет иконку, а uid — нет", () => {
    expect(gearSprite("weapon", 0)).not.toBe(gearSprite("weapon", 3));
    expect(gearSprite("ring", 4)).toBe(gearSprite("ring", 4));
    expect(itemSprite(item("armor", 3, 11))).toBe(itemSprite(item("armor", 3, 9_412)));
  });

  it("перчаток в сэте нет — они остаются на старом пуле", () => {
    expect(gearSprite("gloves", 3)).toBeNull();
    const path = itemSprite(item("gloves", 3))!;
    expect(path).toContain("sprites/items/item_");
    expect(existsSync(file(path))).toBe(true);
  });

  /* Зелёной версии в новом сэте нет, и молча отдать Необычный белым common —
     значит потерять цвет редкости. Ожидаемые номера здесь названы вручную:
     подмена пула на «что попало» должна ронять этот тест. */
  it("необычный всегда берёт зелёную иконку", () => {
    const GREEN: Record<BaseSlot, number[]> = {
      weapon: [3, 9, 13, 17, 21, 26, 30],
      helm: [34, 37, 41, 45, 103],
      armor: [49, 53, 57, 61, 69, 77, 107],
      gloves: [65],
      boots: [73],
      amulet: [84, 89, 110],
      ring: [81],
    };
    expect(gearSprite("weapon", 1)).toBeNull();
    for (const base of BASES) {
      for (const uid of [1, 7, 42, 999]) {
        const path = itemSprite(item(base, 1, uid));
        const n = Number(path.match(/item_(\d+)\.png$/)![1]);
        expect(GREEN[base], `${base}/${uid} → ${path}`).toContain(n);
        expect(existsSync(file(path)), `${base}/${uid} → ${path}`).toBe(true);
      }
    }
  });

  it("пустой слот берётся из того же сэта", () => {
    for (const base of BASES) {
      const gear = gearSprite(base, 0);
      const slot = slotItemSprite(base, 7);
      if (gear) expect(slot).toBe(gear);
      else expect(existsSync(file(slot)), `${base} → ${slot}`).toBe(true);
    }
  });

  it("любая вещь из любого источника получает существующую иконку", () => {
    for (const base of BASES) {
      for (let r = 0; r < RARITY.length; r++) {
        for (const uid of [1, 2, 3, 42, 999]) {
          const path = itemSprite(item(base, r, uid));
          expect(existsSync(file(path)), `${base}/${r}/${uid} → ${path}`).toBe(true);
        }
      }
    }
  });
});
