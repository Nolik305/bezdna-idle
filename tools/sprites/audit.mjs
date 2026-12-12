// Аудит спрайтов мобов и боссов: во сколько пикселей арт выходит на экран,
// влезает ли в свой бокс на арене, сколько воздуха остаётся, размер относительно
// героя и остаток пурпура от keyOut.
//
// Герметичность build.mjs ловит только на тех листах, которые сам собирает.
// Статика мобов (public/sprites/mobs/mob_NNN.png) приходит из intake напрямую,
// и в ней ничего не проверяется. Запуск: node tools/sprites/audit.mjs
import fs from "node:fs";
import path from "node:path";
import { decode } from "./png.mjs";

const DIR = "public/sprites/mobs";
const SRC = fs.readFileSync("src/game/sprites.ts", "utf8");
// Боксы: BattleScreen.tsx:122-123 (герой 96x128, моб 128, босс 144), RunScreen.tsx:168 (босс 160).
const BOX = { mob: 128, boss: 144, hero: 128 };
// Рендер: art.tsx — img без явных размеров, min-w-0/min-h-0 + max-w-full + max-h-[92%] у босса.
// То есть contain без апскейла, а ширина остаётся до 100% бокса.
const BOSS_FILL = 0.92;
// Надбавка статики на арене (art.tsx, MOB_ARENA_SCALE): арт мобов приходит из
// интейка не выше 92 px, без неё тварь читается мельче героини, которая
// рисуется лентой на весь слот.
const MOB_SCALE = 1.2;
// Паддинг арены (px-5 в BattleStage): вбок статика выступать может — это не
// обрезка, панель резает только сверху.
const ARENA_PAD = 20;

const used = new Map();
const bossBlock = SRC.match(/const BOSS_ELEM[^}]*}/s)[0];
for (const [, key, n] of bossBlock.matchAll(/(\w+):\s*(\d+)/g)) used.set(Number(n), { key, boss: true });
const mobBlock = SRC.match(/const MOB_ELEM[^;]*};/s)[0];
for (const [, key, body] of mobBlock.matchAll(/(\w+):\s*\{([^}]*)\}/g)) {
  for (const [, n] of body.matchAll(/:\s*(\d+)/g)) used.set(Number(n), { key, boss: false });
}

/** Съеденный keyOut фон остаётся пурпурным при малой альфе; #FF00FF, а не фиолет арт. */
function residue(data) {
  let hidden = 0, fringe = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0 || a > 200) continue;
    if (data[i] > 190 && data[i + 2] > 190 && data[i + 1] < 90) {
      if (a <= 8) hidden++; else fringe++;
    }
  }
  return { hidden, fringe };
}

const rows = [];
for (const [n, info] of [...used].sort((a, b) => a[0] - b[0])) {
  const file = path.join(DIR, `mob_${String(n).padStart(3, "0")}.png`);
  if (!fs.existsSync(file)) { rows.push({ n, ...info, missing: true }); continue; }
  const img = decode(file);
  const slot = info.boss ? BOX.boss : BOX.mob;
  const k = Math.min(1, slot * (info.boss ? BOSS_FILL : 1) / img.h, slot / img.w);
  // Надбавка живёт на обёртке (transform-origin bottom center), поэтому ноги
  // остаются на полу, а корпус растёт вверх и вбок от центра слота.
  const s = info.boss ? 1 : MOB_SCALE;
  const { hidden, fringe } = residue(img.data);
  const pw = Math.round(img.w * k * s), ph = Math.round(img.h * k * s);
  rows.push({
    n, ...info, w: img.w, h: img.h, slot, s, pw, ph,
    // Что рисовалось до min-w-0/min-h-0: max-width связывал, а высота уходила за бокс.
    oldH: Math.round(img.h * Math.min(1, slot / img.w)),
    air: Math.round(slot - ph),
    spillW: Math.max(0, pw - slot),
    fits: ph <= slot + 0.5 && pw <= slot + ARENA_PAD * 2 + 0.5,
    hidden, fringe,
  });
}

const fmt = r => `mob_${String(r.n).padStart(3, "0")} ${r.key.padEnd(13)}${r.boss ? "БОСС " : "     "}`
  + `исход ${String(r.w).padStart(3)}x${String(r.h).padStart(3)} → на экране ${String(r.pw).padStart(3)}x${String(r.ph).padStart(3)}`
  + (r.s > 1 ? ` x${r.s}` : "")
  + ` в боксе ${r.slot} (воздух ${String(r.air).padStart(4)}px)`
  + (r.spillW ? `  вбок +${r.spillW}px` : "")
  + (r.oldH > r.slot ? `  [без min-h-0 лез на ${r.oldH}px]` : "")
  + (r.fringe ? `  видимый пурпур: ${r.fringe}` : "") + (r.hidden ? `  под alpha≤8: ${r.hidden}` : "");

const overflow = rows.filter(r => !r.missing && !r.fits);
const spill = rows.filter(r => r.oldH > r.slot);
const side = rows.filter(r => r.spillW > 0);
const fringe = rows.filter(r => r.fringe > 0);
const hidden = rows.filter(r => r.hidden > 0);

console.log(`\n### не влезает в бокс даже с clamp: ${overflow.length}`);
for (const r of overflow) console.log("  " + fmt(r));
console.log(`\n### лез за бокс без min-w-0/min-h-0 (этим и лечится): ${spill.length}`);
for (const r of spill) console.log("  " + fmt(r));
console.log(`\n### выступает вбок за слот (норма до +${ARENA_PAD * 2}px, это паддинг арены): ${side.length}`);
for (const r of side.slice(0, 8)) console.log("  " + fmt(r));
console.log(`\n### видимый пурпурный ореол (alpha 9-200): ${fringe.length}`);
for (const r of fringe) console.log("  " + fmt(r));
console.log(`\n### пурпур под почти нулевой альфой (чистка, не видно): ${hidden.length}`);
for (const r of hidden) console.log("  " + fmt(r));
const missing = rows.filter(r => r.missing);
if (missing.length) console.log(`\n### отсутствуют файлы: ${missing.map(r => r.n).join(", ")}`);

// Иерархия размеров: силуэт должен читаться «моб < герой < босс», а не «всё одно».
for (const role of [false, true]) {
  const g = rows.filter(r => !r.missing && r.boss === role).sort((a, b) => b.ph - a.ph);
  const med = g[Math.floor(g.length / 2)]?.ph ?? 0;
  console.log(`\n### ${role ? "боссы" : "мобы"}: медиана высоты ${med}px, герой ${BOX.hero}px, топ-5 и дно-3`);
  for (const r of [...g.slice(0, 5), ...g.slice(-3)]) {
    console.log(`  ${fmt(r)}  ×${(med ? r.ph / med : 0).toFixed(2)} от медианы, ${(r.ph / BOX.hero).toFixed(2)} от героя`);
  }
}
console.log(`\nвсего проверено ${rows.filter(r => !r.missing).length} спрайтов (мобы ${rows.filter(r => !r.boss && !r.missing).length}, боссы ${rows.filter(r => r.boss && !r.missing).length})`);