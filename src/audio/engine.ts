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

/* ================= фоновая музыка ================= */

// Это не гул, а пьеса: 8 тактов в ля-миноре (Am–F–Dm–E) — синкопированный бас,
// арпеджио восьмыми, мелодия фразами, пэды на аккорд, тихие кик и хэт для пульса.
// Планировщик с забегом отдаёт ноты Web Audio по абсолютному времени — без
// дрожания от setTimeout.

const BPM = 80;
const BEAT = 60 / BPM; // 0.75 с
const EIGHTH = BEAT / 2;
const SECTION_EIGHTHS = 64; // 8 тактов по 8 восьмых
const LOOKAHEAD = 0.4; // секунды планирования вперёд

interface Chord {
  root: number; // бас-нота, Гц
  pad: number[]; // пэд-войсинги
  arp: number[]; // тон арпеджио снизу вверх
}

// Am – F – Dm – E: минор с напряжённой доминантой (G#) — тёмно, но поёт.
const CHORDS: Chord[] = [
  { root: 110, pad: [220, 261.63, 329.63], arp: [220, 261.63, 329.63, 440] },
  { root: 87.31, pad: [174.61, 220, 261.63], arp: [174.61, 220, 261.63, 349.23] },
  { root: 73.42, pad: [174.61, 220, 293.66], arp: [146.83, 174.61, 220, 293.66] },
  { root: 82.41, pad: [207.65, 246.94, 329.63], arp: [164.81, 207.65, 246.94, 329.63] },
];

const ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, 3];

// Мелодия секции: [восьмая доля 0..63, длительность в битах, частота, Гц].
const MELODY: Array<[number, number, number]> = [
  [0, 2, 659.25], [4, 1, 587.33], [6, 1, 523.25],
  [8, 2, 440],
  [16, 2, 698.46], [20, 1, 659.25], [22, 1, 587.33],
  [24, 3, 659.25],
  [32, 1, 523.25], [34, 1, 587.33], [36, 2, 659.25],
  [40, 2, 698.46], [44, 2, 659.25],
  [48, 2, 587.33], [52, 2, 523.25],
  [56, 2, 493.88], [60, 2, 440],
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

/** Мягкий кик: синус с быстрым падением тона. */
function kick(c: AudioContext, dest: AudioNode, t: number): OscillatorNode {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(92, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
  g.gain.setValueAtTime(0.38, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
  o.connect(g);
  g.connect(dest);
  o.start(t);
  o.stop(t + 0.2);
  return o;
}

/** Хэт из короткого шумового буфера через высокочастотный фильтр. */
function hat(c: AudioContext, dest: AudioNode, noise: AudioBuffer, t: number, gain: number): AudioBufferSourceNode {
  const s = c.createBufferSource();
  s.buffer = noise;
  const f = c.createBiquadFilter();
  const g = c.createGain();
  f.type = "highpass";
  f.frequency.value = 6500;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  s.connect(f);
  f.connect(g);
  g.connect(dest);
  s.start(t);
  s.stop(t + 0.06);
  return s;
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

  // Шины: тёплый фильтр пэдов и эхо-отправка для мелодии и колоколов.
  const padFilter = c.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.value = 900;
  padFilter.connect(musicGain);
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.38;
  const fb = c.createGain();
  fb.gain.value = 0.28;
  delay.connect(fb);
  fb.connect(delay);
  delay.connect(musicGain);
  const echoSend = c.createGain();
  echoSend.gain.value = 0.22;
  echoSend.connect(delay);

  const noise = c.createBuffer(1, Math.floor(c.sampleRate * 0.1), c.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  // Все запланированные источники — чтобы обрывать их при остановке музыки.
  const live: Array<{ node: AudioScheduledSourceNode; end: number }> = [];
  const track = (node: AudioScheduledSourceNode, end: number) => {
    live.push({ node, end });
  };

  const scheduleEighth = (pos: number, t: number) => {
    const bar = pos >> 3;
    const inBar = pos & 7;
    const chord = CHORDS[bar % CHORDS.length];

    if (inBar === 0) {
      for (const n of padChord(c, padFilter, chord.pad, t, 4 * BEAT)) track(n, t + 4 * BEAT + 1.2);
      if (bar % 2 === 1) track(bell(c, out, echoSend, chord.arp[3] * 2, t + EIGHTH), t + 2.6);
    }
    track(pluck(c, out, chord.arp[ARP_PATTERN[inBar]], t, 0.05, 0.28), t + 0.35);
    track(hat(c, out, noise, t, inBar % 2 === 0 ? 0.055 : 0.03), t + 0.07);
    if (inBar === 0 || inBar === 4) track(kick(c, out, t), t + 0.25);
    // Синкопированный бас: корень, пауза, корень, квинта, октава.
    if (inBar === 0) track(pluck(c, out, chord.root, t, 0.16, 0.7, "sine", 300), t + 0.8);
    if (inBar === 3) track(pluck(c, out, chord.root, t, 0.12, 0.32, "sine", 300), t + 0.4);
    if (inBar === 5) track(pluck(c, out, chord.root * 1.5, t, 0.12, 0.5, "sine", 300), t + 0.6);
    if (inBar === 7) track(pluck(c, out, chord.root * 2, t, 0.1, 0.3, "sine", 320), t + 0.4);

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
      delay.disconnect();
      fb.disconnect();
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
