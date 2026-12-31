import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Parcours à l'écran « nouveautés » (pnpm --filter backend parcours-ecran) :
// il attend des textes EXACTS de l'app (getByText, exact: true). Une phrase
// changée dans l'app sans l'être ici fait échouer le parcours du fondateur
// sur son Mac, bien après coup (cas de la bio retirée, devenue « … avec le
// lien de votre profil s'il y en avait un. » avec 0049). Lus comme du texte,
// sans base ni navigateur.

const SCENARIO = readFileSync(join(__dirname, "../scripts/parcours-ecran/scenarios/nouveautes.ts"), "utf8");
const FR = readFileSync(join(__dirname, "../../mobile/src/i18n/fr.ts"), "utf8");

/** La valeur entre guillemets d'une clé, dans un des deux fichiers. */
function quoted(source: string, key: string): string {
  const match = new RegExp(`\\b${key}: "([^"]*)"`).exec(source);
  if (!match) throw new Error(`clé introuvable : ${key}`);
  return match[1]!;
}

describe("parcours « nouveautés » : la modération des profils attend les phrases de l'app", () => {
  it("la personne lit dans son Activité la phrase de la bio retirée, telle que l'app l'affiche", () => {
    expect(quoted(SCENARIO, "bioRetireeMembre")).toBe(quoted(FR, "moderationBioRemoved"));
    expect(quoted(SCENARIO, "bioRetireeMembre")).toContain("avec le lien de votre profil");
  });

  it("le bouton et le message de réussite de l'administrateur", () => {
    expect(quoted(SCENARIO, "retirerBio")).toBe(quoted(FR, "removeBio"));
    expect(quoted(SCENARIO, "bioRetiree")).toBe(quoted(FR, "bioRemovedSaved"));
  });
});

// Ménage avant le build 16 (29 décembre 2026) : la connexion attendait « Email » et une ancienne phrase d'accueil, et les
// tuiles de Spotter étaient cherchées par un texte qui n'est plus écrit (la phrase est seulement lue par VoiceOver) :
// presque tous les parcours s'arrêtaient à la connexion en français. Ces textes sont comparés à ceux de l'app.
describe("connexion et accueil : les parcours attendent les textes de l'app", () => {
  const PARCOURS = join(__dirname, "../scripts/parcours-ecran");
  const BOITE = readFileSync(join(PARCOURS, "boite-a-outils.ts"), "utf8");
  const EN = readFileSync(join(__dirname, "../../mobile/src/i18n/en.ts"), "utf8");
  const outils = [
    { nom: "boite-a-outils.ts", texte: BOITE },
    ...readdirSync(join(PARCOURS, "scenarios")).map((nom) => ({ nom, texte: readFileSync(join(PARCOURS, "scenarios", nom), "utf8") })),
  ];

  /** Le morceau de `debut` à `fin` ; les deux doivent exister. */
  function morceau(source: string, debut: string, fin: string): string {
    const de = source.indexOf(debut);
    const a = source.indexOf(fin, de + debut.length);
    if (de === -1 || a === -1) throw new Error(`morceau introuvable : ${debut.trim()}`);
    return source.slice(de, a);
  }

  /** Ce que l'app affiche à la connexion et sur Spotter, dans une langue. */
  function app(source: string) {
    const connexion = morceau(source, "\n    continueWithApple:", "\n    signUp: {");
    return {
      email: quoted(connexion, "email"),
      motDePasse: quoted(connexion, "password"),
      seConnecter: quoted(connexion, "cta"),
      accueil: quoted(morceau(source, "\n  spotter: {", "\n  },"), "lead"),
      derniereEtape: quoted(morceau(source, "\n  completeProfile: {", "\n  },"), "title"),
      ajouterVideo: quoted(morceau(source, "\n  spotter: {", "\n  },"), "addVideo"),
      ajouterPhoto: quoted(morceau(source, "\n  spotter: {", "\n  },"), "addPhoto"),
    };
  }

  it("refusé : une copie de la phrase d'accueil qui n'est plus celle de l'app, ou « Email » cherché sur un écran en français", () => {
    const phrases = outils.flatMap(({ nom, texte }) => [...texte.matchAll(/"(Retrouvez une pièce[^"]*)"/g)].map((trouve) => ({ nom, phrase: trouve[1] })));
    expect(phrases.length).toBeGreaterThan(0);
    for (const { nom, phrase } of phrases) expect(phrase, nom).toBe(app(FR).accueil);
    for (const { nom, texte } of outils) expect(texte, nom).not.toContain('getByLabel("Email"');
  });

  it("la connexion : le champ, le mot de passe, le bouton et l'écran d'arrivée, en français et en anglais", () => {
    for (const [langue, source] of [["fr", FR], ["en", EN]] as const) {
      const attendus = morceau(morceau(BOITE, "export const TEXTES_CONNEXION = {", "} as const;"), `\n  ${langue}: {`, "\n  },");
      const textes = app(source);
      for (const cle of ["email", "motDePasse", "seConnecter", "accueil", "derniereEtape"] as const) expect(quoted(attendus, cle), `${langue} : ${cle}`).toBe(textes[cle]);
    }
  });

  it("les tuiles de Spotter, trouvées par leur nom lu (« Vidéo, Ajouter une vidéo »), jamais par un texte écrit", () => {
    const tuiles = readFileSync(join(__dirname, "../../mobile/src/components/spot-entry.tsx"), "utf8");
    expect(tuiles).toContain("accessibilityLabel={`${t.spotter.tileVideo}, ${videoLabel}`}");
    expect(tuiles).toContain("accessibilityLabel={`${t.spotter.tilePhoto}, ${t.spotter.addPhoto}`}");
    const textes = readFileSync(join(PARCOURS, "scenarios/lot-4-ter-outils.ts"), "utf8");
    for (const [debut, fin, source] of [["\nconst FR = {", "\n};", FR], ["\n  en: {", "\n  },", EN]] as const) {
      expect(quoted(morceau(textes, debut, fin), "ajouterVideo")).toBe(app(source).ajouterVideo);
      expect(quoted(morceau(textes, debut, fin), "ajouterPhoto")).toBe(app(source).ajouterPhoto);
    }
    for (const { nom, texte } of outils) expect(texte, nom).not.toMatch(/visible\(page, [^)]*ajouter(Video|Photo)\)/);
    const spotter = readFileSync(join(PARCOURS, "scenarios/spotter-outils.ts"), "utf8");
    expect(morceau(spotter, "export function tuile(", "\n}")).toContain('page.getByRole("button", { name: nom }).filter({ visible: true })');
    expect(morceau(spotter, "export async function ouvrirSpotter(", "\n}")).toContain("tuile(page, texteAccueil)");
    expect(morceau(spotter, "export async function choisirFichier(", "\n}")).toContain("tuile(page, texte)");
  });
});
