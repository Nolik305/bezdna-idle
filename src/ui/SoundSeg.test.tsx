import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SoundSeg } from "./SoundSeg";

describe("SoundSeg", () => {
  it("рисует панель звука с заголовком, слайдерами и кнопкой проверки", () => {
    const html = renderToStaticMarkup(<SoundSeg />);
    expect(html).toContain("ЗВУК");
    expect(html).toContain("Музыка");
    expect(html).toContain("Эффекты");
    expect(html).toContain("ПРОВЕРИТЬ ЗВУК");
    expect(html).toContain("Громкость: Музыка");
    expect(html).toContain("Громкость: Эффекты");
    expect(html.match(/type="range"/g)?.length).toBe(2);
  });

  it("по умолчанию звук включён", () => {
    const html = renderToStaticMarkup(<SoundSeg />);
    expect(html).toContain("ЗВУК ВКЛ");
    expect(html).not.toContain("ЗВУК ВЫКЛ");
  });
});
