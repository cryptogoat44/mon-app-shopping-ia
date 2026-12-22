import { useEffect, type ReactNode } from "react";
import { AccessibilityInfo, ActivityIndicator, Platform, Pressable, Text, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { CameraIcon, ChevronIcon, TakePhotoIcon, VideoIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import type { LatestVideo, LatestVideoChoice } from "@/lib/latest-video-state";
import { formatClock, videoRejection } from "@/lib/video-timeline";
import { entryTilesStacked } from "@/lib/text-fit";
import { NextSign } from "@/components/text-signs";
import { pressedStyle } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Entrées du Spotter (lot 4 ter) : une vidéo ou une photo, d'égale importance,
// et sur l'app iPhone, en option, la dernière vidéo de la galerie, prête pour
// le choix du moment (lib/latest-video-state.ts).

/** Lot « fidélité aux maquettes » : libellé visible court (`label`), phrase
 * entière lue par VoiceOver (`accessibilityLabel`), qui COMMENCE par le
 * libellé visible (Commande vocale d'iOS agit sur le nom lu : « Toucher
 * Photo ») : « Vidéo, Ajouter une vidéo », « Photo, Ajouter une photo »,
 * « Appareil photo, Prendre une photo ». */
function Tile({
  icon,
  label,
  accessibilityLabel,
  onPress,
  busy,
  disabled,
  stacked,
}: {
  icon: ReactNode;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  busy: boolean;
  disabled: boolean;
  /** Point 51 : les tuiles l'une sous l'autre (très grand texte) : le pictogramme puis le libellé, sur une ligne. */
  stacked: boolean;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.tile, stacked ? styles.tileStacked : null, pressed ? pressedStyle : null]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy, disabled }}
    >
      {busy ? <ActivityIndicator color={color.vert} /> : icon}
      {/* Aucune limite de lignes : au grand texte, le libellé passe à la ligne et la tuile grandit (minHeight). */}
      <Text style={[styles.tileLabel, stacked ? styles.tileLabelStacked : null]}>{label}</Text>
    </Pressable>
  );
}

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
  // Recette du build 12 dans le simulateur (point 51, 17 décembre 2026 : au très grand texte, « Vidéo », « Photo » et
  // « Appareil photo » étaient coupés dans leurs tuiles). Charte R20 : dès qu'un mot d'un libellé ne tient plus sur une
  // ligne de sa tuile, les tuiles passent l'une sous l'autre, toute la largeur (lib/text-fit.ts, entryTilesStacked),
  // décidé avant de dessiner d'après la largeur de l'écran et la taille du texte.
  const { width, fontScale } = useWindowDimensions();
  const labels = onCamera ? [t.spotter.tileVideo, t.spotter.tilePhoto, t.spotter.tileCamera] : [t.spotter.tileVideo, t.spotter.tilePhoto];
  const stacked = entryTilesStacked(width, fontScale, labels);
  return (
    <View style={[styles.tiles, stacked ? styles.tilesStacked : null]}>
      <Tile
        icon={<VideoIcon size={24} tint={color.vert} />}
        label={t.spotter.tileVideo}
        accessibilityLabel={`${t.spotter.tileVideo}, ${videoLabel}`}
        onPress={onVideo}
        busy={busy === "video"}
        disabled={busy !== null}
        stacked={stacked}
      />
      <Tile
        icon={<CameraIcon size={24} tint={color.vert} />}
        label={t.spotter.tilePhoto}
        accessibilityLabel={`${t.spotter.tilePhoto}, ${t.spotter.addPhoto}`}
        onPress={onPhoto}
        busy={busy === "photo"}
        disabled={busy !== null}
        stacked={stacked}
      />
      {onCamera ? (
        <Tile
          icon={<TakePhotoIcon size={24} tint={color.vert} />}
          label={t.spotter.tileCamera}
          accessibilityLabel={`${t.spotter.tileCamera}, ${t.cameraCapture.takePhoto}`}
          onPress={onCamera}
          busy={busy === "camera"}
          disabled={busy !== null}
          stacked={stacked}
        />
      ) : null}
    </View>
  );
}

/** Dernière vidéo de la galerie (app iPhone) : il ne reste qu'à choisir
 * l'image. Trop longue : on le dit tout de suite.
 * Retours du build 2 : la ligne (vignette, « Votre dernière vidéo · 0:27 »)
 * déplie le bouton. Décision du fondateur du 16 décembre 2026 (au soir) :
 * plus d'analyse automatique par l'IA, donc plus de champ des mots ; le
 * bouton « Choisir l'image » ouvre le choix du moment, puis on entoure la
 * pièce (croquis 48 : la vidéo sans l'IA garde « Choisir l'image », rien ne
 * part encore).
 * Retours du build 3, point 3 (« pouvoir la réduire au lieu de la
 * supprimer ») : plus de croix. Le chevron réduit la carte en une ligne fine
 * (petite vignette, titre, « Rouvrir » en lien, sans trait depuis le 16 décembre 2026) ; toucher la ligne la rouvre.
 * La forme est retenue sur l'appareil, par compte ; éteindre la proposition
 * (et la lecture de la galerie) ne se fait plus que dans Réglages. */
export function LatestVideoCard({
  video,
  onLaunch,
  busy,
  expanded,
  onToggle,
  reduced,
  onReduce,
  onReveal,
}: {
  video: LatestVideo;
  onLaunch: () => void;
  busy: boolean;
  expanded: boolean;
  onToggle: () => void;
  /** Repliée en une ligne fine (préférence retenue sur l'appareil). */
  reduced: boolean;
  onReduce: () => void;
  onReveal: () => void;
}) {
  const duration = video.durationMs === null ? null : formatClock(video.durationMs);
  const tooLong = videoRejection({ durationMs: video.durationMs, sizeBytes: null }) === "too_long";
  const title = duration ? `${t.spotter.latestVideo} · ${duration}` : t.spotter.latestVideo;
  // Trop longue : rien à déplier, la phrase qui le dit tient lieu de geste.
  const canExpand = !(tooLong && video.durationMs !== null);
  const open = expanded && canExpand;
  if (reduced) {
    // Une seule ligne, toute touchable ; « Rouvrir », son seul geste visible, est
    // aussi dans son nom (Commande vocale : « Toucher Rouvrir »).
    return (
      <Pressable
        style={({ pressed }) => [styles.slim, pressed ? pressedStyle : null]}
        onPress={onReveal}
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${t.spotter.latestVideoShow}`}
        accessibilityHint={t.spotter.latestVideoReveal}
        accessibilityState={{ expanded: false }}
      >
        <Image source={{ uri: video.id }} style={styles.slimThumb} contentFit="cover" accessible={false} />
        <Text style={styles.slimLabel} numberOfLines={1}>
          <Text style={styles.slimTitle}>{t.spotter.latestVideo}</Text>
          {duration ? <Text style={styles.slimDuration}>{` · ${duration}`}</Text> : null}
        </Text>
        <Text style={styles.slimLink}>{t.spotter.latestVideoShow}</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Pressable
          style={({ pressed }) => [styles.cardRow, pressed ? pressedStyle : null]}
          onPress={onToggle}
          disabled={!canExpand}
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityHint={canExpand ? t.spotter.latestVideoExpand : undefined}
          accessibilityState={{ expanded: open, disabled: !canExpand }}
        >
          <Image source={{ uri: video.id }} style={styles.thumb} contentFit="cover" accessible={false} />
          <View style={styles.cardText}>
            <Text style={styles.cardTitle} numberOfLines={2}>
              {title}
            </Text>
            {canExpand && !open ? (
              <View style={styles.cardMetaLine}>
                <Text style={styles.cardMeta}>{t.spotter.latestVideoExpand}</Text>
                <NextSign />
              </View>
            ) : null}
          </View>
        </Pressable>
        <Pressable onPress={onReduce} style={({ pressed }) => [styles.reduce, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.spotter.latestVideoReduce}>
          <ChevronIcon direction="up" size={18} tint={color.acier} />
        </Pressable>
      </View>
      {!canExpand && video.durationMs !== null ? <Text style={styles.cardNote}>{t.video.tooLong(formatClock(video.durationMs))}</Text> : null}
      {/* Charte d'homogénéité (R9, 16 décembre 2026) : le bouton principal commun. Croquis 48 « Un seul verbe » (validé
          par le fondateur le 16 décembre 2026) : la vidéo sans l'IA garde « Choisir l'image » ; « Spotter cette pièce »
          vient après, une fois la pièce entourée. */}
      {open ? <Button label={t.launch.chooseImage} onPress={onLaunch} loading={busy} fullWidth style={styles.primary} /> : null}
    </View>
  );
}

/** Question posée une fois (app iPhone). Deux réponses de même poids :
 * « Non merci » ne change rien d'autre, le sélecteur reste le parcours par défaut. */
export function LatestVideoQuestion({ onAnswer, saving, failed }: { onAnswer: (choice: LatestVideoChoice) => void; saving: boolean; failed: boolean }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">
        {t.spotter.latestVideoAsk}
      </Text>
      <Text style={styles.askBody}>{t.spotter.latestVideoAskBody}</Text>
      {failed ? <ErrorMessage style={styles.notice}>{t.spotter.latestVideoChoiceFailed}</ErrorMessage> : null}
      <View style={styles.answers}>
        {/* Deux réponses de même poids : deux boutons secondaires communs (R9). */}
        <Button variant="secondary" label={t.spotter.latestVideoYes} onPress={() => onAnswer("yes")} loading={saving} style={styles.answer} />
        <Button variant="secondary" label={t.spotter.latestVideoNo} onPress={() => onAnswer("no")} disabled={saving} style={styles.answer} />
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
    <Text style={styles.cardNote} accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}

const styles = themedStyles(() => ({
  tiles: { flexDirection: "row", gap: space.sm, marginTop: 12 },
  // Tuiles pleines de la maquette « Écrin » (lot « fidélité aux maquettes ») : minHeight, jamais height (grand texte).
  tile: {
    flex: 1,
    minHeight: size.field,
    flexDirection: "row",
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: color.plinthe,
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    paddingVertical: 12,
    paddingHorizontal: space.xs,
  },
  tileLabel: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, textAlign: "center" },
  // Point 51 (très grand texte) : l'une sous l'autre, chacune une ligne de toute la largeur (pictogramme, puis libellé à
  // gauche), 56 pt au moins comme une ligne de feuille ; `flex: 0` : sa hauteur est celle de son contenu.
  tilesStacked: { flexDirection: "column" },
  tileStacked: { flex: 0, flexDirection: "row", justifyContent: "flex-start", minHeight: size.sheetRow, paddingHorizontal: space.md },
  tileLabelStacked: { flexShrink: 1, textAlign: "left" },
  // Charte d'homogénéité (R27, 16 décembre 2026) : le rayon des encadrés.
  card: { marginTop: space.lg, borderWidth: 1, borderColor: color.filet, borderRadius: radius.card, borderCurve: "continuous", padding: space.md },
  cardHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  cardRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 64 },
  thumb: { width: 48, height: 64, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  reduce: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // Carte repliée (retours du build 3, point 3 ; maquette « Écrin » 1-accueil) : une ligne fine de 44 pt.
  slim: {
    marginTop: space.sm,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: color.filet,
    borderRadius: radius.button,
    borderCurve: "continuous",
    paddingLeft: space.xs + 2,
    paddingRight: 12,
    paddingVertical: space.xs,
  },
  slimThumb: { width: 32, height: 32, borderRadius: radius.thumb, borderCurve: "continuous", backgroundColor: color.plinthe, overflow: "hidden" },
  slimLabel: { flex: 1, fontSize: font.secondary, color: color.encre, fontVariant: ["tabular-nums"] },
  // Deux textes : « Votre dernière vidéo » en 600, puis « · 0:27 » en acier (jamais de « @pseudo » : une vidéo de la galerie n'a pas d'auteur).
  slimTitle: { fontWeight: "600" },
  slimDuration: { color: color.acier },
  slimLink: { ...lienSouligne, fontSize: font.caption, color: color.vert },
  cardText: { flex: 1 },
  // Charte d'homogénéité (R21) : la police éditoriale reste aux grands titres ; ici, celle du téléphone, demi-grasse.
  cardTitle: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre },
  cardMetaLine: { flexDirection: "row", alignItems: "flex-end", marginTop: space.xs },
  cardMeta: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, fontVariant: ["tabular-nums"] },
  cardNote: { fontSize: font.secondary, color: color.acier, marginTop: space.md, lineHeight: lineHeight.secondary },
  notice: { marginTop: space.md },
  primary: { marginTop: space.md },
  askBody: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.secondary },
  answers: { flexDirection: "row", gap: space.sm, marginTop: space.md },
  answer: { flex: 1 },
  askNote: { fontSize: font.caption, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.caption },
}));
