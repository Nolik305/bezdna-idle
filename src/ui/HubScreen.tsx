import type { CSSProperties, ReactNode } from "react";
import { useGame } from "../game/useGame";
import { activeSeasonalEvent, ACTS, CLASSES, DAILIES, ONLINE_BONUS, QUESTS, WEEKLIES, ZONES } from "../game/data";
import { actClaimable, boardOf, featureLockLabel, featureUnlocked, getMetric, todayStr } from "../game/logic";
import { HeroArt } from "./art";
import { Icon } from "./bits";
import type { MoreSegment } from "./MoreScreen";
import type { GameState } from "../game/types";

export type HubTarget = "campaign" | "battle" | "run" | "duel" | "party" | "hero" | "inv" | "skills" | "more" | "battlepass" | "tournament" | "pet" | "base";

function HubAction({ icon, label, hint, badge, locked, onClick, color = "#f0b429", compact = false }: {
  icon: string;
  label: string;
  hint?: string | null;
  badge?: boolean;
  locked?: boolean;
  onClick: () => void;
  color?: string;
  compact?: boolean;
}) {
  return (
    <button type="button" onClick={onClick} disabled={locked}
      aria-label={`${label}${hint ? `, ${hint}` : ""}`} title={hint ? `${label} — ${hint}` : label}
      className={`hub-action ${compact ? "hub-action-compact" : ""}`}
      style={{ "--action-color": color } as CSSProperties}>
      <span className="hub-action-icon"><Icon n={locked ? "lock" : icon} className={compact ? "w-5 h-5" : "w-[22px] h-[22px]"} /></span>
      <span className="hub-action-label">{label}</span>
      {hint && <span className="hub-action-hint">{hint}</span>}
      {badge && !locked && <span className="hub-badge" aria-label="Есть награда" />}
    </button>
  );
}

function QuickAction({ icon, label, badge, locked, hint, onClick }: {
  icon: string;
  label: string;
  badge?: boolean;
  locked?: boolean;
  hint?: string | null;
  onClick: () => void;
}) {
  return (
    <button type="button" className="hub-quick" onClick={onClick} disabled={locked}
      title={locked && hint ? `${label} — откроется: ${hint}` : label}
      aria-label={locked && hint ? `${label}, откроется: ${hint}` : label}>
      <span className="hub-quick-icon"><Icon n={locked ? "lock" : icon} className="w-5 h-5" /></span>
      <span>{label}</span>
      {locked && hint && <small>{hint}</small>}
      {badge && !locked && <span className="hub-badge" aria-label="Есть награда" />}
    </button>
  );
}

function StageSide({ children, side }: { children: ReactNode; side: "left" | "right" }) {
  return <div className={`hub-shortcuts hub-shortcuts-${side}`}>{children}</div>;
}

// Банер «за онлайн в игре»: копит время, пока клиент открыт, и раз в сутки
// выдаёт набор целиком — кристаллы, капли, проходку в Бездну и попытку пати.
function OnlineBonusBanner({ s, onClaim }: { s: GameState; onClaim: () => void }) {
  const on = s.online;
  const today = !!on && on.date === todayStr();
  const claimed = !!on && today && on.claimed;
  const sec = today ? Math.min(ONLINE_BONUS.sec, on!.sec) : 0;
  const ready = !claimed && sec >= ONLINE_BONUS.sec;
  const leftMin = Math.max(1, Math.ceil((ONLINE_BONUS.sec - sec) / 60));
  return (
    <section className="panel px-3 py-2.5 flex items-center gap-3" aria-label="Бонус за онлайн">
      <span className="w-9 h-9 shrink-0 rounded-lg grid place-items-center border border-gold/40 bg-gold/10 text-gold">
        <Icon n="gift" className="w-5 h-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-display text-[12px] text-fog">БОНУС ЗА ОНЛАЙН</div>
        <div className="text-[9px] text-dim">
          {claimed
            ? "Забран. Новый бонус — завтра"
            : ready
              ? `+${ONLINE_BONUS.gems} кристаллов · +${ONLINE_BONUS.blood} капли · проходка · попытка пати`
              : `Онлайн ${Math.floor(sec / 60)} мин из ${ONLINE_BONUS.sec / 60}: через ${leftMin} мин`}
        </div>
      </div>
      {!claimed && (ready ? (
        <button type="button" className="btn btn-gold px-3 py-1.5 text-[11px]" onClick={onClaim}>ЗАБРАТЬ</button>
      ) : (
        <span className="text-[10px] text-dim tabular-nums shrink-0">{leftMin} мин</span>
      ))}
    </section>
  );
}

export function HubScreen({ onNavigate }: { onNavigate: (target: HubTarget, segment?: MoreSegment) => void }) {
  const { s, d } = useGame();
  const zone = ZONES[s.battle.zone] ?? ZONES[0];
  const activeEvent = activeSeasonalEvent();
  const eventReady = !!activeEvent && activeEvent.tiers.some((tier, index) =>
    !s.seasonal.claimed.includes(index) && s.seasonal.points >= tier.pts);
  const questReady = [
    ...QUESTS.filter(q => !s.questsClaimed.includes(q.id)),
    ...DAILIES.filter(q => !s.daily.claimed.includes(q.id)),
    ...WEEKLIES.filter(q => !s.weekly.claimed.includes(q.id)),
    ...boardOf(s, "daily").filter(c => !s.daily.claimed.includes(c.id)),
    ...boardOf(s, "weekly").filter(c => !s.weekly.claimed.includes(c.id)),
  ].some(q => getMetric(s, q.metric) >= q.target);
  const campaignReady = ACTS.some(act => actClaimable(s, act));
  const lock = (id: string) => !featureUnlocked(s, id);
  const hint = (id: string) => featureLockLabel(s, id);
  const open = (target: HubTarget, segment?: MoreSegment) => () => onNavigate(target, segment);
  const currentFight: { target: HubTarget; icon: string; label: string; hint: string } = s.party
    ? { target: "party", icon: "users", label: s.party.state === "fight" ? "ВЕРНУТЬСЯ В ПАТИ" : "ИТОГ РЕЙДА", hint: s.party.bossName }
    : s.run.active
      ? {
          target: "run",
          icon: s.run.kind === "portal" ? "gate" : "route",
          label: "ПРОДОЛЖИТЬ БОЙ",
          hint: `${s.run.kind === "portal" ? `Портал ${s.run.depth}` : "Экспедиция"} · волна ${s.run.wave}`,
        }
      : s.duel.state !== "idle"
        ? {
            target: "duel",
            icon: "crossed",
            label: s.duel.state === "search" ? "ПОИСК СОПЕРНИКА" : s.duel.state === "confirm" ? "ПОДТВЕРДИТЬ ДУЭЛЬ" : s.duel.state === "result" ? "ИТОГ ДУЭЛИ" : "ВЕРНУТЬСЯ К ДУЭЛИ",
            hint: s.duel.foe?.name ?? "Дуэли",
          }
        : { target: "battle", icon: "sword", label: "В БОЙ", hint: zone.name };

  return (
    <div className="hub-screen">
      <section className="hub-stage" aria-label="Главная база">
        <div className="hub-backdrop" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}bg/arena.jpg)` }} />
        <div className="hub-scrim" />
        <div className="hub-stage-header">
          <div>
            <div className="hub-kicker"><Icon n="home" className="w-3.5 h-3.5" />ЛАГЕРЬ У БЕЗДНЫ</div>
            <h1 className="hub-title">{CLASSES[s.hero.classId].name} · {s.hero.level} ур.</h1>
          </div>
          <span className="hub-location"><Icon n="map" className="w-3 h-3" />{zone.name}</span>
        </div>

        <StageSide side="left">
          <HubAction icon="map" label="Поход" badge={campaignReady} onClick={open("campaign")} />
          <HubAction icon="route" label="Рогалик" locked={lock("run")} hint={hint("run")} badge={(s.shards > 0 || s.blood > 0) && !s.run.active} onClick={open("run")} color="#3fd0b6" />
          <HubAction icon="crossed" label="Дуэли" locked={lock("duel")} hint={hint("duel")} badge={s.duel.tokens > 0 && s.duel.state === "idle"} onClick={open("duel")} color="#4cc3ff" />
        </StageSide>
        <StageSide side="right">
          <HubAction icon="bag" label="Лавка" onClick={open("more", "shop")} />
          <HubAction icon="flame" label="Ивенты" hint={activeEvent?.name ?? "Сезонные события"} badge={eventReady} onClick={open("more", "event")} color="#ff6b3d" />
          <HubAction icon="ticket" label="Пропуск" locked={lock("battlepass")} hint={hint("battlepass")} onClick={open("battlepass")} color="#c084fc" />
        </StageSide>

        <div className="hub-portal" aria-hidden />
        <div className="hub-ground" aria-hidden />
        <HeroArt classId={s.hero.classId} equip={s.equip} className="hub-hero" />

        <div className="hub-stage-footer">
          <button type="button" className="btn btn-gold hub-primary" onClick={open(currentFight.target)}>
            <Icon n={currentFight.icon} className="w-5 h-5" />
            <span>{currentFight.label}</span>
            <small>{currentFight.hint}</small>
          </button>
        </div>
      </section>

      <OnlineBonusBanner s={s} onClaim={() => d({ type: "ONLINE_CLAIM" })} />

      <section className="panel hub-section" aria-labelledby="hub-sections-title">
        <div className="hub-section-heading">
          <h2 id="hub-sections-title">ГЕРОЙ И ЗАНЯТИЯ</h2>
          <span>{questReady ? "Есть готовые награды" : "Все разделы рядом"}</span>
        </div>
        <div className="hub-quick-grid">
          <QuickAction icon="user" label="Герой" onClick={open("hero")} />
          <QuickAction icon="bag" label="Рюкзак" badge={s.inv.length > 0} onClick={open("inv")} />
          <QuickAction icon="spark" label="Скилы" badge={s.hero.skillPoints > 0} onClick={open("skills")} />
          <QuickAction icon="scroll" label="Награды" badge={questReady} onClick={open("more", "quests")} />
          <QuickAction icon="trophy" label="Свершения" locked={lock("ach")} hint={hint("ach")} onClick={open("more", "ach")} />
          <QuickAction icon="gear" label="Крафт" locked={lock("craft")} hint={hint("craft")} onClick={open("more", "craft")} />
          <QuickAction icon="map" label="Атлас" locked={lock("atlas")} hint={hint("atlas")} onClick={open("more", "atlas")} />
          <QuickAction icon="users" label="Пати" locked={lock("party")} hint={hint("party")} badge={!!s.party} onClick={open("party")} />
          <QuickAction icon="users" label="Гильдия" locked={lock("guild")} hint={hint("guild")} onClick={open("more", "guild")} />
          <QuickAction icon="crossed" label="Босс ГВ" locked={lock("guildboss")} hint={hint("guildboss")} onClick={open("more", "guildboss")} />
          <QuickAction icon="trophy" label="Турнир" locked={lock("tournament")} hint={hint("tournament")} onClick={open("tournament")} />
          <QuickAction icon="paw" label="Питомец" locked={lock("pet")} hint={hint("pet")} onClick={open("pet")} />
          <QuickAction icon="skull" label="Бестиарий" locked={lock("bestiary")} hint={hint("bestiary")} onClick={open("more", "bestiary")} />
          <QuickAction icon="book" label="Летопись" locked={lock("journal")} hint={hint("journal")} onClick={open("more", "journal")} />
          <QuickAction icon="ghost" label="Офлайн" locked={lock("afk")} hint={hint("afk")} onClick={open("more", "afk")} />
          <QuickAction icon="crown" label="Престиж" locked={lock("prestige")} hint={hint("prestige")} onClick={open("more", "prestige")} />
          <QuickAction icon="home" label="Укрепления" locked={lock("base")} hint={hint("base")} onClick={open("base")} />
          <QuickAction icon="heart" label="Социал" locked={lock("social")} hint={hint("social")} onClick={open("more", "social")} />
          <QuickAction icon="sliders" label="Опции" onClick={open("more", "opt")} />
        </div>
      </section>
    </div>
  );
}
