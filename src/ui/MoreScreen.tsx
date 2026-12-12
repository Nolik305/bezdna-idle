import { lazy, Suspense, useEffect, useState } from "react";
import { useGame } from "../game/useGame";
import { CHAIN, SHARPEN_STONES, ZONES, DAILIES, WEEKLIES, ACHS, SHOP, SHOP_ROTATION_MS, shopRefreshCost, VIP_LEVELS, CONTRACT_BOARD_BONUS, CONTRACT_WEEK_BONUS, ROMAN, chainRewardOf, type QuestDef, type ContractReward, type ChainQuestDef } from "../game/data";
import { fmt, getMetric, saveGame, currentShopOffers, boardOf, rewardText, chainStep, chainQuest, chainReady, chainGoalDone, chainGoalLabel, chainLevelGain } from "../game/logic";
import { Bar, Icon, SectionTitle } from "./bits";
import { AdButton } from "./AdButton";
import { useVk, API_URL } from "../platform/vk";
import { SoundSeg } from "./SoundSeg";
import { BUILD_VERSION, BUILD_DATE } from "../buildInfo";
import { AdminPanel } from "./AdminPanel";
import { ModerationPanel } from "./ModerationPanel";
import { CraftSeg } from "./CraftScreen";
import { HelpSeg } from "./HelpScreen";
import { openPlayerCard } from "./playerCardBus";
import { EventSeg } from "./EventScreen";
import { GuildSeg } from "./GuildScreen";

// Тяжёлые разделы грузим по требованию — как и App.tsx, чтобы попадали
// в общие ленивые чанки, а не в основной бандл.
const PrestigeScreen = lazy(() => import("./PrestigeScreen").then(m => ({ default: m.PrestigeScreen })));
const AFKRewardsScreen = lazy(() => import("./AFKRewardsScreen").then(m => ({ default: m.AFKRewardsScreen })));
const BestiaryScreen = lazy(() => import("./BestiaryScreen").then(m => ({ default: m.BestiaryScreen })));
const GuildBossScreen = lazy(() => import("./GuildBossScreen").then(m => ({ default: m.GuildBossScreen })));
const BattlePassScreen = lazy(() => import("./BattlePassScreen").then(m => ({ default: m.BattlePassScreen })));
const PetScreen = lazy(() => import("./PetScreen").then(m => ({ default: m.PetScreen })));
const TournamentScreen = lazy(() => import("./TournamentScreen").then(m => ({ default: m.TournamentScreen })));
const BaseScreen = lazy(() => import("./BaseScreen").then(m => ({ default: m.BaseScreen })));
const SocialScreen = lazy(() => import("./SocialScreen").then(m => ({ default: m.SocialScreen })));
const AtlasScreen = lazy(() => import("./AtlasScreen").then(m => ({ default: m.AtlasScreen })));
const JournalScreen = lazy(() => import("./JournalScreen").then(m => ({ default: m.JournalScreen })));

export type MoreSegment = "quests" | "shop" | "ach" | "craft" | "event" | "guild" | "opt" | "help" | "admin" | "mod" | "prestige" | "afk" | "bestiary" | "guildboss" | "battlepass" | "pet" | "tournament" | "base" | "social" | "atlas" | "journal";

/** Иконки витрины: часть — имена спрайтов, часть — готовые эмодзи ресурсов. */
const isEmoji = (icon: string) => /\p{Extended_Pictographic}/u.test(icon);

/** Награда квеста и контракта в одном типе: контракты платят ещё и осколками. */
type RewardLike = QuestDef["reward"] & Partial<ContractReward>;

function QuestRow({ def, done, progress, onClaim }: {
  def: { id: string; title: string; desc: string; metric: string; target: number; flavor: string; reward: RewardLike };
  done: boolean; progress: number; onClaim: () => void;
}) {
  if (done) return null; // забранные — скрываем, чтобы не мешали
  const ready = progress >= def.target;
  return (
    <div className={`bg-abyss/60 border rounded-xl p-3 ${ready ? "border-gold/50" : "border-line/60"}`}
      style={ready ? { boxShadow: "0 0 14px rgba(240,180,41,0.15)" } : undefined}>
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <div className="font-display text-[13px] text-fog flex items-center gap-1.5">
            {ready && <Icon n="check" className="w-3.5 h-3.5 text-gold" />}{def.title}
          </div>
          <div className="text-[11px] text-dim">{def.desc}</div>
          {def.flavor && <div className="text-[10px] text-dim/70 italic mt-0.5">«{def.flavor}»</div>}
        </div>
        <div className="shrink-0 text-right">
          <div className="flex items-center gap-2 justify-end text-[11px] font-bold">
            {def.reward.gold && <span className="text-gold flex items-center gap-0.5"><Icon n="coin" className="w-3.5 h-3.5" filled />{fmt(def.reward.gold)}</span>}
            {def.reward.gems && <span className="text-mana flex items-center gap-0.5"><Icon n="gem" className="w-3.5 h-3.5" filled />{def.reward.gems}</span>}
            {def.reward.tokens && <span className="text-arc flex items-center gap-0.5"><Icon n="ticket" className="w-3.5 h-3.5" />{def.reward.tokens}</span>}
            {def.reward.shards && <span className="text-mana flex items-center gap-0.5"><Icon n="shard" className="w-3.5 h-3.5" filled />{def.reward.shards}</span>}
            {def.reward.blood && <span className="text-ember flex items-center gap-0.5"><Icon n="drop" className="w-3.5 h-3.5" filled />{def.reward.blood}</span>}
            {def.reward.potions && <span className="text-purple-300 flex items-center gap-0.5"><Icon n="flask" className="w-3.5 h-3.5" />{def.reward.potions}</span>}
          </div>
          <button disabled={!ready} onClick={onClaim} className="btn btn-gold px-3 py-1.5 text-[11px] mt-1">Забрать</button>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Bar v={progress} max={def.target} color={ready ? "#f0b429" : "#3fd0b6"} h="h-1.5" className="flex-1" />
        <span className="text-[10px] text-dim tabular-nums">{fmt(Math.min(progress, def.target))}/{fmt(def.target)}</span>
      </div>
    </div>
  );
}

function ContractBoard({ period }: { period: "daily" | "weekly" }) {
  const { s, d } = useGame();
  const board = boardOf(s, period);
  const claimed = period === "daily" ? s.daily.claimed : s.weekly.claimed;
  const left = board.filter(c => !claimed.includes(c.id));
  const ready = left.filter(c => getMetric(s, c.metric) >= c.target).length;
  const bonus = period === "daily" ? CONTRACT_BOARD_BONUS : CONTRACT_WEEK_BONUS;
  return (
    <div className="panel p-3">
      <SectionTitle icon="scroll" right={
        <span className="text-[10px] text-dim">
          {board.length ? `${board.length - left.length}/${board.length} · ` : ""}
          {period === "daily" ? "набор меняется в полночь" : "набор меняется в понедельник"}
        </span>
      }>
        КОНТРАКТЫ {period === "daily" ? "ДНЯ" : "НЕДЕЛИ"}
      </SectionTitle>
      {!board.length ? (
        <p className="text-[11px] text-dim">Контракты появятся, когда откроются нужные системы.</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            {left.map(c => (
              <QuestRow key={c.id} def={c} done={false} progress={getMetric(s, c.metric)}
                onClaim={() => d({ type: "CLAIM_CONTRACT", id: c.id, period })} />
            ))}
          </div>
          {left.length ? (
            <p className="text-[10px] text-dim mt-2">
              Закрыть всю доску — сверху {rewardText(bonus)}{ready ? ` · готово к забору: ${ready}` : ""}
            </p>
          ) : (
            <p className="text-[10px] text-gold">Доска закрыта — бонус забран.</p>
          )}
        </>
      )}
    </div>
  );
}

/** Награды шага: золото, кристаллы, искры, зелья, камни заточки. */
function ChainRewards({ q, prestigeCount }: { q: ChainQuestDef; prestigeCount: number }) {
  // Повторный круг показывает ту же долю, что реально выдаст CLAIM_CHAIN.
  const r = chainRewardOf(q, prestigeCount);
  return (
    <div className="flex flex-wrap items-center gap-2 justify-end text-[11px] font-bold">
      {r.gold && <span className="text-gold flex items-center gap-0.5"><Icon n="coin" className="w-3.5 h-3.5" filled />{fmt(r.gold)}</span>}
      {r.gems && <span className="text-mana flex items-center gap-0.5"><Icon n="gem" className="w-3.5 h-3.5" filled />{r.gems}</span>}
      {r.sparks && <span className="text-arc flex items-center gap-0.5"><Icon n="spark" className="w-3.5 h-3.5" filled />{r.sparks}</span>}
      {r.potions && <span className="text-purple-300 flex items-center gap-0.5"><Icon n="flask" className="w-3.5 h-3.5" />{r.potions}</span>}
      {Object.entries(r.stones ?? {}).map(([key, n]) => {
        const def = SHARPEN_STONES.find(x => x.key === key);
        return <span key={key} className="flex items-center gap-0.5" style={{ color: def?.color ?? "#9aa5b1" }}><Icon n="stone" className="w-3.5 h-3.5" />{n}</span>;
      })}
    </div>
  );
}

/**
 * Цепочка: один активный шаг за раз. Уровень — пол, а не «+N»: кривая на 80
 * уровней стоит 97.9M опыта, поэтому шаги дают уровни, а сырой опыт идёт с тварей.
 */
function ChainPanel() {
  const { s, d } = useGame();
  const step = chainStep(s);
  const q = chainQuest(s);
  const ready = chainReady(s);
  const gain = q ? chainLevelGain(s, q) : 0;
  const zone = q ? ZONES[q.zone] : null;
  const next = CHAIN.slice(step + 1, step + 4);
  return (
    <div className="panel p-3">
      <SectionTitle icon="scroll" right={<span className="text-[10px] text-dim">шаг {Math.min(step + 1, CHAIN.length)}/{CHAIN.length}</span>}>
        ЦЕПОЧКА
      </SectionTitle>
      {!q ? (
        <p className="text-[11px] text-gold">
          Все {CHAIN.length} шагов сданы. Дальше — Бездна, походы и престиж: после сброса цепочка играется заново.
        </p>
      ) : (
        <>
          <div className={`bg-abyss/60 border rounded-xl p-3 ${ready ? "border-gold/50" : "border-line/60"}`}
            style={ready ? { boxShadow: "0 0 14px rgba(240,180,41,0.15)" } : undefined}>
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <div className="text-[10px] text-dim">акт {ROMAN[q.act - 1] ?? q.act} · {zone?.name ?? "зона"} · уровень {q.level}</div>
                <div className="font-display text-[13px] text-fog flex items-center gap-1.5">
                  {ready && <Icon n="check" className="w-3.5 h-3.5 text-gold" />}{q.title}
                </div>
                <div className="text-[11px] text-dim">{q.desc}</div>
                {q.flavor && <div className="text-[10px] text-dim/70 italic mt-0.5">«{q.flavor}»</div>}
              </div>
              <div className="shrink-0 text-right">
                <ChainRewards q={q} prestigeCount={s.prestige.count} />
                {s.prestige.count > 0 && (
                  <div className="text-[10px] text-dim mt-0.5">повторный круг: награды вдвое</div>
                )}
                {gain > 0 && <div className="text-[11px] text-gold font-bold mt-1">уровень {q.level} (+{gain})</div>}
                <div className="flex gap-1.5 justify-end mt-1">
                  {s.battle.zone !== q.zone && s.zones > q.zone && (
                    <button onClick={() => d({ type: "SET_ZONE", zone: q.zone })} className="btn px-2.5 py-1.5 text-[11px]">В зону</button>
                  )}
                  <button disabled={!ready} onClick={() => d({ type: "CLAIM_CHAIN" })} className="btn btn-gold px-3 py-1.5 text-[11px]">Забрать</button>
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-col gap-1.5">
              {q.goals.map((g, i) => {
                const done = chainGoalDone(s, g, i);
                const full = done >= g.target;
                return (
                  <div key={i} className="flex items-center gap-2">
                    <span className={`text-[10px] w-40 shrink-0 truncate ${full ? "text-gold" : "text-dim"}`}>{chainGoalLabel(g)}</span>
                    <Bar v={done} max={g.target} color={full ? "#f0b429" : "#3fd0b6"} h="h-1.5" className="flex-1" />
                    <span className="text-[10px] text-dim tabular-nums w-16 text-right">{fmt(Math.min(done, g.target))}/{fmt(g.target)}</span>
                  </div>
                );
              })}
            </div>
          </div>
          {!!next.length && (
            <div className="mt-2 flex flex-col gap-1">
              {next.map((n, i) => (
                <div key={n.id} className="flex items-center gap-2 text-[10px] text-dim/70">
                  <Icon n="lock" className="w-3 h-3 shrink-0" />
                  <span className="truncate flex-1">{step + 2 + i}. {n.title}</span>
                  <span className="shrink-0">{ZONES[n.zone]?.name} · ур. {n.level}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function QuestsSeg() {
  const { s, d } = useGame();
  // выполненные (готовые к забору) поднимаем наверх
  const dailies = [...DAILIES].sort((a, b) =>
    (getMetric(s, b.metric) >= b.target ? 1 : 0) - (getMetric(s, a.metric) >= a.target ? 1 : 0));
  const weeklies = [...WEEKLIES].sort((a, b) =>
    (getMetric(s, b.metric) >= b.target ? 1 : 0) - (getMetric(s, a.metric) >= a.target ? 1 : 0));
  return (
    <div className="flex flex-col gap-2.5">
      <ChainPanel />
      <ContractBoard period="daily" />
      <ContractBoard period="weekly" />
      <div className="panel p-3">
        <SectionTitle icon="refresh" right={<span className="text-[10px] text-dim">обновляются ежедневно</span>}>ЕЖЕДНЕВКИ</SectionTitle>
        <div className="flex flex-col gap-2">
          {dailies.map(q => (
            <QuestRow key={q.id} def={q} done={s.daily.claimed.includes(q.id)} progress={getMetric(s, q.metric)}
              onClaim={() => d({ type: "CLAIM_DAILY", id: q.id })} />
          ))}
        </div>
      </div>
      <div className="panel p-3">
        <SectionTitle icon="crown" right={<span className="text-[10px] text-dim">сброс в понедельник</span>}>ЕЖЕНЕДЕЛЬНИК</SectionTitle>
        <div className="flex flex-col gap-2">
          {weeklies.map(q => (
            <QuestRow key={q.id} def={q} done={s.weekly.claimed.includes(q.id)} progress={getMetric(s, q.metric)}
              onClaim={() => d({ type: "CLAIM_WEEKLY", id: q.id })} />
          ))}
        </div>
      </div>
    </div>
  );
}

function VipPanel() {
  const { s, d } = useGame();
  const cur = s.vip > 0 ? VIP_LEVELS[s.vip - 1] : null;
  const next = s.vip < VIP_LEVELS.length ? VIP_LEVELS[s.vip] : null;
  return (
    <div className="panel p-3 relative overflow-hidden">
      <div className="absolute -top-14 -right-10 w-36 h-36 rounded-full blur-2xl pointer-events-none"
        style={{ background: (cur?.color ?? "#f0b429") + "2e" }} />
      <SectionTitle icon="crown" right={cur
        ? <span className="text-[10px] font-display" style={{ color: cur.color }}>VIP {s.vip} · {cur.name.toUpperCase()}</span>
        : <span className="text-[10px] text-dim">не активирован</span>}>
        ПРИВИЛЕГИИ
      </SectionTitle>

      {cur && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {cur.perks.map(p => (
            <span key={p} className="text-[9px] font-bold px-2 py-1 rounded-md border"
              style={{ color: cur.color, borderColor: cur.color + "55", background: cur.color + "12" }}>
              {p}
            </span>
          ))}
        </div>
      )}

      {next ? (
        <div className="bg-abyss/60 border rounded-xl p-3" style={{ borderColor: next.color + "44" }}>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="font-display text-[13px]" style={{ color: next.color }}>VIP {s.vip + 1} · {next.name.toUpperCase()}</span>
            <span className="ml-auto text-[9px] text-dim">воскрешение за {next.respawn} с</span>
          </div>
          <div className="flex flex-wrap gap-1 mb-3">
            {next.perks.map(p => (
              <span key={p} className="text-[9px] px-1.5 py-0.5 rounded bg-panel2 text-fog/85 border border-line/60">{p}</span>
            ))}
          </div>
          <button disabled={s.hero.gems < next.cost} onClick={() => d({ type: "BUY_VIP" })}
            className="btn btn-gold w-full py-2.5 text-[13px] flex items-center justify-center gap-1.5">
            <Icon n="gem" className="w-4 h-4" filled />АКТИВИРОВАТЬ ЗА {fmt(next.cost)}
          </button>
        </div>
      ) : (
        <div className="text-center text-[11px] text-dim py-2">Максимальный VIP. Бездна уважает таких клиентов.</div>
      )}
    </div>
  );
}

function ShopSeg() {
  const { s, d } = useGame();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const view = currentShopOffers(s, now);
  const refreshCost = shopRefreshCost(view.refresh);
  const untilNext = SHOP_ROTATION_MS - (now % SHOP_ROTATION_MS);
  const sparks = s.resources.voidspark || 0;
  return (
    <div className="flex flex-col gap-3">
      <VipPanel />
      <div className="panel p-3">
        <SectionTitle icon="goblin" right={<span className="text-[10px] text-dim">смена через {Math.floor(untilNext / 3600_000)} ч {Math.floor(untilNext / 60_000) % 60} мин</span>}>
          ВИТРИНА
        </SectionTitle>
        <div className="grid grid-cols-2 gap-2.5">
          {view.offers.map(offer => {
            const gold = offer.currency === "gold";
            const bought = view.bought.includes(offer.id);
            const afford = gold ? s.hero.gold >= offer.cost : s.hero.gems >= offer.cost;
            return (
              <div key={offer.id} className={`bg-abyss/60 border rounded-xl p-3 flex flex-col ${offer.kind === "abyss" ? "border-arc/60" : "border-line/60"}`}>
                <div className={`w-12 h-12 mx-auto mb-2 rounded-xl grid place-items-center border ${offer.kind === "abyss" ? "border-arc/40 bg-arc/10 text-arc" : "border-gold/30 bg-gold/8 text-gold"}`}>
                  {isEmoji(offer.icon) ? <span className="text-[22px] leading-none">{offer.icon}</span> : <Icon n={offer.icon} className="w-7 h-7" />}
                </div>
                <div className="font-display text-[12px] text-fog text-center leading-tight">{offer.name}</div>
                <div className="text-[10px] text-dim text-center mt-1 flex-1">{offer.desc}</div>
                <button disabled={bought || !afford} onClick={() => d({ type: "BUY_OFFER", id: offer.id })}
                  aria-label={bought ? `Уже куплено: ${offer.name}` : `Купить: ${offer.name}`}
                  className={`btn ${gold ? "btn-gold" : "btn-arc"} w-full py-2 text-[12px] mt-2 flex items-center justify-center gap-1`}>
                  {bought ? "Куплено" : <><Icon n={gold ? "coin" : "gem"} className="w-3.5 h-3.5" filled />{fmt(offer.cost)}</>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-2 mt-3">
          <button disabled={s.hero.gems < refreshCost} onClick={() => d({ type: "SHOP_REFRESH" })}
            className="btn btn-arc px-3 py-2 text-[11px] flex items-center gap-1">
            <Icon n="gem" className="w-3.5 h-3.5" filled />Обновить за {refreshCost}
          </button>
          <AdButton kind="shop_refresh" label="Обновить за ролик" />
        </div>
        <p className="text-[10px] text-dim/70 text-center mt-2">
          Витрина меняется сама каждые 6 часов. Снаряжение Бездны попадается редко — и только на глубине, следующей за открытой.
        </p>
      </div>
      <div className="panel p-3">
        <SectionTitle icon="coin" right={<span className="text-[10px] text-dim">Искр Пустоты: {fmt(sparks)}</span>}>ПОСТОЯННЫЕ ТОВАРЫ</SectionTitle>
        <div className="grid grid-cols-2 gap-2.5">
          {SHOP.map(def => {
            const gold = def.currency === "gold";
            const afford = gold ? s.hero.gold >= def.cost : s.hero.gems >= def.cost;
            return (
              <div key={def.id} className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col">
                <div className="w-12 h-12 mx-auto mb-2 rounded-xl grid place-items-center border border-gold/30 bg-gold/8 text-gold">
                  <Icon n={def.icon} className="w-7 h-7" />
                </div>
                <div className="font-display text-[12px] text-fog text-center leading-tight">{def.name}</div>
                <div className="text-[10px] text-dim text-center mt-1 flex-1">{def.desc}</div>
                <button disabled={!afford} onClick={() => d({ type: "BUY_SHOP", id: def.id })}
                  className={`btn ${gold ? "btn-gold" : "btn-arc"} w-full py-2 text-[12px] mt-2 flex items-center justify-center gap-1`}>
                  <Icon n={gold ? "coin" : "gem"} className="w-3.5 h-3.5" filled />{fmt(def.cost)}
                </button>
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2 mt-3">
          <span className="text-[10px] text-dim">Искры Пустоты — ресурс точки предмета</span>
          <AdButton kind="spark" label="+1 искра" />
        </div>
      </div>
    </div>
  );
}

function AchSeg() {
  const { s, d } = useGame();
  const [limit, setLimit] = useState(10);
  const claimed = s.achClaimed.length;
  const list = ACHS
    .filter(a => !s.achClaimed.includes(a.id)) // забранные — скрываем
    .sort((a, b) =>
      (getMetric(s, b.metric) >= b.target ? 1 : 0) - (getMetric(s, a.metric) >= a.target ? 1 : 0));
  const shown = list.slice(0, limit);
  return (
    <div className="panel p-3">
      <SectionTitle icon="trophy" right={<span className="text-[10px] text-dim">{claimed}/{ACHS.length}</span>}>ДОСТИЖЕНИЯ</SectionTitle>
      <div className="flex flex-col gap-2">
        {shown.map(a => {
          const p = getMetric(s, a.metric);
          const ready = p >= a.target;
          return (
            <div key={a.id} className={`bg-abyss/60 border rounded-xl px-3 py-2.5 flex items-center gap-2.5 ${ready ? "border-mana/50" : "border-line/60"}`}>
              <div className={`w-9 h-9 shrink-0 rounded-lg grid place-items-center border ${ready ? "text-mana border-mana/50 bg-mana/10" : "text-gold/70 border-line bg-panel2"}`}>
                <Icon n={ready ? "check" : "trophy"} className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-display text-[12px] text-fog">{a.title}</div>
                <div className="text-[10px] text-dim">{a.desc} · <span className="text-mana font-bold">+{a.reward.gems} крист.</span></div>
                <Bar v={p} max={a.target} color={ready ? "#4cc3ff" : "#33415a"} h="h-1" className="mt-1.5" />
              </div>
              <button disabled={!ready} onClick={() => d({ type: "CLAIM_ACH", id: a.id })} className="btn btn-arc px-2.5 py-1.5 text-[10px] shrink-0">Взять</button>
            </div>
          );
        })}
        {list.length > shown.length && (
          <button onClick={() => setLimit(n => n + 10)} className="btn btn-dark w-full py-2 text-[10px]">
            Показать ещё {Math.min(10, list.length - shown.length)} из {list.length}
          </button>
        )}
      </div>
    </div>
  );
}

function OptSeg() {
  const { s, d } = useGame();
  const { inVk, launchParams, initStage, user, friends, serverMmr, serverProfile, leaderboard, cloudStatus, cloudDetail, diag, saveGameState, deleteAccount, guildMine } = useVk();
  const [askDelete, setAskDelete] = useState(false);
  const [guildNote, setGuildNote] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const doDelete = async () => {
    setDeleting(true);
    setDeleteError("");
    // В веб-превью облака нет: там удаление — только локальный сейв.
    if (inVk && launchParams) {
      const res = await deleteAccount(s.hero.level);
      // На сервере персонажа нет (новый аккаунт ещё не сохранился) — тогда
      // удаляем только локальную копию, это тот же итог для игрока.
      if (!res.ok && res.error !== "player_not_found") {
        setDeleting(false);
        setDeleteError(
          res.error === "banned" ? "Забаненного персонажа удалить нельзя: бан переживает удаление, а чистка истории — не способ его снять."
          : res.error === "delete_cooldown" ? `Персонажа уже сжигали сегодня. Новое удаление — через ${Math.max(1, Math.round((res.retryAfterSec || 0) / 3600))} ч.`
          : res.error === "state_changed" ? "Пока ты смотрел этот экран, облако изменилось (скорее всего, играет другое устройство). Перезапусти игру и повтори."
          : `Не удалось удалить персонажа (${res.error || "нет соединения"}). Прогресс цел.`);
        return;
      }
    }
    d({ type: "RESET" });
    setDeleting(false);
    setAskDelete(false);
    setGuildNote(null);
  };
  const [saved, setSaved] = useState(false);
  // Версия сервера: без неё «мы запушили» и «у игрока новый сервер» — разные
  // утверждения. Спрашиваем один раз при открытии опций, а не на каждом буте.
  const [serverVer, setServerVer] = useState<{ commit: string; dirty?: boolean; commitDate?: string; uptimeSec?: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`${API_URL}/api/version`, { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(v => { if (alive && v?.commit) setServerVer(v); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  const serverStamp = serverVer ? `${serverVer.commit}${serverVer.dirty ? "-dirty" : ""}` : null;
  const uptime = !serverVer?.uptimeSec
    ? ""
    : serverVer.uptimeSec < 3600
      ? `${Math.max(1, Math.round(serverVer.uptimeSec / 60))} мин`
      : serverVer.uptimeSec < 86400
        ? `${Math.round(serverVer.uptimeSec / 3600)} ч`
        : `${Math.round(serverVer.uptimeSec / 86400)} сут`;
  return (
    <div className="panel p-3 flex flex-col gap-3">
      <SectionTitle icon="gear">ОПЦИИ</SectionTitle>
      <SoundSeg />
      <div className="bg-abyss/60 border border-line/60 rounded-xl p-3">
      <SectionTitle icon="user" right={<span className="text-[10px] text-dim">{launchParams ? "серверная сессия" : inVk ? "WebView подключён" : "веб-превью"}</span>}>ПРОФИЛЬ VK</SectionTitle>
        {user ? (
          <div className="flex items-center gap-2.5">
            <img src={user.photo_100} alt="" className={`w-11 h-11 rounded-xl object-cover border ${s.vip > 0 ? "vip-avatar" : "border-gold/30"}`} />
            <div className="min-w-0">
              <div className="font-display text-[13px] text-fog truncate">{user.first_name} {user.last_name}</div>
              <div className="text-[10px] text-dim">id{user.id} · друзей доступно: {friends.length}</div>
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-dim">
            {inVk && !launchParams
              ? "VK WebView есть, но VK не передал контекст Mini App. Откройте игру через карточку приложения в VK, а не по ссылке браузера."
              : "Откройте игру внутри VK, чтобы загрузить имя и аватар."}
          </div>
        )}
        {friends.length > 0 && (
          <div className="mt-3 flex items-center gap-1.5">
            {friends.slice(0, 8).map(friend => (
              <img key={friend.id} src={friend.photo_100} alt={`${friend.first_name} ${friend.last_name}`} title={`${friend.first_name} ${friend.last_name}`} className="w-7 h-7 rounded-full object-cover border border-line" />
            ))}
          </div>
        )}
        <div className="mt-3 rounded-lg border border-line/60 bg-panel2/60 px-2.5 py-2 text-[10px] text-dim space-y-0.5">
          <div className="flex items-center justify-between">
            <span>облако:</span>
            <span className="text-fog">{cloudStatus === "saved" ? "☁️ сохранено ✓" : cloudStatus === "syncing" ? "⏳ синхронизация…" : cloudStatus === "error" ? "⚠️ ошибка" : "⚪ офлайн"}</span>
          </div>
          {cloudDetail && (
            <div className="flex items-center justify-between">
              <span>деталь:</span>
              <span className="text-fog truncate max-w-[180px]">{cloudDetail}</span>
            </div>
          )}
          {diag && (
            <div className="flex items-center justify-between">
              <span>диаг:</span>
              <span className="text-fog truncate max-w-[180px]" title={diag}>{diag}</span>
            </div>
          )}
          <div className="flex items-center justify-between">
            <span>этап:</span>
            <span className="text-fog truncate max-w-[180px]" title={initStage}>{initStage}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>параметры VK:</span>
            <span className="text-fog">{launchParams ? "получены" : "не получены"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>API:</span>
            <span className="text-fog truncate max-w-[180px]">{API_URL}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>этот клиент:</span>
            <span className="text-fog" title={`собран ${__BUILD__.builtAt}`}>{BUILD_VERSION} · {BUILD_DATE}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>сервер:</span>
            {/* Расхождение — не ошибка, а недожатый деплой: Pages обновляется пушем,
                сервер на VDS пересобираем вручную. */}
            <span className={serverStamp ? (serverStamp === BUILD_VERSION ? "text-mana" : "text-gold") : "text-dim"}>
              {serverStamp ? `${serverStamp}${uptime ? ` · живёт ${uptime}` : ""}` : "не отвечает"}
            </span>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-line/60 bg-panel2/60 px-2 py-2 text-center">
            <div className="font-display text-[13px] text-gold">{s.duel.mmr}</div>
            <div className="text-[9px] text-dim">локальный MMR</div>
          </div>
          <div className="rounded-lg border border-line/60 bg-panel2/60 px-2 py-2 text-center">
            <div className="font-display text-[13px] text-mana">{serverMmr ?? "—"}</div>
            <div className="text-[9px] text-dim">рейтинг сервера</div>
          </div>
        </div>
        {serverProfile && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-arc/30 bg-arc/5 px-2 py-2 text-center">
              <div className="font-display text-[13px] text-arc">{serverProfile.level}</div>
              <div className="text-[9px] text-dim">серверный уровень</div>
            </div>
            <div className="rounded-lg border border-gold/30 bg-gold/5 px-2 py-2 text-center">
              <div className="font-display text-[13px] text-gold">{fmt(serverProfile.power)}</div>
              <div className="text-[9px] text-dim">серверная сила</div>
            </div>
          </div>
        )}
        {leaderboard.length > 0 && (
          <div className="mt-3 border-t border-line/60 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-display text-[10px] text-fog">ТОП ИГРОКОВ</span>
              <span className="text-[9px] text-dim">серверный рейтинг</span>
            </div>
            <div className="flex flex-col gap-1">
              {leaderboard.slice(0, 5).map((player, index) => (
                <div key={player.vk_user_id} className="flex items-center gap-2 rounded-lg bg-panel2/60 px-2 py-1.5">
                  <span className="w-4 text-center font-display text-[10px] text-gold">{index + 1}</span>
                  {player.avatar_url ? <img src={player.avatar_url} alt="" className="h-6 w-6 rounded-full object-cover" /> : <span className="h-6 w-6 rounded-full bg-panel grid place-items-center text-[9px] text-dim">?</span>}
                  <button onClick={() => openPlayerCard(Number(player.vk_user_id), `${player.first_name} ${player.last_name}`.trim())}
                    className="min-w-0 flex-1 truncate text-left text-[10px] text-fog hover:text-gold">{player.first_name} {player.last_name}</button>
                  <span className="font-display text-[10px] text-mana">{player.mmr}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 text-[11px] text-dim leading-relaxed space-y-1">
        <p>· Прогресс сохраняется каждые 4 секунды и при сворачивании приложения.</p>
        <p>· Пока вы офлайн, наёмники продолжают фармить — до 8 часов.</p>
        <p>· Смерть не страшна: <b className="text-fog">автовоскрешение</b> через 3 сек. VIP ускоряет до 0.5 сек.</p>
        <p>· Заточка слотов привязана к слоту — новая шмотка наследует бонус.</p>
      </div>
      <button onClick={async () => { if (inVk) await saveGameState(s); else saveGame(s); setSaved(true); setTimeout(() => setSaved(false), 1500); }}
        className="btn btn-arc w-full py-3 text-[13px]">{saved ? "СОХРАНЕНО!" : "СОХРАНИТЬ СЕЙЧАС"}</button>
      <div className="bg-abyss/60 border border-line/60 rounded-xl p-3">
        <SectionTitle icon="flame">УДАЛЕНИЕ ПЕРСОНАЖА</SectionTitle>
        {!askDelete ? (
          <>
            <p className="text-[11px] text-dim leading-relaxed">
              Сжечь героя целиком и начать как в первый раз: уровень, свершения,
              квесты, ивенты и Летопись обнулятся, гильдия потеряет тебя (своя
              распадется или перейдет составу). Вместе с героем удалим твои
              персональные данные: имя и фото из VK, сообщения чата и гильдии,
              личную переписку, друзей и жалобы. Аккаунт, бан и суточный лимит
              рекламы при этом не сбрасываются.
            </p>
            <button onClick={() => {
              setAskDelete(true);
              void guildMine().then(res => {
                const guild = res.guild;
                if (!guild) { setGuildNote("Гильдии нет."); return; }
                setGuildNote(guild.myRole === "owner"
                  ? guild.members.length > 1
                    ? `Гильдия «${guild.name}» перейдет старейшему участнику.`
                    : `Гильдия «${guild.name}» распадется — ты в ней один.`
                  : `Ты выйдешь из гильдии «${guild.name}».`);
              }).catch(() => setGuildNote("Гильдию проверить не удалось."));
            }} className="btn btn-dark w-full mt-2.5 py-3 text-[13px]">УДАЛИТЬ ПЕРСОНАЖА</button>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="rounded-lg border border-ember/40 bg-ember/5 px-2.5 py-2 text-[11px] text-fog space-y-0.5">
              <div className="font-display text-[11px] text-ember">УДАЛИТЬ НАВСЕГДА:</div>
              <div>· Уровень {fmt(s.hero.level)} · осколков {fmt(s.shards)} · кристаллов {fmt(s.hero.gems)}</div>
              <div>· Убийств {fmt(s.totals.kills)} · боссов {fmt(s.totals.bosses)} · престижей {fmt(s.prestige.count)}</div>
              {guildNote && <div>· {guildNote}</div>}
              <div>· Имя и фото из VK, сообщения и переписка будут стёрты.</div>
              <div className="text-dim">Отменить нельзя: сейв на устройстве и в облаке стираются вместе.</div>
            </div>
            {deleteError && <div className="text-[10px] text-ember leading-snug">{deleteError}</div>}
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => { setAskDelete(false); setDeleteError(""); }}
                disabled={deleting} className="btn btn-dark py-2.5 text-[12px]">ОТМЕНА</button>
              <button onClick={() => void doDelete()} disabled={deleting}
                className="btn btn-ember py-2.5 text-[12px]">{deleting ? "УДАЛЯЕМ…" : "ТОЧНО УДАЛИТЬ"}</button>
            </div>
          </div>
        )}
      </div>
      <div className="text-center text-[10px] text-dim/60">
        «Бездна Idle» · сборка {BUILD_VERSION} · {BUILD_DATE}
        <div className="mt-1">Убийств: {fmt(s.totals.kills)} · Боссов: {fmt(s.totals.bosses)}</div>
      </div>
    </div>
  );
}

export function MoreScreen({ initialSeg = "opt" }: { initialSeg?: MoreSegment }) {
  const { isAdmin, isModerator } = useVk();
  const [seg, setSeg] = useState<MoreSegment>(initialSeg);
  const tabs: { id: MoreSegment; n: string; i: string }[] = [
    { id: "opt", n: "Опции", i: "sliders" },
    { id: "help", n: "Помощь", i: "question" },
  ];
  if (isAdmin) tabs.push({ id: "admin", n: "Админ", i: "gear" });
  // Модератору — свой блок: жалобы и история банов. Владельцу хватает «Админ».
  if (isModerator && !isAdmin) tabs.push({ id: "mod", n: "Модер", i: "shield" });
  const showTabs = tabs.length > 1 && (seg === "opt" || seg === "help" || seg === "admin" || seg === "mod");
  return (
    <div className="flex flex-col gap-3">
      {showTabs && (
        <div className={`grid ${tabs.length > 2 ? "grid-cols-3" : "grid-cols-2"} gap-1.5 p-1.5 panel`}>
          {tabs.map(t => (
            <button key={t.id} onClick={() => setSeg(t.id)}
              className={`relative py-2 rounded-lg flex flex-col items-center gap-0.5 transition-all duration-150 ${seg === t.id ? "bg-gold/15 text-gold border border-gold/40" : "text-dim border border-transparent"}`}>
              <Icon n={t.i} className="w-4.5 h-4.5" />
              <span className="text-[9px] font-display tracking-wide">{t.n}</span>
            </button>
          ))}
        </div>
      )}
      {seg === "quests" && <QuestsSeg />}
      {seg === "shop" && <ShopSeg />}
      {seg === "ach" && <AchSeg />}
      {seg === "craft" && <CraftSeg />}
      {seg === "event" && <EventSeg />}
      {seg === "guild" && <GuildSeg />}
      <Suspense fallback={<div className="panel p-8 text-center text-[11px] text-dim">Загрузка…</div>}>
        {seg === "prestige" && <PrestigeScreen />}
        {seg === "atlas" && <AtlasScreen />}
        {seg === "journal" && <JournalScreen />}
        {seg === "afk" && <AFKRewardsScreen />}
        {seg === "bestiary" && <BestiaryScreen />}
        {seg === "guildboss" && <GuildBossScreen />}
        {seg === "battlepass" && <BattlePassScreen />}
        {seg === "pet" && <PetScreen />}
        {seg === "tournament" && <TournamentScreen />}
        {seg === "base" && <BaseScreen />}
        {seg === "social" && <SocialScreen />}
      </Suspense>
      {seg === "opt" && <OptSeg />}
      {seg === "help" && <HelpSeg onBack={() => setSeg("opt")} />}
      {seg === "admin" && <AdminPanel />}
      {seg === "mod" && <ModerationPanel />}
    </div>
  );
}
