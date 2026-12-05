import zlib from "node:zlib";
import fs from "node:fs";

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

/** Декодирование RGBA8 non-interlaced PNG в {w,h,data:Uint8Array rgba}. */
export function decode(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(12) !== 0x49484452) throw new Error("not png: " + file);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  const depth = buf[24], color = buf[25], inter = buf[28];
  if (depth !== 8 || inter !== 0) throw new Error(`unsupported png ${file} depth=${depth} inter=${inter}`);
  const chans = color === 6 ? 4 : color === 2 ? 3 : color === 0 ? 1 : color === 4 ? 2 : null;
  if (!chans) throw new Error("unsupported color type " + color + " in " + file);
  const idat = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    if (type === "IDAT") idat.push(buf.subarray(off + 8, off + 8 + len));
    if (type === "IEND") break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = chans, stride = w * bpp;
  const out = new Uint8Array(w * h * 4);
  let pos = 0;
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[pos++];
    const line = raw.subarray(pos, pos + stride);
    pos += stride;
    const cur = new Uint8Array(stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v;
      switch (filter) {
        case 0: v = line[x]; break;
        case 1: v = line[x] + a; break;
        case 2: v = line[x] + b; break;
        case 3: v = line[x] + ((a + b) >> 1); break;
        case 4: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
        default: throw new Error("bad filter " + filter);
      }
      cur[x] = v & 255;
    }
    prev = cur;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, j = x * bpp;
      out[i] = cur[j]; out[i + 1] = cur[j + 1]; out[i + 2] = cur[j + 2];
      out[i + 3] = chans === 4 ? cur[j + 3] : chans === 2 ? cur[j + 1] : 255;
    }
  }
  return { w, h, data: out };
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([td, data])));
  return Buffer.concat([len, td, data, crc]);
}

/** Кодирование rgba-буфера в PNG: адаптивный фильтр по строкам (критерий MSAD). */
export function encode(file, w, h, data) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = w * 4;
  const rows = [];
  for (let y = 0; y < h; y++) {
    const cur = data.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? data.subarray((y - 1) * stride, y * stride) : new Uint8Array(stride);
    let best = null, bestScore = Infinity;
    for (let f = 0; f <= 4; f++) {
      const line = Buffer.alloc(stride);
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= 4 ? cur[x - 4] : 0, b = prev[x], c = x >= 4 ? prev[x - 4] : 0;
        let v;
        switch (f) {
          case 0: v = cur[x]; break;
          case 1: v = cur[x] - a; break;
          case 2: v = cur[x] - b; break;
          case 3: v = cur[x] - ((a + b) >> 1); break;
          default: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
            v = cur[x] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
        }
        v = v & 255;
        line[x] = v;
        score += v > 128 ? 256 - v : v;
      }
      if (score < bestScore) { bestScore = score; best = { f, line }; }
    }
    rows.push(Buffer.concat([Buffer.from([best.f]), best.line]));
  }
  const raw = Buffer.concat(rows);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  fs.writeFileSync(file, Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
}

/** Прозрачный фон magenta/white -> alpha; возвращает число «съеденных» пикселей для контроля. */
export function keyOut(img, mode = "magenta") {
  const { w, h, data } = img;
  let kept = 0, eaten = 0;
  const isBg = (i) => {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (mode === "magenta") return g < 90 && r > 120 && b > 120;
    return r > 236 && g > 236 && b > 236; // white
  };
  for (let i = 0; i < data.length; i += 4) {
    if (isBg(i)) { data[i + 3] = 0; eaten++; continue; }
    kept++;
    if (mode === "magenta") {
      // despill: убираем розовый наброс с края полупрозрачных пикселей
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r > g + 40 && b > g + 40) {
        data[i] = Math.round(g + (r - g) * 0.45);
        data[i + 2] = Math.round(g + (b - g) * 0.45);
      }
    }
  }
  return { kept, eaten };
}

/**
 * Горизонтальное зеркало столбцов [x0,x1). Разворот только внутри одного
 * кадра: если зеркалить всю ленту, порядок кадров поедет задом наперёд, и
 * «смерть» превратится в воскрешение.
 */
export function mirror(img, x0, x1) {
  const { w, h, data } = img;
  for (let y = 0; y < h; y++)
    for (let a = x0, b = x1 - 1; a < b; a++, b--) {
      const ia = (y * w + a) * 4, ib = (y * w + b) * 4;
      for (let c = 0; c < 4; c++) { const t = data[ia + c]; data[ia + c] = data[ib + c]; data[ib + c] = t; }
    }
  return img;
}

/** Альфа-ограничивающий прямоугольник внутри прямоугольника [x0,y0,x1,y1]. */
export function alphaBox(img, x0, y0, x1, y1) {
  const { w, data } = img;
  let minX = x1, minY = y1, maxX = x0 - 1, maxY = y0 - 1, area = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (data[(y * w + x) * 4 + 3] > 8) { area++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  }
  if (maxX < minX) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area };
}

/**
 * Нормализация кадра: берёт alpha-bbox источника, вписывает его в безопасную
 * область цели с фиксированным отступом и привязкой по линии ног. Так пиксели
 * не выходят за ячейку и не обрезаются, а кадры не «прыгают» друг относительно друга.
 */
export function fitFrame(src, cellW, cellH, opts = {}) {
  const { pad = 0.06, baseline = 0.94, maxScale = 1 } = opts;
  const box = alphaBox(src, 0, 0, src.w, src.h);
  const out = new Uint8Array(cellW * cellH * 4);
  if (!box) return { out, box: null };
  const safeW = Math.round(cellW * (1 - 2 * pad)), safeH = Math.round(cellH * (1 - 2 * pad));
  const s = Math.min(safeW / box.w, safeH / box.h) * maxScale;
  const dw = Math.max(1, Math.round(box.w * s)), dh = Math.max(1, Math.round(box.h * s));
  const dx = Math.round((cellW - dw) / 2);
  const dy = Math.round(cellH * baseline - dh);
  for (let y = 0; y < dh; y++) {
    const sy = box.y + Math.min(src.h - 1 - box.y, (y / s) | 0);
    for (let x = 0; x < dw; x++) {
      const sx = box.x + Math.min(src.w - 1 - box.x, (x / s) | 0);
      const si = (sy * src.w + sx) * 4, di = ((dy + y) * cellW + dx + x) * 4;
      out[di] = src.data[si]; out[di + 1] = src.data[si + 1];
      out[di + 2] = src.data[si + 2]; out[di + 3] = src.data[si + 3];
    }
  }
  return { out, box, placed: { x: dx, y: dy, w: dw, h: dh } };
}

/** Уменьшение средним по «ящику» с учётом альфы: без мыла и без тёмной каймы. */
export function resizeArea(img, w, h) {
  const out = new Uint8Array(w * h * 4);
  const sx = img.w / w, sy = img.h / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.min(img.h, Math.max(y0 + 1, Math.ceil((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.min(img.w, Math.max(x0 + 1, Math.ceil((x + 1) * sx)));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * img.w + xx) * 4, al = img.data[i + 3] / 255;
        r += img.data[i] * al; g += img.data[i + 1] * al; b += img.data[i + 2] * al; a += al; n++;
      }
      const di = (y * w + x) * 4;
      if (a <= 0) continue;
      out[di] = Math.round(r / a); out[di + 1] = Math.round(g / a);
      out[di + 2] = Math.round(b / a); out[di + 3] = Math.round(255 * a / n);
    }
  }
  return { w, h, data: out };
}

/** Билинейное уменьшение целого изображения. */
export function resample(img, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) * img.h / h - 0.5, y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(img.h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) * img.w / w - 0.5, x0 = Math.max(0, Math.floor(fx)), x1 = Math.min(img.w - 1, x0 + 1), tx = fx - x0;
      const di = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const p = (xx, yy) => img.data[(yy * img.w + xx) * 4 + c];
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        // преумножение на alpha, чтобы края не темнели
        const a00 = p(x0, y0) ? 1 : 0, a10 = p(x1, y0) ? 1 : 0, a01 = p(x0, y1) ? 1 : 0, a11 = p(x1, y1) ? 1 : 0;
        const num = p(x0, y0) * a00 * w00 + p(x1, y0) * a10 * w10 + p(x0, y1) * a01 * w01 + p(x1, y1) * a11 * w11;
        const den = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
        out[di + c] = den > 0 ? Math.round(num / den) : 0;
      }
    }
  }
  return { w, h, data: out };
}
