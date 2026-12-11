import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Fx, SkillFx } from "../game/types";
import { AnimCtx, type AnimCtxValue, type SideAnim } from "./SpriteAnim";
import { boltSheet, heroSheet, mobSheet, mobDeathMs, orbSheet, skillShot, type AnimName, type Flight } from "../game/spriteAnims";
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

/**
 * Время полёта по траектории в миллисекундах: из него же считается длительность
 * анимации (см. `s.ms` ниже), иначе реакция цели прилетает раньше или позже
 * долёта. Стрела лёгкая и проходит арену быстрее, камень с неба идёт дольше — у
 * всего один смысл: число и тряска появляются там, где снаряд коснулся корпуса.
 */
const FLIGHT_MS: Record<Flight, number> = { straight: 170, arc: 220, fall: 310 };
/**
 * Снаряд навыка обязан лететь медленнее кометы автоатаки:
 * «Огненный шар» за 170 мс выглядит ещё одним ударом руки, и тогда вся ветка
 * прока навыков ничего не стоит на глаз. Те же траектории, окно шире.
 */
const SKILL_FLIGHT_MS: Record<Flight, number> = { straight: 260, arc: 340, fall: 460 };
/** Ключ полёта: стрела идёт по нитке, магия — дугой, камень падает сверху. */
const FLY_KEY: Record<Flight, string> = { straight: "boltFly", arc: "boltArc", fall: "boltFall" };
/** Стрела не разгоняется, камень наоборот: тяжёлый снаряд начинает медленно. */
const FLIGHT_EASE: Record<Flight, string> = { straight: "linear", arc: "ease-in", fall: "ease-in" };
/** Комета автоатаки летит по дуге: её время — прежняя константа полёта. */
const ORB_FLIGHT: Flight = "arc";
const ORB_MS = FLIGHT_MS[ORB_FLIGHT];

/**
 * Сколько трупов ещё показывать, пока их не перелистнули: редьюсер убивает не
 * больше одной твари за тик (100 мс), то есть до десяти волн в секунду, а сцена
 * играет смерть ~0.6 с. Без очереди новая волна просто перематывала бы
 * предыдущую, и номера убегали вперёд на глазах.
 */
const DEATH_QUEUE = 2;
/** Меньше этого труп на сцене не держим: волна, исчезнувшая за треть секунды,
    не читается как убитая — ровно та проблема, из-за которой номера прыгали. */
const DEATH_MIN_MS = 300;
/** Пауза между «упал» и «вошла следующая»: без неё трупы сливаются в мелькание. */
const DEATH_GAP_MS = 120;
/** Плашка с номером волны живёт ровно окно входа твари. */
const PLAQUE_MS = 700;

/** Чем стреляем: набор кадров с темой — комета редкости или снаряд навыка. */
interface ShotProj {
  url: string;
  frames: number;
  cell: { w: number; h: number };
  glow: string;
  filter?: string;
  flight: Flight;
  skill?: boolean;
}

/** Один выстрел: стартует там, где в эту секунду висит шар, прилетает в цель. */
interface Shot extends ShotProj {
  id: number;
  by: "hero" | "foe";
  x0: number; y0: number; x1: number; y1: number;
  ms: number;
}

/**
 * Пол арены — один на все зоны, различает их только tint-подсветка. Путь собран
 * из BASE_URL, как у лент спрайтов: сборка идёт с base: "./", и абсолютный url
 * внутри CSS на VK-хостинге перестал бы грузиться.
 */
const ARENA_BG = `url("${import.meta.env.BASE_URL}bg/arena.jpg")`;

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
  burning,
  onPlaque,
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
  /** Цель горит: у горения нет своего удара-числа каждый тик, поэтому его
      показывает сам корпус — иначе «чем это убило» остаётся загадкой. */
  burning?: boolean;
  /** Кадр сообщил, чей номер волны сейчас показывать: экран рисует плашку по
      нему, а не по живому счётчику, который на сильном билде убегает вперёд. */
  onPlaque?: (id: number | string | null) => void;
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
  // Очередь трупов: убитые, пока на сцене лежал предыдущий. Сверху — самый
  // свежий; когда очередь переполняется, старый кадр выбрасываем и догоняем.
  const queue = useRef<{ id: number | string; view: StageSide; ms: number }[]>([]);
  const plaqueRef = useRef<number | string | null>(null);
  const onPlaqueRef = useRef(onPlaque);
  const liveIdRef = useRef<number | string | null>(null);
  const lastSkill = useRef(0);
  const lastDeathAt = useRef(0);
  onPlaqueRef.current = onPlaque;
  liveIdRef.current = foe.id ?? null;

  /** Номер волны на плашке = тот моб, что реально стоит на сцене живой. Экран сам
      счётчик не рисует: на сильном билде он убегает вперёд на несколько волн, и
      игрок видит «11 · 12 · 13» там, где на арене успела постоять одна тварь. */
  const plaque = (id: number | string | null) => {
    if (plaqueRef.current === id) return;
    plaqueRef.current = id;
    onPlaqueRef.current?.(id);
    if (id !== null) {
      const t = window.setTimeout(() => {
        holdTimers.current.delete(t);
        plaque(null);
      }, PLAQUE_MS);
      holdTimers.current.add(t);
    }
  };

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
  //
  // Касты, которых игрок ещё не видел: они стреляют своим снарядом по теме,
  // поэтому синяя цифра навыка не получает комету редкости поверх.
  const freshCast = (skillFx ?? []).filter(s => s.id > lastSkill.current);
  const castFlight: Flight = freshCast.length
    ? skillShot(freshCast[0].effect, freshCast[0].icon)?.flight ?? ORB_FLIGHT
    : ORB_FLIGHT;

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
    queue.current = [];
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
   *  орбите, точка живая), цель — середина корпуса того, по кому бьём. Без
   *  измеряемых узлов остаётся грубая пара процентов: лучше неточный выстрел,
   *  чем молчание. `proj` задаёт снаряд: комету редкости или тему навыка. */
  const spawn = (by: "hero" | "foe", proj: ShotProj) => {
    const stage = stageRef.current;
    const from = by === "hero" ? orbRef.current : foeOrbRef.current;
    const core = by === "hero" ? orbCoreRef.current : foeOrbCoreRef.current;
    const to = by === "hero" ? foeRef.current : heroRef.current;
    const ms = (proj.skill ? SKILL_FLIGHT_MS : FLIGHT_MS)[proj.flight];
    const shot: Shot = {
      id: ++boltSeq.current, by, ...proj, ms,
      x0: by === "hero" ? 16 : 82, y0: 42, x1: by === "hero" ? 82 : 16, y1: 45,
    };
    if (stage && from && to && stage.offsetWidth && stage.offsetHeight) {
      const box = stage.getBoundingClientRect();
      // Якорь орбиты — точка нулевого размера: её rect и есть центр шара.
      const a = share(from, box, 0.5, 0.5);
      const b = share(to, box, 0.5, by === "hero" ? 0.45 : 0.5);
      if (proj.flight === "fall") {
        // Камень падает на цель, а не летит через арену: старт над ней.
        shot.x0 = b.x + 7; shot.y0 = -14; shot.x1 = b.x; shot.y1 = b.y;
      } else {
        shot.x0 = a.x; shot.y0 = a.y; shot.x1 = b.x; shot.y1 = b.y;
      }
    }
    setBolts(bs => [...bs.slice(-6), shot]);
    window.setTimeout(() => setBolts(bs => bs.filter(x => x.id !== shot.id)), ms + 60);
    // У падающего снаряда шара-источника нет — выпускать в орбите нечего.
    if (proj.flight !== "fall") punch(core, "orb-fire");
    return ms;
  };

  /** Комета автоатаки/ответа: снаряд редкости той стороны, что ударила. */
  const fire = (by: "hero" | "foe") => {
    const sheet = by === "hero" ? heroBolt : foeBolt;
    if (!sheet) return 0;
    return spawn(by, { url: sheet.url, frames: sheet.frames, cell: sheet.cell, glow: sheet.glow, flight: ORB_FLIGHT });
  };

  /**
   * Навык или прок: свой снаряд по теме, а не комета редкости. Залп и шквал
   * идут серией с интервалом — у «Ливня стрел» восемь попаданий, и одна стрела
   * на восьмерых читается как баг.
   */
  const castShot = (s: SkillFx) => {
    const proj = skillShot(s.effect, s.icon);
    if (!proj) return;
    const n = s.motion === "barrage" ? 4 : s.motion === "salvo" ? 3 : 1;
    const step = s.motion === "barrage" ? 55 : 80;
    for (let i = 0; i < n; i++) {
      const shoot = () => {
        const ms = spawn("hero", {
          url: proj.url, frames: proj.frames, cell: proj.cell, glow: proj.glow,
          filter: proj.filter, flight: proj.flight, skill: true,
        });
        // Реакция цели — на долёт, а не на выстрел: моб дёргается, когда в него
        // попало, и умирает ровно в тот кадр, когда снаряд коснулся корпуса.
        schedule(() => foeHit(true), ms);
      };
      if (i === 0) shoot();
      else {
        const t = window.setTimeout(() => { flightTimers.current.delete(t); shoot(); }, i * step);
        flightTimers.current.add(t);
      }
    }
  };

  /** Есть ли у стороны свой снаряд: без шара удар показывает корпус, и задержка
      реакции тогда не нужна. */
  const shoots = (by: "hero" | "foe") => (by === "hero" ? heroBolt : foeBolt) !== null;

  // Трясётся тот, по кому попали. В редьюсере «hurt» — урон по герою,
  // «dmg»/«crit» — урон героя по твари.
  useEffect(() => {
    if (!fx?.length) { clearFlight(); return; }
    // За один тик редьюсер выкладывает и урон, и золото, а «fx[0]» — это всегда
    // последняя цифра: за золотой плашкой комета автоатаки не вылетала вовсе,
    // хотя задержку числа на её полёт редьюсер всё равно платил. Ищем новый
    // удар среди всех свежих, а не только на верхнем краю списка.
    const fresh = fx.filter(x => x.id > lastFx.current);
    if (!fresh.length) return;
    lastFx.current = Math.max(lastFx.current, ...fresh.map(x => x.id));
    const f = fresh.find(x => isHeroHitKind(x.kind) || x.kind === "hurt");
    if (!f) return;
    // Синяя цифра навыка летит своим снарядом из канала кастов: комета редкости
    // поверх него превращает каст в два выстрела.
    const themed = f.kind === "skill" && freshCast.length > 0;
    if (f.kind === "hurt") {
      // У твари корпуса не дёргается: удар делает её шар, а тряска героя приходит
      // на долёт — иначе дёрганье опережает комету и читается как получение урона
      // до выстрела.
      if (shoots("foe")) fire("foe");
      schedule(heroHit, shoots("foe") ? ORB_MS : 0);
    } else if (isHeroHitKind(f.kind)) {
      if (themed) return;
      // Стреляет фамильяр: корпус героя остаётся в стойке, удар — это выпад
      // шара вперёд и комета от него к цели.
      if (shoots("hero")) fire("hero");
      schedule(() => foeHit(true), shoots("hero") ? ORB_MS : 0);
    }
    // rarity и ленты — константы экрана, следим за fx
  }, [fx]); // eslint-disable-line react-hooks/exhaustive-deps

  // Касты и проки идут своим каналом: у них своя тема, свой снаряд и своя
  // серия, а редьюсер умеет выдать два прока за тик. Эффект объявлен после
  // обработчика fx, поэтому синяя цифра навыка уже уступила ему место.
  useEffect(() => {
    for (const s of freshCast) {
      lastSkill.current = Math.max(lastSkill.current, s.id);
      castShot(s);
    }
  }, [skillFx]); // eslint-disable-line react-hooks/exhaustive-deps

  // Снаряд и шар приходят фоном, а не объектом img: картинка не начнёт грузиться,
  // пока не появится первый выстрел, — прогреваем её сразу. Ссылка на объект
  // ленты рождается каждый рендер, поэтому следим за адресом, а не за ним.
  const sheetUrls = [heroBolt?.url, heroOrb?.url, foeBolt?.url, foeOrb?.url,
    skillShot("fire", "flame")?.url, skillShot("arrow", "arrow")?.url].map(u => u ?? "").join(",");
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
        schedule(() => foeHit(false), shoots("hero") ? ORB_MS : 0);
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
        schedule(heroHit, shoots("foe") ? ORB_MS : 0);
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

  /**
   * Показать труп: кадр держится на сцене, лента death (или растворение для
   * статичного моба) доигрывает, затем сцена освобождается под следующую волну
   * или под следующий труп из очереди. Плашку номера не поднимаем: умирает
   * прошлая волна, а новая войдёт, только освободив место.
   */
  const playDeath = (entry: { id: number | string; view: StageSide; ms: number }) => {
    heldRef.current = entry.view;
    setHeld(entry.view);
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
        const next = queue.current.shift();
        if (next) {
          // Пауза между «упал» и «вошла следующая»: без неё трупы сливаются в
          // мелькание, и глаз не успевает собрать, что волн было несколько.
          const t = window.setTimeout(() => { holdTimers.current.delete(t); playDeath(next); }, DEATH_GAP_MS);
          holdTimers.current.add(t);
        } else plaque(liveIdRef.current);
      }, entry.ms);
      holdTimers.current.add(off);
    }, shoots("hero") ? ORB_MS : 0);
    holdTimers.current.add(start);
  };

  // Смерть на ферме ловится по смене волны, а не по здоровью: killEnemy подставляет
  // следующую тварь в том же тике, и ноль hp в props не появляется. Старый кадр
  // подменяет нового моба до отрисовки (layout-эффект — иначе волна мигнёт кадром),
  // доигрывает стойку до долёта, роняет ленту death и только тогда освобождает место.
  useLayoutEffect(() => {
    const prev = foeCache.current;
    if (foe.id === undefined || foe.node == null) {
      foeCache.current = null;
      queue.current = [];
      plaque(null);
      return;
    }
    if (prev && prev.id !== foe.id) {
      // Волна сменилась — недолетевшие реакции снимает целиком: тряска и цифра урона,
      // задержанные на полёт снаряда, иначе приземляются на следующего моба, и на
      // глаз выходит, что сильный удар забрал ещё и новую волну.
      clearFlight();
      dmg.current.foe = 0;
      // Ритм смертей диктует потолок: труп держим чуть меньше, чем редьюсер
      // успевает убить следующую волну. Иначе очередь растягивается, а номера
      // волн всё равно начинают прыгать — уже через пропажу тварей с экрана.
      const now = performance.now();
      const beat = lastDeathAt.current ? now - lastDeathAt.current : Infinity;
      lastDeathAt.current = now;
      const lead = shoots("hero") ? ORB_MS : 0;
      const cap = beat === Infinity ? Infinity : Math.max(DEATH_MIN_MS, beat - DEATH_GAP_MS - lead);
      const ms = Math.min(prev.ms, holdMaxMs ?? Infinity, cap);
      const entry = { id: prev.id, view: prev.view, ms };
      if (ms > 0 && heldRef.current) {
        // Труп предыдущей волны ещё лежит: этот ждёт своей очереди, самый
        // старый выбрасываем — сцена догоняет редьюсер, а не тормозит его.
        queue.current = [...queue.current, entry].slice(-DEATH_QUEUE);
      } else if (ms > 0) {
        queue.current = [];
        playDeath(entry);
      } else if (queue.current.length) {
        queue.current = [...queue.current, entry].slice(-DEATH_QUEUE);
      }
    }
    if (!heldRef.current) plaque(foe.id);
    foeCache.current = { id: foe.id, view: foe, ms: mobDeathMs(foe.mobKey, !!foe.boss) };
  }, [foe.id, foe.mobKey, foe.boss]); // eslint-disable-line react-hooks/exhaustive-deps

  const ctx: AnimCtxValue = { hero: anim.hero, foe: anim.foe, done };

  const side = (s: StageSide, ref: { current: HTMLDivElement | null }, lunge: "lungeR" | "lungeL", isHero: boolean, dying?: boolean) => {
    // Одиночная тряска по попаданию остаётся: она короткая и совпадает с ударом.
    // Убираем только бесконечные петли — они накладываются на кадры ленты.
    const loops = !hasSheet(s);
    const orb = isHero ? heroOrb : foeOrb;
    const anchor = isHero ? orbRef : foeOrbRef;
    const core = isHero ? orbCoreRef : foeOrbCoreRef;
    // Ритм удара показывает снаряд, поэтому бесконечный выпад корпуса только
    // мешает: тварь (и героиня с её шаром) выглядит дерганой, а не атакующей.
    const body = loops && s.as && !orb
      ? <div style={{ animation: `${lunge} ${Math.max(0.3, 1 / s.as)}s ease-in-out infinite` }}>{s.node}</div>
      : s.node;
    // У моба без покадровой ленты смерть показывает CSS-растворение, иначе труп
    // выглядит живым: редьюсер уже убил, а на экране ничего не происходит.
    const state = !isHero
      ? dying ? (hasSheet(s) ? "" : "mob-dissolve") : burning ? "mob-burning" : ""
      : "";
    return (
      <div
        ref={ref}
        className={`relative z-10 shrink-0 ${s.className ?? "w-24 h-32"} ${loops && !s.as ? "anim-battle-idle" : ""} ${loops && isHero ? "hero-idle" : ""}`}
      >
        {state ? <div className={state}>{body}</div> : body}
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
        {side(held ?? foe, foeRef, "lungeL", false, !!held)}
        {!!bolts.length && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {bolts.map(s => (
              <div
                key={s.id}
                className={`sprite-bolt ${s.by === "foe" ? "bolt-foe" : ""} ${s.skill ? "bolt-skill" : ""}`.trim()}
                style={{
                  backgroundImage: `url(${s.url})`,
                  backgroundSize: `${s.frames * 100}% 100%`,
                  aspectRatio: `${s.cell.w} / ${s.cell.h}`,
                  // Тема навыка красит свой снаряд; комета редкости цвета не меняет.
                  filter: s.filter
                    ? `${s.filter} drop-shadow(0 0 7px ${s.glow})`
                    : `drop-shadow(0 0 6px ${s.glow})`,
                  // Полёт идёт от фактической точки шара к фактической точке цели.
                  "--bx0": `${s.x0}%`,
                  "--by0": `${s.y0}%`,
                  "--bx1": `${s.x1}%`,
                  "--by1": `${s.y1}%`,
                  // Кадры (сгусток → стрела → росчерк) перебирает сама boltFrames:
                  // её отрезки равны числу кадров ленты, steps() сюда не нужен.
                  animation: s.frames > 1
                    ? `${FLY_KEY[s.flight]} ${s.ms / 1000}s ${FLIGHT_EASE[s.flight]} forwards, boltFrames ${s.ms / 1000}s linear forwards`
                    : undefined,
                } as CSSProperties}
              />
            ))}
          </div>
        )}
        {!!fx?.length && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {fx.map(f => {
              // Цифра урона появляется в тот же миг, что и реакция цели: долёт
              // снаряда той стороны, которая ударила. Навык летит своей траекторией,
              // поэтому и ждёт своего времени.
              const by = f.kind === "hurt" ? "foe" : isHeroHitKind(f.kind) ? "hero" : null;
              const delay = !by || !shoots(by) ? undefined
                : `${f.kind === "skill" && freshCast.length ? SKILL_FLIGHT_MS[castFlight] : ORB_MS}ms`;
              return (
              <span key={f.id} className={`fx-float absolute text-outline ${fxStyle[f.kind] ?? fxStyle.dmg}`}
                style={{
                  left: f.x + "%", top: f.y + "%",
                  animationDelay: delay,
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
            {skillFx.map(s => {
              // Вспышка и росчерк — на долёту снаряда, плашка имени сразу: каст
              // игрок видит в момент нажатия, а результат — когда попало.
              const shot = skillShot(s.effect, s.icon);
              const impact = shot ? `${SKILL_FLIGHT_MS[shot.flight]}ms` : undefined;
              return (
              <div key={s.id} className="pointer-events-none">
                <div className={`skill-burst skill-${s.effect}`}
                  style={{ left: `${s.x}%`, top: `${s.y}%`, animationDelay: impact }} />
                {s.motion === "strike" && (
                  <div className={`skill-slash skill-${s.effect}`}
                    style={{ left: `${s.x}%`, top: `${s.y}%`, animationDelay: impact }} />
                )}
                <div className={`skill-badge skill-${s.effect}${s.proc ? " skill-badge-proc" : ""}`}>
                  <span className="skill-badge-name text-outline">
                    <Icon n={s.icon} className="w-3.5 h-3.5 shrink-0" />
                    <span>{s.name}</span>
                  </span>
                  {s.path && PATH_NAME.has(s.path) && (
                    <span className="skill-badge-path">· {PATH_NAME.get(s.path)}</span>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        )}
        {children}
      </div>
    </AnimCtx.Provider>
  );
}
