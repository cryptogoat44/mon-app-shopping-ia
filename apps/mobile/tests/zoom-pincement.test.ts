import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { spring } from "../src/theme/motion";

// Retours du fondateur du 14 décembre 2026 (enregistrement de 00:37 et ses mots) :
// - le zoom revenant seul à ×1 au lever des doigts (essayé le 14 décembre à 00:37), puis, à 00:56 : « l'utilité de ça,
//   c'était surtout de pouvoir zoomer et après entourer » → retour au zoom tenu, avec un retour à ×1 « fluide et
//   progressive mais rapidement » (le ressort des photos des résultats) ;
// - « Une autre pièce » : la vidéo rouverte au moment spotté montrait le début de la vidéo tant qu'on ne relançait pas.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const ZOOM = read("src", "components", "zoom-trace.tsx");
const VIEWER = read("src", "components", "image-viewer.tsx");
const SPOT = read("src", "components", "official-spot.tsx");

describe("le zoom dans le lecteur : tenu pour entourer, retour à ×1 adouci", () => {
  it("le pincement garde l'image agrandie (modèle d'avant, choisi par le fondateur le 14 décembre : on agrandit pour entourer)", () => {
    expect(ZOOM).toContain("const settled = pinchEnd(transform.current);");
    expect(ZOOM).not.toContain("awaitingLift");
    // Agrandie : la pastille dit comment revenir.
    expect(ZOOM).toContain("{zoomedNow ? (");
  });

  it("le retour à ×1 (deux touchers, zone tracée) prend le ressort des photos des résultats", () => {
    expect(ZOOM).toContain("export const ZOOM_RETURN_SPRING = { stiffness: 260, damping: 26, mass: 1 } as const;");
    // Grammaire commune du mouvement (theme/motion.ts) : le ressort du retour au repos, aux valeurs du zoom validé.
    expect(VIEWER).toContain("const RETURN_SPRING = spring.settle;");
    expect(spring.settle).toEqual({ stiffness: 260, damping: 26, mass: 1 });
    expect(ZOOM).toContain(": Animated.spring(value, { toValue, useNativeDriver: true, ...ZOOM_RETURN_SPRING });");
  });
});

describe("vidéo Instagram rouverte au moment spotté", () => {
  it("sa copie reste l'image de la pause jusqu'à la lecture (aucune prise de la carte avant)", () => {
    expect(SPOT).toContain('if (platform === "instagram" && canPlay && posedRef.current?.early) return;');
  });
});
