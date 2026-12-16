import { describe, expect, it } from "vitest";
import { appSources, elements, fakeSource, styleDefinitions, styleNames, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité, règle R9 (décision du 16 décembre 2026, tirée des croquis 9, 13, 16 et 25 validés
// par le fondateur : « une application homogène, élégante… Je ne veux que tu rates aucun endroit ») : UN bouton dans
// toute l'app (components/button.tsx : plein, encadré, texte seul, rouge ; taille normale ou compacte). Un bouton
// redessiné à la main (une autre hauteur, un autre rayon, un autre libellé) fait échouer ce test.
//
// Le repérage (lecture du code, sans rendu) : un élément touchable (Pressable, TouchableOpacity, TouchableHighlight)
// qui porte un libellé écrit (<Text>) et qui
// - soit prend un style nommé comme un bouton (cta, button, btn) et dessiné comme un bouton (un fond, un cadre, des
//   coins arrondis) ;
// - soit prend un style plein à l'accent (`color.vert`, le fond du bouton principal), quel que soit son nom.
// Un lien de texte (souligné, sans fond ni cadre) n'est pas un bouton redessiné ; une icône seule non plus (relue par
// tests/charte-icones.test.ts). Hors de components/button.tsx, seules les places listées, chacune avec sa raison.

const BUTTON = "components/button.tsx";

/** Les touchables dessinés comme un bouton hors du bouton commun (« fichier » → styles), et pourquoi. */
const BUTTON_ALLOWED: Record<string, { styles: string[]; reason: string }> = {
  "components/link-entry.tsx": {
    styles: ["styles.pasteButton"],
    reason: "le double du bouton « Coller » d'Apple (UIPasteControl) sur le site et Android : même place, même taille dans la ligne du champ",
  },
  "components/segmented-choice.tsx": {
    styles: ["styles.pillActive"],
    reason: "LE choix segmenté commun (R14) : le segment choisi est plein, ce n'est pas un bouton",
  },
  "app/(app)/conversation.tsx": {
    styles: ["styles.bubbleMine"],
    reason: "la bulle de vos messages, à l'accent (croquis « Conversation ») : un message qu'on touche, pas un bouton",
  },
};

const TOUCHABLES = ["Pressable", "TouchableOpacity", "TouchableHighlight"];
const BUTTON_NAME = /(?:cta|button|btn)/i;
/** Dessiné comme un bouton : un fond (autre que transparent), un cadre, ou des coins arrondis. */
const BUTTON_SHAPE = /\bbackgroundColor:\s*(?!"transparent")|\bborderWidth:\s*(?!0\b)|\bborderRadius:/;
const ACCENT_FILL = /\bbackgroundColor:\s*color\.vert\b/;

/** Les touchables dessinés comme un bouton, avec leurs styles en cause. */
function handmadeButtons(source: Source): { line: number; styles: string[] }[] {
  if (source.name === BUTTON) return [];
  const definitions = styleDefinitions(source.code);
  return TOUCHABLES.flatMap((tag) =>
    elements(source.code, tag)
      .filter((touchable) => /<Text\b/.test(touchable.children))
      .map((touchable) => ({
        line: touchable.line,
        styles: styleNames(touchable.open).filter((name) => {
          const definition = definitions.get(name) ?? "";
          return (BUTTON_NAME.test(name.split(".")[1]!) && BUTTON_SHAPE.test(definition)) || ACCENT_FILL.test(definition);
        }),
      }))
      .filter((touchable) => touchable.styles.length > 0),
  );
}

/** Les écarts à R9 : un bouton redessiné hors du bouton commun et des places listées. */
function buttonFindings(sources: Source[]): string[] {
  return sources.flatMap((source) =>
    handmadeButtons(source)
      .filter((touchable) => !touchable.styles.every((name) => BUTTON_ALLOWED[source.name]?.styles.includes(name)))
      .map((touchable) => `${source.name}:${touchable.line} ${touchable.styles.join(", ")}`),
  );
}

describe("R9 : un seul bouton (components/button.tsx)", () => {
  const sources = appSources();

  it("aucun bouton redessiné à la main hors du bouton commun et des places listées", () => {
    expect(buttonFindings(sources)).toEqual([]);
  });

  it("les listes restent courtes : chaque place permise dessine encore ce style", () => {
    for (const [file, allowed] of Object.entries(BUTTON_ALLOWED)) {
      const found = handmadeButtons(sources.find((source) => source.name === file)!).flatMap((touchable) => touchable.styles);
      for (const name of allowed.styles) expect(found, `${file} ${name}`).toContain(name);
    }
  });

  it("le garde-fou refuse un « cta » dessiné, et un bouton plein à l'accent quel que soit son nom ; permet le bouton commun, un lien, une icône", () => {
    const handmade = fakeSource(
      "app/sign-in.tsx",
      [
        "<Pressable style={styles.cta} onPress={submit}>",
        "  <Text style={styles.ctaLabel}>{t.auth.signIn}</Text>",
        "</Pressable>",
        "<Pressable style={({ pressed }) => [styles.go, pressed ? pressedStyle : null]} onPress={go}>",
        "  <Text style={styles.goLabel}>{t.auth.go}</Text>",
        "</Pressable>",
        "const styles = themedStyles(() => ({",
        "  cta: { height: 48, borderRadius: radius.full, backgroundColor: color.surface },",
        "  ctaLabel: { fontSize: font.body },",
        "  go: { paddingVertical: space.sm, backgroundColor: color.vert },",
        "  goLabel: { color: color.blanc },",
        "}));",
      ].join("\n"),
    );
    expect(buttonFindings([handmade])).toEqual(["app/sign-in.tsx:1 styles.cta", "app/sign-in.tsx:4 styles.go"]);
    const fine = fakeSource(
      "app/sign-in.tsx",
      [
        '<Button label={t.auth.signIn} onPress={submit} fullWidth style={styles.cta} />',
        "<Pressable style={styles.linkButton} onPress={help} accessibilityRole=\"link\">",
        "  <Text style={styles.link}>{t.auth.help}</Text>",
        "</Pressable>",
        "<Pressable style={styles.iconButton} onPress={close} accessibilityLabel={t.common.close}>",
        "  <CloseIcon size={22} />",
        "</Pressable>",
        "const styles = themedStyles(() => ({",
        "  cta: { marginTop: space.lg },",
        "  linkButton: { minHeight: size.touchTarget, justifyContent: \"center\" },",
        "  link: { ...lienSouligne, fontSize: font.secondary },",
        "  iconButton: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: color.surface },",
        "}));",
      ].join("\n"),
    );
    expect(buttonFindings([fine])).toEqual([]);
  });
});
