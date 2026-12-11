import { useEffect, useRef, useState } from "react";
import { useVk, type ChatMessage, type DmThread } from "../platform/vk";
import { Icon, MsgRow } from "./bits";
import { MailPanel, type MailPeer } from "./MailPanel";
import { openPlayerCard, useDmRequest } from "./playerCardBus";

// Открытая панель опрашивается часто, закрытая — редко: раньше список тянулся
// каждые 5 секунд всегда, и на экране с включённым автобоем это лишний запрос
// на каждого игрока даже при закрытом чате.
const POLL_OPEN_MS = 4000;
const POLL_IDLE_MS = 20000;
/** Сколько живут optimistic-сообщения, пока не придут из ответа сервера. */
const PENDING_TTL_MS = 60_000;
/** Насколько близко к низу надо стоять, чтобы считать список прижатый. */
const STICK_PX = 48;

/** Строка общей ленты: либо сообщение чата, либо весточка из личного диалога. */
export type FeedRow =
  | { ts: number; kind: "chat"; m: ChatMessage }
  | { ts: number; kind: "dm"; t: DmThread };

/**
 * Лента одна: весточку личного диалога вставляют в общий поток по времени, а не
 * отдельным списком, — иначе игрок ищет её там, где привык смотреть чат. Открытый
 * диалог перестаёт звать: строка живёт до первого входа в переписку (seen) и до
 * следующего сообщения от того же игрока.
 */
export function feedRows(
  msgs: ChatMessage[],
  threads: DmThread[] | null,
  seen: Map<number, number>,
): FeedRow[] {
  const whispers = (threads ?? []).filter(
    t => !t.lastFromMe && t.unread > 0 && t.lastTs > (seen.get(t.peerId) ?? 0),
  );
  return [
    ...msgs.map(m => ({ ts: m.ts, kind: "chat" as const, m })),
    ...whispers.map(t => ({ ts: t.lastTs, kind: "dm" as const, t })),
  ].sort((a, b) => a.ts - b.ts);
}

/**
 * Общий чат — единственная дверь в личную переписку. Плавающая кнопка «✉️» со
 * счётчиком была вторым окном поверх сцены и мешала бою, поэтому ЛС живут здесь
 * вкладкой, а о новом личном сообщении говорит одна строка в общей ленте: она
 * видна, пока диалог не открыт, и она же — точка входа в него.
 */
export function ChatPanel() {
  const vk = useVk();
  const { inVk, launchParams, canModerate, cloudStatus } = vk;
  const netDown = cloudStatus === "error" || cloudStatus === "offline";
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"chat" | "dm">("chat");
  const [peer, setPeer] = useState<MailPeer | null>(null);
  const [threads, setThreads] = useState<DmThread[] | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [unread, setUnread] = useState(0);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // stale=true — последний опрос не ответил: показываем это, а не молча
  // держим вид, будто список актуальный.
  const [stale, setStale] = useState(false);
  // Жалоба — на одно сообщение один раз за сессию: повторные отправки только
  // засоряют очередь модерации (на сервере они и так схлопываются unique-ключом).
  const [reported, setReported] = useState<Set<number>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const msgsRef = useRef<ChatMessage[]>([]);
  const seenTs = useRef(0);
  // Строка-весточка прячется, когда диалог открыт, и возвращается только с новым
  // сообщением: сервер снимает прочтение сразу, но опрос списка живёт секундами.
  const dmSeen = useRef(new Map<number, number>());
  const openRef = useRef(false);
  openRef.current = open;
  // Методы API пересоздаются на каждый рендер провайдера. Если положить их в
  // deps эффекта, интервал пересоздавался бы при каждом ререндере и опрос мог
  // не успеть сработать ни разу — поэтому свежая ссылка лежит в ref.
  const apiRef = useRef(vk);
  apiRef.current = vk;

  const dmUnread = (threads ?? []).reduce((acc, t) => acc + t.unread, 0);

  const applyList = (next: ChatMessage[]) => {
    msgsRef.current = next;
    setMsgs(next);
  };

  useEffect(() => {
    if (!inVk && !launchParams) return;
    let alive = true;
    const load = async () => {
      const list = await apiRef.current.fetchChatMessages();
      if (!alive) return;
      if (!list) { setStale(true); return; }
      setStale(false);
      // Свой optimistic-пузырь, ещё не вернувшийся из опроса (запрос мог уйти
      // раньше, чем запись появилась в базе), не выбрасываем.
      const ids = new Set(list.map(m => m.id));
      const pending = msgsRef.current.filter(m => m.me && !ids.has(m.id) && Date.now() - m.ts < PENDING_TTL_MS);
      const merged = pending.length ? [...list, ...pending] : list;
      const newest = merged.reduce((acc, m) => Math.max(acc, m.ts), 0);
      if (!openRef.current) {
        const fresh = merged.filter(m => !m.me && m.ts > seenTs.current).length;
        if (fresh) setUnread(u => Math.min(99, u + fresh));
      }
      seenTs.current = Math.max(seenTs.current, newest);
      applyList(merged);
    };
    load();
    const t = setInterval(load, open ? POLL_OPEN_MS : POLL_IDLE_MS);
    return () => { alive = false; clearInterval(t); };
  }, [inVk, launchParams, open]);

  // Список диалогов кормит и строку-весточку, и счётчик на кнопке чата, поэтому
  // опрашивается здесь, а не в MailPanel: два запроса одних и тех же данных
  // удваивают нагрузку на экран, который висит открытым по полчаса.
  useEffect(() => {
    if (!inVk && !launchParams) return undefined;
    let alive = true;
    const load = async () => {
      const list = await apiRef.current.dmThreads();
      if (alive && list) setThreads(list);
    };
    void load();
    const fast = open && tab === "dm" && !peer;
    const t = setInterval(() => void load(), fast ? POLL_OPEN_MS : POLL_IDLE_MS);
    return () => { alive = false; clearInterval(t); };
  }, [inVk, launchParams, open, tab, peer]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [msgs, open, tab]);

  // Уведомление об ошибке само исчезает: раньше «Лимит исчерпан» висело до
  // закрытия панели, даже если следующее сообщение уже ушло.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc сначала закрывает открытый диалог и только потом всю панель: иначе
      // из переписки игрока выбрасывало сразу в бой одним нажатием.
      if (tab === "dm" && peer) setPeer(null);
      else setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, tab, peer]);

  /** Открыть диалог: lastTs known ⇒ его весточка больше не нужна в ленте. */
  const openPeer = (next: MailPeer | null, lastTs?: number) => {
    if (next && lastTs) dmSeen.current.set(next.id, lastTs);
    setNotice(null);
    setPeer(next);
    if (next) setTab("dm");
  };

  // «Написать» из карточки игрока: карточка висит над всеми экранами, а личная
  // переписка живёт здесь. nonce нужен, чтобы повторный клик по тому же игроку
  // открыл диалог снова, а не совпал с прошлым запросом.
  const dmReq = useDmRequest();
  useEffect(() => {
    if (!dmReq) return;
    openPeer({ id: dmReq.id, name: dmReq.name });
    setOpen(true);
  }, [dmReq?.nonce]);

  if (!inVk && !launchParams) return null;

  const openPanel = () => {
    setOpen(true);
    setUnread(0);
    setNotice(null);
    stickRef.current = true;
    seenTs.current = msgsRef.current.reduce((acc, m) => Math.max(acc, m.ts), seenTs.current);
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setNotice(null);
    const res = await apiRef.current.sendChatMessage(text);
    if (res.ok && res.msg) {
      applyList([...msgsRef.current, res.msg]);
      seenTs.current = Math.max(seenTs.current, res.msg.ts);
      stickRef.current = true;
      setInput("");
    } else if (res.error === "banned") {
      if (res.bannedUntil == null) setNotice("Вы забанены в чате. Причина: нарушение правил.");
      else {
        const mins = Math.ceil((res.bannedUntil - Date.now()) / 60000);
        setNotice(`Вы забанены в чате ещё на ${mins > 60 ? Math.floor(mins / 60) + " ч" : mins + " мин"}.`);
      }
    } else if (res.error === "too_fast") {
      setNotice("Слишком часто! Подожди пару секунд.");
    } else if (res.error === "hourly_limit") {
      setNotice("Лимит сообщений на час исчерпан.");
    } else if (res.error === "empty") {
      setNotice("Пустое сообщение.");
    } else if (res.error === "links") {
      setNotice("Ссылки в чате запрещены.");
    } else {
      setNotice("Не удалось отправить. Проверь соединение.");
    }
    setSending(false);
  };

  const remove = async (id: number) => {
    if (await apiRef.current.deleteChatMessage(id)) applyList(msgsRef.current.filter(m => m.id !== id));
  };

  const report = async (id: number) => {
    if (reported.has(id)) return;
    setReported(prev => new Set(prev).add(id));
    const res = await apiRef.current.reportMessage("chat", id);
    setNotice(res.ok ? "Жалоба отправлена — разберём в течение 48 часов." : "Не удалось отправить жалобу.");
  };

  const rows = feedRows(msgs, threads, dmSeen.current);

  return (
    <>
      <button onClick={open ? () => setOpen(false) : openPanel}
        className="fixed z-40 bottom-24 right-4 w-12 h-12 rounded-full panel grid place-items-center text-xl shadow-xl"
        style={{ color: "#3fd0b6" }} title={open ? "Закрыть чат (Esc)" : "Чат и личная переписка"}>
        {open ? "✕" : "💬"}
        {unread + dmUnread > 0 && (
          <span className="absolute -top-1 -right-1 bg-ember text-white text-[10px] w-5 h-5 rounded-full grid place-items-center font-bold shadow">
            {unread + dmUnread > 9 ? "9+" : unread + dmUnread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed z-50 bottom-44 right-3 w-[19rem] max-w-[92vw] h-[26rem] max-h-[70vh] panel flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-line/60">
            <span className="flex items-center gap-1 min-w-0">
              {([["chat", "Общий"], ["dm", peer ? peer.name : "Личное"]] as const).map(([key, label]) => (
                <button key={key} onClick={() => { setTab(key); setNotice(null); }}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-display truncate max-w-[7rem] ${
                    tab === key ? "bg-arc/15 text-arc" : "text-dim hover:text-fog"}`}>
                  {label}
                  {key === "dm" && dmUnread > 0 && <span className="ml-1 text-[9px] text-ember">{dmUnread}</span>}
                </button>
              ))}
            </span>
            <span className="text-[9px] text-dim shrink-0">
              {tab === "dm" ? "только вдвоём" : stale ? "нет обновлений" : "реальные игроки"}
            </span>
            <button onClick={() => setOpen(false)} className="text-[13px] text-dim hover:text-ember leading-none px-1" title="Закрыть">✕</button>
          </div>

          {tab === "dm" ? (
            <MailPanel threads={threads} peer={peer} onPeer={openPeer} />
          ) : (
            <>
              {netDown && (
                <div className="px-3 py-1.5 text-[10px] text-ember bg-ember/10 border-b border-ember/20 text-center">
                  ⚠️ Нет соединения с сервером — сообщения могут не обновляться
                </div>
              )}

              <div
                ref={listRef}
                onScroll={e => {
                  const el = e.currentTarget;
                  stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
                }}
                className="flex-1 overflow-y-auto scroll-slim p-2.5 flex flex-col gap-2"
              >
                {rows.length === 0 && (
                  <div className="text-center text-[11px] text-dim/70 py-8">
                    {stale ? "Сообщения не загрузились." : "Пока тихо. Напиши первым!"}
                  </div>
                )}
                {rows.map(row => row.kind === "dm" ? (
                  <button key={`dm${row.t.peerId}`} onClick={() => openPeer({ id: row.t.peerId, name: row.t.name }, row.t.lastTs)}
                    className="flex items-center gap-1.5 rounded-lg border border-dashed border-gold/40 bg-gold/5 px-2.5 py-1.5 text-left">
                    <Icon n="chat" className="w-3.5 h-3.5 text-gold shrink-0" />
                    <span className="text-[11px] font-bold text-gold shrink-0">{row.t.name}</span>
                    <span className="flex-1 text-[10px] text-dim truncate">{row.t.lastText}</span>
                    <span className="text-[9px] text-gold/70 shrink-0">открыть ▸</span>
                  </button>
                ) : (
                  <MsgRow key={row.m.id} m={row.m} isAdmin={canModerate} reported={reported.has(row.m.id)}
                    onRemove={() => remove(row.m.id)} onReport={() => report(row.m.id)}
                    onUser={openPlayerCard} />
                ))}
              </div>

              <div className="border-t border-line/60 p-2 flex gap-1.5">
                <input
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  // Enter подтверждает вариант в русской раскладке — без проверки на
                  // композицию полунабранное сообщение улетало бы в чат.
                  onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) send(); }}
                  maxLength={200}
                  placeholder="Написать…"
                  className="flex-1 bg-black/30 border border-line/60 rounded-lg px-2.5 py-1.5 text-[12px] text-fog placeholder-dim focus:outline-none focus:border-arc/60"
                />
                <button onClick={send} disabled={!input.trim() || sending}
                  className="btn btn-arc px-3 py-1.5 text-[12px]">{sending ? "…" : "➤"}</button>
              </div>
              {notice && <div className="px-3 pb-1.5 text-[10px] text-ember">{notice}</div>}
              <div className="px-3 pb-1.5 text-[8px] text-dim/50">мат заменяется, ссылки запрещены, лимит 1 сообщ./2 сек · ⚑ — жалоба, разбираем за 48 ч</div>
            </>
          )}
        </div>
      )}
    </>
  );
}
