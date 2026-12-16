import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Assemblage du build 5 : l'écran du résultat appartenait à un autre lot quand
// « effacer l'historique » a été fabriqué. La ligne « Supprimer cette
// recherche » y est posée ici : c'est le seul moyen trouvable à la souris sur
// le site (l'appui long n'existe que sur iPhone).
const screen = readFileSync(join(__dirname, "../src/app/(app)/spot/result.tsx"), "utf8");
const sheet = readFileSync(join(__dirname, "../src/components/history-erase-sheet.tsx"), "utf8");

/** Vrai si l'écran pose le lien, en bas du contenu défilant du résultat réussi, avec le retour à l'accueil après l'effacement. */
function poseLeLien(source: string): boolean {
  return (
    source.includes('import { EraseThisSearchLink } from "@/components/history-erase-sheet";') &&
    // Croquis 42 (16 décembre 2026) : « Que cherchez-vous ? » n'est plus affiché d'office en bas ; ouvert depuis la
    // feuille « Ce n'est pas la bonne pièce ? », parti de lui-même ou déjà lancé, il garde sa place, juste avant le lien.
    /\{describeOpen \|\| autoTextRunning \|\| textSearchUsed \? textSearch\(!describeOpen\) : null\}\s*\{\/\*[^]*?\*\/\}\s*\{result\.searchId \? <EraseThisSearchLink searchId=\{result\.searchId\} onErased=\{\(\) => closeSpotter\(router\)\} \/> : null\}\s*<\/ScrollView>/.test(
      source,
    )
  );
}

describe("assemblage : « Supprimer cette recherche » sur l'écran du résultat", () => {
  it("permis : le lien est posé en bas du résultat réussi et ramène à l'accueil une fois la recherche effacée", () => {
    expect(poseLeLien(screen)).toBe(true);
  });

  it("refusé : l'écran sans le lien, ou avec un lien qui ne ferme pas le résultat effacé", () => {
    expect(poseLeLien(screen.replace(/\{result\.searchId \? <EraseThisSearchLink[^\n]*\n/, ""))).toBe(false);
    expect(poseLeLien(screen.replace("onErased={() => closeSpotter(router)}", "onErased={() => undefined}"))).toBe(false);
  });

  it("le lien reste caché tant que le serveur n'annonce pas la fonction (sans la migration 0059)", () => {
    expect(sheet).toMatch(/export function EraseThisSearchLink[^]*?const available = useHistoryEraseAvailable\(\);[^]*?if \(!available\) return null;/);
  });
});

describe("assemblage : la ligne de l'IA du lot 7B sur l'écran du résultat", () => {
  /** Vrai si le bloc des mots reçoit « foundByAi » calculé par la fonction du lot (jamais une valeur en dur). */
  const poseLaLigne = (source: string) =>
    /import \{[^}]*\bpieceFoundByAiShown\b[^}]*\} from "@\/lib\/words-outcome";/.test(source) &&
    /<WordsOutcome[^]*?foundByAi=\{pieceFoundByAiShown\(result, launchWords, fromLaunch\.current\)\}[^]*?\/>/.test(source);

  it("permis : le bloc des mots reçoit la ligne de l'IA, calculée sur le résultat et les mots du lancement", () => {
    expect(poseLaLigne(screen)).toBe(true);
  });

  it("refusé : sans la prop, ou avec une valeur en dur (la ligne ne doit paraître que si le cadre de l'IA a servi)", () => {
    expect(poseLaLigne(screen.replace(/\n\s*foundByAi=\{[^\n]*\}/, ""))).toBe(false);
    expect(poseLaLigne(screen.replace("foundByAi={pieceFoundByAiShown(result, launchWords, fromLaunch.current)}", "foundByAi={true}"))).toBe(false);
  });
});
