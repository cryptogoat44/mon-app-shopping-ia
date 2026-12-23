import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View, useWindowDimensions } from "react-native";
import type { SearchVerdict } from "@monapp/shared-types";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { CheckIcon } from "@/components/icons";
import { getActiveLocale, t } from "@/i18n";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { verdictSentence } from "@/lib/verdict";
import { themedStyles } from "@/theme/themed-styles";

// Le verdict (lot « verdict ») : une phrase en tête de l'écran Résultat,
// au-dessus de la grande carte, décidée par le serveur d'après les titres des
// boutiques (apps/backend/src/lib/verdict.ts). Elle ne déplace, ne masque et
// ne range rien. Annoncée aux lecteurs d'écran quand elle apparaît ou change
// (boutiques arrivées ensuite) : VoiceOver ignore les zones annoncées
// (Android seulement), la phrase est donc dite explicitement sur iPhone, à la
// suite de ce qu'il lit. Sans verdict (ancien serveur, base sans 0055,
// boutiques attendues ou en échec) : rien.
// Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : la phrase n'est plus touchable
// et n'a plus de « ⓘ » ni de feuille à elle ; comment Spotto décide, ce qu'il ne vérifie pas et « vérifiez avant
// d'acheter » sont dans « À propos » (components/about-results.tsx, sections « Ressemblance » et « Prix et stock »).

/** La phrase est-elle montrée ? (Lot « finitions de l'œil » : elle seule sous les pastilles ; le résumé
 * « N offres · à partir de X € » n'est alors plus affiché, il reste lu par VoiceOver.) */
export function verdictLineShown(verdict: SearchVerdict | undefined): boolean {
  return Boolean(verdict && verdictSentence(verdict, t.result.verdict, getActiveLocale()));
}

/** `after` : sous l'offre de la pièce (« Boutique connue, en stock »), en gris, sans la coche. */
export function VerdictLine({ verdict, after = false }: { verdict: SearchVerdict | undefined; after?: boolean }) {
  const sentence = verdict ? verdictSentence(verdict, t.result.verdict, getActiveLocale()) : null;
  useEffect(() => {
    if (sentence && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(sentence, { queue: true });
  }, [sentence]);
  if (!verdict || !sentence) return null;
  // La zone annoncée (site et Android) est celle, toujours là, des faits de la pièce (components/result-facts.tsx).
  return <FactLine text={shortSentence(verdict, after)} spoken={sentence} ink={!after} check={!after && verdict.level === "identified"} testID="verdict" />;
}

/** La coche d'une ligne, et ce qui la sépare du texte. */
export const FACT_CHECK = 13 + space.xs;

/** Une ligne des faits de la pièce : 13, à l'encre ou grise, la coche devant ce qui est vérifié. */
export function FactLine({ text, spoken, ink = false, check = false, silent = false, testID }: { text: string; spoken?: string; ink?: boolean; check?: boolean; /** Déjà dit par la ligne d'avant. */ silent?: boolean; testID?: string }) {
  const { width, fontScale } = useWindowDimensions();
  const cap = wordSafeMaxScale(text, font.caption, contentWidth(width) - (check ? FACT_CHECK : 0));
  return (
    <View style={styles.line} accessible={!silent} accessibilityLabel={spoken ?? text} accessibilityElementsHidden={silent} importantForAccessibility={silent ? "no-hide-descendants" : "auto"} testID={testID}>
      {check ? (
        <View style={{ height: lineHeight.caption * Math.min(cap, Math.max(1, fontScale)), justifyContent: "center" }}>
          <CheckIcon size={13} tint={color.encre} />
        </View>
      ) : null}
      <Text style={[styles.sentence, ink ? styles.ink : null]} maxFontSizeMultiplier={cap}>
        {text}
      </Text>
    </View>
  );
}

/** Version 6 : ce que Spotto sait de la pièce, sur une ligne ; ses prix sont dessous. VoiceOver lit la phrase entière. */
function shortSentence(verdict: SearchVerdict, after: boolean): string {
  const texts = t.result.verdict;
  if (verdict.level === "lookalikes") return texts.lookalikes;
  if (verdict.level === "close") return texts.short.close;
  return (after ? t.look.identified : texts.short.identified)(verdict.shopCount ?? 2);
}

// Aucune hauteur ni nombre de lignes imposés : la phrase passe à la ligne sur 320 points et en grand texte.
const styles = themedStyles(() => ({
  line: { flexDirection: "row", alignItems: "flex-start", columnGap: space.xs },
  sentence: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, flexShrink: 1 },
  ink: { color: color.encre },
}));
