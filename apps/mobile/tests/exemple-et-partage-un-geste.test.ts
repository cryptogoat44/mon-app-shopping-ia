import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import data from "../src/lib/example-guide.json";
import { EXAMPLE_IMAGE, EXAMPLE_MAX_AREA, EXAMPLE_PIECE, EXAMPLE_ROUTE, exampleOffers, exampleZoneFits } from "../src/lib/example-guide";
import { SHARE_GESTURE_KEY, claimShareGesture, shareGestureDue, supportsShareGesture } from "../src/lib/share-gesture";
import { firstRunHelps, type GuideStore } from "../src/lib/first-run-guide";
import { canLeaveForSharedItem, type NavigationStateLike } from "../src/lib/shared-item";

// Croquis 49 « Un exemple guidé au premier lancement » et 50 « Apprendre à mettre Spotto en favori du partage »
// (validés par le fondateur le 16 décembre 2026 ; analyse « expérience », n° 5 et 16). Logique pure et lecture du code
// des écrans (aucun rendu).

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
const NBSP = " ";

/** Stockage factice (AsyncStorage) : une table en mémoire, qui peut tomber en panne. */
function fakeStore(options: { failRead?: boolean; failWrite?: boolean } = {}): GuideStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: vi.fn(async (key: string) => {
      if (options.failRead) throw new Error("stockage indisponible");
      return values.get(key) ?? null;
    }),
    setItem: vi.fn(async (key: string, value: string) => {
      if (options.failWrite) throw new Error("stockage plein");
      values.set(key, value);
    }),
  };
}

describe("croquis 49 : l'exemple guidé, un résultat préparé rangé dans l'app", () => {
  it("le résultat préparé est marqué comme un exemple : des prix, des rangs de boutiques, aucun lien, aucun nom", () => {
    expect(data.example).toBe(true);
    const raw = readFileSync(join(SRC, "lib/example-guide.json"), "utf8");
    // Refusé : un lien (boutique réelle, lien affilié), un nom de boutique ou de marque écrit dans les données.
    expect(raw).not.toMatch(/https?:|url|affil|merchant|brand|[A-Za-z]{3,}\.(?:com|fr)\b/i);
    expect(Object.keys(data).sort()).toEqual(["currency", "example", "image", "offers", "piece", "version"]);
    for (const offer of data.offers) expect(Object.keys(offer).sort()).toEqual(["price", "shop"]);
    // Les noms viennent des catalogues, et disent « exemple » dans les deux langues.
    expect(fr.exampleGuide.shops).toHaveLength(data.offers.length);
    expect(en.exampleGuide.shops).toHaveLength(data.offers.length);
    for (const name of fr.exampleGuide.shops) expect(name).toMatch(/^Boutique exemple /);
    for (const name of en.exampleGuide.shops) expect(name).toMatch(/^Example shop /);
  });

  it("les boutiques, de la moins chère à la plus chère ; un rang inconnu ou un prix illisible est écarté", () => {
    const offers = exampleOffers(3);
    expect(offers.map((offer) => offer.price)).toEqual([89, 95, 119]);
    expect(offers.every((offer) => offer.currency === "EUR")).toBe(true);
    // Un catalogue plus court que les données : seules les boutiques nommées restent.
    expect(exampleOffers(1)).toEqual([{ shop: 0, price: 89, currency: "EUR" }]);
    expect(exampleOffers(0)).toEqual([]);
  });

  it("le tracé convient s'il couvre le sac sans englober toute la silhouette", () => {
    expect(EXAMPLE_IMAGE).toEqual({ width: 300, height: 380 });
    // Permis : un tour serré du sac, ou un peu large.
    expect(exampleZoneFits({ ...EXAMPLE_PIECE })).toBe(true);
    expect(exampleZoneFits({ x: EXAMPLE_PIECE.x - 0.05, y: EXAMPLE_PIECE.y - 0.05, width: EXAMPLE_PIECE.width + 0.1, height: EXAMPLE_PIECE.height + 0.1 })).toBe(true);
    // Refusé : toute l'image, la tête, les chaussures, la moitié du sac seulement.
    expect(exampleZoneFits({ x: 0, y: 0, width: 1, height: 1 })).toBe(false);
    expect(exampleZoneFits({ x: 0.38, y: 0.1, width: 0.2, height: 0.15 })).toBe(false);
    expect(exampleZoneFits({ x: 0.35, y: 0.82, width: 0.25, height: 0.12 })).toBe(false);
    expect(exampleZoneFits({ x: EXAMPLE_PIECE.x, y: EXAMPLE_PIECE.y, width: EXAMPLE_PIECE.width / 2, height: EXAMPLE_PIECE.height / 2 })).toBe(false);
    expect(EXAMPLE_MAX_AREA).toBeLessThanOrEqual(0.25);
  });

  it("l'écran : aucun appel au serveur, aucun lien, aucune recherche comptée ; le geste commun ; l'exemple dit deux fois", () => {
    expect(EXAMPLE_ROUTE).toBe("/exemple");
    const screen = code("app/(app)/exemple.tsx");
    // Refusé : le client du serveur, un lien de boutique, l'ouverture d'une adresse, la mesure d'une recherche.
    expect(screen).not.toMatch(/@\/lib\/api\b|@\/api\/|fetch\(|openMerchantLink|MerchantLinkButton|Linking|useShopWatch|useSpotLaunch|track\(/);
    // La couche commune où l'on entoure une pièce, posée sur le dessin de l'app (jamais une image).
    expect(screen).toContain("<TraceLayer");
    expect(screen).toContain("<ExampleLookArt />");
    expect(screen).not.toMatch(/expo-image|<Image\b|https?:\/\//);
    // L'exemple se dit en haut du résultat et sous les boutiques.
    expect(screen).toContain("{t.exampleGuide.resultTop}");
    expect(screen).toContain("{t.exampleGuide.resultNote}");
    // « Voir le résultat » jamais désactivé (VoiceOver, clavier du site : aucune impasse) ; « Passer », « ‹ » et « À vous »
    // reviennent à Spotter.
    expect(screen).toContain('<Button label={t.exampleGuide.seeResult} onPress={showResult}');
    expect(screen).not.toMatch(/seeResult[^\n]*disabled/);
    expect(screen).toContain('const leave = () => router.dismissTo("/");');
    expect(screen).toContain("<PushedHeader onBack={leave}");
    expect(screen).toContain('<Button variant="tertiary" label={t.exampleGuide.skip} onPress={leave}');
    expect(screen).toContain('<Button label={t.exampleGuide.yourTurn} onPress={leave}');
    // VoiceOver part du titre du résultat ; le tracé manqué est dit.
    expect(screen).toContain('useAccessibilityFocus(resultTitle, phase === "result");');
    expect(screen).toContain("useAnnounce(missed ? t.exampleGuide.miss : null);");
    // Pendant le tracé, la page ne défile pas ; le fondu du résultat, aucun avec « Réduire les animations ».
    expect(screen).toContain("scrollEnabled={!tracing}");
    expect(screen).toContain("if (reduceMotion) return;");
  });

  it("le guide finit sur « Essayez sur cet exemple » (bouton encadré), qui ouvre l'exemple et termine le guide une fois", () => {
    const guide = code("components/first-run-guide.tsx");
    expect(guide).toContain('<Button variant="secondary" label={t.exampleGuide.title} onPress={tryExample}');
    expect(guide).toContain("router.push(EXAMPLE_ROUTE);\n    close();");
    // « Compris » reste, après lui ; la mesure du guide n'est envoyée qu'à un seul endroit.
    expect(guide.indexOf("onPress={tryExample}")).toBeLessThan(guide.indexOf("onPress={close}"));
    expect(guide.match(/trackFirstRunGuide\(/g)).toHaveLength(1);
  });

  it("les textes du croquis, en français et en anglais, avec les espaces insécables", () => {
    expect(fr.exampleGuide.title).toBe("Essayez sur cet exemple");
    expect(fr.exampleGuide.body).toBe("Entourez le sac avec votre doigt. Cet essai ne compte pas dans vos recherches.");
    expect(fr.exampleGuide.seeResult).toBe("Voir le résultat");
    expect(fr.exampleGuide.skip).toBe("Passer");
    expect(fr.exampleGuide.yourTurn).toBe("À vous");
    expect(fr.exampleGuide.imageHint).toBe(`Entourez le sac du doigt, ou touchez «${NBSP}Voir le résultat${NBSP}».`);
    expect(fr.exampleGuide.resultNote).toContain(`${NBSP}: boutiques et prix fictifs, sans lien.`);
    expect(en.exampleGuide.title).toBe("Try it on this example");
    expect(en.exampleGuide.yourTurn).toBe("Your turn");
  });

  it("une adresse de l'exemple ne retient pas un vrai partage qui arrive (rien à perdre sur cet écran)", () => {
    const app = { name: "(app)", state: { index: 1, routes: [{ name: "(tabs)", state: { index: 0, routes: [{ name: "index" }] } }, { name: "exemple" }] } };
    const root: NavigationStateLike = { index: 0, routes: [{ name: "__root", state: { index: 0, routes: [app] } }] };
    expect(canLeaveForSharedItem(root)).toBe(true);
  });
});

describe("croquis 50 : la carte du partage en un geste, une fois, après la première pièce trouvée", () => {
  it("une fois par appareil, sur l'app iPhone seulement ; stockage illisible : jamais", async () => {
    expect(SHARE_GESTURE_KEY).toMatch(/^spotto\.[a-z-]+$/);
    expect(supportsShareGesture("ios")).toBe(true);
    for (const os of ["web", "android"]) expect(supportsShareGesture(os)).toBe(false);
    const store = fakeStore();
    expect(await shareGestureDue(store)).toBe(true);
    // Lue sans rien marquer.
    expect(store.values.size).toBe(0);
    expect(await claimShareGesture(store)).toBe(true);
    expect(store.values.get(SHARE_GESTURE_KEY)).toBe("1");
    expect(await claimShareGesture(store)).toBe(false);
    expect(await shareGestureDue(store)).toBe(false);
    expect(await shareGestureDue(fakeStore({ failRead: true }))).toBe(false);
    expect(await claimShareGesture(fakeStore({ failRead: true }))).toBe(false);
    expect(await claimShareGesture(fakeStore({ failWrite: true }))).toBe(false);
  });

  it("une aide par visite : la carte passe la première après la première pièce, jamais avant ; pas encore su : rien", () => {
    expect(firstRunHelps(false, "hidden", false, true, true)).toEqual(["shareGesture"]);
    expect(firstRunHelps(false, "hidden", false, false, true)).toEqual(["shareGesture"]);
    // Déjà vue : l'astuce d'iOS 26 à sa place, puis la question (comme avant).
    expect(firstRunHelps(false, "hidden", false, true, false)).toEqual(["tip"]);
    expect(firstRunHelps(false, "hidden", false, false, false)).toEqual(["latestVideoQuestion"]);
    // Pas encore su (ou un partage qui s'ouvre) : rien, jamais une carte puis une autre dans la même visite.
    expect(firstRunHelps(false, "hidden", false, true, null)).toEqual([]);
    expect(firstRunHelps(false, "hidden", false, false, null)).toEqual([]);
    // Refusé : avant la première pièce (historique vide), la carte ne paraît jamais.
    for (const guide of ["unknown", "shown", "hidden"] as const) {
      for (const closed of [false, true]) expect(firstRunHelps(true, guide, closed, true, true)).not.toContain("shareGesture");
    }
  });

  it("à la place du guide, sous les outils de Spotter ; l'astuce d'iOS 26 aussi, dessinée de la même façon", () => {
    const screen = code("app/(app)/(tabs)/index.tsx");
    const at = (part: string) => screen.indexOf(part);
    const card = at('{helps.includes("shareGesture") ? <ShareGestureCard /> : null}');
    const tip = at('{helps.includes("tip") ? <VisualSearchTip /> : null}');
    expect(card).toBeGreaterThan(at("<EntryTiles"));
    expect(tip).toBeGreaterThan(at("<EntryTiles"));
    expect(card).toBeGreaterThan(at('{helps.includes("guide") ? <FirstRunGuide'));
    expect(screen.match(/<ShareGestureCard /g)).toHaveLength(1);
    expect(screen.match(/<VisualSearchTip /g)).toHaveLength(1);
    expect(code("components/visual-search-tip.tsx")).toContain("<GestureLessonCard");
    expect(code("components/share-gesture-card.tsx")).toContain("<GestureLessonCard");
  });

  it("un dessin, jamais une capture ni le logo d'une autre app ; caché à VoiceOver ; « Réduire les animations » : rien ne bouge", () => {
    for (const file of ["components/gesture-lesson.tsx", "components/share-gesture-card.tsx", "components/visual-search-tip.tsx", "components/example-art.tsx"]) {
      expect(code(file), file).not.toMatch(/expo-image|<Image\b|require\(|https?:\/\//);
    }
    const lesson = code("components/gesture-lesson.tsx");
    expect(lesson).toContain('<View style={styles.art} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>');
    expect(lesson).toContain("if (reduceMotion) {\n      progress.setValue(steps);\n      return;\n    }");
    expect(lesson).toContain("if (reduceMotion) return setGone(true);");
    expect(lesson).toContain("Animated.loop(cycle, { iterations: LESSON_LOOPS })");
    expect(lesson).toContain('<Button variant="secondary" label={doneLabel} onPress={close}');
    // Les autres apps de la feuille dessinée : des tuiles neutres sans nom (aucune app réelle nommée).
    const card = code("components/share-gesture-card.tsx");
    expect(card).not.toMatch(/Messages|Mail|Notes|WhatsApp|TikTok|Instagram/);
    // Retours du fondateur sur le build 11 (point 32, simulateur) : notre app a sa vraie icône (le « S » ivoire sur l'eau noire),
    // plus un rond noir ; la seule image de ces cartes, et la seule permise : l'icône de Spotto.
    expect(card).toContain("<AppIcon size={TILE} />");
    expect(card).toContain("<AppIcon size={20} />");
    expect(code("components/visual-search-tip.tsx")).toContain("<AppIcon size={40} />");
    const icon = code("components/app-icon.tsx");
    expect([...icon.matchAll(/require\("([^"]+)"\)/g)].map((match) => match[1])).toEqual(["../../assets/images/icon-petite.png"]);
    // Ménage avant le build 16 : une copie de 180 pixels au lieu de la grande icône de 1024 (317 Ko), que l'app embarquait
    // pour la montrer à 48 points au plus. Nette sur un écran ×3 : sa largeur, lue dans l'en-tête du PNG, couvre 48 × 3.
    const picture = readFileSync(join(__dirname, "../assets/images/icon-petite.png"));
    expect(picture.readUInt32BE(16)).toBeGreaterThanOrEqual(3 * 48);
    expect(picture.readUInt32BE(20)).toBe(picture.readUInt32BE(16));
    expect(icon).not.toMatch(/https?:\/\//);
    expect(icon).toContain('accessibilityElementsHidden importantForAccessibility="no-hide-descendants"');
    for (const file of ["components/share-gesture-card.tsx", "components/visual-search-tip.tsx", "components/example-art.tsx"]) {
      expect(code(file), file).not.toContain("AppTileMark");
    }
  });

  it("les textes du croquis 50, « Compris » comme le guide, en français et en anglais", () => {
    expect(fr.shareGesture.title).toMatch(/ en un geste depuis TikTok$/);
    expect(fr.shareGesture.body).toMatch(new RegExp(`^Dans TikTok ou Instagram, touchez Partager, puis «${NBSP}Plus${NBSP}» et ajoutez .+ à vos favoris${NBSP}: il sera toujours en premier\\.$`));
    expect(fr.shareGesture.done).toBe("Compris");
    expect(fr.visualSearchTip.dismiss).toBe("Compris");
    expect(en.shareGesture.done).toBe("Got it");
    expect(en.visualSearchTip.dismiss).toBe("Got it");
    expect(fr.shareGesture.more).toBe("Plus");
    expect(fr.shareGesture.favorites).toBe("Favoris");
  });
});
