import { describe, expect, it } from "vitest";
import { avatarColorIndex, avatarColors, avatarInitials } from "../src/lib/avatar-look";
import { avatarBackgrounds, darkPalette, lightPalette } from "../src/theme/tokens";

// Lot « profil et icône des réglages » : sans photo, les initiales de la
// personne sur une couleur stable, lisible dans les deux thèmes.
// Version 6 (« Noir et ivoire ») : quatre gris neutres par thème, les initiales à l'encre.

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

const ids = Array.from({ length: 400 }, (_, i) => `${(i * 2654435761 % 0xffffffff).toString(16).padStart(8, "0")}-0000-4000-8000-${String(i).padStart(12, "0")}`);

describe("initiales", () => {
  it("1 ou 2 lettres : premier et dernier mot du nom affiché", () => {
    expect(avatarInitials("Camille Durand", "camille")).toBe("CD");
    expect(avatarInitials("Camille", "camille")).toBe("C");
    expect(avatarInitials("Jean-Pierre de la Fontaine", null)).toBe("JF");
    expect(avatarInitials("  marie   claire  ", null)).toBe("MC");
    expect(avatarInitials("o'neil", null)).toBe("ON");
  });

  it("accents gardés, en majuscule ; lettres décomposées recomposées", () => {
    expect(avatarInitials("élodie", null)).toBe("É");
    expect(avatarInitials("Ève Œuvray", null)).toBe("ÈŒ");
    expect(avatarInitials("élise", null)).toBe("É");
    expect(avatarInitials("ßtraße", null)).toBe("S");
    expect(avatarInitials("Ζωή Παππά", null)).toBe("ΖΠ");
    expect(avatarInitials("王小明", null)).toBe("王");
  });

  it("émojis sautés ; sans lettre dans le nom, celles du nom d'utilisateur ; sinon rien (silhouette)", () => {
    expect(avatarInitials("🌸 Camille ✨", "x")).toBe("C");
    expect(avatarInitials("👩🏽‍🎤 Léa Martin 🇫🇷", "x")).toBe("LM");
    expect(avatarInitials("🌸✨", "camille_d")).toBe("CD");
    expect(avatarInitials("", "noa")).toBe("N");
    expect(avatarInitials(null, "007")).toBe("0");
    expect(avatarInitials("🌸", "")).toBe("");
    expect(avatarInitials(undefined, undefined)).toBe("");
  });

  it("jamais plus de 2 caractères visibles", () => {
    for (const name of ["Anne Marie Louise Durand", "𝒜lice 𝒷ob", "ǆemal ǈubo"]) expect(Array.from(avatarInitials(name, null)).length).toBeLessThanOrEqual(2);
  });
});

describe("couleur stable, tirée de l'identifiant", () => {
  it("toujours la même pour un compte, dans les deux thèmes au même rang", () => {
    for (const id of ids.slice(0, 20)) {
      expect(avatarColorIndex(id)).toBe(avatarColorIndex(id));
      const index = avatarColorIndex(id);
      expect(avatarColors(id, "light").background).toBe(avatarBackgrounds.light[index]);
      expect(avatarColors(id, "dark").background).toBe(avatarBackgrounds.dark[index]);
    }
    // Valeur figée : un changement du calcul changerait la couleur de tout le monde.
    expect([avatarColorIndex(""), avatarColorIndex("a"), avatarColorIndex("b")]).toEqual([1, 0, 1]);
    expect(avatarColorIndex("a0000000-0000-4000-8000-000000000001")).toBe(3);
    // Le calcul lui-même n'a pas changé : sur huit couleurs, les rangs d'avant la version 6.
    expect([avatarColorIndex("", 8), avatarColorIndex("a", 8), avatarColorIndex("b", 8)]).toEqual([5, 4, 5]);
    expect(avatarColorIndex("a0000000-0000-4000-8000-000000000001", 8)).toBe(7);
  });

  it("les comptes se répartissent sur toutes les couleurs", () => {
    const counts = new Array(avatarBackgrounds.light.length).fill(0);
    for (const id of ids) counts[avatarColorIndex(id)] += 1;
    expect(counts.every((count) => count > ids.length / avatarBackgrounds.light.length / 3)).toBe(true);
  });

  it("deux palettes de même taille, sans doublon", () => {
    expect(avatarBackgrounds.light.length).toBe(avatarBackgrounds.dark.length);
    for (const list of [avatarBackgrounds.light, avatarBackgrounds.dark]) expect(new Set(list).size).toBe(list.length);
  });
});

describe("contraste des initiales (WCAG), thèmes clair et sombre", () => {
  it("au moins 4,5:1 (AA texte normal, donc aussi AA grand texte) pour chaque couleur", () => {
    for (const [scheme, palette] of [["light", lightPalette], ["dark", darkPalette]] as const) {
      const ratios = avatarBackgrounds[scheme].map((background) => contrast(background, palette.encre));
      expect(Math.min(...ratios), scheme).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("les couleurs rendues par avatarColors respectent ce contraste pour tous les comptes", () => {
    for (const id of ids) {
      for (const scheme of ["light", "dark"] as const) {
        const { background, text } = avatarColors(id, scheme);
        expect(contrast(background, text)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("version 6 : quatre gris par thème, exacts, initiales à l'encre à 10:1 au moins", () => {
    expect(avatarBackgrounds.light).toEqual(["#E8E7E2", "#DFDDD7", "#E3E1DA", "#DAD9D3"]);
    expect(avatarBackgrounds.dark).toEqual(["#2D2D2B", "#363633", "#31312E", "#3B3B38"]);
    for (const [scheme, palette] of [["light", lightPalette], ["dark", darkPalette]] as const) {
      expect(avatarColors(ids[0]!, scheme).text).toBe(palette.encre);
      for (const background of avatarBackgrounds[scheme]) expect(contrast(background, palette.encre), `${scheme} ${background}`).toBeGreaterThanOrEqual(10);
    }
  });

  it("« Noir et ivoire » : des gris neutres ; refusé : une teinte (vert anglais, brique, lavande, bois de rose… d'avant la version 6)", () => {
    // L'écart entre la plus forte et la plus faible des trois couleurs : 65 pour le vert anglais, 8 au plus pour un gris.
    const spread = (hex: string) => {
      const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return Math.max(...channels) - Math.min(...channels);
    };
    expect(spread("#004225")).toBeGreaterThan(60);
    for (const scheme of ["light", "dark"] as const) {
      for (const background of avatarBackgrounds[scheme]) expect(spread(background), `${scheme} ${background}`).toBeLessThanOrEqual(9);
    }
  });

  it("la pastille, discrète, reste plus soutenue que l'écran et que les blocs (1,18:1 au moins) ; ce sont les initiales qui se lisent", () => {
    // Avant la version 6 : 3:1 avec le fond, des pastilles de couleur.
    for (const [scheme, palette] of [["light", lightPalette], ["dark", darkPalette]] as const) {
      for (const background of avatarBackgrounds[scheme]) {
        for (const ground of [palette.porcelaine, palette.surface]) expect(contrast(background, ground), `${scheme} ${background} ${ground}`).toBeGreaterThanOrEqual(1.18);
      }
    }
  });
});
