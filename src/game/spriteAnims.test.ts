import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decode } from "../../tools/sprites/png.mjs";
import { RARITY } from "./data";
import { HERO_SHEETS, MOB_SHEETS, animDef, boltSheet, mobDeathMs, orbSheet, sheetUrl, skillShot, type SheetSet } from "./spriteAnims";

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

/* =========================================================================
   Шар-фамильяр живёт вне HERO_SHEETS/MOB_SHEETS: набор выбирается по редкости
   оружия, а не по классу. Проверка та же — файлы на месте, кадры герметичны,
   цвет совпадает с палитрой предметов, иначе «легендарка» стреляет серым.
   ========================================================================= */

const RARITIES = RARITY.map((_, i) => i);

describe("шар-фамильяр", () => {
  it("каждая редкость ведёт к существующим лентам и своему цвету", () => {
    for (const r of RARITIES) {
      const orb = orbSheet(r);
      const bolt = boltSheet(r);
      expect(existsSync(rel(orb.url)), orb.url).toBe(true);
      expect(existsSync(rel(bolt.url)), bolt.url).toBe(true);
      expect(orb.glow, orb.url).toBe(RARITY[r].color);
      expect(bolt.glow, bolt.url).toBe(RARITY[r].color);
    }
  });

  it("редкость вне палитры красится белым, а не ломает рендер", () => {
    expect(orbSheet(9).glow).toBe(RARITY[0].color);
    expect(boltSheet(-1).glow).toBe(RARITY[0].color);
  });

  it("json описывает те же ячейки, что и код", () => {
    const man = JSON.parse(readFileSync(rel("orb/animations.json"), "utf8"));
    expect(man.boltCell).toEqual(boltSheet(0).cell);
    for (const r of RARITIES) {
      expect(man.rarities[String(r)].orb.cell, `orb/${r}`).toEqual(orbSheet(r).cell);
      expect(man.rarities[String(r)].bolt.frames, `orb/${r}`).toBe(boltSheet(r).frames);
    }
  });

  it("кадры шара и кометы не вылезают за свои ячейки", () => {
    for (const r of RARITIES) {
      for (const sheet of [orbSheet(r), boltSheet(r)]) {
        const file = rel(sheet.url);
        const first = box(file, sheet.cell, 0);
        expect(first.w, sheet.url).toBe(sheet.cell.w * sheet.frames);
        expect(first.h, sheet.url).toBe(sheet.cell.h);
        for (let i = 0; i < sheet.frames; i++) {
          const { box: b } = box(file, sheet.cell, i);
          expect(b.w, `${sheet.url} #${i} пустой`).toBeGreaterThan(0);
          expect(b.x, `${sheet.url} #${i} прилип к левому краю`).toBeGreaterThan(0);
          expect(b.y, `${sheet.url} #${i} прилип к верху}`).toBeGreaterThan(0);
          expect(b.x + b.w, `${sheet.url} #${i} вылез вправо`).toBeLessThan(sheet.cell.w);
          expect(b.y + b.h, `${sheet.url} #${i} вылез вниз}`).toBeLessThan(sheet.cell.h);
        }
      }
    }
  });
});

/* =========================================================================
   Снаряд навыка. Тем пять, лент две: форма «магия» и форма «стрела», цвет
   доворачивается фильтром. Если тема не красит снаряд, «Ледяной раскол» и
   «Огненный шар» летят одинаково, и ради этого весь канал кастов не нужен.
   ========================================================================= */

const EFFECTS = ["fire", "ice", "arcane", "nature", "arrow"];

describe("снаряд навыка", () => {
  it("обе формы лежат на диске и кадры герметичны", () => {
    for (const effect of EFFECTS) {
      const shot = skillShot(effect, "flame")!;
      const file = rel(shot.url);
      expect(existsSync(file), shot.url).toBe(true);
      const first = box(file, shot.cell, 0);
      expect(first.w, shot.url).toBe(shot.cell.w * shot.frames);
      expect(first.h, shot.url).toBe(shot.cell.h);
      for (let i = 0; i < shot.frames; i++) {
        const { box: b } = box(file, shot.cell, i);
        expect(b.w, `${shot.url} #${i} пустой`).toBeGreaterThan(0);
        expect(b.x, `${shot.url} #${i} прилип к левому краю}`).toBeGreaterThan(0);
        expect(b.x + b.w, `${shot.url} #${i} вылез вправо`).toBeLessThan(shot.cell.w);
        expect(b.y + b.h, `${shot.url} #${i} вылез вниз`).toBeLessThan(shot.cell.h);
      }
    }
  });

  it("стрелковые темы летят стрелой, остальные — магией", () => {
    expect(skillShot("arrow", "arrows")!.url).toContain("/skill/arrow/");
    expect(skillShot("nature", "thorn")!.url).toContain("/skill/arrow/");
    expect(skillShot("fire", "flame")!.url).toContain("/skill/magic/");
    expect(skillShot("ice", "snow")!.url).toContain("/skill/magic/");
  });

  it("цвет темы снимается с ленты доворотом, а не совпадает у всех", () => {
    const glow = new Set(EFFECTS.map(e => skillShot(e, "flame")!.glow));
    expect(glow.size).toBe(EFFECTS.length);
    // Лента стрел уже янтарная: своей теме её не нужно двигать вовсе.
    expect(skillShot("arrow", "bow")!.filter).not.toContain("hue-rotate");
    const fire = skillShot("fire", "flame")!.filter.match(/hue-rotate\((-?\d+)deg\)/);
    const arcane = skillShot("arcane", "void")!.filter.match(/hue-rotate\((-?\d+)deg\)/);
    expect(fire, "огню нужен поворот").not.toBeNull();
    expect(arcane, "аркану нужен свой поворот").not.toBeNull();
    expect(fire![1]).not.toBe(arcane![1]);
  });

  it("траектория различает залп, полёт и падение с неба", () => {
    expect(skillShot("ice", "meteor")!.flight).toBe("fall");
    expect(skillShot("arrow", "arrows")!.flight).toBe("straight");
    expect(skillShot("fire", "flame")!.flight).toBe("arc");
  });

  it("неизвестная тема красится арканом, а не роняет выстрел", () => {
    const shot = skillShot("chaos", "flame")!;
    expect(shot.glow).toBe(skillShot("arcane", "flame")!.glow);
    expect(shot.url).toContain("/skill/magic/");
  });
});

describe("пауза смерти твари", () => {
  it("волна со своей лентой держится ровно столько, сколько играет death", () => {
    const d = MOB_SHEETS.wolf.anims.death!;
    expect(mobDeathMs("wolf", false)).toBeCloseTo((d.frames / d.fps) * 1000, 6);
  });

  it("статичная тварь и босс не исчезают в том же кадре", () => {
    expect(mobDeathMs("spider", false)).toBeGreaterThan(400);
    expect(mobDeathMs("wolf", true)).toBeGreaterThan(mobDeathMs("wolf", false));
    expect(mobDeathMs(undefined, false)).toBeGreaterThan(400);
  });
});
