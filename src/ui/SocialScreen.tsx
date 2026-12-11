import { useEffect, useState } from "react";
import { useGame } from "../game/useGame";
import { useVk, type FriendRow } from "../platform/vk";
import { Icon } from "./bits";
import { INVITE_REWARD_GEMS, INVITE_MAX_PER_DAY } from "../game/data";
import { openPlayerCard, useFriendsVersion } from "./playerCardBus";

export function SocialScreen() {
  const { s } = useGame();
  const { friends, leaderboard, inVk, loadFriends } = useVk();
  const [inviteId, setInviteId] = useState("");
  const [askingFriends, setAskingFriends] = useState(false);
  const [asked, setAsked] = useState(false);
  const referred = s.social?.referred ?? [];

  const askFriends = async () => {
    if (askingFriends) return;
    setAskingFriends(true);
    await loadFriends();
    setAskingFriends(false);
    setAsked(true);
  };

  // Друзья зовутся из VK, успехи — с серверного топа. То, кого там нет, просто
  // ещё не открывал игру: это и есть честный ответ вместо вечного «0 друзей».
  const rows = friends
    .map(f => ({ friend: f, score: leaderboard.find(r => r.vk_user_id === f.id) }))
    .sort((a, b) => (b.score?.mmr ?? -1) - (a.score?.mmr ?? -1));
  const playing = rows.filter(r => r.score).length;

  return (
    <div className="space-y-4">
      <div className="panel p-4 text-center relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-blue-500/10 to-transparent" />
        <div className="relative">
          <h2 className="text-xl font-display text-blue-400 tracking-widest">СОЦИАЛ</h2>
          <p className="text-[10px] text-dim mt-1">Друзья и приглашения</p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="panel p-3 text-center">
          <div className="text-[8px] text-dim uppercase">Друзья VK</div>
          <div className="text-lg font-bold text-blue-300">{friends.length}</div>
        </div>
        <div className="panel p-3 text-center">
          <div className="text-[8px] text-dim uppercase">В Бездне</div>
          <div className="text-lg font-bold text-arc">{playing}</div>
        </div>
        <div className="panel p-3 text-center">
          <div className="text-[8px] text-dim uppercase">Приглашено</div>
          <div className="text-lg font-bold text-green-300">{referred.length}</div>
        </div>
      </div>

      <GameFriendsPanel />

      <InvitePanel idText={inviteId} setIdText={setInviteId} />

      <div className="panel p-4">
        <h3 className="text-sm font-display text-fog mb-3 flex items-center gap-2">
          <Icon n="users" className="w-4 h-4 text-blue-300" />
          Друзья
        </h3>
        {!inVk ? (
          <p className="text-[10px] text-dim text-center py-3">
            Список друзей доступен, когда игра открыта через VK.
          </p>
        ) : rows.length === 0 ? (
          <div className="text-center py-3 space-y-2">
            <p className="text-[10px] text-dim">
              {asked ? "Список пуст: выбор в диалоге VK не подтверждён или друзей нет." : "Друзья подтягиваются из VK по запросу."}
            </p>
            <button
              onClick={askFriends}
              disabled={askingFriends}
              className="px-3 py-2 rounded-lg text-[10px] font-display text-blue-300 border border-blue-400/40 hover:bg-blue-400/10 disabled:opacity-50"
            >
              {askingFriends ? "Выбирайте в окне VK…" : "Показать друзей"}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {rows.slice(0, 10).map(({ friend, score }) => (
              <div key={friend.id} className="flex items-center gap-2 p-2 rounded-lg bg-black/20 border border-white/5">
                <div className="w-8 h-8 rounded-full overflow-hidden bg-white/5 grid place-items-center shrink-0">
                  {score?.avatar_url
                    ? <img src={score.avatar_url} alt="" className="w-full h-full object-cover" />
                    : <Icon n="user" className="w-4 h-4 text-dim" />}
                </div>
                <div className="min-w-0 flex-1">
                  {score ? (
                    <button onClick={() => openPlayerCard(Number(friend.id), `${friend.first_name} ${friend.last_name}`.trim())}
                      title="Карточка игрока"
                      className="block max-w-full truncate text-left text-[10px] text-fog hover:text-gold">{friend.first_name} {friend.last_name}</button>
                  ) : (
                    <div className="text-[10px] text-fog truncate">{friend.first_name} {friend.last_name}</div>
                  )}
                  <div className="text-[8px] text-dim">
                    {score ? `${score.wins} побед · ${score.losses} поражений` : "ещё не заходил в Бездну"}
                  </div>
                </div>
                {score ? (
                  <div className="shrink-0 text-[9px] text-gold tabular-nums">{score.mmr} MMR</div>
                ) : (
                  <button
                    onClick={() => setInviteId(String(friend.id))}
                    className="shrink-0 px-2 py-1 rounded text-[8px] text-green-300 border border-green-400/40 hover:bg-green-400/10"
                  >
                    Пригласить
                  </button>
                )}
              </div>
            ))}
            {rows.length > 10 && (
              <p className="text-[8px] text-dim text-center">…и ещё {rows.length - 10}</p>
            )}
          </div>
        )}
      </div>

      <div className="panel p-3 text-center">
        <p className="text-[9px] text-dim">
          💡 Приглашайте друзей, которые ещё не играли, и получайте {INVITE_REWARD_GEMS} 💎 за каждого
        </p>
      </div>
    </div>
  );
}

const INVITE_REASON: Record<string, string> = {
  invalid_invitee: "ID друга — число, его видно в адресе страницы vk.com/id123456.",
  self_invite: "Себя пригласить нельзя.",
  invitee_not_new: "Платим только за новичков: игрок должен зарегистрироваться в последние 7 дней.",
  already_referred: "Этот игрок уже числится в ваших приглашённых.",
  invite_daily_limit: `Дневной лимит (${INVITE_MAX_PER_DAY}) исчерпан — загляни завтра.`,
  network_error: "Сервер не ответил. Приглашения подтвержаются только внутри VK.",
  invite_failed: "Сервер не подтвердил приглашение.",
};

function InvitePanel({ idText, setIdText }: { idText: string; setIdText: (v: string) => void }) {
  const { d } = useGame();
  const { claimInvite, share, user } = useVk();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async () => {
    if (pending) return;
    const invitee = Number(idText.trim());
    if (!Number.isInteger(invitee) || invitee <= 0) {
      setMsg({ ok: false, text: INVITE_REASON.invalid_invitee });
      return;
    }
    setPending(true);
    setMsg(null);
    const res = await claimInvite(invitee);
    setPending(false);
    if (!res.ok) {
      setMsg({ ok: false, text: INVITE_REASON[res.error ?? "invite_failed"] ?? INVITE_REASON.invite_failed });
      return;
    }
    const gems = res.gems ?? 0;
    d({ type: "SOCIAL_INVITE_FRIEND", friendId: String(invitee), gems });
    setMsg({ ok: true, text: `Приглашение подтверждено: +${gems} 💎` });
    setIdText("");
  };

  return (
    <div className="panel p-4">
      <h3 className="text-sm font-display text-fog mb-3 flex items-center gap-2">
        <Icon n="share" className="w-4 h-4 text-green-400" />
        Пригласить друга
      </h3>
      <div className="p-3 rounded-lg bg-green-500/5 border border-green-400/20">
        <p className="text-[9px] text-fog mb-1">
          {INVITE_REWARD_GEMS} 💎 за каждого новичка, который зайдёт в Бездну по вашему приглашению.
        </p>
        <p className="text-[8px] text-dim mb-3">
          Награду выдаёт сервер: игрок должен быть новым, не больше {INVITE_MAX_PER_DAY} подтверждений в сутки.
        </p>
        <div className="flex gap-2">
          <input
            value={idText}
            onChange={e => setIdText(e.target.value)}
            inputMode="numeric"
            placeholder="ID друга VK"
            className="flex-1 min-w-0 px-2 py-2 rounded-lg bg-black/40 border border-white/10 text-[11px] text-fog outline-none focus:border-green-400/50"
          />
          <button
            onClick={submit}
            disabled={pending || !idText.trim()}
            className="px-3 py-2 rounded-lg text-[10px] font-display text-green-300 border border-green-400/50 hover:bg-green-400/10 disabled:opacity-40"
          >
            {pending ? "Проверяем…" : "Подтвердить"}
          </button>
        </div>
        {msg && (
          <p className={`text-[9px] mt-2 ${msg.ok ? "text-green-300" : "text-[#ff8a8e]"}`}>{msg.text}</p>
        )}
        <button
          onClick={() => share(`Играй со мной в Бездне! Мой ID: ${user?.id ?? ""}`)}
          className="mt-3 w-full px-3 py-2 rounded-lg text-[10px] text-fog border border-white/10 hover:border-green-400/40"
        >
          Поделиться приглашением
        </button>
      </div>
    </div>
  );
}

/**
 * Свои друзья в игре: VK-список показывает тех, кто ещё даже не заходил, а здесь
 * те, кого ты сам добавил из чужой анкеты. Клик по имени возвращает в карточку.
 */
function GameFriendsPanel() {
  const { gameFriends } = useVk();
  const version = useFriendsVersion();
  const [rows, setRows] = useState<FriendRow[] | null>(null);

  useEffect(() => {
    let alive = true;
    void gameFriends().then(list => { if (alive) setRows(list); });
    return () => { alive = false; };
    // version — счётчик карточки: друг добавлен или снят, не выходя с экрана.
  }, [version]);

  return (
    <div className="panel p-4">
      <h3 className="text-sm font-display text-fog mb-3 flex items-center gap-2">
        <Icon n="shield" className="w-4 h-4 text-gold" />
        Свои в Бездне
        {rows !== null && <span className="text-[9px] text-dim">{rows.length}</span>}
      </h3>
      {rows === null ? (
        <p className="text-[10px] text-dim text-center py-3">Считаем…</p>
      ) : rows.length === 0 ? (
        <p className="text-[10px] text-dim text-center py-3">
          Нажми на имя игрока в чате, топе или анкету и добавь его — он появится здесь.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          {rows.map(f => (
            <button key={f.uid} onClick={() => openPlayerCard(f.uid, f.name)}
              className="flex items-center gap-2 rounded-lg border border-white/5 bg-black/20 px-2 py-1.5 text-left hover:border-gold/40">
              <span className={`w-1.5 h-1.5 shrink-0 rounded-full ${f.online ? "bg-green-400" : "bg-dim/50"}`} />
              <span className="min-w-0 flex-1 truncate text-[10px] text-fog">{f.name}</span>
              <span className="shrink-0 text-[9px] text-dim tabular-nums">ур. {f.level}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
