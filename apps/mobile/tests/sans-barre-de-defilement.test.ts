import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Retours du fondateur sur le build 11 (16 décembre 2026, point 18) : « Barre de défilement verticale à droite des
// écrans : n'en veut PLUS JAMAIS, nulle part. » Décision du même soir : aucune barre de défilement visible, ni
// verticale ni horizontale, nulle part. Chaque vue qui défile (ScrollView, FlatList, SectionList, FlashList,
// VirtualizedList, leurs versions Animated, et les vues web, qui défilent aussi) cache les DEUX barres, écrites sur la
// balise elle-même (showsVerticalScrollIndicator={false} et showsHorizontalScrollIndicator={false}), après toute
// propagation ({...scrollProps}) qui pourrait les rallumer. Une vue horizontale cache aussi la verticale (et
// l'inverse) : une seule règle, sans exception à retenir.
// Lecture du code par l'arbre de TypeScript (aucun rendu) : une balise sur plusieurs lignes, un commentaire ou un
// élément passé en propriété (refreshControl={<AppRefreshControl … />}) ne trompent pas la lecture.

const MOBILE = join(__dirname, "..");
const SRC = join(MOBILE, "src");

/** Les composants qui défilent (une balise de ce nom doit cacher ses deux barres). */
const SCROLLABLES = new Set(["ScrollView", "FlatList", "SectionList", "FlashList", "VirtualizedList", "WebView"]);
const PROPS = ["showsVerticalScrollIndicator", "showsHorizontalScrollIndicator"] as const;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

type Finding = { where: string; name: string; problem: string | null };

/** Le nom de la balise sans « Animated. » ni « Pinned. » (components/pinned-title.tsx) : Animated.FlatList défile comme FlatList. */
function scrollableName(tag: string): string | null {
  const bare = tag.replace(/^(Animated|Pinned)\./, "");
  return SCROLLABLES.has(bare) ? bare : null;
}

const isFalse = (attribute: ts.JsxAttribute) =>
  attribute.initializer !== undefined && ts.isJsxExpression(attribute.initializer) && attribute.initializer.expression?.kind === ts.SyntaxKind.FalseKeyword;

/** Tout ce qui défile dans un source, et ce qui lui manque (null : les deux barres cachées, après toute propagation). */
function inspect(file: string, source: string): { tags: Finding[]; elsewhere: string[] } {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const tags: Finding[] = [];
  const elsewhere: string[] = [];
  const at = (node: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = scrollableName(node.tagName.getText(sf));
      if (name) {
        const attributes = node.attributes.properties;
        const lastSpread = attributes.reduce((last, attribute, index) => (ts.isJsxSpreadAttribute(attribute) ? index : last), -1);
        const problems = PROPS.flatMap((prop) => {
          const index = attributes.findIndex((attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText(sf) === prop);
          if (index === -1) return [`${prop} absent`];
          if (!isFalse(attributes[index] as ts.JsxAttribute)) return [`${prop} n'est pas {false}`];
          if (index < lastSpread) return [`${prop} avant une propagation {...} qui peut le rallumer`];
          return [];
        });
        tags.push({ where: at(node), name, problem: problems.length ? problems.join(" ; ") : null });
      }
    }
    // Ailleurs (un objet d'options, une propriété d'un autre composant) : jamais une barre rallumée.
    if (ts.isJsxAttribute(node) && (PROPS as readonly string[]).includes(node.name.getText(sf)) && !isFalse(node)) elsewhere.push(`${at(node)} ${node.getText(sf)}`);
    if (ts.isPropertyAssignment(node) && (PROPS as readonly string[]).includes(node.name.getText(sf)) && node.initializer.kind !== ts.SyntaxKind.FalseKeyword) {
      elsewhere.push(`${at(node)} ${node.getText(sf)}`);
    }
    // Une vue qui défile, cachée sous un autre nom (alias à l'import, composant animé, défilant fourni à une liste) :
    // la lecture des balises ne la verrait pas.
    if (ts.isImportSpecifier(node)) {
      const imported = (node.propertyName ?? node.name).getText(sf);
      if (SCROLLABLES.has(imported)) {
        const from = (node.parent.parent.parent as ts.ImportDeclaration).moduleSpecifier.getText(sf).slice(1, -1);
        const expected = imported === "WebView" ? "react-native-webview" : "react-native";
        if (from !== expected || node.name.getText(sf) !== imported) elsewhere.push(`${at(node)} ${imported} importé de ${from} sous le nom ${node.name.getText(sf)}`);
      }
    }
    if (ts.isJsxAttribute(node) && node.name.getText(sf) === "renderScrollComponent") elsewhere.push(`${at(node)} renderScrollComponent`);
    if (ts.isCallExpression(node) && node.expression.getText(sf).endsWith("createAnimatedComponent") && node.arguments.some((argument) => SCROLLABLES.has(argument.getText(sf)))) {
      elsewhere.push(`${at(node)} ${node.getText(sf)}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { tags, elsewhere };
}

const all = sourceFiles(SRC).map((path) => inspect(relative(MOBILE, path), readFileSync(path, "utf8")));
const tags = all.flatMap((file) => file.tags);

describe("aucune barre de défilement, nulle part (point 18 des retours sur le build 11)", () => {
  it("chaque vue qui défile cache ses deux barres, écrites sur la balise après toute propagation", () => {
    const faults = tags.filter((tag) => tag.problem !== null).map((tag) => `${tag.where} <${tag.name}> : ${tag.problem}`);
    expect(faults).toEqual([]);
  });

  it("aucune barre rallumée ailleurs, aucun défilant caché sous un autre nom", () => {
    expect(all.flatMap((file) => file.elsewhere)).toEqual([]);
  });

  it("la lecture trouve bien les vues qui défilent (écrans, feuilles, rangées horizontales, vues web)", () => {
    // Garde-fou de la garde : une lecture qui ne trouverait rien ne prouverait rien.
    expect(tags.length).toBeGreaterThanOrEqual(60);
    const where = (file: string, name: string) => tags.some((tag) => tag.where.startsWith(`${file}:`) && tag.name === name);
    expect(where("src/app/(app)/spot/result.tsx", "ScrollView")).toBe(true);
    expect(where("src/app/(app)/(tabs)/index.tsx", "FlatList")).toBe(true);
    expect(where("src/components/history-search-mode.tsx", "FlatList")).toBe(true);
    expect(where("src/components/result-sort-bar.tsx", "ScrollView")).toBe(true);
    expect(where("src/components/embedded-player.tsx", "WebView")).toBe(true);
  });

  it("la garde refuse une barre oubliée, rallumée ou écrasée par une propagation (et accepte la bonne balise)", () => {
    const check = (code: string) => inspect("essai.tsx", `const a = (${code});`).tags[0]?.problem ?? null;
    expect(check("<ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} />")).toBeNull();
    expect(
      check(`<FlatList
        data={rows}
        // un commentaire avec un > et une apostrophe : l'heure
        refreshControl={<AppRefreshControl onRefresh={() => load()} />}
        {...scrollProps}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />`),
    ).toBeNull();
    expect(check("<ScrollView horizontal showsHorizontalScrollIndicator={false} />")).toContain("showsVerticalScrollIndicator absent");
    expect(check("<Animated.FlatList showsVerticalScrollIndicator showsHorizontalScrollIndicator={false} />")).toContain("n'est pas {false}");
    expect(check("<WebView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} {...props} />")).toContain("avant une propagation");
    expect(inspect("essai.ts", "export const options = { showsVerticalScrollIndicator: true };").elsewhere).toHaveLength(1);
    expect(inspect("essai.tsx", 'import { ScrollView as Liste } from "react-native";').elsewhere).toHaveLength(1);
    expect(inspect("essai.tsx", 'import { FlatList } from "react-native-gesture-handler";').elsewhere).toHaveLength(1);
  });
});
