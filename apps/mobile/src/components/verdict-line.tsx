import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";
import type { SearchVerdict } from "@monapp/shared-types";
import { color, font, lineHeight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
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

export function VerdictLine({ verdict }: { verdict: SearchVerdict | undefined }) {
  const sentence = verdict ? verdictSentence(verdict, t.result.verdict, getActiveLocale()) : null;
  useEffect(() => {
    if (sentence && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(sentence, { queue: true });
  }, [sentence]);
  if (!verdict || !sentence) return null;
  // La zone annoncée (site et Android) est celle, toujours là, de la ligne d'information (components/result-sort-bar.tsx).
  return (
    <View style={styles.box} testID="verdict">
      <Text style={styles.sentence}>{sentence}</Text>
    </View>
  );
}

// Mêmes mesures et mêmes couleurs que l'avis « aucun prix » (contrastes déjà vérifiés).
// Aucune hauteur ni nombre de lignes imposés : la phrase passe à la ligne sur 320 points et en grand texte.
const styles = themedStyles(() => ({
  // Lot « fidélité aux maquettes » : la même phrase, mot pour mot, sans encadré, en 13 pt acier.
  // Lot « finitions de l'œil » : sous les pastilles (barre de tri), à la place du résumé ; aucune marge propre.
  // Croquis 47 : la même place qu'avant (deux lignes, 36 points au moins) : rien ne bouge sous la phrase.
  box: { minHeight: 36, justifyContent: "center" },
  sentence: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, flexShrink: 1 },
}));
