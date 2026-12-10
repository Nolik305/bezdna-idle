import { skillsFor, procsFor, mulberry32, VULN_T, CDR_MIN_CD, SKILL_GCD, type SkillProcDef } from "./data";
import { damageReduction, heroDamageType } from "./combatBalance";
import type { ClassId, ProcState } from "./types";

/**
 * Детерминированный бой двух героев: тот же сид — тот же исход и тот же лог.
 *
 * Живой duel (duelTick в logic.ts) считает исход на клиенте и потому не годится
 * для гильдейского турнира: сопернику нужен результат сервера, а не чужая кнопка.
 * Правила зеркалят duel-цикл, но оба бока — игроки со своим снимком билда, а
 * случайность идёт из сида, а не из Math.random. Броня цели считается по уровню
 * атакующего (в duel-цикле для соперника стоит уровень героя).
 */

export interface SimSkill {
  id: string;
  name: string;
  /** Ранг в сейве; в живом duel неискаченный навык всё равно кастуется как первый. */
  rank: number;
  /** Множитель усиления навыка (skillEnhancementMult): 1 + rank*STEP с капом. */
  enhMult: number;
}

export interface SimFighter {
  name: string;
  classId: ClassId;
  level: number;
  path: string | null;
  maxHp: number;
  dmg: number;
  as: number;
  crit: number;
  critDmg: number;
  lifesteal: number;
  dodge: number;
  /** Шанс блока, %: удавшийся блок вдвое режет урон замаха. */
  block?: number;
  armor: number;
  resist: number;
  armorPen: number;
  magicPen: number;
  regen: number;
  cooldownPct: number;
  extraSkillDamagePct: number;
  /** Пассивки ветки на проки: шанс, сила и глубина игнора защиты осколками. */
  procChancePct?: number;
  procPowerPct?: number;
  shardsPct?: number;
  vulnBonus: number;
  skills: SimSkill[];
}

export type SimEventKind = "hit" | "crit" | "skill" | "dodge" | "heal" | "freeze" | "vuln" | "slow" | "cdr" | "end";

/** Строка хронологии: клиент проигрывает её как озвучку боя, поэтому в ней есть каждый замах. */
export interface SimEvent {
  /** Секунды сим-времени от начала боя. */
  t: number;
  /** 0 — первый боец, 1 — второй. */
  who: 0 | 1;
  kind: SimEventKind;
  /** Урон или лечение — то, что показывает клиент. */
  value: number;
  /** Название навыка, если событие не про урон рукой. */
  label?: string;
}

export interface SimResult {
  winner: 0 | 1;
  /** Секунды сим-времени; равны лимиту, если бой ушёл в таймаут. */
  secs: number;
  hp: [number, number];
  /** Бой не кончился за лимит — победу делит остаток HP. */
  timeout: boolean;
  events: SimEvent[];
  /**
   * Полосы здоровья по времени. Вампиризм и реген в лог событий не пишутся,
   * поэтому клиент не может восстановить HP пересчётом по событиям — ему
   * отдают готовую дорожку.
   */
  trace: { t: number; hp: [number, number] }[];
}

export interface SimOptions {
  /** Лимит сим-времени в секундах. */
  maxSecs?: number;
  /** Шаг тика; по умолчанию фиксирован, чтобы сид всегда давал одну последовательность. */
  dt?: number;
}

interface Side {
  f: SimFighter;
  hp: number;
  /** Накопленные замахи: как heroT/foeT в duel-цикле. */
  t: number;
  skillT: number;
  cds: Record<string, number>;
  vulnPct: number;
  vulnT: number;
  frozenT: number;
  gcdT: number;
  /** Проки общих навыков: окно осколков и горение (см. SkillProcDef). */
  procs: ProcState;
}

const emptyProcs = (): ProcState => ({ shardsT: 0, burnT: 0, burnPct: 0, burnAcc: 0 });

/** Проки бойца: навык, пассивка, ранг и множитель усиления. */
function sideProcs(s: Side): { id: string; proc: SkillProcDef; lvl: number; enh: number }[] {
  const out: { id: string; proc: SkillProcDef; lvl: number; enh: number }[] = [];
  for (const { skill, proc } of procsFor(s.f.classId, s.f.path)) {
    if (s.f.level < skill.unlockLevel) continue;
    out.push({ id: skill.id, proc, lvl: rankOf(s, skill.id), enh: enhOf(s, skill.id) });
  }
  return out;
}

/** Доля защиты и сопротивления, которую игнорирует этот удар руки (0..1). */
function shardsIgnore(s: Side, rnd: () => number): number {
  if (s.procs.shardsT <= 0) return 0;
  const entry = sideProcs(s).find(p => p.proc.kind === "shards");
  if (!entry?.proc.shardsChance || !entry.proc.shardsIgnore) return 0;
  const chance = entry.proc.shardsChance(entry.lvl) * (1 + (s.f.procChancePct || 0) / 100);
  // Кап в 70% живёт в самой таблице проков; узел «Скол» обязан уважать его же.
  const depth = Math.min(70, entry.proc.shardsIgnore(entry.lvl) * (1 + (s.f.shardsPct || 0) / 100));
  return rnd() * 100 < chance ? depth / 100 : 0;
}

const DT = 0.1;
const AUTO_CAST_T = 7;
const EVENT_CAP = 600;
/** Как часто снимаем отсчёт HP для клиентских полос: 4 в секунды. */
const TRACE_STEP = 0.25;

function vulnMult(s: Side): number {
  return s.vulnT > 0 ? 1 + s.vulnPct / 100 : 1;
}

function rankOf(s: Side, id: string): number {
  return s.f.skills.find(k => k.id === id)?.rank ?? 1;
}

function enhOf(s: Side, id: string): number {
  return s.f.skills.find(k => k.id === id)?.enhMult ?? 1;
}

function readySkills(s: Side) {
  return skillsFor(s.f.classId, s.f.path, s.f.level)
    .filter(k => s.f.level >= k.unlockLevel && (s.cds[k.id] || 0) <= 0);
}

/** Урон руки: броня и резист цели считаются по типу атаки и её пробитию. */
function hitReduction(atk: Side, def: Side, ignore = 0): number {
  const type = heroDamageType(atk.f.classId);
  const pen = type === "magic" ? atk.f.magicPen : atk.f.armorPen;
  return damageReduction(def.f.armor * (1 - ignore), def.f.resist * (1 - ignore), atk.f.level, type, pen);
}

/**
 * Детерминированный бой. Один сид — одна последовательность бросков, поэтому
 * исход можно пересчитать на сервере столько раз, сколько нужно, и он никогда
 * не разойдётся с тем, что показали игрокам.
 */
export function resolveDuel(a: SimFighter, b: SimFighter, seed: number, opts: SimOptions = {}): SimResult {
  const dt = opts.dt ?? DT;
  const maxSecs = Math.max(dt, opts.maxSecs ?? 60);
  const rnd = mulberry32(seed >>> 0);
  const sides: Side[] = [
    { f: a, hp: Math.max(1, a.maxHp), t: 0, skillT: 3, cds: {}, vulnPct: 0, vulnT: 0, frozenT: 0, gcdT: 0, procs: emptyProcs() },
    { f: b, hp: Math.max(1, b.maxHp), t: 0, skillT: 3, cds: {}, vulnPct: 0, vulnT: 0, frozenT: 0, gcdT: 0, procs: emptyProcs() },
  ];
  const events: SimEvent[] = [];
  const push = (who: number, kind: SimEventKind, value: number, label?: string, t = 0) => {
    if (events.length < EVENT_CAP) events.push({ t, who: who as 0 | 1, kind, value, label });
  };
  const trace: { t: number; hp: [number, number] }[] = [{ t: 0, hp: [sides[0].hp, sides[1].hp] }];
  let traceAcc = 0;
  // Кто бьёт первым в каждом тике. Без этого первый боец выигрывал бы у равных
  // билдов 57 боёв из ста: монетка раскидывает преимущество по парам.
  const order: number[] = rnd() < 0.5 ? [0, 1] : [1, 0];
  let time = 0;

  while (time < maxSecs) {
    time = Math.round((time + dt) * 1000) / 1000;

    for (const i of order) {
      const s = sides[i];
      const o = sides[1 - i];
      if (s.hp <= 0 || o.hp <= 0) break;

      if (s.gcdT > 0) s.gcdT = Math.max(0, s.gcdT - dt);
      for (const k of Object.keys(s.cds)) if (s.cds[k] > 0) s.cds[k] = Math.max(0, s.cds[k] - dt);
      if (s.vulnT > 0) { s.vulnT = Math.max(0, s.vulnT - dt); if (s.vulnT <= 0) s.vulnPct = 0; }
      if (s.f.regen > 0) s.hp = Math.min(s.f.maxHp, s.hp + s.f.maxHp * s.f.regen / 100 * dt);
      if (s.frozenT > 0) s.frozenT = Math.max(0, s.frozenT - dt);
      // Проки: окно осколков тает, горение жжёт цель.
      if (s.procs.shardsT > 0) s.procs.shardsT = Math.max(0, s.procs.shardsT - dt);
      if (s.procs.burnT > 0 && o.hp > 0) {
        s.procs.burnT = Math.max(0, s.procs.burnT - dt);
        s.procs.burnAcc += s.f.dmg * s.procs.burnPct / 100 * dt * vulnMult(s) * (1 - hitReduction(s, o));
        const whole = Math.floor(s.procs.burnAcc);
        s.procs.burnAcc -= whole;
        if (whole > 0) { o.hp -= whole; push(i, "skill", whole, "Горение", time); }
        if (s.procs.burnT <= 0) s.procs.burnPct = 0;
      }

      // Рука: молчит, пока держится глобальная перезарядка навыка или заморозка.
      if (s.gcdT <= 0 && s.frozenT <= 0) s.t += s.f.as * dt;
      while (s.t >= 1 && o.hp > 0 && s.hp > 0) {
        s.t -= 1;
        if (o.f.dodge > 0 && rnd() * 100 < o.f.dodge) { push(i, "dodge", 0, undefined, time); continue; }
        const isCrit = rnd() * 100 < s.f.crit;
        let dmg = s.f.dmg * vulnMult(s) * (0.9 + rnd() * 0.2);
        if ((o.f.block ?? 0) > 0 && rnd() * 100 < o.f.block!) dmg *= 0.5;
        if (isCrit) dmg *= s.f.critDmg / 100;
        const d = Math.max(1, Math.round(dmg * (1 - hitReduction(s, o, shardsIgnore(s, rnd)))));
        o.hp -= d;
        if (s.f.lifesteal > 0) s.hp = Math.min(s.f.maxHp, s.hp + d * s.f.lifesteal / 100);
        push(i, isCrit ? "crit" : "hit", d, undefined, time);
        for (const { proc, lvl, enh } of sideProcs(s)) {
          // Узлы ветки тянут прок за шанс и за силу; «Тление» и «Дикое пламя»
          // конкурируют именно здесь, а не в общем уроне рукой.
          const procPower = 1 + (s.f.procPowerPct || 0) / 100;
          if (rnd() * 100 >= proc.chance(lvl) * (1 + (s.f.procChancePct || 0) / 100)) continue;
          if (proc.kind === "burn") {
            s.procs.burnT = proc.burnDur ?? 6;
            s.procs.burnPct = Math.max(s.procs.burnPct, (proc.burnPct?.(lvl) ?? 0) * (1 + s.f.extraSkillDamagePct / 100) * enh * procPower);
            continue;
          }
          // В симуляторе каст идёт без крита и с множителем 0.75 — прок держит ту же норму.
          const raw = s.f.dmg * (proc.mult?.(lvl) ?? 0) * (1 + s.f.extraSkillDamagePct / 100) * enh * procPower * 0.75 * vulnMult(s);
          const pd = Math.max(1, Math.round(raw * (1 - hitReduction(s, o))));
          o.hp -= pd;
          if (s.f.lifesteal > 0) s.hp = Math.min(s.f.maxHp, s.hp + pd * s.f.lifesteal / 100);
          push(i, "skill", pd, proc.name, time);
          if (proc.kind === "shards") s.procs.shardsT = proc.shardsDur ?? 5;
          if (proc.kind === "frost") {
            const secs = Math.max(0, proc.freeze?.(lvl) ?? 0);
            o.frozenT = Math.max(o.frozenT, secs);
            push(i, "freeze", secs, proc.name, time);
          }
        }
        if (o.hp <= 0) break;
      }
      if (o.hp <= 0) break;

      // Навык — автокаст каждые ~7 секунд, случайный из готовых.
      s.skillT -= dt;
      if (s.skillT <= 0 && s.gcdT <= 0) {
        s.skillT = AUTO_CAST_T;
        const ready = readySkills(s);
        if (ready.length) {
          const def = ready[Math.floor(rnd() * ready.length)];
          s.gcdT = SKILL_GCD;
          s.cds[def.id] = def.cd * (1 - s.f.cooldownPct / 100);
          const lvl = rankOf(s, def.id);
          const skillMult = (1 + s.f.extraSkillDamagePct / 100) * enhOf(s, def.id);
          const dmg = Math.max(1, Math.round(
            s.f.dmg * def.mult(lvl) * def.hits(lvl) * 0.75 * skillMult * vulnMult(s),
          ));
          o.hp -= dmg;
          push(i, "skill", dmg, def.name, time);
          if (s.f.lifesteal > 0) s.hp = Math.min(s.f.maxHp, s.hp + dmg * s.f.lifesteal / 100);
          if (def.heal) {
            const healed = Math.min(s.f.maxHp - s.hp, dmg * def.heal(lvl) / 100);
            if (healed > 0) { s.hp += healed; push(i, "heal", Math.round(healed), def.name, time); }
          }
          if (def.slow) { s.t = Math.max(0, s.t - 1); push(i, "slow", 1, def.name, time); }
          if (def.freeze) {
            const secs = Math.max(0, def.freeze(lvl));
            o.frozenT = Math.max(o.frozenT, secs);
            push(i, "freeze", secs, def.name, time);
          }
          if (def.vuln) {
            s.vulnPct = Math.max(s.vulnPct, def.vuln(lvl) + (s.f.vulnBonus || 0));
            s.vulnT = VULN_T;
            push(i, "vuln", s.vulnPct, def.name, time);
          }
          if (def.cdr) {
            const secs = Math.max(0, def.cdr(lvl));
            for (const k of Object.keys(s.cds)) {
              if (k === def.id || s.cds[k] < CDR_MIN_CD) continue;
              s.cds[k] = Math.max(0, s.cds[k] - secs);
            }
            push(i, "cdr", secs, def.name, time);
          }
          if (o.hp <= 0) break;
        }
      }
    }

    if (sides[0].hp <= 0 || sides[1].hp <= 0) break;

    traceAcc += dt;
    if (traceAcc >= TRACE_STEP - 1e-9) {
      traceAcc = 0;
      trace.push({ t: time, hp: [Math.max(0, sides[0].hp), Math.max(0, sides[1].hp)] });
    }
  }

  const dead0 = sides[0].hp <= 0;
  const dead1 = sides[1].hp <= 0;
  const frac0 = Math.max(0, sides[0].hp) / Math.max(1, a.maxHp);
  const frac1 = Math.max(0, sides[1].hp) / Math.max(1, b.maxHp);
  const winner: 0 | 1 = dead0 !== dead1 ? (dead1 ? 0 : 1) : frac0 >= frac1 ? 0 : 1;
  const timeout = !dead0 && !dead1 && time >= maxSecs;
  push(winner, "end", Math.round(sides[winner].hp), undefined, time);
  const finalHp: [number, number] = [Math.max(0, Math.round(sides[0].hp)), Math.max(0, Math.round(sides[1].hp))];
  trace.push({ t: time, hp: finalHp });

  return {
    winner,
    secs: time,
    hp: finalHp,
    timeout,
    events,
    trace,
  };
}

/**
 * Сид пары: одна и та же пара в том же турнире всегда получает один бой.
 * Ключ вида «турнир:раунд:пара», чтобы пересчёт не зависел от порядка в БД.
 */
export function duelSeed(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Грубая оценка силы для сетки и допуска по паритету — не балансная метрика.
 * Нужна, чтобы ронять в один бой похожих по мощи и показывать «силу» рядом с
 * именем; настоящий исход всегда считает resolveDuel.
 */
export function duelPower(f: SimFighter): number {
  const critMult = 1 + (Math.max(0, f.crit) / 100) * (Math.max(1, f.critDmg) / 100 - 1);
  const dps = f.dmg * f.as * critMult * (1 + f.extraSkillDamagePct / 100);
  const surv = f.maxHp * (1 + (f.armor > 0 ? 0.15 : 0) + (f.resist > 0 ? 0.1 : 0));
  return Math.round(dps * 10 + surv * 0.5 + f.dodge * 5 + (f.block ?? 0) * 4 + (f.lifesteal + f.regen) * 20 + f.vulnBonus * 5);
}