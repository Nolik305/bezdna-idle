import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode, type Dispatch } from "react";
import { flushSync } from "react-dom";
import type { Action, GameState, Stats } from "./types";
import { accrueOffline, getStats, loadGame, newGame, reducer, saveGame, setSaveScope } from "./logic";
import { registerCustomContent } from "./customContent";
import { loadBalanceConfig } from "./balanceConfig";
import { useVk } from "../platform/vk";

const Ctx = createContext<{ s: GameState; d: Dispatch<Action>; stats: Stats; cloudBooted: boolean; cloudUnreachable: boolean; playOffline: () => void; enhanceSkill: (skillId: string) => Promise<void>; enhancementPending: boolean; enhancementBusy: boolean; enhancementOnline: boolean; enhancementMessage: string } | null>(null);

/** vk_user_id из launch-параметров: по нему привязывается локальный сейв. */
function vkUserIdFrom(params?: string): number | undefined {
  if (!params) return undefined;
  try {
    const p = new URLSearchParams(params.startsWith("#") ? params.slice(1) : params);
    return Number(p.get("vk_user_id")) || undefined;
  } catch {
    return undefined;
  }
}

// Ключевые моменты — трата ресурсов / получение наград / изменение инвентаря / сброс.
// При таких действиях пушем состояние в облако почти сразу (с дедупликацией), чтобы
// не потерять важный прогресс, даже если приложение убьют через секунду. Обычный
// фарм (TICK) по-прежнему сохраняется по таймеру.
const KEY_SYNC_ACTIONS = new Set<string>([
  "CHOOSE_CLASS", "BUY_SHOP", "BUY_OFFER", "SHOP_REFRESH", "UPGRADE_ITEM", "LEVEL_SKILL", "LEVEL_PASSIVE",
  "RESET_PASSIVES",
  "CLAIM_CHAIN", "CLAIM_DAILY", "CLAIM_WEEKLY", "CLAIM_ACH", "CLAIM_ACTIVITY",
  "CLAIM_SEASON_TIER", "CLAIM_AD", "ONLINE_CLAIM",
  "UPGRADE_SLOT", "BUY_VIP", "BUY_RUN_MOD", "BUY_GODSTONE", "UP_GODSTONE",
  "DUEL_RANK_CLAIM", "DUEL_RESOLVED", "INBOX_ADD", "CRAFT", "RESET",
  "EQUIP", "UNEQUIP", "SELL", "SELL_JUNK", "SUMMON_BOSS", "START_RUN",
  "PET_STAR_UP", "PRESTIGE_DO", "PRESTIGE_BUY_BONUS", "PRESTIGE_BUY_TALENT",
  // Всё, что стоит или приносит вечную валюту, тоже пушим сразу: раньше эти
  // действия терялись при убийстве приложения (пережиток ждал 15-секундного сейва).
  "ABANDON_RUN", "RUN_CLOSE", "PARTY_CLOSE", "DUEL_CONFIRM",
  "BATTLE_PASS_BUY_PREMIUM", "BATTLE_PASS_CLAIM_FREE", "BATTLE_PASS_CLAIM_PREMIUM",
  "TOURNAMENT_CLAIM_TIER", "GUILD_BOSS_CLAIM",
  "SOCIAL_INVITE_FRIEND", "ATLAS_UP", "CHOOSE_PATH",
  "PET_UNLOCK", "PET_LEVEL_UP", "BESTIARY_CLAIM",
  // Награда за зачистку похода и выбор рейдового уровня: без пуша пережиток
  // дожидался 15-секундного сейва, и закрытая вкладка стоила игроку награды.
  "CLAIM_ACT", "SET_RAID",
]);

export function GameProvider({ children }: { children: ReactNode }) {
  const { inVk, launchParams, syncProfile, loadGameState, saveGameState, fetchCustomItems, claimInbox, fetchBalance, guildMine, guildProgress,
    enhanceSkill: serverEnhanceSkill, abandonEnhancementAttempt: serverAbandonAttempt, enhancementPending, enhancementBusy, pendingSkillId, isEnhancementLocked, canStartEnhancement, cloudConflict } = useVk();
  const frozen = useRef(false);
  const lockRef = useRef(isEnhancementLocked);
  lockRef.current = isEnhancementLocked;
  const blocked = () => frozen.current || lockRef.current();
  const [enhancementMessage, setEnhancementMessage] = useState("");
  const [networkOnline, setNetworkOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  useEffect(() => {
    const update = () => setNetworkOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  const vkUserId = useMemo(() => vkUserIdFrom(launchParams), [launchParams]);
  // Область локального сейва задаём до первого чтения: без этого старт в VK брал
  // общий ключ, который на одном WebView принадлежит первому зашедшему аккаунту.
  // Вызов в теле рендера намеренный — loadGame() исполняется ленивым инициализатором.
  setSaveScope({ vkUserId, inVk });
  const vkUserIdRef = useRef(vkUserId);
  vkUserIdRef.current = vkUserId;
  const [s, rawDispatch] = useReducer(reducer, null, () => loadGame());
  const d = useCallback((action: Action) => {
    if (!frozen.current && !lockRef.current()) rawDispatch(action);
  }, []);
  const ref = useRef(s);
  const hydrationWait = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!hydrationWait.current) return;
    ref.current = s;
    saveGame(s, vkUserIdRef.current);
    const done = hydrationWait.current;
    hydrationWait.current = null;
    done();
  }, [s]);
  // cloudBooted=true — облачный сейв либо загружен, либо подтверждено его отсутствие,
  // либо облако молчит после всех попыток. Пока false — показываем загрузку, чтобы не
  // мелькал попап «нового персонажа» до того, как пришёл реальный сейв с сервера.
  const [cloudBooted, setCloudBooted] = useState(!inVk);
  // cloudUnreachable=true — облако молчит (сеть/лимит), но игрок может нажать
  // «Играть офлайн» и не ждать все попытки. Показывает кнопку на экране загрузки.
  const [cloudUnreachable, setCloudUnreachable] = useState(false);
  // playOffline — немедленный выход в офлайн по кнопке пользователя, не трогая облако.
  const playOffline = useMemo(() => () => {
    cloudReady.current = false;
    setCloudBooted(true);
  }, []);
  const cloudReady = useRef(!inVk);
  const cloudScope = useRef<string | null>(null);
  const guildReport = useRef({ kills: 0, gold: 0, lastSent: 0, inGuild: false });
  const lastTotals = useRef({ kills: 0, gold: 0 });
  ref.current = s;

  const keySyncTimer = useRef<number | null>(null);
  const flushKey = (force: boolean) => {
    if (keySyncTimer.current) { clearTimeout(keySyncTimer.current); keySyncTimer.current = null; }
    const doPush = async () => {
      if (blocked()) return;
      // Локальное зеркало пишем и в VK: раньше при недоступном облаке кнопка
      // «Играть офлайн» запускала игру, которая не сохранялась никуда, и прогресс
      // умирал вместе с вкладкой. Ключ — только свой, по vk_user_id.
      saveGame(ref.current, vkUserIdRef.current);
      if (inVk && cloudReady.current) {
        const ok = await saveGameState(ref.current);
        // Одна повторная попытка через 5 секунд: спасает от разовых сетевых
        // сбоев. Постоянные ошибки (конфликт ревизий) повторами не лечим —
        // их видно по значку облака в HUD.
        if (!ok && cloudReady.current) {
          setTimeout(() => { if (cloudReady.current) void saveGameState(ref.current); }, 5000);
        }
      }
    };
    if (force) void doPush();
    else keySyncTimer.current = window.setTimeout(() => void doPush(), 1200);
  };
  // dKey отдаётся всему UI через контекст и попадает в чужые deps, поэтому он
  // обязан быть стабильным: провайдер перерендеривается каждые 100 мс на TICK.
  // Свежая версия flushKey (в ней есть inVk и saveGameState) лежит в ref.
  const flushRef = useRef(flushKey);
  flushRef.current = flushKey;
  const dKey = useCallback((a: Action) => {
    if (frozen.current || lockRef.current()) return;
    d(a);
    if (KEY_SYNC_ACTIONS.has(a.type)) flushRef.current(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cleanup = () => { cancelled = true; };
    // Загружаем кастомный контент (сеты/предметы из админки) и выдаём inbox.
    void fetchCustomItems().then(registerCustomContent);
    // Загружаем серверный конфиг баланса (редкость/шансы/пулы дропа).
    void fetchBalance().then(cfg => loadBalanceConfig(cfg));
    void claimInbox().then(items => { if (items.length) d({ type: "INBOX_ADD", items }); });
    let last = performance.now();
    const loop = setInterval(() => {
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.5);
      last = now;
      d({ type: "TICK", dt });
    }, 100);
    const saver = setInterval(() => {
      if (blocked()) return;
      saveGame(ref.current, vkUserIdRef.current);
      if (inVk && cloudReady.current) void saveGameState(ref.current);
    }, inVk ? 15_000 : 4_000);
    const onHide = () => {
      if (blocked()) return;
      saveGame(ref.current, vkUserIdRef.current);
      if (inVk && cloudReady.current) void saveGameState(ref.current);
    };
    window.addEventListener("beforeunload", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      cleanup();
      clearInterval(loop);
      clearInterval(saver);
      window.removeEventListener("beforeunload", onHide);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [inVk]);

  // Облачная загрузка: отдельно от игрового цикла, чтобы перезапускаться, когда
  // launch-параметры VK приходят асинхронно (в нативном клиенте — с задержкой).
  // Без launch-параметров авторизация невозможна, поэтому не тянем 60 секунд:
  // быстро выходим в игру офлайн, а когда параметры появятся — подгружаем облако.
  useEffect(() => {
    if (!inVk) { cloudScope.current = null; return; }
    // Возврат сети лечит только незавершённый старт, а не откатывает живую игру.
    if (cloudScope.current === launchParams && cloudReady.current) return;
    cloudScope.current = launchParams;
    cloudReady.current = false;
    setSaveScope({ vkUserId, inVk: true });
    if (!networkOnline && launchParams) { setCloudUnreachable(true); return; }
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const loadCloud = async (attempt = 0) => {
      if (cancelled) return;
      const res = await loadGameState(controller.signal);
      if (cancelled) return;
      if (res.ok) {
        if (res.state?.v === 1 && res.state.hero && res.state.battle) {
          // Офлайн считаем по серверным часам: serverNow и saved_at оба пришли с
          // сервера, поэтому перемотка локального времени награду не печатает.
          // Раньше в VK офлайн не начислялся вовсе — локальное начисление из
          // loadGame затиралось HYDRATE_STATE.
          const cloud = lockRef.current() ? res.state : accrueOffline(res.state, res.offlineSec ?? 0, res.serverNow ?? Date.now());
          // В VK источником истины всегда является сейв текущего пользователя.
          ref.current = cloud;
          rawDispatch({ type: "HYDRATE_STATE", state: cloud });
        } else if (!res.state) {
          // Облако пусто. Локальный сейв теперь всегда ключевой (свой аккаунт),
          // поэтому если на нём уже есть прогресс — игрок играл, пока облако
          // было недоступно, и терять его нельзя: продолжаем и выкладываем.
          const local = ref.current;
          const fresh = (local.hero?.level ?? 1) > 1 || (local.totals?.kills ?? 0) > 0 ? local : newGame();
          ref.current = fresh;
          rawDispatch({ type: "HYDRATE_STATE", state: fresh });
          await saveGameState(fresh);
        }
        if (cancelled) return;
        cloudReady.current = true;
        if (!cancelled) { setCloudBooted(true); setCloudUnreachable(false); }
      } else if (!launchParams) {
        // Нет launch-параметров VK — авторизация в облако сейчас невозможна.
        // Не держим загрузку: выходим в игру офлайн; эффект перезапустится,
        // когда параметры появятся, и попробует облако снова.
        cloudReady.current = false;
        if (!cancelled) setCloudBooted(true);
      } else {
        // Облако недоступно (сеть/лимит). НЕ затираем его локальным состоянием — пробуем снова.
        cloudReady.current = false;
        // Прогресс оставляем на своём ключевом сейве: общий offline-ключ больше
        // не читается в VK, так что чужой профиль сюда попасть не может. Если
        // своего сейва ещё нет (id не пришёл), loadGame вернул newGame().
        // Сразу показываем кнопку «Играть офлайн», чтобы игрок не ждал все попытки.
        if (!cancelled) setCloudUnreachable(true);
        if (attempt < 2) {
          // До 2 повторов с короткими паузами (2с, 4с) — итого максимум ~6с фоновых попыток.
          retryTimer = setTimeout(() => void loadCloud(attempt + 1), 2000 * (attempt + 1));
        } else if (!cancelled) {
          // После всех попыток облако так и не ответило — выходим в офлайн, не трогая облачный сейв.
          setCloudBooted(true);
        }
      }
    };
    void loadCloud();
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      controller.abort();
    };
  }, [inVk, launchParams, vkUserId, networkOnline]);

  const enhancementOnline = inVk && Boolean(launchParams) && networkOnline && cloudBooted && cloudReady.current && (!cloudConflict || enhancementPending);
  const enhanceSkill = useCallback(async (skillId: string): Promise<void> => {
    if (frozen.current || enhancementBusy) return;
    if (!enhancementOnline) { setEnhancementMessage("Нужно подключение к серверу без конфликта сохранения."); return; }
    if (!canStartEnhancement()) { setEnhancementMessage("Дождитесь завершения другого серверного запроса."); return; }
    frozen.current = true;
    if (keySyncTimer.current) { clearTimeout(keySyncTimer.current); keySyncTimer.current = null; }
    flushSync(() => setEnhancementMessage(""));
    try {
      const result = await serverEnhanceSkill(ref.current, skillId, state => new Promise<void>(resolve => {
        hydrationWait.current = resolve;
        rawDispatch({ type: "HYDRATE_STATE", state });
      }));
      const errors: Record<string, string> = {
        online_required: "Усиление доступно только онлайн.",
        save_failed: "Не удалось сохранить прогресс. Усиление не запущено.",
        save_conflict: "Сначала разрешите конфликт облачного сохранения.",
        state_revision_conflict: "Сейв изменился. Сначала разрешите конфликт облака.",
        insufficient_gems: "Недостаточно кристаллов. Попытка не оплачена.",
        skill_enhancement_max: "Достигнут максимальный ранг усиления.",
        skill_locked: "Навык ещё не открыт.",
        skill_path_locked: "Этот навык усиливается только в своём восхождении.",
        pending_storage_unavailable: "Не удалось сохранить номер попытки. Проверьте доступ к хранилищу браузера.",
      };
      setEnhancementMessage(result.outcome
        ? result.outcome.success ? `Усиление успешно: +${result.outcome.rankAfter}. Потрачено ${result.outcome.cost} кристаллов.`
          : `Неудача: ранг +${result.outcome.rankAfter} сохранён. Потрачено ${result.outcome.cost} кристаллов.`
        : errors[result.error ?? ""] ?? "Результат пока неизвестен. Проверьте ту же попытку: повторного списания не будет.");
    } finally { frozen.current = false; }
  }, [enhancementBusy, enhancementOnline, canStartEnhancement, serverEnhanceSkill]);

  // Зависшую попытку можно отпустить: без этого экрана-заглушки хватило бы одной
  // потерянной сети, чтобы игра встала на паузу до перезагрузки устройства.
  const abandonAttempt = useCallback(async () => {
    await serverAbandonAttempt();
    setEnhancementMessage("Паузу сняли. Если сервер успел применить усиление, он вернёт его сам: ранги и траты живут в облачной копии.");
    flushRef.current(true);
  }, [serverAbandonAttempt]);

  const stats = useMemo(() => getStats(s), [s]);
  useEffect(() => {
    if (!inVk) return;
    const sync = () => void syncProfile({ classId: s.hero.classId, level: s.hero.level, power: stats.dps });
    sync();
    const timer = setInterval(sync, 15_000);
    return () => clearInterval(timer);
  }, [inVk, s.hero.classId, s.hero.level, stats.dps]);

  // Отчёт прогресса гильдии: копим приросты убийств/золота и шлём раз в ~20с.
  useEffect(() => {
    if (!inVk) return;
    const t = s.totals;
    const dkills = Math.max(0, t.kills - lastTotals.current.kills);
    const dgold = Math.max(0, t.goldEarned - lastTotals.current.gold);
    lastTotals.current = { kills: t.kills, gold: t.goldEarned };
    const g = guildReport.current;
    g.kills += dkills;
    g.gold += dgold;
    const now = Date.now();
    if (g.inGuild && (g.kills >= 20 || g.gold >= 1000 || now - g.lastSent > 30_000)) {
      const sent = { kills: g.kills, gold: g.gold };
      g.kills = 0; g.gold = 0; g.lastSent = now;
      void guildProgress(sent.kills, sent.gold);
    }
  }, [inVk, s.totals.kills, s.totals.goldEarned, guildProgress]);

  // При старте в VK: проверяем, состоит ли игрок в гильдии, и включаем отчёт.
  useEffect(() => {
    if (!inVk) return;
    let alive = true;
    guildMine().then(res => { if (alive) guildReport.current.inGuild = !!res.guild; });
    return () => { alive = false; };
  }, [inVk, guildMine]);

  useEffect(() => () => { if (keySyncTimer.current) clearTimeout(keySyncTimer.current); }, []);
  // Стабилизируем значение контекста: в простое TICK возвращает тот же объект s
  // (farmTick без боя), и тогда useMemo не пересоздаёт значение → потребители не
  // ререндерятся без необходимости. dKey/cloudBooted стабильны, stats пересчитывается
  // только когда меняется s.
  const ctxValue = useMemo(() => ({ s, d: dKey, stats, cloudBooted, cloudUnreachable, playOffline, enhanceSkill, enhancementPending, enhancementBusy, enhancementOnline, enhancementMessage }),
    [s, dKey, stats, cloudBooted, cloudUnreachable, playOffline, enhanceSkill, enhancementPending, enhancementBusy, enhancementOnline, enhancementMessage]);
  return <Ctx.Provider value={ctxValue}>
    {children}
    {enhancementPending && <div className="fixed inset-0 z-[100] bg-abyss/90 grid place-items-center p-5" role="dialog" aria-modal="true" aria-label="Подтверждение усиления">
      <div className="panel p-4 max-w-sm flex flex-col gap-3 text-sm text-fog">
        <div>{enhancementBusy ? "Подтверждаем усиление на сервере…" : "Есть незавершённая попытка усиления. Игра приостановлена до подтверждения."}</div>
        {enhancementMessage && <div role="status">{enhancementMessage}</div>}
        {!enhancementOnline && <div>Нужно подключение к серверу.</div>}
        <button className="btn btn-arc p-2" disabled={enhancementBusy || !enhancementOnline || !pendingSkillId} onClick={() => pendingSkillId && void enhanceSkill(pendingSkillId)}>
          Проверить ту же попытку
        </button>
        {!enhancementBusy && <button className="p-2 text-[12px] text-dim" onClick={() => void abandonAttempt()}>
          Не ждать ответа
        </button>}
      </div>
    </div>}
  </Ctx.Provider>;
}

export function useGame() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useGame outside provider");
  return c;
}
