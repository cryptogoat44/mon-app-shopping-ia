import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// La soie du logo au bout droit des barres longues : la signature de l'app. Fondateur, 26 décembre 2026 : « ça devrait être
// notre marque de fabrique sur toutes les barres longues », puis « garde la soie partout ».
const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

describe("la soie (components/silk.tsx)", () => {
  const silk = read("src/components/silk.tsx");

  it("deux forces seulement, une image de jour et une de nuit pour chacune, et le reflet qui la traverse ; légères", () => {
    const files = [...silk.matchAll(/require\("\.\.\/\.\.\/(assets\/marque\/eau\/[a-z-]+\.webp)"\)/g)].map((found) => found[1]!);
    expect(files).toEqual(["soie-bouton-noir", "soie-bouton-ivoire", "soie-voile-jour", "soie-voile-nuit", "reflet-noir", "reflet-ivoire"].map((name) => `assets/marque/eau/${name}.webp`));
    for (const file of files) expect(statSync(join(__dirname, "..", file)).size).toBeLessThan(file.includes("reflet") ? 200_000 : 30_000);
  });

  it("décorative : ni VoiceOver, ni le doigt ; rien ne bouge, sauf le reflet, une fois, jamais sous « Réduire les animations »", () => {
    expect(silk.match(/pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/g)).toHaveLength(2);
    const source = code("src/components/silk.tsx");
    const glint = source.slice(source.indexOf("function Glint("), source.indexOf("export function EdgeSilk("));
    expect(glint).toMatch(/useEffect\(\(\) => \{\s+if \(reduceMotionNow\(\)\) return;/);
    expect(glint).toContain("if (!passing) return null;");
    expect(source.replace(glint, "")).not.toMatch(/Animated|useEffect\(|setInterval|setTimeout/);
    expect(source).not.toMatch(/Animated|setInterval/);
  });

  it("dans un champ : après les mots, jamais dessous ; pas du tout s'il reste trop peu de place", () => {
    expect(silk).toContain("const FIELD_ROOM = 64;");
    expect(silk).toContain('{room >= FIELD_ROOM ? <Silk tone="ton" /> : null}');
  });
});

describe("au bout d'un bouton", () => {
  it("seulement s'il reste la place des plis : jamais un bout écrasé sur « Suivre » ou « Accepter » ; sans mesure, donc sans apparition après coup", () => {
    const silk = read("src/components/silk.tsx");
    expect(silk).toContain("export const EDGE_ROOM = 36;");
    expect(silk).toMatch(/edge: \{[^}]*flexWrap: "wrap"[^}]*overflow: "hidden" \}/);
    expect(silk).toMatch(/edgeStart: \{ width: 0, height: "100%" \}/);
    expect(silk).toMatch(/edgeFolds: \{[^}]*flexShrink: 0, flexBasis: EDGE_ROOM/);
    expect(code("src/components/button.tsx")).toMatch(/<EdgeSilk tone=\{tone\}[^>]* \/>/);
    expect(code("src/components/button.tsx")).not.toMatch(/<Silk /);
  });
});

describe("où elle est, où elle n'est pas", () => {
  it("les champs de recherche vides ; elle s'efface dès qu'on écrit", () => {
    for (const path of ["src/components/search-field.tsx", "src/components/recent-searches.tsx"]) {
      const field = read(path);
      // Le champ et son apparence (qui ouvre la recherche) : les deux.
      expect(field.match(/\{value \? null : <FieldSilk /g), path).toHaveLength(2);
      expect(field, path).toContain('overflow: "hidden"');
    }
  });

  it("jamais dans la barre des onglets, ni là où l'on écrit un message", () => {
    for (const path of ["src/app/(app)/(tabs)/_layout.tsx", "src/app/(app)/conversation.tsx"]) expect(code(path), path).not.toMatch(/components\/silk/);
  });
});
