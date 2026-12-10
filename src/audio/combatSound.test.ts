import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playCombatSound, setAudioPrefs, unlockAudio } from "./engine";

/**
 * Web Audio в тестовой среде нет, поэтому подставляем макет окна и AudioContext:
 * он записывает, что реально уходит в планировщик. Это единственная автоматическая
 * страховка боевого звука — без неё «разные звуки на каждое событие» тихо
 * деградируют в одну заглушку, и заметить такое можно только на слух.
 */
interface Rec {
  osc: number[];
  noise: number;
}

let rec: Rec = { osc: [], noise: 0 };
const fresh = () => { rec = { osc: [], noise: 0 }; };

const G = globalThis as unknown as { window?: { AudioContext?: unknown } };

/** Первая выставленная частота голоса: именно она задаёт почерк звука. */
function fakeFreq(sink: (v: number) => void) {
  const p: Record<string, unknown> = { value: 0 };
  return new Proxy(p, {
    get(t, k) {
      if (k === "setValueAtTime") return (v: number) => { sink(v); t.value = v; return p; };
      if (k === "linearRampToValueAtTime" || k === "exponentialRampToValueAtTime") return (v: number) => { t.value = v; return p; };
      if (k === "cancelScheduledValues") return () => p;
      return t[k as string];
    },
    set(t, k, v) {
      if (k === "value") sink(v as number);
      t[k as string] = v;
      return true;
    },
  });
}

function makeCtx() {
  const sink = (v: number) => { rec.osc.push(Math.round(v)); };
  const param = () => {
    const p: Record<string, unknown> = { value: 0 };
    return new Proxy(p, {
      get(t, k) {
        if (typeof k === "string" && k.endsWith("AtTime")) return () => p;
        return t[k as string];
      },
      set(t, k, v) { t[k as string] = v; return true; },
    });
  };
  const node = () => ({ connect: () => node(), disconnect: () => {} });
  return {
    currentTime: 0,
    sampleRate: 44100,
    state: "running",
    destination: node(),
    resume: async () => {},
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), type: "lowpass", frequency: param(), Q: param() }),
    createDelay: () => ({ ...node(), delayTime: param() }),
    createBuffer: (_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({
      ...node(), buffer: null, playbackRate: param(),
      start: () => { rec.noise++; }, stop: () => {},
    }),
    createOscillator() {
      const osc: Record<string, unknown> = { ...node(), type: "sine", detune: param(), start: () => {}, stop: () => {} };
      osc.frequency = fakeFreq(sink);
      return osc;
    },
  };
}

// Часы шагают вперёд между тестами: анти-спам пауза живёт в модуле, и на одном и
// том же «сейчас» второй тест получил бы уже заблокированный голос.
const CLOCK_BASE = Date.parse("2026-12-11T12:00:00Z");
let clockStep = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(CLOCK_BASE + ++clockStep * 600_000));
  G.window = {};
  G.window.AudioContext = function Ctor() { return makeCtx(); };
  // Музыка выключена: иначе планировщик фона сыпал бы осцилляторы в те же замеры.
  setAudioPrefs({ music: 0, sfx: 1, muted: false });
  unlockAudio();
  fresh();
});

afterEach(() => {
  fresh();
  vi.useRealTimers();
  delete G.window;
});

describe("боевые звуки", () => {
  it("обычный удар и крит создают разные наборы частот", () => {
    playCombatSound("hit");
    const hit = [...rec.osc];
    fresh();
    vi.advanceTimersByTime(3000);
    playCombatSound("crit");
    const crit = [...rec.osc];
    expect(hit).toEqual([196]);
    expect(crit).toContain(1047);
    expect(crit.filter(f => hit.includes(f))).toHaveLength(0);
  });

  it("серия событий одного типа звучит один раз, а не трещит", () => {
    for (let i = 0; i < 6; i++) playCombatSound("hit");
    expect(rec.osc).toHaveLength(1);
    vi.advanceTimersByTime(400);
    playCombatSound("hit");
    expect(rec.osc).toHaveLength(2);
  });

  it("огонь идёт со свистом, лёд — только тонами", () => {
    playCombatSound("skill:fire");
    expect(rec.noise).toBe(1);
    expect(rec.osc).toEqual([82]);
    fresh();
    vi.advanceTimersByTime(3000);
    playCombatSound("skill:ice");
    expect(rec.noise).toBe(0);
    expect(rec.osc).toEqual([1568, 2093]);
  });

  it("полученный урон ниже по регистру, чем лечение", () => {
    playCombatSound("hurt");
    const hurt = Math.max(...rec.osc);
    fresh();
    vi.advanceTimersByTime(3000);
    playCombatSound("heal");
    expect(Math.min(...rec.osc)).toBeGreaterThan(hurt);
  });

  it("мьют глушит бой целиком", () => {
    setAudioPrefs({ muted: true });
    playCombatSound("crit");
    expect(rec.osc).toHaveLength(0);
    expect(rec.noise).toBe(0);
  });
});
