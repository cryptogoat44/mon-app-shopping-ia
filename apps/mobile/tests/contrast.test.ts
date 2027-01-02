import { describe, expect, it } from "vitest";
import { RESULT_BAR_OPACITY } from "../src/lib/post-vote";
import { avatarBackgrounds, darkPalette, lightPalette, type Palette } from "../src/theme/tokens";

// Contrastes AA (4,5:1 pour le texte) des couples de couleurs réellement
// utilisés, dans les deux thèmes — états désactivés compris (charte, règle 9).
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

/** La piste éteinte d'un interrupteur sur iPhone : rgb(120, 120, 128) à `alpha`, posé sur `fond` (hexadécimal). */
function grisIos(alpha: number, fond: string): string {
  const canal = (gris: number, i: number) => Math.round(alpha * gris + (1 - alpha) * parseInt(fond.slice(i, i + 2), 16));
  return `#${[canal(120, 1), canal(120, 3), canal(128, 5)].map((valeur) => valeur.toString(16).padStart(2, "0")).join("")}`;
}

const TEXT_PAIRS: [keyof Palette, keyof Palette][] = [
  ["encre", "porcelaine"],
  ["encre", "surface"],
  ["acier", "porcelaine"],
  ["acier", "surface"],
  ["acierSurPlinthe", "plinthe"],
  // Charte d'homogénéité (R22, 16 décembre 2026) : le texte secondaire se pose aussi sur la plinthe (lignes non lues,
  // textes d'attente des champs de recherche des croquis 14 et 15).
  ["acier", "plinthe"],
  ["vert", "porcelaine"],
  ["vert", "surface"],
  ["blanc", "vert"],
  ["blanc", "encre"],
  ["erreur", "porcelaine"],
  ["danger", "porcelaine"],
  ["surInactif", "inactif"],
  ["surNuit", "nuit"],
  ["brume", "nuit"],
  // Croquis 56 « Le petit message » (validé par le fondateur le 16 décembre 2026) : le texte clair de la capsule sombre.
  ["surNuit", "capsule"],
  // Version 6 : le bouton secondaire et la pastille au repos (gris plein, sans filet), ce qui se pose sur un bloc, le fond
  // derrière les groupes des Réglages, la bulle envoyée.
  ["encre", "pose"],
  ["acier", "pose"],
  ["danger", "pose"],
  ["encre", "poseBloc"],
  ["acier", "poseBloc"],
  ["encre", "fondGroupes"],
  ["acier", "fondGroupes"],
  ["surBulle", "bulle"],
  // Noir, ivoire et bronze (25 décembre 2026) : le bouton principal, la pastille, le nombre d'un avis aux deux bouts de son
  // dégradé, le mot ou l'icône posé sur chaque fond.
  ["surAction", "action"],
  ["surSigne", "signe"],
  ["surSigne", "avisIvoire"],
  ["signeMot", "porcelaine"],
  ["signeMot", "surface"],
  ["signeMot", "plinthe"],
  // L'accueil, sur l'ivoire du logo ou le noir (25 décembre 2026) : le nom, la phrase, la langue et « Aide », le second
  // bouton ; la langue choisie est écrite de la couleur du fond, sur l'encre.
  ["eauMot", "eau"],
  ["eauAcier", "eau"],
  ["encre", "eauSurface"],
  ["encre", "eauPose"],
  ["eau", "encre"],
  // La connexion et l'inscription, sur le même ivoire : le texte gris sur la page et dans un champ, le bouton qui attend, une
  // erreur (d'où un rouge un cran plus sombre).
  ["acier", "eau"],
  ["acier", "eauSurface"],
  ["surInactif", "eauPose"],
  ["erreur", "eau"],
  ["encre", "eau"],
];

describe("contrastes AA des deux palettes (lot 3)", () => {
  for (const [name, palette] of [["clair", lightPalette], ["sombre", darkPalette]] as const) {
    it(`thème ${name}`, () => {
      const failing = TEXT_PAIRS.map(([text, background]) => ({ pair: `${text}/${background}`, ratio: contrast(palette[text], palette[background]) })).filter(
        ({ ratio }) => ratio < 4.5
      );
      expect(failing).toEqual([]);
    });

    // Analyse « échelles » du 16 décembre 2026 (R22) : une pastille posée sur une photo (compteur « 2/5 », moment, « Ce
    // lien s'ouvre… ») reste lisible même sur une photo toute blanche, le pire cas.
    it(`thème ${name} : le texte clair d'une pastille sur une photo blanche`, () => {
      const [r, g, b, alpha] = palette.voileImage.match(/[\d.]+/g)!.map(Number);
      const over = (channel: number) => Math.round(alpha! * channel + (1 - alpha!) * 255);
      const veiled = `#${[over(r!), over(g!), over(b!)].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
      expect(contrast(palette.surImage, veiled)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette.surNuit, veiled)).toBeGreaterThanOrEqual(4.5);
    });
  }

  // Relecture du 30 décembre 2026 : l'avis sur une pièce essayée. La barre bronze du résultat passe sous son nom, son prix et sa
  // boutique, et « Lien affilié » (components/post-tryon.tsx).
  it("les mots d'une pièce se lisent sur la barre du résultat, dans les deux thèmes", () => {
    for (const palette of [lightPalette, darkPalette]) {
      const barre = `#${[1, 3, 5].map((i) => [palette.signe, palette.pose].map((hex) => parseInt(hex.slice(i, i + 2), 16))).map(([dessus, fond]) => Math.round(RESULT_BAR_OPACITY * dessus! + (1 - RESULT_BAR_OPACITY) * fond!).toString(16).padStart(2, "0")).join("")}`;
      for (const mots of [palette.encre, palette.acierSurPlinthe]) expect(contrast(mots, barre), `${mots} sur ${barre}`).toBeGreaterThanOrEqual(4.5);
      // Refusé : le gris ordinaire, qui ne s'y lisait pas assez.
      expect(contrast(palette.acier, barre)).toBeLessThan(4.5);
    }
  });

  it("le fond sombre n'est jamais un noir pur", () => {
    // Nouveau look (« noir et ivoire ») : plus profond qu'avant (#141312), toujours plus clair qu'un écran éteint.
    expect(darkPalette.porcelaine).toBe("#0F0F0E");
    expect(luminance(darkPalette.porcelaine)).toBeGreaterThan(0.0045);
    // Ce qui se pose dessus est plus clair que lui : un bloc, un champ, un bouton gris.
    for (const pose of [darkPalette.surface, darkPalette.plinthe, darkPalette.pose]) expect(luminance(pose), pose).toBeGreaterThan(luminance(darkPalette.porcelaine));
  });
});

// Lot « couleurs et logo » (« Noir et ivoire », validé le 25 novembre 2026).
describe("noir et ivoire : l'accent a la couleur du texte", () => {
  it("l'accent est l'encre en clair et l'ivoire en sombre ; ce qui est posé dessus reste lisible", () => {
    expect(lightPalette.vert).toBe(lightPalette.encre);
    expect(darkPalette.vert).toBe(darkPalette.encre);
    expect(contrast(lightPalette.blanc, lightPalette.vert)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(darkPalette.blanc, darkPalette.vert)).toBeGreaterThanOrEqual(4.5);
    // Refusé : l'ancien « blanc » du thème clair posé sur l'ivoire ne se lirait pas.
    expect(contrast(lightPalette.blanc, darkPalette.vert)).toBeLessThan(4.5);
  });

  // Interrupteurs (theme/accent.ts), build 11 (point 4 des retours du build 10, décision du fondateur du 14 décembre
  // 2026 : allumé et éteint impossibles à confondre, dans les deux thèmes). Le curseur est blanc (`surImage`) dans
  // les deux positions, comme celui qu'iOS 26 peint lui-même ; la piste allumée est `interrupteur`. La piste éteinte
  // d'iOS est un gris translucide (non documenté : de 16 à 36 % de rgb(120, 120, 128) selon la version), posé sur la
  // carte des Réglages (`surface`) ou sur le fond ; `filet` sur le site. Version 6 : `pisteEteinte` sur le site, et sur
  // iPhone `pisteEteinteIos` sous le gris d'iOS.
  it("interrupteur : le curseur blanc se voit sur la piste allumée, allumé et éteint se distinguent (au moins 3:1), dans les deux thèmes", () => {
    for (const palette of [lightPalette, darkPalette]) {
      const eteintes = [palette.filet, palette.pisteEteinte, ...[0.16, 0.2, 0.24, 0.32, 0.36].flatMap((alpha) => [palette.surface, palette.porcelaine, palette.pisteEteinteIos].map((fond) => grisIos(alpha, fond)))];
      // Le curseur sur la piste allumée.
      expect(contrast(palette.surImage, palette.interrupteur)).toBeGreaterThanOrEqual(3);
      // Allumé contre éteint.
      for (const eteinte of eteintes) expect(contrast(palette.interrupteur, eteinte), eteinte).toBeGreaterThanOrEqual(3);
      // La piste allumée se voit sur la carte et sur le fond.
      expect(contrast(palette.interrupteur, palette.surface)).toBeGreaterThanOrEqual(3);
      expect(contrast(palette.interrupteur, palette.porcelaine)).toBeGreaterThanOrEqual(3);
    }
    // Éteint, en sombre : le curseur blanc sur la piste éteinte (en clair, le blanc sur le gris pâle d'iOS, avec son ombre, comme partout sur iPhone).
    for (const eteinte of [darkPalette.filet, darkPalette.pisteEteinte, ...[darkPalette.surface, darkPalette.porcelaine, darkPalette.pisteEteinteIos].map((fond) => grisIos(0.36, fond))]) {
      expect(contrast(darkPalette.surImage, eteinte)).toBeGreaterThanOrEqual(3);
    }
    // En clair, la piste allumée reste l'accent.
    expect(lightPalette.interrupteur).toBe(lightPalette.vert);
    // Refusé : la piste ivoire de l'accent en sombre, sous le curseur blanc (le défaut du build 10 : tout blanc).
    expect(contrast("#FFFFFF", darkPalette.vert)).toBeLessThan(3);
    expect(darkPalette.interrupteur).not.toBe(darkPalette.vert);
  });

  it("le « + » de la barre du bas : or sur vert anglais (au moins 3:1, pictogramme), le même dans les deux thèmes", () => {
    expect(lightPalette.vertAnglais).toBe("#004225");
    expect(lightPalette.dorure).toBe("#D4AF37");
    expect(darkPalette.vertAnglais).toBe(lightPalette.vertAnglais);
    expect(darkPalette.dorure).toBe(lightPalette.dorure);
    expect(contrast(lightPalette.dorure, lightPalette.vertAnglais)).toBeGreaterThanOrEqual(3);
    // Il se détache du fond de la barre : par le disque en clair, par le cercle doré en sombre.
    for (const palette of [lightPalette, darkPalette]) {
      expect(Math.max(contrast(palette.vertAnglais, palette.porcelaine), contrast(palette.dorure, palette.porcelaine))).toBeGreaterThanOrEqual(3);
    }
    // Refusé : sans le disque, le cercle doré seul ne se verrait pas assez sur le fond clair.
    expect(contrast(lightPalette.dorure, lightPalette.porcelaine)).toBeLessThan(3);
  });
});

// Lot « noir, ivoire et bronze » (choix du fondateur, 25 décembre 2026 : « retire le vert ») : ce qui agit est noir ou ivoire,
// le reste de la couleur est le bronze du logo, partout le même.
describe("noir, ivoire et bronze", () => {
  it("le bouton principal est noir le jour, ivoire la nuit : exactement le fond des deux images de soie", () => {
    expect([lightPalette.action, darkPalette.action]).toEqual(["#0F0F0E", "#EEE4CA"]);
  });

  it("ce qui signale est toujours un bronze, jamais une autre couleur", () => {
    for (const palette of [lightPalette, darkPalette]) {
      for (const bronze of [palette.signe, palette.signeMot, palette.avisIvoire, palette.pointClair, palette.pointFonce]) {
        expect(teinte(bronze), bronze).toBeGreaterThan(20);
        expect(teinte(bronze), bronze).toBeLessThan(45);
      }
    }
  });

  it("l'icône de l'onglet ouvert et un point seul se voient (au moins 3:1) dans les deux thèmes", () => {
    for (const palette of [lightPalette, darkPalette]) {
      for (const fond of [palette.porcelaine, palette.surface, palette.filet]) expect(contrast(palette.signeMot, fond), fond).toBeGreaterThanOrEqual(3);
      for (const fond of [palette.porcelaine, palette.surface]) expect(contrast(palette.pointFonce, fond), fond).toBeGreaterThanOrEqual(3);
    }
  });
});

/** Teinte HSV (0-360) d'une couleur, ou null pour un gris. */
function teinte(hex: string): number | null {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.08) return null; // un gris
  return max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : max === g ? 60 * ((b - r) / (max - min)) + 120 : 60 * ((r - g) / (max - min)) + 240;
}

/** Vert clair ou pastel : teinte entre le jaune-vert et le vert d'eau, assez saturée, et claire. */
function vertClair(hex: string): boolean {
  const h = teinte(hex);
  return h !== null && h >= 75 && h <= 170 && luminance(hex) > 0.2;
}

/** Bleu-vert clair (pétrole pâle, vert d'eau) : il se lit comme un vert pâle. */
function bleuVertClair(hex: string): boolean {
  const h = teinte(hex);
  return h !== null && h > 170 && h <= 200 && luminance(hex) > 0.2;
}

/** Vert vif : saturé et lumineux (un vert « fluo »), même s'il n'est pas pâle. */
function vertVif(hex: string): boolean {
  const h = teinte(hex);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  return h !== null && h >= 75 && h <= 170 && (max - Math.min(r, g, b)) / max >= 0.5 && max >= 0.5;
}

const interdit = (hex: string) => vertClair(hex) || bleuVertClair(hex) || vertVif(hex);

describe("plus aucun vert clair à l'écran", () => {
  it("ni dans les deux palettes, ni dans les photos de profil par défaut", () => {
    const couleurs = [...Object.values(lightPalette), ...Object.values(darkPalette), ...avatarBackgrounds.light, ...avatarBackgrounds.dark].filter((valeur) => /^#[0-9A-F]{6}$/i.test(valeur));
    expect(couleurs.length).toBeGreaterThan(50);
    expect(couleurs.filter(interdit)).toEqual([]);
  });

  it("photos de profil : chacune des quatre valeurs des DEUX listes est un gris (plus aucune couleur, donc aucun vert), et quatre gris différents", () => {
    // Version 6 : quatre gris neutres par thème, à la place des huit teintes sourdes.
    for (const liste of [avatarBackgrounds.light, avatarBackgrounds.dark]) {
      expect(liste).toHaveLength(4);
      expect(new Set(liste).size).toBe(4);
      for (const valeur of liste) {
        expect(valeur).toMatch(/^#[0-9A-F]{6}$/i);
        expect(teinte(valeur), valeur).toBeNull();
        expect(interdit(valeur), valeur).toBe(false);
      }
    }
  });

  it("le garde-fou reconnaît l'ancienne sauge, pas le vert anglais foncé ni les gris", () => {
    expect(vertClair("#9CC3AE")).toBe(true);
    expect(vertClair("#7FCFA3")).toBe(true);
    expect(vertClair("#004225")).toBe(false);
    expect(vertClair("#F4F2EE")).toBe(false);
    expect(vertClair("#C8C38A")).toBe(false); // olive des photos de profil : un jaune sourd
  });

  it("le garde-fou refuse le bleu-vert pâle et le vert vif, et laisse le pétrole foncé, l'ardoise et le bois de rose", () => {
    expect(bleuVertClair("#9CC8CC")).toBe(true); // l'ancien pétrole du thème sombre
    expect(vertVif("#00C853")).toBe(true);
    expect(interdit("#9CC8CC")).toBe(true);
    expect(bleuVertClair("#2F5D62")).toBe(false); // pétrole foncé du thème clair : sombre et sourd
    expect(vertVif("#004225")).toBe(false); // vert anglais : profond, pas vif
    expect(interdit("#A7BBCF")).toBe(false); // ardoise : un bleu
    expect(interdit("#C4948C")).toBe(false); // bois de rose
  });
});
