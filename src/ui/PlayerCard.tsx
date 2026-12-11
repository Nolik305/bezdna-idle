import { useEffect, useState } from "react";
import { useVk, type PlayerCardData } from "../platform/vk";
import { CLASSES, SLOT_INFO } from "../game/data";
import { Avatar, Icon, Overlay, rarColor, slotIcon } from "./bits";
import { closePlayerCard, friendsChanged, requestDm, usePlayerCardTarget } from "./playerCardBus";

/** «Был 4 мин назад» — по серверному времени сейва, а не по часам телефона. */
function since(ms: number, now: number): string {
  if (!ms) return "давно";
  const min = Math.max(0, Math.round((now - ms) / 60_000));
  if (min < 1) return "только что";
  if (min < 60) return `был ${min} мин назад`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `был ${hours} ч назад`;
  return `был ${Math.round(hours / 24)} дн назад`;
}

const SLOT_ORDER = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring1", "ring2"] as const;

/** Имя пустого слота: в SLOT_INFO кольца лежат под одним ключом `ring`. */
const slotName = (slot: typeof SLOT_ORDER[number]) =>
  SLOT_INFO[slot === "ring1" || slot === "ring2" ? "ring" : slot].n;

/**
 * Карточка игрока по клику на ник. Единственный источник — сервер: на экране
 * может лежать строка топа или чужое сообщение, где ни уровня, ни шмота нет,
 * а вытаскивать их из клиентского кэша означало бы показывать врали.
 */
export function PlayerCardHost() {
  const target = usePlayerCardTarget();
  const { playerCard, addFriend, removeFriend, user } = useVk();
  const [card, setCard] = useState<PlayerCardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!target) { setCard(null); setFailed(false); return; }
    let alive = true;
    setCard(null);
    setFailed(false);
    void (async () => {
      const next = await playerCard(target.uid);
      if (!alive) return;
      if (next) setCard(next); else setFailed(true);
    })();
    return () => { alive = false; };
    // retry — единственный способ повторить запрос, не перемонтируя хост.
  }, [target?.uid, retry]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closePlayerCard(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target]);

  if (!target) return null;

  return (
    <Overlay onClick={closePlayerCard} className="z-[65] grid place-items-center p-4 bg-black/75 backdrop-blur-[3px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Игрок ${card?.name ?? target.name}`}
        onClick={e => e.stopPropagation()}
        className="panel anim-pop w-full max-w-sm max-h-[85dvh] overflow-y-auto p-4 relative"
      >
        <button onClick={closePlayerCard} title="Закрыть"
          className="absolute top-2.5 right-2.5 z-10 w-7 h-7 rounded-lg text-[13px] text-dim hover:text-ember leading-none">✕</button>

        {failed ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-[11px] text-dim">Анкету не удалось загрузить — нет связи с сервером.</p>
            <button onClick={() => setRetry(n => n + 1)}
              className="px-3 py-2 rounded-lg text-[10px] font-display text-fog border border-line hover:border-gold/50">
              Повторить
            </button>
          </div>
        ) : !card ? (
          <div className="py-6 text-center text-[11px] text-dim">Смотрим архив Бездны…</div>
        ) : (
          <CardBody card={card} isSelf={user?.id === card.uid}
            onWrite={() => { requestDm(card.uid, card.name); closePlayerCard(); }}
            onFriend={async () => {
              const was = card.isFriend;
              setCard({ ...card, isFriend: !was });
              const ok = was ? await removeFriend(card.uid) : (await addFriend(card.uid)).ok;
              // Откат, а не сообщение об ошибке: игрок всё равно видит, что не вышло,
              // по вернувшейся кнопке «В друзья».
              if (!ok) setCard(c => (c ? { ...c, isFriend: was } : c));
              else friendsChanged();
            }} />
        )}
      </div>
    </Overlay>
  );
}

/** Разметка анкеты — отдельно от запроса, чтобы её можно было проверить без VK и без DOM-окружения. */
export function CardBody({ card, isSelf, onWrite, onFriend }: {
  card: PlayerCardData; isSelf: boolean; onWrite: () => void; onFriend: () => void;
}) {
  const cls = card.classId ? CLASSES[card.classId] : null;
  const owned = Object.fromEntries(card.gear.map(g => [g.slot, g]));
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 pr-8">
        <Avatar src={card.avatar} name={card.name} size="w-12 h-12" text="text-base" />
        <div className="min-w-0">
          <div className="text-[13px] font-display text-fog truncate">{card.name}</div>
          <div className="flex items-center gap-1.5 text-[10px]">
            <span className={`w-1.5 h-1.5 rounded-full ${card.online ? "bg-green-400" : "bg-dim/50"}`} />
            <span className={card.online ? "text-green-300" : "text-dim"}>
              {card.online ? "в игре" : since(card.lastSeen, Date.now())}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="panel px-2 py-2 text-center">
          <div className="text-[8px] text-dim uppercase">Уровень</div>
          <div className="text-sm font-bold text-gold tabular-nums">{card.level}</div>
        </div>
        <div className="panel px-2 py-2 text-center min-w-0">
          <div className="text-[8px] text-dim uppercase">Класс</div>
          <div className="text-sm font-bold truncate" style={{ color: cls?.color ?? "#9aa4b2" }}>{cls?.name ?? "—"}</div>
        </div>
        <div className="panel px-2 py-2 text-center">
          <div className="text-[8px] text-dim uppercase">Мощь</div>
          <div className="text-sm font-bold text-fog tabular-nums">{card.power}</div>
        </div>
      </div>

      <div className="panel px-3 py-2 flex items-center gap-2 text-[10px]">
        <Icon n={card.guild ? "shield" : "user"} className="w-4 h-4 shrink-0 text-dim" />
        {card.guild ? (
          <span className="min-w-0 text-fog truncate">
            <span className="text-gold">[{card.guild.tag}]</span> {card.guild.name}
            {card.guild.role === "owner" && <span className="text-dim"> · владелец</span>}
          </span>
        ) : (
          <span className="text-dim">без гильдии</span>
        )}
      </div>

      <div className="panel px-3 py-2 flex items-center justify-between text-[10px] text-dim">
        <span>Арена</span>
        <span className="text-fog tabular-nums">{card.mmr} MMR · {card.wins}↗ {card.losses}↘</span>
      </div>

      <div>
        <div className="text-[9px] text-dim uppercase tracking-wider mb-1.5">Экипировка</div>
        {/* Пустые слоты остаются на месте: карточка, у которой «съезжает» сетка
            при снятом амулете, читается как сломанная. */}
        <div className="grid grid-cols-4 gap-1.5">
          {SLOT_ORDER.map(slot => {
            const g = owned[slot];
            const color = g ? rarColor(g.rarity) : "#9aa4b2";
            return (
              <div key={slot} title={g ? `${g.name} · ${g.ilvl}` : "пусто"}
                className={`rounded-lg border p-1.5 text-center ${g ? "" : "opacity-40"}`}
                style={{ borderColor: g ? `${color}66` : undefined }}>
                <Icon n={slotIcon(slot, card.classId ?? undefined)} className="w-4 h-4 mx-auto" style={{ color }} />
                <div className="text-[8px] leading-tight truncate mt-0.5" style={{ color: g ? color : undefined }}>
                  {g ? g.name : slotName(slot)}
                </div>
                <div className="text-[8px] text-dim tabular-nums">{g ? g.ilvl : "—"}</div>
              </div>
            );
          })}
        </div>
      </div>

      {!isSelf && (
        <div className="flex gap-2 pt-1">
          <button onClick={onFriend} className="flex-1 btn btn-dark py-2.5 text-[12px]">
            {card.isFriend ? "В ДРУЗЬЯХ ✓" : "В ДРУЗЬЯ"}
          </button>
          <button onClick={onWrite} className="flex-1 btn btn-gold py-2.5 text-[12px]">НАПИСАТЬ</button>
        </div>
      )}
    </div>
  );
}
