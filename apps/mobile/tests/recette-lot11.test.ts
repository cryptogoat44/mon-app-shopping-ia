import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SMALLEST_TEXT_CAP } from "../src/lib/text-fit";
import { copyFitFor, menuFitCap, menuMaxHeight, menuPlacement, previewLinesFor, previewMinRoom, PREVIEW_MIN_LINES, REACTION_BADGE_OVERHANG } from "../src/lib/message-thread";
import { lineHeight, space } from "../src/theme/tokens";

// Lot 11 (21 décembre 2026) : le dernier défaut du rapport du simulateur sur le lot 10 (d365d5a), la copie du message
// au-dessus de son menu au très grand texte.
// - iPhone SE : un long message sans copie, ou sur une ligne ; « Je te l'envoie… » pour un message court ;
// - iPhone 17e : « Je te l'envoie… » ;
// - iPhone SE : « Répondr », « Copiei », « Transfére » (une largeur périmée, gardée par React Native).

const sheet = readFileSync(join(__dirname, "..", "src", "components/message-actions-sheet.tsx"), "utf8");

const AX3 = 2.643;
const AX5 = 3.571;
const GAP = 10;
const CAPSULE = 52;
/** Le rembourrage de la bulle au-dessus et au-dessous de son texte. */
const BUBBLE = 20;

/** Un menu de `actions` lignes et sa date, au texte agrandi `scale` (libellés sur une ligne). */
const menuAt = (actions: number) => (scale: number) => actions * (1 + Math.max(48, 2 * space.sm + lineHeight.body * scale)) + 20 + 14 * scale;

/** Ce que fait le menu (components/message-actions-sheet.tsx) : la place, la copie et le menu, à l'écran. */
function layOut(input: { screen: { top: number; bottom: number; header: number }; scale: number; lines: number; actions: number; y: number; overhang?: number }) {
  const { screen, scale, actions, y, overhang = 0 } = input;
  const line = lineHeight.body * scale;
  const textHeight = input.lines * line;
  const anchorHeight = textHeight + BUBBLE;
  const zone = { top: screen.top + space.sm, bottom: screen.bottom, capsuleRoom: CAPSULE + GAP, gap: GAP };
  const previewMin = previewMinRoom({ anchorHeight, textHeight, line });
  const cap = menuFitCap(menuAt(actions), scale, menuMaxHeight({ ...zone, previewMin }));
  const natural = menuAt(actions)(Math.min(scale, cap ?? scale));
  const menuMax = menuMaxHeight({ ...zone, previewMin: 0 });
  const menuHeight = Math.min(natural, menuMax);
  const placeFor = (height: number, need: number) =>
    menuPlacement({ anchorTop: y, anchorHeight: height, menuHeight, top: zone.top, bottom: zone.bottom, gap: GAP, capsuleHeight: CAPSULE, messageTop: screen.header + space.sm, overhang, need });
  const full = placeFor(anchorHeight, previewMin);
  const copy = copyFitFor({ anchorHeight, room: full.previewHeight, textHeight, line, textScale: scale });
  const place = copy && copy.height < anchorHeight ? placeFor(copy.height, copy.height) : full;
  return { copy, place, menuHeight, natural, menuMax, zone, header: screen.header };
}

// Les écrans du rapport : le haut de la zone sûre, le haut de la zone d'écriture (deux lignes hautes au très grand
// texte), le bas de l'en-tête de la conversation (très haut, lui aussi, aux tailles d'accessibilité).
const SCREENS = [
  { name: "iPhone SE, AX3", scale: AX3, top: 20, bottom: 575, header: 150 },
  { name: "iPhone SE, AX5", scale: AX5, top: 20, bottom: 560, header: 190 },
  { name: "iPhone 17e, AX5", scale: AX5, top: 47, bottom: 705, header: 215 },
  { name: "iPhone 17 Pro Max, AX5", scale: AX5, top: 62, bottom: 815, header: 230 },
];

describe("la copie du message au-dessus de son menu, au très grand texte", () => {
  for (const screen of SCREENS)
    for (const actions of [4, 5])
      for (const y of [120, 260, 420]) {
        it(`${screen.name}, ${actions} actions, message à ${y} : le court entier et lisible, le long sur deux lignes au moins, toutes les actions`, () => {
          for (const lines of [1, 2, 3, 9]) {
            const { copy, place, menuHeight, natural, zone, header } = layOut({ screen, scale: screen.scale, lines, actions, y });
            expect(copy, `${lines} lignes`).not.toBeNull();
            // Le message court du testeur (« Je te l'envoie ce soir ! », deux ou trois lignes) : jamais coupé.
            if (lines <= 3) expect(copy!.lines, `${lines} lignes`).toBeNull();
            else expect(copy!.lines ?? lines).toBeGreaterThanOrEqual(PREVIEW_MIN_LINES);
            // Lisible : au moins 1,4 fois la taille normale.
            expect(copy!.scale * screen.scale).toBeGreaterThanOrEqual(SMALLEST_TEXT_CAP - 0.001);
            // Aucune action cachée : le menu a toute sa hauteur.
            expect(menuHeight).toBe(natural);
            // La capsule, la copie et le menu dans la zone, sans se toucher, la copie sous l'en-tête.
            expect(place.previewHeight + 0.01).toBeGreaterThanOrEqual(copy!.height);
            expect(place.previewTop + 0.01).toBeGreaterThanOrEqual(header + space.sm);
            expect(place.menuTop + 0.01).toBeGreaterThanOrEqual(zone.top);
            expect(place.menuTop + menuHeight).toBeLessThanOrEqual(zone.bottom + 0.01);
            if (place.side === "below") expect(place.menuTop + 0.01).toBeGreaterThanOrEqual(place.previewTop + copy!.height + GAP);
            else expect(place.menuTop + menuHeight + GAP + CAPSULE + GAP).toBeLessThanOrEqual(place.previewTop + 0.01);
          }
        });
      }
});

describe("copyFitFor : entière d'abord, réduite tant qu'elle se lit, raccourcie en dernier", () => {
  const line = 80;
  const text = (lines: number) => ({ anchorHeight: lines * line + 20, textHeight: lines * line, line, textScale: AX5 });

  it("elle tient : entière, à sa taille", () => {
    expect(copyFitFor({ ...text(2), room: 180 })).toEqual({ scale: 1, lines: null, height: 180 });
    expect(copyFitFor({ ...text(2), room: 400 })).toEqual({ scale: 1, lines: null, height: 180 });
  });

  it("un peu trop haute : réduite tout entière, jamais sous 1,4 fois la taille normale", () => {
    expect(copyFitFor({ ...text(3), room: 200 })).toEqual({ scale: 200 / 260, lines: null, height: 200 });
    const limit = SMALLEST_TEXT_CAP / AX5;
    expect(copyFitFor({ ...text(3), room: 260 * limit + 0.01 })!.lines).toBeNull();
  });

  it("bien trop haute : son début, à sa taille si deux lignes y tiennent, sinon réduit pour ces deux lignes", () => {
    expect(copyFitFor({ ...text(10), room: 300 })).toEqual({ scale: 1, lines: 3, height: 260 });
    expect(copyFitFor({ ...text(10), room: 120 })).toEqual({ scale: 120 / 180, lines: 2, height: 120 });
  });

  it("presque pas de place : une ligne à la plus petite taille lisible ; rien au-dessous", () => {
    const smallest = SMALLEST_TEXT_CAP / AX5;
    const one = copyFitFor({ ...text(10), room: 45 })!;
    expect(one.lines).toBe(1);
    expect(one.scale).toBeCloseTo(smallest, 6);
    expect(one.height).toBeLessThanOrEqual(45);
    expect(copyFitFor({ ...text(10), room: 20 })).toBeNull();
    expect(copyFitFor({ ...text(10), room: 0 })).toBeNull();
  });

  it("à la taille normale : jamais réduite, le début du message comme avant (previewLinesFor)", () => {
    for (const textScale of [0.823, 1, 1.118, 1.353])
      for (const room of [30, 60, 100, 200, 400]) {
        const size = { anchorHeight: 12 * 22 + 20, textHeight: 12 * 22, line: 22, room };
        const before = previewLinesFor(size);
        const now = copyFitFor({ ...size, textScale });
        if (room >= size.anchorHeight) expect(now).toEqual({ scale: 1, lines: null, height: size.anchorHeight });
        else if (before === null) expect(now).toBeNull();
        else expect(now).toEqual({ scale: 1, ...before });
      }
  });
});

describe("menuPlacement : le côté qui laisse au message la place de se lire", () => {
  // L'en-tête, très haut, ne laisse au message qu'une ligne, menu dessous ; menu au-dessus, il en a deux.
  const base = { anchorTop: 180, anchorHeight: 300, menuHeight: 260, top: 28, bottom: 560, gap: GAP, capsuleHeight: CAPSULE, messageTop: 200 };

  it("sans besoin (0, ou absent) : la règle d'avant, le côté qui déplace le moins le message", () => {
    expect(menuPlacement({ ...base, need: 0 })).toEqual(menuPlacement(base));
  });

  it("un seul côté laisse la hauteur demandée : celui-là ; aucun : celui qui en laisse le plus", () => {
    const below = menuPlacement({ ...base, need: 0 });
    expect(below.side).toBe("below");
    expect(below.previewHeight).toBe(90);
    const above = menuPlacement({ ...base, need: 180 });
    expect(above.side).toBe("above");
    expect(above.previewHeight).toBe(200);
    expect(menuPlacement({ ...base, need: 290 }).side).toBe("above");
    // Les deux côtés conviennent : le côté qui déplace le moins le message, comme avant.
    expect(menuPlacement({ ...base, need: 80 })).toEqual(below);
  });
});

describe("à la taille normale : rien ne change", () => {
  it("iPhone SE, clavier ouvert : le menu a la même hauteur qu'avant le lot 10, aucune action cachée", () => {
    // Zone de 28 à 354 (667 moins le clavier et la zone d'écriture) : quatre actions de 48 points et la date.
    const menuMax = menuMaxHeight({ top: 28, bottom: 354, capsuleRoom: CAPSULE + GAP, gap: GAP, previewMin: 0 });
    expect(menuMax).toBeGreaterThanOrEqual(34 + 4 * 48);
    expect(menuFitCap(menuAt(4), 1, 100)).toBe(SMALLEST_TEXT_CAP);
    expect(sheet).toContain("const deviceScale = fontScale || 1;");
    expect(sheet).toContain("const labelScale = Math.min(deviceScale, labelCap, fitCap ?? deviceScale);");
    expect(sheet).toContain("const dateScale = Math.min(deviceScale, dateCap ?? deviceScale, fitCap ?? deviceScale);");
  });

  it("un message court, sur tous les écrans : à sa place, le menu sous lui", () => {
    for (const bottom of [580, 700, 780, 860]) {
      const { copy, place } = layOut({ screen: { top: 47, bottom, header: 100 }, scale: 1, lines: 2, actions: 4, y: 200, overhang: REACTION_BADGE_OVERHANG });
      expect(copy).toEqual({ scale: 1, lines: null, height: 2 * lineHeight.body + BUBBLE });
      expect(place.previewTop).toBe(200);
      expect(place.side).toBe("below");
    }
  });
});

describe("le texte du menu : sa taille écrite, jamais un plafond", () => {
  it("les libellés, la date et l'heure : allowFontScaling à false, la taille calculée ; aucun maxFontSizeMultiplier sur eux", () => {
    // React Native (0.86) garde la largeur mesurée d'un texte sans regarder son plafond : un plafond qui change d'un
    // message à l'autre laissait « Répondre » dans la largeur du menu d'avant (« Répondr »).
    expect(sheet).toContain("const labelSize = { fontSize: font.body * labelScale, lineHeight: lineHeight.body * labelScale };");
    expect(sheet).toContain("const dateSize = { fontSize: OVERLINE.size * dateScale, lineHeight: SURTITRE_LINE * dateScale };");
    expect(sheet).toContain("<Text style={[styles.itemLabel, labelSize, DESTRUCTIVE.includes(action) ? styles.itemLabelDestructive : null]} allowFontScaling={false}>");
    const list = sheet.slice(sheet.indexOf("<ScrollView style={{ maxHeight: menuMax }}"), sheet.indexOf("</ScrollView>"));
    expect(list).toContain('testID="date-message"');
    expect(list).not.toContain("maxFontSizeMultiplier");
    expect(list.match(/<Text /g)).toHaveLength(3);
    expect(list.match(/allowFontScaling=\{false\}/g)).toHaveLength(3);
  });

  it("une autre taille fait remesurer le menu ; le menu n'est limité que par la zone entière", () => {
    expect(sheet).toContain("...actions, labelScale, dateScale].join(");
    expect(sheet).toContain("const menuTarget = menuMaxHeight({ top: usableTop, bottom, capsuleRoom, gap: ANCHOR_GAP, previewMin });");
    expect(sheet).toContain("const menuMax = menuMaxHeight({ top: usableTop, bottom, capsuleRoom, gap: ANCHOR_GAP, previewMin: 0 });");
    expect(sheet).toContain("placeFor(anchor, anchor.height, previewMin)");
  });
});

// Lot 12 (21 décembre 2026, rapport du simulateur sur 6bb8ecf) : la copie réduite d'un message court, tranchée au bord droit
// (« l'envoie ce sc ») et sans sa fin. Sa case avait une hauteur, celle de la copie déjà réduite : le moteur de mise en
// page (Yoga) la passe comme limite jusqu'au texte, mesuré à sa pleine taille ; il n'y gardait que deux lignes sur trois,
// la dernière sans retour à la ligne (NSLineBreakByClipping). Le site, lui, laisse le texte déborder : rien ne s'y voyait.
describe("la copie réduite : le texte garde toute sa hauteur, la réduction se fait après", () => {
  const from = sheet.indexOf("{lifted && anchor && place && !noRoom ? (");
  const block = sheet.slice(from, sheet.indexOf(") : null}", from));

  it("ni la case de la copie ni la vue réduite n'ont de hauteur", () => {
    expect(block).toContain('testID="message-souleve"');
    expect(block).toContain("style={[styles.preview, { left: anchor.x, width: anchor.width, top: place.previewTop }]}");
    expect(block).toContain("style={{ width: anchor.width, transformOrigin: previewFit.origin, transform: [{ scale: previewFit.scale }] }}");
    expect(block).not.toMatch(/[hH]eight:/);
    expect(sheet).toContain('preview: { position: "absolute" },');
  });
});
