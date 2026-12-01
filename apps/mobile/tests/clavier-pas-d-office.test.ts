import { readFileSync } from "node:fs";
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

  it("refusé : la question d'un lien ouvre le clavier dès l'arrivée ; permis : au retour par « Décrire la pièce autrement »", () => {
    const view = code("components/video-link-analysis.tsx");
    expect(view.match(/autoFocus/g)).toEqual(["autoFocus"]);
    expect(view).toContain("autoFocus={focusQuery}");
  });

  it("permis : le clavier après un geste qui demande à écrire, ou sur un écran fait d'un seul champ", () => {
    // La loupe des Envies, « Modifier » le titre d'une pièce du Vault, « Nouvelle collection »,
    // « Rechercher des membres », la feuille « Identifier des personnes » (vide tant qu'on n'a rien tapé).
    expect(code("components/wishlist-tools.tsx")).toContain("autoFocus={searchOpened}");
    expect(code("app/(app)/vault-item/[id].tsx")).toMatch(/autoFocus/);
    expect(code("components/collection-name-sheet.tsx")).toMatch(/autoFocus/);
    expect(code("app/(app)/people-search.tsx")).toMatch(/autoFocus/);
    expect(code("app/(app)/post-item/new.tsx")).toMatch(/autoFocus/);
  });
});
