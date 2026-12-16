import { describe, expect, it } from "vitest";
import { appSources, elements, fakeSource, type Source } from "./charte-sources";

// Garde de la charte d'homogénéité, règles R31 et R13 (décision du fondateur du 16 décembre 2026 : « une application
// homogène, élégante… Je ne veux que tu rates aucun endroit ») :
// - un bouton qui n'est qu'une icône (ou une image) a un nom pour VoiceOver (accessibilityLabel) : sans lui, VoiceOver
//   lit « bouton », rien d'autre ;
// - une icône est une icône de la famille (components/icons.tsx, message-icons.tsx), jamais un signe écrit en texte
//   (« × », « ‹ », « › », « ✕ », « ← ») posé seul dans un bouton.
// Lecture du code, sans rendu. Le repérage : un Pressable (ou Touchable…) dont le contenu dessine une icône, une
// image ou un tracé (…Icon, Svg, Image, Avatar, PieceTile…) et n'écrit aucun texte (Text, ou un composant qui en
// écrit : …Text, …Message, …Label, Button, ou les enfants reçus).

const TOUCHABLES = ["Pressable", "TouchableOpacity", "TouchableHighlight"];
const DRAWS = /<(?:\w*Icon|\w*Glyph|Svg|Image|SpotImage|FadeInImage|Avatar|PieceTile|ActivityIndicator)\b/;
const WRITES = /<(?:\w*Text|\w*Message|\w*Label|Button|TextField)\b|\{children\}|\{label\}/;
const NAMED = /\b(accessibilityLabel|aria-label|accessibilityLabelledBy)=/;
/** Caché à VoiceOver (un double d'un autre bouton, un voile) : pas de nom à donner. */
const HIDDEN = /\baccessible=\{false\}|importantForAccessibility="no(-hide-descendants)?"|accessibilityElementsHidden(?!=\{false\})/;
/** Un signe écrit en texte, seul dans un bouton, à la place d'une icône. */
const GLYPH_ONLY = /^\s*<Text\b[^>]*>\s*(?:×|✕|✖|‹|›|←|→|＋|⋯|…|•••)\s*<\/Text>\s*$/;

/** Les écarts : une icône seule sans nom ; un signe en texte à la place d'une icône. */
function iconFindings(sources: Source[]): string[] {
  return sources.flatMap((source) =>
    TOUCHABLES.flatMap((tag) =>
      elements(source.code, tag).flatMap((touchable) => {
        const found: string[] = [];
        if (DRAWS.test(touchable.children) && !WRITES.test(touchable.children) && !NAMED.test(touchable.open) && !HIDDEN.test(touchable.open)) {
          found.push(`${source.name}:${touchable.line} sans nom`);
        }
        if (GLYPH_ONLY.test(touchable.children)) found.push(`${source.name}:${touchable.line} signe écrit`);
        return found;
      }),
    ),
  );
}

describe("R31, R13 : les icônes sont celles de la famille, et un bouton-icône a un nom", () => {
  const sources = appSources();

  it("chaque bouton qui n'est qu'une icône ou une image a un nom pour VoiceOver ; aucun signe écrit à la place d'une icône", () => {
    expect(iconFindings(sources)).toEqual([]);
  });

  it("le garde-fou refuse une icône sans nom et un « × » écrit ; permet une icône nommée, un bouton écrit, un double caché", () => {
    const bad = fakeSource(
      "components/x.tsx",
      [
        "<Pressable onPress={close} style={styles.close}>",
        "  <CloseIcon size={18} />",
        "</Pressable>",
        "<Pressable onPress={clear} style={styles.clear} accessibilityLabel={t.x.clear}>",
        "  <Text style={styles.clearLabel}>×</Text>",
        "</Pressable>",
      ].join("\n"),
    );
    expect(iconFindings([bad])).toEqual(["components/x.tsx:1 sans nom", "components/x.tsx:4 signe écrit"]);
    const fine = fakeSource(
      "components/x.tsx",
      [
        "<Pressable onPress={close} accessibilityRole=\"button\" accessibilityLabel={t.common.close}>",
        "  <CloseIcon size={18} />",
        "</Pressable>",
        "<Pressable onPress={follow}>",
        "  <HeartIcon size={26} />",
        "  <Text style={styles.count}>{count}</Text>",
        "</Pressable>",
        "<Pressable onPress={open} accessible={false} importantForAccessibility=\"no-hide-descendants\">",
        "  <PieceTile uri={uri} />",
        "</Pressable>",
      ].join("\n"),
    );
    expect(iconFindings([fine])).toEqual([]);
  });
});
