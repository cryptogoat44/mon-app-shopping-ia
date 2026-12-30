import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepSamePage, keepUnchanged } from "../src/lib/same-list";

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
