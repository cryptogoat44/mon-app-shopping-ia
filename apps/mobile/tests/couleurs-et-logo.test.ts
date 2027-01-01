import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { darkPalette, lightPalette } from "../src/theme/tokens";

// Lot « couleurs et logo » (« Noir et ivoire », validé par le fondateur le
// 25 novembre 2026) : l'accent (jeton `vert`) a la couleur du texte. Ce
// fichier lit le source de l'app pour vérifier ce que cela entraîne.

const SRC = join(__dirname, "../src");

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return /\.tsx?$/.test(nom) ? [chemin] : [];
  });
}

const sources = fichiers(SRC).map((chemin) => ({ fichier: relative(SRC, chemin), code: readFileSync(chemin, "utf8") }));

/** Les interrupteurs (`<Switch …/>`) d'un source. */
function interrupteurs(code: string): string[] {
  return [...code.matchAll(/<Switch\b[\s\S]*?\/>/g)].map((match) => match[0]);
}

/** La règle : l'interrupteur a une valeur, prend couleursInterrupteur(cette valeur), et aucune piste ni curseur écrits à la main. */
function interrupteurConforme(bloc: string): boolean {
  // Sans accolade dans la valeur : sinon, sur une seule ligne, la capture avalerait la suite du bloc.
  const valeur = bloc.match(/\bvalue=\{([^{}\n]*)\}/)?.[1];
  return !!valeur && bloc.includes(`{...couleursInterrupteur(${valeur})}`) && !/trackColor|thumbColor/.test(bloc);
}

describe("interrupteurs : couleurs communes (theme/accent.ts)", () => {
  it("chaque interrupteur de l'app prend couleursInterrupteur(sa valeur), jamais une piste écrite à la main", () => {
    const tous = sources.flatMap(({ fichier, code }) => interrupteurs(code).map((bloc) => ({ fichier, bloc })));
    // Version 6 : chaque réglage prend LA ligne commune (components/settings-rows.tsx), qui dessine le seul interrupteur des
    // Réglages ; les autres sont celui des alertes d'une envie et celui de l'avis demandé dans le Fil (30 décembre 2026,
    // relu), et ceux des deux alertes d'une pièce (1er janvier 2027 (essai du build 16), relus). Un cinquième fichier qui en dessine un est à relire ici.
    expect(tous.map(({ fichier }) => fichier).sort()).toEqual(["components/alert-switches.tsx", "components/settings-rows.tsx", "components/tryon-publish-sheet.tsx", "components/wish-alert-sheet.tsx"]);
    for (const { fichier, bloc } of tous) {
      expect(interrupteurConforme(bloc), `${fichier} : ${bloc}`).toBe(true);
    }
    // Aucun réglage n'a perdu le sien : les seize lignes à interrupteur (les alertes en ont deux ; les deux accords de l'essayage, photo puis
    // vidéo et miroir, les récompenses d'achat, et « Pièces qui plaisent », 30 décembre 2026).
    const lignes = sources.flatMap(({ fichier, code }) => [...code.matchAll(/\bonSwitchChange=\{/g)].map(() => fichier)).sort();
    expect(lignes).toEqual([
      "app/(app)/settings.tsx",
      "components/activity-push-setting.tsx",
      "components/discoverable-setting.tsx",
      "components/friend-shelves-setting.tsx",
      "components/latest-screenshots-setting.tsx",
      "components/latest-video-setting.tsx",
      "components/message-push-setting.tsx",
      "components/named-piece-setting.tsx",
      "components/piece-trends-setting.tsx",
      "components/private-account-setting.tsx",
      "components/read-receipts-setting.tsx",
      "components/rewards-setting.tsx",
      "components/tryon-live-settings.tsx",
      "components/tryon-settings.tsx",
      "components/wish-alerts-setting.tsx",
      "components/wish-alerts-setting.tsx",
    ]);
  });

  it("le garde-fou refuse une piste écrite à la main (le curseur blanc d'iOS se perdrait sur l'ivoire)", () => {
    const [bloc] = interrupteurs(`<Switch value={on} trackColor={{ true: color.vert, false: color.filet }} />`);
    expect(bloc).toBeDefined();
    expect(interrupteurConforme(bloc!)).toBe(false);
    // Même avec les couleurs communes, une piste ajoutée en plus est refusée.
    expect(interrupteurConforme(`<Switch value={on} {...couleursInterrupteur(on)} thumbColor="#FFFFFF" />`)).toBe(false);
    // Couleurs communes prises sur une autre valeur que celle de l'interrupteur : refusé.
    expect(interrupteurConforme(`<Switch value={on} {...couleursInterrupteur(autre)} />`)).toBe(false);
  });

  it("le garde-fou permet un interrupteur qui prend couleursInterrupteur(sa valeur)", () => {
    const [bloc] = interrupteurs(`<Switch value={on} {...couleursInterrupteur(on)} />`);
    expect(bloc).toBeDefined();
    expect(interrupteurConforme(bloc!)).toBe(true);
  });

  // Build 11 (point 4 des retours du build 10, 14 décembre 2026) : en sombre, un interrupteur allumé paraissait parfois
  // tout blanc (curseur blanc sur la piste ivoire). Contrastes : tests/contrast.test.ts.
  it("curseur blanc dans les deux positions et les deux thèmes, piste allumée `interrupteur` ; sur le site, le curseur allumé suit (activeThumbColor)", () => {
    const accent = readFileSync(join(SRC, "theme/accent.ts"), "utf8");
    const fonction = accent.slice(accent.indexOf("export function couleursInterrupteur"));
    expect(fonction).toContain("thumbColor: color.surImage,");
    // Version 6 : la piste éteinte est plus foncée que le filet, qui se perdait sur la carte ; la même teinte sur iPhone.
    expect(fonction).toContain("trackColor: { true: color.interrupteur, false: color.pisteEteinte }");
    expect(fonction).toContain("ios_backgroundColor: color.pisteEteinteIos,");
    expect(fonction).toContain("activeThumbColor: color.surImage");
    // Refusé : un curseur qui change avec la valeur (iOS bascule l'interrupteur avant le rendu suivant : blanc sur
    // la piste allumée), ou la piste allumée ivoire de l'accent en sombre (le curseur de verre d'iOS 26 s'y perd).
    expect(fonction).not.toMatch(/allume \?|_allume \?/);
    expect(fonction).not.toMatch(/thumbColor: color\.blanc|activeThumbColor: color\.blanc|true: color\.vert/);
  });
});

/** Styles d'un source écrits avec l'accent comme couleur de texte : « clé » et définition (une ligne). */
function textesEnAccent(code: string): { cle: string; definition: string }[] {
  return [...code.matchAll(/^\s*(\w+): \{([^\n]*\bcolor: color\.vert\b[^\n]*)\},?$/gm)].map((match) => ({ cle: match[1]!, definition: match[2]! }));
}

// Textes en accent qui ne sont PAS des liens, donc sans le style commun des liens : libellés
// d'un bouton encadré (filet) ou plein, textes d'état qu'on ne touche pas,
// mentions « ⓘ » qui ouvrent une explication (le signe dit qu'on peut toucher).
// Charte d'homogénéité (R9, 16 décembre 2026) : les boutons encadrés de Messages, du compte privé, de l'aide à
// l'inscription et de l'essayage du site sont devenus LE bouton commun (components/button.tsx) : leurs libellés à
// l'accent ont disparu de cette liste.
const PAS_DES_LIENS: Record<string, string> = {
  // Version 6 : les textes d'état d'une envie, d'une pièce et d'une collection s'écrivent à l'encre, plus à l'accent.
  "components/link-entry.tsx:detectedLabel": "texte d'état",
  "components/offer-mark.tsx:known": "mention ⓘ",
  // Croquis 47 (16 décembre 2026) : sur le Résultat, les mentions sont écrites, leur explication est dans « À propos ».
  "components/stock-note.tsx:inStock": "texte d'état (mention écrite)",
};

// Actions d'une barre de titre ou de l'en-tête d'une feuille (décision du
// 25 novembre 2026) : reconnues à leur place, comme partout sur iPhone, elles
// ne sont PAS soulignées ; elles restent en demi-gras (600). Les liens dans le
// corps d'un écran, eux, prennent le style commun des liens (theme/accent.ts).
// Retours du build 11 (décision du fondateur, 16 décembre 2026 au soir : « les barres soulignées, je trouve vraiment pas
// ça beau ») : plus AUCUN lien souligné ; le style commun d'un lien est le demi-gras, sans trait.
// Charte d'homogénéité (R9, 16 décembre 2026) : « Publier » est devenu le bouton principal commun, en bas du formulaire
// (app/(app)/post-item/new.tsx) ; il n'est plus une action de barre.
// Charte d'homogénéité (croquis 27, 16 décembre 2026 : « Pas de bouton « Fermer » ») : l'essayage du site est une
// feuille commune, fermée par le fond, la poignée ou Échap ; son « Fermer » d'en-tête a disparu. Plus aucune action de
// barre en accent : la liste reste, pour la prochaine.
const ACTIONS_DE_BARRE: Record<string, string> = {};

// Un lien seul sur sa ligne prend `...lienSouligne`, un lien au milieu d'une phrase `...lienDansUnePhrase` : les deux
// styles communs d'un lien (demi-gras, sans trait depuis le 16 décembre 2026 ; les noms sont restés).
// La liste des liens dans une phrase est tenue par tests/soulignes.test.ts.
const souligne = (definition: string) => definition.includes("...lienSouligne") || definition.includes("...lienDansUnePhrase");
/** Une action de barre : jamais soulignée, toujours en demi-gras. */
const actionDeBarreConforme = (definition: string) => !souligne(definition) && !definition.includes("textDecorationLine") && definition.includes('fontWeight: "600"');

describe("liens : le style commun (demi-gras, sans trait), puisque l'accent a la couleur du texte", () => {
  const tous = sources.flatMap(({ fichier, code }) => textesEnAccent(code).map(({ cle, definition }) => ({ id: `${fichier}:${cle}`, definition })));

  it("chaque texte en accent est soit un lien (style commun), soit une action de barre, soit un libellé de bouton ou un texte d'état listé ici", () => {
    // Lot « fidélité aux maquettes » : les liens de Réglages passent par le style commun de components/settings-group.tsx
    // (une définition au lieu de huit) ; ce lien commun prend lui-même le style commun des liens.
    // Charte d'homogénéité (R9, 16 décembre 2026) : les libellés de boutons écrits à la main en accent sont devenus le
    // bouton commun (components/button.tsx) ; il en reste moins, la lecture doit toujours en trouver beaucoup.
    // Croquis 29 (16 décembre 2026) : « Entourer à nouveau » écrit sous « Votre pièce » est parti (la pastille posée sur la
    // grande image est le bouton) : deux définitions de moins.
    // Version 6 : les documents, l'aide, les Réglages et la boutique d'une envie sont des lignes communes, écrites à
    // l'encre, dont le signe du bout dit qu'on peut les toucher (vérifié plus bas) : quinze définitions de moins.
    expect(tous.length).toBeGreaterThanOrEqual(31);
    expect(tous.map(({ id }) => id)).not.toContain("components/settings-group.tsx:link");
    const nonClasses = tous.filter(({ id, definition }) => !souligne(definition) && !(id in PAS_DES_LIENS) && !(id in ACTIONS_DE_BARRE)).map(({ id }) => id);
    expect(nonClasses).toEqual([]);
    // Un texte listé comme « pas un lien » n'a pas le style des liens, et la liste ne garde rien de périmé.
    const ids = new Set(tous.map(({ id }) => id));
    expect(Object.keys(PAS_DES_LIENS).filter((id) => !ids.has(id))).toEqual([]);
    expect(tous.filter(({ id, definition }) => id in PAS_DES_LIENS && souligne(definition)).map(({ id }) => id)).toEqual([]);
    // Les quatre groupes ne se recoupent pas.
    expect(Object.keys(ACTIONS_DE_BARRE).filter((id) => id in PAS_DES_LIENS)).toEqual([]);
    // Au moins les liens des réglages, des documents et de l'inscription.
    // (Lot « fidélité aux maquettes » : huit liens de Réglages réunis en un seul style commun, vérifié ci-dessus.)
    // Charte d'homogénéité (croquis 28, 16 décembre 2026) : les lignes des Réglages qui ouvrent un écran ne sont plus
    // des liens soulignés mais des lignes avec « › » ; il en reste moins.
    expect(tous.filter(({ definition }) => souligne(definition)).length).toBeGreaterThanOrEqual(27);
  });

  it("version 6 : un lien écrit à l'encre reste reconnaissable, par son signe (« › », carré fléché) ou par son demi-gras", () => {
    const lire = (fichier: string) => readFileSync(join(SRC, fichier), "utf8");
    // Réglages : « › » au bout d'une ligne qui ouvre un écran ; demi-gras, sans signe, quand l'action se fait tout de suite.
    const reglages = lire("components/settings-rows.tsx");
    expect(reglages).toContain('const next = props.sign !== "none";');
    expect(reglages).toContain('{next ? <RowSign direction="right" /> : null}');
    expect(reglages).toMatch(/\n  titleAction: \{[^}]*fontWeight: weight\.semibold/);
    // Les documents de l'aide : la ligne d'action commune, « › » sauf demande contraire, un vrai lien.
    expect(lire("components/action-line.tsx")).toContain('sign = "next"');
    expect(lire("app/aide.tsx")).toContain('<ActionLine label={t.settings.terms} href="/conditions" />');
    expect(lire("app/aide.tsx")).toContain('<ActionLine label={t.settings.privacyPolicy} href="/confidentialite" />');
    // La boutique : demi-gras et carré fléché (on quitte l'app).
    const boutique = lire("components/merchant-link-button.tsx");
    expect(boutique).toContain('<SignedText text={written} sign="leave" style={styles.compactLabel}');
    expect(boutique).toMatch(/\n  compactLabel: \{[^}]*fontWeight: weight\.semibold/);
    expect(lire("components/piece-caption.tsx")).toContain('<SignedText text={label} sign="leave" style={styles.shopLabel}');
    // Les documents de l'inscription : sans signe, donc le style commun des liens.
    expect(lire("components/signup-help.tsx")).toMatch(/\n  legalLabel: \{ \.\.\.lienSouligne,/);
  });

  it("actions de barre (« Publier », « Fermer » de la feuille d'essayage) : à leur place, sans soulignement, en demi-gras", () => {
    const parId = new Map(tous.map(({ id, definition }) => [id, definition]));
    for (const id of Object.keys(ACTIONS_DE_BARRE)) {
      const definition = parId.get(id);
      expect(definition, id).toBeDefined();
      expect(actionDeBarreConforme(definition!), id).toBe(true);
    }
    // Elles sont bien dans une barre : à côté du titre de l'écran ou de la feuille.
    const publication = readFileSync(join(SRC, "app/(app)/post-item/new.tsx"), "utf8");
    expect(publication).not.toContain("publishLabel");
    expect(publication).toMatch(/<Button\s+label=\{t\.publish\.publish\}/);
    const essayage = readFileSync(join(SRC, "components/tryon-sheet.web.tsx"), "utf8");
    expect(essayage).toContain("<Sheet ref={sheet} visible onClose={onClose} title={tryonText.sheet.title}");
    expect(essayage).not.toContain("styles.closeLabel");
  });

  it("le garde-fou refuse une action de barre soulignée ou sans demi-gras, et accepte le demi-gras seul", () => {
    expect(actionDeBarreConforme(`...lienSouligne, fontSize: font.secondary, fontWeight: "600", color: color.vert `)).toBe(false);
    expect(actionDeBarreConforme(` fontSize: font.secondary, color: color.vert `)).toBe(false);
    expect(actionDeBarreConforme(` fontSize: font.secondary, fontWeight: "600", color: color.vert `)).toBe(true);
  });

  it("un seul style commun : aucun soulignement écrit à la main sur un texte en accent, et plus de trait du tout", () => {
    expect(tous.filter(({ definition }) => definition.includes("textDecorationLine")).map(({ id }) => id)).toEqual([]);
    const accent = readFileSync(join(SRC, "theme/accent.ts"), "utf8");
    // Retours du build 11 (décision du fondateur, 16 décembre 2026 ; détail dans tests/soulignes.test.ts) : les deux
    // styles communs d'un lien sont le demi-gras, sans trait, sur iPhone comme sur le site. Refusés : la bordure basse
    // (le trait d'avant sur iPhone), le trait d'iOS et celui du navigateur.
    expect(accent).toContain("export const lienSouligne: TextStyle = { fontWeight: weight.semibold };");
    expect(accent).toContain("export const lienDansUnePhrase: TextStyle = { fontWeight: weight.semibold };");
    expect(accent).not.toMatch(/borderBottomWidth|textDecorationLine|textUnderlineOffset/);
  });

  it("le garde-fou refuse un lien en accent sans le style commun, et accepte le style commun", () => {
    const [nu] = textesEnAccent(`  lienNu: { fontSize: font.secondary, color: color.vert, fontWeight: "600" },`);
    const [ok] = textesEnAccent(`  lien: { ...lienSouligne, fontSize: font.secondary, color: color.vert },`);
    expect(nu && souligne(nu.definition)).toBe(false);
    expect(ok && souligne(ok.definition)).toBe(true);
    const [phrase] = textesEnAccent(`  mention: { ...lienDansUnePhrase, color: color.vert },`);
    expect(phrase && souligne(phrase.definition)).toBe(true);
    expect(textesEnAccent(`  plein: { backgroundColor: color.vert },`)).toEqual([]);
  });
});

// Croquis 53 (validé par le fondateur le 16 décembre 2026 : « Messages devient l'onglet central ») : le disque vert et or
// du « + » a quitté la barre du bas (Messages y prend la place du milieu, un onglet comme les autres ; on publie depuis
// le Fil, croquis 54). Les couleurs du logo ne servent plus qu'à l'image du premier écran (son trait doré).
describe("les couleurs du logo : plus de disque du « + » dans la barre du bas (croquis 53)", () => {
  const onglets = readFileSync(join(SRC, "app/(app)/(tabs)/_layout.tsx"), "utf8");
  const barreCommune = readFileSync(join(SRC, "components/tab-bar.tsx"), "utf8");

  it("refusé : le disque du « + » (PublishDisk) dans la barre des onglets, celle des résultats ou ailleurs", () => {
    expect(barreCommune).not.toContain("PublishDisk");
    expect(onglets).not.toContain("PublishDisk");
    expect(sources.filter(({ code }) => /\bPublishDisk\b/.test(code)).map(({ fichier }) => fichier)).toEqual([]);
    // La barre commune n'a plus aucune couleur de marque : l'onglet Messages a la couleur des autres onglets.
    expect(barreCommune).not.toMatch(/color\.(vertAnglais|dorure)\b/);
  });

  it("les deux couleurs de marque ne servent plus nulle part dans les écrans (seule l'icône de l'app les porte)", () => {
    // Build 11 (croquis 16) : l'image du premier écran entourait sa pièce d'un trait doré, seule à porter l'or.
    // Croquis 55 « Écran d'accueil », piste C (validée par le fondateur le 16 décembre 2026) : cette image est retirée
    // (retour du build 11 n° 15, « très laides ») ; le mur de tuiles est en noir, gris et blanc. Plus aucun écran ne
    // dessine avec le vert anglais ni l'or (l'icône de l'app, une image, garde ses couleurs).
    const ailleurs = sources
      .filter(({ fichier }) => fichier !== join("theme", "tokens.ts"))
      .filter(({ code }) => /color\.(vertAnglais|dorure)\b/.test(code))
      .map(({ fichier }) => fichier);
    expect(ailleurs).toEqual([]);
    expect(sources.some(({ fichier }) => fichier === join("components", "welcome-visual.tsx"))).toBe(false);
    expect(/color\.(vertAnglais|dorure)\b/.test("<View style={{ backgroundColor: color.dorure }} />")).toBe(true);
  });
});

// Site, navigation au clavier : l'anneau par défaut de Chrome et d'Edge
// (#101010 en clair, #EEEEEE en sombre) se confond avec un bouton plein à
// l'accent (encre #1D1D1F, ivoire #F4F2EE : 1,13:1 et 1,04:1). La règle
// commune de +html.tsx le décale sur le fond, à la couleur de texte du
// navigateur pour le thème posé sur <html>.
describe("site : anneau de focus visible sur les boutons pleins (app/+html.tsx)", () => {
  /**
   * La règle : un :focus-visible avec un trait plein d'au moins 2 px, en CanvasText (suit le thème choisi), décalé d'au
   * moins 2 px, et une bande en Canvas qui comble tout l'écart (box-shadow 0 0 0, au moins aussi large que le décalage) :
   * l'anneau a deux tons, l'un des deux se voit sur le fond comme dans un conteneur plein (bulle de mes messages).
   */
  function anneauVisible(css: string): boolean {
    const regle = css.match(/:focus-visible\{([^}]*)\}/)?.[1];
    if (!regle) return false;
    const trait = regle.match(/(?:^|;)outline:(\d+)px solid CanvasText(?:;|$)/);
    const decalage = regle.match(/(?:^|;)outline-offset:(\d+)px(?:;|$)/);
    const bande = regle.match(/(?:^|;)box-shadow:0 0 0 (\d+)px Canvas(?:;|$)/);
    return (
      !!trait && Number(trait[1]) >= 2 && !!decalage && Number(decalage[1]) >= 2 && !!bande && Number(bande[1]) >= Number(decalage[1])
    );
  }

  const html = readFileSync(join(SRC, "app/+html.tsx"), "utf8");

  it("la page du site pose la règle dans <head>, et elle est conforme", () => {
    const css = html.match(/const ANNEAU_DE_FOCUS = "([^"]*)";/)?.[1] ?? "";
    expect(anneauVisible(css), css).toBe(true);
    expect(html).toMatch(/<head>[\s\S]*<style>\{ANNEAU_DE_FOCUS\}<\/style>[\s\S]*<\/head>/);
    // CanvasText ne suit le thème choisi par le membre que parce que l'app le pose sur <html>.
    expect(readFileSync(join(SRC, "lib/preferences-context.tsx"), "utf8")).toContain("document.documentElement.style.colorScheme = scheme;");
  });

  it("refusé : pas de règle, anneau collé au bouton, couleur fixe (invisible dans l'autre thème), trait d'1 px, anneau d'un seul ton ; permis : la règle commune", () => {
    const bande = ";box-shadow:0 0 0 2px Canvas";
    expect(anneauVisible("")).toBe(false);
    expect(anneauVisible(`:focus-visible{outline:2px solid CanvasText;outline-offset:0px${bande}}`)).toBe(false);
    expect(anneauVisible(`:focus-visible{outline:2px solid #1D1D1F;outline-offset:2px${bande}}`)).toBe(false);
    expect(anneauVisible(`:focus-visible{outline:1px solid CanvasText;outline-offset:2px${bande}}`)).toBe(false);
    // Un seul ton (ce que le lot avait d'abord posé) : invisible sur la bulle de mes messages.
    expect(anneauVisible(":focus-visible{outline:2px solid CanvasText;outline-offset:2px}")).toBe(false);
    // Bande trop étroite (laisse passer la bulle entre le trait et la carte), ou d'une couleur fixe.
    expect(anneauVisible(":focus-visible{outline:2px solid CanvasText;outline-offset:2px;box-shadow:0 0 0 1px Canvas}")).toBe(false);
    expect(anneauVisible(":focus-visible{outline:2px solid CanvasText;outline-offset:2px;box-shadow:0 0 0 2px #FFFFFF}")).toBe(false);
    expect(anneauVisible(`:focus-visible{outline:2px solid CanvasText;outline-offset:2px${bande}}`)).toBe(true);
  });

  it("CanvasText (noir en clair, blanc en sombre) se détache du fond et des cartes, au moins 3:1, dans les deux thèmes", () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contraste = (a: string, b: string) => {
      const [haut, bas] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (haut! + 0.05) / (bas! + 0.05);
    };
    for (const [anneau, palette] of [["#000000", lightPalette], ["#FFFFFF", darkPalette]] as const) {
      for (const fond of [palette.porcelaine, palette.surface]) expect(contraste(anneau, fond), `${anneau} sur ${fond}`).toBeGreaterThanOrEqual(3);
    }
    // Refusé : l'anneau par défaut de Chrome sur le bouton ivoire (ce que le lot avait cassé).
    expect(contraste("#EEEEEE", darkPalette.vert)).toBeLessThan(3);
  });

  it("dans la bulle de mes messages (remplie à l'accent `vert`), la bande Canvas se détache, au moins 3:1, dans les deux thèmes", () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const contraste = (a: string, b: string) => {
      const [haut, bas] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (haut! + 0.05) / (bas! + 0.05);
    };
    // Trait (CanvasText) et bande (Canvas) de Chrome : noir sur blanc en clair, blanc sur #121212 en sombre.
    for (const [trait, bande, palette] of [["#000000", "#FFFFFF", lightPalette], ["#FFFFFF", "#121212", darkPalette]] as const) {
      expect(contraste(bande, palette.vert), `bande ${bande} sur la bulle ${palette.vert}`).toBeGreaterThanOrEqual(3);
      expect(contraste(trait, bande), `trait ${trait} sur la bande ${bande}`).toBeGreaterThanOrEqual(3);
      // Refusé : le trait seul sur la bulle (l'anneau d'un seul ton du premier passage).
      expect(contraste(trait, palette.vert), `trait ${trait} sur la bulle ${palette.vert}`).toBeLessThan(3);
    }
    // La bulle de mes messages est bien remplie à l'accent : c'est sur elle que tombe l'anneau d'une publication partagée.
    const conversation = readFileSync(join(SRC, "app/(app)/conversation.tsx"), "utf8");
    expect(conversation).toMatch(/bubbleMine:\s*\{[^}]*backgroundColor:\s*color\.vert/);
  });
});
