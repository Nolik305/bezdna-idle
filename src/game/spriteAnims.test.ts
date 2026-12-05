import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decode } from "../../tools/sprites/png.mjs";
import { HERO_SHEETS, MOB_SHEETS, animDef, sheetUrl, type SheetSet } from "./spriteAnims";

/* =========================================================================
   Ленты должны влезать в свои ячейки: кадр, вышедший за границу, нарезается
   пополам с соседним, и вместо удара видишь полтуловища. Проверка читает
   настоящие png из public/, а не верит отчёту пайплайна.
   ========================================================================= */

const ANIMS = new URL("../../public/sprites/anims/", import.meta.url);
/** Путь от корня лент: и "/sprites/anims/x.png", и "./sprites/x.png" → "x.png". */
const rel = (p: string) => new URL(p.replace(/^\.?\/?(sprites\/anims\/)?/, ""), ANIMS);

/** Декодер самописный и не быстрый, а ленту теперь читают по разу на кадр. */
const decoded = new Map<string, { w: number; h: number; data: Uint8Array }>();
function image(file: URL) {
  let img = decoded.get(file.href);
  if (!img) { img = decode(file); decoded.set(file.href, img); }
  return img;
}

function box(file: URL, cell: { w: number; h: number }, i: number) {
  const { w, h, data } = image(file);
  const x0 = i * cell.w;
  let minX = cell.w, minY = cell.h, maxX = -1, maxY = -1;
  for (let y = 0; y < Math.min(h, cell.h); y++) {
    for (let x = 0; x < cell.w && x0 + x < w; x++) {
      if (data[((y * w) + x0 + x) * 4 + 3] <= 8) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { w, h, box: { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } };
}

/** Какой файл на самом деле играет анимация: алиас указывает свой. */
const sheetFile = (dir: string, name: string, def: { file?: string }) => rel(`${dir}/${def.file ?? `${name}.png`}`);

const sets: [string, SheetSet][] = [
  ...Object.entries(HERO_SHEETS).map(([k, v]) => [`hero/${k}`, v!] as [string, SheetSet]),
  ...Object.entries(MOB_SHEETS).map(([k, v]) => [`mob/${k}`, v] as [string, SheetSet]),
];

describe.each(sets)("%s", (label, set) => {
  const dir = set.dir.replace(/^sprites\/anims\//, "");

  it("лента описана в json так же, как в коде", () => {
    const man = JSON.parse(readFileSync(rel(`${dir}/animations.json`), "utf8"));
    expect(man.cell).toEqual(set.cell);
    for (const [name, def] of Object.entries(set.anims)) {
      expect(man.animations[name], name).toMatchObject({ frames: def!.frames, fps: def!.fps, loop: def!.loop });
      // Алиас живёт чужим файлом: код и json должны указывать на один и тот же png.
      expect(man.animations[name].file, name).toBe(def!.file ?? `${name}.png`);
    }
  });

  it("каждая ячейка герметична: кадры не вылезают и не обрезаются", () => {
    for (const [name, def] of Object.entries(set.anims)) {
      const file = sheetFile(dir, name, def!);
      expect(existsSync(file), file.href).toBe(true);
      const first = box(file, set.cell, 0);
      expect(first.w, name).toBe(set.cell.w * def!.frames);
      expect(first.h, name).toBe(set.cell.h);
      for (let i = 0; i < def!.frames; i++) {
        const { box: b } = box(file, set.cell, i);
        expect(b.w, `${label} ${name} #${i} пустой`).toBeGreaterThan(0);
        // Строго внутри: нулевой запас = кадр коснулся стены ячейки.
        expect(b.x, `${label} ${name} #${i} прилип к левому краю`).toBeGreaterThan(0);
        expect(b.y, `${label} ${name} #${i} прилип к верху}`).toBeGreaterThan(0);
        expect(b.x + b.w, `${label} ${name} #${i} вылез вправо}`).toBeLessThan(set.cell.w);
        expect(b.y + b.h, `${label} ${name} #${i} вылез вниз}`).toBeLessThan(set.cell.h);
      }
    }
  });
});

describe("конфиг лент", () => {
  it("известная лента ведёт к существующему файлу", () => {
    for (const [, set] of sets) {
      for (const name of Object.keys(set.anims)) {
        const url = sheetUrl(set, name as never)!;
        expect(animDef(set, name as never), url).not.toBeNull();
        expect(existsSync(rel(url)), url).toBe(true);
      }
    }
  });

  it("нет ленты — показываем стойку, а не несуществующий файл", () => {
    const mage = HERO_SHEETS.mage!;
    // walk есть только у мобов: герой на чужой стороне обязан получить idle.
    expect(sheetUrl(mage, "walk")).toBe(sheetUrl(mage, "idle"));
    expect(animDef(mage, "walk")!.loop).toBe(true);
  });
});
