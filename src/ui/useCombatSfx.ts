import { useEffect, useRef } from "react";
import type { Fx, SkillFx } from "../game/types";
import { combatSoundForEffect, playCombatSound } from "../audio/engine";

/**
 * Озвучка боя по состоянию сцены. Редьюсер кладёт свежий эффект в начало массива,
 * поэтому «появился новый id» равно «событие произошло» — и звук привязан к событию,
 * а не к таймеру. Все боевые экраны (ферма, забег, дуэль, босс, пати) отдают своё
 * состояние в один BattleStage, поэтому одного вызова на сцену хватает на всю игру.
 *
 * Голоса нарочно из разных регистров: «skill» в канале чисел молчит, потому что
 * в этом же тике выходит и запись каста со своим элементом — два звука на одно
 * событие игрок слышал бы как неизвестно что.
 */
export function useCombatSfx(
  fx?: Fx[],
  skillFx?: SkillFx[],
  foeId?: number | string,
  foeHp?: number,
): void {
  const seen = useRef<{ fx: number; cast: number; foe: number | string | undefined; hp: number | undefined }>({
    fx: 0,
    cast: 0,
    foe: foeId,
    hp: foeHp,
  });

  useEffect(() => {
    const f = fx?.[0];
    if (!f || f.id === seen.current.fx) return;
    seen.current.fx = f.id;
    if (f.kind === "crit") playCombatSound("crit");
    else if (f.kind === "dmg") playCombatSound("hit");
    else if (f.kind === "hurt") playCombatSound("hurt");
    else if (f.kind === "heal") playCombatSound("heal");
  }, [fx]);

  useEffect(() => {
    const s = skillFx?.[0];
    if (!s || s.id === seen.current.cast) return;
    seen.current.cast = s.id;
    playCombatSound(combatSoundForEffect(s.effect));
  }, [skillFx]);

  useEffect(() => {
    const prev = seen.current.hp;
    seen.current.hp = foeHp;
    if (prev === undefined || foeHp === undefined) return;
    if (prev > 0 && foeHp <= 0) playCombatSound("kill");
  }, [foeHp]);

  useEffect(() => {
    const prev = seen.current.foe;
    seen.current.foe = foeId;
    if (prev === undefined || foeId === undefined) return;
    if (prev !== foeId) playCombatSound("wave");
  }, [foeId]);
}
