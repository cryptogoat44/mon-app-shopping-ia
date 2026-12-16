import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { officialFrame } from "../src/lib/official-layout";

// Build 10, décision du fondateur du 10 décembre 2026 sur la publication mêlée (photos et vidéo) : « A d'accord […] je
// veux que ce soit bien fait, fluide et que ça ne change pas le format en passant de photo à vidéo ». Les points, et
// sous un élément vidéo les commandes de la vidéo ; un cadre de taille FIXE, de l'attente jusqu'au dernier élément.

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const GATE = read("src", "components", "official-gate.tsx");
const SPOT = read("src", "components", "official-spot.tsx");

describe("publication mêlée : un cadre de taille fixe", () => {
  it("son cadre est plus bas que celui des photos seules (la place des commandes de la vidéo sous les points)", () => {
    const photos = officialFrame(390, 844 - 47 - 34, "photos");
    const mixed = officialFrame(390, 844 - 47 - 34, "photos", true);
    expect(mixed.height).toBeLessThan(photos.height);
  });

  it("l'attente reprend le cadre et la place de la barre du lecteur quand la pré-lecture a lu une publication mêlée", () => {
    expect(GATE).toContain('mixed={guess === "mixed"}');
    // Build 11 : le cadre de l'attente au format lu par la pré-lecture, comme le lecteur qui prendra sa place.
    expect(GATE).toContain('const frame = useFrame(kind, mixed && kind === "photos", aspect);');
    expect(GATE).toContain("return officialFrame(width - insets.left - insets.right, height - insets.top - insets.bottom, kind, mixed, aspect);");
    expect(GATE).toContain("{mixed ? <View style={styles.reserved} /> : null}");
    expect(GATE).toContain("reserved: { height: CONTROLS_HEIGHT },");
  });

  it("dans le lecteur : le même cadre pour chaque élément ; sous une photo, la place des commandes reste réservée", () => {
    // Build 11 : au format de la publication, lu par la pré-lecture avant l'ouverture (croquis 20).
    expect(SPOT).toContain("const open = officialFrame(windowWidth - insets.left - insets.right, available, tk.kind, tk.mixed, tk.postAspect);");
    expect(SPOT).toContain("{canPlay ? playerControls : tk.mixed ? <View style={styles.reserved} /> : null}");
    expect(SPOT).toContain("reserved: { height: CONTROLS_HEIGHT },");
    // La sorte « mêlée » vient de la pré-lecture tant que la page n'a rien dit, puis de la page (avant le voile levé).
    expect(read("src", "lib", "use-official-driver.ts")).toContain('const mixed = mixedSeen.current || (!pageSaid && input.guess === "mixed");');
  });
});
