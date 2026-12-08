import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { VkProvider, useVk } from "./vk";
import { GameProvider, useGame } from "../game/useGame";
import { newGame } from "../game/logic";
import { skillAttemptKey } from "./skill-transaction";

// В проекте нет DOM-рендера тестов: проверяем эффекты с зависимостями и cleanup, не браузер.
const hooks = vi.hoisted(() => {
  let cursor = 0;
  let slots: any[] = [];
  let effects: Array<() => void> = [];
  let dirty = false;
  const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  const memo = (factory: () => any, deps?: unknown[]) => {
    const i = cursor++;
    if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { value: factory(), deps };
    return slots[i].value;
  };
  const state = (initial: any) => {
    const i = cursor++;
    if (!slots[i]) {
      const slot = { value: typeof initial === "function" ? initial() : initial, set: (_: any) => {} };
      slot.set = value => {
        const next = typeof value === "function" ? value(slot.value) : value;
        if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
      };
      slots[i] = slot;
    }
    return [slots[i].value, slots[i].set];
  };
  const effect = (work: () => void | (() => void), deps?: unknown[]) => {
    const i = cursor++;
    const prior = slots[i];
    if (!prior || changed(prior.deps, deps)) {
      const slot = { deps, cleanup: prior?.cleanup };
      slots[i] = slot;
      effects.push(() => { slot.cleanup?.(); slot.cleanup = work(); });
    }
  };
  return {
    context: null as any,
    memo, state, effect,
    ref: (value: any) => memo(() => ({ current: value }), []),
    reducer: (reduce: any, initial: any, init: any) => {
      const [value, set] = state(() => init ? init(initial) : initial);
      const dispatch = memo(() => (action: any) => set((s: any) => reduce(s, action)), []);
      return [value, dispatch];
    },
    render: (component: () => ReactElement) => {
      let result: ReactElement;
      do { dirty = false; cursor = 0; result = component(); } while (dirty);
      const pending = effects;
      effects = [];
      pending.forEach(run => run());
      return result;
    },
    get dirty() { return dirty; },
    reset: () => { slots = []; effects = []; cursor = 0; dirty = false; },
    unmount: () => { slots.forEach(slot => slot?.cleanup?.()); },
  };
});
const bridge = vi.hoisted(() => ({ send: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() }));
vi.mock("@vkontakte/vk-bridge", () => ({ default: bridge }));
vi.mock("react", async importOriginal => ({
  ...await importOriginal<typeof import("react")>(),
  useState: hooks.state,
  useRef: hooks.ref,
  useReducer: hooks.reducer,
  useMemo: hooks.memo,
  useCallback: (fn: any, deps: unknown[]) => hooks.memo(() => fn, deps),
  useEffect: hooks.effect,
  useLayoutEffect: hooks.effect,
  useContext: () => hooks.context,
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const launchParams = "vk_app_id=1&vk_user_id=123&sign=test";
let fetchMock: ReturnType<typeof vi.fn>;
let network: { onLine: boolean };
let events: EventTarget;
let component: () => ReactElement;
let output: ReactElement<any>;
function render() { output = hooks.render(component); }
async function settle() {
  for (let i = 0; i < 60; i++) {
    await Promise.resolve();
    if (hooks.dirty) render();
  }
}
const vk = () => output.props.value as ReturnType<typeof useVk>;
const gameContext = () => output.props.value as ReturnType<typeof useGame>;
function connect(online: boolean) {
  network.onLine = online;
  events.dispatchEvent(new Event(online ? "online" : "offline"));
  render();
}

beforeEach(() => {
  vi.useFakeTimers();
  hooks.reset();
  network = { onLine: true };
  events = new EventTarget();
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  vi.stubGlobal("navigator", network);
  vi.stubGlobal("window", {
    location: { search: `?${launchParams}`, hash: "", hostname: "test" },
    setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  });
  vi.stubGlobal("document", new EventTarget());
  bridge.send.mockReset().mockImplementation(async (method: string) => {
    if (method === "VKWebAppGetLaunchParams") return launchParams;
    if (method === "VKWebAppGetUserInfo") return { id: 123 };
    return { result: true };
  });
  fetchMock = vi.fn(async () => Response.json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  hooks.unmount();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mountVk() {
  component = () => VkProvider({ children: null });
  render();
  await settle();
  expect(vk().ready).toBe(true);
  fetchMock.mockClear();
}

describe("rewarded ad transaction lifecycle", () => {
  it("prevents enhancement throughout deferred native playback and reward claim", async () => {
    await mountVk();
    expect(vk().canStartEnhancement()).toBe(true);
    const ad = deferred<{ result: boolean }>();
    const claim = deferred<Response>();
    bridge.send.mockImplementation((method: string) => method === "VKWebAppShowNativeAds" ? ad.promise : Promise.resolve({ result: true }));
    fetchMock.mockImplementation(() => claim.promise);
    const showing = vk().showRewardedAd("gold");
    expect(vk().canStartEnhancement()).toBe(false);
    const hydrate = vi.fn();
    expect(await vk().enhanceSkill(newGame(), "test", hydrate)).toEqual({ error: "busy" });
    expect(fetchMock).not.toHaveBeenCalled();
    ad.resolve({ result: true });
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/rewards/claim");
    expect(vk().canStartEnhancement()).toBe(false);
    claim.resolve(Response.json({ granted: true, reward: { gold: 50 }, remaining: 2 }));
    expect(await showing).toEqual({ gold: 50, remaining: 2 });
    expect(vk().canStartEnhancement()).toBe(true);
    expect(hydrate).not.toHaveBeenCalled();
  });

  it("releases the ordinary reservation after a failed ad without claiming", async () => {
    await mountVk();
    const ad = deferred<never>();
    bridge.send.mockImplementation(() => ad.promise);
    const showing = vk().showRewardedAd("gold");
    expect(vk().canStartEnhancement()).toBe(false);
    ad.reject(new Error("ad_closed"));
    expect(await showing).toBeNull();
    expect(vk().canStartEnhancement()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null without opening an ad when an enhancement is locked", async () => {
    await mountVk();
    const pending = { event_id: "00000000-0000-4000-8000-000000000001", skill_id: "test", baseRevision: 0 };
    localStorage.setItem(skillAttemptKey(123), JSON.stringify(pending));
    fetchMock.mockImplementation(async () => Response.json({ error: "unavailable" }, { status: 503 }));
    await vk().enhanceSkill(newGame(), "test", async () => {});
    expect(vk().isEnhancementLocked()).toBe(true);
    bridge.send.mockClear();
    fetchMock.mockClear();
    try {
      expect(await vk().showRewardedAd("gold")).toBeNull();
      expect(bridge.send).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockImplementation(async () => Response.json({ state: null, revision: 1 }));
      await vk().enhanceSkill(newGame(), "test", async () => {});
    }
  });
});

describe("cloud request cancellation", () => {
  it("does not overwrite the current revision with an aborted response body", async () => {
    await mountVk();
    const body = deferred<unknown>();
    const json = vi.fn(() => body.promise);
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers(), json });
    const controller = new AbortController();
    const stale = vk().loadGameState(controller.signal);
    await settle();
    expect(json).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
    controller.abort();
    fetchMock.mockResolvedValueOnce(Response.json({ state: newGame(), revision: 42 }));
    expect((await vk().loadGameState()).revision).toBe(42);
    body.resolve({ state: newGame(), revision: 1 });
    expect(await stale).toEqual({ ok: false, state: null });
    expect(vk().canStartEnhancement()).toBe(true);
    fetchMock.mockResolvedValueOnce(Response.json({ revision: 43 }));
    expect(await vk().saveGameState(newGame())).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).baseRevision).toBe(42);
  });
});

function mountGame() {
  const platform = {
    inVk: true, launchParams, cloudConflict: "", enhancementPending: true, enhancementBusy: false, pendingSkillId: "test",
    isEnhancementLocked: () => true, canStartEnhancement: () => true,
    syncProfile: vi.fn(async () => {}), loadGameState: vi.fn(), saveGameState: vi.fn(async () => true),
    fetchCustomItems: vi.fn(async () => []), claimInbox: vi.fn(async () => []), fetchBalance: vi.fn(async () => null),
    guildMine: vi.fn(async () => ({ guild: null })), guildProgress: vi.fn(async () => true), enhanceSkill: vi.fn(async () => ({})), abandonEnhancementAttempt: vi.fn(async () => {}),
  };
  hooks.context = platform;
  component = () => GameProvider({ children: null });
  return platform;
}
const retryButton = () => output.props.children[1].props.children.props.children.find((child: any) => child?.type === "button");
const overlayButtons = () => (output.props.children[1]?.props?.children?.props?.children ?? []).filter((child: any) => child?.type === "button");

describe("cloud boot reconnect lifecycle", () => {
  it("retries failed boot on reconnect and enables the pending-attempt retry button", async () => {
    const platform = mountGame();
    platform.loadGameState.mockResolvedValue({ ok: false, state: null });
    render();
    await settle();
    await vi.advanceTimersByTimeAsync(2000);
    await settle();
    await vi.advanceTimersByTimeAsync(4000);
    await settle();
    expect(platform.loadGameState).toHaveBeenCalledTimes(3);
    expect(gameContext().cloudBooted).toBe(true);
    expect(gameContext().enhancementOnline).toBe(false);
    expect(retryButton().props.disabled).toBe(true);
    connect(false);
    const cloud = newGame();
    cloud.hero.gold = 731;
    platform.loadGameState.mockResolvedValue({ ok: true, state: cloud });
    connect(true);
    await settle();
    expect(platform.loadGameState).toHaveBeenCalledTimes(4);
    expect(gameContext().s.hero.gold).toBe(731);
    expect(gameContext().enhancementOnline).toBe(true);
    expect(gameContext().cloudUnreachable).toBe(false);
    expect(retryButton().props.disabled).toBe(false);
    expect(platform.enhanceSkill).not.toHaveBeenCalled();

    connect(false);
    expect(gameContext().enhancementOnline).toBe(false);
    connect(true);
    await settle();
    expect(platform.loadGameState).toHaveBeenCalledTimes(4);
    expect(gameContext().s.hero.gold).toBe(731);
    expect(gameContext().enhancementOnline).toBe(true);
  });

  it("keeps live local progress on connectivity changes but loads a new account scope", async () => {
    const platform = mountGame();
    platform.enhancementPending = false;
    platform.isEnhancementLocked = () => false;
    platform.loadGameState.mockResolvedValue({ ok: true, state: newGame() });
    render();
    await settle();
    // Лучница под «Скоро», поэтому прогресс проверяется на mage-выборе: важен
    // перенос локального сейва, а не сам класс.
    gameContext().d({ type: "CHOOSE_CLASS", classId: "mage", name: "Local progress" });
    await settle();
    expect(gameContext().s.hero.name).toBe("Local progress");
    connect(false);
    connect(true);
    await settle();
    expect(platform.loadGameState).toHaveBeenCalledTimes(1);
    expect(gameContext().s.hero.name).toBe("Local progress");
    expect(gameContext().s.hero.classId).toBe("mage");

    platform.launchParams = "vk_app_id=1&vk_user_id=456&sign=test";
    render();
    await settle();
    expect(platform.loadGameState).toHaveBeenCalledTimes(2);
    expect(gameContext().s.hero.name).not.toBe("Local progress");
  });

  it("cancels obsolete retry timers and ignores stale boot responses", async () => {
    const platform = mountGame();
    platform.loadGameState.mockResolvedValueOnce({ ok: false, state: null });
    render();
    await settle();
    const oldSignal = platform.loadGameState.mock.calls[0][0] as AbortSignal;
    connect(false);
    expect(oldSignal.aborted).toBe(true);
    const stale = deferred<{ ok: boolean; state: ReturnType<typeof newGame> }>();
    platform.loadGameState.mockImplementationOnce(() => stale.promise);
    connect(true);
    await settle();
    const staleSignal = platform.loadGameState.mock.calls[1][0] as AbortSignal;
    connect(false);
    expect(staleSignal.aborted).toBe(true);
    const cloud = newGame();
    cloud.hero.gold = 917;
    platform.loadGameState.mockResolvedValue({ ok: true, state: cloud });
    connect(true);
    await settle();
    stale.resolve({ ok: true, state: newGame() });
    await settle();
    await vi.advanceTimersByTimeAsync(6000);
    await settle();
    expect(platform.loadGameState).toHaveBeenCalledTimes(3);
    expect(gameContext().s.hero.gold).toBe(917);
    expect(gameContext().enhancementOnline).toBe(true);
  });
});

describe("зависшая попытка усиления", () => {
  it("отказ снимает паузу, убирает ключ и возвращает сохранение", async () => {
    // Ключ попытки должен лежать в хранилище до первого рендера: провайдер читает
    // его один раз на смену аккаунта.
    localStorage.setItem(skillAttemptKey(123), JSON.stringify({ event_id: "11111111-1111-1111-1111-111111111111", skill_id: "fireball", baseRevision: 7 }));
    await mountVk();
    expect(vk().enhancementPending).toBe(true);
    expect(vk().isEnhancementLocked()).toBe(true);
    // На паузе сейв не уходит в сеть: иначе зависшая попытка ещё и затирала бы облако.
    await expect(vk().saveGameState(newGame())).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    await vk().abandonEnhancementAttempt();
    render();
    await settle();
    expect(localStorage.getItem(skillAttemptKey(123))).toBeNull();
    expect(vk().enhancementPending).toBe(false);
    expect(vk().isEnhancementLocked()).toBe(false);
    fetchMock.mockResolvedValueOnce(Response.json({ revision: 8 }));
    await expect(vk().saveGameState(newGame())).resolves.toBe(true);
  });

  it("отпустить попытку можно прямо на экране паузы", async () => {
    const platform = mountGame();
    platform.loadGameState.mockResolvedValue({ ok: true, state: newGame() });
    render();
    await settle();
    const abandon = overlayButtons().find((child: any) => child.props.children === "Не ждать ответа");
    expect(abandon).toBeTruthy();
    await abandon.props.onClick();
    await settle();
    expect(platform.abandonEnhancementAttempt).toHaveBeenCalledTimes(1);
    expect(gameContext().enhancementMessage).toContain("Паузу сняли");
  });
});

describe("перенос сейва поверх облака", () => {
  const paths = () => fetchMock.mock.calls.map(call => {
    const url = String(call[0]);
    return url.slice(url.indexOf("/api")).split("?")[0];
  });
  const bodies = () => fetchMock.mock.calls.map(call => call[1]?.body ? JSON.parse(String(call[1].body)) : null);

  it("разрешение просит у сервера и тратит его в том же PUT", async () => {
    await mountVk();
    fetchMock.mockResolvedValueOnce(Response.json({ state: newGame(), revision: 5 }));
    fetchMock.mockResolvedValueOnce(Response.json({ nonce: "a".repeat(32), expires_in_sec: 900 }));
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, revision: 6 }));
    await expect(vk().pushLocalOverCloud(newGame())).resolves.toBe(true);
    expect(paths()).toEqual(["/api/state", "/api/state/reset-intent", "/api/state"]);
    expect(bodies()[2].resetNonce).toBe("a".repeat(32));
    expect(bodies()[2].baseRevision).toBe(5);
    // Привилегия больше не живёт в теле сейва: сервер признаёт перенос только по nonce.
    expect(bodies()[2].state.meta?.cloudReset).toBeUndefined();
  });

  it("обычный автосейв не просит разрешение и не несёт nonce", async () => {
    await mountVk();
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, revision: 9 }));
    await expect(vk().saveGameState(newGame())).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodies()[0].resetNonce).toBeUndefined();
  });

  it("отказ выдать разрешение не превращается в ложный успех", async () => {
    await mountVk();
    fetchMock.mockResolvedValueOnce(Response.json({ state: newGame(), revision: 5 }));
    fetchMock.mockResolvedValueOnce(Response.json({ error: "reset_cooldown", retry_after_sec: 900 }, { status: 429 }));
    await expect(vk().pushLocalOverCloud(newGame())).resolves.toBe(false);
    // PUT не уходил: без разрешения он всё равно был бы отклонён, а «готово»
    // стёр бы облако в глазах игрока.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("потраченный nonce не повторяется в следующих сейвах", async () => {
    await mountVk();
    fetchMock.mockResolvedValueOnce(Response.json({ state: newGame(), revision: 5 }));
    fetchMock.mockResolvedValueOnce(Response.json({ nonce: "b".repeat(32), expires_in_sec: 900 }));
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, revision: 6 }));
    await expect(vk().pushLocalOverCloud(newGame())).resolves.toBe(true);
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, revision: 7 }));
    await expect(vk().saveGameState(newGame())).resolves.toBe(true);
    expect(bodies()[3].resetNonce).toBeUndefined();
  });
});
