import { describe, expect, it } from "vitest";
import { appSources, elements, fakeSource, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité, règles R8 et R12 (décision du fondateur du 16 décembre 2026 : « une application
// homogène, élégante… Je ne veux que tu rates aucun endroit ») : un champ de saisie est LE champ commun
// (components/text-field.tsx : plein, en capsule, 52 pt, bord à l'encre quand on écrit, libellé dans le champ et nom
// pour VoiceOver) ; une recherche est LE champ de recherche commun (components/search-field.tsx, nouveau look, version 6 :
// avant, dix copies). Un <TextInput> écrit ailleurs : seulement les places listées, chacune avec sa raison,
// et chacune garde le clavier aux couleurs de l'app et un nom pour VoiceOver. Les réglages de clavier et de
// remplissage de chaque champ sont relus par tests/champs-de-saisie.test.ts.

const SHARED_FIELD = "components/text-field.tsx";

/** Les <TextInput> hors du champ commun, et pourquoi. */
const INPUT_ALLOWED: Record<string, string> = {
  "components/search-field.tsx":
    "LE champ de recherche (Fil, Messages, Envies, listes de membres, « Envoyer à… », les personnes à identifier) : la loupe et la croix dans la capsule ; aucun de ces écrans n'a plus de champ à lui",
  "app/(app)/conversation.tsx": "la zone d'écriture d'un message : la capsule avec le rond d'envoi dedans (croquis « Conversation »)",
  "components/birth-date-field.tsx": "la date de naissance, avant le premier essayage et avant un abonnement : son nom à gauche, la date à droite, qui se met en forme en l'écrivant (croquis « accord » validé le 30 décembre 2026)",
  "components/write-bar.tsx": "la barre où l'on écrit un mot et l'envoie (« Nouvelle collection ») : la même capsule que dans Messages, le rond noir dedans (croquis validé le 28 décembre 2026)",
  "components/recent-searches.tsx": "le champ de recherche de Spotter (R5, croquis 14), dans la barre qui monte en haut",
  "components/spot-launch-views.tsx": "le champ des mots d'une recherche de pièce (« Préciser », croquis 22) : un champ de recherche",
  "components/link-entry.tsx": "le champ du lien collé, avec l'icône du lien, la croix et le bouton « Coller » d'Apple dans la même ligne",
  "components/signup-code.tsx":
    "le code à 6 chiffres de l'inscription (croquis 31, validé le 16 décembre 2026) : six cases dessinées, un seul champ caché dessus qui reçoit la frappe, le collage et le code proposé par l'iPhone",
};

/** Les écrans et les feuilles qui cherchent avec le champ de recherche commun. */
const SEARCH_PLACES = [
  "app/(app)/(tabs)/messages.tsx",
  "app/(app)/choisir-conversation.tsx",
  "app/(app)/envoyer-envie.tsx",
  "app/(app)/membres.tsx",
  "app/(app)/post-item/new.tsx",
  "components/profile-search.tsx",
  "components/send-sheet.tsx",
  "components/wishlist-tools.tsx",
];

/** Les <TextInput> d'un source, hors du champ commun. */
function inputs(source: Source) {
  return source.name === SHARED_FIELD ? [] : elements(source.code, "TextInput");
}

/** Les écarts à R8 et R12 : un <TextInput> hors des places listées ; ou, dans une place listée, sans le clavier aux
 * couleurs de l'app ou sans nom pour VoiceOver. */
function fieldFindings(sources: Source[]): string[] {
  return sources.flatMap((source) =>
    inputs(source)
      .filter((input) => !(source.name in INPUT_ALLOWED) || !/\bkeyboardAppearance=\{getActiveScheme\(\)\}/.test(input.open) || !/\baccessibilityLabel=/.test(input.open))
      .map((input) => `${source.name}:${input.line}`),
  );
}

describe("R8 : un champ de saisie est le champ commun (components/text-field.tsx)", () => {
  const sources = appSources();

  it("aucun <TextInput> hors du champ commun et des places listées ; chacune au clavier de l'app, avec un nom", () => {
    expect(fieldFindings(sources)).toEqual([]);
  });

  it("le champ commun garde le clavier aux couleurs de l'app, le libellé comme indication et comme nom", () => {
    const shared = elements(sources.find((source) => source.name === SHARED_FIELD)!.code, "TextInput");
    expect(shared).toHaveLength(1);
    // Le libellé quitte le champ seulement quand il est écrit au-dessus (`labelAbove`), ou quand l'écran a déjà écrit la
    // consigne (`labelHidden`) ; il reste toujours le nom du champ pour VoiceOver.
    for (const rule of ["keyboardAppearance={getActiveScheme()}", "placeholder={labelAbove || labelHidden ? undefined : label}", "accessibilityLabel={label}"]) expect(shared[0]!.open).toContain(rule);
    const source = sources.find((one) => one.name === SHARED_FIELD)!.code;
    expect(source).toMatch(/\{labelAbove \? \([\s\S]*?\{label\}\s*<\/Text>/);
    expect(source).toContain("labelAbove = false,");
    expect(source).toContain("labelHidden = false,");
  });

  it("chaque recherche passe par le champ de recherche commun, avec son nom pour VoiceOver ; refusé : changer son clavier", () => {
    const used = sources.filter((source) => elements(source.code, "SearchField").length > 0);
    expect(used.map((source) => source.name).sort()).toEqual([...SEARCH_PLACES].sort());
    for (const source of used) {
      for (const field of elements(source.code, "SearchField")) {
        expect(field.open, source.name).toMatch(/\saccessibilityLabel=\{t\./);
        expect(field.open, source.name).toMatch(/\splaceholder=\{t\./);
        expect(field.open, source.name).not.toMatch(/\skeyboardAppearance=/);
      }
    }
  });

  it("les listes restent courtes : chaque place permise a encore son champ", () => {
    for (const file of Object.keys(INPUT_ALLOWED)) expect(inputs(sources.find((source) => source.name === file)!).length, file).toBeGreaterThan(0);
  });

  it("le garde-fou refuse un champ dessiné à la main, et un champ permis sans le clavier de l'app ; un type ou un commentaire ne comptent pas", () => {
    const handmade = '<TextInput style={styles.input} value={name} onChangeText={setName} placeholder={t.x.name} />';
    expect(fieldFindings([fakeSource("app/(app)/edit-profile.tsx", handmade)])).toEqual(["app/(app)/edit-profile.tsx:1"]);
    expect(fieldFindings([fakeSource("components/search-field.tsx", '<TextInput accessibilityLabel={t.x.search} returnKeyType="search" />')])).toEqual(["components/search-field.tsx:1"]);
    // Une recherche redessinée à la main dans un écran.
    expect(
      fieldFindings([fakeSource("components/wishlist-tools.tsx", '<TextInput accessibilityLabel={t.x.search} keyboardAppearance={getActiveScheme()} returnKeyType="search" />')]),
    ).toEqual(["components/wishlist-tools.tsx:1"]);
    expect(
      fieldFindings([fakeSource("components/search-field.tsx", '<TextInput accessibilityLabel={t.x.search} keyboardAppearance={getActiveScheme()} returnKeyType="search" />')]),
    ).toEqual([]);
    expect(fieldFindings([fakeSource("app/sign-in.tsx", "const passwordRef = useRef<TextInput>(null);\n// Avant : <TextInput style={styles.input} />\n<TextField label={t.auth.password} secure />")])).toEqual([]);
  });
});
