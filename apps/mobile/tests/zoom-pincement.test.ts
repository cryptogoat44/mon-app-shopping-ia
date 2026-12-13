import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Retours du fondateur du 14 décembre 2026 (enregistrement de 00:37 et ses mots) :
// - « quand je lâche les deux doigts et non un, comme pour les photos des résultats […] je veux que la vidéo revienne
//   en ×1 toute seule de manière fluide et progressive mais rapidement » ;
// - « Une autre pièce » : la vidéo rouverte au moment spotté montrait le début de la vidéo tant qu'on ne relançait pas.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const ZOOM = read("src", "components", "zoom-trace.tsx");
const VIEWER = read("src", "components", "image-viewer.tsx");
const SPOT = read("src", "components", "official-spot.tsx");

describe("le pincement dans le lecteur : un coup d'œil qui revient seul à ×1", () => {
  it("le même ressort que les photos des résultats", () => {
    expect(ZOOM).toContain("export const PINCH_RETURN_SPRING = { stiffness: 260, damping: 26, mass: 1 } as const;");
    expect(VIEWER).toContain("const RETURN_SPRING = { stiffness: 260, damping: 26, mass: 1 } as const;");
    expect(ZOOM).toContain("Animated.spring(value, { toValue, useNativeDriver: true, ...PINCH_RETURN_SPRING })");
  });

  it("le retour attend que les DEUX doigts soient levés (React Native annonce la fin dès le premier)", () => {
    expect(ZOOM).toContain("if (event.nativeEvent.touches.length > 0) {");
    expect(ZOOM).toContain("awaitingLift.current = true;");
    expect(ZOOM).toContain("if (awaitingLift.current && event.nativeEvent.touches.length === 0) finishPinch.current();");
    expect(ZOOM).toContain("onTouchEnd={liftEnded} onTouchCancel={liftEnded}");
    // Le filet : un doigt dont la levée n'arrive jamais.
    expect(ZOOM).toContain("liftBackstop.current = setTimeout(() => finishPinch.current(), PINCH_LIFT_BACKSTOP_MS);");
  });

  it("la pastille « ×2 · touchez deux fois pour revenir » ne s'affiche jamais pendant un pincement", () => {
    expect(ZOOM).toContain("{zoomedNow && !pinching ? (");
  });
});

describe("vidéo Instagram rouverte au moment spotté", () => {
  it("sa copie reste l'image de la pause jusqu'à la lecture (aucune prise de la carte avant)", () => {
    expect(SPOT).toContain('if (platform === "instagram" && canPlay && posedRef.current?.early) return;');
  });
});
