import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { oneAtATime, withFinally } from "../src/lib/attempt";
import { startOfDay } from "../src/lib/clock";
import { PIECE_GRID_SMALL, pieceRows } from "../src/lib/piece-grid";
import { reuseHistoryEntries } from "../src/lib/recent-searches";

// Build 12, lot 7 (fluidité, audit du 18 décembre 2026), première partie : la même app, plus légère à faire défiler. Rien
// de visible ne change (mêmes écrans, textes, gestes et délais) ; chaque règle : ce qui reste pareil, ce qui est évité.
// Le passage au compilateur React des écrans du lot : tests/compilateur-react.test.ts.
const source = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

describe("les outils sans `finally` (lib/attempt.ts)", () => {
  it("withFinally : `after` passe après un succès (la valeur rendue) comme après une erreur (relancée telle quelle)", async () => {
    const calls: string[] = [];
    await expect(withFinally(async () => (calls.push("run"), 7), () => calls.push("after"))).resolves.toBe(7);
    expect(calls).toEqual(["run", "after"]);
    const failure = new Error("refusé");
    await expect(
      withFinally(
        async () => {
          throw failure;
        },
        () => calls.push("after again")
      )
    ).rejects.toBe(failure);
    expect(calls).toEqual(["run", "after", "after again"]);
  });

  it("oneAtATime : un geste à la fois (le second, lancé pendant le premier, est ignoré) ; libéré après un succès ou une erreur", async () => {
    const gate = oneAtATime();
    let finish: () => void = () => {};
    let runs = 0;
    const first = gate(() => {
      runs += 1;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    await gate(async () => {
      runs += 1;
    });
    expect(runs).toBe(1);
    finish();
    await first;
    await expect(
      gate(async () => {
        runs += 1;
        throw new Error("x");
      })
    ).rejects.toThrow("x");
    await gate(async () => {
      runs += 1;
    });
    expect(runs).toBe(3);
  });
});

describe("l'historique relu au retour sur Spotter (cause 8)", () => {
  const entry = (searchId: string, name = "Veste") => ({ searchId, createdAt: "2026-12-18T10:00:00Z", piece: { name } });

  it("rien de changé : la même liste (la grille ne se redessine pas) ; une ligne changée : seulement elle est nouvelle", () => {
    const shown = [entry("a"), entry("b"), entry("c")];
    expect(reuseHistoryEntries(shown, [entry("a"), entry("b"), entry("c")])).toBe(shown);
    const changed = reuseHistoryEntries(shown, [entry("a"), entry("b", "Manteau"), entry("c")]);
    expect(changed).not.toBe(shown);
    expect(changed[0]).toBe(shown[0]);
    expect(changed[1]).toEqual(entry("b", "Manteau"));
    expect(changed[2]).toBe(shown[2]);
    // Une nouvelle recherche en tête : les anciennes gardent leur objet.
    const fresh = reuseHistoryEntries(shown, [entry("z"), ...shown.map((e) => ({ ...e }))]);
    expect(fresh.map((e) => e.searchId)).toEqual(["z", "a", "b", "c"]);
    expect(fresh[1]).toBe(shown[0]);
    expect(reuseHistoryEntries(shown, [])).toEqual([]);
  });

  it("relue sans « chargement » quand la même recherche est déjà affichée ; une autre recherche (ou rien d'affiché) le montre encore", () => {
    const hook = source("lib/use-search-history.ts");
    expect(hook).toContain('if (!(shown.query === q && shown.entries.length > 0 && shown.status === "idle")) setStatus("loading");');
    expect(hook).toContain("setEntries(reuseHistoryEntries(previous.entries, [");
  });

  // Une recherche effacée pendant la visite (ici ou depuis le résultat) : tests/effacer-historique.test.ts.
});

describe("les listes et les cases", () => {
  it("Spotter : la grille cachée sous la recherche reste figée ; la liste rend 6 lignes d'abord, puis 2 par lot, sur 5 écrans", () => {
    const home = source("app/(app)/(tabs)/index.tsx");
    expect(home).toContain("const rows = searchMode.isOpen && history.query !== null && rowsAtOpen !== null ? rowsAtOpen : liveRows;");
    expect(home).toContain("initialNumToRender={6}");
    expect(home).toContain("maxToRenderPerBatch={2}");
    expect(home).toContain("windowSize={5}");
  });

  it("les cases de l'historique et du fil sont mémorisées, avec des fonctions stables ; les pièces de « Mes achats » rangées par rangées une fois", () => {
    expect(source("components/recent-searches.tsx")).toContain("export const RecentSearchTile = memo(function RecentSearchTile(");
    expect(source("components/history-search-mode.tsx")).toContain("const CompactRow = memo(function CompactRow(");
    const feed = source("app/(app)/(tabs)/feed/index.tsx");
    expect(feed).toContain("const FeedPost = memo(function FeedPost(");
    // Dans les deux fils ; nouveau look (version 6) : plus de filet entre deux publications (du vide, dans la publication
    // même), donc aucun séparateur à redessiner. Refusé : un séparateur écrit sur place, recréé à chaque rendu.
    expect(feed.match(/<FeedPost post=\{post\} menuFor=\{postMenu\} onAuthor=\{openAuthor\} onComments=\{openComments\} \/>/g)).toHaveLength(2);
    expect(feed).not.toContain("ItemSeparatorComponent");
    expect(source("components/post-card.tsx")).toContain("post: { paddingHorizontal: space.page, paddingBottom: space.page },");
    expect(feed).not.toMatch(/renderItem=\{\(\{ item: post \}\) => \(\s*<PostCard/);
    const profile = source("app/(app)/(tabs)/profile/index.tsx");
    // Trois par rangée (deux au très grand texte) : lib/piece-grid.ts.
    expect(profile).toContain("const vaultColumns = largeText ? PIECE_GRID.columns : PIECE_GRID_SMALL.columns;");
    expect(profile).toContain("const vaultRows = useMemo(() => pieceRows(items, vaultColumns), [items, vaultColumns]);");
    expect(PIECE_GRID_SMALL.columns).toBe(3);
    expect(pieceRows(["a", "b", "c", "d"], PIECE_GRID_SMALL.columns)).toEqual([["a", "b", "c"], ["d"]]);
    expect(profile).toContain("data={vaultRows}");
  });

  it("une case de grille ne garde plus son cadre (un rendu de moins) ; la grande image, si", () => {
    const tile = source("components/piece-tile.tsx");
    const handle = tile.slice(tile.indexOf("const handleLayout = "), tile.indexOf("const handleTileLayout = "));
    expect(handle).toMatch(/if \(variant === "hero"\) \{\s+const \{ width, height \} = event\.nativeEvent\.layout;\s+setFrame\(/);
    expect(handle).toContain("onLayout?.(event);");
  });

  it("l'originale du marchand passe après les vignettes dans les grilles (« card ») ; la grande image d'une fiche garde sa place", () => {
    const image = source("components/spot-image.tsx");
    expect(image).toContain('hdPriority={size === "card" ? "low" : "normal"}');
    expect(image).toContain("priority={hdPriority}");
    // Une seule image en reçoit : l'originale (la vignette garde l'ordre par défaut).
    expect(image.match(/priority=\{/g)).toHaveLength(1);
  });

  // 26 décembre 2026, « l'application manque de fluidité sur l'onglet spotter […] quand on descend ».
  it("l'originale d'une case de grille est réduite pendant sa lecture, jamais sur le fil d'affichage ; ailleurs, comme avant", () => {
    const image = source("components/spot-image.tsx");
    // Seulement une case (« card ») que la photo remplit : fiches, plein écran et photos entières ne changent pas.
    expect(image).toContain('frameRatio={size === "card" && fit === "cover" ? frameRatio : undefined}');
    expect(source("components/piece-tile.tsx")).toContain('frameRatio={variant === "grid" ? (aspectRatio ?? TILE_RATIO) : undefined}');
    // Une seule image réduite tôt, l'originale, et seulement quand sa place a la forme de la photo (sinon elle serait floue).
    expect(image.match(/enforceEarlyResizing=\{/g)).toHaveLength(1);
    expect(image).toContain("enforceEarlyResizing={box !== null}");
    expect(image).toContain("style={box ? [styles.hd, box] : StyleSheet.absoluteFill}");
    expect(image).toContain("const box = frameRatio !== undefined && current.shape && !current.hdAlone ? coverBox(current.shape, frameRatio) : null;");
    // Elle attend la vignette, qui dit cette forme ; son échec ou le délai de garde la libèrent : jamais une case sans photo.
    expect(image).toContain("const waitsForShape = frameRatio !== undefined && !current.thumbLoaded && !current.thumbFailed && !current.hdAlone;");
    expect(image).toContain("const timer = setTimeout(() => update({ hdAlone: true }), HD_ALONE_MS);");
    expect(image).toContain("{showHd && !waitsForShape ? ownFade ? <Appear");
  });

  it("le profil relu identique garde son objet (aucun écran ne se redessine pour rien)", () => {
    const auth = source("lib/auth-context.tsx");
    expect(auth).toContain("setProfile((current) => sameProfileOr(current, nextProfile));");
    expect(auth).toContain("return current !== null && JSON.stringify(current) === JSON.stringify(next) ? current : next;");
  });
});

describe("le jour des lignes de date d'une conversation", () => {
  // Point 74 des retours du build 12 : le jour vient de l'horloge commune (lib/use-clock.ts), qui prévient l'écran à
  // minuit et au retour (tests/horloge-commune.test.ts) ; plus d'une fausse horloge relue à chaque affichage.
  it("useDayStart : le début du jour de l'appareil, celui de l'horloge commune", () => {
    const now = new Date();
    expect(startOfDay(now.getTime())).toBe(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime());
    expect(source("lib/use-clock.ts")).toContain("const dayStartReading = () => startOfDay(clock.reading());");
    expect(source("lib/message-thread.ts")).not.toContain("export function useDayStart");
    expect(source("app/(app)/conversation.tsx")).toContain('import { useDayStart } from "@/lib/use-clock";');
  });
});
