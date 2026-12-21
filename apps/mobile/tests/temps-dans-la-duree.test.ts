import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatFineTime, formatPreciseTime, timeWithinDuration } from "../src/lib/player-state";

// Recette du build 12 dans le simulateur (17 décembre 2026, point 56 : « Instagram, en pause en fin de vidéo, le compteur
// affiche 0:13,30 / 0:13 ») : le temps montré sous un lecteur n'est jamais après la durée montrée. Il est borné par la
// durée, et la durée s'écrit à la même précision que lui (au centième sous les pas fins, au dixième ailleurs).

const CONTROLS = readFileSync(join(__dirname, "..", "src", "components", "player-controls.tsx"), "utf8");

describe("le temps montré n'est jamais après la durée (point 56)", () => {
  it("timeWithinDuration : borné par la durée connue, jamais négatif ; durée inconnue : borné à 0 seulement", () => {
    expect(timeWithinDuration(13.3, 13.29)).toBe(13.29);
    expect(timeWithinDuration(7.45, 13.29)).toBe(7.45);
    expect(timeWithinDuration(-0.2, 13.29)).toBe(0);
    expect(timeWithinDuration(Number.NaN, 13.29)).toBe(0);
    expect(timeWithinDuration(13.3, null)).toBe(13.3);
    expect(timeWithinDuration(13.3, 0)).toBe(13.3);
  });

  it("en fin de vidéo, la même précision des deux côtés : le temps ne dépasse jamais la durée écrite", () => {
    for (const [time, duration] of [
      [13.3, 13.3],
      [13.34, 13.3],
      [13.299, 13.3],
      [15, 14.98],
    ] as const) {
      const shown = timeWithinDuration(time, duration);
      const fine = [formatFineTime(shown, "fr"), formatFineTime(duration, "fr")];
      expect(fine[0] <= fine[1], fine.join(" / ")).toBe(true);
      const tenths = [formatPreciseTime(shown, "fr"), formatPreciseTime(duration, "fr")];
      expect(tenths[0] <= tenths[1], tenths.join(" / ")).toBe(true);
    }
    expect(`${formatFineTime(timeWithinDuration(13.3, 13.3), "fr")} / ${formatFineTime(13.3, "fr")}`).toBe("0:13,30 / 0:13,30");
  });

  it("la barre : le temps montré borné (rangée, bulle, ouverture, temps du lecteur) ; la durée au même format que lui", () => {
    expect(CONTROLS).toContain("const shown = useRef(timeWithinDuration(p.currentTime ?? 0, p.duration));");
    expect(CONTROLS).toContain("const at = timeWithinDuration(seconds, duration);");
    expect(CONTROLS).toContain("const current = timeWithinDuration(p.currentTime ?? 0, p.duration);");
    expect(CONTROLS).toContain("{` / ${timeLabel(total, fine)}`}");
    expect(CONTROLS).not.toContain("formatPlayerTime(total)");
    expect(CONTROLS).not.toContain("formatPlayerTime(p.duration)");
    expect(CONTROLS).toContain("fine ? formatFineTime(p.duration, locale) : formatPreciseTime(p.duration, locale)");
  });

  it("la rangée plus longue rapetisse un peu plus au centième (grand texte) plutôt que d'être coupée ; plafond du texte inchangé", () => {
    expect(CONTROLS).toContain("numberOfLines={1} adjustsFontSizeToFit minimumFontScale={fine ? 0.6 : 0.75} maxFontSizeMultiplier={TIME_MAX_FONT_SCALE}>");
    expect(CONTROLS).toContain("export const TIME_MAX_FONT_SCALE = 1.4;");
  });
});
