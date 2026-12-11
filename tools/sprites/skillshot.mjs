// Ленты снарядов навыков: три кадра на пурпурном фоне → bolt.png 3×288×144.
//
// Кадры ищутся по столбцам-пробелам, а не делением ширины на три: генератор
// ставит силуэты не ровно по третям, и жёсткое деление срезало бы хвост одной
// пули и прихватило кусок соседней.
//
// Запуск: node tools/sprites/skillshot.mjs <магия.png> <стрела.png>
import fs from "node:fs";
import path from "node:path";
import { decode, encode, keyOut, alphaBox, resizeArea } from "./png.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SRC = path.join(ROOT, "tools/sprites/src/skill");
const OUT = path.join(ROOT, "public/sprites/anims/skill");
const CELL = { w: 288, h: 144 };
/** Поля ячейки: снаряд не должен касаться края, иначе на полупрозрачном хвосте
    видна «отрезанная» граница кадра. */
const PAD = 0.08;

/** Столбцы с ink > 0, сгруппированные в сегменты через разрывы. */
function segments(img, minGap = 6) {
  const cols = new Array(img.w).fill(0);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.data[(y * img.w + x) * 4 + 3] > 8) cols[x]++;
  }
  const runs = [];
  let start = -1;
  for (let x = 0; x <= img.w; x++) {
    const ink = x < img.w && cols[x] > 0;
    if (ink && start < 0) start = x;
    if (!ink && start >= 0) { runs.push([start, x]); start = -1; }
  }
  // Разрывы тоньше minGap — это одна форма (щупальца хвоста), склеиваем их.
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] < minGap) last[1] = r[1];
    else merged.push(r);
  }
  return merged;
}

/** Копия прямоугольника источника. */
function crop(img, box) {
  const out = new Uint8Array(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    const s = ((box.y + y) * img.w + box.x) * 4;
    out.set(img.data.subarray(s, s + box.w * 4), y * box.w * 4);
  }
  return { w: box.w, h: box.h, data: out };
}

/**
 * Добивка пурпурного наброса: и синий снаряд (много синего, красного мало), и
 * янтарный (много красного, синего почти нет) не попадают под условие. Розовый
 * ореол даёт именно фон, смешанный с краем полупрозрачного кадра.
 */
function despillMagenta(img) {
  let fixed = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (!img.data[i + 3]) continue;
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    if (r <= g + 18 || b <= g + 18) continue;
    img.data[i] = g + 18;
    img.data[i + 2] = g + 18;
    fixed++;
  }
  return fixed;
}

function build(file, name) {
  const img = decode(file);
  const { eaten, kept } = keyOut(img, "magenta");
  const fixed = despillMagenta(img);
  const segs = segments(img);
  if (segs.length < 3) throw new Error(`${name}: кадров найдено ${segs.length}, нужно 3`);
  // Самые крупные — сами снаряды; мелкие искры по краям отбрасываем.
  const picks = [...segs].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 3).sort((a, b) => a[0] - b[0]);
  const strip = new Uint8Array(CELL.w * 3 * CELL.h * 4);
  const report = picks.map(([x0, x1], i) => {
    const box = alphaBox(img, x0, 0, x1, img.h);
    const scale = Math.min(CELL.w * (1 - 2 * PAD) / box.w, CELL.h * (1 - 2 * PAD) / box.h);
    const dw = Math.round(box.w * scale), dh = Math.round(box.h * scale);
    const small = resizeArea(crop(img, box), dw, dh);
    const dx = Math.round((CELL.w - dw) / 2) + i * CELL.w;
    const dy = Math.round((CELL.h - dh) / 2);
    for (let y = 0; y < dh; y++) for (let x = 0; x < dw; x++) {
      const si = (y * dw + x) * 4, di = ((dy + y) * CELL.w * 3 + dx + x) * 4;
      strip[di] = small.data[si]; strip[di + 1] = small.data[si + 1];
      strip[di + 2] = small.data[si + 2]; strip[di + 3] = small.data[si + 3];
    }
    return `кадр ${i + 1}: ${box.w}x${box.h} → ${dw}x${dh}, поля ${(dx - i * CELL.w)}px/${dy}px`;
  });
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  encode(path.join(dir, "bolt.png"), CELL.w * 3, CELL.h, strip);
  console.log(`${name}: ${path.relative(ROOT, dir)}\\bolt.png (${CELL.w * 3}x${CELL.h}), ` +
    `ключ съел ${(100 * eaten / (eaten + kept)).toFixed(1)}% фона, наброс снят с ${fixed} пикс.`);
  for (const r of report) console.log("  " + r);
}

const [magic, arrow] = process.argv.slice(2);
if (!magic || !arrow) throw new Error("нужны два файла: лента магии и лента стрел");
fs.mkdirSync(SRC, { recursive: true });
for (const [file, name] of [[magic, "magic"], [arrow, "arrow"]]) {
  const dst = path.join(SRC, `${name}.png`);
  if (path.resolve(file) !== dst) fs.copyFileSync(file, dst);
  build(dst, name);
}
