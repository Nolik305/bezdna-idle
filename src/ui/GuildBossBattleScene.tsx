import { useGame } from "../game/useGame";
import { HeroArt, MonsterArt } from "./art";
import { fmt, orbRarity } from "../game/logic";
import { BattleStage } from "./BattleStage";
import type { GuildBossS } from "../game/types";

/** Арена гильд-босса: та же сцена, что на ферме, только боссы общие на гильдию. */
export function GuildBossBattleScene({ gb }: { gb: GuildBossS }) {
  const { s } = useGame();
  return (
    <div className="relative w-full rounded-2xl border border-line bg-abyss/40 overflow-hidden select-none mb-4">
      <div className="absolute top-2 left-0 right-0 px-4 flex flex-col gap-1 pointer-events-none z-10">
        <div className="flex justify-between items-end gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-black/50 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-[#3fd0b6] to-[#7ee8d6] transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, (gb.heroHp / gb.heroMaxHp) * 100))}%` }} />
          </div>
          <span className="text-[8px] font-display text-fog tabular-nums shrink-0">{fmt(gb.heroHp)}</span>
        </div>
        <div className="flex justify-between items-end gap-2">
          <div className="flex-1 h-1.5 rounded-full bg-black/50 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-[#ef4444] to-[#b91c1c] transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, (gb.bossHp / gb.bossMaxHp) * 100))}%` }} />
          </div>
          <span className="text-[8px] font-display text-fog tabular-nums shrink-0">{fmt(gb.bossHp)}</span>
        </div>
      </div>
      <BattleStage
        tint="#e5484d"
        height="h-56"
        hero={{ node: <HeroArt classId={s.hero.classId} equip={s.equip} />, className: "w-24 h-32", hp: gb.heroHp, classId: s.hero.classId, rarity: orbRarity(s) }}
        foe={{ node: <MonsterArt k={gb.bossKey} boss />, className: "w-32 h-32", hp: gb.bossHp, mobKey: gb.bossKey, boss: true }}
        fx={gb.fx}
      />
    </div>
  );
}
