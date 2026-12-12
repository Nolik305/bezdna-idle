import { useGame } from "../game/useGame";
import { Icon } from "./bits";
import { MonsterArt } from "./art";
import { fmt } from "../game/logic";
import { BESTIARY_BONUSES, BESTIARY_STUDY_GOLD, BESTIARY_STUDY_KILLS, MOBS, ZONES } from "../game/data";

// Порядок показа — по зонам: игрок видит сначала тех, кого уже встречает.
const MOB_ORDER = (() => {
  const seen: string[] = [];
  for (const z of ZONES) for (const k of [...z.mobs, z.boss, z.bossAlt]) if (k && MOBS[k] && !seen.includes(k)) seen.push(k);
  for (const k of Object.keys(MOBS)) if (!seen.includes(k)) seen.push(k);
  return seen;
})();

const BOSS_KEYS = new Set(ZONES.flatMap(z => [z.boss, z.bossAlt]));
const FIRST_ZONE: Record<string, number> = {};
ZONES.forEach((z, i) => { for (const k of [...z.mobs, z.boss, z.bossAlt]) if (k && FIRST_ZONE[k] == null) FIRST_ZONE[k] = i; });

export function BestiaryScreen() {
  const { s, d } = useGame();
  const bestiary = s.bestiary || { entries: {}, collectionBonus: {} };
  const entries = bestiary.entries || {};
  const discovered = MOB_ORDER.filter(k => entries[k]?.discovered).length;
  const total = MOB_ORDER.length;
  const studied = MOB_ORDER.filter(k => (entries[k]?.kills || 0) >= BESTIARY_STUDY_KILLS).length;
  const claimable = MOB_ORDER.filter(k => {
    const e = entries[k];
    return e && !e.claimed && e.kills >= BESTIARY_STUDY_KILLS;
  });

  return (
    <div className="space-y-4">
      <div className="panel p-4 text-center relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-red-500/10 to-transparent" />
        <div className="relative">
          <h2 className="text-xl font-display text-red-400 tracking-widest">БЕСТИАРИЙ</h2>
          <p className="text-[10px] text-dim mt-1">Открыто {discovered} из {total} · изучено {studied}</p>
        </div>
      </div>

      <div className="panel p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] text-dim uppercase tracking-wider">Коллекция</span>
          <span className="text-[10px] text-fog">{discovered}/{total}</span>
        </div>
        <div className="relative h-2 rounded-full bg-black/50 overflow-hidden">
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-500 to-orange-500 transition-all duration-500"
            style={{ width: `${(discovered / total) * 100}%` }}
          />
        </div>
        <p className="text-[8px] text-dim mt-2">
          Вид открывается с первого убийства. {BESTIARY_STUDY_KILLS} убийств одного вида = «изучено» и {fmt(BESTIARY_STUDY_GOLD)} золота.
        </p>
      </div>

      {claimable.length > 0 && (
        <div className="panel p-3 border border-gold/30">
          <div className="text-[10px] text-gold mb-2 flex items-center gap-1.5">
            <Icon n="check" className="w-3.5 h-3.5" />
            Изучено и ждёт наград: {claimable.length}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {claimable.map(k => (
              <button
                key={k}
                onClick={() => d({ type: "BESTIARY_CLAIM", mobKey: k })}
                className="px-2 py-1 rounded-lg text-[9px] text-gold border border-gold/50 bg-gold/10 hover:bg-gold/20"
              >
                {MOBS[k].n} · +{fmt(BESTIARY_STUDY_GOLD)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3">Виды врагов</h3>
        <div className="grid grid-cols-3 gap-2">
          {MOB_ORDER.map(key => {
            const e = entries[key];
            const seen = Boolean(e?.discovered);
            const kills = e?.kills || 0;
            const isBoss = BOSS_KEYS.has(key);
            const ready = seen && !e.claimed && kills >= BESTIARY_STUDY_KILLS;
            const pct = Math.min(100, (kills / BESTIARY_STUDY_KILLS) * 100);
            return (
              <button
                key={key}
                onClick={() => ready && d({ type: "BESTIARY_CLAIM", mobKey: key })}
                disabled={!ready}
                className={`aspect-square rounded-xl border flex flex-col items-center justify-start p-1.5 gap-1 transition-all ${
                  !seen ? "border-white/5 bg-black/30" :
                  ready ? "border-gold/50 bg-gold/10 animate-pulse" :
                  e?.claimed ? "border-gold/25 bg-gold/5" :
                  "border-red-400/25 bg-red-400/5"
                }`}
              >
                <div className="relative w-12 h-12 shrink-0">
                  {seen ? (
                    <MonsterArt k={key} boss={isBoss} zone={FIRST_ZONE[key] ?? 0} className="w-full h-full" scale={1} />
                  ) : (
                    <div className="w-full h-full grid place-items-center text-dim">
                      <Icon n="question" className="w-6 h-6" />
                    </div>
                  )}
                </div>
                <div className={`text-[8px] leading-tight text-center line-clamp-2 ${seen ? "text-fog" : "text-dim"}`}>
                  {seen ? MOBS[key].n : "???"}
                </div>
                {seen && (
                  <div className="w-full mt-auto">
                    <div className="relative h-1 rounded-full bg-black/60 overflow-hidden">
                      <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-500 to-gold" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="text-[7px] text-dim mt-0.5 flex items-center justify-between">
                      <span>{fmt(kills)} уб.</span>
                      {e?.claimed ? <span className="text-gold">изучено</span> : <span>{Math.min(kills, BESTIARY_STUDY_KILLS)}/{BESTIARY_STUDY_KILLS}</span>}
                    </div>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3">Бонусы коллекции</h3>
        <div className="space-y-2">
          {BESTIARY_BONUSES.map(b => {
            const reached = discovered >= b.threshold;
            return (
              <div
                key={b.threshold}
                className={`flex items-center justify-between gap-2 p-2 rounded-lg border ${
                  reached ? "border-gold/30 bg-gold/5" : "border-white/5 bg-black/10 opacity-60"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[10px] text-fog">{b.desc}</div>
                  <div className="text-[8px] text-dim">нужно {b.threshold} уникальных видов · открыто {Math.min(discovered, b.threshold)}</div>
                </div>
                {reached
                  ? <Icon n="check" className="w-4 h-4 text-gold shrink-0" />
                  : <span className="shrink-0 text-[9px] text-dim tabular-nums">{discovered}/{b.threshold}</span>}
              </div>
            );
          })}
        </div>
        {Object.keys(bestiary.collectionBonus || {}).length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-3">
            {Object.entries(bestiary.collectionBonus).map(([stat, value]) => (
              <span key={stat} className="px-2 py-1 rounded-lg text-[9px] text-gold border border-gold/30 bg-gold/5">
                +{value}% {STAT_LABEL[stat] || stat}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="panel p-3 text-center">
        <p className="text-[9px] text-dim">
          💡 Бестиарий пополняется и в походе, и в экспедиции — фарш старых зон тоже идёт в зачёт
        </p>
      </div>
    </div>
  );
}

const STAT_LABEL: Record<string, string> = {
  dmgPct: "урона",
  hpPct: "HP",
  crit: "крита",
  goldPct: "золота",
  xpPct: "опыта",
};
