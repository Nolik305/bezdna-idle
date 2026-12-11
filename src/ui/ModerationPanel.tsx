import { useEffect, useState } from "react";
import { useVk, type ChatBan, type ContentReport, type Moderator } from "../platform/vk";
import { Avatar, SectionTitle } from "./bits";
import { openPlayerCard } from "./playerCardBus";

const KIND_LABEL: Record<string, string> = {
  chat: "общий чат",
  guild: "чат гильдии",
  dm: "личная почта",
};

const when = (ts: number) => new Date(ts).toLocaleString("ru-RU");

/** Очередь жалоб: модератор видит все, кроме жалоб на модераторов и владельца. */
function ReportsBlock({ onBan }: { onBan: (vkId: number) => void }) {
  const { adminReports, adminResolveReport, adminDeleteChatMessage, adminDeleteGuildChatMessage, adminDeleteDmMessage } = useVk();
  const [reports, setReports] = useState<ContentReport[] | null>(null);
  const [busy, setBusy] = useState(false);

  // null — запрос не прошёл: очередь не показываем пустой, чтобы не выглядило,
  // будто жалоб нет, хотя они просто не догрузились.
  const load = () => void adminReports().then(list => {
    if (list) setReports(list.filter(r => !r.resolved));
  });
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [adminReports]); // eslint-disable-line react-hooks/exhaustive-deps

  const resolve = async (id: number) => {
    setBusy(true);
    if (await adminResolveReport(id)) setReports(prev => (prev ?? []).filter(r => r.id !== id));
    setBusy(false);
  };

  const removeAndResolve = async (r: ContentReport) => {
    if (!confirm("Удалить нарушение и закрыть жалобу?")) return;
    setBusy(true);
    // Через админ-роуты: модератор может не состоять в гильдии и не быть
    // участником диалога, а сообщение всё равно надо убрать.
    const gone = r.kind === "chat" ? await adminDeleteChatMessage(r.messageId)
      : r.kind === "guild" ? await adminDeleteGuildChatMessage(r.messageId)
      : await adminDeleteDmMessage(r.messageId);
    if (gone || await adminResolveReport(r.id)) setReports(prev => (prev ?? []).filter(x => x.id !== r.id));
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-2">
      <SectionTitle icon="flag" right={<span className="text-[10px] text-dim">авто-обновление 10с</span>}>ЖАЛОБЫ ИГРОКОВ</SectionTitle>
      <div className="text-[9px] text-dim -mt-1">По правилам VK нарушение убираем не позднее 48 часов после жалобы.</div>
      {reports === null && <div className="text-[11px] text-dim text-center py-2">Загрузка…</div>}
      {reports !== null && reports.length === 0 && <div className="text-[10px] text-dim text-center py-1">Открытых жалоб нет.</div>}
      {(reports ?? []).map(r => (
        <div key={r.id} className="rounded-lg border border-ember/40 bg-ember/5 px-2.5 py-2 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] uppercase text-dim">{KIND_LABEL[r.kind] ?? r.kind}</span>
            <button onClick={() => openPlayerCard(r.authorId, r.authorName)} title="Карточка игрока"
              className="text-fog font-bold hover:text-gold">{r.authorName || `id${r.authorId}`}</button>
            {r.authorIsModerator && <span className="text-[9px] text-arc">🛡 модератор</span>}
            <span className="text-[9px] text-dim">{when(r.createdAt)}</span>
            <span className="text-[9px] text-dim">· от id{r.reporterId}</span>
          </div>
          <div className="text-fog/90 break-words mt-1">«{r.content}»</div>
          {r.reason && <div className="text-[10px] text-dim mt-0.5">причина: {r.reason}</div>}
          <div className="flex items-center gap-1.5 mt-1.5">
            <button onClick={() => void removeAndResolve(r)} disabled={busy}
              className="btn btn-ember px-2 py-1 text-[10px]">Удалить</button>
            <button onClick={() => void resolve(r.id)} disabled={busy}
              className="btn btn-dark px-2 py-1 text-[10px]">Разобрался</button>
            <button onClick={() => onBan(r.authorId)} disabled={busy}
              className="text-ember text-[10px] px-1 ml-auto">⛔ забанить</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function BansBlock({ banId, setBanId }: { banId: string; setBanId: (v: string) => void }) {
  const { adminListBans, adminBanUser, adminUnbanUser } = useVk();
  const [bans, setBans] = useState<ChatBan[]>([]);
  const [history, setHistory] = useState(false);
  const [banDays, setBanDays] = useState(1);
  const [banReason, setBanReason] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const loadBans = () => { void adminListBans(history).then(setBans); };
  useEffect(() => { loadBans(); }, [adminListBans, history]); // eslint-disable-line react-hooks/exhaustive-deps

  const banUser = async () => {
    const target = Number(banId.trim());
    if (!Number.isInteger(target) || target <= 0) { setNote("Введи VK ID игрока"); return; }
    if (await adminBanUser(target, banDays, banReason)) {
      loadBans();
      setBanId("");
      setBanReason("");
      setNote(null);
    } else {
      setNote("Не удалось забанить: модераторов и владельца банить нельзя.");
    }
  };

  const unban = async (vk_user_id: number) => {
    if (!confirm("Разбанить этого игрока?")) return;
    if (await adminUnbanUser(vk_user_id)) { loadBans(); setNote(null); }
    else setNote("Не удалось разбанить.");
  };

  return (
    <div className="border-t border-line/60 pt-3 flex flex-col gap-2">
      <SectionTitle icon="lock" right={
        <button onClick={() => setHistory(v => !v)} className="text-[10px] text-arc px-1">
          {history ? "только активные" : "история"}
        </button>
      }>БАНЫ В ЧАТЕ</SectionTitle>
      <div className="flex gap-1.5">
        <input value={banId} onChange={e => setBanId(e.target.value)} placeholder="VK ID игрока" className="admin-input w-24" inputMode="numeric" />
        <input type="number" min={1} value={banDays} onChange={e => setBanDays(Math.max(1, Number(e.target.value)))} className="admin-input w-16 text-center" title="Дней бана" />
        <input value={banReason} onChange={e => setBanReason(e.target.value)} placeholder="Причина (опц.)" className="admin-input flex-1" maxLength={120} />
        <button onClick={() => void banUser()} className="btn btn-ember px-3 py-1.5 text-[11px]">Забанить</button>
      </div>
      <div className="text-[9px] text-dim -mt-1">days = дни (минимум 1). Для вечного бана введи 0. Бан закрывает и личную почту.</div>
      {note && <div className="text-[10px] text-ember">{note}</div>}
      {bans.length === 0 && <div className="text-[10px] text-dim text-center py-1">{history ? "Банов ещё не было." : "Активных банов нет."}</div>}
      {bans.map(b => (
        <div key={b.id} className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${b.active ? "border-line/60 bg-panel2/40" : "border-line/40 bg-panel2/20 opacity-70"}`}>
          <Avatar src={b.avatar_url} name={b.name} />
          <div className="flex-1 min-w-0">
            <div className="truncate">
              <button onClick={() => openPlayerCard(b.vk_user_id, b.name)} title="Карточка игрока"
                className="text-fog hover:text-gold">{b.name}</button>
              <span className="text-dim text-[9px]"> (id {b.vk_user_id})</span>
            </div>
            <div className="text-[9px] text-dim">
              {b.until == null ? "вечно" : `до ${when(b.until)}`}
              {!b.active && " · истёк"}
              {b.reason ? ` · ${b.reason}` : ""}
              {` · выдал id${b.admin_id}`}
            </div>
          </div>
          {b.active && <button onClick={() => void unban(b.vk_user_id)} className="btn btn-dark px-2 py-1 text-[10px]">Разбанить</button>}
        </div>
      ))}
    </div>
  );
}

/** Назначение модераторов — только владелец, без правки .env и рестарта. */
function ModeratorsBlock() {
  const { adminModerators, adminAddModerator, adminRemoveModerator } = useVk();
  const [mods, setMods] = useState<Moderator[]>([]);
  const [id, setId] = useState("");
  const [note, setNote] = useState<string | null>(null);

  const load = () => { void adminModerators().then(setMods); };
  useEffect(() => { load(); }, [adminModerators]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    const target = Number(id.trim());
    if (!Number.isInteger(target) || target <= 0) { setNote("Введи VK ID игрока"); return; }
    const res = await adminAddModerator(target);
    if (!res.ok) {
      setNote(res.error === "already_admin" ? "Это владелец — модератор ему не нужен." : "Не удалось назначить.");
      return;
    }
    setId("");
    setNote(null);
    load();
  };

  const remove = async (vkId: number) => {
    if (!confirm("Снять модератора?")) return;
    if (await adminRemoveModerator(vkId)) load();
  };

  return (
    <div className="border-t border-line/60 pt-3 flex flex-col gap-2">
      <SectionTitle icon="shield">МОДЕРАТОРЫ</SectionTitle>
      <div className="text-[9px] text-dim -mt-1">
        Модератор разбирает жалобы на обычных игроков, удаляет сообщения и выдаёт баны чата. Жалобы на модераторов и на владельца видит только владелец.
      </div>
      <div className="flex gap-1.5">
        <input value={id} onChange={e => setId(e.target.value)} placeholder="VK ID игрока" className="admin-input flex-1" inputMode="numeric" />
        <button onClick={() => void add()} className="btn btn-gold px-3 py-1.5 text-[11px]">Назначить</button>
      </div>
      {note && <div className="text-[10px] text-ember">{note}</div>}
      {mods.length === 0 && <div className="text-[10px] text-dim text-center py-1">Модераторов пока нет.</div>}
      {mods.map(m => (
        <div key={m.vk_user_id} className="flex items-center gap-2 rounded-lg border border-line/60 bg-panel2/40 px-2.5 py-1.5 text-[11px]">
          <Avatar src={m.avatar_url} name={m.name} />
          <div className="flex-1 min-w-0">
            <div className="truncate">
              <button onClick={() => openPlayerCard(Number(m.vk_user_id), m.name)} title="Карточка игрока"
                className="text-fog hover:text-gold">{m.name}</button>
              <span className="text-dim text-[9px]"> (id {m.vk_user_id})</span>
            </div>
            <div className="text-[9px] text-dim">с {when(m.created_at)}</div>
          </div>
          <button onClick={() => void remove(m.vk_user_id)} className="btn btn-dark px-2 py-1 text-[10px]">Снять</button>
        </div>
      ))}
    </div>
  );
}

/** Блок модерации: жалобы, баны чата и их история. Модераторов назначает владелец. */
export function ModerationPanel({ showModerators = false }: { showModerators?: boolean }) {
  const [banId, setBanId] = useState("");
  return (
    <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-3">
      <ReportsBlock onBan={vkId => setBanId(String(vkId))} />
      <BansBlock banId={banId} setBanId={setBanId} />
      {showModerators && <ModeratorsBlock />}
    </div>
  );
}
