import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepSameEntries, keepSamePage, keepUnchanged } from "../src/lib/same-list";

// Fluidité (30 décembre 2026, demande du fondateur) : une liste relue sans rien de nouveau ne redessine plus ses lignes
// (lib/same-list.ts), et les gestes d'une ligne mémorisée ne changent jamais d'identité (lib/use-stable-handlers.ts).

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const row = (id: string, likes = 0) => ({ id, likes, author: { name: "Camille" } });

describe("une liste relue", () => {
  it("rien de nouveau : la même liste est rendue, avec les mêmes objets", () => {
    const current = [row("a"), row("b")];
    expect(keepUnchanged(current, [row("a"), row("b")])).toBe(current);
    const none: { id: string }[] = [];
    expect(keepUnchanged(none, [])).toBe(none);
  });

  it("un élément changé : lui seul est neuf ; l'ordre et le contenu sont toujours ceux du serveur", () => {
    const current = [row("a"), row("b"), row("c")];
    const next = [row("new"), row("b", 1), row("a")];
    const kept = keepUnchanged(current, next);
    expect(kept).toEqual(next);
    expect(kept[0]).toBe(next[0]);
    expect(kept[1]).toBe(next[1]);
    expect(kept[2]).toBe(current[0]);
  });

  it("refusé : garder une ligne partie, une ligne de trop, ou l'ordre d'avant", () => {
    const current = [row("a"), row("b")];
    expect(keepUnchanged(current, [row("a")])).toEqual([row("a")]);
    expect(keepUnchanged(current, [])).toEqual([]);
    expect(keepUnchanged(current, [row("b"), row("a")]).map((item) => item.id)).toEqual(["b", "a"]);
    expect(keepUnchanged(null, [row("a")])).toEqual([row("a")]);
  });

  it("une page : la même si rien n'a changé ; un autre repère de suite en rend une autre", () => {
    const page = { items: [row("a")], nextCursor: "2" as string | null };
    expect(keepSamePage(page, { items: [row("a")], nextCursor: "2" })).toBe(page);
    const last = keepSamePage(page, { items: [row("a")], nextCursor: null });
    expect(last).toEqual({ items: [row("a")], nextCursor: null });
    expect(last.items).toBe(page.items);
    expect(keepSamePage(null, page)).toBe(page);
  });

  it("le Fil, l'Activité, le Profil, les Envies et les nouveautés s'en servent", () => {
    for (const path of ["app/(app)/(tabs)/feed/index.tsx", "app/(app)/(tabs)/activite.tsx", "app/(app)/(tabs)/profile/index.tsx", "lib/use-wish-alert-news.ts"]) expect(read(path), path).toContain("keepUnchanged(");
    expect(read("components/wishlist-panel.tsx")).toContain("keepSamePage(");
  });
});

// Vitesse (31 décembre 2026) : la grille des Envies redessinait toutes ses cases ensemble (22 220 redessins en faisant défiler
// 200 envies). La case est maintenant un composant mémorisé, et les cloches relues sans rien de nouveau gardent leurs objets.
describe("les cases des Envies", () => {
  const bell = (id: string, priceDrop = false) => [id, { wishlistItemId: id, priceDrop }] as const;

  it("les cloches relues : rien de nouveau, la même table ; une seule changée, elle seule est neuve", () => {
    const current = new Map([bell("a"), bell("b"), bell("c")]);
    expect(keepSameEntries(current, new Map([bell("c"), bell("a"), bell("b")]))).toBe(current);
    const changed = keepSameEntries(current, new Map([bell("a"), bell("b", true), bell("c")]));
    expect(changed).toEqual(new Map([bell("a"), bell("b", true), bell("c")]));
    expect(changed.get("a")).toBe(current.get("a"));
    expect(changed.get("b")).not.toBe(current.get("b"));
    const empty = new Map<string, unknown>();
    expect(keepSameEntries(empty, new Map())).toBe(empty);
  });

  it("refusé : garder une cloche partie, ou manquer une cloche nouvelle", () => {
    const current = new Map([bell("a"), bell("b")]);
    expect(keepSameEntries(current, new Map([bell("a")]))).toEqual(new Map([bell("a")]));
    expect(keepSameEntries(current, new Map())).toEqual(new Map());
    expect(keepSameEntries(current, new Map([bell("a"), bell("z")]))).toEqual(new Map([bell("a"), bell("z")]));
    expect(keepSameEntries(current, new Map([bell("a"), bell("b"), bell("z")]))).toEqual(new Map([bell("a"), bell("b"), bell("z")]));
  });

  it("la rangée et ses cases sont mémorisées, et ne reçoivent que des valeurs comparables : rien n'est fabriqué pour elles à chaque affichage", () => {
    const panel = read("components/wishlist-panel.tsx");
    expect(panel).toContain("const WishRow = memo(function WishRow({");
    expect(panel).toContain("const WishCell = memo(function WishCell({");
    const row = panel.match(/<WishRow\s[^]*?\/>/)?.[0] ?? "";
    // Tout ce qui se voit (ou s'entend) dans une rangée arrive par là : oublié ici, il resterait à l'ancienne valeur.
    for (const prop of ["left", "right", "leftAlert", "rightAlert", "leftDrop", "rightDrop", "alertsAvailable", "collectable", "collectionId", "width", "fontScale", "gestures"]) expect(row, prop).toMatch(new RegExp(`\\s${prop}=\\{`));
    // Ni fonction, ni objet, ni liste écrits sur place : la rangée se redessinerait à chaque fois.
    expect(row).not.toMatch(/=>|=\{[[{]/);
    // Chaque case reçoit SA cloche et SA baisse, et la baisse de sa voisine.
    expect(panel).toContain("<WishCell item={left} alertState={leftAlert} drop={leftDrop} neighbour={right} neighbourDrop={rightDrop} {...common} />");
    expect(panel).toContain("<WishCell item={right} alertState={rightAlert} drop={rightDrop} neighbour={left} neighbourDrop={leftDrop} {...common} />");
    expect(panel).toContain("const gestures = useStableHandlers<WishGestures>({");
    expect(panel).toContain(".then((read) => setAlertStates((current) => keepSameEntries(current, read)))");
  });

  it("la liste garde de la marge : dix écrans prêts de chaque côté (plus serrée, elle montre du blanc quand on remonte d'un coup)", () => {
    const panel = read("components/wishlist-panel.tsx");
    const [, initial, batch, windowSize] = (panel.match(/const GRID_WINDOW = \{ initialNumToRender: (\d+), maxToRenderPerBatch: (\d+), windowSize: (\d+) \} as const;/) ?? []).map(Number);
    expect(panel.match(/\{\.\.\.GRID_WINDOW\}/g)).toHaveLength(1);
    expect(windowSize).toBeGreaterThanOrEqual(21);
    expect(initial).toBeGreaterThanOrEqual(10);
    expect(batch).toBeGreaterThanOrEqual(10);
  });
});

describe("changer d'onglet", () => {
  it("« cet écran est devant » est lu au moment utile, jamais un état : l'écran quitté et l'écran ouvert ne se redessinent pas pour lui", () => {
    const resume = read("lib/use-resume-refresh.ts");
    expect(resume).not.toMatch(/= useIsFocused\(/);
    expect(resume).toContain("if (!focusAware || navigation.isFocused()) latest.current();");
    expect(resume).toContain('return navigation.addListener("focus", () => {');
    const shared = read("lib/use-shared-item.ts");
    expect(shared).not.toMatch(/= useIsFocused\(/);
    expect(shared).toContain('return navigation.addListener("focus", take);');
    expect(read("app/(app)/(tabs)/profile/index.tsx")).not.toMatch(/useIsFocused|setProfileFocused/);
  });
});

describe("une publication de plusieurs photos", () => {
  it("dans le Fil, sa première photo puis sa voisine : jamais toutes en grand d'un coup, pendant le défilement", () => {
    const carousel = read("components/post-carousel.tsx");
    for (const prop of ["initialNumToRender={1}", "maxToRenderPerBatch={1}", "windowSize={3}", "getItemLayout="]) expect(carousel, prop).toContain(prop);
  });
});

describe("les gestes d'une ligne mémorisée", () => {
  it("toujours ceux du dernier affichage, posés après lui, jamais pendant", () => {
    const hook = read("lib/use-stable-handlers.ts");
    expect(hook).toMatch(/useLayoutEffect\(\(\) => \{\s+latest\.current = handlers;\s+\}\);/);
    expect(hook).toContain("latest.current[name]?.(...args)");
    expect(hook).toContain("const [stable] = useState(");
  });
});
