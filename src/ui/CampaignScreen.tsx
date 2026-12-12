import { useGame } from "../game/useGame";
import {
  ABYSS_PASS_DAILY_CAP, ABYSS_ZONE, ACTS, CHAIN, CHAIN_ACT_STEPS, FEATURE_NAMES, MAX_HERO_LEVEL,
  RAID_MAX_TIER, RAID_POINTS, RAID_ZONE_CLEARS, ROMAN, ZONE_FULL_CLEARS, ZONES, abyssPassChance, raidMods,
} from "../game/data";
import type { ActDef } from "../game/data";
import {
  abyssNeedsPass, actClaimable, actCleared, campaignReach, chainQuest, chainStep, currentAct, featureUnlocked,
  fmt, passesToday, raidTier, raidZonesDone,
} from "../game/logic";
import { Icon, SectionTitle } from "./bits";

/** Награда акта одной строкой — без неё «сдать» выглядит котом в мешке. */
function rewardChips(act: ActDef): string[] {
  const out: string[] = [];
  const r = act.reward;
  if (r.gold) out.push(`${fmt(r.gold)} золота`);
  if (r.gems) out.push(`${r.gems} гемов`);
  if (r.shards) out.push(`${r.shards} осколков`);
  if (r.blood) out.push(`${r.blood} крови`);
  return out;
}

/** Границы шагов цепочки для акта: [начало, конец] в индексах CHAIN. */
function actChainSpan(act: ActDef): [number, number] {
  const from = CHAIN_ACT_STEPS[act.id - 1] ?? 0;
  const to = CHAIN_ACT_STEPS[act.id] ?? CHAIN.length;
  return [from, to];
}

function ZoneRow({ zone, onGo }: { zone: number; onGo: () => void }) {
  const { s, d } = useGame();
  const z = ZONES[zone];
  const open = zone < s.zones;
  const clears = Math.min(s.zoneClears?.[zone] || 0, ZONE_FULL_CLEARS);
  const boss = !!s.bossDone?.[zone];
  const done = boss && clears >= ZONE_FULL_CLEARS;
  // Бездна после зачистки маршрута продаётся проходкой, а не свободным спуском.
  const gated = zone === ABYSS_ZONE && abyssNeedsPass(s);
  const hasPass = (s.campaign?.passes ?? 0) > 0;
  if (!open) {
    return (
      <div className="flex items-center gap-2 text-[10px] text-dim py-1">
        <Icon n="lock" className="w-3 h-3 shrink-0" />
        <span className="truncate">{z.name}</span>
        <span className="ml-auto shrink-0">зона закрыта</span>
      </div>
    );
  }
  return (
    <button
      onClick={() => { d({ type: "SET_ZONE", zone }); onGo(); }}
      className="w-full text-left py-1"
    >
      <div className="flex items-center gap-2">
        <Icon n={done ? "check" : boss ? "skull" : "sword"} className={`w-3 h-3 shrink-0 ${done ? "text-arc" : "text-dim"}`} />
        <span className={`text-[11px] truncate ${done ? "text-arc" : "text-fog"}`}>{z.name}</span>
        {gated && (
          <Icon
            n="ticket"
            className={`w-3 h-3 shrink-0 ${hasPass ? "text-gold" : "text-dim/60"}`}
          />
        )}
        <span className="ml-auto text-[9px] text-dim shrink-0">
          {gated && !hasPass ? "нужна проходка · " : ""}{boss ? "" : "босс жив · "}{clears}/{ZONE_FULL_CLEARS}
        </span>
      </div>
      <div className="mt-1 h-1 rounded-full bg-line/60 overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.round((done ? 1 : clears / ZONE_FULL_CLEARS) * 100)}%`,
            background: done ? "#3fd0b6" : "#f0b429",
          }}
        />
      </div>
    </button>
  );
}

function ActCard({ act, onGo }: { act: ActDef; onGo: () => void }) {
  const { s, d } = useGame();
  const cleared = actCleared(s, act);
  const claimed = (s.campaign?.claimed || []).includes(act.id);
  const claimable = actClaimable(s, act);
  const reach = campaignReach(s);
  const [from, to] = actChainSpan(act);
  const stepsDone = Math.max(0, Math.min(chainStep(s), to) - from);
  const stepsTotal = to - from;
  // Акт «в пути» только один: предыдущие уже закрыты, следующий ещё нет.
  const next = !cleared && act.id === currentAct(s);
  const locked = act.id > reach + 1;
  return (
    <div className={`panel p-3 ${cleared ? "border-arc/40" : next ? "border-gold/40" : ""}`}>
      <div className="flex items-start gap-2">
        <div className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 border ${claimed ? "border-arc/50 bg-arc/10 text-arc" : cleared ? "border-gold/50 bg-gold/10 text-gold" : "border-line/60 text-dim"}`}>
          <Icon n={act.icon} className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-display text-fog leading-tight">
            Акт {ROMAN[act.id - 1] ?? act.id} · {act.name}
          </div>
          <div className="text-[10px] text-dim leading-tight mt-0.5">{act.flavor}</div>
        </div>
        {claimed && <span className="text-[9px] text-arc shrink-0">СДАНО</span>}
        {!claimed && cleared && <span className="text-[9px] text-gold shrink-0">ГОТОВО К СДАЧЕ</span>}
        {locked && <span className="text-[9px] text-dim shrink-0">ЗАКРЫТ</span>}
      </div>

      <div className="mt-2 space-y-0.5">
        {act.zones.map(z => <ZoneRow key={z} zone={z} onGo={onGo} />)}
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        <span className={`text-[9px] px-1.5 py-0.5 rounded-md border ${stepsDone >= stepsTotal ? "border-arc/40 text-arc" : "border-line/60 text-dim"}`}>
          шагов цепочки {stepsDone}/{stepsTotal}
        </span>
        {rewardChips(act).map(t => (
          <span key={t} className="text-[9px] px-1.5 py-0.5 rounded-md border border-line/60 text-dim">{t}</span>
        ))}
        {act.unlock.map(id => (
          <span
            key={id}
            className={`text-[9px] px-1.5 py-0.5 rounded-md border ${featureUnlocked(s, id) ? "border-arc/40 text-arc" : "border-line/60 text-dim"}`}
          >
            {FEATURE_NAMES[id] || id}
          </span>
        ))}
      </div>

      {claimable ? (
        <button
          onClick={() => d({ type: "CLAIM_ACT", id: act.id })}
          className="btn btn-gold w-full mt-2 py-2 text-[12px]"
        >
          Сдать акт {ROMAN[act.id - 1] ?? act.id}
        </button>
      ) : !claimed && (
        <div className="mt-2 text-[10px] text-dim">
          {next
            ? `Акт закрывается шагами цепочки: осталось ${stepsTotal - stepsDone} из ${stepsTotal}. Забирайте их на экране «Квесты».`
            : "Акт откроется после предыдущего."}
        </div>
      )}
    </div>
  );
}

/**
 * Эндгейм-панель: тир похода поверх того же ферм-кольца. Появляется только после
 * Трона — до него у игрока нет права выбирать сложность.
 */
function RaidPanel({ onGo }: { onGo: () => void }) {
  const { s, d } = useGame();
  const c = s.campaign;
  const top = Math.max(0, Math.min(RAID_MAX_TIER, c?.raidTop ?? 0));
  if (top < 1) return null;
  const active = raidTier(s);
  const zones = raidZonesDone(s);
  const shown = raidMods(active || 1);
  const chance = Math.round(abyssPassChance(active || 1) * 100);
  const passes = c?.passes ?? 0;
  const today = passesToday(s);
  const chips: number[] = [0, ...Array.from({ length: top }, (_, i) => i + 1)];
  return (
    <div className="panel p-3 border-arc/40">
      <div className="flex items-center gap-2">
        <div className="min-w-0">
          <div className="text-[10px] text-dim uppercase tracking-wider">Походы</div>
          <div className="text-[13px] font-display text-arc leading-tight">
            {active ? `Поход ${active}` : "Обычная ферма"}
          </div>
        </div>
        <div className="ml-auto text-right text-[9px] text-dim leading-tight shrink-0">
          зачтено {zones}/{ZONES.length} зон<br />
          {RAID_ZONE_CLEARS} босса на зону
        </div>
      </div>

      <div className="mt-1.5 h-1 rounded-full bg-line/60 overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.round((zones / ZONES.length) * 100)}%`,
            background: zones >= ZONES.length ? "#3fd0b6" : "#f0b429",
          }}
        />
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {chips.map(t => (
          <button
            key={t}
            onClick={() => d({ type: "SET_RAID", tier: t })}
            className={`text-[10px] px-2 py-1 rounded-lg border font-display leading-none ${
              active === t ? "border-arc bg-arc/80 text-ink" : "border-line/60 text-fog hover:border-arc/60"
            }`}
          >
            {t ? `Поход ${t}` : "выкл"}
          </button>
        ))}
        {top < RAID_MAX_TIER && (
          <span className="text-[10px] px-2 py-1 rounded-lg border border-line/40 text-dim/70 leading-none flex items-center gap-1">
            <Icon n="lock" className="w-3 h-3" />Поход {top + 1}
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        <span className="text-[9px] px-1.5 py-0.5 rounded-md border border-line/60 text-dim">
          здоровье ×{shown.hp.toFixed(2)}
        </span>
        <span className="text-[9px] px-1.5 py-0.5 rounded-md border border-line/60 text-dim">
          урон ×{shown.dmg.toFixed(2)}
        </span>
        <span className="text-[9px] px-1.5 py-0.5 rounded-md border border-line/60 text-dim">
          золото ×{shown.gold.toFixed(2)}
        </span>
        <span className="text-[9px] px-1.5 py-0.5 rounded-md border border-line/60 text-dim">
          шмот +{shown.ilvl}
        </span>
        <span className="text-[9px] px-1.5 py-0.5 rounded-md border border-line/60 text-dim">
          тварь +{shown.lvl} ур.
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
        <span className="flex items-center gap-1 text-arc">
          <Icon n="crystal" className="w-3 h-3" />Очки Бездны: <b>{c?.points ?? 0}</b>
        </span>
        <span className="flex items-center gap-1 text-gold">
          <Icon n="ticket" className="w-3 h-3" />Проходки: <b>{passes}</b>
          <span className="text-dim">({today}/{ABYSS_PASS_DAILY_CAP} за сутки)</span>
        </span>
        <span className="text-dim">
          закрытие похода: {RAID_POINTS} очко Бездны · проходка за {chance}%
        </span>
      </div>

      <div className="mt-2 flex gap-2">
        <button onClick={onGo} className="btn btn-dark flex-1 py-1.5 text-[11px]">
          {active ? "В бой — зачищать зоны" : "Выбрать тир"}
        </button>
        {passes > 0 && (ABYSS_ZONE < s.zones ? (
          <button
            onClick={() => { d({ type: "SET_ZONE", zone: ABYSS_ZONE }); onGo(); }}
            className="btn btn-gold flex-1 py-1.5 text-[11px]"
          >
            Спуститься в Бездну
          </button>
        ) : (
          // Проходки переживают престиж, а зоны откатываются: кнопка оставалась
          // видна и не делала ничего — SET_ZONE молча отказывал на закрытой зоне.
          <div className="flex-1 self-center text-[9px] text-dim leading-tight">
            Проходки есть ({passes}), но спуск закрыт: после сброса цикла Бездну
            снова открывает цепочка — дойдите до её шагов четвёртого акта.
          </div>
        ))}
      </div>

      <div className="mt-1.5 text-[9px] text-dim leading-tight">
        Смена тира обнуляет зачёт зон: прогресс считается тому тиру, который выбран сейчас.
      </div>
    </div>
  );
}

export function CampaignScreen({ onGoToBattle }: { onGoToBattle?: () => void }) {
  const { s } = useGame();
  const reach = campaignReach(s);
  const here = currentAct(s);
  const done = ACTS.filter(a => (s.campaign?.claimed || []).includes(a.id)).length;
  const finished = done === ACTS.length;
  const go = () => onGoToBattle?.();
  const upcoming = ACTS.find(a => a.id === reach + 1);
  const q = chainQuest(s);

  return (
    <div className="space-y-4">
      <div className="panel p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[10px] text-dim uppercase tracking-wider">Сюжет</div>
            <div className="text-2xl font-bold text-gold leading-none">
              акт {ROMAN[Math.min(here, ACTS.length) - 1] ?? here}
              <span className="text-[12px] text-dim"> из {ACTS.length}</span>
            </div>
          </div>
          <div className="text-right text-[10px] text-dim leading-tight">
            Сдано: {done}/{ACTS.length}<br />
            Герой: {s.hero.level}/{MAX_HERO_LEVEL}<br />
            Закрыто: {reach}/{ACTS.length}
          </div>
        </div>
        <div className="mt-2 h-1.5 rounded-full bg-line/60 overflow-hidden">
          <div
            className="h-full rounded-full"
            style={{ width: `${Math.round((done / ACTS.length) * 100)}%`, background: "linear-gradient(90deg,#f0b429,#3fd0b6)" }}
          />
        </div>
        <div className="mt-2 text-[10px] text-dim">
          Зоны идут по порядку: {ZONES.slice(0, Math.max(1, Math.min(ZONES.length, s.zones))).map(z => z.name).join(" → ")}
        </div>
        <div className="mt-1 text-[10px] text-dim">
          Цепочка: шаг {Math.min(chainStep(s) + (q ? 1 : 0), CHAIN.length)}/{CHAIN.length}
          {q ? ` · «${q.title}» — ${ZONES[q.zone]?.name}, уровень ${q.level}` : " · сдана, дальше Бездна и походы"}
        </div>
      </div>

      <div>
        <SectionTitle icon="map">Дорожная карта</SectionTitle>
        <div className="space-y-2">
          {ACTS.map(act => <ActCard key={act.id} act={act} onGo={go} />)}
        </div>
      </div>

      {(s.campaign?.raidTop ?? 0) >= 1 && <RaidPanel onGo={go} />}

      {finished ? (
        <div className="panel p-3 text-[11px] text-fog leading-relaxed">
          Трон Пустоты пуст: поход окончен, герой на {MAX_HERO_LEVEL}-м. Дальше — «Походы» выше,
          ферма глубоких зон, Бездна, Портал, Атлас и престиж: всё, что открывал поход, остаётся
          открытым навсегда.
        </div>
      ) : upcoming ? (
        <div className="panel p-3 text-[10px] text-dim">
          Следующий акт — «{upcoming.name}»: откроет {upcoming.unlock.map(id => FEATURE_NAMES[id] || id).join(", ")}.
        </div>
      ) : null}
    </div>
  );
}
