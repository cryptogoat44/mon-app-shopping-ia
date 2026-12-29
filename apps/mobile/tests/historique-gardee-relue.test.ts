import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createPieceChanges, nextMoment, withoutPieces } from "../src/lib/history-marks";

// Ménage d'avant le build 16 (erreurs-3) : « Récemment spottées » se souvenait des pièces gardées et retirées depuis une
// case jusqu'au relancement de l'app, même quand l'historique relu disait autre chose : « Gardée » restait sur une pièce
// retirée depuis le résultat, ou ne revenait jamais sur une pièce gardée de nouveau. Une relecture partie APRÈS la fin du
// geste dit la vérité : la mémoire de l'écran s'efface alors pour les pièces de cette page.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

/** L'écran, sans React : les deux listes, et ce que dit la case (la même règle que stateOf). */
function ecran() {
  const changes = createPieceChanges();
  let keptHere: ReadonlySet<string> = new Set();
  let unkeptHere: ReadonlySet<string> = new Set();
  return {
    changes,
    garder: (id: string) => {
      changes.begin(id);
      keptHere = new Set(keptHere).add(id);
      unkeptHere = withoutPieces(unkeptHere, new Set([id]));
    },
    retirer: (id: string) => {
      changes.begin(id);
      unkeptHere = new Set(unkeptHere).add(id);
    },
    annuler: (id: string) => {
      changes.end(id);
      unkeptHere = withoutPieces(unkeptHere, new Set([id]));
    },
    relue: (startedAt: number, pieceIds: string[]) => {
      const settled = changes.settledIn({ startedAt, pieceIds });
      keptHere = withoutPieces(keptHere, settled);
      unkeptHere = withoutPieces(unkeptHere, settled);
    },
    gardee: (id: string, serveur: boolean) => (serveur || keptHere.has(id)) && !unkeptHere.has(id),
  };
}

describe("« Gardée » d'une case, après une relecture de l'historique", () => {
  it("gardée depuis la case, puis retirée depuis le résultat : la relecture suivante l'efface", () => {
    const e = ecran();
    e.garder("veste");
    expect(e.gardee("veste", false)).toBe(true);
    e.changes.end("veste");
    // Tout de suite après, même si le serveur ne le dit pas encore dans la liste affichée.
    expect(e.gardee("veste", false)).toBe(true);
    e.relue(nextMoment(), ["veste"]);
    expect(e.gardee("veste", true)).toBe(true);
    // Retirée ailleurs : la page relue ensuite dit « non gardée ».
    expect(e.gardee("veste", false)).toBe(false);
  });

  it("retirée depuis la case, puis gardée de nouveau depuis le résultat : « Gardée » revient", () => {
    const e = ecran();
    e.retirer("veste");
    e.changes.end("veste");
    expect(e.gardee("veste", true)).toBe(false);
    e.relue(nextMoment(), ["veste"]);
    expect(e.gardee("veste", true)).toBe(true);
  });

  it("pendant les 4 s d'« Annuler » : l'historique relu dit encore « gardée », la case non", () => {
    const e = ecran();
    e.retirer("veste");
    e.relue(nextMoment(), ["veste"]);
    expect(e.gardee("veste", true)).toBe(false);
    e.annuler("veste");
    expect(e.gardee("veste", true)).toBe(true);
  });

  it("« Garder » pas encore répondu, ou relecture partie avant sa réponse : la case garde « Gardée »", () => {
    const e = ecran();
    const partieAvant = nextMoment();
    e.garder("veste");
    const partiePendant = nextMoment();
    e.relue(partieAvant, ["veste"]);
    e.relue(partiePendant, ["veste"]);
    expect(e.gardee("veste", false)).toBe(true);
    e.changes.end("veste");
    e.relue(partiePendant, ["veste"]);
    expect(e.gardee("veste", false)).toBe(true);
  });

  it("« Garder » et sa publication ensemble : seulement après la fin des deux", () => {
    const e = ecran();
    e.garder("veste");
    e.garder("veste");
    e.changes.end("veste");
    expect(e.changes.settledIn({ startedAt: nextMoment(), pieceIds: ["veste"] }).size).toBe(0);
    e.changes.end("veste");
    expect(e.changes.settledIn({ startedAt: nextMoment(), pieceIds: ["veste"] })).toEqual(new Set(["veste"]));
  });

  it("une pièce plus bas que la page relue garde sa mémoire (sa ligne n'a pas été relue)", () => {
    const e = ecran();
    e.garder("sac");
    e.changes.end("sac");
    e.relue(nextMoment(), ["veste"]);
    expect(e.gardee("sac", false)).toBe(true);
  });

  it("rien à oublier : la même liste (aucune case redessinée)", () => {
    const kept: ReadonlySet<string> = new Set(["sac"]);
    expect(withoutPieces(kept, new Set(["veste"]))).toBe(kept);
    expect(withoutPieces(kept, new Set(["sac"]))).toEqual(new Set());
  });
});

describe("branchement", () => {
  it("la première page lue le dit à ceux qui écoutent, avec le moment de son départ (avant la demande)", () => {
    const hook = read("lib/use-search-history.ts");
    const load = hook.slice(hook.indexOf("const load = useCallback("), hook.indexOf("const loadMore = useCallback("));
    expect(load.indexOf("const startedAt = nextMoment();")).toBeGreaterThan(-1);
    expect(load.indexOf("const startedAt = nextMoment();")).toBeLessThan(load.indexOf("await getHistoryPage({ q })"));
    expect(load).toContain("readListeners.current.forEach((listener) => listener({ startedAt, pieceIds: page.map((entry) => entry.piece.id) }));");
    // Une réponse dépassée (une autre demande est partie) n'efface rien.
    expect(load.indexOf("if (request !== requestRef.current) return false;")).toBeLessThan(load.indexOf("readListeners.current.forEach("));
  });

  it("les cases : « Garder » et « Retirer » notés du toucher à la réponse, réussie ou non", () => {
    const actions = read("components/recent-search-actions.tsx");
    const keep = actions.slice(actions.indexOf("const keepPiece = useCallback("), actions.indexOf("const context = useMemo"));
    expect(keep.match(/changes\.current\.begin\(piece\.id\);/g)).toHaveLength(1);
    expect(keep.match(/changes\.current\.end\(piece\.id\);/g)).toHaveLength(2);
    const unkeep = actions.slice(actions.indexOf("unkeep: (entry) => {"), actions.indexOf("async function publish("));
    expect(unkeep.match(/changes\.current\.begin\(pieceId\);/g)).toHaveLength(1);
    expect(unkeep.match(/changes\.current\.end\(pieceId\);/g)).toHaveLength(2);
    expect(actions).toContain("const settled = changes.current.settledIn(read);");
  });
});
