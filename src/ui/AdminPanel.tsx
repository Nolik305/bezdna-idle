import { useEffect, useState } from "react";
import { useVk, type AdStats, type AdminAuditRow, type AdminPlayerRow, type AdminContent } from "../platform/vk";
import { SETS, ZONES, MOBS, AD_SLOTS, AD_DAILY_TOTAL, RARITY, SLOT_INFO, STAT_LABEL } from "../game/data";
import { fmt } from "../game/logic";
import { DEFAULT_BALANCE, type DropPoolEntry } from "../game/balanceConfig";
import type { BaseSlot, Rarity, StatKey } from "../game/types";
import { Icon, SectionTitle } from "./bits";
import { ModerationPanel } from "./ModerationPanel";
import { buildGrant } from "./adminGrant";

type Tab = "balance" | "ads" | "chat" | "players" | "content" | "journal";

/* ================= Баланс (настройки сервера и игры) ================= */
function BalanceTab({ onChanged }: { onChanged: () => void }) {
  const { adminGetBalance, adminSaveBalance } = useVk();
  const [cfg, setCfg] = useState<{ balance: Record<string, unknown>; dropPools: DropPoolEntry[] }>({ balance: {}, dropPools: [] });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void adminGetBalance().then(c => {
      const b = (c && typeof c.balance === "object" ? c.balance : {}) as Record<string, unknown>;
      const p = Array.isArray(c?.dropPools) ? c.dropPools as DropPoolEntry[] : [];
      setCfg({ balance: b, dropPools: p });
    });
  }, [adminGetBalance]);

  const balance = cfg.balance;
  const pools = cfg.dropPools;

  const setNum = (key: string, v: number) => setCfg(p => ({ ...p, balance: { ...p.balance, [key]: v } }));
  const setArr = (key: string, arr: number[]) => setCfg(p => ({ ...p, balance: { ...p.balance, [key]: arr } }));
  const setPool = (i: number, patch: Partial<DropPoolEntry>) =>
    setCfg(p => ({ ...p, dropPools: p.dropPools.map((e, j) => j === i ? { ...e, ...patch } : e) }));
  const addPool = () => setCfg(p => ({ ...p, dropPools: [...p.dropPools, { source: "global", contentId: "", chance: 10, ilvlDelta: 0 }] }));
  const removePool = (i: number) => setCfg(p => ({ ...p, dropPools: p.dropPools.filter((_, j) => j !== i) }));

  const save = async () => {
    const ok = await adminSaveBalance({ balance: cfg.balance, dropPools: cfg.dropPools });
    setMsg(ok ? { ok: true, text: "Сохранено ✓. Применится при следующем запуске игры." } : { ok: false, text: "Ошибка сохранения" });
    if (ok) onChanged();
  };

  const num = (key: string, def: number) => Number(balance[key] ?? def);
  const arr = (key: string, def: number[]) => (Array.isArray(balance[key]) ? balance[key] as number[] : def);

  const sourceOptions = [
    { value: "global", label: "Везде" },
    ...ZONES.map((z, i) => ({ value: `zone:${i}`, label: `Зона ${i + 1}: ${z.name}` })),
    ...[...new Set(ZONES.flatMap(z => z.mobs))].map(k => ({ value: `enemy:${k}`, label: `Враг: ${MOBS[k]?.n ?? k}` })),
    ...[...new Set(ZONES.flatMap(z => [z.boss, z.bossAlt]))].filter(Boolean).map(k => ({ value: `boss:${k}`, label: `Босс: ${MOBS[k!]?.n ?? k}` })),
  ];
  const contentOptions = SETS.map(s => ({ value: s.id, label: `Сет: ${s.name}` }));
  const srcLabel = (v: string) => sourceOptions.find(o => o.value === v)?.label ?? v;
  const cLabel = (v: string) => contentOptions.find(o => o.value === v)?.label ?? v;

  const numFields: { key: string; label: string; def: number; step?: number }[] = [
    { key: "dropBaseChance", label: "Дроп с обычного врага (0..1)", def: DEFAULT_BALANCE.dropBaseChance, step: 0.01 },
    { key: "bossDropChance", label: "Дроп с босса (0..1)", def: DEFAULT_BALANCE.bossDropChance, step: 0.01 },
    { key: "bossExtraChance", label: "Второй дроп с босса (0..1)", def: DEFAULT_BALANCE.bossExtraChance, step: 0.01 },
    { key: "potionChance", label: "Шанс зелья (0..1)", def: DEFAULT_BALANCE.potionChance, step: 0.01 },
    { key: "ilvlZoneMult", label: "ilvl = зона ×", def: DEFAULT_BALANCE.ilvlZoneMult },
    { key: "ilvlWaveAdd", label: "+ волна ×", def: DEFAULT_BALANCE.ilvlWaveAdd },
    { key: "ilvlBossBonus", label: "+ бонус босса", def: DEFAULT_BALANCE.ilvlBossBonus },
    { key: "statRollMin", label: "Разброс стата: мин", def: DEFAULT_BALANCE.statRollMin, step: 0.01 },
    { key: "statRollMax", label: "Разброс стата: макс", def: DEFAULT_BALANCE.statRollMax, step: 0.01 },
    { key: "enemyHpPow", label: "Рост HP врагов × за волну (первые 10)", def: DEFAULT_BALANCE.enemyHpPow, step: 0.001 },
    { key: "enemyHpZoneStep", label: "Рост HP врагов × за зону", def: DEFAULT_BALANCE.enemyHpZoneStep, step: 0.05 },
    { key: "enemyDmgPow", label: "Рост урона врага × за волну (первые 10)", def: DEFAULT_BALANCE.enemyDmgPow, step: 0.001 },
    { key: "enemyDmgZoneStep", label: "Рост урона врага × за зону", def: DEFAULT_BALANCE.enemyDmgZoneStep, step: 0.05 },
    { key: "enemyHpBase", label: "База HP врага", def: DEFAULT_BALANCE.enemyHpBase },
    { key: "enemyHpPerZone", label: "HP врага: + за зону", def: DEFAULT_BALANCE.enemyHpPerZone },
    { key: "enemyDmgBase", label: "База урона врага", def: DEFAULT_BALANCE.enemyDmgBase },
    { key: "enemyDmgPerZone", label: "Урон врага: + за зону", def: DEFAULT_BALANCE.enemyDmgPerZone },
    { key: "bossHpMult", label: "Босс: HP ×", def: DEFAULT_BALANCE.bossHpMult, step: 0.1 },
    { key: "bossDmgMult", label: "Босс: урон ×", def: DEFAULT_BALANCE.bossDmgMult, step: 0.1 },
  ];
  const arrFields: { key: string; label: string; len: number; def: number[] }[] = [
    { key: "rarityWeights", label: "Веса редкости (обычный…Бездна)", len: 6, def: DEFAULT_BALANCE.rarityWeights },
    { key: "rarityLuckScale", label: "Множитель удачи на редкость (−1…2)", len: 6, def: DEFAULT_BALANCE.rarityLuckScale },
    { key: "rarityMult", label: "Множители редкости (0..5)", len: 6, def: DEFAULT_BALANCE.rarityMult },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-2">
        <SectionTitle icon="map">ПУЛЫ ДРОПА · где и с каким %</SectionTitle>
        <div className="text-[10px] text-dim leading-relaxed">
          Каждая запись: сет падает с указанного источника со своим шансом. Приоритет: враг/босс → зона → везде. До 1 предмета из пула за убийство, сверх обычного дропа. ilvl± — сдвиг уровня вещи.
        </div>
        {pools.length === 0 && <div className="text-[11px] text-dim text-center py-2">Пулов нет — дроп как обычно.</div>}
        {pools.map((p, i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-lg border border-line/60 bg-panel2/50 px-2.5 py-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-dim w-14">источник</span>
              <select value={p.source} onChange={e => setPool(i, { source: e.target.value })} className="admin-select flex-1">
                {sourceOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <select value={p.contentId} onChange={e => setPool(i, { contentId: e.target.value })} className="admin-select flex-1">
                <option value="">— выбери сет —</option>
                {contentOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <span className="text-[10px] text-dim">%</span>
              <input type="number" min={0} max={100} value={p.chance} onChange={e => setPool(i, { chance: Math.max(0, Math.min(100, Number(e.target.value))) })} className="admin-input w-16 text-center" />
              <span className="text-[10px] text-dim">ilvl±</span>
              <input type="number" value={p.ilvlDelta} onChange={e => setPool(i, { ilvlDelta: Number(e.target.value) })} className="admin-input w-14 text-center" />
              <button onClick={() => removePool(i)} className="btn btn-dark px-2 py-1 text-[12px]">✕</button>
            </div>
          </div>
        ))}
        <button onClick={addPool} className="btn btn-dark w-full py-2 text-[11px]">+ ДОБАВИТЬ ПУЛ</button>
        <div className="text-[10px] text-dim">Назначено: {pools.map(p => `${srcLabel(p.source)}→${cLabel(p.contentId) || "?"} ${p.chance}%`).join(" · ") || "—"}</div>
      </div>

      <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-2">
        <SectionTitle icon="scale">ЧИСЛА ГЕНЕРАЦИИ</SectionTitle>
        <div className="text-[10px] text-dim">Пустые/нестандартные поля не отправляются — клиент использует дефолты.</div>
        {numFields.map(f => (
          <div key={f.key} className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">{f.label}</span>
            <input type="number" step={f.step ?? 1} value={num(f.key, f.def)} onChange={e => setNum(f.key, Number(e.target.value))} className="admin-input w-24 text-right" />
          </div>
        ))}
        {arrFields.map(f => (
          <div key={f.key} className="flex flex-col gap-1">
            <span className="text-[11px] text-fog">{f.label}</span>
            <div className="flex gap-1.5 flex-wrap">
              {arr(f.key, f.def).map((v, i) => (
                <input key={i} type="number" step="0.01" value={v} onChange={e => { const a = [...arr(f.key, f.def)]; a[i] = Number(e.target.value); setArr(f.key, a); }} className="admin-input w-14 text-center" />
              ))}
            </div>
          </div>
        ))}
        <div className="text-[10px] text-dim leading-relaxed">
          Порядок значений во всех трёх шкалах одинаковый: обычный, необычный, редкий, эпический, легендарный, Бездна. Шкалы должны быть шестимерными — массив другой длины сервер сохранит, а клиент молча вернётся к дефолту.
        </div>
      </div>

      {msg && <div className={`text-[11px] ${msg.ok ? "text-mana" : "text-red-400"}`}>{msg.text}</div>}
      <button onClick={save} className="btn btn-gold w-full py-2.5 text-[12px]">СОХРАНИТЬ БАЛАНС</button>
    </div>
  );
}

/* ================= Реклама (счётчик наград за просмотр) ================= */
function AdsTab() {
  const { adminAdsStats } = useVk();
  const [stats, setStats] = useState<AdStats | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => void adminAdsStats().then(s => { setStats(s); setFailed(!s); });
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [adminAdsStats]); // eslint-disable-line react-hooks/exhaustive-deps

  const days = stats?.days ?? [];
  const byDay = new Map<string, number>();
  for (const d of days) byDay.set(d.day, (byDay.get(d.day) || 0) + d.claims);
  const maxDay = Math.max(1, ...[...byDay.values()]);

  return (
    <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-3">
      <SectionTitle icon="coin" right={<span className="text-[10px] text-dim">авто-обновление 15с</span>}>РЕКЛАМА · ВЫДАЧИ</SectionTitle>
      {failed && <div className="text-[11px] text-red-400">Сервер не ответил. Счётчик считается по таблице `reward_events`.</div>}
      {!stats && !failed && <div className="text-[11px] text-dim text-center py-3">Загрузка…</div>}
      {!!stats && (
        <>
          <div className="flex items-center gap-2">
            <div className="flex-1 rounded-lg border border-line/60 bg-panel2/50 px-2.5 py-2 text-center">
              <div className="font-display text-lg text-gold tabular-nums">{stats.last24.claims}</div>
              <div className="text-[9px] text-dim">выдач за 24 ч</div>
            </div>
            <div className="flex-1 rounded-lg border border-line/60 bg-panel2/50 px-2.5 py-2 text-center">
              <div className="font-display text-lg text-fog tabular-nums">{stats.last24.players}</div>
              <div className="text-[9px] text-dim">игроков за 24 ч</div>
            </div>
            <div className="flex-1 rounded-lg border border-line/60 bg-panel2/50 px-2.5 py-2 text-center">
              <div className="font-display text-lg text-fog tabular-nums">{stats.kinds.length}</div>
              <div className="text-[9px] text-dim">слотов всего</div>
            </div>
          </div>

          <div className="text-[10px] text-dim leading-relaxed">
            VK не отдаёт серверного подтверждения показа, поэтому здесь ровно то, что игра реально выдала. Показы, fill-rate и деньги — в кабинете рекламы. Белый список слотов на сервере есть, так что награду вне списка выдать нельзя: {Object.keys(AD_SLOTS).join(", ")}, всего {AD_DAILY_TOTAL} выдач на игрока в сутки.
          </div>

          {stats.kinds.length === 0 && <div className="text-[11px] text-dim text-center py-2">Выдач ещё не было.</div>}
          {stats.kinds.map(k => (
            <div key={k.kind} className="flex items-center gap-2 rounded-lg border border-line/60 bg-panel2/40 px-2.5 py-1.5 text-[11px]">
              <span className="flex-1 min-w-0 truncate text-fog">{AD_SLOTS[k.kind]?.label || k.kind}</span>
              <span className="text-gold tabular-nums">{k.claims}×</span>
              <span className="text-dim tabular-nums">{k.players} игр.</span>
              {k.gold > 0 && <span className="text-dim tabular-nums">{fmt(k.gold)}з</span>}
              {k.xp > 0 && <span className="text-dim tabular-nums">{fmt(k.xp)}оп</span>}
              {k.potions > 0 && <span className="text-arc tabular-nums">{k.potions}зель</span>}
              {k.shards > 0 && <span className="text-mana tabular-nums">{k.shards}оск</span>}
              <span className="text-[9px] text-dim tabular-nums w-24 text-right">{k.last}</span>
            </div>
          ))}

          {byDay.size > 0 && (
            <div className="flex flex-col gap-1">
              {[...byDay.entries()].map(([day, n]) => (
                <div key={day} className="flex items-center gap-2 text-[10px]">
                  <span className="w-10 text-dim tabular-nums">{day}</span>
                  <div className="flex-1 h-2 rounded bg-panel2/60 overflow-hidden">
                    <div className="h-full bg-gold/70" style={{ width: `${Math.round((n / maxDay) * 100)}%` }} />
                  </div>
                  <span className="w-8 text-right text-fog tabular-nums">{n}</span>
                </div>
              ))}
              <div className="text-[9px] text-dim">Сутки в UTC (серверное время), последние 14 дней.</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ================= Игроки: поиск, выдача, отзыв сессий ================= */
const BASES: BaseSlot[] = ["weapon", "helm", "amulet", "armor", "gloves", "boots", "ring"];
const STAT_KEYS = Object.keys(STAT_LABEL) as StatKey[];
const playerName = (p: AdminPlayerRow) => [p.first_name, p.last_name].filter(Boolean).join(" ") || `Игрок ${p.vk_user_id}`;

/**
 * Выдача через форму, а не через голый JSON: предмет в inbox обязан нести uid,
 * иначе клиент посчитает его наградой валютой и просто начислит gold/gems.
 * Собирать этот объект руками — способ молча выдать игроку ноль.
 */
function GrantForm({ player, onClose }: { player: AdminPlayerRow; onClose: () => void }) {
  const { adminGrantItem } = useVk();
  const [mode, setMode] = useState<"currency" | "item">("currency");
  const [gold, setGold] = useState(10000);
  const [gems, setGems] = useState(10);
  const [base, setBase] = useState<BaseSlot>("weapon");
  const [rarity, setRarity] = useState<Rarity>(3);
  const [ilvl, setIlvl] = useState(40);
  const [sell, setSell] = useState(180);
  const [name, setName] = useState("");
  const [stats, setStats] = useState<{ key: StatKey; value: number }[]>([{ key: "dmg", value: 25 }]);
  const [nextStat, setNextStat] = useState<StatKey>("dmgPct");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const addStat = () => {
    if (stats.some(s => s.key === nextStat)) return;
    setStats(p => [...p, { key: nextStat, value: 5 }]);
  };

  const send = async () => {
    setBusy(true);
    const payload = buildGrant(player.vk_user_id, mode === "currency"
      ? { mode: "currency", gold, gems }
      : { mode: "item", base, rarity, ilvl, sell, name, stats });
    const ok = await adminGrantItem(payload.vk_user_id, payload.item);
    setBusy(false);
    if (!ok) { setMsg({ ok: false, text: "Сервер отклонил выдачу — предмет не отправлен." }); return; }
    // Форма не закрывается сама: вместе с компонентом исчезло бы подтверждение, и
    // выдача выглядела как «ничего не произошло». Кнопка ниже блокируется по
    // msg.ok, чтобы повторный тап не положил игроку второй предмет.
    setMsg({ ok: true, text: `Выдано: ${playerName(player)}. Лежит в письмах, заберётся при следующем заходе в игру.` });
  };

  return (
    <div className="rounded-xl border border-gold/40 bg-gold/5 p-3 flex flex-col gap-2">
      <div className="text-[11px] text-gold">Кому: {playerName(player)} · id {player.vk_user_id}</div>
      <div className="flex gap-1.5">
        <button onClick={() => setMode("currency")} className={`btn flex-1 py-1.5 text-[11px] ${mode === "currency" ? "btn-gold" : "btn-dark"}`}>Валюта</button>
        <button onClick={() => setMode("item")} className={`btn flex-1 py-1.5 text-[11px] ${mode === "item" ? "btn-gold" : "btn-dark"}`}>Предмет</button>
      </div>

      {mode === "currency" ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">Золото</span>
            <input type="number" min={0} value={gold} onChange={e => setGold(Number(e.target.value))} className="admin-input w-28 text-right" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">Кристаллы</span>
            <input type="number" min={0} value={gems} onChange={e => setGems(Number(e.target.value))} className="admin-input w-28 text-right" />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">Слот</span>
            <select value={base} onChange={e => setBase(e.target.value as BaseSlot)} className="admin-select w-28">
              {BASES.map(b => <option key={b} value={b}>{SLOT_INFO[b].n}</option>)}
            </select>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">Редкость</span>
            <select value={rarity} onChange={e => setRarity(Number(e.target.value) as Rarity)} className="admin-select w-28">
              {RARITY.map((r, i) => <option key={i} value={i}>{r.name}</option>)}
            </select>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">Мощь (ilvl)</span>
            <input type="number" min={1} value={ilvl} onChange={e => setIlvl(Number(e.target.value))} className="admin-input w-28 text-right" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">Цена продажи</span>
            <input type="number" min={1} value={sell} onChange={e => setSell(Number(e.target.value))} className="admin-input w-28 text-right" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-fog">Название</span>
            <input value={name} onChange={e => setName(e.target.value)} placeholder={SLOT_INFO[base].n} className="admin-input flex-1" />
          </div>
          <div className="text-[10px] text-dim">Статы (пустые не отправляются)</div>
          {stats.map((s, i) => (
            <div key={s.key} className="flex items-center gap-1.5">
              <span className="text-[11px] text-fog flex-1 min-w-0 truncate">{STAT_LABEL[s.key]}</span>
              <input type="number" value={s.value} onChange={e => setStats(p => p.map((x, j) => j === i ? { ...x, value: Number(e.target.value) } : x))} className="admin-input w-20 text-right" />
              <button onClick={() => setStats(p => p.filter((_, j) => j !== i))} className="btn btn-dark px-2 py-1 text-[12px]">✕</button>
            </div>
          ))}
          <div className="flex items-center gap-1.5">
            <select value={nextStat} onChange={e => setNextStat(e.target.value as StatKey)} className="admin-select flex-1">
              {STAT_KEYS.map(k => <option key={k} value={k}>{STAT_LABEL[k]}</option>)}
            </select>
            <button onClick={addStat} disabled={stats.some(s => s.key === nextStat)} className="btn btn-dark px-2 py-1 text-[12px] disabled:opacity-40">+ стат</button>
          </div>
        </div>
      )}

      {msg && <div className={`text-[11px] ${msg.ok ? "text-mana" : "text-red-400"}`}>{msg.text}</div>}
      <div className="flex gap-1.5">
        <button onClick={send} disabled={busy || msg?.ok} className="btn btn-gold flex-1 py-2 text-[11px] disabled:opacity-40">
          {busy ? "Отправляю…" : msg?.ok ? "ВЫДАНО ✓" : "ВЫДАТЬ"}
        </button>
        <button onClick={onClose} disabled={busy} className="btn btn-dark px-3 py-2 text-[11px] disabled:opacity-40">Закрыть</button>
      </div>
    </div>
  );
}

function PlayersTab() {
  const { adminPlayers, adminRevokeSessions } = useVk();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminPlayerRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState<AdminPlayerRow | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const search = async () => {
    if (q.trim().length < 2) { setRows([]); setFailed(false); return; }
    setBusy(true);
    const found = await adminPlayers(q);
    setBusy(false);
    setRows(found);
    setFailed(found === null);
  };

  const revoke = async (row: AdminPlayerRow) => {
    setBusy(true);
    const ok = await adminRevokeSessions(row.vk_user_id);
    setBusy(false);
    setConfirmRevoke(null);
    setMsg(ok ? `Сессии игрока ${row.vk_user_id} отозваны.` : "Не удалось отозвать сессии.");
  };

  return (
    <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-2">
      <SectionTitle icon="users">ИГРОКИ · поиск, выдача, сессии</SectionTitle>
      <div className="flex gap-1.5">
        <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void search(); }}
          placeholder="Имя или VK ID, от 2 символов" className="admin-input flex-1" />
        <button onClick={() => void search()} disabled={busy} className="btn btn-dark px-3 py-2 text-[11px] disabled:opacity-40">Найти</button>
      </div>
      <div className="text-[10px] text-dim">Сервер отдаёт не больше 10 совпадений и ищет по подстроке имени либо по точному VK ID, если введено число.</div>

      {failed && <div className="text-[11px] text-red-400">Поиск не удался: сервер не ответил. Пустой список здесь означал бы «не найдено», поэтому ошибка показана отдельно — повторите запрос.</div>}
      {!failed && rows === null && <div className="text-[11px] text-dim text-center py-3">Пока никого не искали.</div>}
      {!failed && rows?.length === 0 && <div className="text-[11px] text-dim text-center py-2">Никого не нашли.</div>}

      {rows?.map(p => (
        <div key={p.vk_user_id} className="rounded-lg border border-line/60 bg-panel2/50 px-2.5 py-2 flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            {p.avatar_url
              ? <img src={p.avatar_url} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
              : <Icon n="user" className="w-8 h-8 text-dim shrink-0 p-1.5" />}
            <div className="flex-1 min-w-0">
              <div className="text-[12px] text-fog truncate">{playerName(p)}</div>
              <div className="text-[10px] text-dim tabular-nums">id {p.vk_user_id} · ранг {p.mmr} · {p.wins}п / {p.losses}л</div>
            </div>
          </div>
          <div className="flex gap-1.5">
            <button onClick={() => setGrant(p)} disabled={busy} className="btn btn-dark flex-1 py-1.5 text-[11px] disabled:opacity-40">Выдать</button>
            {confirmRevoke === p.vk_user_id ? (
              <button onClick={() => void revoke(p)} disabled={busy} className="btn btn-dark flex-1 py-1.5 text-[11px] text-red-400 disabled:opacity-40">Точно отозвать</button>
            ) : (
              <button onClick={() => setConfirmRevoke(p.vk_user_id)} disabled={busy} className="btn btn-dark flex-1 py-1.5 text-[11px] disabled:opacity-40">Сбросить сессии</button>
            )}
          </div>
        </div>
      ))}

      {grant && <GrantForm player={grant} onClose={() => setGrant(null)} />}
      {msg && <div className="text-[11px] text-dim">{msg}</div>}
      <div className="text-[10px] text-dim leading-relaxed">
        Сброс сессий выкидывает игрока из текущей сессии: пока REQUIRE_SESSION_TOKEN выключен, старый бандл вернётся по подписи VK и получит новый токен сам. Выдача пишет в журнал как grant.item с телом предмета.
      </div>
    </div>
  );
}

/* ================= Кастомный контент ================= */
const ITEM_TEMPLATE = `{
  "base": "weapon",
  "rarity": 3,
  "ilvl": 40,
  "sell": 180,
  "stats": { "dmg": 25, "crit": 4 }
}`;
const SET_TEMPLATE = `{
  "tier": 3,
  "color": "#f0b429",
  "icon": "spark",
  "pieces": ["weapon", "helm"],
  "bias": ["dmgPct"],
  "bonuses": [{ "need": 2, "mods": { "dmgPct": 6 } }]
}`;

type Draft = { id: string; kind: "item" | "set"; name: string; data: string; drop_chance: number; enabled: boolean };

function ContentTab() {
  const { adminContentList, adminContentSave, adminContentDelete } = useVk();
  const [items, setItems] = useState<AdminContent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const load = async () => {
    const found = await adminContentList();
    setItems(found);
    setFailed(found === null);
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) { setMsg({ ok: false, text: "Без названия запись не сохранится." }); return; }
    let data: unknown;
    try { data = JSON.parse(draft.data); } catch {
      setMsg({ ok: false, text: "Поле «данные» — невалидный JSON. Правка не отправлена, запись не изменена." });
      return;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      setMsg({ ok: false, text: "«Данные» должны быть объектом JSON, например {\"base\": \"weapon\"}." });
      return;
    }
    setBusy(true);
    const ok = await adminContentSave({
      id: draft.id, kind: draft.kind, name: draft.name.trim(),
      data: data as Record<string, unknown>, drop_chance: draft.drop_chance, enabled: draft.enabled,
    });
    setBusy(false);
    setMsg(ok
      ? { ok: true, text: "Сохранено. Кастомный контент подгружается при запуске игры, так что игроки увидят его после перезагрузки." }
      : { ok: false, text: "Сервер отклонил запись (лимит 16 КБ на данные, id до 40 символов, название до 60)." });
    if (ok) { setDraft(null); void load(); }
  };

  const remove = async (id: string) => {
    setBusy(true);
    const ok = await adminContentDelete(id);
    setBusy(false);
    setConfirmDel(null);
    setMsg(ok ? { ok: true, text: "Удалено." } : { ok: false, text: "Не удалось удалить." });
    if (ok) void load();
  };

  return (
    <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-2">
      <SectionTitle icon="chest" right={<button onClick={() => setDraft({ id: "", kind: "item", name: "", data: ITEM_TEMPLATE, drop_chance: 5, enabled: true })} className="btn btn-dark px-2 py-1 text-[11px]">+ новая</button>}>
        КАСТОМНЫЙ КОНТЕНТ
      </SectionTitle>
      <div className="text-[10px] text-dim leading-relaxed">
        Записи уезжают в таблицу custom_content и подхватываются клиентами при запуске: предмет падает из пула дропа с указанным шансом, сет собирается из полей pieces/bonuses. Выключение (enabled) убирает запись из игры, не удаляя её.
      </div>

      {msg && <div className={`text-[11px] ${msg.ok ? "text-mana" : "text-red-400"}`}>{msg.text}</div>}
      {failed && <div className="text-[11px] text-red-400">Сервер не ответил — список не загружен. Это не «контента нет».</div>}
      {!failed && items === null && <div className="text-[11px] text-dim text-center py-3">Загрузка…</div>}
      {!failed && items?.length === 0 && <div className="text-[11px] text-dim text-center py-2">Записей нет.</div>}

      {items?.map(c => (
        <div key={c.id} className={`rounded-lg border px-2.5 py-2 flex flex-col gap-1.5 ${c.enabled ? "border-line/60 bg-panel2/50" : "border-line/30 bg-panel2/20"}`}>
          <div className="flex items-center gap-2">
            <span className={`text-[9px] px-1.5 py-0.5 rounded ${c.kind === "set" ? "text-arc bg-arc/10" : "text-gold bg-gold/10"}`}>{c.kind === "set" ? "СЕТ" : "ПРЕДМЕТ"}</span>
            <span className="text-[12px] text-fog flex-1 min-w-0 truncate">{c.name}</span>
            <span className="text-[10px] text-dim tabular-nums">{c.drop_chance}%</span>
            {!c.enabled && <span className="text-[9px] text-red-400">выключен</span>}
          </div>
          <div className="text-[9px] text-dim truncate">id {c.id}{c.updated_at ? ` · обновлено ${new Date(c.updated_at).toLocaleString("ru-RU")}` : ""}</div>
          <div className="flex gap-1.5">
            <button onClick={() => setDraft({ id: c.id, kind: c.kind, name: c.name, data: JSON.stringify(c.data, null, 2), drop_chance: c.drop_chance, enabled: c.enabled })} disabled={busy}
              className="btn btn-dark flex-1 py-1.5 text-[11px] disabled:opacity-40">Изменить</button>
            {confirmDel === c.id ? (
              <button onClick={() => void remove(c.id)} disabled={busy} className="btn btn-dark flex-1 py-1.5 text-[11px] text-red-400 disabled:opacity-40">Точно удалить</button>
            ) : (
              <button onClick={() => setConfirmDel(c.id)} disabled={busy} className="btn btn-dark px-3 py-1.5 text-[11px] disabled:opacity-40"><Icon n="trash" className="w-4 h-4" /></button>
            )}
          </div>
        </div>
      ))}

      {draft && (
        <div className="rounded-xl border border-gold/40 bg-gold/5 p-3 flex flex-col gap-2">
          <div className="text-[11px] text-gold">{draft.id ? `Правка: ${draft.id}` : "Новая запись (id сервер выдаст сам)"}</div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-fog w-20">тип</span>
            <select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as "item" | "set", data: e.target.value === "set" ? SET_TEMPLATE : ITEM_TEMPLATE })} className="admin-select flex-1">
              <option value="item">Предмет</option>
              <option value="set">Сет</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-fog w-20">название</span>
            <input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} className="admin-input flex-1" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-fog w-20">шанс, %</span>
            <input type="number" min={0} max={100} value={draft.drop_chance} onChange={e => setDraft({ ...draft, drop_chance: Math.max(0, Math.min(100, Number(e.target.value))) })} className="admin-input w-24 text-right" />
            <label className="flex items-center gap-1.5 text-[11px] text-fog ml-2">
              <input type="checkbox" checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })} />в игре
            </label>
          </div>
          <div className="text-[10px] text-dim">данные (JSON)</div>
          <textarea value={draft.data} onChange={e => setDraft({ ...draft, data: e.target.value })} rows={10} spellCheck={false}
            className="admin-input font-mono text-[11px] leading-relaxed w-full" />
          <div className="flex gap-1.5">
            <button onClick={() => void save()} disabled={busy} className="btn btn-gold flex-1 py-2 text-[11px] disabled:opacity-40">{busy ? "Сохраняю…" : "СОХРАНИТЬ"}</button>
            <button onClick={() => setDraft(null)} disabled={busy} className="btn btn-dark px-3 py-2 text-[11px] disabled:opacity-40">Отмена</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ================= Журнал действий ================= */
function JournalTab() {
  const { adminAudit } = useVk();
  const [limit, setLimit] = useState(100);
  const [rows, setRows] = useState<AdminAuditRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const load = async () => {
    const found = await adminAudit(limit);
    setRows(found);
    setFailed(found === null);
  };
  useEffect(() => { void load(); }, [limit]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="bg-abyss/60 border border-line/60 rounded-xl p-3 flex flex-col gap-2">
      <SectionTitle icon="scroll" right={
        <div className="flex items-center gap-1.5">
          <select value={limit} onChange={e => setLimit(Number(e.target.value))} className="admin-select text-[10px]">
            {[50, 100, 200, 500].map(n => <option key={n} value={n}>{n}</option>)}
          </select>
          <button onClick={() => void load()} className="btn btn-dark px-2 py-1 text-[11px]"><Icon n="refresh" className="w-4 h-4" /></button>
        </div>
      }>ЖУРНАЛ ДЕЙСТВИЙ</SectionTitle>
      <div className="text-[10px] text-dim leading-relaxed">
        Пишется сервером на каждый non-GET запрос к /api/admin/*: кто, куда и с какого IP. Выдача предмета и правка баланса дополнительно несут снимок тела — из него откатывают числа. Чтение (баланс, поиск) не пишется, иначе журнал утонул бы в запросах.
      </div>

      {failed && <div className="text-[11px] text-red-400">Журнал не загрузился: сервер не ответил или таблицы admin_audit ещё нет.</div>}
      {!failed && rows === null && <div className="text-[11px] text-dim text-center py-3">Загрузка…</div>}
      {!failed && rows?.length === 0 && <div className="text-[11px] text-dim text-center py-2">Журнал пуст.</div>}

      {rows?.map(r => (
        <div key={r.id} className="rounded-lg border border-line/60 bg-panel2/50 px-2.5 py-2 flex flex-col gap-1">
          <button onClick={() => setOpen(open === r.id ? null : r.id)} className="flex items-center gap-2 text-left">
            <Icon n={open === r.id ? "x" : "dots"} className="w-3.5 h-3.5 text-dim shrink-0" />
            <span className="text-[11px] text-fog flex-1 min-w-0 truncate font-mono">{r.action}</span>
            <span className="text-[9px] text-dim tabular-nums shrink-0">{new Date(r.created_at).toLocaleString("ru-RU")}</span>
          </button>
          {(r.target || r.ip) && (
            <div className="text-[10px] text-dim truncate">
              {r.target && <>цель: <span className="text-fog">{r.target}</span></>}
              {r.target && r.ip && " · "}
              {r.ip && <>ip: <span className="text-fog">{r.ip}</span></>}
              {" · админ "}
              <span className="text-fog tabular-nums">{r.admin_id}</span>
            </div>
          )}
          {open === r.id && r.detail !== null && r.detail !== undefined && (
            <pre className="text-[10px] text-fog bg-abyss/70 border border-line/40 rounded p-2 max-h-64 overflow-auto whitespace-pre-wrap break-all">
              {JSON.stringify(r.detail, null, 2)}
            </pre>
          )}
        </div>
      ))}
    </div>
  );
}

/* ================= Панель ================= */
export function AdminPanel() {
  const { isAdmin, user } = useVk();
  const [tab, setTab] = useState<Tab>("balance");
  const [refresh, setRefresh] = useState(0);
  const bump = () => setRefresh(x => x + 1);

  if (!isAdmin) {
    return (
      <div className="panel p-4 text-center">
        <Icon n="lock" className="w-6 h-6 mx-auto text-dim mb-2" />
        <div className="text-[12px] text-dim">Админ-панель доступна только владельцу.</div>
      </div>
    );
  }

  const tabs: { id: Tab; n: string; i: string }[] = [
    { id: "balance", n: "Баланс", i: "scale" },
    { id: "ads", n: "Реклама", i: "coin" },
    { id: "chat", n: "Чат", i: "chat" },
    { id: "players", n: "Игроки", i: "users" },
    { id: "content", n: "Контент", i: "chest" },
    { id: "journal", n: "Журнал", i: "scroll" },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="panel p-3">
        <SectionTitle icon="gear" right={<span className="text-[10px] text-dim">владелец: {user?.first_name}</span>}>АДМИН-ПАНЕЛЬ</SectionTitle>
      </div>
      <div className="grid grid-cols-3 gap-1.5 p-1.5 panel">
        {tabs.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`py-2 rounded-lg flex flex-col items-center gap-0.5 transition ${tab === t.id ? "bg-gold/15 text-gold border border-gold/40" : "text-dim border border-transparent"}`}>
            <Icon n={t.i} className="w-4.5 h-4.5" />
            <span className="text-[9px] font-display tracking-wide">{t.n}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {tab === "balance" && <BalanceTab key={`b-${refresh}`} onChanged={bump} />}
        {tab === "ads" && <AdsTab />}
        {tab === "chat" && <ModerationPanel showModerators />}
        {tab === "players" && <PlayersTab />}
        {tab === "content" && <ContentTab />}
        {tab === "journal" && <JournalTab />}
      </div>
    </div>
  );
}