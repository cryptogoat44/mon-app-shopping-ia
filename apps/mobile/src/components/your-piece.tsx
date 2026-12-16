import { useState } from "react";
import { AccessibilityInfo, Animated, Platform, Pressable, Text, View, type AccessibilityActionEvent } from "react-native";
import { Image } from "expo-image";
import { color, font, lineHeight, radius } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { yourPieceView, type YourPieceImage } from "@/lib/your-piece";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Taille maximale de la vignette : assez pour reconnaître couleur et forme,
// sans repousser la grande image (lot résultats lisibles).
const THUMB_MAX = { width: 56, height: 70 };

/** Une ligne d'action sous « Votre pièce » (build 7) : « Entourer à nouveau » aujourd'hui ; demain, depuis une vidéo
 * gardée, « Une autre pièce de cette vidéo › » (lot « branchement »). Une seule ligne, jamais deux. */
export interface YourPieceAction {
  label: string;
  /** Nom lu par VoiceOver pour tout le bouton (la vignette, « Votre pièce » et l'action). */
  accessibilityLabel: string;
  onPress: () => void;
}

/** « Votre pièce » : la zone montrée à Spotto, juste au-dessus de la grande
 * image, pour comparer d'un coup d'œil. L'image reste sur l'appareil (rien
 * n'est envoyé) ; illisible (fichier effacé entre-temps), rien ne s'affiche.
 * Un seul élément pour VoiceOver, lu avant la meilleure proposition.
 * Avec `action` (build 7) : la vignette, « Votre pièce » et la ligne d'action
 * forment UN seul bouton (rôle bouton, 44 points au moins) ; il ne fait que ce
 * que dit l'action (jamais une recherche lancée d'un toucher).
 * Build 9 (lot 7a) : image venue de la recherche d'image d'iOS (`image.diagnostic`) — un appui long montre (puis
 * cache) sous « Votre pièce » la ligne locale « Reçu d'iOS : … », que le fondateur peut photographier ; rien n'est
 * envoyé, rien n'est gardé, rien n'est visible sans le geste. */
export function YourPiece({ image, action, actionPlace = false }: { image: YourPieceImage; action?: YourPieceAction; actionPlace?: boolean }) {
  const [failed, setFailed] = useState(false);
  // Comme « Ce n'est pas la bonne pièce ? » (lot « soulignés ») : passée sur deux lignes (320 points, grand texte), la
  // ligne d'action prend le trait qui suit chaque ligne, jamais un trait unique sous le bloc.
  const [twoLines, setTwoLines] = useState(false);
  const [diagnosticShown, setDiagnosticShown] = useState(false);
  if (failed) return null;
  const diagnostic = image.diagnostic && diagnosticShown ? image.diagnostic : null;
  const toggleDiagnostic = image.diagnostic
    ? () => {
        const text = image.diagnostic;
        setDiagnosticShown((shown) => !shown);
        if (!diagnosticShown && text && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
      }
    : undefined;
  // Charte d'homogénéité (R13 et R4, 16 décembre 2026) : ce que fait l'appui long, VoiceOver le fait aussi (une action).
  const diagnosticActions = toggleDiagnostic ? [{ name: "diagnostic", label: diagnosticShown ? t.result.yourPieceDetailsHide : t.result.yourPieceDetailsShow }] : undefined;
  const onDiagnosticAction = toggleDiagnostic ? (event: AccessibilityActionEvent) => event.nativeEvent.actionName === "diagnostic" && toggleDiagnostic() : undefined;
  const view = yourPieceView(image, THUMB_MAX.width, THUMB_MAX.height);
  const picture = (
    <Image
      source={{ uri: image.uri }}
      style={styles.fill}
      contentFit={view.image ? "fill" : "contain"}
      // En mémoire seulement : aucune copie de plus de la photo sur le disque.
      cachePolicy="memory"
      onError={() => setFailed(true)}
      accessibilityIgnoresInvertColors
    />
  );
  const frame = (
    <View style={[styles.frame, view.frame]}>
      {/* Le décalage est porté par une View : sur le web, expo-image ignore
          un décalage négatif posé sur l'image (comme l'écran d'attente). */}
      {view.image ? <View style={[styles.absolute, view.image]}>{picture}</View> : picture}
    </View>
  );

  if (action) {
    return (
      <Pressable
        style={({ pressed }) => [styles.row, styles.button, pressed ? pressedStyle : null]}
        onPress={action.onPress}
        onLongPress={toggleDiagnostic}
        accessibilityRole="button"
        accessibilityLabel={action.accessibilityLabel}
        accessibilityActions={diagnosticActions}
        onAccessibilityAction={onDiagnosticAction}
        testID="votre-piece"
      >
        {frame}
        <View style={styles.texts}>
          <Text style={styles.label}>{t.result.yourPiece}</Text>
          {diagnostic ? <Text style={styles.diagnostic}>{diagnostic}</Text> : null}
          <Text style={twoLines ? styles.actionWrapped : styles.action} onTextLayout={(event) => setTwoLines(event.nativeEvent.lines.length > 1)}>
            {action.label}
          </Text>
        </View>
      </Pressable>
    );
  }

  const plain = (
    <View
      style={styles.row}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t.result.yourPiece}
      accessibilityActions={diagnosticActions}
      onAccessibilityAction={onDiagnosticAction}
      testID="votre-piece"
    >
      {frame}
      <PieceLabel actionPlace={actionPlace} diagnostic={diagnostic} />
    </View>
  );
  // Sans action, l'appui long passe par une enveloppe transparente pour VoiceOver (l'image reste un seul élément).
  return toggleDiagnostic ? (
    <Pressable onLongPress={toggleDiagnostic} accessible={false} style={styles.longPress}>
      {plain}
    </Pressable>
  ) : (
    plain
  );
}

/** « Votre pièce », et pendant l'attente (`actionPlace`) la place vide de la ligne d'action qui viendra avec les
 * résultats : « Votre pièce » est déjà à sa hauteur définitive, rien ne bouge à l'arrivée. Build 9 (lot 7a) : la ligne
 * locale d'une capture d'iOS, après un appui long. */
function PieceLabel({ actionPlace, diagnostic = null }: { actionPlace: boolean; diagnostic?: string | null }) {
  if (!actionPlace && !diagnostic) return <Text style={styles.label}>{t.result.yourPiece}</Text>;
  if (!actionPlace) {
    return (
      <View style={styles.texts}>
        <Text style={styles.label}>{t.result.yourPiece}</Text>
        <Text style={styles.diagnostic}>{diagnostic}</Text>
      </View>
    );
  }
  return (
    <View style={styles.texts}>
      <Text style={styles.label}>{t.result.yourPiece}</Text>
      {diagnostic ? <Text style={styles.diagnostic}>{diagnostic}</Text> : null}
      <Text style={styles.actionPlace} accessibilityElementsHidden importantForAccessibility="no">
        {"\u00a0"}
      </Text>
    </View>
  );
}

/** La place de « Votre pièce » pendant l'attente, avant que la zone soit connue (vidéo, avant l'IA) : la forme de
 * la vignette, sur plinthe, qui respire avec la grande forme (`opacity`), et « Votre pièce ». Aucun faux texte. */
export function YourPiecePlace({ opacity, actionPlace = false }: { opacity: Animated.Value | number; actionPlace?: boolean }) {
  return (
    <View style={styles.row} accessible accessibilityRole="image" accessibilityLabel={t.result.yourPiece} testID="votre-piece-place">
      <Animated.View style={[styles.frame, THUMB_MAX, { opacity }]} />
      <PieceLabel actionPlace={actionPlace} />
    </View>
  );
}

const styles = themedStyles(() => ({
  // Retours du build 5 : la marge du bas est portée par la rangée de contexte de l'écran Résultat (avec le lien des corrections).
  row: { flexDirection: "row", alignItems: "center", gap: 12, flexShrink: 0 },
  // Build 7 : touchable, une zone de 44 points au moins (une vignette très large peut être moins haute). Il garde
  // sa largeur (« Entourer à nouveau » sur une ligne) jusqu'à 62 % de la rangée ; le lien de droite rétrécit.
  button: { minHeight: 44, maxWidth: "62%" },
  texts: { flexShrink: 1, gap: 4 },
  // Charte d'homogénéité (R27, 16 décembre 2026) : le rayon de toutes les vignettes.
  frame: { borderRadius: radius.thumb, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  absolute: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
  // Même style que « Meilleure proposition », sous la grande image.
  label: { fontSize: font.caption, color: color.acier, fontWeight: "600" },
  // Le lien seul sur sa ligne : le style commun des liens (souligné fin), à la largeur de ses mots.
  action: { ...lienSouligne, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: "400", alignSelf: "flex-start" },
  // Passé sur deux lignes : le trait de chaque ligne (même taille, même hauteur de ligne, même couleur).
  actionWrapped: { ...lienDansUnePhrase, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert, fontWeight: "400", alignSelf: "flex-start" },
  // Sa place vide pendant l'attente : la même hauteur (le trait du lien compris), sans trait.
  actionPlace: { fontSize: font.caption, lineHeight: lineHeight.caption },
  // Build 9 (lot 7a) : la ligne locale d'une capture d'iOS (appui long), discrète, chiffres alignés.
  diagnostic: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontVariant: ["tabular-nums"] },
  // L'enveloppe de l'appui long sans action : elle ne rétrécit pas plus que la rangée.
  longPress: { flexShrink: 0 },
}));
