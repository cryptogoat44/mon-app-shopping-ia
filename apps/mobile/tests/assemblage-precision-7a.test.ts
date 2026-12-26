// Assemblage du build 5 (1er décembre 2026) : les lignes que le lot 7A « précision par écrit » a laissées à insérer
// dans l'écran Résultat (rapport precision-7a-corrections.md, six étapes), placées dans le fichier tel que les lots
// « résultats » et « galerie app » l'ont laissé. Test qui lit le source : chaque insertion est là (cas permis), et le
// même contrôle refuse l'écran où elle manque (cas refusé), sans déranger la rangée de tri collée, la barre du bas ni la galerie.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const screen = readFileSync(join(__dirname, "..", "src/app/(app)/spot/result.tsx"), "utf8");

/** Les six insertions, chacune avec ce qui la rend juste à sa place. */
const INSERTIONS: { name: string; present: (source: string) => boolean; remove: (source: string) => string }[] = [
  {
    name: "imports",
    present: (s) =>
      /\n  pieceMatchesWords,\n[\s\S]*?\} from "@\/lib\/price-first";/.test(s) &&
      s.includes('import { getDraft, shopWordsAllowed } from "@/lib/spot-draft";') &&
      s.includes('import { WordsOutcome } from "@/components/words-outcome";') &&
      // Lot 7B (ligne de l'IA) : le même import porte aussi pieceFoundByAiShown.
      /import \{ bottomWordsSectionHidden, (pieceFoundByAiShown, )?wordsOutcome, wordsShopPieces \} from "@\/lib\/words-outcome";/.test(s),
    remove: (s) => s.replace('import { WordsOutcome } from "@/components/words-outcome";\n', ""),
  },
  {
    name: "états launchWords et wordsSentToShops (rien pour un résultat rouvert)",
    present: (s) =>
      // Build 13 : lus par le numéro de cette recherche (lib/your-piece.ts, launchNotes), plus dans le brouillon en cours,
      // qui peut déjà être celui d'une autre pièce.
      s.includes("const [launch] = useState(() => launchNotes(shownSearchId));") &&
      s.includes("const [launchWords] = useState(() => (fromLaunch.current ? (launch?.draft.words ?? null) : null));") &&
      s.includes("const [wordsSentToShops] = useState(() => fromLaunch.current && launch !== null && shopWordsAllowed(launch.draft));"),
    remove: (s) => s.replace("fromLaunch.current && launch !== null && shopWordsAllowed(launch.draft)", "launch !== null"),
  },
  {
    name: "libellé « Correspond à vos mots » en premier",
    present: (s) => /function bigCardLabelText\(label: BigCardLabel\): string \{\n  if \(label === "words"\) return t\.result\.matchesYourWords;/.test(s),
    remove: (s) => s.replace('  if (label === "words") return t.result.matchesYourWords;\n', ""),
  },
  {
    name: "grande carte : pieceMatchesWords pièce par pièce",
    present: (s) => s.includes("bigCardLabel(selectedIndex, bestIndex, firstAvailableIndex(result), allPieces(result)[selectedIndex], pieceMatchesWords(result, selectedIndex))"),
    remove: (s) => s.replace(", pieceMatchesWords(result, selectedIndex))", ")"),
  },
  {
    // Croquis 29 (16 décembre 2026) : « Votre pièce » est posée sur la grande image ; la rangée des liens reste au-dessus.
    name: "WordsOutcome juste après la rangée des liens, au-dessus de la grande carte",
    present: (s) => {
      const at = s.indexOf("{videoLink || sheetActions.length > 0 || anotherPiece.pending ? (");
      const block = s.indexOf("<WordsOutcome", at);
      const bigCard = s.indexOf("{showBigCard ? (", at);
      return (
        at > 0 &&
        block > at &&
        block < bigCard &&
        s.includes("outcome={wordsOutcome(result, launchWords, fromLaunch.current, wordsSentToShops)}") &&
        s.includes('words={launchWords ?? ""}') &&
        s.includes("pieces={wordsShopPieces(result)}") &&
        // Croquis 42 « Mauvais résultat : un seul endroit » (16 décembre 2026) : plus de « Entourer une autre pièce » sous
        // les mots ; « Entourer à nouveau » est dans la feuille « Ce n'est pas la bonne pièce ? », juste au-dessus.
        !s.slice(block, bigCard).includes("onReframe=")
      );
    },
    remove: (s) => s.replace("outcome={wordsOutcome(result, launchWords, fromLaunch.current, wordsSentToShops)}", "outcome={wordsOutcome(result, launchWords, true, wordsSentToShops)}"),
  },
  {
    name: "section « vos mots » du bas cachée quand les boutiques viennent des mots",
    present: (s) => /\{bottomWordsSectionHidden\(result\) \? null : \(\s*<ResultComplement\s+source="words"/.test(s),
    remove: (s) => s.replace("{bottomWordsSectionHidden(result) ? null : (", "{false ? null : ("),
  },
];

describe("Assemblage 5 : l'écran Résultat montre ce que les mots ont donné (lot 7A)", () => {
  it("permis : les six insertions sont dans l'écran", () => {
    expect(INSERTIONS.filter((insertion) => !insertion.present(screen)).map((insertion) => insertion.name)).toEqual([]);
  });

  it.each(INSERTIONS.map((insertion) => [insertion.name, insertion] as const))("refusé : l'écran sans « %s »", (_name, insertion) => {
    const without = insertion.remove(screen);
    expect(without).not.toBe(screen);
    expect(insertion.present(without)).toBe(false);
  });

  it("la rangée de tri collée, la barre du bas et la galerie restent en place, avant le bloc des mots pour la rangée", () => {
    const sortBar = screen.indexOf("<ResultSortBar");
    const words = screen.indexOf("<WordsOutcome");
    expect(sortBar).toBeGreaterThan(0);
    expect(sortBar).toBeLessThan(words);
    expect(screen.indexOf("<PieceGallery")).toBeGreaterThan(words);
    expect(screen).toContain("<ResultTabBar");
    // Un seul bloc des mots : pas dans la barre du bas ni dans la galerie.
    expect(screen.split("<WordsOutcome").length).toBe(2);
  });
});
