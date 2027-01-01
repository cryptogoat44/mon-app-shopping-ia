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
    expect(silk).toContain("const FIELD_ROOM = 40;");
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

// Retour du fondateur, 26 décembre 2026 (« Voir chez Les Ateliers du Marais » était tout noir) : « j'ai l'impression que tu n'as
// pas appliqué les vagues absolument partout […] qu'il y ait bien ça partout ».
describe("sur toute la largeur, sa place est gardée", () => {
  const button = code("src/components/button.tsx");

  it("44 pt au moins au bout d'un bouton large, normal ou compact : le libellé se décale, les plis restent", () => {
    expect(read("src/components/silk.tsx")).toContain("export const SILK_KEPT = 44;");
    expect(button).toContain("sideKept: { minWidth: SILK_KEPT + space.sm - space.lg }");
    expect(button).toContain("sideKeptCompact: { minWidth: SILK_KEPT + space.sm - space.md }");
    // Les marges du bouton que ces deux largeurs retirent.
    expect(button).toMatch(/regular: \{[^}]*paddingHorizontal: space\.lg/);
    expect(button).toMatch(/compact: \{[^}]*paddingHorizontal: space\.md/);
    expect(button).toContain("right: -space.lg");
    expect(button).toContain("silkRoomCompact: { top: -space.xs, bottom: -space.xs, right: -space.md }");
  });

  it("pas aux tailles de texte d'accessibilité : les mots passent d'abord", () => {
    expect(button).toContain("const SILK_KEPT_MAX_SCALE = 1.36;");
    expect(button).toContain("const silkKept = fullWidth && fontScale <= SILK_KEPT_MAX_SCALE;");
  });

  it("encore gris, le bouton principal garde le filigrane ; le bronze vient quand il peut servir", () => {
    expect(button).toContain('variant === "primary" ? (disabled && !busy ? "ton" : "bronze") : variant === "secondary" ? "ton" : null');
  });

  it("les boutons vers une boutique, dont le nom peut être long, prennent toute la largeur", () => {
    for (const path of ["src/components/merchant-link-button.tsx", "src/app/look.tsx"]) expect(code(path), path).toContain("fullWidth");
    const result = code("src/app/(app)/spot/result.tsx");
    for (const at of [result.indexOf("label={pillText}"), result.indexOf("t.result.viewAt(piece.merchantName ?? \"\")}")]) {
      expect(at).toBeGreaterThan(0);
      expect(result.slice(at, at + 420)).toContain("fullWidth");
    }
  });
});

describe("où elle est, où elle n'est pas", () => {
  it("les champs de saisie d'une ligne, vides ; l'œil du mot de passe vient à sa place, avec la première lettre", () => {
    const field = code("src/components/text-field.tsx");
    expect(field).toContain("const silk = !multiline && !bare && !input.value;");
    expect(field).toContain("{silk ? <FieldSilk text={label} ");
    expect(field).toContain("{secure && !silk ? (");
    expect(field).toContain('overflow: "hidden"');
  });

  it("les champs de recherche vides ; elle s'efface dès qu'on écrit", () => {
    for (const path of ["src/components/search-field.tsx", "src/components/recent-searches.tsx"]) {
      const field = read(path);
      // Le champ et son apparence (qui ouvre la recherche) : les deux.
      expect(field.match(/\{value \? null : <FieldSilk /g), path).toHaveLength(2);
      expect(field, path).toContain('overflow: "hidden"');
    }
  });

  // Simulateur du fondateur sur 5e8f1b9 (26 décembre 2026) : elle manquait à deux champs. « Garde la soie partout. »
  it("le champ « Facultatif », et celui où l'on écrit un message, vides ; elle s'efface dès qu'on écrit", () => {
    const query = read("src/components/spot-launch-views.tsx");
    expect(query).toMatch(/\{value \? null : \(\s*<View style=\{styles\.inputSilk\} pointerEvents="none">\s*<FieldSilk /);
    expect(query).toMatch(/inputSilk: \{[^}]*overflow: "hidden" \}/);
    const message = read("src/app/(app)/conversation.tsx");
    // 1er janvier 2027 (retour du fondateur, Spotto filmé à côté d'Instagram) : sous une réponse ou une explication, elle n'est pas là non plus.
    expect(message).toMatch(/\{draft \|\| ready \|\| sending \|\| replyTo \|\| notice \? null : \(\s*<View style=\{styles\.capsuleSilk\} pointerEvents="none">\s*<FieldSilk /);
    expect(message).toMatch(/capsuleSilk: \{[^}]*overflow: "hidden" \}/);
  });

  it("jamais dans la barre des onglets", () => {
    expect(code("src/app/(app)/(tabs)/_layout.tsx")).not.toMatch(/components\/silk/);
  });
});
