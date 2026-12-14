import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Enregistrement du fondateur du 14 décembre 2026, 00:56 (« des espèces de flashs blancs qui sont de part et d'autre de
// l'écran », entre 5,5 et 7,75 s) : mesuré image par image, à 6,0 s, pendant 4 images, un fond de plinthe plus large que
// le cadre de la vidéo. La couche de tracé se posait sur le lecteur sans connaître sa largeur et dessinait, en attendant
// sa mesure, son fond d'attente sur toute la largeur. Sur le lecteur (TikTok, Instagram, vidéos et photos), rien n'est
// plus dessiné avant la mesure.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const TRACE = read("src", "components", "trace-layer.tsx");
const ZOOM = read("src", "components", "zoom-trace.tsx");

describe("préparation du lecteur : aucun fond plus large que le cadre", () => {
  it("le lecteur pose la couche de tracé sans fond d'attente", () => {
    expect(ZOOM).toContain("placeholder={false}");
    expect(TRACE).toContain("imageBox || !placeholder ? null : styles.waiting");
    expect(TRACE).toContain("imageBox || placeholder ? null : styles.unmeasured,");
    expect(TRACE).toContain("unmeasured: { opacity: 0 },");
  });

  it("l'écran où l'on entoure une photo garde son fond d'attente (par défaut)", () => {
    expect(TRACE).toContain("  placeholder = true,");
    expect(read("src", "components", "piece-tracer.tsx")).not.toContain("placeholder={false}");
  });
});
