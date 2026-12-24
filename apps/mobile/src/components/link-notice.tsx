import { Platform, Text, View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { VideoIcon } from "@/components/icons";
import { linkStep } from "@/lib/link-step";
import { recordingDevice } from "@/lib/screen-recording";
import { contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { useLinkEntry } from "@/lib/use-link-entry";
import { themedStyles } from "@/theme/themed-styles";

export function currentDevice() {
  const browser = Platform.OS === "web" && typeof navigator !== "undefined" ? navigator : null;
  return recordingDevice(Platform.OS, browser?.userAgent ?? null, browser?.maxTouchPoints ?? 0);
}

/** Lien collé (lot 4 ter) : la vidéo ne peut pas être lue depuis un lien, et
 * son image de couverture n'est jamais demandée. Message court : comment
 * ajouter la vidéo (enregistrement de l'écran), et le bouton pour le faire. */
export function LinkNotice({ onAddVideo, busy = false, style, link }: { onAddVideo: () => void; busy?: boolean; style?: StyleProp<ViewStyle>; link?: string }) {
  const openLink = useLinkEntry();
  // À la plus grande taille du texte, chaque mot reste entier (« enregistrement »).
  const room = contentWidth(useWindowDimensions().width);
  const words = (text: string) => (
    <Text style={styles.body} maxFontSizeMultiplier={wordSafeMaxScale(text, font.secondary, room)}>
      {text}
    </Text>
  );
  // Une vidéo TikTok ou Instagram collée dans les mots du Spotter ouvre
  // l'écran « vidéo partagée ». Seul l'accueil du Spotter passe `link` :
  // depuis « Entourez la pièce », le brouillon serait écrasé (contre-expertise n° 22).
  if (link !== undefined && linkStep(link).kind === "video") {
    return (
      <View style={[styles.box, style]} accessibilityLiveRegion="polite">
        <Text style={styles.title} accessibilityRole="header">
          {t.player.linkNotice.title}
        </Text>
        {words(Platform.OS === "web" ? t.player.linkNotice.bodyWeb : t.player.linkNotice.body)}
        <Button variant="secondary" label={t.player.open} onPress={() => openLink(link, "paste")} icon={(tint) => <VideoIcon size={18} tint={tint} />} fullWidth style={styles.button} />
      </View>
    );
  }
  return (
    <View style={[styles.box, style]} accessibilityLiveRegion="polite">
      <Text style={styles.title} accessibilityRole="header">
        {t.linkNotice.title}
      </Text>
      {words(t.linkNotice.body(t.linkNotice.how[currentDevice()]))}
      <Button variant="secondary" label={t.linkNotice.addVideo} onPress={onAddVideo} loading={busy} icon={(tint) => <VideoIcon size={18} tint={tint} />} fullWidth style={styles.button} />
    </View>
  );
}

// Charte d'homogénéité (R9, R21, R27 ; décision du fondateur du 16 décembre 2026) : l'encadré au rayon des encadrés,
// son titre dans la police du téléphone (la police éditoriale reste aux grands titres), le bouton secondaire commun.
const styles = themedStyles(() => ({
  // Posé sur la page, sans cadre.
  box: { marginTop: space.md },
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginTop: space.xs },
  button: { marginTop: space.md },
}));
