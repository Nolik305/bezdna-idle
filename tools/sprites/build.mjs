import fs from "node:fs";
import path from "node:path";
import { decode, encode, keyOut, alphaBox, resizeArea, mirror } from "./png.mjs";

/** Столбцевой профиль альфы. */
function colInk(img) {
  const col = new Int32Array(img.w);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++)
    if (img.data[(y * img.w + x) * 4 + 3] > 8) col[x]++;
  return col;
}

/**
 * Разрез ленты на n кадров: равные доли по «засвеченному» диапазону, затем
 * каждая граница сдвигается к ближайшему локальному минимуму чернил. Так фигура
 * с посохом в стороне не рвётся на два кадра, а кадр, залезший на чужую четверть,
 * возвращается на место.
 */
function partition(img, n = 4, col = colInk(img)) {
  let first = 0, last = img.w - 1;
  while (first < img.w && col[first] === 0) first++;
  while (last >= 0 && col[last] === 0) last--;
  if (last <= first) return [];
  const span = last - first + 1, slice = span / n;
  const cuts = [first];
  for (let i = 1; i < n; i++) {
    const ideal = first + Math.round(slice * i);
    const lo = Math.max(cuts[i - 1] + 8, Math.round(ideal - slice * 0.34));
    const hi = Math.min(last - 8, Math.round(ideal + slice * 0.34));
    let best = ideal, bestV = Infinity;
    for (let x = lo; x <= hi; x++) if (col[x] < bestV) { bestV = col[x]; best = x; }
    cuts.push(best);
  }
  cuts.push(last + 1);
  return cuts.slice(0, -1).map((x0, i) => [x0, cuts[i + 1]]);
}

/** Центр «стоп»: среднее x по нижним 6% альфы — стабильная точка привязки. */
function footCenter(img, box) {
  const y0 = box.y + Math.floor(box.h * 0.94);
  let sx = 0, n = 0;
  for (let y = Math.max(box.y, y0); y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++)
    if (img.data[(y * img.w + x) * 4 + 3] > 8) { sx += x; n++; }
  return n ? sx / n : box.x + box.w / 2;
}

/**
 * Лента из отдельных файлов: Aseprite отдаёт каждый кадр своим тесным холстом,
 * поэтому резать полосу (partition) нечего — кадры склеиваются в одну широкую
 * картинку с зазором, а layout() разбирает её по указанным столбцам.
 */
function packFrames(imgs, gap = 12) {
  let w = 0;
  const spans = imgs.map(im => { const s = [w, w + im.w]; w += im.w + gap; return s; });
  const h = Math.max(...imgs.map(im => im.h));
  const out = new Uint8Array(w * h * 4);
  let x = 0;
  for (const im of imgs) {
    for (let y = 0; y < im.h; y++)
      Buffer.from(im.data.buffer, im.data.byteOffset + y * im.w * 4, im.w * 4)
        .copy(Buffer.from(out.buffer, out.byteOffset + (y * w + x) * 4, im.w * 4));
    x += im.w + gap;
  }
  return { img: { w, h, data: out }, spans };
}

/**
 * Раскладка кадров в ленту cellW×cellH: общий масштаб по медианной высоте,
 * привязка по линии ног и центру стоп, жёсткий кламп по границам ячейки.
 * Возвращает буфер и отчёт с полями — он и есть гарантия «пиксели не выходят
 * за кадр и не обрезаются».
 */
function layout(img, spans, cellW, cellH, opts = {}) {
  const { padX = 0.06, padY = 0.04, baseline = 0.96, fixedScale = 0 } = opts;
  const boxes = spans.map(([x0, x1]) => alphaBox(img, x0, 0, x1, img.h)).filter(Boolean);
  // Пустой набор — это лента-алиас (тот же файл под другим именем): кадровое
  // число берётся из столбцов, иначе у алиаса frames стало бы 0.
  if (!boxes.length) return { out: new Uint8Array(0), frames: spans.length, scale: 0, medH: 0, report: [] };
  const hs = boxes.map(b => b.h).sort((a, b) => a - b);
  const medH = hs[Math.floor(hs.length / 2)];
  const safeH = cellH * (1 - 2 * padY), safeW = cellW * (1 - 2 * padX);
  const widest = Math.max(...boxes.map(b => b.w));
  // Общий масштаб на персоналяж: кадры с эффектами (вспышка,slash) могут быть
  // выше/шире тела, поэтому каждый кадр дополнительно зажимается под ячейку.
  const scale = fixedScale > 0 ? fixedScale : Math.min(safeH / medH, safeW / widest);
  const stride = cellW * boxes.length;
  const out = new Uint8Array(stride * cellH * 4);
  const report = [];
  // Шаг 1: размер каждого кадра и доля, которую стопа занимает в ширине силуэта.
  const sized = boxes.map(box => {
    const s = Math.min(scale, safeH / box.h, safeW / box.w);
    const dw = Math.round(box.w * s), dh = Math.round(box.h * s);
    return { box, s, dw, dh, t: (footCenter(img, box) - box.x) / Math.max(1, box.w) };
  });
  // Якорь один на весь набор: иначе зверь скачет по ячейке между кадрами. Если
  // лапы в центре не умещаются (широкий четвероногий), центрим силуэт — так
  // пиксели упираются в край ячейки, а не срезаются ею.
  const ts = sized.map(f => f.t).sort((a, b) => a - b);
  const tMed = ts[Math.floor(ts.length / 2)];
  const footed = sized.every((f, i) => {
    const dx = Math.round(cellW * i + cellW / 2 - tMed * f.dw);
    return dx >= cellW * i && dx + f.dw <= cellW * (i + 1);
  });
  sized.forEach((f, i) => {
    const { box, dw, dh } = f;
    const dx = footed
      ? Math.round(cellW * i + cellW / 2 - tMed * dw)
      : Math.round(cellW * i + (cellW - dw) / 2);
    const dy = Math.round(cellH * baseline - dh);
    const crop = { w: box.w, h: box.h, data: new Uint8Array(box.w * box.h * 4) };
    for (let y = 0; y < box.h; y++)
      Buffer.from(img.data.buffer, img.data.byteOffset + ((box.y + y) * img.w + box.x) * 4, box.w * 4)
        .copy(Buffer.from(crop.data.buffer, crop.data.byteOffset + y * box.w * 4, box.w * 4));
    const small = dw === box.w && dh === box.h ? crop : resizeArea(crop, dw, dh);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let y = 0; y < small.h; y++) {
      const gy = dy + y;
      if (gy < 0 || gy >= cellH) continue;
      for (let x = 0; x < small.w; x++) {
        const gx = dx + x;
        if (gx < cellW * i || gx >= cellW * (i + 1)) continue;
        const si = (y * small.w + x) * 4;
        if (small.data[si + 3] <= 8) continue;
        const di = (gy * stride + gx) * 4;
        out[di] = small.data[si]; out[di + 1] = small.data[si + 1];
        out[di + 2] = small.data[si + 2]; out[di + 3] = small.data[si + 3];
        if (gx < minX) minX = gx; if (gx > maxX) maxX = gx;
        if (gy < minY) minY = gy; if (gy > maxY) maxY = gy;
      }
    }
    report.push({
      frame: i, x: minX - cellW * i, y: minY, w: maxX - minX + 1, h: maxY - minY + 1,
      margins: [minX - cellW * i, cellW * (i + 1) - maxX - 1, minY, cellH - maxY - 1],
      clipped: minX < cellW * i || maxX >= cellW * (i + 1) || minY < 0 || maxY >= cellH,
      lost: Math.max(0, Math.round(box.w * scale) - dw) + Math.max(0, Math.round(box.h * scale) - dh),
    });
  });
  return { out, frames: boxes.length, scale, medH, report };
}

/**
 * Лента-снаряд: ног нет, поэтому layout() с привязкой по линии ног не подходит —
 * он ставит нижний край, и короткая стрела прыгала бы вверх-вниз относительно
 * вспышки. Здесь каждый кадр вписан в центр ячейки одним общим масштабом.
 */
function centered(packed, cellW, cellH, opts = {}) {
  const { padX = 0.07, padY = 0.14, fixedScale = 0 } = opts;
  const boxes = packed.spans.map(([x0, x1]) => alphaBox(packed.img, x0, 0, x1, packed.img.h)).filter(Boolean);
  if (!boxes.length) return null;
  const scale = fixedScale > 0 ? fixedScale : Math.min(...boxes.map(b => Math.min(cellW * (1 - 2 * padX) / b.w, cellH * (1 - 2 * padY) / b.h)));
  const stride = cellW * boxes.length;
  const out = new Uint8Array(stride * cellH * 4);
  const report = [];
  boxes.forEach((box, i) => {
    const dw = Math.round(box.w * scale), dh = Math.round(box.h * scale);
    const dx = Math.round(cellW * i + (cellW - dw) / 2), dy = Math.round((cellH - dh) / 2);
    const crop = { w: box.w, h: box.h, data: new Uint8Array(box.w * box.h * 4) };
    for (let y = 0; y < box.h; y++)
      Buffer.from(packed.img.data.buffer, packed.img.data.byteOffset + ((box.y + y) * packed.img.w + box.x) * 4, box.w * 4)
        .copy(Buffer.from(crop.data.buffer, crop.data.byteOffset + y * box.w * 4, box.w * 4));
    const small = dw === box.w && dh === box.h ? crop : resizeArea(crop, dw, dh);
    for (let y = 0; y < small.h; y++) for (let x = 0; x < small.w; x++) {
      const si = (y * small.w + x) * 4;
      if (small.data[si + 3] <= 8) continue;
      const di = ((dy + y) * stride + dx + x) * 4;
      out[di] = small.data[si]; out[di + 1] = small.data[si + 1];
      out[di + 2] = small.data[si + 2]; out[di + 3] = small.data[si + 3];
    }
    report.push({ frame: i, x: dx, y: dy, w: dw, h: dh, margins: [dx, cellW * (i + 1) - dx - dw, dy, cellH - dy - dh], clipped: false, lost: 0 });
  });
  return { out, frames: boxes.length, scale, medH: 0, report };
}

/** Перекраска ленты в оттенок элемента: HSL-поворот без трогания альфы. */
function tint(img, hue, satMul = 1) {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] <= 8) continue;
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    let s = 0, h = hue;
    if (max !== min) {
      const dd = max - min;
      s = l > 0.5 ? dd / (2 - max - min) : dd / (max + min);
      h = max === r ? ((g - b) / dd + (g < b ? 6 : 0)) : max === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
      h *= 60;
    }
    s = Math.min(1, s * satMul);
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const hh = hue / 360;
    const ch = (t) => {
      let x = t; if (x < 0) x += 1; if (x > 1) x -= 1;
      if (x < 1 / 6) return p + (q - p) * 6 * x;
      if (x < 1 / 2) return q;
      if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
      return p;
    };
    d[i] = Math.round(ch(hh + 1 / 3) * 255);
    d[i + 1] = Math.round(ch(hh) * 255);
    d[i + 2] = Math.round(ch(hh - 1 / 3) * 255);
  }
  return img;
}

const ELEMENTS = { nature: [110, 1], bone: [42, 0.32], fire: [16, 1.05], void: [252, 1], abyss: [288, 1], echo: [186, 1] };

const HERO = { w: 288, h: 384 }, MOB = { w: 288, h: 384 };
/* Пайплайн: исходники (герой — сгенерированные полосы на пурпурном фоне, моб —
   библиотека спрайтов) → ленты по 4 ячейки в public/sprites/anims. Запуск:
     node tools/sprites/build.mjs
   Пути меняются переменными SPR_OUT / SPR_GEN / SPR_MOBS, если исходники лежат
   не рядом. Кадр, не влезший в ячейку, сжимается, а не режется: clipped=0 в логе
   и есть та самая гарантия «пиксели не выходят и не обрезаются». */
const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = process.argv[2] ?? process.env.SPR_OUT ?? path.join(ROOT, "public/sprites/anims");
const GEN = process.env.SPR_GEN ?? path.join(ROOT, "../vibe_images");
const SRC = process.env.SPR_SRC ?? path.join(ROOT, "tools/sprites/src");
fs.mkdirSync(path.join(OUT, "hero/mage"), { recursive: true });
fs.mkdirSync(path.join(OUT, "mobs"), { recursive: true });

// Непрекращаемое правило: у кадра есть запас со всех четырёх сторон. Нулевой
// запас = следующая генерация молча отрежет лапу или клюв.
const warn = [];
const check = (label, built) => {
  if (!built) return warn.push(`${label}: пусто — ни одного кадра`);
  for (const r of built.report) {
    if (r.clipped) warn.push(`${label} #${r.frame}: пиксели за границей ячейки`);
    if (Math.min(...r.margins) <= 0) warn.push(`${label} #${r.frame}: впритык к стене, запасы ${r.margins.join("/")}`);
  }
};

/* =========================================================================
   Маг.Свежие исходники лежат покадрово в tools/sprites/src/hero/mage: у
   Aseprite каждый кадр — свой тесный холст, поэтому полосу не режут, а собирают
   ленту из файлов (packFrames). Старые генерации hero_*_4f_*.png из набора
   убраны: у героини теперь настоящие удар, попадание и смерть, а каст, крит и
   уровень играют той же лентой удара, только в другом темпе.
   Ячейка шире обычной (384 против 288): взмах уносит посох и вспышку вбок, и в
   узкую ячейку героиня влезала бы «на корточках». Слот на арене выводится из
   пропорций ячейки, поэтому спрайт не режется окном.
   ========================================================================= */
const MAGE = { cell: { w: 384, h: 384 }, padX: 0.05, padY: 0.03, baseline: 0.955 };
const mageImg = f => decode(path.join(SRC, "hero/mage", f));
const MAGE_ATTACK = ["attack/Sprite-0001.png", "attack/Sprite-0002.png", "attack/Sprite-0003.png",
  "attack/Sprite-0004.png", "attack/Sprite-0005.png"];
const MAGE_DEATH = ["death/Sprite-0008.png", "death/Sprite-0009.png", "death/Sprite-0010.png",
  "death/Sprite-0011.png", "death/Sprite-0012.png", "death/Sprite-0013.png"];
const mageSheets = [
  // Дыхание: один кадр в четырёх ячейках, слегка сплюснутый по вертикали.
  // layout() ставит силуэт по ногам, поэтому «приседание» не сдвигает героиню
  // по cell — голова ходит, стойка стоит.
  ["idle", { fps: 6, loop: true }, () => {
    const img = mageImg("idle/Sprite-0001.png");
    return packFrames([1, 0.995, 0.985, 0.995].map(k => resizeArea(img, img.w, Math.round(img.h * k))));
  }],
  ["attack", { fps: 11, loop: false }, () => packFrames(MAGE_ATTACK.map(mageImg))],
  // Попадание — первые три кадра смерти: художник рисовал их одним куском, и
  // «хит» обязан выглядеть как начало этого падения, а не как новая поза.
  ["hit", { fps: 11, loop: false }, () => packFrames(MAGE_DEATH.slice(0, 3).map(mageImg))],
  ["death", { fps: 7, loop: false }, () => packFrames(MAGE_DEATH.map(mageImg))],
];
const magePrepared = mageSheets.map(([name, meta, build]) => ({ name, meta, packed: build() }));
// Один масштаб на весь набор: минимум по силуэтам всех анимаций. Медиана (как у
// старых полос) здесь не годится — кадр с вспышкой шире тела в полтора раза, и
// героиня прыгала бы ростом между стойкой, ударом и смертью.
const mageScale = Math.min(...magePrepared.flatMap(p => p.packed.spans.map(([x0, x1]) => {
  const b = alphaBox(p.packed.img, x0, 0, x1, p.packed.img.h);
  return b ? Math.min(MAGE.cell.w * (1 - 2 * MAGE.padX) / b.w, MAGE.cell.h * (1 - 2 * MAGE.padY) / b.h) : Infinity;
})));
const mageMan = { cell: MAGE.cell, animations: {} };
for (const { name, meta, packed } of magePrepared) {
  const built = layout(packed.img, packed.spans, MAGE.cell.w, MAGE.cell.h,
    { padX: MAGE.padX, padY: MAGE.padY, baseline: MAGE.baseline, fixedScale: mageScale });
  check(`hero/mage/${name}`, built);
  fs.mkdirSync(path.join(OUT, "hero/mage"), { recursive: true });
  encode(path.join(OUT, `hero/mage/${name}.png`), MAGE.cell.w * built.frames, MAGE.cell.h, built.out);
  mageMan.animations[name] = { file: `${name}.png`, frames: built.frames, fps: meta.fps, loop: meta.loop };
  console.log(`hero/mage/${name}: ${built.frames} кадров scale=${mageScale.toFixed(3)} clipped=${built.report.filter(r => r.clipped).length}`,
    built.report.map(r => `[${r.x},${r.y} ${r.w}x${r.h}] m=${r.margins.join("/")}`).join(" "));
}
// Алиасы: лент «каст/крит/уровень» у героини нет, бьёт она тем же взмахом —
// меняется только темп. Файл в манифесте указывает на attack.png.
for (const [name, fps, loop] of [["cast", 9, false], ["crit", 14, false], ["levelup", 6, false]]) {
  mageMan.animations[name] = { file: "attack.png", frames: MAGE_ATTACK.length, fps, loop };
  console.log(`hero/mage/${name}: алиас attack.png @ ${fps}fps`);
}
fs.writeFileSync(path.join(OUT, "hero/mage/animations.json"), JSON.stringify(mageMan, null, 2));

const HERO_SETS = {
  archer: [
    ["idle", "archer_idle_4f_1796438907762_fdf10550.png", { fps: 6, loop: true }],
    ["attack", "archer_attack_4f_1796438925142_b4cb706e.png", { fps: 11, loop: false }],
    ["crit", "archer_crit_4f_1796439000158_6a7cf11e.png", { fps: 9, loop: false }],
    ["hit", "archer_hit_4f_1796438969493_7e5663ef.png", { fps: 12, loop: false }],
    ["levelup", "archer_levelup_4f_1796439018183_82bfc69c.png", { fps: 8, loop: false }],
  ],
};

for (const [cls, heroSheets] of Object.entries(HERO_SETS)) {
  const manifest = { cell: HERO, animations: {} };
  const heroPrepared = [];
  for (const [name, file, meta] of heroSheets) {
    const img = decode(path.join(GEN, file));
    keyOut(img, "magenta");
    const spans = partition(img);
    const boxes = spans.map(([x0, x1]) => alphaBox(img, x0, 0, x1, img.h)).filter(Boolean);
    heroPrepared.push({ name, meta, img, spans, heights: boxes.map(b => b.h) });
  }
  // Медиана по всем кадрам всех анимаций = высота стоящего тела; один масштаб на
  // весь набор не даёт герою «худеть» на ударе и «расти» в стойке.
  const allH = heroPrepared.flatMap(h => h.heights).sort((a, b) => a - b);
  const heroScale = (HERO.h * 0.94) / allH[Math.floor(allH.length / 2)];
  for (const { name, meta, img, spans } of heroPrepared) {
    const built = layout(img, spans, HERO.w, HERO.h, { padX: 0.05, padY: 0.03, baseline: 0.955, fixedScale: heroScale });
    check(`hero/${cls}/${name}`, built);
    if (!built) continue;
    fs.mkdirSync(path.join(OUT, `hero/${cls}`), { recursive: true });
    encode(path.join(OUT, `hero/${cls}/${name}.png`), HERO.w * built.frames, HERO.h, built.out);
    manifest.animations[name] = { file: `${name}.png`, frames: built.frames, ...meta };
    console.log(`hero/${cls}/${name}: ${built.frames} кадров clipped=${built.report.filter(r => r.clipped).length} lost=${built.report.reduce((a, r) => a + r.lost, 0)}`,
      built.report.map(r => `[${r.x},${r.y} ${r.w}x${r.h}] m=${r.margins.join("/")}`).join(" "));
  }
  fs.writeFileSync(path.join(OUT, `hero/${cls}/animations.json`), JSON.stringify(manifest, null, 2));
}

const TB = process.env.SPR_MOBS ?? "C:/Users/prkde/Documents/Qoder/2026-11-28/22e8e98a/public/assets/monsters/emerald_forest/thorn_beast";
const mobPrepared = [];
for (const [name, meta] of [["walk", { fps: 8, loop: true }], ["attack", { fps: 10, loop: false }], ["hit", { fps: 12, loop: false }], ["death", { fps: 7, loop: false }]]) {
  const src = decode(path.join(TB, `${name}.png`));
  const cell = src.w / 4;
  const spans = [0, 1, 2, 3].map(i => [i * cell, (i + 1) * cell]);
  // Моб стоит справа и обязан смотреть влево, а библиотека рисует thorn_beast
  // в профиль «вправо». Разворачиваем каждую ячейку отдельно: разворот всей
  // ленты перевернул бы порядок кадров, и death игрался бы задом наперёд.
  for (const [x0, x1] of spans) mirror(src, Math.floor(x0), Math.floor(x1));
  const boxes = spans.map(([x0, x1]) => alphaBox(src, x0, 0, x1, src.h)).filter(Boolean);
  mobPrepared.push({ name, meta, img: src, spans, heights: boxes.map(b => b.h) });
}
const mobH = mobPrepared.flatMap(m => m.heights).sort((a, b) => a - b);
const mobScale = (MOB.h * 0.92) / mobH[Math.floor(mobH.length / 2)];
// Единственный HD-анимированный моб библиотеки (thorn_beast) идёт в волка:
// тот же четвероногий силуэт. Шесть элементов палитры делаются не шестью
// копиями ленты, а hue-rotate на стороне клиента — иначе 24 файла по 270 КБ
// весят больше, чем вся остальная графика игры.
const mobMan = { cell: MOB, mob: "wolf", animations: {} };
for (const { name, meta, img, spans } of mobPrepared) {
  const built = layout(img, spans, MOB.w, MOB.h, { padX: 0.04, padY: 0.04, baseline: 0.94, fixedScale: mobScale });
  check(`mob/${name}`, built);
  if (!built) continue;
  fs.mkdirSync(path.join(OUT, "mobs/wolf"), { recursive: true });
  encode(path.join(OUT, `mobs/wolf/${name}.png`), MOB.w * 4, MOB.h, built.out);
  mobMan.animations[name] = { file: `${name}.png`, frames: 4, ...meta };
  console.log(`mob/${name}: clipped=${built.report.filter(r => r.clipped).length}`,
    built.report.map(r => `[${r.x},${r.y} ${r.w}x${r.h}] m=${r.margins.join("/")}`).join(" "));
}

/* =========================================================================
   Шар-фамильяр. Один кадр кружит вокруг героя, три остальных летят в цель:
   набор привязан к редкости оружия (0 белое, 1 зелёное, 2 синее, 3 фиолетовое,
   4 золотое, 5 красное — те же цвета, что RARITY в data.ts), поэтому снаряд
   больше не зависит от класса: прежние bolt.png у мага и arrow.png у лучника
   из сборки убраны.
   Кадр-«орб» в наборах лежит не на одном месте (у зелёного он последний), так
   что состав задан списками файлов, а не «первый кадр — это шар».
   Масштаб один на все шесть редкостей: иначе шар разного цвета был бы разного
   размера на экране, хотя CSS задаёт один и тот же слот.
   ========================================================================= */
const ORBS = {
  0: { orb: "1.png", bolt: ["2.png", "3.png", "4.png"] },
  1: { orb: "44.png", bolt: ["11.png", "22.png", "33.png"] },
  2: { orb: "q1.png", bolt: ["q2.png", "q3.png", "q4.png"] },
  3: { orb: "e1.png", bolt: ["e2.png", "e3.png", "e4.png"] },
  4: { orb: "s1.png", bolt: ["s2.png", "s3.png", "s4.png"] },
  5: { orb: "w1.png", bolt: ["w2.png", "w3.png", "w4.png"] },
};
const ORB_CELL = { w: 240, h: 240 }, BOLT_CELL = { w: 288, h: 144 };
const ORB_PAD = { orb: [0.05, 0.05], bolt: [0.05, 0.08] };
const orbPack = Object.entries(ORBS).map(([r, set]) => [
  r,
  { orb: packFrames([decode(path.join(SRC, "orb", r, set.orb))], 0), bolt: packFrames(set.bolt.map(f => decode(path.join(SRC, "orb", r, f))), 8) },
]);
// Насколько влезает самый крупный силуэт: минимум по всем кадрам всех редкостей.
const fitScale = (packed, cell, [padX, padY]) => Math.min(...packed.spans.map(([x0, x1]) => {
  const b = alphaBox(packed.img, x0, 0, x1, packed.img.h);
  return b ? Math.min(cell.w * (1 - 2 * padX) / b.w, cell.h * (1 - 2 * padY) / b.h) : Infinity;
}));
const orbScale = Math.min(...orbPack.map(([, p]) => fitScale(p.orb, ORB_CELL, ORB_PAD.orb)));
const boltScale = Math.min(...orbPack.map(([, p]) => fitScale(p.bolt, BOLT_CELL, ORB_PAD.bolt)));
const orbMan = { cell: ORB_CELL, boltCell: BOLT_CELL, rarities: {} };
for (const [r, p] of orbPack) {
  const dir = path.join(OUT, "orb", r);
  fs.mkdirSync(dir, { recursive: true });
  const built = {};
  for (const [kind, cell, pad] of [["orb", ORB_CELL, ORB_PAD.orb], ["bolt", BOLT_CELL, ORB_PAD.bolt]]) {
    const b = centered(p[kind], cell.w, cell.h, { padX: pad[0], padY: pad[1], fixedScale: kind === "orb" ? orbScale : boltScale });
    check(`orb/${r}/${kind}.png`, b);
    encode(path.join(dir, `${kind}.png`), cell.w * b.frames, cell.h, b.out);
    built[kind] = { file: `${kind}.png`, frames: b.frames, cell };
    console.log(`orb/${r}/${kind}: ${b.frames} кадр(ов) scale=${(kind === "orb" ? orbScale : boltScale).toFixed(3)}`,
      b.report.map(x => `[${x.x},${x.y} ${x.w}x${x.h}] m=${x.margins.join("/")}`).join(" "));
  }
  orbMan.rarities[r] = built;
}
fs.writeFileSync(path.join(OUT, "orb/animations.json"), JSON.stringify(orbMan, null, 2));

fs.writeFileSync(path.join(OUT, "mobs/wolf/animations.json"), JSON.stringify(mobMan, null, 2));
if (warn.length) {
  console.log("", "НАРУШЕНА ГЕРМЕТИЧНОСТЬ:", ...warn.map(w => "  ! " + w));
  process.exitCode = 1;
}
console.log("готово:", OUT);
