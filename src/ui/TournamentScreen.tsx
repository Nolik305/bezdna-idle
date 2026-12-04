import { useGame } from "../game/useGame";
import { Icon } from "./bits";
import { fmt } from "../game/logic";
import { TOURNAMENT_CONFIG, TOURNAMENT_TIERS } from "../game/data";

const until = (msLeft: number) => {
  const ms = Math.max(0, msLeft);
  return `${Math.floor(ms / 86400000)}д ${Math.floor((ms % 86400000) / 3600000)}ч`;
};

export function TournamentScreen() {
  const { s, d } = useGame();
  const t = s.tournament;
  const duel = s.duel;
  const nextIdx = TOURNAMENT_TIERS.findIndex((tier, i) => !t.claimed.includes(i) && t.points < tier.points);
  const nextTier = nextIdx >= 0 ? TOURNAMENT_TIERS[nextIdx] : null;
  const duelsLost = Math.max(0, t.duels - t.wins);
  const winrate = t.duels > 0 ? Math.round((t.wins / t.duels) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="panel p-4 text-center relative overflow-hidden bg-gradient-to-b from-orange-600/20 to-transparent">
        <h2 className="text-xl font-display text-orange-400 tracking-widest">ТУРНИР</h2>
        <p className="text-[10px] text-dim mt-1">Сезон #{t.season} · зачёты по дуэлям</p>
        <div className="flex items-center justify-center gap-2 mt-2 text-[9px] text-dim">
          <Icon n="clock" className="w-3 h-3" />
          <span>{t.seasonEndsAt ? `До конца сезона: ${until(t.seasonEndsAt - Date.now())}` : "Сезон начнётся при следующем входе"}</span>
        </div>
      </div>

      <div className="panel p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] text-dim uppercase">Очки сезона</span>
          <span className="text-[10px] text-fog tabular-nums">
            {t.points} · {t.wins}П/{duelsLost}P · {winrate}%
          </span>
        </div>
        <div className="relative h-3 rounded-full bg-black/60 overflow-hidden border border-orange-500/30">
          <div
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-orange-500 to-gold transition-all duration-500"
            style={{ width: `${Math.min(100, nextTier ? (t.points / nextTier.points) * 100 : 100)}%` }}
          />
        </div>
        <p className="text-[8px] text-dim mt-2">
          Очки приносит каждая законченная дуэль: победа +{TOURNAMENT_CONFIG.pointsPerWin},
          поражение +{TOURNAMENT_CONFIG.pointsPerLoss}. Отдельного «боя турнира» нет — это зачёт того же поля, что и вкладка «Дуэль».
        </p>
        {nextTier && (
          <p className="text-[9px] text-fog mt-1">До «{nextTier.name}» осталось {nextTier.points - t.points} очк.</p>
        )}
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3">Награды сезона</h3>
        <div className="space-y-2">
          {TOURNAMENT_TIERS.map((tier, idx) => {
            const claimed = t.claimed.includes(idx);
            const ready = !claimed && t.points >= tier.points;
            return (
              <div
                key={tier.name}
                className={`flex items-center justify-between gap-2 p-3 rounded-lg border ${
                  claimed ? "border-gold/30 bg-gold/5 opacity-60" :
                  ready ? "border-orange-400/50 bg-orange-400/10" :
                  "border-white/5 bg-black/20"
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[11px] text-fog flex items-center gap-1.5">
                    <Icon n="trophy" className={`w-3.5 h-3.5 ${claimed ? "text-gold" : "text-orange-300"}`} />
                    {tier.name}
                  </div>
                  <div className="text-[8px] text-dim">
                    {tier.points} очк. · {fmt(tier.gold)} золота · +{tier.tokens} жет.
                  </div>
                </div>
                <button
                  onClick={() => d({ type: "TOURNAMENT_CLAIM_TIER", index: idx })}
                  disabled={!ready}
                  className={`shrink-0 px-3 py-2 rounded-lg text-[10px] font-display border transition-all ${
                    ready
                      ? "text-gold border-gold/50 bg-gold/10 hover:bg-gold/20"
                      : "text-dim border-white/10 opacity-50"
                  }`}
                >
                  {claimed ? "Забрано" : "Забрать"}
                </button>
              </div>
            );
          })}
        </div>
        <p className="text-[8px] text-dim mt-2">С новым сезоном очки и ступени обнуляются.</p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="panel p-3 text-center">
          <div className="text-[8px] text-dim uppercase">MMR</div>
          <div className="text-sm font-bold text-gold">{duel.mmr}</div>
        </div>
        <div className="panel p-3 text-center">
          <div className="text-[8px] text-dim uppercase">Дуэлей всего</div>
          <div className="text-sm font-bold text-fog">{duel.wins + duel.losses}</div>
        </div>
        <div className="panel p-3 text-center">
          <div className="text-[8px] text-dim uppercase">Жетоны</div>
          <div className="text-sm font-bold text-arc">{duel.tokens}</div>
        </div>
      </div>

      <div className="panel p-3 text-center">
        <p className="text-[9px] text-dim">
          💡 Награду за место в серверном топе забирают во вкладке «Дуэль» — здесь только сезонные ступени
        </p>
      </div>
    </div>
  );
}
