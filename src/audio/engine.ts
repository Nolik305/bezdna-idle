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

// Тёмный эмбиент под Бездну: гул, редкие аккорды ля-минорной сетки, колокольчики.
const PAD_CHORDS: number[][] = [
  [110, 130.81, 164.81], // Am
  [87.31, 110, 130.81], // F
  [98, 130.81, 164.81], // C/G
  [82.41, 98, 123.47], // Em
];
const BELL_NOTES = [440, 523.25, 587.33, 659.25, 783.99, 880];

let musicStop: (() => void) | null = null;

function startMusic(): void {
  const c = ensureCtx();
  if (!c || !musicGain || musicStop) return;

  const stopFns: (() => void)[] = [];
  let padTimer: ReturnType<typeof setTimeout> | null = null;
  let bellTimer: ReturnType<typeof setTimeout> | null = null;

  // Низкий гул: две расстроенные синусоиды через фильтр с медленным «дыханием».
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 280;
  filter.connect(musicGain);
  const lfo = c.createOscillator();
  const lfoGain = c.createGain();
  lfo.frequency.value = 0.06;
  lfoGain.gain.value = 60;
  lfo.connect(lfoGain);
  lfo.start();
  for (const f of [55, 82.41]) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = f;
    g.gain.value = 0.06;
    lfoGain.connect(g.gain);
    o.connect(g);
    g.connect(filter);
    o.start();
    stopFns.push(() => {
      try {
        o.stop();
        lfo.stop();
        o.disconnect();
        g.disconnect();
      } catch {
        // Уже остановлено — не страшно.
      }
    });
  }
  stopFns.push(() => {
    try {
      filter.disconnect();
      lfo.disconnect();
      lfoGain.disconnect();
    } catch {
      // Уже отключено.
    }
  });

  // Задержка для колокольчиков: короткое эхо вместо ревера.
  const delay = c.createDelay(1);
  delay.delayTime.value = 0.42;
  const fb = c.createGain();
  fb.gain.value = 0.32;
  delay.connect(fb);
  fb.connect(delay);
  delay.connect(musicGain);

  let chordIdx = 0;
  const schedulePad = () => {
    const chord = PAD_CHORDS[chordIdx % PAD_CHORDS.length];
    chordIdx += 1;
    const t0 = c.currentTime + 0.05;
    for (const f of chord) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.035, t0 + 3);
      g.gain.linearRampToValueAtTime(0.035, t0 + 9);
      g.gain.linearRampToValueAtTime(0.0001, t0 + 13);
      o.connect(g);
      g.connect(musicGain!);
      o.start(t0);
      o.stop(t0 + 13.5);
    }
    padTimer = setTimeout(schedulePad, 14_000);
  };

  const scheduleBell = () => {
    const note = BELL_NOTES[Math.floor(Math.random() * BELL_NOTES.length)];
    const t0 = c.currentTime + 0.05;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = note;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.09, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.8);
    o.connect(g);
    g.connect(musicGain!);
    g.connect(delay);
    o.start(t0);
    o.stop(t0 + 3);
    bellTimer = setTimeout(scheduleBell, 3500 + Math.random() * 4000);
  };

  schedulePad();
  scheduleBell();

  musicStop = () => {
    if (padTimer) clearTimeout(padTimer);
    if (bellTimer) clearTimeout(bellTimer);
    for (const fn of stopFns) fn();
    try {
      delay.disconnect();
      fb.disconnect();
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
