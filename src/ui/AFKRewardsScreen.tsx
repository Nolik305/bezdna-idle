import { useGame } from "../game/useGame";
import { Icon } from "./bits";
import { fmt, offlineRates } from "../game/logic";
import { OFFLINE_CAP_SEC, OFFLINE_MIN_SEC, OFFLINE_SHARE } from "../game/data";
import { AdButton } from "./AdButton";

const hrs = (sec: number) => `${Math.floor(sec / 3600)}ч ${Math.floor((sec % 3600) / 60)}м`;

export function AFKRewardsScreen() {
  const { s, stats } = useGame();
  const meta = s.meta || {};
  const { gold: goldPerSec, xp: xpPerSec } = offlineRates(s, stats);
  const sessionSec = Math.max(0, (Date.now() - (s.lastSeen || Date.now())) / 1000);
  const lastSec = meta.lastOfflineSec || 0;
  const lastAgeSec = meta.lastOfflineAt ? (Date.now() - meta.lastOfflineAt) / 1000 : -1;

  return (
    <div className="space-y-4">
      <div className="panel p-4 text-center relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-purple-500/10 to-transparent" />
        <div className="relative">
          <h2 className="text-xl font-display text-purple-300 tracking-widest">ОФЛАЙН</h2>
          <p className="text-[10px] text-dim mt-1">Бездна копится, пока вас нет</p>
        </div>
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3 flex items-center gap-2">
          <Icon n="coin" className="w-4 h-4 text-gold" />
          Ваша скорость простоя
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2 rounded-lg bg-gold/5 border border-gold/20 text-center">
            <div className="text-[8px] text-dim uppercase">золото/сек</div>
            <div className="text-base font-bold text-gold">{fmt(goldPerSec)}</div>
          </div>
          <div className="p-2 rounded-lg bg-arc/5 border border-arc/20 text-center">
            <div className="text-[8px] text-dim uppercase">опыт/сек</div>
            <div className="text-base font-bold text-arc">{fmt(xpPerSec)}</div>
          </div>
        </div>
        <p className="text-[8px] text-dim mt-2">
          За один час отсутствия уходит {Math.round(OFFLINE_SHARE * 100)}% того, что приносит ваша ферма на этой
          глубине, — поэтому рост идёт с зоной и волной, пассивкой «Казна» и VIP, а не с уроном.
        </p>
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3 flex items-center gap-2">
          <Icon n="refresh" className="w-4 h-4 text-purple-300" />
          Прогноз
        </h3>
        <div className="space-y-1.5">
          {[3600, OFFLINE_CAP_SEC].map(sec => (
            <div key={sec} className="flex items-center justify-between text-[10px]">
              <span className="text-dim">{sec === OFFLINE_CAP_SEC ? `Предел · ${hrs(sec)}` : "Час отсутствия"}</span>
              <span className="text-fog tabular-nums">
                <b className="text-gold">{fmt(goldPerSec * sec)}</b> 💰 · <b className="text-arc">{fmt(xpPerSec * sec)}</b> оп.
              </span>
            </div>
          ))}
        </div>
        <p className="text-[8px] text-dim mt-2">
          Больше {hrs(OFFLINE_CAP_SEC)} за один уход не начисляется: длинные сны не заменяют игру.
        </p>
      </div>

      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-2 flex items-center gap-2">
          <Icon n="chest" className="w-4 h-4 text-gold" />
          Последнее начисление
        </h3>
        {lastSec > 0 ? (
          <div className="text-[10px] text-fog space-y-1">
            <div>Простояли: <b>{hrs(lastSec)}</b></div>
            <div>
              <span className="text-gold">+{fmt(meta.lastOfflineGold || 0)} 💰</span>
              <span className="text-dim"> · </span>
              <span className="text-arc">+{fmt(meta.lastOfflineXp || 0)} опыта</span>
            </div>
            {lastAgeSec >= 0 && <div className="text-[8px] text-dim">Забирали {hrs(lastAgeSec)} назад</div>}
          </div>
        ) : (
          <p className="text-[10px] text-dim">
            Пока пусто. Закройте игру минимум на {Math.round(OFFLINE_MIN_SEC / 60 * 10) / 10} минуты — при следующем
            заходе Бездна выдаст накопленное в окне награды.
          </p>
        )}
        {/* Удвоение живо не только в модалке: сразу после запуска реклама не
            показывается, поэтому игрок добирает окно здесь. */}
        {lastSec > 0 && (
          <div className="mt-2.5">
            <AdButton kind="offline_bonus" full label="УДВОИТЬ ДОЛЮ" hint="Досмотреть ролик: получить это же окно ещё раз" />
          </div>
        )}
        <div className="text-[8px] text-dim mt-2">Сеанс в игре: {hrs(sessionSec)}</div>
      </div>

      <div className="panel p-3 text-center">
        <p className="text-[9px] text-dim">
          💡 Удвоение подтверждает сервер: он платит по тому окну простоя, которое сам запомнил, и только один раз за окно
        </p>
      </div>
    </div>
  );
}
