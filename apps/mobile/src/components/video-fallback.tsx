// Écran de secours « Spottez cette vidéo » (mission « liens vidéo ») :
// lecteur coupé (build ou serveur), plateforme absente du build, accord
// refusé, code Instagram indisponible, erreur du lecteur TikTok, compte privé,
// vue web en erreur, instantané impossible. « Ouvrir la vidéo », puis trois
// gestes. Le lien reste en attente 10 minutes : la prochaine recherche lui
// est associée (lib/pending-video-link.ts).
import { Text, View } from "react-native";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { CameraIcon, VideoIcon } from "@/components/icons";
import { themedStyles } from "@/theme/themed-styles";

export function VideoFallback({
  post = false,
  title = post ? t.videoLink.fallbackTitlePost : t.videoLink.fallbackTitle,
  lead,
  onOpenVideo,
  onAddScreenshot,
  busy,
}: {
  /** Build 10 (textes FR + EN) : une publication de photos ou une publication Instagram, pas « cette vidéo ». */
  post?: boolean;
  /** Lot « vidéo auto » : « Faire une capture à la place », sous un échec de l'analyse d'un lien. */
  title?: string;
  lead: string;
  /** null : aucune adresse sûre à ouvrir (bouton masqué). */
  onOpenVideo: (() => void) | null;
  onAddScreenshot: () => void;
  busy: boolean;
}) {
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.body}>{lead}</Text>
      {onOpenVideo ? (
        <Button label={post ? t.player.openPost : t.player.open} onPress={onOpenVideo} icon={(tint) => <VideoIcon size={18} tint={tint} />} fullWidth style={styles.primary} />
      ) : null}
      <View style={styles.steps}>
        {t.videoLink.steps.map((text, index) => (
          <View key={index} style={styles.stepRow}>
            <Text style={styles.stepNumber}>{index + 1}</Text>
            <Text style={styles.stepText}>{text}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.note}>{post ? t.videoLink.heldPost : t.videoLink.held}</Text>
      <Button variant="secondary" label={t.firstTry.linkHelp.addScreenshot} onPress={onAddScreenshot} loading={busy} icon={(tint) => <CameraIcon size={18} tint={tint} />} fullWidth style={styles.secondary} />
    </View>
  );
}

// Charte d'homogénéité (R9, R21, R27 ; décision du fondateur du 16 décembre 2026) : l'encadré au rayon des encadrés,
// son titre dans la police du téléphone (la police éditoriale reste aux grands titres), les deux boutons communs.
const styles = themedStyles(() => ({
  box: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md, alignSelf: "stretch" },
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginTop: space.xs },
  primary: { marginTop: space.md },
  steps: { marginTop: space.md, gap: space.sm },
  stepRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  stepNumber: {
    width: 22,
    height: 22,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: color.filet,
    textAlign: "center",
    lineHeight: lineHeight.caption,
    fontSize: font.caption,
    color: color.encre,
    fontWeight: weight.semibold,
  },
  stepText: { flex: 1, fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  note: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.md },
  secondary: { marginTop: space.md },
}));
