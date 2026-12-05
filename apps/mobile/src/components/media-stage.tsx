// Le cadre du média dans le lecteur de Spotto (build 7, voie B, lot « lecteur ») : la vidéo (VideoView d'expo-video,
// fichier du téléphone), la couche de tracé du lot « socle » posée dessus, et l'attente d'ouverture au même endroit.
// - en lecture : toute la vidéo est une surface « toucher = pause » ; la couche de tracé ne prend pas le doigt ;
// - en pause (et une fois entourée) : la surface est la couche de tracé — un toucher relance la vidéo (onTap), une
//   boucle choisit la zone, un trait refusé s'efface et la pastille dit de faire un tour complet ; la pastille
//   « Entourez la pièce avec votre doigt » n'existe qu'en pause (TraceLayer active) ; pour VoiceOver, c'est un bouton
//   « Vidéo, en pause à 0:03 » (un double-toucher relance la lecture ; une fois entourée, l'aide dit que la zone sera
//   effacée) — « Utiliser toute l'image », dessous, remplace le tracé ;
// - pendant le glissé de la barre : la couche est coupée (pastille masquée, aucun tracé) ;
// - ouverture : l'attente (MediaPreparing) couvre le cadre, à la taille du média, puis s'efface en fondu dès que la
//   première image est peinte : rien ne saute.
// Lot « photos » : une photo (expo-image, en entier, au format de la photo) se pose à la place de la vidéo ; elle est
// TOUJOURS entourable (la couche de tracé est active en permanence) et un toucher court ne fait rien. Un élément
// illisible montre la plinthe (▶ pour une vidéo) et ne prend pas le doigt. Une publication de plusieurs éléments garde
// un cadre de hauteur fixe (`boxHeight`) : rien ne saute d'une photo à l'autre.
// L'élément montré est choisi par l'écran (index).
import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { VideoView, type VideoPlayer } from "expo-video";
import { Image } from "expo-image";
import { t } from "@/i18n";
import { containBox, type Size } from "@/lib/crop-geometry";
import type { PieceZone } from "@/lib/piece-trace";
import type { ViewerPhase } from "@/lib/viewer-state";
import { traceActive } from "@/lib/viewer-state";
import { formatPlayerTime } from "@/lib/player-state";
import { TraceLayer } from "@/components/trace-layer";
import { MediaPreparing } from "@/components/media-preparing";
import { PlayIcon } from "@/components/player-controls";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

/** Format supposé tant que la vidéo ne l'a pas dit (TikTok, reels). */
const PORTRAIT: Size = { width: 9, height: 16 };
/** Fondu de l'attente quand la vidéo la remplace ; fondu d'une photo à la suivante (il reste sous « Réduire les
 * animations » : c'est un fondu, pas un mouvement). */
const REVEAL_MS = 180;

export interface MediaStageProps {
  player: VideoPlayer;
  /** Taille réelle de la vidéo, si connue (sinon 9:16). */
  mediaSize: Size | null;
  phase: ViewerPhase;
  zone: PieceZone | null;
  /** Hauteur maximale du cadre (il prend le format du média, jamais plus haut). */
  height: number;
  /** La première image est peinte : l'attente s'efface. */
  revealed: boolean;
  /** L'attente : l'heure de son début, et son avancement exact s'il est connu (sinon null : la ligne dérive). */
  preparingSince: number;
  preparingProgress: number | null;
  /** L'instant du lecteur (VoiceOver : « Vidéo, en pause à 0:03 »). */
  currentTime: number;
  /** Glissé de la barre en cours : la couche de tracé est coupée. */
  scrubbing: boolean;
  onZone: (zone: PieceZone) => void;
  /** Un toucher en pause (ou une fois entourée) : la vidéo repart. */
  onTapPaused: () => void;
  /** Un toucher en lecture : pause. */
  onTapPlaying: () => void;
  onDragChange: (dragging: boolean) => void;
  onFirstFrame: () => void;
  /** Lot « photos » : la photo à montrer à la place de la vidéo (fichier du téléphone). */
  photo?: { uri: string } | null;
  /** La photo est décodée (sa taille réelle, en pixels) / n'a pas pu l'être. */
  onPhotoLoad?: (size: Size) => void;
  onPhotoError?: () => void;
  /** Élément illisible : la plinthe à sa place (▶ pour une vidéo), aucun tracé. */
  unreadable?: "photo" | "video" | null;
  /** Le texte de l'attente : « Préparation de la vidéo… » ou « des photos… ». */
  preparingKind?: "video" | "photos";
  /** Plusieurs éléments : la hauteur fixe du cadre (le média y est centré) ; sinon le cadre prend la forme du média. */
  boxHeight?: number;
}

export function MediaStage(p: MediaStageProps) {
  const [width, setWidth] = useState(0);
  const size = p.mediaSize ?? PORTRAIT;
  // Le même cadre que la couche de tracé : elle perd la hauteur vide d'une vidéo en largeur.
  const frameHeight = width ? Math.min(p.height, (width * size.height) / size.width) : p.height;
  const box = containBox({ width, height: frameHeight }, size);
  // Cadre de hauteur fixe (plusieurs éléments) : le média y est centré, l'attente aussi.
  const offsetTop = p.boxHeight !== undefined ? Math.max(0, (p.boxHeight - frameHeight) / 2) : 0;
  const veil = useRef(new Animated.Value(p.revealed ? 0 : 1)).current;
  const [veilShown, setVeilShown] = useState(!p.revealed);
  useEffect(() => {
    if (!p.revealed) {
      // Une autre vidéo de la publication s'ouvre : l'attente revient à sa place.
      veil.stopAnimation();
      veil.setValue(1);
      setVeilShown(true);
      return;
    }
    Animated.timing(veil, { toValue: 0, duration: REVEAL_MS, useNativeDriver: true }).start(({ finished }) => finished && setVeilShown(false));
  }, [p.revealed, veil]);

  const playing = p.phase === "playing";
  const circled = p.phase === "circled";
  const isPhoto = Boolean(p.photo) || p.unreadable === "photo";
  const unreadable = p.unreadable ?? null;
  return (
    <View
      style={[styles.stage, p.boxHeight !== undefined ? { height: p.boxHeight, justifyContent: "center" } : null]}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
    >
      <TraceLayer
        mediaSize={size}
        zone={p.zone}
        onChange={p.onZone}
        onDragChange={p.onDragChange}
        height={p.height}
        active={traceActive(p.phase) && p.revealed && !p.scrubbing && !unreadable}
        onTap={p.onTapPaused}
        // Une photo : l'image « Zone analysée » et l'aide pour entourer, comme « Entourez la pièce ».
        accessibilityRole={isPhoto ? undefined : "button"}
        accessibilityLabel={isPhoto ? undefined : t.player.native.pausedAt(formatPlayerTime(p.currentTime))}
        accessibilityHint={isPhoto ? undefined : circled ? t.player.native.resumeClearsHint : t.player.native.playHint}
      >
        {unreadable ? (
          <View style={[StyleSheet.absoluteFill, styles.unreadable]} accessible={false} importantForAccessibility="no-hide-descendants">
            {unreadable === "video" ? <PlayIcon size={28} fill={color.acier} /> : null}
          </View>
        ) : p.photo ? (
          <Image
            source={{ uri: p.photo.uri }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            // Une seule grande image décodée à la fois (les autres en vignettes) : aucune gardée en mémoire.
            cachePolicy="none"
            transition={REVEAL_MS}
            onLoad={(event) => p.onPhotoLoad?.({ width: event.source.width, height: event.source.height })}
            onError={() => p.onPhotoError?.()}
            accessible={false}
          />
        ) : (
          <VideoView
            player={p.player}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            nativeControls={false}
            allowsPictureInPicture={false}
            fullscreenOptions={{ enable: false }}
            onFirstFrameRender={p.onFirstFrame}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          />
        )}
        {playing && !p.photo ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={p.onTapPlaying}
            accessibilityRole="button"
            accessibilityLabel={t.player.native.videoPlaying}
            accessibilityHint={t.player.native.pauseHint}
          />
        ) : null}
      </TraceLayer>
      {veilShown && box.width > 0 ? (
        <Animated.View pointerEvents="none" style={[styles.veil, { left: box.left, top: box.top + offsetTop, opacity: veil }]}>
          <MediaPreparing key={p.preparingSince} kind={p.preparingKind ?? "video"} progress={p.preparingProgress} since={p.preparingSince} width={box.width} height={box.height} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  stage: { width: "100%" },
  veil: { position: "absolute" },
  unreadable: { backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
}));
