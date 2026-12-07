import { useSyncExternalStore } from "react";
import { SectionTitle } from "./bits";
import { getAudioPrefs, playToastSound, setAudioPrefs, subscribeAudioPrefs, unlockAudio } from "../audio/engine";

/** Панель звука в «Опции»: громкости, мьют и кнопка проверки сигнала. */
export function SoundSeg() {
  // useSyncExternalStore, а не локальный стейт: настройки живут в движке
  // (localStorage) и не должны теряться при перерендере экрана опций.
  const prefs = useSyncExternalStore(subscribeAudioPrefs, getAudioPrefs, getAudioPrefs);
  return (
    <div className="bg-abyss/60 border border-line/60 rounded-xl p-3">
      <SectionTitle icon="spark" right={
        <button onClick={() => setAudioPrefs({ muted: !prefs.muted })}
          className={`btn ${prefs.muted ? "btn-dark" : "btn-arc"} px-2.5 py-1 text-[10px]`}>
          {prefs.muted ? "ЗВУК ВЫКЛ" : "ЗВУК ВКЛ"}
        </button>
      }>ЗВУК</SectionTitle>
      <div className="space-y-2.5">
        {([["music", "Музыка"], ["sfx", "Эффекты"]] as const).map(([key, label]) => (
          <div key={key}>
            <div className="flex items-center justify-between text-[10px] text-dim mb-1">
              <span>{label}</span>
              <span className="text-fog tabular-nums">{Math.round(prefs[key] * 100)}%</span>
            </div>
            <input type="range" min={0} max={100} value={Math.round(prefs[key] * 100)}
              onChange={e => setAudioPrefs({ [key]: Number(e.target.value) / 100 })}
              className="w-full accent-gold h-1.5" aria-label={`Громкость: ${label}`} />
          </div>
        ))}
      </div>
      <button onClick={() => { unlockAudio(); playToastSound("gem", true); }}
        className="btn btn-dark w-full mt-2.5 py-2 text-[11px]">ПРОВЕРИТЬ ЗВУК</button>
    </div>
  );
}
