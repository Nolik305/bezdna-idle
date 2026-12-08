import { useGame } from "../game/useGame";
import { Icon } from "./bits";
import { AdButton } from "./AdButton";
import { BATTLE_PASS_CONFIG, BATTLE_PASS_REWARDS_FREE, BATTLE_PASS_REWARDS_PREMIUM, BP_XP_PER_KILL, BP_XP_PER_BOSS, battlePassXpNeed, RARITY, SLOT_INFO, TITLES, type BpReward } from "../game/data";
import { fmt } from "../game/logic";

/** Короткая подпись подарка: в клетке трека нет места на полное название. */
function rewardShort(r: BpReward): string {
  switch (r.type) {
    case "gold": return `${fmt(r.amount)} 🪙`;
    case "gems": return `${r.amount} 💎`;
    case "potion": return `${r.amount} 🧪`;
    case "shards": return `${r.amount} 🔮`;
    case "stone": return `${r.amount} 🪨 ${r.stone === "stone_rare" ? "редк" : r.stone === "stone_epic" ? "эпик" : "лег"}`;
    case "item": return `${RARITY[r.rarity]?.name ?? "Предмет"}${r.slot ? ` · ${SLOT_INFO[r.slot]?.n ?? ""}` : ""}`;
    case "pet": return r.name;
    case "title": return r.name;
  }
}

export function BattlePassScreen() {
  const { s, d } = useGame();
  const { battlePass } = s;

  // Защита от неинициализированных данных
  if (!battlePass || !Array.isArray(battlePass.claimedFree)) {
    return (
      <div className="space-y-4">
        <div className="panel p-4 text-center relative overflow-hidden bg-gradient-to-b from-purple-900/30 to-transparent">
          <h2 className="text-xl font-display text-purple-300 tracking-widest">БОЕВОЙ ПРОПУСК</h2>
          <p className="text-[10px] text-dim mt-1">Загрузка...</p>
        </div>
      </div>
    );
  }

  const daysLeft = Math.max(0, Math.ceil((battlePass.seasonEnd - Date.now()) / (1000 * 60 * 60 * 24)));
  const maxLevel = BATTLE_PASS_CONFIG.maxLevel;
  const progressPct = Math.min(100, (battlePass.level / maxLevel) * 100);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="panel p-4 text-center relative overflow-hidden bg-gradient-to-b from-purple-900/30 to-transparent">
        <h2 className="text-xl font-display text-purple-300 tracking-widest">БОЕВОЙ ПРОПУСК</h2>
        <p className="text-[10px] text-dim mt-1">Сезон #{battlePass.season}</p>
        <div className="flex items-center justify-center gap-2 mt-2 text-[9px] text-dim">
          <Icon n="refresh" className="w-3 h-3" />
          <span>{battlePass.seasonEnd ? `До конца сезона: ${daysLeft} дн.` : "Сезон начнётся при следующем входе"}</span>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="panel p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] text-dim uppercase">Уровень {battlePass.level}/{maxLevel}</span>
          <span className="text-[10px] text-fog">
            {battlePass.level >= maxLevel ? "Максимум" : `${battlePass.xp} / ${battlePassXpNeed(battlePass.level)} XP`}
          </span>
        </div>
        <div className="relative h-3 rounded-full bg-black/60 overflow-hidden border border-purple-500/30">
          <div 
            className="absolute inset-y-0 left-0 bg-gradient-to-r from-purple-500 to-pink-500 transition-all duration-500"
            style={{ width: progressPct + "%" }}
          />
        </div>
        <p className="text-[8px] text-dim mt-2">
          Опыт капает с убийств: +{BP_XP_PER_KILL} за монстра, +{BP_XP_PER_BOSS} за главаря — в походе и в рогалике.
        </p>
        {battlePass.level < maxLevel && (
          <div className="mt-2.5">
            <AdButton kind="bp_xp" label="+400 ОПЫТА ПРОПУСКА" hint="Ролик ради уровня пропуска: сезон короткий, убийства идут неспешно" />
          </div>
        )}
        {!battlePass.premium && (
          <button
            onClick={() => d({ type: "BATTLE_PASS_BUY_PREMIUM" })}
            disabled={s.hero.gems < BATTLE_PASS_CONFIG.premiumPrice}
            className="w-full mt-3 py-2 rounded-lg text-[10px] font-display text-gold border border-gold/50 hover:bg-gold/10 transition-all disabled:opacity-40"
          >
            Купить премиум на сезон за {BATTLE_PASS_CONFIG.premiumPrice} 💎
          </button>
        )}
        {!battlePass.premium && (
          <p className="text-[8px] text-dim mt-1.5 text-center">
            В наличии {s.hero.gems} 💎 — премия открывает верхний трек этого сезона
          </p>
        )}
      </div>

      {/* Rewards Track */}
      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3">Награды сезона</h3>
        
        {/* Free Track */}
        <div className="mb-4">
          <h4 className="text-[10px] text-dim uppercase mb-2">Бесплатный трек</h4>
          <div className="grid grid-cols-5 gap-1">
            {BATTLE_PASS_REWARDS_FREE.map((reward, idx) => {
              const claimed = battlePass.claimedFree.includes(reward.tier);
              const reachable = battlePass.level >= reward.tier;
              return (
                <button
                  key={reward.tier}
                  disabled={!reachable || claimed}
                  title={rewardShort(reward)}
                  onClick={() => d({ type: "BATTLE_PASS_CLAIM_FREE", tier: reward.tier })}
                  className={`aspect-square rounded-lg border flex flex-col items-center justify-center gap-0.5 ${
                    claimed ? "border-gold/30 bg-gold/5 opacity-50" :
                    reachable ? "border-purple-400/50 bg-purple-400/10 hover:bg-purple-400/20" :
                    "border-white/5 bg-black/20 opacity-30"
                  }`}
                >
                  <Icon n={reward.icon as any} className="w-4 h-4 text-purple-300" />
                  <span className="text-[6px] text-fog leading-none text-center w-full truncate px-0.5">{rewardShort(reward)}</span>
                  <span className="text-[7px] text-dim leading-none">{reward.tier}</span>
                  {claimed && <Icon n="check" className="w-3 h-3 text-gold absolute top-0 right-0" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Premium Track */}
        {battlePass.premium && (
          <div>
            <h4 className="text-[10px] text-dim uppercase mb-2 flex items-center gap-1">
              <Icon n="crown" className="w-3 h-3 text-gold" />
              Премиум трек
            </h4>
            <div className="grid grid-cols-5 gap-1">
              {BATTLE_PASS_REWARDS_PREMIUM.map((reward, idx) => {
                const claimed = battlePass.claimedPremium.includes(reward.tier);
                const reachable = battlePass.level >= reward.tier;
                return (
                  <button
                    key={reward.tier}
                    disabled={!reachable || claimed}
                    title={rewardShort(reward)}
                    onClick={() => d({ type: "BATTLE_PASS_CLAIM_PREMIUM", tier: reward.tier })}
                    className={`aspect-square rounded-lg border flex flex-col items-center justify-center gap-0.5 ${
                      claimed ? "border-gold/30 bg-gold/5 opacity-50" :
                      reachable ? "border-gold/50 bg-gold/10 hover:bg-gold/20" :
                      "border-white/5 bg-black/20 opacity-30"
                    }`}
                  >
                    <Icon n={reward.icon as any} className="w-4 h-4 text-gold" />
                    <span className="text-[6px] text-fog leading-none text-center w-full truncate px-0.5">{rewardShort(reward)}</span>
                    <span className="text-[7px] text-dim leading-none">{reward.tier}</span>
                    {claimed && <Icon n="check" className="w-3 h-3 text-gold absolute top-0 right-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Титулы — награда пропуска: без панели их нельзя ни увидеть, ни надеть */}
      {(s.titles?.owned.length ?? 0) > 0 && (
        <div className="panel p-3">
          <h3 className="text-sm font-display text-fog mb-2">Титулы</h3>
          <div className="flex flex-wrap gap-1.5">
            {s.titles!.owned.map(id => {
              const active = s.titles!.active === id;
              return (
                <button
                  key={id}
                  onClick={() => d({ type: "TITLE_SET", id: active ? null : id })}
                  className={`px-2.5 py-1 rounded-lg border text-[10px] font-display transition-all ${
                    active ? "border-gold/60 bg-gold/10 text-gold" : "border-line/60 bg-abyss/60 text-fog hover:bg-black/40"
                  }`}
                >
                  {TITLES[id] || id}{active ? " · надет" : ""}
                </button>
              );
            })}
          </div>
          <p className="text-[8px] text-dim mt-2">Титул показывается рядом с именем героя. Повторный клик снимает его.</p>
        </div>
      )}

      {/* Info */}
      <div className="panel p-3 text-center">
        <p className="text-[9px] text-dim">
          💡 Уровень растёт от убийств, награды трека забираются вручную до конца сезона
        </p>
      </div>
    </div>
  );
}
