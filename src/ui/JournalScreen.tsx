import { useGame } from "../game/useGame";
import { JOURNAL, JOURNAL_BOOKS, journalModLabel, type JournalDef } from "../game/data";
import { fmt, getMetric } from "../game/logic";
import { Bar, Icon, SectionTitle } from "./bits";

function RecordRow({ def }: { def: JournalDef }) {
  const { s, d } = useGame();
  const claimed = (s.journal?.claimed || []).includes(def.id);
  const progress = getMetric(s, def.metric);
  const ready = progress >= def.target;
  const book = JOURNAL_BOOKS.find(b => b.book === def.book)!;
  return (
    <div className={`p-3 rounded-xl border ${claimed ? "border-line/40 bg-abyss/40" : ready ? "border-gold/50 bg-abyss/60" : "border-line/60 bg-abyss/60"}`}>
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <div className="text-[12px] font-display text-fog flex items-center gap-1.5">
            {claimed && <Icon n="check" className="w-3.5 h-3.5 text-gold" />}
            {def.title}
          </div>
          <div className="text-[10px] text-dim">{def.desc}</div>
        </div>
        {claimed
          ? <span className="text-[9px] text-gold shrink-0">ВЗЯТО</span>
          : <button disabled={!ready} onClick={() => d({ type: "JOURNAL_CLAIM", id: def.id })} className="btn btn-gold px-3 py-1.5 text-[11px] shrink-0 disabled:opacity-40">Забрать</button>}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Bar v={Math.min(progress, def.target)} max={def.target} color={claimed || ready ? book.color : "#3fd0b6"} h="h-1.5" className="flex-1" />
        <span className="text-[10px] text-dim tabular-nums">{fmt(Math.min(progress, def.target))}/{fmt(def.target)}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {Object.entries(def.mods || {}).map(([k, v]) => (
          <span key={k} className="text-[9px] px-1.5 py-0.5 rounded-md bg-arc/10 text-arc border border-arc/25">{journalModLabel(k, v as number)}</span>
        ))}
        {def.bonus && Object.entries(def.bonus).map(([k, v]) => (
          <span key={k} className="text-[9px] px-1.5 py-0.5 rounded-md bg-gold/10 text-gold border border-gold/25">{fmt(v as number)} {k}</span>
        ))}
      </div>
      <div className="text-[10px] text-dim/70 italic mt-1.5">«{def.flavor}»</div>
    </div>
  );
}

export function JournalScreen() {
  const { s } = useGame();
  const claimed = s.journal?.claimed || [];
  const totalMods = JOURNAL
    .filter(q => claimed.includes(q.id))
    .reduce((n, q) => n + Object.values(q.mods || {}).length, 0);

  return (
    <div className="space-y-4">
      <div className="panel p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[10px] text-dim uppercase tracking-wider">Летопись</div>
            <div className="text-2xl font-bold text-gold">{claimed.length} <span className="text-[12px] text-dim">из {JOURNAL.length}</span></div>
          </div>
          <div className="text-right text-[10px] text-dim leading-tight">
            {totalMods} вечных модов<br />
            они не сгорают при сбросе
          </div>
        </div>
        <div className="mt-2 text-[10px] text-dim">
          Шанс крита здесь складывается как «база × (1 + проценты увеличено)»: 10% с пушки и
          +100% в Летописи и Атласе дают 20%, а не 110%.
        </div>
      </div>

      {JOURNAL_BOOKS.map(b => {
        const recs = JOURNAL.filter(q => q.book === b.book);
        const done = recs.filter(q => claimed.includes(q.id)).length;
        return (
          <div key={b.book}>
            <SectionTitle right={<span className="text-[9px] text-dim">{done}/{recs.length}</span>}>
              <span style={{ color: b.color }}><Icon n="book" className="w-3.5 h-3.5" /></span>
              {b.name}
            </SectionTitle>
            <div className="grid grid-cols-1 gap-2">
              {recs.map(q => <RecordRow key={q.id} def={q} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
