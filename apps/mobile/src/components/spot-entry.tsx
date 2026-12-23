import { useEffect } from "react";
import { AccessibilityInfo, ActivityIndicator, Platform, Text, View } from "react-native";
import { Image } from "expo-image";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ActionLine, ActionLines } from "@/components/action-line";
import { ActionMenu } from "@/components/action-menu";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionRow } from "@/components/action-row";
import { CameraIcon, MoreIcon, TakePhotoIcon, VideoIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import type { LatestVideo, LatestVideoChoice } from "@/lib/latest-video-state";
import { formatClock, videoRejection } from "@/lib/video-timeline";
import { themedStyles } from "@/theme/themed-styles";

// Entrées du Spotter (lot 4 ter) : une vidéo ou une photo, d'égale importance,
// et sur l'app iPhone, en option, la dernière vidéo de la galerie, prête pour
// le choix du moment (lib/latest-video-state.ts).

/** Entrées égales, côte à côte : vidéo et photo ; sur l'app iPhone, aussi
 * l'appareil photo, à côté de l'import (lot « app iPhone prête »).
 * `videoLabel` : la phrase lue de la tuile vidéo (« Ajouter une vidéo » ou
 * « Choisir une autre vidéo ») ; le libellé visible est « Vidéo ». */
export function EntryTiles({
  videoLabel,
  onVideo,
  onPhoto,
  onCamera,
  busy,
}: {
  videoLabel: string;
  onVideo: () => void;
  onPhoto: () => void;
  /** Absent : pas d'appareil photo proposé (site). */
  onCamera?: () => void;
  busy: "video" | "photo" | "camera" | "latest" | null;
}) {
  const labels = onCamera ? [t.spotter.tileVideo, t.spotter.tilePhoto, t.spotter.tileCamera] : [t.spotter.tileVideo, t.spotter.tilePhoto];
  // Le nom lu COMMENCE par le mot écrit (Commande vocale : « Toucher Photo ») : « Vidéo, Ajouter une vidéo ».
  return (
    <ActionRow labels={labels} style={styles.tiles}>
      <ActionCell
        icon={(tint) => <VideoIcon size={ACTION_ROW_ICON_SIZE} tint={tint} />}
        label={t.spotter.tileVideo}
        accessibilityLabel={`${t.spotter.tileVideo}, ${videoLabel}`}
        onPress={onVideo}
        busy={busy === "video"}
        disabled={busy !== null}
      />
      <ActionCell
        icon={(tint) => <CameraIcon size={ACTION_ROW_ICON_SIZE} tint={tint} />}
        label={t.spotter.tilePhoto}
        accessibilityLabel={`${t.spotter.tilePhoto}, ${t.spotter.addPhoto}`}
        onPress={onPhoto}
        busy={busy === "photo"}
        disabled={busy !== null}
      />
      {onCamera ? (
        <ActionCell
          icon={(tint) => <TakePhotoIcon size={ACTION_ROW_ICON_SIZE} tint={tint} />}
          label={t.spotter.tileCamera}
          accessibilityLabel={`${t.spotter.tileCamera}, ${t.cameraCapture.takePhoto}`}
          onPress={onCamera}
          busy={busy === "camera"}
          disabled={busy !== null}
        />
      ) : null}
    </ActionRow>
  );
}

/** Dernière vidéo de la galerie (app iPhone) : une seule ligne (sa vignette, sa durée, « › ») qui ouvre le choix du
 * moment ; rien ne part encore. Trop longue : la ligne le dit et ne s'ouvre pas. Occupée (la vidéo se télécharge
 * d'iCloud) : la roue sur la vignette. Version 6 : plus de carte à déplier, à réduire puis à rouvrir : toujours une ligne ;
 * ses trois points portent « Ne plus afficher », comme ceux des captures (Réglages rend la proposition). */
export function LatestVideoCard({ video, onLaunch, onHide, busy, disabled }: { video: LatestVideo; onLaunch: () => void; onHide: () => void; busy: boolean; disabled: boolean }) {
  const duration = video.durationMs === null ? null : formatClock(video.durationMs);
  const tooLong = video.durationMs !== null && videoRejection({ durationMs: video.durationMs, sizeBytes: null }) === "too_long";
  return (
    <View style={styles.latest}>
      <ActionLines style={styles.latestLine}>
        <ActionLine
          label={t.spotter.latestVideo}
          detail={tooLong ? t.video.tooLong(duration ?? "") : (duration ?? undefined)}
          sign={tooLong ? "none" : "next"}
          leading={
            <View style={styles.thumb}>
              <Image source={{ uri: video.id }} style={styles.thumbImage} contentFit="cover" accessible={false} />
              {busy ? (
                <View style={styles.thumbBusy}>
                  <ActivityIndicator color={color.surImage} />
                </View>
              ) : null}
            </View>
          }
          onPress={onLaunch}
          disabled={tooLong || disabled}
          accessibilityHint={tooLong ? undefined : t.spotter.latestVideoExpand}
        />
      </ActionLines>
      <View style={styles.latestMore}>
        <ActionMenu label={t.spotter.latestVideoOptions} title={t.spotter.latestVideoMenuNote} actions={[{ key: "hide", label: t.spotter.screenshotsHideRow, systemImage: "eye.slash", onPress: onHide }]} testID="derniere-video-options">
          <MoreIcon size={24} tint={color.encre} />
        </ActionMenu>
      </View>
    </View>
  );
}

/** Question posée une fois (app iPhone), comme celle des captures : le oui en bouton, « Non merci » en texte, à côté.
 * « Non merci » ne change rien d'autre, le sélecteur reste le parcours par défaut. */
export function LatestVideoQuestion({ onAnswer, saving, failed }: { onAnswer: (choice: LatestVideoChoice) => void; saving: boolean; failed: boolean }) {
  return (
    <View style={styles.question}>
      <Text style={styles.questionTitle} accessibilityRole="header">
        {t.spotter.latestVideoAsk}
      </Text>
      <Text style={styles.askBody}>{t.spotter.latestVideoAskBody}</Text>
      {failed ? <ErrorMessage style={styles.notice}>{t.spotter.latestVideoChoiceFailed}</ErrorMessage> : null}
      <View style={styles.answers}>
        <Button variant="secondary" label={t.spotter.latestVideoYes} onPress={() => onAnswer("yes")} loading={saving} style={styles.answer} />
        <Button variant="tertiary" label={t.spotter.latestVideoNo} onPress={() => onAnswer("no")} disabled={saving} style={styles.answer} />
      </View>
      <Text style={styles.askNote}>{t.spotter.latestVideoAskNote}</Text>
    </View>
  );
}

/** Juste après un « oui » sans accès complet (ou sans vidéo) : on dit pourquoi rien n'apparaît. */
export function LatestVideoNote({ message }: { message: string }) {
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <Text style={styles.note} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

const styles = themedStyles(() => ({
  tiles: { marginTop: space.cell },
  latest: { marginTop: space.sm, flexDirection: "row", alignItems: "center", columnGap: space.sm },
  latestLine: { flex: 1, minWidth: 0 },
  // Les trois points sur la marge, comme ceux des titres.
  latestMore: { marginRight: -(size.touchTarget - 24) / 2 },
  thumb: { width: 40, height: 40, borderRadius: radius.vignette, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  thumbImage: { width: 40, height: 40 },
  thumbBusy: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: color.voileImage },
  // Une question posée sur la page, sans cadre : l'air d'une nouvelle partie la sépare des outils.
  question: { marginTop: space.section },
  questionTitle: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  note: { fontSize: font.secondary, color: color.acier, marginTop: space.md, lineHeight: lineHeight.secondary },
  notice: { marginTop: space.md },
  askBody: { fontSize: font.secondary, color: color.acier, marginTop: space.xs, lineHeight: lineHeight.secondary },
  // Côte à côte, chacune à la largeur de ses mots ; l'une sous l'autre en très grand texte.
  answers: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.md },
  answer: { flexGrow: 1 },
  askNote: { fontSize: font.caption, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.caption },
}));
