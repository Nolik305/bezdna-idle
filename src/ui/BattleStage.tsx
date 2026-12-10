import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Fx, SkillFx } from "../game/types";
import { AnimCtx, type AnimCtxValue, type SideAnim } from "./SpriteAnim";
import { boltSheet, heroSheet, mobSheet, mobDeathMs, orbSheet, type AnimName } from "../game/spriteAnims";
import type { ClassId } from "../game/types";
import { Icon } from "./bits";
import { useCombatSfx } from "./useCombatSfx";
import { ASCENDANCIES } from "../game/data";

/**
 * Общая сцена боя: герой слева, противник справа, всплывающие числа, тряска и
 * выпады. Одна на ферму, забег, дуэль, пати и гильд-босса — когда появятся
 * спрайты и полноценная анимация, менять надо этот файл, а не пять экранов.
 * Спрайты появились: здесь же живёт и машина анимаций (удар, ответный удар,
 * крит, уровень, смерть), потому что источник истины для них — список fx.
 */

/** Стили всплывающих чисел — одинаковые везде, иначе «фишка» выглядит по-разному на каждом экране. */
/**
 * Цвет числа = источник урона, а не случайность: белый — замах руки, красный —
 * крит, синий — навык, оранжевый — то, что прилетело тебе. Без этой рамки на
 * экране каша: четыре одинаковых числа, и непонятно, что вообще сняло полосу.
 */
export const fxStyle: Record<string, string> = {
  dmg: "text-white text-base font-bold",
  crit: "text-blood font-display text-2xl",
  skill: "text-mana font-display text-xl",
  hurt: "text-ember text-sm font-bold",
  heal: "text-arc font-display text-xl",
  gold: "text-gold text-sm font-bold",
  xp: "text-arc text-xs font-bold",
  combo: "text-r3 font-display text-3xl font-bold drop-shadow-lg",
};

/** Числа, которые герой снял с цели: по ним арена дёргает тварь ипускает снаряд. */
const isHeroHitKind = (kind: string) => kind === "dmg" || kind === "crit" || kind === "skill";

export interface StageSide {
  node: ReactNode;
  /** Размер слота; по умолчанию w-24 h-32. */
  className?: string;
  /** Ударов в секунду: с ней сторона «выпадает» в атаку в реальном ритме. Без — просто дышит. */
  as?: number;
  /** Текущее здоровье: падение трясёт сторону там, где ударов в виде чисел нет (пати). */
  hp?: number;
  /** Минимум урона, который считается ударом: у пати урон капает каждый тик, без порога тряска не затихает. */
  hpStep?: number;
  /** Класс героя: нужен, чтобы понять, летит снаряд или бьют с руки. */
  classId?: ClassId;
  /** Редкость оружия: по ней подбираются шар-фамильяр и цвет снаряда. Не задаём
      там, где на сцене не один герой, а отряд, — орбита вокруг четверых читается
      как баг, а не как фамильяр. */
  rarity?: number;
  /** Страж на волне отбитого босса: у него шар зелёный, у главаря фиолетовый. */
  elite?: boolean;
  /** Уровень героя: по его скачку играется levelup. */
  level?: number;
  /** Ключ моба и флаг босса: по ним решаем, есть ли у стороны лента кадров. */
  mobKey?: string;
  boss?: boolean;
  /** Идентичность противника (номер волны): смена = предыдущий моб умер. Нужно
      там, где hp цели не доживает до рендера — на ферме редьюсер подставляет
      следующего врага в том же тике, и по здоровью смерть не поймать. */
  id?: number | string;
}

/**
 * Есть ли у стороны спрайтовая лента. Покадровое движение уже несёт в себе и
 * дыхание, и замах, поэтому CSS-покачивание и бесконечный выпад поверх неё
 * дают двойную анимацию: герой «дышит» и едет вперёд с частотой DPS, даже
 * когда кадры играют стойку.
 */
const hasSheet = (s: StageSide) =>
  s.classId ? !!heroSheet(s.classId) : !!s.mobKey && !!mobSheet(s.mobKey, !!s.boss);

/** Дольше всех реакций живёт hero-hurt (0.3s), берём с запасом на кадр. */
const PUNCH_MS = 340;
/** Узел, на который навешена реакция, помнит свой таймер сброса. */
const punchTimers = new WeakMap<HTMLElement, number>();

function punch(el: HTMLElement | null, ...cls: string[]) {
  if (!el) return;
  // Сбрасываем и те классы, что собираемся навесить: без этого второй выстрел
  // в той же орбите не перезапустил бы анимацию — класс уже на элементе.
  el.classList.remove("anim-shake", "hero-hurt", ...cls);
  void el.offsetWidth; // перезапуск той же анимации без пересоздания узла
  el.classList.add(...cls);
  // Реакцию снимаем по таймеру: она перекрывает бесконечное «дыхание» (обе
  // пишут в animation), и без сброса тварь замирала после первого попадания.
  window.clearTimeout(punchTimers.get(el));
  punchTimers.set(el, window.setTimeout(() => el.classList.remove(...cls), PUNCH_MS));
}

const LOOP: Record<"hero" | "foe", AnimName> = { hero: "idle", foe: "walk" };

/** Подпись пути восхождения на плашке каста: «Взрыв горения · Пиромант». */
const PATH_NAME = new Map(ASCENDANCIES.map(a => [a.id, a.name]));

/** Время полёта снаряда: должно совпадать с boltFly в SpriteAnim.css. */
const FLIGHT = 0.18;
const FLIGHT_MS = FLIGHT * 1000;

/**
 * Пол арены — один на все зоны, различает их только tint-подсветка. Путь собран
 * из BASE_URL, как у лент спрайтов: сборка идёт с base: "./", и абсолютный url
 * внутри CSS на VK-хостинге перестал бы грузиться.
 */
const ARENA_BG = `url("${import.meta.env.BASE_URL}bg/arena.jpg")`;

/** Один выстрел: стартует там, где в эту секунду висит шар, прилетает в цель. */
interface Shot { id: number; by: "hero" | "foe"; x0: number; y0: number; x1: number; y1: number }

/**
 * Шар твари: главарь волны — фиолетовый, страж на его месте — зелёный, остальные
 * белые. Индексы берутся из той же палитры RARITY (3/1/0), что и у оружия героя,
 * поэтому отдельные наборы под мобов рисовать не пришлось.
 */
const mobOrbTier = (s: StageSide) => (s.boss ? 3 : s.elite ? 1 : 0);

interface AnimState { hero: SideAnim; foe: SideAnim }
const IDLE_STATE: AnimState = { hero: { name: "idle", seq: 0 }, foe: { name: "walk", seq: 0 } };

export function BattleStage({
  tint,
  height = "h-52",
  hero,
  foe,
  fx,
  skillFx,
  vs,
  holdMaxMs,
  children,
}: {
  /** Цвет подсветки и тени под ногами (hex, как ZONES[].tint). */
  tint: string;
  height?: string;
  hero: StageSide;
  foe: StageSide;
  /** Числа урона из состояния: [0] — самый свежий удар. */
  fx?: Fx[];
  /** Касты навыков из состояния: [0] — самый свежий. Отдельный канал от fx,
      потому что «обычная атака» и «скилл» не должны выглядеть одинаково. */
  skillFx?: SkillFx[];
  /** Плашка «VS» между сторонами. */
  vs?: string;
  /** Потолок ленты смерти в мс. Там, где следующая волна входит через короткий
      спавн-гейп (забег), труп не должен перекрывать её появление целиком: лента
      обрезается до потолка, и тварь успевает быть показанной хотя бы куском.
      Без значения лента играет полностью. */
  holdMaxMs?: number;
  /** Что угодно поверх арены (индикатор яда, таймеры). */
  children?: ReactNode;
}) {
  const heroRef = useRef<HTMLDivElement>(null);
  const foeRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  /** Наружный узел орбиты даёт точку выстрела, внутренний — сам выпад шара. */
  const orbRef = useRef<HTMLDivElement>(null);
  const orbCoreRef = useRef<HTMLDivElement>(null);
  const foeOrbRef = useRef<HTMLDivElement>(null);
  const foeOrbCoreRef = useRef<HTMLDivElement>(null);
  const lastFx = useRef(0);
  const prevHp = useRef<{ hero?: number; foe?: number }>({});
  const dmg = useRef({ hero: 0, foe: 0 });
  const [anim, setAnim] = useState<AnimState>(IDLE_STATE);
  const [bolts, setBolts] = useState<Shot[]>([]);
  const boltSeq = useRef(0);
  const levelRef = useRef(hero.level ?? 0);
  const deadRef = useRef(false);
  const heroDeadRef = useRef(false);
  const pendingDeath = useRef(false);
  const pendingHeroDeath = useRef(false);
  const inFlight = useRef(0);
  const flightTimers = useRef(new Set<number>());
  const holdTimers = useRef(new Set<number>());
  // Убитая тварь, которую ещё показываем: редьюсер меняет моба в том же тике,
  // поэтому кадр предыдущей волны держим сами, пока доиграет death.
  const foeCache = useRef<{ id: number | string; view: StageSide; ms: number } | null>(null);
  const heldRef = useRef<StageSide | null>(null);
  const [held, setHeld] = useState<StageSide | null>(null);
  useCombatSfx(fx, skillFx, foe.id, foe.hp);
  // Оружие красит и шар, и снаряд одним цветом: серая комета рядом с золотой
  // рамкой предметов читается как чужой эффект.
  const heroOrb = hero.rarity !== undefined ? orbSheet(hero.rarity) : null;
  const heroBolt = hero.rarity !== undefined ? boltSheet(hero.rarity) : null;
  const foeOrb = orbSheet(mobOrbTier(foe));
  const foeBolt = boltSheet(mobOrbTier(foe));
  // Атаку дальнобойного показывает снаряд, а не лента замаха: при ~1 уд/с
  // полсекунды взмаха только тормозили сцену, и тварь успевала смениться раньше,
  // чем в неё что-то попало. Задержка реакции — ровно время полёта.

  const play = (side: "hero" | "foe", name: AnimName) =>
    setAnim(a => ({ ...a, [side]: { name, seq: a[side].seq + 1 } }));

  // Лента сама сообщает, что отыграла: по этому возврат в стойку, без таймеров,
  // которые плелись бы за fps из конфига. Мёртвая сторона — исключение: стойка
  // вернулась бы раньше, чем редьюсер сменит волну или поднимет героя.
  const done = (side: "hero" | "foe") =>
    setAnim(a => (a[side].name === LOOP[side] || (side === "foe" ? deadRef.current : heroDeadRef.current))
      ? a : { ...a, [side]: { ...a[side], name: LOOP[side] } });

  // Реакция цели наступает на «долёт снаряда» позже тика редьюсера: моб должен
  // дёргаться, когда в него попало, а не когда урон посчитали. Убийство
  // определяется в момент долёта, а не выстрела. withAnim=false — тряска от
  // капающего урона (пати), где своего fx-удара на этот тик нет.
  const foeHit = (withAnim: boolean) => {
    // Труп на сцене: новую тварь ещё не показывают, трясти некого.
    if (heldRef.current) return;
    punch(foeRef.current, "anim-shake");
    // pendingDeath важнее свежей цифры hp: моб умер от этого выстрела, даже если
    // редьюсер уже успел подставить следующего.
    if (pendingDeath.current || (prevHp.current.foe ?? 1) <= 0) {
      pendingDeath.current = false;
      deadRef.current = true;
      setAnim(a => ({ ...a, foe: { name: "death", seq: a.foe.seq + 1 } }));
    } else if (withAnim) play("foe", "hit");
  };

  /** Тварь тоже бьёт шаром, поэтому герой дёргается на долёту, а не в тик редьюсера.
      pendingHeroDeath важнее цифры hp: удар мог стать смертельным, даже если
      редьюсер уже поднял героя (результат боя) до нашего колбэка. */
  const heroHit = () => {
    punch(heroRef.current, "anim-shake", "hero-hurt");
    if (pendingHeroDeath.current || (prevHp.current.hero ?? 1) <= 0) {
      pendingHeroDeath.current = false;
      heroDeadRef.current = true;
      play("hero", "death");
    } else play("hero", "hit");
  };

  /** Всё, что происходит «по долёту», считается одним счётчиком: пока он не нуль,
      смерть моба не доигрывается — моб не должен упасть раньше выстрела. */
  const schedule = (fn: () => void, delay: number) => {
    if (delay <= 0) { fn(); return; }
    inFlight.current++;
    const t = window.setTimeout(() => {
      flightTimers.current.delete(t);
      inFlight.current = Math.max(0, inFlight.current - 1);
      fn();
    }, delay);
    flightTimers.current.add(t);
  };

  const clearFlight = () => {
    for (const t of flightTimers.current) window.clearTimeout(t);
    flightTimers.current.clear();
    inFlight.current = 0;
    pendingDeath.current = false;
    pendingHeroDeath.current = false;
  };
  // Недолетевшие снаряды умирают вместе со сценой: иначе новый экран получит
  // тряску моба, которого ещё не видел.
  useEffect(() => () => {
    clearFlight();
    for (const t of holdTimers.current) window.clearTimeout(t);
    holdTimers.current.clear();
  }, []);

  /** Доля арены, а не пиксели: арена тянется под экран, и снаряд, привязанный к
      пикселям, уехал бы от цели на узком телефоне. */
  const share = (el: HTMLElement, box: DOMRect, kx: number, ky: number) => {
    const r = el.getBoundingClientRect();
    return {
      x: ((r.left + r.width * kx - box.left) / box.width) * 100,
      y: ((r.top + r.height * ky - box.top) / box.height) * 100,
    };
  };

  /** Выстрел: стартуем там, где шар стреляющей стороны висит в эту секунду (он на
      орбите, точка живая), цель — середина корпуса того, по кому бьём. Без
      измеряемых узлов остаётся грубая пара процентов: лучше неточный выстрел,
      чем молчание. */
  const fire = (by: "hero" | "foe") => {
    const stage = stageRef.current;
    const from = by === "hero" ? orbRef.current : foeOrbRef.current;
    const core = by === "hero" ? orbCoreRef.current : foeOrbCoreRef.current;
    const to = by === "hero" ? foeRef.current : heroRef.current;
    const shot: Shot = { id: ++boltSeq.current, by, x0: by === "hero" ? 16 : 82, y0: 42, x1: by === "hero" ? 82 : 16, y1: 45 };
    if (stage && from && to && stage.offsetWidth && stage.offsetHeight) {
      const box = stage.getBoundingClientRect();
      // Якорь орбиты — точка нулевого размера: её rect и есть центр шара.
      const a = share(from, box, 0.5, 0.5);
      const b = share(to, box, 0.5, by === "hero" ? 0.45 : 0.5);
      shot.x0 = a.x; shot.y0 = a.y; shot.x1 = b.x; shot.y1 = b.y;
    }
    setBolts(bs => [...bs.slice(-4), shot]);
    window.setTimeout(() => setBolts(bs => bs.filter(x => x.id !== shot.id)), FLIGHT_MS + 60);
    punch(core, "orb-fire");
  };

  /** Есть ли у стороны свой снаряд: без шара удар показывает корпус, и задержка
      реакции тогда не нужна. */
  const shoots = (by: "hero" | "foe") => (by === "hero" ? heroBolt : foeBolt) !== null;

  // Трясётся тот, по кому попали. В редьюсере «hurt» — урон по герою,
  // «dmg»/«crit» — урон героя по твари.
  useEffect(() => {
    const f = fx?.[0];
    if (!f) { clearFlight(); return; }
    if (f.id === lastFx.current) return;
    lastFx.current = f.id;
    if (f.kind === "hurt") {
      // У твари корпуса не дёргается: удар делает её шар, а тряска героя приходит
      // на долёт — иначе дёрганье опережает комету и читается как получение урона
      // до выстрела.
      if (shoots("foe")) fire("foe");
      schedule(heroHit, shoots("foe") ? FLIGHT_MS : 0);
    } else if (isHeroHitKind(f.kind)) {
      // Стреляет фамильяр: корпус героя остаётся в стойке, удар — это выпад
      // шара вперёд и комета от него к цели.
      if (shoots("hero")) fire("hero");
      schedule(() => foeHit(true), shoots("hero") ? FLIGHT_MS : 0);
    }
    // rarity и ленты — константы экрана, следим за fx
  }, [fx]); // eslint-disable-line react-hooks/exhaustive-deps

  // Снаряд и шар приходят фоном, а не объектом img: картинка не начнёт грузиться,
  // пока не появится первый выстрел, — прогреваем её сразу. Ссылка на объект
  // ленты рождается каждый рендер, поэтому следим за адресом, а не за ним.
  const sheetUrls = [heroBolt?.url, heroOrb?.url, foeBolt?.url, foeOrb?.url].map(u => u ?? "").join(",");
  useEffect(() => {
    for (const u of sheetUrls.split(",")) if (u) new Image().src = u;
  }, [sheetUrls]);

  // Скачок уровня: hero.level приходит только там, где он есть (ферма, забег).
  useEffect(() => {
    const lvl = hero.level ?? 0;
    if (lvl > levelRef.current && levelRef.current > 0) play("hero", "levelup");
    levelRef.current = lvl;
  }, [hero.level]); // eslint-disable-line react-hooks/exhaustive-deps

  // Смерть твари: hp до нуля — и лента death остаётся последней, иначе моб
  // воскресает в стойке за ту секунду, пока редьюсер меняет волну.
  useEffect(() => {
    const had = prevHp.current;
    if (foe.hp !== undefined && had.foe !== undefined) {
      dmg.current.foe += Math.max(0, had.foe - foe.hp);
      if (dmg.current.foe >= (foe.hpStep ?? 1)) {
        dmg.current.foe = 0;
        // Экраны без канала fx (забег, пати) узнают об ударе только по здоровью,
        // поэтому и стреляем отсюда. Там, где fx есть (гильд-босс даёт и числа,
        // и hp), выстрел уже случился в ветке эффектов — иначе кометы дублируются.
        if (!fx?.length && shoots("hero")) fire("hero");
        schedule(() => foeHit(false), shoots("hero") ? FLIGHT_MS : 0);
      }
      if (foe.hp <= 0 && had.foe > 0) {
        // Снаряд ещё в воздухе: смерть доиграет колбэк долёта, иначе моб падает
        // раньше, чем в него попало.
        if (inFlight.current > 0) pendingDeath.current = true;
        else {
          deadRef.current = true;
          setAnim(a => ({ ...a, foe: { name: "death", seq: a.foe.seq + 1 } }));
        }
      } else if (foe.hp > 0) {
        // Живой моб снимает и ожидание смерти, и ленту: волна сменилась.
        pendingDeath.current = false;
        if (deadRef.current) {
          deadRef.current = false;
          setAnim(a => ({ ...a, foe: { name: "walk", seq: a.foe.seq + 1 } }));
        }
      }
    } else dmg.current.foe = 0;
    if (hero.hp !== undefined && had.hero !== undefined) {
      dmg.current.hero += Math.max(0, had.hero - hero.hp);
      if (dmg.current.hero >= (hero.hpStep ?? 1)) {
        dmg.current.hero = 0;
        // Отвечает тварь своим шаром (забег, гильд-босс): тряска героя — на долёту.
        if (!fx?.length && shoots("foe")) fire("foe");
        schedule(heroHit, shoots("foe") ? FLIGHT_MS : 0);
      }
      // Смерть героя симметрична твари: там, где hp доходит до нуля (забег,
      // гильд-босс), играет лента death и остаётся, пока hp не вернётся.
      if (hero.hp <= 0 && had.hero > 0) {
        if (inFlight.current > 0) pendingHeroDeath.current = true;
        else { heroDeadRef.current = true; play("hero", "death"); }
      } else if (hero.hp > 0 && heroDeadRef.current) {
        heroDeadRef.current = false;
        pendingHeroDeath.current = false;
        play("hero", "idle");
      }
    } else dmg.current.hero = 0;
    prevHp.current = { hero: hero.hp, foe: foe.hp };
    // hero/foe — новые объекты каждый рендер, следим именно за числами здоровья
  }, [hero.hp, foe.hp]); // eslint-disable-line react-hooks/exhaustive-deps

  // Смерть на ферме ловится по смене волны, а не по здоровью: killEnemy подставляет
  // следующую тварь в том же тике, и ноль hp в props не появляется. Старый кадр
  // подменяет нового моба до отрисовки (layout-эффект — иначе волна мигнёт кадром),
  // доигрывает стойку до долёта, роняет ленту death и только тогда освобождает место.
  useLayoutEffect(() => {
    const prev = foeCache.current;
    if (foe.id === undefined || foe.node == null) { foeCache.current = null; return; }
    if (prev && prev.id !== foe.id) {
      // Волна сменилась — недолетевшие реакции снимает целиком: тряска и цифра урона,
      // задержанные на полёт снаряда, иначе приземляются на следующего моба, и на
      // глаз выходит, что сильный удар забрал ещё и новую волну.
      clearFlight();
      dmg.current.foe = 0;
      // Старое удержание снимаем всегда: если следующая волна умерла, пока труп
      // предыдущей ещё играл, сцена иначе замирает на старом кадре, пока номера
      // волн убегают вперёд, а новые твари не появляются вовсе.
      for (const t of holdTimers.current) window.clearTimeout(t);
      holdTimers.current.clear();
      heldRef.current = null;
      setHeld(null);
      const ms = Math.min(prev.ms, holdMaxMs ?? Infinity);
      if (ms > 0) {
        heldRef.current = prev.view;
        setHeld(prev.view);
        deadRef.current = true;
        const start = window.setTimeout(() => {
          holdTimers.current.delete(start);
          setAnim(a => ({ ...a, foe: { name: "death", seq: a.foe.seq + 1 } }));
          const off = window.setTimeout(() => {
            holdTimers.current.delete(off);
            heldRef.current = null;
            setHeld(null);
            deadRef.current = false;
            setAnim(a => ({ ...a, foe: { name: "walk", seq: a.foe.seq + 1 } }));
          }, ms);
          holdTimers.current.add(off);
        }, shoots("hero") ? FLIGHT_MS : 0);
        holdTimers.current.add(start);
      }
    }
    foeCache.current = { id: foe.id, view: foe, ms: mobDeathMs(foe.mobKey, !!foe.boss) };
  }, [foe.id, foe.mobKey, foe.boss]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx: AnimCtxValue = { hero: anim.hero, foe: anim.foe, done };

  const side = (s: StageSide, ref: { current: HTMLDivElement | null }, lunge: "lungeR" | "lungeL", isHero: boolean) => {
    // Одиночная тряска по попаданию остаётся: она короткая и совпадает с ударом.
    // Убираем только бесконечные петли — они накладываются на кадры ленты.
    const loops = !hasSheet(s);
    const orb = isHero ? heroOrb : foeOrb;
    const anchor = isHero ? orbRef : foeOrbRef;
    const core = isHero ? orbCoreRef : foeOrbCoreRef;
    return (
      <div
        ref={ref}
        className={`relative z-10 shrink-0 ${s.className ?? "w-24 h-32"} ${loops && !s.as ? "anim-battle-idle" : ""} ${loops && isHero ? "hero-idle" : ""}`}
      >
        {/* Ритм удара показывает снаряд, поэтому бесконечный выпад корпуса только
            мешает: тварь (и героиня с её шаром) выглядит дерганой, а не атакующей. */}
        {loops && s.as && !orb
          ? <div style={{ animation: `${lunge} ${Math.max(0.3, 1 / s.as)}s ease-in-out infinite` }}>{s.node}</div>
          : s.node}
        {/* Фамильяр: узел-якорь нулевого размера катится по эллипсу, внутри него
            сам спрайт шара. Якорь нужен затем, чтобы выстрел брал координаты
            реальной точки, где шар стоит в эту секунду. */}
        {orb && !(s.hp !== undefined && s.hp <= 0) && (
          <div ref={anchor} className={`orb ${isHero ? "" : "orb-foe"}`.trim()}>
            <div ref={core} className="orb-core"
              style={{
                backgroundImage: `url(${orb.url})`,
                filter: `drop-shadow(0 0 7px ${orb.glow})`,
              }} />
          </div>
        )}
        {/* Уровень героя прямо на арене: в бою игрок смотрит на спрайт, а не в шапку,
            и без цифры под ногами «сколько мне ещё до потолка» приходится искать. */}
        {isHero && !!s.level && (
          <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap rounded-md border border-white/10 bg-black/65 px-1.5 py-0.5 text-[9px] font-display leading-none text-fog tabular-nums">
            {s.level} ур.
          </span>
        )}
      </div>
    );
  };

  return (
    <AnimCtx.Provider value={ctx}>
      {/* Бойцы разведены по краям арены: в центре они стояли нос к носу (между
          слотами оставалось 8 px), и цифры урона с выстрелами терялись. Слоты
          фиксированной ширины, поэтому на узком экране минимальный зазор не даёт
          им наехать друг на друга, а на широком расстояние растёт само. */}
      <div ref={stageRef} className={`relative ${height} flex items-end justify-between gap-2 px-5`}>
        {/* Пол арены идёт первым узлом: он абсолютный и без индекса, поэтому
            ложится под tint-подсветку, под ноги бойцам и под числа урона. */}
        <div className="arena-floor" style={{ backgroundImage: ARENA_BG }} />
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: `radial-gradient(420px 240px at 50% 30%, ${tint}1f, transparent 70%)` }} />
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-56 h-6 rounded-full pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${tint}55, transparent 75%)`, filter: "blur(2px)" }} />
        {side(hero, heroRef, "lungeR", true)}
        {vs && <span className={`relative z-10 font-display text-xl select-none ${vs}`}>VS</span>}
        {side(held ?? foe, foeRef, "lungeL", false)}
        {!!bolts.length && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {bolts.map(s => {
              // Комета берётся с той стороны, чей шар стрелял: цвет редкости у
              // героя и статусный цвет у твари не должны путаться на лету.
              const sheet = s.by === "hero" ? heroBolt : foeBolt;
              if (!sheet) return null;
              return (
              <div
                key={s.id}
                className={`sprite-bolt ${s.by === "foe" ? "bolt-foe" : ""}`.trim()}
                style={{
                  backgroundImage: `url(${sheet.url})`,
                  backgroundSize: `${sheet.frames * 100}% 100%`,
                  aspectRatio: `${sheet.cell.w} / ${sheet.cell.h}`,
                  filter: `drop-shadow(0 0 6px ${sheet.glow})`,
                  // Полёт идёт от фактической точки шара к фактической точке цели.
                  "--bx0": `${s.x0}%`,
                  "--by0": `${s.y0}%`,
                  "--bx1": `${s.x1}%`,
                  "--by1": `${s.y1}%`,
                  // Кадры (сгусток → стрела → росчерк) перебирает сама boltFrames:
                  // её отрезки равны числу кадров ленты, steps() сюда не нужен.
                  animation: sheet.frames > 1
                    ? `boltFly ${FLIGHT}s ease-in forwards, boltFrames ${FLIGHT}s linear forwards`
                    : undefined,
                } as CSSProperties}
              />
              );
            })}
          </div>
        )}
        {!!fx?.length && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {fx.map(f => {
              // Цифра урона появляется в тот же миг, что и реакция цели: долёт
              // снаряда той стороны, которая ударила.
              const by = f.kind === "hurt" ? "foe" : isHeroHitKind(f.kind) ? "hero" : null;
              return (
              <span key={f.id} className={`fx-float absolute text-outline ${fxStyle[f.kind] ?? fxStyle.dmg}`}
                style={{
                  left: f.x + "%", top: f.y + "%",
                  animationDelay: by && shoots(by) ? `${FLIGHT_MS}ms` : undefined,
                }}>
                {f.text}
              </span>
              );
            })}
          </div>
        )}
        {/* Каст навыка: вспышка темы на цели, росчерк у ударных и плашка с именем.
            Имя — главное: без него игрок не отличит «Огненный шар» от «Метеора»,
            а цвет сам по себе читается только у новых тем. */}
        {!!skillFx?.length && (
          <div className="absolute inset-0 pointer-events-none z-30">
            {skillFx.map(s => (
              <div key={s.id} className="pointer-events-none">
                <div className={`skill-burst skill-${s.effect}`} style={{ left: `${s.x}%`, top: `${s.y}%` }} />
                {s.motion === "strike" && (
                  <div className={`skill-slash skill-${s.effect}`} style={{ left: `${s.x}%`, top: `${s.y}%` }} />
                )}
                <div className={`skill-badge skill-${s.effect}`}>
                  <span className="skill-badge-name text-outline">
                    <Icon n={s.icon} className="w-3.5 h-3.5 shrink-0" />
                    <span>{s.name}</span>
                  </span>
                  {s.path && PATH_NAME.has(s.path) && (
                    <span className="skill-badge-path">· {PATH_NAME.get(s.path)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {children}
      </div>
    </AnimCtx.Provider>
  );
}
