import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { t } from "@/i18n";
import { closeSpotter } from "@/lib/spot-navigation";
import { EmptyState } from "@/components/empty-state";
import { BAR_TEXT_MAX_SCALE, PushedHeader } from "@/components/screen-header";
import { pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La barre du haut des écrans du Spotter (lancer, entourer, choisir l'image d'une vidéo, lecteur, attente, page de
// la vidéo d'une pièce) : charte d'homogénéité (règles R11 et R18 ; décision du fondateur du 16 décembre 2026 : « une
// application homogène, élégante… Je ne veux que tu rates aucun endroit »). Avant, huit copies de la même barre :
// « ‹ Retour » écrit en 17 pt, « Fermer » en face, des hauteurs et des marges de 44 à 47 pt, de 8 à 12 pt.
// - à gauche, le retour commun des écrans poussés (components/screen-header.tsx, PushedHeader : « ‹ » de 44 pt, nommé
//   « Retour » pour VoiceOver), qui fait ce que fait le geste du bord gauche ;
// - à droite, « Fermer » : il quitte tout le parcours du Spotter (lib/spot-navigation.ts, closeSpotter), une action de
//   barre comme partout sur iPhone (16 pt demi-gras, à l'encre, jamais soulignée) ;
// - sans retour (l'attente de l'analyse : on en sort par « Annuler » ou « Fermer »), « Fermer » seul, à la même place.

export function SpotFlowHeader({ onBack, onClose, backTestID, title }: { onBack?: () => void; onClose?: () => void; backTestID?: string; title?: string }) {
  // Recette du build 12 (point 51) : une action de barre, plafonnée comme le titre de la barre (BAR_TEXT_MAX_SCALE) ;
  // l'appui long la montre en grand (la loupe d'iOS du grand texte), comme les boutons de la barre d'iOS.
  const close = onClose ? (
    <Pressable
      onPress={onClose}
      style={({ pressed }) => [styles.close, pressed ? pressedStyle : null]}
      accessibilityRole="button"
      accessibilityLargeContentTitle={t.spotter.close}
      accessibilityShowsLargeContentViewer
      testID="spot-fermer"
    >
      <Text style={styles.closeLabel} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
        {t.spotter.close}
      </Text>
    </Pressable>
  ) : undefined;
  if (onBack) return <PushedHeader onBack={onBack} title={title} right={close} backTestID={backTestID} />;
  return <View style={styles.bar}>{close}</View>;
}

/** Le parcours perdu (page rechargée sur le site : la photo ou la vidéo ne vivait que dans l'onglet) : l'état commun
 * (R16, croquis 26 « Un écran vide ») : un titre court, une phrase, UNE action, « Retour à Spotter ». Le même pour
 * lancer, entourer et choisir l'image d'une vidéo (avant : trois copies faites à la main). */
export function SpotDraftMissing() {
  const router = useRouter();
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.centered}>
        <EmptyState title={t.preview.missing} message={t.preview.missingTip} action={{ label: t.preview.back, onPress: () => closeSpotter(router) }} />
      </View>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  centered: { flex: 1, justifyContent: "center" },
  // Les mesures de PushedHeader (8 pt de marge, 44 pt de haut, la place du filet) : rien ne bouge d'un écran à l'autre.
  bar: {
    minHeight: size.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: space.sm,
    backgroundColor: color.porcelaine,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.porcelaine,
  },
  // 44 pt sous le doigt ; le mot tombe à 16 pt du bord, aligné sur le contenu.
  close: { minHeight: size.touchTarget, minWidth: size.touchTarget, paddingHorizontal: space.sm, alignItems: "flex-end", justifyContent: "center" },
  closeLabel: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
}));
