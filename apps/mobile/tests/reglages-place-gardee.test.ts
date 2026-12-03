import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { forgetSettingsPlace, keepSettingsPlace, keptSettingsPlace, restoredScrollY } from "../src/lib/settings-scroll";

// Retours du build 5 (demande 2) : changer la langue ou l'apparence recrée
// l'écran Réglages ; le bloc touché revient à la même distance du haut de
// l'écran au lieu de repartir tout en haut.
const src = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");

afterEach(() => forgetSettingsPlace());

describe("Réglages : la place du bloc touché", () => {
  const PHONE = 716;

  it("« Apparence » à 1 480 points, page défilée à 900 : après remontage, la page revient à 900", () => {
    keepSettingsPlace("appearance", 1480, 900, 0);
    const place = keptSettingsPlace(500)!;
    expect(place.anchor).toBe("appearance");
    expect(restoredScrollY(place, 1480, 3000, PHONE)).toBe(900);
  });

  it("une carte de 112 points arrivée au-dessus : le bloc reste sous le doigt", () => {
    keepSettingsPlace("appearance", 1480, 900, 0);
    expect(restoredScrollY(keptSettingsPlace(500)!, 1592, 3112, PHONE)).toBe(1012);
  });

  it("contenu encore trop court : borné au bas ; jamais négatif", () => {
    keepSettingsPlace("language", 1200, 900, 0);
    const place = keptSettingsPlace(10)!;
    expect(restoredScrollY(place, 1200, 1400, PHONE)).toBe(1400 - PHONE);
    expect(restoredScrollY(place, 100, 3000, PHONE)).toBe(0);
    expect(restoredScrollY(place, 1200, 300, PHONE)).toBe(0);
  });

  it("la place ne vit que 3 secondes : ouvrir les Réglages plus tard commence en haut", () => {
    keepSettingsPlace("language", 1200, 900, 0);
    expect(keptSettingsPlace(500)).not.toBeNull();
    expect(keptSettingsPlace(3100)).toBeNull();
    expect(keptSettingsPlace(500)).toBeNull();
  });

  it("oubliée au premier geste du membre", () => {
    keepSettingsPlace("appearance", 1480, 900, 0);
    forgetSettingsPlace();
    expect(keptSettingsPlace(10)).toBeNull();
  });

  it("aucune place notée : rien à reposer", () => {
    expect(keptSettingsPlace()).toBeNull();
  });
});

describe("Réglages : branchements dans l'écran", () => {
  const settings = src("src/app/(app)/settings.tsx");

  it("Langue et Apparence notent leur place juste avant de changer", () => {
    expect(settings).toContain(`keepPlaceThen("language", () => chooseLocale(value, "settings"))`);
    expect(settings).toContain(`keepPlaceThen("appearance", () => chooseTheme(value))`);
    expect(settings).toContain("keepSettingsPlace(anchor");
  });

  it("le bloc est mesuré dans la page au moment voulu (le site ne suit pas un bloc déplacé), le choix s'applique quoi qu'il arrive", () => {
    expect(settings).toContain("block.measureLayout(content");
    expect(settings).toContain("getInnerViewRef");
    expect(settings).toContain("setTimeout(applyOnce, 150)");
  });

  it("la place est lue une fois à la naissance, reposée sans animation, oubliée au premier geste", () => {
    expect(settings).toContain("useState(() => keptSettingsPlace())");
    expect(settings).toContain("animated: false");
    expect(settings).toContain("onScrollBeginDrag={stopRestoring}");
    expect(settings).toContain("onTouchStart={stopRestoring}");
  });

  it("le remontage au changement de thème ou de langue existe toujours (sinon, retirer cette mémoire)", () => {
    expect(src("src/lib/preferences-context.tsx")).toContain("<Fragment key={`${scheme}-${locale}`}>");
  });
});
