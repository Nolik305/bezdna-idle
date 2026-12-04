import { useGame } from "../game/useGame";
import { Icon } from "./bits";
import { fmt, prestigeInfo } from "../game/logic";
import { PRESTIGE_BONUSES, PRESTIGE_CONFIG, PRESTIGE_TALENTS, ZONES, prestigeBaseBonusPct } from "../game/data";

export function PrestigeScreen() {
  const { s, d } = useGame();
  const { prestige } = s;

  // Защита от неинициализированных данных
  if (!prestige || !prestige.bonuses) {
    return (
      <div className="panel p-8 text-center">
        <Icon n="crown" className="w-16 h-16 text-dim mx-auto mb-4" />
        <h2 className="text-lg font-display text-fog">Престиж</h2>
        <p className="text-[11px] text-dim mt-2">Загрузка...</p>
      </div>
    );
  }
  // Гейт и награда считаются в prestigeInfo (там же, где в редьюсере), чтобы
  // экран и PRESTIGE_DO не разъезжались.
  const info = prestigeInfo(s);
  const pointsTotal = prestige.count * PRESTIGE_CONFIG.talentPointsPerPrestige;
  const pointsSpent = Object.values(prestige.talents || {}).reduce((sum, v) => sum + v, 0);
  const pointsLeft = Math.max(0, pointsTotal - pointsSpent);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="panel p-4 text-center relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-purple-500/10 to-transparent" />
        <div className="relative">
          <h2 className="text-xl font-display text-purple-400 tracking-widest">ПРЕСТИЖ</h2>
          <p className="text-[10px] text-dim mt-1">Сбросьте прогресс ради вечной силы</p>
        </div>
      </div>

      {/* Essence Counter */}
      <div className="panel p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-purple-500/20 border border-purple-400/50 grid place-items-center">
            <Icon n="spark" className="w-6 h-6 text-purple-400" />
          </div>
          <div>
            <div className="text-[10px] text-dim uppercase tracking-wider">Эссенция Бездны</div>
            <div className="text-2xl font-bold text-purple-300">{fmt(prestige.essence)}</div>
          </div>
        </div>
        {info.ready ? (
          <div className="flex flex-col items-end gap-1">
            <button
              onClick={() => d({ type: "PRESTIGE_DO" })}
              className="px-4 py-2 rounded-xl font-display text-sm text-ink bg-purple-500 border border-purple-400/50 shadow-[0_0_16px_#a855f744] hover:shadow-[0_0_24px_#a855f766] transition-all"
            >
              Сброс (+{info.essenceGain})
            </button>
            <div className="text-[9px] text-dim leading-tight text-right">
              Сбросит бой, зоны, пассивки и атлас;<br />очки навыков вернутся полностью
            </div>
          </div>
        ) : (
          <div className="text-[10px] text-dim leading-tight">
            {info.usedToday
              ? <>Сброс уже использован сегодня.<br />Новый будет доступен завтра</>
              : <>Нужно открыть все зоны:<br />
                 {Math.min(s.zones, ZONES.length)}/{ZONES.length}</>}
          </div>
        )}
      </div>

      {/* Total Bonus */}
      <div className="panel p-3">
        <div className="text-[10px] text-dim uppercase tracking-wider mb-2">Что даёт престиж</div>
        <div className="text-lg font-bold text-gold">+{prestigeBaseBonusPct(prestige.count)}% к урону и HP</div>
        <div className="text-[9px] text-dim mt-1">
          Престижей пройдено: {prestige.count} · Очков талантов свободно: {pointsLeft} из {pointsTotal}
        </div>
        <div className="text-[9px] text-dim mt-1">
          Базовый бонус растёт до {PRESTIGE_CONFIG.bonusCap} сбросов (+
          {PRESTIGE_CONFIG.bonusCap * PRESTIGE_CONFIG.baseBonusPct}%), дальше ценны только ветки и таланты.
          Сброс можно делать раз в сутки.
        </div>
      </div>

      {/* Bonuses Tree */}
      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3 flex items-center gap-2">
          <Icon n="spark" className="w-4 h-4 text-purple-400" />
          Дерево бонусов
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {PRESTIGE_BONUSES.map((config) => {
            // Ключ — id бонуса: PRESTIGE_BUY_BONUS ищет его через find по b.id.
            const current = prestige.bonuses[config.id] || 0;
            // Та же формула, что в редьюсере: costBase * costMult^ранг.
            const cost = Math.floor(config.costBase * Math.pow(config.costMult, current));
            const canBuy = prestige.essence >= cost && current < config.maxLevel;
            return (
              <button
                key={config.id}
                disabled={!canBuy}
                onClick={() => d({ type: "PRESTIGE_BUY_BONUS", stat: config.id })}
                className={`p-3 rounded-xl border text-left transition-all ${
                  canBuy
                    ? "border-purple-400/50 bg-purple-500/10 hover:bg-purple-500/20"
                    : "border-white/5 bg-black/20 opacity-50 cursor-not-allowed"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-fog">{config.name}</span>
                  <span className="text-[9px] text-purple-300">{current}/{config.maxLevel}</span>
                </div>
                <div className="text-[9px] text-dim mt-1">+{config.valuePerLevel}% / ур.</div>
                <div className="flex items-center gap-1 mt-2 text-[10px] text-purple-300">
                  <Icon n="spark" className="w-3 h-3" />
                  {fmt(cost)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Talents Tree */}
      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3 flex items-center gap-2">
          <Icon n="crown" className="w-4 h-4 text-gold" />
          Таланты престижа
        </h3>
        <div className="space-y-2">
          {PRESTIGE_TALENTS.map((talent) => {
            // Таланты покупаются за очки талантов (по 3 за престиж), а не за
            // эссенцию, и прокачиваются до talent.max — как в PRESTIGE_BUY_TALENT.
            const rank = prestige.talents?.[talent.id] || 0;
            const cost = talent.costBase * (rank + 1);
            const maxed = rank >= talent.max;
            const locked = prestige.count < talent.minPrestiges;
            const canBuy = !maxed && !locked && pointsLeft >= cost;
            return (
              <button
                key={talent.id}
                disabled={!canBuy}
                onClick={() => d({ type: "PRESTIGE_BUY_TALENT", talentId: talent.id })}
                className={`w-full p-3 rounded-xl border text-left transition-all ${
                  rank > 0
                    ? "border-gold/50 bg-gold/10"
                    : canBuy
                    ? "border-purple-400/50 bg-purple-500/10 hover:bg-purple-500/20"
                    : "border-white/5 bg-black/20 opacity-50 cursor-not-allowed"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${rank > 0 ? "bg-gold" : "bg-purple-400"}`} />
                    <span className="text-[11px] font-semibold text-fog">{talent.name}</span>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-purple-300">
                    {maxed ? (
                      <span className="text-[9px] text-gold">МАКС {rank}/{talent.max}</span>
                    ) : (
                      <>
                        <Icon n="crown" className="w-3 h-3" />
                        {cost} · {rank}/{talent.max}
                      </>
                    )}
                  </div>
                </div>
                <div className="text-[9px] text-dim mt-1 ml-4">{talent.description}</div>
                {locked && (
                  <div className="text-[8px] text-dim mt-1 ml-4">
                    Требуется престижей: {prestige.count}/{talent.minPrestiges}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Aura Preview */}
      {prestige.count > 0 && (
        <div className="panel p-4 text-center">
          <div className="text-[10px] text-dim uppercase tracking-wider mb-2">Аура Бездны</div>
          <div
            className="w-20 h-20 mx-auto rounded-full border-2 grid place-items-center relative"
            style={{
              borderColor: `#${((prestige.count * 50) & 0xff).toString(16).padStart(2, '0')}88ff`,
              boxShadow: `0 0 20px #a855f7${Math.min(88, prestige.count * 11)}`,
              background: `linear-gradient(160deg, #a855f7${Math.min(40, prestige.count * 5)}, transparent)`,
            }}
          >
            <Icon n="user" className="w-8 h-8 text-purple-300" />
          </div>
          <div className="text-[9px] text-purple-300 mt-2">Уровень ауры: {prestige.count}</div>
        </div>
      )}
    </div>
  );
}
