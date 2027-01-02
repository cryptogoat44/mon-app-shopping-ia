import { describe, expect, it } from "vitest";
import { appSources, elements, fakeSource, lineOf, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité (décision du fondateur du 16 décembre 2026 : « une application homogène, élégante…
// Je ne veux que tu rates aucun endroit ») : les anciens motifs ne reviennent pas.
// - R1 : une feuille est TOUJOURS la feuille commune (components/sheet.tsx : le voile en fondu, le panneau qui glisse).
//   Plus jamais `<Modal animationType="slide">` avec le voile dedans (« la barre sombre » du build 11). Une Modal ne
//   sert qu'aux quelques pièces listées ici, chacune avec sa raison.
// - R3 : la question avant de détruire passe par lib/confirm.ts (l'alerte au centre d'iOS ; la boîte au centre du site).
//   Alert.alert ailleurs : seulement les places listées, chacune avec sa raison ; jamais la boîte du navigateur.

/** Les seules Modal de l'app, et pourquoi. */
const MODAL_ALLOWED: Record<string, string> = {
  "components/tryon-cabin.tsx": "la cabine d'essayage : un écran entier, noir le jour et la nuit (croquis validés le 30 décembre 2026)",
  "components/sheet.tsx": "LA feuille commune (R1) : fenêtre sans animation, voile en fondu, panneau qui glisse",
  "components/confirm-dialog.tsx": "la question avant de détruire sur le site (R3) : une boîte au centre, en fondu",
  "components/message-actions-sheet.tsx": "le menu en verre d'un message (croquis « Menu en verre », R15), en fondu",
  "components/image-viewer.tsx": "l'image en grand, plein écran, en fondu (pas une feuille)",
  "components/avatar-photo-flow.tsx": "le cadrage de la photo de profil : un écran entier opaque (pas une feuille, sans voile)",
};

/** Une Modal qui monte du bas : seulement un écran entier opaque (la présentation d'iOS), jamais une feuille. */
const SLIDE_ALLOWED: Record<string, string> = {
  "components/tryon-cabin.tsx": "la cabine d'essayage, écran entier opaque ; un fondu sous « Réduire les animations »",
  "components/avatar-photo-flow.tsx": "le cadrage, écran entier opaque comme celui de Photos ; un fondu sous « Réduire les animations »",
};

/** Alert.alert hors de lib/confirm.ts, et pourquoi. */
const ALERT_ALLOWED: Record<string, string> = {
  "components/tryon-cabin.tsx": "la même chose dans la cabine d'essayage : l'appareil photo refusé, et « Ouvrir les Réglages de l'iPhone »",
  "components/avatar-photo-flow.tsx":
    "R29 : l'appareil photo refusé (menu d'iOS, aucune feuille pour le dire) : la phrase et « Ouvrir les Réglages de l'iPhone » ; rien n'est détruit",
  // 30 décembre 2026 : la vidéo et le miroir de l'essayage, en un seul endroit pour les deux.
  "lib/tryon-refused.ts": "R29 : l'appareil photo ou l'ajout à Photos refusé, depuis la vidéo ou le miroir ; rien n'est détruit",
};

const CONFIRM = "lib/confirm.ts";

function modals(source: Source) {
  return elements(source.code, "Modal");
}

/** La Modal monte du bas (« slide », écrit ou choisi par une expression). */
function slides(open: string): boolean {
  const value = /\banimationType=(\{[^}]*\}|"[^"]*")/.exec(open)?.[1] ?? "";
  return value.includes("slide");
}

function alertCalls(source: Source): number[] {
  return [...source.code.matchAll(/\bAlert\.(alert|prompt)\s*\(/g)].map((match) => lineOf(source.code, match.index));
}

function browserDialogs(source: Source): number[] {
  return [...source.code.matchAll(/\b(?:window|globalThis)\.(confirm|alert|prompt)\b/g)].map((match) => lineOf(source.code, match.index));
}

/** Les écarts à R1 : une Modal hors des pièces listées ; une Modal qui monte du bas hors de l'écran entier listé, ou
 * transparente (son voile monterait avec elle). */
function sheetFindings(sources: Source[]): string[] {
  return sources.flatMap((source) =>
    modals(source)
      .filter((modal) => !(source.name in MODAL_ALLOWED) || (slides(modal.open) && (!(source.name in SLIDE_ALLOWED) || /\btransparent\b/.test(modal.open))))
      .map((modal) => `${source.name}:${modal.line}`),
  );
}

/** Les écarts à R3 : Alert.alert hors de lib/confirm.ts et des places listées ; la boîte du navigateur hors du secours. */
function alertFindings(sources: Source[]): string[] {
  return sources.flatMap((source) => [
    ...(source.name === CONFIRM || source.name in ALERT_ALLOWED ? [] : alertCalls(source)),
    ...(source.name === CONFIRM ? [] : browserDialogs(source)),
  ].map((line) => `${source.name}:${line}`));
}

describe("R1 : les feuilles passent par la feuille commune (components/sheet.tsx)", () => {
  const sources = appSources();

  it("une Modal seulement dans les pièces listées ; aucune ne monte du bas, sauf l'écran entier opaque listé", () => {
    expect(sheetFindings(sources)).toEqual([]);
  });

  it("les listes restent courtes : chaque place permise sert encore", () => {
    for (const file of Object.keys(MODAL_ALLOWED)) {
      expect(modals(sources.find((source) => source.name === file)!).length, file).toBeGreaterThan(0);
    }
    for (const file of Object.keys(SLIDE_ALLOWED)) {
      expect(modals(sources.find((source) => source.name === file)!).some((modal) => slides(modal.open)), file).toBe(true);
    }
  });

  it("le garde-fou refuse l'ancienne feuille (voile dedans, qui monte) et une Modal nouvelle ; permet la feuille commune", () => {
    const old = fakeSource(
      "components/vieille-feuille.tsx",
      '<Modal visible={open} transparent animationType="slide" onRequestClose={close}>\n  <Pressable style={styles.backdrop} onPress={close} />\n</Modal>',
    );
    expect(sheetFindings([old])).toEqual(["components/vieille-feuille.tsx:1"]);
    // Même dans une pièce permise : l'ancienne feuille transparente qui monte est refusée.
    expect(sheetFindings([{ ...old, name: "components/avatar-photo-flow.tsx" }])).toEqual(["components/avatar-photo-flow.tsx:1"]);
    expect(sheetFindings([{ ...old, name: "components/image-viewer.tsx" }])).toEqual(["components/image-viewer.tsx:1"]);
    // Permis : la feuille commune.
    expect(sheetFindings([fakeSource("components/feuille.tsx", "<Sheet visible={open} onClose={close} title={t.x.title} />")])).toEqual([]);
    // Une expression qui choisit « slide » compte aussi.
    expect(slides('<Modal visible animationType={reduceMotion ? "fade" : "slide"}>')).toBe(true);
    expect(slides('<Modal visible animationType="fade">')).toBe(false);
    // Un commentaire qui parle de l'ancienne feuille n'est pas une Modal.
    expect(modals(fakeSource("components/x.tsx", '// Avant : <Modal transparent animationType="slide">\n<Sheet visible={open} onClose={close} />'))).toEqual([]);
  });
});

describe("R3 : la question avant de détruire passe par lib/confirm.ts", () => {
  const sources = appSources();

  it("Alert.alert seulement dans lib/confirm.ts et les places listées ; la boîte du navigateur seulement en secours", () => {
    expect(alertFindings(sources)).toEqual([]);
    expect(alertCalls(sources.find((source) => source.name === CONFIRM)!).length).toBeGreaterThan(0);
    for (const file of Object.keys(ALERT_ALLOWED)) expect(alertCalls(sources.find((source) => source.name === file)!).length, file).toBeGreaterThan(0);
  });

  it("le garde-fou refuse une alerte faite main et la boîte du navigateur ; un commentaire qui en parle ne compte pas", () => {
    expect(alertFindings([fakeSource("components/x.tsx", 'Alert.alert("Supprimer ?", undefined, [{ text: "Annuler" }]);')])).toEqual(["components/x.tsx:1"]);
    expect(alertFindings([fakeSource("components/x.tsx", "\nif (window.confirm(question)) remove();")])).toEqual(["components/x.tsx:2"]);
    expect(alertFindings([fakeSource("components/x.tsx", "// Alert.alert ne fait rien sur le site\nconfirmDestructive({ title, confirmLabel, onConfirm });")])).toEqual([]);
  });
});
