import { describe, expect, it } from "vitest";
import { appSources, fakeSource, lineOf, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité, règle R15 (décision du fondateur du 14 décembre 2026 : « menu en verre sur les
// messages seulement » ; charte du 16 décembre : « une application homogène, élégante… ») : le verre de l'iPhone
// (expo-glass-effect) sert à la barre du bas, au menu d'un message, au haut et à la zone d'écriture d'une conversation.
// Nulle part ailleurs : un nouvel écran en verre fait échouer ce test.
// 1er janvier 2027 (le fondateur, Instagram filmé : « Fais exactement comme Instagram […] au niveau des animations et du placement ») : derrière le menu d'un message,
// tout l'écran se floute (components/screen-blur.tsx, le seul flou de l'app) ; le menu est plein : un verre posé sur un flou ne le dépolit pas.

/** Les seuls fichiers qui parlent au verre d'iOS, et pourquoi. */
const GLASS_FILES: Record<string, string> = {
  "components/tab-bar.tsx": "la barre du bas en verre (croquis « Barre en verre », 14 décembre 2026)",
  "components/message-glass.tsx": "le verre de la messagerie (haut et zone d'écriture d'une conversation)",
};

/** Les seuls écrans qui posent le verre de la messagerie, et pourquoi. */
const MESSAGE_GLASS_USERS: Record<string, string> = {
  "app/(app)/conversation.tsx": "le haut et la zone d'écriture d'une conversation (croquis « Conversation »)",
  "components/writing-card.tsx": "la zone d'écriture d'une conversation, une seule pièce qui flotte (retour du 1er janvier 2027)",
};

const GLASS_API = /\bfrom\s+["']expo-glass-effect["']|require\(["']expo-glass-effect["']\)|\b(GlassView|GlassContainer|isLiquidGlassAvailable|isGlassEffectAPIAvailable)\b/g;
const OTHER_BLUR = /\bfrom\s+["'](expo-blur|@react-native-community\/blur)["']|\bBlurView\b|backdropFilter|backdrop-filter/g;
const MESSAGE_GLASS = /\bfrom\s+["']@\/components\/message-glass["']|\b(GlassSurface|useMessageGlass)\b/g;
/** Le seul flou : celui de tout l'écran derrière le menu d'un message, et le seul fichier qui s'en sert. */
const BLUR_FILE = "components/screen-blur.tsx";
const BLUR_USER = "components/message-actions-sheet.tsx";
const SCREEN_BLUR = /\bfrom\s+["']@\/components\/screen-blur["']|["']ScreenBlur["']/g;
/** Les teintes du verre de la barre : la barre seulement. */
const BAR_GLASS_TOKENS = /\bcolor\.(barreVerre|barreReflet|barreOmbre)\b/g;

function hits(source: Source, pattern: RegExp): number[] {
  return [...source.code.matchAll(pattern)].map((match) => lineOf(source.code, match.index));
}

/** Les écarts à R15. */
function glassFindings(sources: Source[]): string[] {
  return sources.flatMap((source) => {
    const lines = [
      ...(source.name in GLASS_FILES ? [] : hits(source, GLASS_API)),
      ...(source.name === BLUR_FILE ? [] : hits(source, OTHER_BLUR)),
      ...(source.name === BLUR_FILE || source.name === BLUR_USER ? [] : hits(source, SCREEN_BLUR)),
      ...(source.name in MESSAGE_GLASS_USERS || source.name === "components/message-glass.tsx" ? [] : hits(source, MESSAGE_GLASS)),
      ...(source.name === "components/tab-bar.tsx" || source.name === "theme/tokens.ts" ? [] : hits(source, BAR_GLASS_TOKENS)),
    ];
    return [...new Set(lines)].map((line) => `${source.name}:${line}`);
  });
}

describe("R15 : le verre, seulement à la barre du bas et dans la messagerie", () => {
  const sources = appSources();

  it("expo-glass-effect seulement dans la barre et dans le verre de la messagerie ; aucun autre flou ; ses écrans seulement", () => {
    expect(glassFindings(sources)).toEqual([]);
  });

  it("les listes restent courtes : chaque place permise sert encore", () => {
    for (const file of Object.keys(GLASS_FILES)) expect(hits(sources.find((source) => source.name === file)!, GLASS_API).length, file).toBeGreaterThan(0);
    for (const file of Object.keys(MESSAGE_GLASS_USERS)) expect(hits(sources.find((source) => source.name === file)!, MESSAGE_GLASS).length, file).toBeGreaterThan(0);
    expect(hits(sources.find((source) => source.name === BLUR_FILE)!, OTHER_BLUR).length).toBeGreaterThan(0);
    expect(hits(sources.find((source) => source.name === BLUR_USER)!, SCREEN_BLUR).length).toBeGreaterThan(0);
  });

  it("le garde-fou refuse le verre sur un autre écran (direct, par le verre des messages, ou un flou) ; un commentaire ne compte pas", () => {
    expect(glassFindings([fakeSource("components/post-card.tsx", 'import { GlassView } from "expo-glass-effect";\n<GlassView style={styles.bar} />')])).toEqual([
      "components/post-card.tsx:1",
      "components/post-card.tsx:2",
    ]);
    expect(glassFindings([fakeSource("app/(app)/settings.tsx", 'import { GlassSurface } from "@/components/message-glass";')])).toEqual(["app/(app)/settings.tsx:1"]);
    expect(glassFindings([fakeSource("components/sheet.tsx", 'import { BlurView } from "expo-blur";')])).toEqual(["components/sheet.tsx:1"]);
    expect(glassFindings([fakeSource("components/sheet.tsx", 'import { ScreenBlur } from "@/components/screen-blur";')])).toEqual(["components/sheet.tsx:1"]);
    expect(glassFindings([fakeSource("components/screen-header.tsx", "header: { backgroundColor: color.barreVerre },")])).toEqual(["components/screen-header.tsx:1"]);
    expect(glassFindings([fakeSource("components/screen-header.tsx", "// Pas de GlassView ici (R15) : la barre est pleine.\nheader: { backgroundColor: color.porcelaine },")])).toEqual([]);
  });
});
