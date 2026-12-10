import { useState } from "react";
import { useGame } from "../game/useGame";
import { ARCHETYPE_LABEL, RESOURCES, SIGIL_BY_TARGET, SWAP_SIGIL_STEPS, swapCost } from "../game/data";
import { featureLockLabel, featureUnlocked, fmt, mobLevel, raidTier, swapPreview } from "../game/logic";
import { itemDefenseKey } from "../game/equipment";
import type { DefKey } from "../game/equipment";
import type { Item, Slot } from "../game/types";

const TARGETS: DefKey[] = ["armor", "dodge", "block"];
const pct = (v: number) => (v * 100).toFixed(0);

/**
 * Переливка защиты броневой вещи. Своп меняет работу предмета, а не его силу:
 * предпросмотр показывает снижение урона всем сетом против текущей твари — то,
 * что игрок реально почувствует (одна вещь на сете двигает цифры на единицы
 * процентов, см. tools/swappreview.ts). Печати несёт свой контент, поэтому
 * кнопка живёт всегда и только глушится — игроку видно, чего не хватает, а не
 * «вкладки нет».
 */
export function SigilPanel({ it }: { it: Item }) {
  const { s, d } = useGame();
  const [to, setTo] = useState<DefKey | null>(null);
  const from = itemDefenseKey(it) as DefKey | null;
  if (!from) return null;

  const locked = !featureUnlocked(s, "craft");
  const lock = locked ? featureLockLabel(s, "craft") : null;
  // Проценты считаем против твари, на которую игрок сейчас смотрит.
  const lvl = s.battle.enemy?.lvl ?? mobLevel(s.battle.zone, s.battle.wave, raidTier(s));
  const slotLv = s.slotLevel[it.base as Slot] || 0;

  return (
    <div className="mt-3 border border-line/60 rounded-xl p-2.5 bg-abyss/60">
      <div className="flex items-center justify-between text-[10px] text-dim">
        <span>ПЕЧАТЬ АРХЕТИПОВ</span>
        <span className="text-fog font-bold">смен: {it.swaps ?? 0} · далее {SWAP_SIGIL_STEPS[Math.min(it.swaps ?? 0, SWAP_SIGIL_STEPS.length - 1)]}× печать</span>
      </div>
      <div className="text-[10px] text-dim/80 mt-1 leading-snug">
        Переливается только защита: качество ролла, уровень вещи и остальные аффиксы не двигаются.
        Проценты — снижение урона всем сетом против твари ур. {lvl} ({slotLv > 0 ? `слот +${slotLv}` : "заточка слота 0"}).
        Печать падает с боссов своего контента — {Array.from(new Set(TARGETS.map(k => SIGIL_BY_TARGET[k].sourceName))).join(", ")}.
      </div>
      <div className="grid grid-cols-3 gap-1.5 mt-2">
        {TARGETS.map(k => {
          const sig = SIGIL_BY_TARGET[k];
          const isNow = k === from;
          const have = s.resources[sig.key] || 0;
          const need = swapCost(it, k).sigil.amount;
          const sel = to === k;
          const { before, after } = swapPreview(s, it, k, lvl);
          const step = (after - before) * 100;
          return (
            <button key={k} type="button" disabled={isNow} onClick={() => setTo(k)}
              title={isNow
                ? `Защита вещи уже в этом архетипе · сет снижает ${pct(before)}% урона`
                : `Перелить в ${ARCHETYPE_LABEL[k]} · нужно ${need}× ${sig.name} (есть ${have}) · сет ${pct(before)}% → ${pct(after)}%`}
              aria-pressed={sel}
              className="rounded-lg border px-1 py-1.5 text-[10px] leading-tight flex flex-col items-center gap-0.5 transition-colors"
              style={{
                borderColor: sel ? sig.color : "rgba(122,140,160,0.35)",
                background: sel ? `${sig.color}1f` : "rgba(11,14,19,0.5)",
                color: sel ? sig.color : undefined,
                opacity: isNow ? 0.55 : 1,
              }}>
              <span>{sig.icon} {ARCHETYPE_LABEL[k]}</span>
              {isNow
                ? <span className="text-[9px] text-dim">сейчас · {pct(before)}%</span>
                : <span className="text-[9px] text-fog">{pct(before)}% → {pct(after)}%</span>}
              <span className="text-[9px]" style={{ color: isNow ? undefined : step >= 0 ? "#7fe8c8" : "#e0736f" }}>
                {isNow ? `${have}` : `${step >= 0 ? "+" : ""}${step.toFixed(1)} · ${have}/${need}`}
              </span>
            </button>
          );
        })}
      </div>
      {(() => {
        if (it.uniqueId) {
          return <div className="text-[10px] text-gold text-center mt-2">Уникальная вещь держит свой архетип</div>;
        }
        if (!to) {
          return <div className="text-[10px] text-dim/70 text-center mt-2">Выберите, во что переливать защиту</div>;
        }
        const cost = swapCost(it, to);
        const sig = SIGIL_BY_TARGET[to];
        const missing: string[] = [];
        if ((s.resources[cost.sigil.key] || 0) < cost.sigil.amount) missing.push(`${cost.sigil.amount}× ${sig.name}`);
        for (const m of cost.mats) {
          if ((s.resources[m.type] || 0) < m.amount) {
            missing.push(`${m.amount}× ${RESOURCES.find(r => r.key === m.type)?.name ?? m.type}`);
          }
        }
        if (s.hero.gold < cost.gold) missing.push(`${fmt(cost.gold)} золота`);
        const can = !locked && missing.length === 0;
        const { before, after } = swapPreview(s, it, to, lvl);
        const step = (after - before) * 100;
        return (
          <>
            <div className="text-[10px] text-dim mt-2 flex flex-wrap gap-x-2 gap-y-0.5 justify-center">
              <span style={{ color: sig.color }}>{sig.icon} {cost.sigil.amount}</span>
              {cost.mats.map(m => <span key={m.type}>{RESOURCES.find(r => r.key === m.type)?.icon} {m.amount}</span>)}
              <span className="text-gold">💰 {fmt(cost.gold)}</span>
            </div>
            <div className="text-[10px] text-center mt-1" style={{ color: step >= 0 ? "#7fe8c8" : "#e0736f" }}>
              снижение сетом {pct(before)}% → {pct(after)}% ({step >= 0 ? "+" : ""}{step.toFixed(1)} п.п.)
            </div>
            <button type="button" disabled={!can}
              title={locked ? `Откроется вместе с крафтом (${lock ?? "позже"})` : missing.length ? `Не хватает: ${missing.join(", ")}` : undefined}
              onClick={() => { d({ type: "SWAP_DEFENCE", uid: it.uid, to }); setTo(null); }}
              className="btn btn-gold w-full py-2 text-[11px] mt-1.5">
              {locked ? `Закрыто: ${lock ?? "крафт"}` : missing.length ? `Нет: ${missing[0]}` : `Перелить в ${ARCHETYPE_LABEL[to]}`}
            </button>
          </>
        );
      })()}
    </div>
  );
}
