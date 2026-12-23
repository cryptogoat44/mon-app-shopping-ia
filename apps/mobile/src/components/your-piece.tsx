import { useState } from "react";
import { AccessibilityInfo, Platform, Pressable, Text, View, type AccessibilityActionEvent } from "react-native";
import { Image } from "expo-image";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { PhotoEdge } from "@/components/photo-edge";
import { SEEN_THUMB } from "@/lib/seen-pair";
import { yourPieceChipView, type YourPieceImage } from "@/lib/your-piece";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

/** Côté de la petite vignette (version 6 : carrée, aux coins doux). */
const THUMB = SEEN_THUMB;

/** Ce que fait le toucher de « Votre pièce » (build 7) : « Entourer à nouveau » ; depuis une vidéo gardée, « Une autre
 * pièce de cette vidéo › » (lot « branchement »). Une seule action, jamais deux. */
export interface YourPieceAction {
  label: string;
  /** Nom lu par VoiceOver pour toute la pastille (« Votre pièce » et l'action). */
  accessibilityLabel: string;
  onPress: () => void;
}

/** Les gestes de l'image vue, les mêmes sur la petite vignette et sur la moitié gauche de la paire : toucher fait ce que
 * dit `action` (jamais une recherche lancée d'un toucher) ; l'appui long d'une capture d'iOS (build 9, lot 7a) montre
 * puis cache la ligne locale « Reçu d'iOS : … », que le fondateur peut photographier (rien n'est envoyé ni gardé) ;
 * VoiceOver a la même action. */
export function useSeenGestures(image: YourPieceImage | null, action: YourPieceAction | undefined) {
  const [diagnosticShown, setDiagnosticShown] = useState(false);
  const diagnostic = image?.diagnostic && diagnosticShown ? image.diagnostic : null;
  const toggle = image?.diagnostic
    ? () => {
        const text = image.diagnostic;
        setDiagnosticShown((shown) => !shown);
        if (!diagnosticShown && text && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
      }
    : undefined;
  return {
    diagnostic,
    press: {
      onPress: action?.onPress,
      onLongPress: toggle,
      disabled: !action && !toggle,
      accessible: true,
      accessibilityRole: action ? ("button" as const) : ("image" as const),
      accessibilityLabel: action?.accessibilityLabel ?? t.result.yourPiece,
      // Charte d'homogénéité (R13 et R4, 16 décembre 2026) : ce que fait l'appui long, VoiceOver le fait aussi (une action).
      accessibilityActions: toggle ? [{ name: "diagnostic", label: diagnosticShown ? t.result.yourPieceDetailsHide : t.result.yourPieceDetailsShow }] : undefined,
      onAccessibilityAction: toggle ? (event: AccessibilityActionEvent) => event.nativeEvent.actionName === "diagnostic" && toggle() : undefined,
    },
  };
}

/** « Votre pièce » : la zone montrée à Spotto, pour juger d'un coup d'œil « est-ce la même ? ». L'image reste sur
 * l'appareil (rien n'est envoyé) ; illisible (fichier effacé entre-temps), rien ne s'affiche.
 * Version 6, sans la paire : dans la ligne sous la grande photo, une petite vignette carrée et son mot, un seul élément
 * sous le doigt ; rien n'est posé sur la photo de la boutique. */
export function YourPieceThumb({ image, gestures, word, onFailed }: { image: YourPieceImage; gestures: ReturnType<typeof useSeenGestures>["press"]; word: string; onFailed: () => void }) {
  const box = yourPieceChipView(image, THUMB);
  const picture = (
    <Image
      source={{ uri: image.uri }}
      style={styles.fill}
      contentFit={box ? "fill" : "cover"}
      // En mémoire seulement : aucune copie de plus de la photo sur le disque.
      cachePolicy="memory"
      onError={onFailed}
      accessibilityIgnoresInvertColors
    />
  );
  return (
    <Pressable {...gestures} style={({ pressed }) => [styles.zone, pressed ? pressedStyle : null]} testID="votre-piece">
      <View style={styles.thumb}>
        {/* Le décalage est porté par une View : sur le web, expo-image ignore un décalage négatif posé sur l'image. */}
        {box ? <View style={[styles.absolute, box]}>{picture}</View> : picture}
        <PhotoEdge corner={radius.vignette} />
      </View>
      <Text style={styles.word}>{word}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  zone: { minHeight: size.touchTarget, flexShrink: 1, flexDirection: "row", alignItems: "center", columnGap: space.sm },
  thumb: { width: THUMB, height: THUMB, borderRadius: radius.vignette, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  word: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  absolute: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
}));
