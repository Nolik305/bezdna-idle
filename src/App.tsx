import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { GameProvider, useGame } from "./game/useGame";
import { fmt, xpNeed, actClaimable, featureLockLabel, featureUnlocked } from "./game/logic";
import { ACTS, CLASSES, VIP_LEVELS } from "./game/data";
import { Icon } from "./ui/bits";
import { BattleScreen } from "./ui/BattleScreen";
import { HeroTab, InventoryTab } from "./ui/HeroScreens";
import { SkillsScreen } from "./ui/SkillsScreen";
import { MoreScreen, type MoreSegment } from "./ui/MoreScreen";
import { HubScreen } from "./ui/HubScreen";
import { BUILD_VERSION, BUILD_DATE } from "./buildInfo";
import { RunScreen } from "./ui/RunScreen";
import { DuelScreen } from "./ui/DuelScreen";
import { PartyScreen } from "./ui/PartyScreen";
import { Modals } from "./ui/Modals";
import { ChatPanel } from "./ui/ChatPanel";
import { MailPanel, type MailPeer } from "./ui/MailPanel";
import { ConsentScreen, readConsent } from "./ui/ConsentScreen";
import { useVk, VkProvider } from "./platform/vk";
import { initAudioLifecycle, playToastSound } from "./audio/engine";

// Второстепенные экраны грузим по требованию: основной бандл меньше,
// а редкие разделы (гильдбосс, база, соцсеть…) подгружаются при первом входе.
const PrestigeScreen = lazy(() => import("./ui/PrestigeScreen").then(m => ({ default: m.PrestigeScreen })));
const AFKRewardsScreen = lazy(() => import("./ui/AFKRewardsScreen").then(m => ({ default: m.AFKRewardsScreen })));
const BestiaryScreen = lazy(() => import("./ui/BestiaryScreen").then(m => ({ default: m.BestiaryScreen })));
const GuildBossScreen = lazy(() => import("./ui/GuildBossScreen").then(m => ({ default: m.GuildBossScreen })));
const BattlePassScreen = lazy(() => import("./ui/BattlePassScreen").then(m => ({ default: m.BattlePassScreen })));
const PetScreen = lazy(() => import("./ui/PetScreen").then(m => ({ default: m.PetScreen })));
const TournamentScreen = lazy(() => import("./ui/TournamentScreen").then(m => ({ default: m.TournamentScreen })));
const BaseScreen = lazy(() => import("./ui/BaseScreen").then(m => ({ default: m.BaseScreen })));
const SocialScreen = lazy(() => import("./ui/SocialScreen").then(m => ({ default: m.SocialScreen })));
const CampaignScreen = lazy(() => import("./ui/CampaignScreen").then(m => ({ default: m.CampaignScreen })));

function ScreenFallback() {
  return (
    <div className="panel p-8 text-center">
      <div className="text-[11px] text-dim">Загрузка…</div>
    </div>
  );
}

type Tab = "hub" | "campaign" | "battle" | "run" | "duel" | "party" | "hero" | "inv" | "skills" | "more";
type ActiveScreen = Tab | "prestige" | "afk" | "bestiary" | "guildboss" | "battlepass" | "pet" | "tournament" | "base" | "social";

function CloudBadge({ onOpen }: { onOpen: () => void }) {
  const { inVk, cloudStatus, cloudDetail } = useVk();
  if (!inVk) return null;
  const map: Record<string, { c: string; label: string }> = {
    syncing: { c: "#f0b429", label: "⏳" },
    saved: { c: "#3fd0b6", label: "☁️" },
    error: { c: "#e5484d", label: "⚠️" },
    conflict: { c: "#f0b429", label: "⚠️" },
    offline: { c: "#8b98a9", label: "⚪" },
  };
  const st = map[cloudStatus] ?? map.offline;
  const text = cloudStatus === "saved" ? "сохранено"
    : cloudStatus === "syncing" ? "сохр…"
    : cloudStatus === "conflict" ? "конфликт"
    : cloudStatus === "error" ? (cloudDetail || "ошибка") : "офлайн";
  return (
    <button type="button" onClick={onOpen} disabled={cloudStatus !== "conflict"}
      className={`flex items-center gap-1 text-[9px] leading-none ${cloudStatus === "conflict" ? "cursor-pointer underline decoration-dotted underline-offset-2" : "cursor-default"}`}
      style={{ color: st.c }} title={cloudDetail}>
      <span className="text-[11px]">{st.label}</span>
      <span className="font-semibold">{text}</span>
    </button>
  );
}

function HUD({ onCloudOpen }: { onCloudOpen: () => void }) {
  const { s, stats } = useGame();
  const { user } = useVk();
  const cls = CLASSES[s.hero.classId];
  const hpPct = (s.hero.hp / stats.maxHp) * 100;
  return (
    <div className="panel px-3 py-2 safe-t">
      <div className="flex items-center gap-2.5">
        <div className={`relative w-10 h-10 shrink-0 rounded-xl grid place-items-center border overflow-hidden ${s.vip > 0 ? "vip-avatar" : ""}`}
          style={{ borderColor: s.vip > 0 ? "#ff316f" : cls.color + "77", background: `linear-gradient(160deg, ${cls.color}26, ${cls.color}0a)`, color: cls.color }}>
          {user?.photo_100 ? <img src={user.photo_100} alt="" className="w-full h-full object-cover" /> : <Icon n={s.hero.classId === "mage" ? "staff" : "bow"} className="w-5 h-5" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-display text-[13px] text-fog truncate flex items-center gap-1.5">
              {s.hero.name}
              <span className="text-[9px] text-gold shrink-0">УР. {s.hero.level}</span>
              {s.vip > 0 && VIP_LEVELS[Math.min(s.vip, VIP_LEVELS.length) - 1] && (
                <span className="text-[8px] font-display px-1 py-px rounded border leading-none flex items-center gap-0.5 shrink-0"
                  style={{
                    color: VIP_LEVELS[Math.min(s.vip, VIP_LEVELS.length) - 1].color,
                    borderColor: VIP_LEVELS[Math.min(s.vip, VIP_LEVELS.length) - 1].color + "66",
                    background: VIP_LEVELS[Math.min(s.vip, VIP_LEVELS.length) - 1].color + "1a",
                    boxShadow: `0 0 8px ${VIP_LEVELS[Math.min(s.vip, VIP_LEVELS.length) - 1].color}33`,
                  }}>
                  <Icon n="crown" className="w-2.5 h-2.5" />VIP {s.vip}
                </span>
              )}
            </span>
            <span className="text-[9px] text-dim tabular-nums shrink-0">{fmt(s.hero.xp)}/{fmt(xpNeed(s.hero.level))} XP</span>
          </div>
          <div className="relative h-1.5 mt-1 rounded-full bg-black/50 overflow-hidden">
            <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#3fd0b6] to-[#7ee8d6] transition-[width] duration-300"
              style={{ width: Math.min(100, (s.hero.xp / xpNeed(s.hero.level)) * 100) + "%" }} />
          </div>
          <div className="relative h-2.5 mt-1 rounded-full bg-black/50 overflow-hidden border border-white/5">
            <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-300"
              style={{
                width: Math.max(0, Math.min(100, hpPct)) + "%",
                background: hpPct < 30 ? "linear-gradient(180deg,#ff8a8e,#e5484d)" : "linear-gradient(180deg,#ff9068,#e05a30)",
                boxShadow: "0 0 8px rgba(229,72,77,0.5)",
              }} />
            <span className="absolute inset-0 grid place-items-center text-[8px] font-bold text-white/90 tabular-nums leading-none">
              {fmt(Math.max(0, s.hero.hp))} / {fmt(stats.maxHp)}
            </span>
          </div>
        </div>
        <div className="shrink-0 text-right space-y-0.5">
          <div className="flex items-center gap-1 justify-end text-gold font-bold text-[13px] tabular-nums">
            <Icon n="coin" className="w-3.5 h-3.5" filled />{fmt(s.hero.gold)}
          </div>
          <div className="flex items-center gap-1 justify-end text-mana font-bold text-[13px] tabular-nums">
            <Icon n="gem" className="w-3.5 h-3.5" filled />{fmt(s.hero.gems)}
          </div>
          <CloudBadge onOpen={onCloudOpen} />
        </div>
      </div>
    </div>
  );
}

function Toasts() {
  const { s, d } = useGame();
  // Каждый тост получает свой независимый таймер — появление новых тостов
  // не сбрасывает таймер уже показанных, поэтому они гарантированно исчезают.
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    for (const t of s.toasts) {
      if (timers.current.has(t.id)) continue;
      // Каждый новый тост звучит по своему типу; движок сам держит паузы,
      // чтобы пачки уведомлений не превращались в пулемёт.
      playToastSound(t.kind);
      const timer = setTimeout(() => {
        timers.current.delete(t.id);
        d({ type: "DISMISS_TOAST", id: t.id });
      }, 2600);
      timers.current.set(t.id, timer);
    }
    // Чистим таймеры тостов, которых уже нет (например, после ручного закрытия).
    for (const [id, timer] of timers.current) {
      if (!s.toasts.some(x => x.id === id)) {
        clearTimeout(timer);
        timers.current.delete(id);
      }
    }
  }, [s.toasts, d]);
  const style: Record<string, { c: string; i: string }> = {
    info: { c: "#8b98a9", i: "info" },
    gold: { c: "#f0b429", i: "coin" },
    loot: { c: "#c084fc", i: "bag" },
    warn: { c: "#e5484d", i: "skull" },
    gem: { c: "#4cc3ff", i: "gem" },
  };
  return (
    <div className="fixed top-2 inset-x-0 z-[60] flex flex-col items-center gap-1.5 px-4 pointer-events-none">
      {s.toasts.map(t => {
        const st = style[t.kind] ?? style.info;
        return (
          <button key={t.id} onClick={() => d({ type: "DISMISS_TOAST", id: t.id })}
            className="anim-toast panel px-3.5 py-2 flex items-center gap-2 max-w-sm text-left cursor-pointer"
            style={{ borderColor: st.c + "66", boxShadow: `0 6px 20px rgba(0,0,0,0.5), 0 0 12px ${st.c}22` }}>
            <span style={{ color: st.c }}><Icon n={st.i} className="w-4 h-4" filled={t.kind !== "info"} /></span>
            <span className="text-[12px] font-semibold" style={{ color: st.c }}>{t.text}</span>
          </button>
        );
      })}
    </div>
  );
}

function Nav({ tab, setTab }: { tab: ActiveScreen; setTab: (t: ActiveScreen) => void }) {
  const { s } = useGame();
  const claimReady = ACTS.some(a => actClaimable(s, a));
  const items: { id: ActiveScreen; n: string; i: string; badge?: boolean }[] = [
    { id: "hub", n: "База", i: "home", badge: claimReady },
    { id: "battle", n: "Бой", i: "sword" },
    { id: "run", n: "Рогалик", i: "route", badge: (s.shards > 0 || s.blood > 0) && !s.run.active },
    { id: "duel", n: "Дуэли", i: "crossed", badge: s.duel.tokens > 0 && s.duel.state === "idle" },
    { id: "party", n: "Пати", i: "users", badge: !!s.party },
    { id: "hero", n: "Герой", i: "user" },
    { id: "inv", n: "Рюкзак", i: "bag", badge: s.inv.length > 0 },
    { id: "skills", n: "Скилы", i: "spark", badge: s.hero.skillPoints > 0 },
    { id: "more", n: "Ещё", i: "dots" },
  ];
  return (
    <div className="panel mx-3 mb-2 safe-b px-1 py-1.5 grid grid-cols-9 gap-0.5 relative z-10">
      {items.map(it => {
        const active = tab === it.id;
        // Вкладка акта ещё не пройдена: показываем замок вместо мёртвой кнопки.
        const locked = !featureUnlocked(s, it.id);
        const hint = locked ? featureLockLabel(s, it.id) : null;
        return (
          <button key={it.id} disabled={locked} onClick={() => setTab(it.id)}
            title={hint ? `${it.n} — откроется: ${hint}` : it.n}
            aria-current={active ? "page" : undefined}
            className={`relative py-1.5 rounded-xl flex flex-col items-center gap-0.5 transition-all duration-150 ${active ? "text-gold bg-gold/12 border border-gold/30" : "text-dim border border-transparent"} ${locked ? "opacity-45" : ""}`}>
            <Icon n={locked ? "lock" : it.i} className="w-4 h-4" />
            <span className="text-[7.5px] font-display tracking-wide leading-none">{it.n}</span>
            {it.badge && !active && !locked && <span className="absolute top-1 right-1/4 w-1.5 h-1.5 rounded-full bg-arc shadow-[0_0_6px_#3fd0b6]" />}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Облако и устройство спорят о том, чей прогресс настоящий. Если игрок открыл
 * игру ещё на одном устройстве, локальный сейв отстаёт, и сервер отклоняет его
 * подряд. Молча показывать «ошибка» нельзя: игрок час играет состояние, которое
 * никуда не сохранится, и теряет его при первой перезагрузке.
 */
function CloudConflictSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { s, d } = useGame();
  const { cloudConflict, pullCloudState, pushLocalOverCloud } = useVk();
  const [busy, setBusy] = useState<"" | "pull" | "push">("");
  const [failed, setFailed] = useState<"" | "pull" | "push">("");
  if (!open || !cloudConflict) return null;
  const pull = async () => {
    setBusy("pull"); setFailed("");
    const cloud = await pullCloudState();
    setBusy("");
    if (cloud) { d({ type: "HYDRATE_STATE", state: cloud }); onClose(); }
    else setFailed("pull");
  };
  const push = async () => {
    setBusy("push"); setFailed("");
    const ok = await pushLocalOverCloud(s);
    setBusy("");
    if (!ok) setFailed("push"); else onClose();
  };
  return (
    <div className="fixed inset-0 z-[70] bg-black/75 grid place-items-center p-4" onClick={onClose}>
      <div className="panel anim-pop w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
        <div className="font-display text-[15px] text-gold">Облако и это устройство разошлись</div>
        <div className="mt-2 text-[12px] text-fog leading-relaxed">
          {cloudConflict === "revision"
            ? "Сейв этого устройства устарел: с момента загрузки в облако записалось другое сохранение."
            : "В облаке больше прогресса, чем на этом устройстве — обычно так бывает, когда играете и на телефоне, и на компьютере."}
        </div>
        <div className="mt-1.5 text-[11px] text-dim">Сохранение с этого устройства приостановлено, пока вы не выберете, что считать настоящим.</div>
        {failed && <div className="mt-2 text-[11px] text-blood">
          {failed === "pull"
            ? "Не получилось: облако не ответило. Попробуйте ещё раз."
            : "Сервер не пропустил перенос: он выдаётся не чаще раза в час. Попробуйте позже."}
        </div>}
        <div className="mt-4 flex flex-col gap-2">
          <button onClick={() => void pull()} disabled={busy !== ""}
            className="px-3 py-2.5 rounded-xl font-display text-[12px] text-ink bg-gold border border-gold/50 disabled:opacity-60">
            {busy === "pull" ? "Загружаю…" : "Взять облачный сейв"}
          </button>
          <div className="text-[10px] text-dim -mt-1">Текущая сессия на этом устройстве будет заменена.</div>
          <button onClick={() => void push()} disabled={busy !== ""}
            className="px-3 py-2.5 rounded-xl font-display text-[12px] text-fog border border-blood/50 bg-blood/10 disabled:opacity-60">
            {busy === "push" ? "Записываю…" : "Записать этот прогресс поверх облака"}
          </button>
          <div className="text-[10px] text-dim -mt-1">Облачный сейв будет перезаписан, отменить нельзя.</div>
          <button onClick={onClose} className="px-3 py-2 rounded-xl text-[12px] text-dim">
            Позже
          </button>
        </div>
      </div>
    </div>
  );
}

function Shell() {
  const { s, cloudBooted, cloudUnreachable, playOffline } = useGame();
  const { cloudConflict } = useVk();
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>(() => s.run.active ? "run" : "hub");
  const [moreSeg, setMoreSeg] = useState<MoreSegment>("opt");
  const [conflictOpen, setConflictOpen] = useState(false);
  const [mail, setMail] = useState<{ open: boolean; peer: MailPeer | null }>({ open: false, peer: null });
  // Новый конфликт ("" → причина) снова открывает подсказку; закрытая подсказка
  // при том же конфликте не всплывает назойливым повтором.
  useEffect(() => { if (cloudConflict) setConflictOpen(true); }, [cloudConflict]);
  if (!cloudBooted) return <LoadingScreen unreachable={cloudUnreachable} onPlayOffline={playOffline} />;
  return (
    <div className="h-full flex flex-col bg-dungeon bg-noise relative select-none" onContextMenu={e => e.preventDefault()}>
      {/* torches */}
      <div className="torch w-56 h-56 bg-ember/25 -top-20 -left-16" />
      <div className="torch w-64 h-64 bg-arc/15 top-1/3 -right-24" style={{ animationDelay: "-2.2s" }} />
      <div className="torch w-52 h-52 bg-gold/12 bottom-10 -left-20" style={{ animationDelay: "-4s" }} />

      <div className="relative z-10 h-full max-w-md mx-auto w-full flex flex-col">
        <div className="px-3 pt-2"><HUD onCloudOpen={() => setConflictOpen(true)} /></div>
        <main className="flex-1 overflow-y-auto scroll-slim overscroll-contain px-3 py-3">
          <div key={activeScreen} className="anim-screen">
            <Suspense fallback={<ScreenFallback />}>
            {activeScreen === "hub" && <HubScreen onNavigate={(target, segment) => {
              if (segment) setMoreSeg(segment);
              setActiveScreen(target);
            }} />}
            {activeScreen === "campaign" && <CampaignScreen onGoToBattle={() => setActiveScreen("battle")} />}
            {activeScreen === "battle" && <BattleScreen />}
            {activeScreen === "run" && <RunScreen />}
            {activeScreen === "duel" && <DuelScreen />}
            {activeScreen === "party" && <PartyScreen />}
            {activeScreen === "hero" && <HeroTab />}
            {activeScreen === "inv" && <InventoryTab />}
            {activeScreen === "skills" && <SkillsScreen />}
            {activeScreen === "more" && <MoreScreen initialSeg={moreSeg} />}
            {activeScreen === "prestige" && <PrestigeScreen />}
            {activeScreen === "afk" && <AFKRewardsScreen />}
            {activeScreen === "bestiary" && <BestiaryScreen />}
            {activeScreen === "guildboss" && <GuildBossScreen />}
            {activeScreen === "battlepass" && <BattlePassScreen />}
            {activeScreen === "pet" && <PetScreen />}
            {activeScreen === "tournament" && <TournamentScreen />}
            {activeScreen === "base" && <BaseScreen />}
            {activeScreen === "social" && <SocialScreen />}
            </Suspense>
          </div>
          <div className="h-2" />
        </main>
        <Nav tab={activeScreen} setTab={target => {
          if (target === "more") setMoreSeg("opt");
          setActiveScreen(target);
        }} />
      </div>
      <Toasts />
      <Modals />
      <CloudConflictSheet open={conflictOpen} onClose={() => setConflictOpen(false)} />
      <ChatPanel onUser={(id, name) => setMail({ open: true, peer: { id, name } })} />
      <MailPanel
        open={mail.open}
        peer={mail.peer}
        onToggle={() => setMail(m => ({ open: !m.open, peer: m.open ? m.peer : null }))}
        onPeer={peer => setMail(m => ({ ...m, peer }))}
        onClose={() => setMail(m => ({ ...m, open: false }))}
      />
    </div>
  );
}

function LoadingScreen({ unreachable = false, onPlayOffline, stage }: { unreachable?: boolean; onPlayOffline?: () => void; stage?: string }) {
  return (
    <div className="loading-screen bg-dungeon bg-noise grid place-items-center select-none">
      <div className="relative z-10 flex flex-col items-center gap-5">
        <div className="loading-mark">
          <div className="loading-mark-core" />
        </div>
        <div className="text-center">
          <div className="font-display text-xl tracking-[0.18em] text-gold">БЕЗДНА</div>
          <div className="mt-2 text-[10px] uppercase tracking-[0.28em] text-dim">Пробуждение героя</div>
        </div>
        {stage && <div className="text-[11px] text-arc text-center max-w-[280px]">{stage}</div>}
        {unreachable && onPlayOffline ? (
          <div className="flex flex-col items-center gap-3">
            <div className="text-[11px] text-dim text-center max-w-[240px]">
              Не удаётся соединиться с облаком. Можно продолжить офлайн — прогресс сохранится на устройстве и синхронизируется позже.
            </div>
            <button onClick={onPlayOffline}
              className="px-4 py-2 rounded-xl font-display text-[12px] text-ink bg-gold border border-gold/50 shadow-[0_0_16px_#f0b42944]">
              Играть офлайн
            </button>
          </div>
        ) : (
          <div className="loading-dots flex gap-1.5" aria-label="Загрузка">
            <span /><span /><span />
          </div>
        )}
        <div className="mt-4 text-[9px] text-dim/60 tabular-nums">build {BUILD_VERSION} · {BUILD_DATE}</div>
      </div>
    </div>
  );
}

function AppContent() {
  const { ready, initStage } = useVk();
  const [minimumReady, setMinimumReady] = useState(false);
  // Игра не стартует, пока условия не приняты: GameProvider вообще не монтируется,
  // поэтому сейв не пишется и облако не дёргается (правила VK Mini Apps 1.1.4).
  const [consented, setConsented] = useState(() => readConsent() > 0);

  useEffect(() => {
    const timer = setTimeout(() => setMinimumReady(true), 700);
    return () => clearTimeout(timer);
  }, []);

  // Звук разблокируется по первому касанию (политика автоплея браузеров),
  // музыка ставится на паузу в свёрнутой вкладке.
  useEffect(() => initAudioLifecycle(), []);

  if (!consented) return <ConsentScreen onAccept={() => setConsented(true)} />;
  if (!ready || !minimumReady) return <LoadingScreen stage={initStage} />;
  return <GameProvider><Shell /></GameProvider>;
}

export default function App() {
  return <VkProvider><AppContent /></VkProvider>;
}
