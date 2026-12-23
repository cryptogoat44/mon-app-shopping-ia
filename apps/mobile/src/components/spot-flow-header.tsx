import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { t } from "@/i18n";
import { closeSpotter } from "@/lib/spot-navigation";
import { EmptyState } from "@/components/empty-state";
import { ChevronIcon } from "@/components/icons";
import { BAR_TEXT_MAX_SCALE, HEADER_HEIGHT, HeaderButton, PushedHeader } from "@/components/screen-header";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La barre du haut des écrans du Spotter (lancer, entourer, choisir l'image d'une vidéo, lecteur, attente, page de
// la vidéo d'une pièce) : charte d'homogénéité (règles R11 et R18 ; décision du fondateur du 16 décembre 2026 : « une
// application homogène, élégante… Je ne veux que tu rates aucun endroit »). Avant, huit copies de la même barre :
// « ‹ Retour » écrit en 17 pt, « Fermer » en face, des hauteurs et des marges de 44 à 47 pt, de 8 à 12 pt.
// - à gauche, le retour commun des écrans poussés (components/screen-header.tsx, PushedHeader : « ‹ » de 44 pt, nommé
//   « Retour » pour VoiceOver), qui fait ce que fait le geste du bord gauche ;
// - à droite, « Fermer » : il quitte tout le parcours du Spotter (lib/spot-navigation.ts, closeSpotter), une action de
//   barre comme partout (HeaderButton : le mot en 16, à l'encre, sur la marge du contenu) ;
// - sans retour (l'attente de l'analyse : on en sort par « Annuler » ou « Fermer »), « Fermer » seul, à la même place.
// - `title` (« Entourez la pièce ») : au milieu de la barre, pour laisser la place à l'image ;
// - `gutter` : la marge du contenu, 20, donnée par les écrans du parcours (lancer, entourer, choisir l'image, attente,
//   vidéo d'une pièce). Sans elle, c'est l'écran du lecteur vidéo : il ne change pas (version 6), sa barre reste celle
//   d'avant (« ‹ » de 28, « Fermer » en demi-gras, le contenu à 16).

export function SpotFlowHeader({ onBack, onClose, backTestID, gutter, title }: { onBack?: () => void; onClose?: () => void; backTestID?: string; gutter?: number; title?: string }) {
  if (gutter === undefined) return <PlayerBar onBack={onBack} onClose={onClose} backTestID={backTestID} />;
  // Recette du build 12 (point 51) : une action de barre, plafonnée comme le titre de la barre (BAR_TEXT_MAX_SCALE) ;
  // l'appui long la montre en grand (la loupe d'iOS du grand texte), comme les boutons de la barre d'iOS.
  const close = onClose ? <HeaderButton label={t.spotter.close} onPress={onClose} testID="spot-fermer" /> : undefined;
  if (onBack) return <PushedHeader onBack={onBack} title={title} right={close} backTestID={backTestID} gutter={gutter} />;
  return <View style={[styles.bar, { paddingRight: space.sm + gutter - space.page }]}>{close}</View>;
}

/** Le trait de « ‹ » du lecteur, dans la boîte de l'icône : celui d'avant la version 6. */
const PLAYER_BACK_STROKE = 1.6;

/** La barre de l'écran du lecteur vidéo, telle qu'elle est depuis le build 12. */
function PlayerBar({ onBack, onClose, backTestID }: { onBack?: () => void; onClose?: () => void; backTestID?: string }) {
  return (
    <View style={styles.playerBar}>
      {onBack ? (
        <Pressable onPress={onBack} style={withPressed(styles.playerBack)} accessibilityRole="button" accessibilityLabel={t.common.back} testID={backTestID}>
          <ChevronIcon direction="left" size={28} tint={color.encre} strokeWidth={PLAYER_BACK_STROKE} />
        </Pressable>
      ) : null}
      {onClose ? (
        <Pressable
          onPress={onClose}
          style={withPressed(styles.playerClose)}
          accessibilityRole="button"
          accessibilityLargeContentTitle={t.spotter.close}
          accessibilityShowsLargeContentViewer
          testID="spot-fermer"
        >
          <Text style={styles.playerCloseLabel} numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
            {t.spotter.close}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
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
  // La hauteur de PushedHeader, la place du filet comprise : rien ne bouge d'un écran à l'autre.
  bar: { minHeight: HEADER_HEIGHT + StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", paddingBottom: StyleSheet.hairlineWidth, backgroundColor: color.porcelaine },
  // Le lecteur : 44 de haut, 8 de marge ; « Fermer » tombe à 16 du bord, sur la marge de la vidéo.
  playerBar: { minHeight: HEADER_HEIGHT + StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm, paddingBottom: StyleSheet.hairlineWidth, backgroundColor: color.porcelaine },
  playerBack: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  playerClose: { minWidth: size.touchTarget, minHeight: size.touchTarget, marginLeft: "auto", paddingHorizontal: space.sm, alignItems: "flex-end", justifyContent: "center" },
  playerCloseLabel: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre },
}));
