import { useEffect, useState } from "react";
import { useVk } from "../platform/vk";
import { useGame } from "../game/useGame";
import { AD_DAILY_TOTAL, AD_SLOTS, AD_UNLOCK_MS } from "../game/data";
import { Icon } from "./bits";

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Кнопка вознаграждаемого ролика. Живёт только внутри VK: вне соцсети нативной
 * рекламы нет. Суточный бюджет считаем на клиенте, чтобы не обещать ролик там,
 * где сервер уже ответил «лимит выбран».
 */
export function AdButton({
  kind,
  label,
  hint,
  disabled,
  full,
}: {
  kind: string;
  label?: string;
  hint?: string;
  disabled?: boolean;
  full?: boolean;
}) {
  const vk = useVk();
  const { s, d } = useGame();
  const slot = AD_SLOTS[kind];
  const [unlocked, setUnlocked] = useState(() => Date.now() - vk.bootAt >= AD_UNLOCK_MS);
  const [busy, setBusy] = useState(false);

  // Пауза после запуска: ролик, показанный на старте, монетизируется хуже всего.
  useEffect(() => {
    if (unlocked) return undefined;
    const t = window.setInterval(() => {
      if (Date.now() - vk.bootAt >= AD_UNLOCK_MS) {
        setUnlocked(true);
        window.clearInterval(t);
      }
    }, 2000);
    return () => window.clearInterval(t);
  }, [unlocked, vk.bootAt]);

  // Пустой каталог роликов и отказ сервера прячут слот целиком: кнопка, с которой
  // награду не получить, продаёт только пустой просмотр.
  if (!slot || !vk.inVk || !unlocked || !vk.adReady || Date.now() < vk.adMutedUntil) return null;

  const claims = s.adClaims?.day === today() ? s.adClaims.kinds : {};
  const left = Math.max(0, slot.daily - (claims[kind] || 0));
  const budget = Math.max(0, AD_DAILY_TOTAL - Object.keys(claims).reduce((n, k) => n + (claims[k] || 0), 0));
  const can = left > 0 && budget > 0 && !busy && !disabled;

  const claim = async () => {
    setBusy(true);
    try {
      const r = await vk.showRewardedAd(kind);
      if (r) d({ type: "CLAIM_AD", kind, gold: r.gold, xp: r.xp, potions: r.potions, blood: r.blood, ticket: r.ticket, bpXp: r.bpXp, mats: r.mats });
    } finally {
      setBusy(false);
    }
  };

  const tip = busy
    ? "Загружаем ролик…"
    : budget <= 0
      ? "Рекламный лимит на сутки выбран"
      : left <= 0
        ? "Слот на сутки закрыт"
        : disabled
          ? "Нет места"
          : hint || slot.label;

  return (
    <button
      onClick={() => void claim()}
      disabled={!can}
      title={tip}
      className={`btn ${full ? "btn-gold w-full py-3 text-[13px]" : "btn-dark px-2.5 py-1.5 text-[11px]"} flex items-center justify-center gap-1.5`}
      style={full || can ? undefined : { borderColor: "#f0b42955" }}
    >
      <Icon n="ticket" className={full ? "w-5 h-5" : "w-3.5 h-3.5 text-gold"} />
      <span className="font-display">{busy ? "РОЛИК…" : label || slot.label}</span>
      {!full && <span className="text-[9px] text-dim tabular-nums">{left}/{slot.daily}</span>}
    </button>
  );
}
