import fs from "node:fs";
import path from "node:path";
import { decode, encode, keyOut, alphaBox, fitFrame, resample } from "./png.mjs";

/*
 * Нарезка листа поз (cols × rows ячеек) на кадры.
 *
 * Генератор ставит фикстуру в центр ячейки, но ширина и высота фигуры гуляют:
 * между соседними кадрами иногда остаётся 1 px пустого жёлоба. Резать ровно по
 * границе ячейки нельзя — половина конечности уедет в соседний кадр. Поэтому
 * каждая граница сдвигается к ближайшей полностью пустой колонке (строке):
 * такой разрез гарантированно не рассекает ни один пиксель.
 */

/** Засветка по столбцам и строкам (в пикселях контента на линию), по альфе. */
function ink(img) {
  const col = new Int32Array(img.w), row = new Int32Array(img.h);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (img.data[(y * img.w + x) * 4 + 3] <= 8) continue;
    col[x]++; row[y]++;
  }
  return { col, row };
}

/**
 * Границы n полос: nominal ± поиск ближайшей пустой линии. Возвращает пары
 * [start, end) и диагноз — нашёлся ли пустой жёлоб или пришлось встать в
 * локальный минимум (значит кадр реально залез на соседа).
 */
function cuts(profile, size, n, search) {
  const bounds = [0];
  const diag = [];
  for (let k = 1; k < n; k++) {
    const ideal = Math.round((size / n) * k);
    const lo = Math.max(bounds[k - 1] + 4, ideal - search);
    const hi = Math.min(size - 4, ideal + search);
    let at = -1;
    for (let d = 0; d <= search; d++) {
      for (const x of [ideal - d, ideal + d]) {
        if (x < lo || x > hi) continue;
        if (profile[x] === 0) { at = x; break; }
      }
      if (at >= 0) break;
    }
    let clean = at >= 0;
    if (!clean) {
      let best = ideal, bestV = Infinity;
      for (let x = lo; x <= hi; x++) if (profile[x] < bestV) { bestV = profile[x]; best = x; }
      at = best;
    }
    bounds.push(at);
    diag.push({ k, ideal, at, drift: at - ideal, clean });
  }
  bounds.push(size);
  return { spans: bounds.slice(0, -1).map((v, i) => [v, bounds[i + 1]]), diag };
}

export function sliceSheet(file, { cols = 4, rows = 2, search = 160, snap = true } = {}) {
  const img = decode(file);
  keyOut(img, "magenta");
  defringe(img);
  const { col, row } = ink(img);
  const band = (profile, size, n) => snap ? cuts(profile, size, n, search)
    : { spans: Array.from({ length: n }, (_, k) => [Math.round(size / n * k), Math.round(size / n * (k + 1))]), diag: [] };
  const cx = band(col, img.w, cols);
  const cy = band(row, img.h, rows);
  const frames = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const [x0, x1] = cx.spans[c], [y0, y1] = cy.spans[r];
    const box = alphaBox(img, x0, y0, x1, y1);
    frames.push({ i: frames.length, region: { x0, y0, x1, y1 }, box });
  }
  return { img, frames, diag: { cols: cx.diag, rows: cy.diag } };
}

/** Кадр → тайловый PNG cellW×cellH с общим якорем по линии ног. */
export function frameToTile(sliced, index, cellW, cellH, opts = {}) {
  const f = sliced.frames[index];
  const tile = { w: f.region.x1 - f.region.x0, h: f.region.y1 - f.region.y0, data: new Uint8Array((f.region.x1 - f.region.x0) * (f.region.y1 - f.region.y0) * 4) };
  for (let y = 0; y < tile.h; y++) {
    const sy = f.region.y0 + y;
    for (let x = 0; x < tile.w; x++) {
      const si = (sy * sliced.img.w + f.region.x0 + x) * 4, di = (y * tile.w + x) * 4;
      tile.data[di] = sliced.img.data[si]; tile.data[di + 1] = sliced.img.data[si + 1];
      tile.data[di + 2] = sliced.img.data[si + 2]; tile.data[di + 3] = sliced.img.data[si + 3];
    }
  }
  const { out } = fitFrame(tile, cellW, cellH, opts);
  return { w: cellW, h: cellH, data: out };
}

/**
 * Сколько кадров залезает на свою границу реза (значит часть фигуры уедет в
 * соседний кадр) и сколько обрезано краем самого листа.
 */
export function bleed(frames, cols, rows, sheetW, sheetH) {
  let inner = 0, edge = 0;
  for (const f of frames) {
    if (!f.box) continue;
    const { x0, x1, y0, y1 } = f.region, b = f.box;
    const c = f.i % cols, r = Math.floor(f.i / cols);
    if (c > 0 && b.x <= x0) inner++;
    else if (c === 0 && b.x <= 0) edge++;
    if (c < cols - 1 && b.x + b.w >= x1) inner++;
    else if (c === cols - 1 && b.x + b.w >= sheetW) edge++;
    if (r > 0 && b.y <= y0) inner++;
    else if (r === 0 && b.y <= 0) edge++;
    if (r < rows - 1 && b.y + b.h >= y1) inner++;
    else if (r === rows - 1 && b.y + b.h >= sheetH) edge++;
  }
  return { inner, edge };
}

/**
 * Снимает пурпурный нимб после keyOut: генератор рисует вокруг фикстуры мягкое
 * розовое свечение, и на тёмной арене оно читается как лиловая обводка. Убираем
 * откровенно пурпурные пиксели, затем полупрозрачное кольцо в один пиксель вдоль
 * прозрачного, и добиваем розовый наброс на оставшемся крае.
 */
export function defringe(img, ring = 2) {
  const { w, h, data } = img;
  // расстояние до прозрачного (городская блокировка, два прохода): 0 = сам пуст
  const d = new Int32Array(w * h).fill(1e9);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!data[i * 4 + 3] || x === 0 || y === 0 || x === w - 1 || y === h - 1) d[i] = 0;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0 && d[i - 1] + 1 < d[i]) d[i] = d[i - 1] + 1;
    if (y > 0 && d[i - w] + 1 < d[i]) d[i] = d[i - w] + 1;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1 && d[i + 1] + 1 < d[i]) d[i] = d[i + 1] + 1;
    if (y < h - 1 && d[i + w] + 1 < d[i]) d[i] = d[i + w] + 1;
  }
  const magentaish = (i) => data[i] > 100 && data[i + 2] > 100 && data[i] - data[i + 1] > 36 && data[i + 2] - data[i + 1] > 36;
  let cut = 0, spill = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (!data[i + 3] || d[y * w + x] > ring) continue;
    if (magentaish(i)) { data[i + 3] = 0; cut++; continue; }
    const g = data[i + 1];
    if (data[i] > g + 24) { data[i] = Math.round(g + (data[i] - g) * 0.35); spill++; }
    if (data[i + 2] > g + 24) data[i + 2] = Math.round(g + (data[i + 2] - g) * 0.35);
  }
  return { cut, spill };
}

/** Кадр чист: его силуэт не упирается в линию реза (иначе в тайл попадёт кусок соседа). */
function touchesCut(f, cols, rows) {
  if (!f.box) return true;
  const { x0, x1, y0, y1 } = f.region, b = f.box;
  const c = f.i % cols, r = Math.floor(f.i / cols);
  if (c > 0 && b.x <= x0) return true;
  if (c < cols - 1 && b.x + b.w >= x1) return true;
  if (r > 0 && b.y <= y0) return true;
  if (r < rows - 1 && b.y + b.h >= y1) return true;
  return false;
}

/**
 * Тесный крой кадра с масштабированием под max px по большей стороне: такие же
 * силуэты лежат и в static-библиотеке мобов, поэтому тайлы вписываются в тот же
 * слот без полей.
 */
export function tightTile(s, index, max) {
  const f = s.frames[index];
  if (!f.box) return null;
  const { x0, y0 } = f.region, b = f.box;
  const w = b.w, h = b.h;
  const crop = { w, h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = ((b.y + y) * s.img.w + b.x + x) * 4, di = (y * w + x) * 4;
    crop.data[di] = s.img.data[si]; crop.data[di + 1] = s.img.data[si + 1];
    crop.data[di + 2] = s.img.data[si + 2]; crop.data[di + 3] = s.img.data[si + 3];
  }
  const s2 = Math.min(1, max / Math.max(w, h));
  const tile = s2 >= 1 ? crop : resample(crop, Math.max(1, Math.round(w * s2)), Math.max(1, Math.round(h * s2)));
  // Кайму снимаем уже после уменьшения: ресемпл подтягивает пурпур со второго
  // ряда, и почищенное «до» снова оборачивается лиловым ореолом.
  defringe(tile, 2);
  return tile;
}

const argv = process.argv.slice(2);
// Инструмент можно импортировать из сборщика ассетов: CLI-блок живёт только при прямом запуске.
const cli = (process.argv[1] || "").replace(/\\/g, "/").endsWith("tools/sprites/sheet.mjs");
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };

if (cli && flag("report")) {
  const dir = flag("report");
  const cell = (flag("cell") || "160x200").split("x").map(Number);
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith(".png")).sort()) {
    const s = sliceSheet(path.join(dir, f), { search: Number(flag("search") || 200) });
    const naive = bleed(sliceSheet(path.join(dir, f), { snap: false }).frames, 4, 2, s.img.w, s.img.h);
    const snapped = bleed(s.frames, 4, 2, s.img.w, s.img.h);
    const dirty = [...s.diag.cols, ...s.diag.rows].filter(d => !d.clean);
    const drift = s.diag.cols.map(d => d.drift).join(",");
    const sizes = s.frames.map(fr => (fr.box ? `${fr.box.w}x${fr.box.h}` : "EMPTY"));
    console.log(`${f.padEnd(17)} bleed naive=${naive.inner}→snap=${snapped.inner} (край листа ${naive.edge}/${snapped.edge}) ` +
      `${dirty.length ? `швов без жёлоба: ${dirty.length}` : "жёлоба найдены"}  colDrift[${drift}]  ${sizes.join(" ")}`);
    if (flag("out")) {
      fs.mkdirSync(flag("out"), { recursive: true });
      const t = frameToTile(s, Number(flag("frame") || 0), cell[0], cell[1], { pad: 0.08, baseline: 0.94 });
      encode(path.join(flag("out"), `${path.basename(f, ".png")}_${flag("frame") || 0}.png`), t.w, t.h, t.data);
    }
  }
}

// Статичный тайл из листа: берётся самый крупный кадр, силуэт которого не
// пересекает линию реза. Если чистых нет — лист не разрезать, нужен перевыпуск.
if (cli && flag("tiles")) {
  const dir = flag("tiles"), out = flag("out"), max = Number(flag("max") || 160);
  const cols = Number(flag("cols") || 4), rows = Number(flag("rows") || 2);
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith(".png")).sort()) {
    const s = sliceSheet(path.join(dir, f), { cols, rows, search: Number(flag("search") || 200) });
    const clean = s.frames.filter(fr => !touchesCut(fr, cols, rows) && fr.box)
      .sort((a, b) => b.box.h - a.box.h || b.box.w - a.box.w);
    if (!clean.length) { console.log(`${path.basename(f, ".png").padEnd(16)} ЧИСТЫХ КАДРОВ НЕТ — все залезают на шов`); continue; }
    const pick = clean[0];
    const t = tightTile(s, pick.i, max);
    encode(path.join(out, `${path.basename(f, ".png")}.png`), t.w, t.h, t.data);
    console.log(`${path.basename(f, ".png").padEnd(16)} кадр ${pick.i} → ${t.w}x${t.h} (чистых ${clean.length}/8, ${s.frames.length - clean.length} на шве)`);
  }
}
