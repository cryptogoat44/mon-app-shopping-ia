// Build 9, lot « Instagram prévisible » (règles de certitude, plan du build 9, partie 9.1, point 6) : sous « Votre
// pièce », sur les résultats d'une recherche qui vient d'être lancée avec une vidéo associée par une capture (lien
// PROBABLE : sources « share », « visual_intelligence », « app », « web » ; jamais depuis notre lecteur, où le lien est
// déjà certain) et qui a des résultats : « La pièce entourée vient bien de cette vidéo ? » et « C'est bien cette
// pièce ». Le toucher atteste (POST /api/video-links/attest) : la pièce pourra être montrée, sans nom, aux personnes
// qui ouvrent cette vidéo. Derrière PROBABLE_PIECE_ATTEST (éteint) : éteint, rien ne s'affiche. La règle : lib/found-pieces.ts.
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { DraftVideoContext } from "@/lib/spot-draft";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { attestVideoPiece } from "@/lib/api";
import { attestLineAfter, attestLineShown, attestWithRetry } from "@/lib/found-pieces";
import { ErrorMessage } from "@/components/error-message";
import { themedStyles } from "@/theme/themed-styles";

/** `video` : la vidéo associée au brouillon, lue au montage de l'écran Résultat (null pour un résultat rouvert). */
export function VideoAttestLine({ video, searchId, fromLaunch, hasResults }: { video: DraftVideoContext | null; searchId: string | null; fromLaunch: boolean; hasResults: boolean }) {
  const [state, setState] = useState<"idle" | "sending" | "done" | "gone" | "failed">("idle");
  if (!video || !searchId || !attestLineShown({ fromLaunch, source: video.source, hasResults, searchId })) return null;
  // Rien à attester (sa recherche précédente sur cette vidéo est déjà notée, résultats tous trouvés avec des mots) ou
  // serveur qui ne le propose pas : la ligne disparaît, sans phrase d'échec (un nouveau toucher échouerait pareil).
  if (state === "gone") return null;
  const target = { url: video.url, searchId };

  async function attest() {
    setState("sending");
    try {
      // Le spot de cette recherche part juste avant (lib/video-context.ts) : une seule nouvelle tentative après 1 s.
      const answer = await attestWithRetry(() => attestVideoPiece(target));
      setState(attestLineAfter(answer));
    } catch {
      // Vrai échec du réseau ou du serveur : la phrase d'échec, et l'on peut retoucher.
      setState("failed");
    }
  }

  if (state === "done") {
    return (
      <View style={styles.box}>
        <Text style={styles.thanks} accessibilityLiveRegion="polite">
          {t.videoLink.elsewhere.attestThanks}
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <Text style={styles.question}>{t.videoLink.elsewhere.attestQuestion}</Text>
      <Pressable onPress={() => void attest()} disabled={state === "sending"} style={styles.action} accessibilityRole="button" accessibilityState={{ disabled: state === "sending", busy: state === "sending" }}>
        <Text style={styles.actionLabel}>{t.videoLink.confirm}</Text>
      </Pressable>
      {state === "failed" ? <ErrorMessage style={styles.error}>{t.videoLink.confirmFailed}</ErrorMessage> : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  box: { marginBottom: space.sm },
  question: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  action: { minHeight: size.touchTarget, justifyContent: "center", alignSelf: "flex-start" },
  actionLabel: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  thanks: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption },
}));
