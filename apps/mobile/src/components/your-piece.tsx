import { useState } from "react";
import { AccessibilityInfo, Platform, Pressable, Text, View, type AccessibilityActionEvent, type StyleProp, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { yourPieceChipView, type YourPieceImage } from "@/lib/your-piece";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

/** Côté de la vignette ronde de la pastille (croquis 29 : 22 points). */
const CHIP_THUMB = 22;

/** Ce que fait le toucher de « Votre pièce » : la comparer aux propositions (components/compare-sheet.tsx, demande du
 * fondateur du 1er janvier 2027 ; avant : « Entourer à nouveau », rangé depuis dans cette feuille). Une seule action. */
export interface YourPieceAction {
  label: string;
  /** Nom lu par VoiceOver pour toute la pastille (« Votre pièce » et l'action). */
  accessibilityLabel: string;
  onPress: () => void;
}

/** « Votre pièce » : la zone montrée à Spotto, pour juger d'un coup d'œil « est-ce la même ? ». L'image reste sur
 * l'appareil (rien n'est envoyé) ; illisible (fichier effacé entre-temps), rien ne s'affiche.
 * Croquis 29 « Résultats : le prix tout de suite » (validé par le fondateur le 16 décembre 2026) : plus une rangée
 * au-dessus de la grande image, une pastille posée en bas à gauche SUR elle (sa vignette ronde cerclée de pointillés,
 * comme le geste d'entourer, sur le voile des photos) : la grande image, le prix et « Voir chez … » remontent d'autant.
 * Le même dessin sur la place de l'image pendant l'attente (components/results-skeleton.tsx) : rien ne saute au
 * passage aux résultats. `image` null : la zone n'est pas encore connue (vidéo, avant l'IA), le rond reste vide.
 * Mêmes gestes qu'avant : avec `action`, toute la pastille est UN bouton (44 points de zone autour des 30 dessinés)
 * qui fait seulement ce que dit l'action (jamais une recherche lancée d'un toucher) ; l'appui long d'une capture d'iOS
 * (build 9, lot 7a) montre puis cache dans la pastille la ligne locale « Reçu d'iOS : … », que le fondateur peut
 * photographier — rien n'est envoyé, rien n'est gardé, rien n'est visible sans le geste ; VoiceOver a la même action.
 * `style` : ce que l'écran ajoute (jamais la place, posée ici : en bas à gauche de l'image, à 10 points des bords). */
export function YourPieceChip({ image, action, style }: { image: YourPieceImage | null; action?: YourPieceAction; style?: StyleProp<ViewStyle> }) {
  const [failed, setFailed] = useState(false);
  const [diagnosticShown, setDiagnosticShown] = useState(false);
  if (failed) return null;
  const diagnostic = image?.diagnostic && diagnosticShown ? image.diagnostic : null;
  const toggleDiagnostic = image?.diagnostic
    ? () => {
        const text = image.diagnostic;
        setDiagnosticShown((shown) => !shown);
        if (!diagnosticShown && text && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
      }
    : undefined;
  // Charte d'homogénéité (R13 et R4, 16 décembre 2026) : ce que fait l'appui long, VoiceOver le fait aussi (une action).
  const diagnosticActions = toggleDiagnostic ? [{ name: "diagnostic", label: diagnosticShown ? t.result.yourPieceDetailsHide : t.result.yourPieceDetailsShow }] : undefined;
  const onDiagnosticAction = toggleDiagnostic ? (event: AccessibilityActionEvent) => event.nativeEvent.actionName === "diagnostic" && toggleDiagnostic() : undefined;
  const box = image ? yourPieceChipView(image, CHIP_THUMB) : null;
  const picture = image ? (
    <Image
      source={{ uri: image.uri }}
      style={styles.fill}
      contentFit={box ? "fill" : "cover"}
      // En mémoire seulement : aucune copie de plus de la photo sur le disque.
      cachePolicy="memory"
      onError={() => setFailed(true)}
      accessibilityIgnoresInvertColors
    />
  ) : null;
  const chip = (
    <View style={styles.chip}>
      <View style={styles.thumb}>
        {/* Le décalage est porté par une View : sur le web, expo-image ignore un décalage négatif posé sur l'image. */}
        {picture && box ? <View style={[styles.absolute, box]}>{picture}</View> : picture}
        {/* Le cercle en pointillés, par-dessus la photo (le geste d'entourer). */}
        <View style={styles.ring} />
      </View>
      <View style={styles.texts}>
        <Text style={styles.label}>{t.result.yourPiece}</Text>
        {diagnostic ? <Text style={styles.diagnostic}>{diagnostic}</Text> : null}
      </View>
    </View>
  );

  if (action) {
    return (
      <Pressable
        style={({ pressed }) => [styles.zone, style, pressed ? pressedStyle : null]}
        onPress={action.onPress}
        onLongPress={toggleDiagnostic}
        accessibilityRole="button"
        accessibilityLabel={action.accessibilityLabel}
        accessibilityActions={diagnosticActions}
        onAccessibilityAction={onDiagnosticAction}
        testID="votre-piece"
      >
        {chip}
      </Pressable>
    );
  }
  // Sans action : une image pour VoiceOver ; l'appui long d'une capture d'iOS passe par la même zone.
  return (
    <Pressable
      onLongPress={toggleDiagnostic}
      disabled={!toggleDiagnostic}
      style={[styles.zone, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t.result.yourPiece}
      accessibilityActions={diagnosticActions}
      onAccessibilityAction={onDiagnosticAction}
      testID={image ? "votre-piece" : "votre-piece-place"}
    >
      {chip}
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  // La zone touchable, en bas à gauche de l'image : 44 points au moins autour de la pastille de 30 (posée à 10 points
  // des bords) ; la largeur de son contenu, jamais plus que l'image (grand texte : le libellé passe à la ligne).
  zone: { position: "absolute", left: space.xs, bottom: space.xs, minHeight: 44, justifyContent: "center", padding: 6, maxWidth: "90%" },
  // Le voile des pastilles posées sur une photo (texte clair à 5,2:1 sur une photo blanche, R22), arrondi en gélule.
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    minHeight: 30,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: color.voileImage,
  },
  // Le rond de la vignette : la plinthe tant que l'image n'est pas là (attente d'une vidéo).
  thumb: { width: CHIP_THUMB, height: CHIP_THUMB, borderRadius: radius.full, overflow: "hidden", backgroundColor: color.plinthe },
  absolute: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
  ring: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderRadius: radius.full, borderWidth: 1.5, borderStyle: "dashed", borderColor: color.surImage },
  texts: { flexShrink: 1 },
  // Croquis 29 : 12 points (la taille des pastilles posées sur une photo), clair sur le voile.
  label: { fontSize: font.label, lineHeight: lineHeight.label, fontWeight: weight.medium, color: color.surImage },
  // Build 9 (lot 7a) : la ligne locale d'une capture d'iOS (appui long), discrète, chiffres alignés.
  diagnostic: { fontSize: font.label, lineHeight: lineHeight.label, color: color.surImage, fontVariant: ["tabular-nums"] },
}));
