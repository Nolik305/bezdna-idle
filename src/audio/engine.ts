// Звуковая подсистема: всё синтезируется на Web Audio, без файлов — бандл
// остаётся лёгким, звук работает офлайн и в VK WebView. Живёт только в клиенте:
// server/state-simulator импортирует src/game/*, поэтому сюда браузерные API
// не попадают.

export interface AudioPrefs {
  music: number; // громкость фоновой музыки, 0..1
  sfx: number; // громкость звуковых эффектов, 0..1
  muted: boolean; // общий мьют поверх громкостей
}

export const DEFAULT_AUDIO_PREFS: AudioPrefs = { music: 0.35, sfx: 0.6, muted: false };

const PREFS_KEY = "bezdna-audio";

/** Обрезка громкости к диапазону 0..1; не-число откатывается к запасному значению. */
export function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.min(1, Math.max(0, n));
}

/** Разбор сохранённых настроек: мусор и неполные объекты не роняют звук. */
export function parseAudioPrefs(raw: string | null): AudioPrefs {
  if (!raw) return { ...DEFAULT_AUDIO_PREFS };
  try {
    const o = JSON.parse(raw) as Partial<AudioPrefs>;
    return {
      music: clamp01(o.music, DEFAULT_AUDIO_PREFS.music),
      sfx: clamp01(o.sfx, DEFAULT_AUDIO_PREFS.sfx),
      muted: o.muted === true,
    };
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

// Тосты сыпятся пачками (офлайн-начисление, автопродажа) — без паузы между
// сигналами получается пулемёт. Важные события звучат чаще фоновых.
const TOAST_COOLDOWN_MS: Record<string, number> = {
  gold: 5000,
  loot: 5000,
  info: 3000,
  warn: 1500,
  gem: 1500,
};

export function toastCooldownMs(kind: string): number {
  return TOAST_COOLDOWN_MS[kind] ?? 3000;
}

/** Игрок только что коснулся экрана — браузеры разрешают звук лишь после жеста. */
let unlocked = false;
let ctx: AudioContext | null = null;
let musicGain: GainNode | null = null;
let sfxGain: GainNode | null = null;

let prefs: AudioPrefs = loadPrefs();
const listeners = new Set<() => void>();

function loadPrefs(): AudioPrefs {
  if (typeof localStorage === "undefined") return { ...DEFAULT_AUDIO_PREFS };
  try {
    return parseAudioPrefs(localStorage.getItem(PREFS_KEY));
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

export function getAudioPrefs(): AudioPrefs {
  return prefs;
}

export function subscribeAudioPrefs(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function setAudioPrefs(patch: Partial<AudioPrefs>): void {
  prefs = {
    music: clamp01(patch.music, prefs.music),
    sfx: clamp01(patch.sfx, prefs.sfx),
    muted: patch.muted ?? prefs.muted,
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Приватный режим — просто не переживаем настройки между сессиями.
    }
  }
  applyVolumes();
  syncMusicWithPrefs();
  for (const l of listeners) l();
}

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC: typeof AudioContext | undefined =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    musicGain = ctx.createGain();
    sfxGain = ctx.createGain();
    musicGain.connect(ctx.destination);
    sfxGain.connect(ctx.destination);
    applyVolumes();
  }
  return ctx;
}

function applyVolumes(): void {
  if (!ctx || !musicGain || !sfxGain) return;
  const now = ctx.currentTime;
  // Плавная смена громкости, чтобы ползунок не щёлкал.
  musicGain.gain.setTargetAtTime(prefs.muted ? 0 : prefs.music, now, 0.05);
  sfxGain.gain.setTargetAtTime(prefs.muted ? 0 : prefs.sfx, now, 0.05);
}

/** Вызывается по первому касанию экрана — разблокирует аудио и запускает музыку. */
export function unlockAudio(): void {
  const c = ensureCtx();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  if (!unlocked) {
    unlocked = true;
    syncMusicWithPrefs();
  }
}

function syncMusicWithPrefs(): void {
  const wantMusic =
    unlocked && !prefs.muted && prefs.music > 0 && typeof document !== "undefined" && !document.hidden;
  if (wantMusic) startMusic();
  else stopMusic();
}

/* ================= звуковые эффекты ================= */

function blip(
  c: AudioContext,
  dest: AudioNode,
  freq: number,
  dur: number,
  gain: number,
  when = 0,
  type: OscillatorType = "sine",
  slideTo?: number,
): void {
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const lastToastAt = new Map<string, number>();
let lastAnySoundAt = 0;

/**
 * Сигнал уведомления по типу тоста. force — для кнопки «проверить звук»,
 * она игнорирует анти-спам паузы.
 */
export function playToastSound(kind: string, force = false): void {
  if (!unlocked || prefs.muted || prefs.sfx <= 0) return;
  const now = Date.now();
  if (!force) {
    if (now - lastAnySoundAt < 250) return;
    if (now - (lastToastAt.get(kind) ?? 0) < toastCooldownMs(kind)) return;
  }
  lastToastAt.set(kind, now);
  lastAnySoundAt = now;
  const c = ensureCtx();
  if (!c || !sfxGain) return;
  switch (kind) {
    case "gold":
      // Монетки: короткое восходящее арпеджио.
      blip(c, sfxGain, 523.25, 0.1, 0.07, 0, "triangle");
      blip(c, sfxGain, 659.25, 0.1, 0.07, 0.07, "triangle");
      blip(c, sfxGain, 783.99, 0.14, 0.07, 0.14, "triangle");
      break;
    case "loot":
      // Дроп: мягкий аккорд с искрой сверху.
      blip(c, sfxGain, 440, 0.3, 0.075);
      blip(c, sfxGain, 660, 0.35, 0.05, 0.02);
      blip(c, sfxGain, 1318.5, 0.5, 0.022, 0.1);
      break;
    case "warn":
      // Предупреждение: низкий нисходящий гудок.
      blip(c, sfxGain, 220, 0.32, 0.09, 0, "sawtooth", 130);
      break;
    case "gem":
      // Важное событие (уровень, достижение): колокольчик с обертоном.
      blip(c, sfxGain, 1046.5, 0.55, 0.055);
      blip(c, sfxGain, 1568, 0.45, 0.032, 0.04);
      break;
    default:
      // info: два мягких сигнала.
      blip(c, sfxGain, 660, 0.1, 0.07);
      blip(c, sfxGain, 880, 0.13, 0.06, 0.09);
  }
}

/* ================= боевые звуки ================= */

/**
 * Бой — это поток событий: на низких скоростях атаки числа летят несколько в
 * секунду. Поэтому у каждого голоса своя пауза, а не общий лимит: иначе первое
 * же попадание глушило бы крит и каст, и игрок переставал бы различать события.
 * Различимость — главная задача: у каждого голоса свой регистр и своя форма, а не
 * громкость.
 */
export type CombatSound =
  | "hit" | "crit" | "hurt" | "heal" | "kill" | "wave"
  | "skill:fire" | "skill:ice" | "skill:arrow" | "skill:nature" | "skill:arcane";

const COMBAT_COOLDOWN_MS: Record<CombatSound, number> = {
  hit: 210,
  crit: 380,
  hurt: 330,
  heal: 900,
  kill: 500,
  wave: 700,
  "skill:fire": 420,
  "skill:ice": 420,
  "skill:arrow": 300,
  "skill:nature": 420,
  "skill:arcane": 420,
};

const lastCombatAt = new Map<CombatSound, number>();

/** Пауза голоса, мс. Редкие события (крит, смерть волны) звучат реже частых. */
export function combatCooldownMs(kind: CombatSound): number {
  return COMBAT_COOLDOWN_MS[kind];
}

/** Короткий фильтр-шум: из него сделаны свисты, а не тоны. */
let noiseBuf: AudioBuffer | null = null;

function noiseSource(c: AudioContext, t: number, dur: number): AudioBufferSourceNode {
  if (!noiseBuf) {
    const len = Math.max(1, Math.floor(c.sampleRate * 0.7));
    noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 1;
  src.start(t);
  src.stop(t + dur + 0.02);
  return src;
}

/** Полосовой свист: шум, у которого фильтр проходитит сверху вниз (или наоборот). */
function sweep(
  c: AudioContext,
  dest: AudioNode,
  t: number,
  dur: number,
  gain: number,
  from: number,
  to: number,
  q = 1.2,
): void {
  const src = noiseSource(c, t, dur);
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + dur * 0.18);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(dest);
}

export function playCombatSound(kind: CombatSound): void {
  if (!unlocked || prefs.muted || prefs.sfx <= 0) return;
  const now = Date.now();
  if (now - (lastCombatAt.get(kind) ?? 0) < COMBAT_COOLDOWN_MS[kind]) return;
  lastCombatAt.set(kind, now);
  const c = ensureCtx();
  if (!c || !sfxGain) return;
  const d = sfxGain;
  switch (kind) {
    case "hit":
      // Рука: сухой короткий тук в нижнем среднем регистре. Никакого верха —
      // верх оставляет криту и навыкам.
      blip(c, d, 196, 0.075, 0.05, 0, "square", 130);
      break;
    case "crit":
      // Крит: тот же удар, но с звяканьем поверх — игрок слышит, что повезло.
      blip(c, d, 220, 0.09, 0.055, 0, "square", 150);
      blip(c, d, 1046.5, 0.16, 0.042, 0.01, "triangle", 1568);
      break;
    case "hurt":
      // По герою: глухой низкий удар + шум, читается как «мне досталось».
      blip(c, d, 130, 0.2, 0.085, 0, "sawtooth", 72);
      sweep(c, d, c.currentTime, 0.12, 0.045, 700, 180);
      break;
    case "heal":
      // Лечение: медленное восхождение, единственный восходящий голос в бою.
      blip(c, d, 392, 0.22, 0.05, 0, "sine", 587.33);
      blip(c, d, 587.33, 0.3, 0.04, 0.12, "sine", 784);
      break;
    case "kill":
      // Смерть твари: рассыпающийся вниз свист — финал волны слышно отдельно.
      sweep(c, d, c.currentTime, 0.3, 0.05, 1800, 320, 2.4);
      blip(c, d, 659.25, 0.22, 0.035, 0.04, "triangle", 247);
      break;
    case "wave":
      // Вход новой волны: два низких тона, ни на что в бою не похожи.
      blip(c, d, 110, 0.34, 0.06, 0, "sine", 165);
      blip(c, d, 165, 0.26, 0.04, 0.05);
      break;
    case "skill:fire":
      // Огонь: низкий рёв с поднимающимся шумом — тепло и объём.
      blip(c, d, 82, 0.42, 0.075, 0, "sawtooth", 124);
      sweep(c, d, c.currentTime, 0.36, 0.075, 320, 2400, 0.9);
      break;
    case "skill:ice":
      // Лёд: два стеклянных верха с интервалом — звон, а не гул.
      blip(c, d, 1568, 0.3, 0.045);
      blip(c, d, 2093, 0.42, 0.028, 0.05, "sine", 2637);
      break;
    case "skill:arrow":
      // Стрела: короткий плотный свист вниз — скорость, а не удар.
      sweep(c, d, c.currentTime, 0.16, 0.07, 3200, 900, 3.5);
      blip(c, d, 620, 0.08, 0.04, 0.02, "square", 380);
      break;
    case "skill:nature":
      // Природа: деревянный щипок с легкой неровностью — тёплый, средний регистр.
      blip(c, d, 294, 0.16, 0.06, 0, "triangle", 247);
      blip(c, d, 440, 0.24, 0.035, 0.07, "sine", 392);
      break;
    case "skill:arcane":
      // Аркана: пара расстроенных тонов, уезжающих вверх — «нечестивое» гудение.
      blip(c, d, 740, 0.44, 0.042, 0, "sine", 988);
      blip(c, d, 749, 0.44, 0.032, 0, "sine", 999);
      break;
  }
}

/** Имя эффекта навыка → голос каста. Неизвестный эффект звучит как аркана. */
export function combatSoundForEffect(effect: string | undefined): CombatSound {
  switch (effect) {
    case "fire": return "skill:fire";
    case "ice": return "skill:ice";
    case "arrow": return "skill:arrow";
    case "nature": return "skill:nature";
    default: return "skill:arcane";
  }
}

/* ================= фоновая музыка ================= */

// Фон idle-игры обязан не мешать читать цифры: восемь тактов ля-минора
// (Am–F–C–G–Em–Am–Dm–E) без ударных. Медленный пэд, арпеджио четвертями, редкая
// мелодия длинными нотами и бас на сильную долю. Планировщик с забегом отдаёт
// ноты Web Audio по абсолютному времени — без дрожания от setTimeout.

const BPM = 72;
const BEAT = 60 / BPM; // 0.833 с
const EIGHTH = BEAT / 2;
const SECTION_EIGHTHS = 64; // 8 тактов по 8 восьмых
const LOOKAHEAD = 0.4; // секунды планирования вперёд

interface Chord {
  root: number; // бас-нота, Гц
  pad: number[]; // пэд-войсинги
  arp: number[]; // тон арпеджио снизу вверх
}

const AM: Chord = { root: 110, pad: [220, 261.63, 329.63], arp: [220, 329.63, 440, 523.25] };
const F: Chord = { root: 87.31, pad: [174.61, 220, 261.63], arp: [174.61, 261.63, 349.23, 440] };
const C: Chord = { root: 130.81, pad: [196, 261.63, 329.63], arp: [196, 329.63, 392, 523.25] };
const G: Chord = { root: 98, pad: [196, 246.94, 293.66], arp: [196, 293.66, 392, 493.88] };
const EM: Chord = { root: 82.41, pad: [164.81, 196, 293.66], arp: [164.81, 246.94, 329.63, 392] };
const DM: Chord = { root: 73.42, pad: [146.83, 220, 261.63], arp: [146.83, 261.63, 349.23, 440] };
const E: Chord = { root: 82.41, pad: [207.65, 246.94, 329.63], arp: [164.81, 246.94, 329.63, 493.88] };

const CHORDS: Chord[] = [AM, F, C, G, EM, AM, DM, E];

// Арпеджио четвертями и всегда снизу вверх: движение есть, мелькания нет.
const ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, 3];

// Мелодия секции: [восьмая доля 0..63, длительность в битах, частота, Гц].
// Фразами по такту, между фразами пауза — фоном играет пауза, а не notes.
const MELODY: Array<[number, number, number]> = [
  [2, 2, 440], [6, 2, 523.25],
  [8, 3, 659.25], [13, 3, 523.25],
  [16, 4, 587.33], [22, 2, 659.25],
  [24, 3, 783.99], [29, 3, 659.25],
  [32, 2, 587.33], [36, 4, 493.88],
  [40, 3, 523.25], [45, 3, 440],
  [48, 2, 587.33], [52, 4, 523.25],
  [56, 2, 440], [60, 4, 493.88],
];
const MELODY_BY_POS = new Map<number, { beats: number; freq: number }>(
  MELODY.map(([pos, beats, freq]) => [pos, { beats, freq }]),
);

/** Атакующий щипок для арпеджио и баса. */
function pluck(
  c: AudioContext,
  dest: AudioNode,
  freq: number,
  t: number,
  gain: number,
  dur: number,
  type: OscillatorType = "triangle",
  filterFreq = 1500,
): OscillatorNode {
  const o = c.createOscillator();
  const g = c.createGain();
  const f = c.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = filterFreq;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f);
  f.connect(g);
  g.connect(dest);
  o.start(t);
  o.stop(t + dur + 0.05);
  return o;
}

/** Мелодический голос с вибрато — фразы, а не отдельные блипы. */
function sing(
  c: AudioContext,
  dest: AudioNode,
  echo: AudioNode,
  freq: number,
  t: number,
  dur: number,
): OscillatorNode {
  const o = c.createOscillator();
  const g = c.createGain();
  const vib = c.createOscillator();
  const vibG = c.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(freq, t);
  vib.frequency.value = 5.2;
  vibG.gain.value = freq * 0.006;
  vib.connect(vibG);
  vibG.connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.085, t + 0.07);
  g.gain.setValueAtTime(0.085, t + dur * 0.72);
  g.gain.linearRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(dest);
  g.connect(echo);
  vib.start(t);
  o.start(t);
  o.stop(t + dur + 0.05);
  vib.stop(t + dur + 0.05);
  return o;
}

/** Колокол с обертоном и эхом — редкий акцент поверх петли. */
function bell(c: AudioContext, dest: AudioNode, echo: AudioNode, freq: number, t: number): OscillatorNode {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.055, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
  o.connect(g);
  g.connect(dest);
  g.connect(echo);
  o.start(t);
  o.stop(t + 2.5);
  return o;
}

/** Пэд-аккорд: пары слегка расстроенных голосов с медленной атакой. */
function padChord(
  c: AudioContext,
  dest: AudioNode,
  freqs: number[],
  t: number,
  dur: number,
): OscillatorNode[] {
  const nodes: OscillatorNode[] = [];
  for (const f of freqs) {
    for (const det of [-4, 4]) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      o.detune.value = det;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.032, t + 0.9);
      g.gain.setValueAtTime(0.032, t + dur * 0.75);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 1.1);
      o.connect(g);
      g.connect(dest);
      o.start(t);
      o.stop(t + dur + 1.2);
      nodes.push(o);
    }
  }
  return nodes;
}

let musicStop: (() => void) | null = null;

function startMusic(): void {
  const c = ensureCtx();
  if (!c || !musicGain || musicStop) return;
  // Локальная ссылка: сужение null для модульной переменной не живёт в замыканиях.
  const out = musicGain;

  // Шины: тёплый фильтр пэдов с медленным дыханием и тихое эхо для голоса.
  const padFilter = c.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.value = 900;
  padFilter.connect(musicGain);
  const breath = c.createOscillator();
  const breathDepth = c.createGain();
  breath.frequency.value = 0.05; // один вздох на двадцать секунд
  breathDepth.gain.value = 260;
  breath.connect(breathDepth);
  breathDepth.connect(padFilter.frequency);
  breath.start(c.currentTime);
  const delay = c.createDelay(1);
  delay.delayTime.value = BEAT * 0.75;
  const fb = c.createGain();
  fb.gain.value = 0.24;
  delay.connect(fb);
  fb.connect(delay);
  // Хвост эха глушим отдельно: без этого повторы шипят на весь луп.
  const echoTail = c.createGain();
  echoTail.gain.value = 0.5;
  delay.connect(echoTail);
  echoTail.connect(musicGain);
  const echoSend = c.createGain();
  echoSend.gain.value = 0.18;
  echoSend.connect(delay);

  // Все запланированные источники — чтобы обрывать их при остановке музыки.
  const live: Array<{ node: AudioScheduledSourceNode; end: number }> = [];
  const track = (node: AudioScheduledSourceNode, end: number) => {
    live.push({ node, end });
  };
  track(breath, Infinity);

  const scheduleEighth = (pos: number, t: number) => {
    const bar = pos >> 3;
    const inBar = pos & 7;
    const chord = CHORDS[bar % CHORDS.length];

    // Такт открывается аккордом: пэд на всю меру, бас — чистый корень без гула.
    if (inBar === 0) {
      for (const n of padChord(c, padFilter, chord.pad, t, 4 * BEAT)) track(n, t + 4 * BEAT + 1.2);
      track(pluck(c, out, chord.root, t, 0.1, 2.2 * BEAT, "sine", 260), t + 2.3 * BEAT);
      // Колокол раз в четыре такта — веха петли, а не метроном.
      if (bar % 4 === 2) track(bell(c, out, echoSend, chord.arp[2], t + EIGHTH), t + 2.6);
    }
    if (inBar === 4) track(pluck(c, out, chord.root * 1.5, t, 0.055, 1.4 * BEAT, "sine", 260), t + 1.5 * BEAT);

    // Арпеджио четвертями: четыре ноты в такт, тише пэда — движение без мелькания.
    if (inBar % 2 === 0) {
      track(pluck(c, out, chord.arp[ARP_PATTERN[inBar]], t, 0.036, 0.9 * BEAT), t + BEAT);
    }

    const m = MELODY_BY_POS.get(pos);
    if (m) {
      const dur = m.beats * BEAT;
      track(sing(c, out, echoSend, m.freq, t, dur), t + dur + 0.05);
    }
  };

  let eighthPos = 0;
  let nextTime = c.currentTime + 0.1;

  const tick = () => {
    if (!musicStop) return;
    const horizon = c.currentTime + LOOKAHEAD;
    while (nextTime < horizon) {
      scheduleEighth(eighthPos, nextTime);
      nextTime += EIGHTH;
      eighthPos = (eighthPos + 1) % SECTION_EIGHTHS;
    }
    for (let i = live.length - 1; i >= 0; i--) {
      if (live[i].end < c.currentTime) {
        try {
          live[i].node.disconnect();
        } catch {
          // Уже отключено.
        }
        live.splice(i, 1);
      }
    }
  };
  tick();
  const timer = setInterval(tick, 100);

  musicStop = () => {
    clearInterval(timer);
    for (const { node } of live) {
      try {
        node.stop(c.currentTime);
      } catch {
        // Уже остановлено.
      }
      try {
        node.disconnect();
      } catch {
        // Уже отключено.
      }
    }
    live.length = 0;
    try {
      padFilter.disconnect();
      breathDepth.disconnect();
      delay.disconnect();
      fb.disconnect();
      echoTail.disconnect();
      echoSend.disconnect();
    } catch {
      // Уже отключено.
    }
    musicStop = null;
  };
}

function stopMusic(): void {
  if (musicStop) musicStop();
}

/* ================= подключение к жизненному циклу ================= */

/**
 * Вешает разблокировку аудио по первому жесту и паузу музыки в свёрнутой
 * вкладке. Возвращает функцию отключения.
 */
export function initAudioLifecycle(): () => void {
  const onGesture = () => unlockAudio();
  const onVisibility = () => {
    if (typeof document === "undefined") return;
    if (document.hidden) stopMusic();
    else syncMusicWithPrefs();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", onGesture, { once: true });
    window.addEventListener("keydown", onGesture, { once: true });
  }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    }
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    stopMusic();
  };
}
