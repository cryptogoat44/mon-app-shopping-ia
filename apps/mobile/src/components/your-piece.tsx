import { useState } from "react";
import { AccessibilityInfo, Platform, Pressable, View, type AccessibilityActionEvent } from "react-native";
import { Image } from "expo-image";
import { color, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { yourPieceChipView, type YourPieceImage } from "@/lib/your-piece";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

/** Côté de la petite vignette (version 6 : carrée, aux coins doux). */
const THUMB = 40;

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
 * Version 6, sans la paire : une petite vignette carrée de 40 en bas à gauche de la grande photo, bordée de clair ; son
 * mot est écrit dessous, dans la ligne de la photo (components/result-photo.tsx) : rien n'est écrit sur la photo. */
export function YourPieceThumb({ image, gestures, onFailed }: { image: YourPieceImage; gestures: ReturnType<typeof useSeenGestures>["press"]; onFailed: () => void }) {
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
      </View>
      <View style={styles.edge} pointerEvents="none" />
    </Pressable>
  );
}

const EDGE = 2;
const styles = themedStyles(() => ({
  // 44 points sous le doigt : la vignette et son bord clair, à 8 points des bords de la photo.
  zone: { position: "absolute", left: space.sm, bottom: space.sm, width: THUMB + 2 * EDGE, height: THUMB + 2 * EDGE, padding: EDGE },
  thumb: { width: THUMB, height: THUMB, borderRadius: radius.vignette, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  edge: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderWidth: EDGE, borderColor: color.porcelaine, borderRadius: radius.vignette + EDGE, borderCurve: "continuous" },
  absolute: { position: "absolute" },
  fill: { width: "100%", height: "100%" },
}));
