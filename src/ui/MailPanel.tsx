import { useEffect, useRef, useState } from "react";
import { useVk, type DmMessage, type DmThread, type FriendRow } from "../platform/vk";
import { Avatar, relTime } from "./bits";
import { openPlayerCard } from "./playerCardBus";

const POLL_OPEN_MS = 4000;
/** Сколько секунд висит «Точно удалить?», прежде чем отпустить диалог обратно. */
const CONFIRM_SEC = 4;

export interface MailPeer { id: number; name: string }

/**
 * Личный диалог — вкладка внутри чата, а не отдельное окно: список диалогов и их
 * счётчик опрашивает ChatPanel и отдаёт сюда готовым массивом, чтобы на экране с
 * автобоем не плодить вторые запросы тех же данных.
 *
 * Новый диалог начинается только с друзей: поле «введи VK ID» заставляло игрока
 * искать номер в чужом профиле, а номер — это не способ найти собеседника.
 */
export function MailPanel({ threads, peer, onPeer }: {
  threads: DmThread[] | null;
  /** С кем открыт диалог: null — список диалогов. */
  peer: MailPeer | null;
  onPeer: (peer: MailPeer | null, lastTs?: number) => void;
}) {
  const vk = useVk();
  const { inVk, launchParams, canModerate } = vk;
  const [msgs, setMsgs] = useState<DmMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Выбор собеседника из друзей: отдельный вид списка, а не модальное окно —
  // панель чата и так маленькая, поверх неё третьего слоя не места.
  const [picking, setPicking] = useState(false);
  const [friends, setFriends] = useState<FriendRow[] | null>(null);
  // Удаление диалога спрашивает второй раз: стёртая переписка не возвращается.
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Жалоба — на сообщение один раз за сессию: повторные отправки только засоряют
  // очередь модерации (на сервере они и так схлопываются unique-ключом).
  const [reported, setReported] = useState<Set<number>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  // Методы API пересоздаются на каждый рендер провайдера: свежая ссылка в ref,
  // иначе интервал опроса пересоздавался бы при каждом ререндере.
  const apiRef = useRef(vk);
  apiRef.current = vk;
  const peerId = peer?.id ?? 0;
  const peerName = (threads ?? []).find(t => t.peerId === peerId)?.name ?? peer?.name ?? "";

  useEffect(() => {
    setMsgs([]);
    setConfirmDelete(false);
  }, [peerId]);

  useEffect(() => {
    if (!peerId) return undefined;
    let alive = true;
    const load = async () => {
      const list = await apiRef.current.dmMessages(peerId);
      if (alive && list) setMsgs(list);
    };
    void load();
    const t = setInterval(() => void load(), POLL_OPEN_MS);
    return () => { alive = false; clearInterval(t); };
  }, [peerId]);

  // Друзья тянутся один раз за вход в выбор: список не меняется между сообщениями.
  useEffect(() => {
    if (!picking) return undefined;
    let alive = true;
    setFriends(null);
    void apiRef.current.gameFriends().then(list => { if (alive) setFriends(list); });
    return () => { alive = false; };
  }, [picking]);

  useEffect(() => {
    if (!confirmDelete) return undefined;
    const t = setTimeout(() => setConfirmDelete(false), CONFIRM_SEC * 1000);
    return () => clearTimeout(t);
  }, [confirmDelete]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, peerId]);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  if (!inVk && !launchParams) return null;

  const send = async () => {
    const text = input.trim();
    if (!peerId || !text || sending) return;
    setSending(true);
    setNotice(null);
    const res = await apiRef.current.dmSend(peerId, text);
    if (res.ok && res.msg) {
      setMsgs(prev => [...prev, res.msg as DmMessage]);
      setInput("");
    } else if (res.error === "banned") {
      setNotice(res.bannedUntil == null
        ? "Вы забанены в чате. Причина: нарушение правил."
        : `Вы забанены в чате ещё на ${Math.ceil((res.bannedUntil - Date.now()) / 60000)} мин.`);
    } else if (res.error === "too_fast") {
      setNotice("Слишком часто! Подожди пару секунд.");
    } else if (res.error === "hourly_limit") {
      setNotice("Лимит сообщений на час исчерпан.");
    } else if (res.error === "empty") {
      setNotice("Пустое сообщение.");
    } else if (res.error === "links") {
      setNotice("Ссылки запрещены.");
    } else if (res.error === "no_such_player") {
      setNotice("Игрока нет в игре.");
    } else {
      setNotice("Не удалось отправить. Проверь соединение.");
    }
    setSending(false);
  };

  const remove = async (id: number) => {
    if (await apiRef.current.dmDelete(id)) setMsgs(prev => prev.filter(m => m.id !== id));
  };

  const report = async (id: number) => {
    if (reported.has(id)) return;
    setReported(prev => new Set(prev).add(id));
    const res = await apiRef.current.reportMessage("dm", id);
    setNotice(res.ok ? "Жалоба отправлена — разберём в течение 48 часов." : "Не удалось отправить жалобу.");
  };

  const pickFriend = (f: FriendRow) => {
    setPicking(false);
    setNotice(null);
    onPeer({ id: f.uid, name: f.name });
  };

  const deleteDialog = async () => {
    if (!peerId) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setConfirmDelete(false);
    if (!await apiRef.current.dmDeleteDialog(peerId)) {
      setNotice("Не удалось удалить диалог. Проверь соединение.");
      return;
    }
    setMsgs([]);
    setInput("");
    onPeer(null);
  };

  return (
    <>
      {!peerId ? (
        picking ? (
          <>
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-line/60">
              <button onClick={() => setPicking(false)} className="text-[11px] font-display text-arc hover:underline">← ко всем диалогам</button>
              <span className="text-[9px] text-dim">друзья</span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto scroll-slim p-2.5 flex flex-col gap-1.5">
              {friends === null && <div className="text-center text-[11px] text-dim py-8">Загрузка…</div>}
              {friends !== null && friends.length === 0 && (
                <div className="text-center text-[11px] text-dim/70 py-8">
                  Друзей пока нет. Добавь игрока из чата или из его карточки.
                </div>
              )}
              {(friends ?? []).map(f => (
                <button key={f.uid} onClick={() => pickFriend(f)}
                  className="flex items-center gap-2 rounded-xl border border-line/60 bg-abyss/60 px-2.5 py-2 text-left">
                  <Avatar src={f.avatar} name={f.name} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-bold text-fog truncate">{f.name}</div>
                    <div className="text-[10px] text-dim truncate">{f.online ? "в сети" : "не в сети"} · {f.level} ур.</div>
                  </div>
                  <span className="text-[9px] text-gold/70 shrink-0">написать ▸</span>
                </button>
              ))}
            </div>
            {notice && <div className="px-3 pb-1.5 text-[10px] text-ember">{notice}</div>}
            <div className="px-3 pb-1.5 text-[8px] text-dim/50">переписку видят только двое · сообщения хранятся сутки после прочтения</div>
          </>
        ) : (
          <>
            <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto scroll-slim p-2.5 flex flex-col gap-1.5">
              {threads === null && <div className="text-center text-[11px] text-dim py-8">Загрузка…</div>}
              {threads !== null && threads.length === 0 && (
                <div className="text-center text-[11px] text-dim/70 py-8">
                  Диалогов пока нет. Нажми на имя игрока в чате или напиши другу.
                </div>
              )}
              {(threads ?? []).map(t => (
                <button key={t.peerId} onClick={() => onPeer({ id: t.peerId, name: t.name }, t.lastTs)}
                  className="flex items-center gap-2 rounded-xl border border-line/60 bg-abyss/60 px-2.5 py-2 text-left">
                  <Avatar src={t.avatar} name={t.name} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-bold text-fog truncate">{t.name}</div>
                    <div className="text-[10px] text-dim truncate">{t.lastFromMe ? "ты: " : ""}{t.lastText}</div>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    <span className="text-[9px] text-dim/70">{relTime(t.lastTs)}</span>
                    {t.unread > 0 && <span className="bg-ember text-white text-[9px] px-1.5 rounded-full font-bold">{t.unread}</span>}
                  </div>
                </button>
              ))}
            </div>
            <div className="border-t border-line/60 p-2">
              <button onClick={() => { setNotice(null); setPicking(true); }}
                className="btn btn-gold w-full py-1.5 text-[11px]">Написать другу</button>
            </div>
            {notice && <div className="px-3 pb-1.5 text-[10px] text-ember">{notice}</div>}
            <div className="px-3 pb-1.5 text-[8px] text-dim/50">переписку видят только двое · сообщения хранятся сутки после прочтения</div>
          </>
        )
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-line/60">
            <button onClick={() => openPlayerCard(peerId, peerName)} title="Карточка игрока"
              className="text-[11px] font-display text-gold truncate hover:underline text-left">{peerName}</button>
            <button onClick={() => void deleteDialog()}
              title={confirmDelete ? "Переписка удалится у обоих" : "Удалить диалог"}
              className={`text-[9px] px-1.5 py-0.5 rounded-lg border shrink-0 ${
                confirmDelete ? "text-ember border-ember/50 bg-ember/10" : "text-dim border-line/60 hover:text-ember"}`}>
              {confirmDelete ? "Точно удалить?" : "Удалить диалог"}
            </button>
          </div>
          <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto scroll-slim p-2.5 flex flex-col gap-2">
            {msgs.length === 0 && <div className="text-center text-[11px] text-dim/70 py-8">Сообщений пока нет. Напиши первым!</div>}
            {msgs.map(m => (
              <div key={m.id} className={`flex flex-col ${m.me ? "items-end" : "items-start"}`}>
                <div className={`max-w-[85%] rounded-xl px-2.5 py-1.5 border ${m.me ? "bg-arc/12 border-arc/40" : "bg-abyss/60 border-line/60"}`}>
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="text-[9px] text-dim/70">{relTime(m.ts)}</span>
                    {(m.me || canModerate) && (
                      <button onClick={() => void remove(m.id)} className="text-[10px] text-dim/60 hover:text-ember leading-none" title="Удалить">✕</button>
                    )}
                    {!m.me && (
                      <button onClick={() => void report(m.id)} disabled={reported.has(m.id)}
                        className={`text-[10px] leading-none ${reported.has(m.id) ? "text-dim/30 cursor-default" : "text-dim/60 hover:text-gold"}`}
                        title="Пожаловаться на сообщение">⚑</button>
                    )}
                  </div>
                  <div className="text-[12px] text-fog leading-snug break-words">{m.text}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-line/60 p-2 flex gap-1.5">
            <input value={input} onChange={e => setInput(e.target.value)} maxLength={200} placeholder="Написать…"
              onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void send(); }}
              className="flex-1 bg-black/30 border border-line/60 rounded-lg px-2.5 py-1.5 text-[12px] text-fog placeholder-dim focus:outline-none focus:border-gold/60" />
            <button onClick={() => void send()} disabled={!input.trim() || sending}
              className="btn btn-gold px-3 py-1.5 text-[12px]">{sending ? "…" : "➤"}</button>
          </div>
          {notice && <div className="px-3 pb-1.5 text-[10px] text-ember">{notice}</div>}
          <div className="px-3 pb-1.5 text-[8px] text-dim/50 flex items-center justify-between gap-2">
            <button onClick={() => onPeer(null)} className="text-arc">← ко всем диалогам</button>
            <span>Esc — назад</span>
          </div>
        </>
      )}
    </>
  );
}