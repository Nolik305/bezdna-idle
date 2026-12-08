import { useGame } from "../game/useGame";
import { ASCENDANCIES, ATLAS_BRANCHES, ATLAS_NODES, ATLAS_SWITCH_COST, PATH_LEVEL_CAP } from "../game/data";
import { atlasPoints, atlasPointsSpent, pathXpInto, SATURATION } from "../game/logic";
import { Icon, SectionTitle } from "./bits";

// Атлас и восхождение жили только в редьюсере: действия ATLAS_UP и CHOOSE_PATH
// были в типах и в списке облачной синхронизации, но ни один экран их не слал,
// поэтому бонусы статов, которые уже считает getStats, игрок не мог получить.
export function AtlasScreen() {
  const { s, d } = useGame();
  const points = atlasPoints(s);
  const spent = atlasPointsSpent(s.atlas || {});
  const left = Math.max(0, points - spent);
  const pathLvl = pathXpInto(s.pathXp || 0);
  const myAsc = ASCENDANCIES.filter(a => a.classId === s.hero.classId);

  return (
    <div className="space-y-4">
      <div className="panel p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[10px] text-dim uppercase tracking-wider">Очки атласа</div>
            <div className="text-2xl font-bold text-gold">{left} <span className="text-[12px] text-dim">из {points}</span></div>
          </div>
          <div className="text-right text-[10px] text-dim leading-tight">
            Очки даёт уровень героя<br />
            (1 за каждый после 1-го)<br />
            и уровень Пути (до {PATH_LEVEL_CAP})
          </div>
        </div>
        <div className="mt-2 text-[10px] text-dim">
          Крит складывается как «база × (1 + проценты)»: 10% с пушки и +100% из Атласа, Летописи
          и веток дают 20%, а не 110%. Выше {SATURATION.crit.soft}% шанс растёт всё медленнее.
        </div>
        <div className="mt-1 text-[10px] text-dim">
          Восхождение: {pathLvl.lvl}/{PATH_LEVEL_CAP} уровень пути · опыта {pathLvl.cur}/{pathLvl.need}
        </div>
      </div>

      <div>
        <SectionTitle>Восхождение</SectionTitle>
        {!myAsc.length && <div className="panel p-3 text-[11px] text-dim">Для этого класса ветки не заданы.</div>}
        <div className="grid grid-cols-1 gap-2">
          {myAsc.map(a => {
            const active = s.path === a.id;
            return (
              <button
                key={a.id}
                onClick={() => d({ type: "CHOOSE_PATH", id: a.id })}
                className={`p-3 rounded-xl border text-left transition-all ${active ? "bg-gold/10 border-gold/50" : "border-line/60 bg-abyss/60"}`}
                style={active ? { boxShadow: `0 0 16px ${a.color}33` } : undefined}
              >
                <div className="flex items-center gap-2">
                  <span style={{ color: a.color }}><Icon n={a.icon} className="w-4 h-4" /></span>
                  <span className="text-[12px] font-display text-fog">{a.name}</span>
                  {active && <span className="text-[9px] text-gold ml-auto">ВЫБРАНО</span>}
                  {!active && s.path && <span className="text-[9px] text-dim ml-auto">смена · {ATLAS_SWITCH_COST} крист.</span>}
                </div>
                <div className="text-[10px] text-dim mt-1">{a.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {ATLAS_BRANCHES.map(branch => (
        <div key={branch.id}>
          <SectionTitle>
            <span style={{ color: branch.color }}><Icon n={branch.icon} className="w-3.5 h-3.5" /></span>
            {branch.name}
          </SectionTitle>
          <div className="grid grid-cols-1 gap-2">
            {ATLAS_NODES.filter(n => n.branch === branch.id).map(node => {
              const rank = s.atlas?.[node.id] || 0;
              const maxed = rank >= node.max;
              return (
                <div key={node.id} className="flex items-center gap-3 p-3 rounded-xl border border-line/60 bg-abyss/60">
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-display text-fog flex items-center gap-1.5">
                      <Icon n={node.icon} className="w-3.5 h-3.5" style={{ color: branch.color }} />
                      {node.name}
                      <span className="text-[9px] text-dim">{rank}/{node.max}</span>
                    </div>
                    <div className="text-[10px] text-dim">{node.desc}</div>
                  </div>
                  <button
                    disabled={maxed || left === 0}
                    onClick={() => d({ type: "ATLAS_UP", id: node.id })}
                    className="btn btn-arc px-3 py-1.5 text-[11px] shrink-0 disabled:opacity-40"
                  >
                    {maxed ? "МАКС" : "+"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {spent > 0 && (
        <div className="panel p-3 text-[10px] text-dim">
          Вложено очков: {spent} из {points}. Престиж сбрасывает атлас вместе с уровнем героя.
        </div>
      )}
    </div>
  );
}
