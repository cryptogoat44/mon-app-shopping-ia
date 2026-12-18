import { describe, expect, it } from "vitest";
import { keepMarksTogether } from "../src/lib/format";

// Relecture du lot 6 (18 décembre 2026) : dans une bulle, « ? » ne part plus seul à la ligne ; « 129 € » reste entier.
describe("keepMarksTogether (lib/format.ts) : la ponctuation haute reste avec le mot", () => {
  it("rend insécable l'espace avant ? ! : ; » € %", () => {
    expect(keepMarksTogether("Elle existe en 38 ?")).toBe("Elle existe en 38\u00a0?");
    expect(keepMarksTogether("Trop belle ! Regarde : 129 € ; -20 %")).toBe("Trop belle\u00a0! Regarde\u00a0: 129\u00a0€\u00a0; -20\u00a0%");
    expect(keepMarksTogether("« Super »")).toBe("«\u00a0Super\u00a0»");
  });
  it("ne touche à rien d'autre", () => {
    expect(keepMarksTogether("Oui, de 36 à 44. Et ce sac?")).toBe("Oui, de 36 à 44. Et ce sac?");
    expect(keepMarksTogether("https://exemple.fr/a?b=1")).toBe("https://exemple.fr/a?b=1");
    expect(keepMarksTogether("")).toBe("");
  });
});
