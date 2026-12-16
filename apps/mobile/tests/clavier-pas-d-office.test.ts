import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Lot « simplicité » (retours du build 4, décision 1) : plus aucun clavier qui
// s'ouvre tout seul — « ce serait plutôt à la personne de taper, si elle le
// veut ». Gardé seulement après un geste qui demande à écrire (loupe,
// « Modifier », « Nouvelle collection », « Décrire la pièce autrement »…) ou
// sur un écran dont le seul contenu est un champ. Lecture du code (aucun rendu).

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

describe("plus de clavier d'office", () => {
  it("refusé : « Envoyer à un ami » ouvre le clavier dès l'arrivée ; permis : le champ de recherche est toujours là", () => {
    const screen = code("app/(app)/envoyer-envie.tsx");
    expect(screen).not.toMatch(/autoFocus/);
    expect(screen).toContain("accessibilityLabel={t.sendPiece.searchLabel}");
  });

  it("build 9 : la question d'un lien (analyse d'un lien par l'IA) est retirée avec son écran ; l'écran « vidéo partagée » n'ouvre aucun clavier d'office", () => {
    expect(existsSync(join(__dirname, "../src/components/video-link-analysis.tsx"))).toBe(false);
    expect(code("app/(app)/spot/lecteur.tsx")).not.toMatch(/autoFocus/);
    expect(code("components/official-gate.tsx")).not.toMatch(/autoFocus/);
  });

  it("permis : le clavier après un geste qui demande à écrire, ou sur un écran fait d'un seul champ", () => {
    // La loupe des Envies, « Modifier » le titre d'une pièce du Vault, « Nouvelle collection »,
    // « Rechercher des membres », la feuille « Identifier des personnes » (vide tant qu'on n'a rien tapé).
    expect(code("components/wishlist-tools.tsx")).toContain("autoFocus={searchOpened}");
    expect(code("app/(app)/vault-item/[id].tsx")).toMatch(/autoFocus/);
    expect(code("components/collection-name-sheet.tsx")).toMatch(/autoFocus/);
    // « Rechercher un profil » : la recherche du Fil ouverte d'emblée (charte d'homogénéité, R5) ; son champ (celui de
    // components/profile-search.tsx) prend le clavier en paraissant.
    expect(code("app/(app)/people-search.tsx")).toContain("useProfileSearch({ openAtStart: true })");
    expect(code("components/profile-search.tsx")).toMatch(/autoFocus/);
    expect(code("app/(app)/post-item/new.tsx")).toMatch(/autoFocus/);
  });
});
