// Le lecteur de Spotto, lot « photos » (build 7, voie B ; croquis circuit 2) : on change de photo SOUS la photo,
// jamais en glissant dessus (ce geste est celui du tracé). Deux rangées, le gabarit de la barre de lecture (108 pt) :
// rien ne change de taille entre une vidéo et des photos.
//   <PhotoStrip>   (56 pt) : toutes les vignettes de la publication, dans son ordre ; défilement libre ; la photo
//                  affichée est cernée ; un toucher l'affiche. Une vidéo porte un petit ▶ (sa vignette est prise sur le
//                  téléphone ; à défaut, la plinthe et ▶). Un élément illisible : la plinthe.
//   <PhotoStepper> (52 pt) : « ‹ 3 / 8 › », les boutons de pas de la barre (même dessin) ; rien ne boucle.
// Mémoire : les vignettes sont décodées à leur petite taille (enforceEarlyResizing), jamais en grand.
// Gestes : ScrollView horizontale native (FlatList) et Pressable ; aucune bibliothèque de gestes.
import { useEffect, useRef } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { Image } from "expo-image";
import type { VideoThumbnail } from "expo-video";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import type { LocalMediaItem } from "@/lib/spot-media";
import { STEPPER_HEIGHT, STRIP_HEIGHT, positionText } from "@/lib/viewer-state";
import { photoPositionText } from "@/lib/official-layout";
import { ChevronIcon, PlayIcon } from "@/components/player-controls";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { themedStyles } from "@/theme/themed-styles";

/** Une vignette : 44 pt de large (cible tactile), 52 pt de haut ; 6 pt entre deux. */
export const THUMB_WIDTH = 44;
export const THUMB_HEIGHT = 52;
export const THUMB_GAP = 6;

export interface PhotoStripProps {
  items: readonly LocalMediaItem[];
  index: number;
  /** Éléments illisibles : leur place montre la plinthe. */
  unreadable: ReadonlySet<number>;
  /** Vignettes des vidéos, prises sur le téléphone (par index) ; absente : la plinthe et ▶. */
  posters: ReadonlyMap<number, VideoThumbnail>;
  onSelect: (index: number) => void;
  /** Une vignette de photo n'a pas pu être décodée : le fichier est illisible. */
  onUnreadable: (index: number) => void;
}

export function PhotoStrip({ items, index, unreadable, posters, onSelect, onUnreadable }: PhotoStripProps) {
  const listRef = useRef<FlatList<LocalMediaItem>>(null);
  const reduceMotion = useReduceMotion();
  const count = items.length;
  // La vignette affichée reste en vue (‹ ›, VoiceOver) : la bande la ramène au milieu, sans bloquer le défilement libre.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: !reduceMotion });
  }, [index, reduceMotion]);

  return (
    <FlatList
      ref={listRef}
      style={styles.strip}
      contentContainerStyle={styles.stripContent}
      data={items as LocalMediaItem[]}
      horizontal
      scrollsToTop={false}
      showsHorizontalScrollIndicator={false}
      keyExtractor={(_, position) => String(position)}
      initialScrollIndex={index > 0 ? index : undefined}
      getItemLayout={(_, position) => ({ length: THUMB_WIDTH + THUMB_GAP, offset: (THUMB_WIDTH + THUMB_GAP) * position, index: position })}
      onScrollToIndexFailed={() => {}}
      renderItem={({ item, index: position }) => {
        const selected = position === index;
        const bad = unreadable.has(position);
        const poster = item.kind === "video" ? posters.get(position) : undefined;
        return (
          <Pressable
            onPress={() => onSelect(position)}
            style={[styles.thumb, selected ? styles.thumbSelected : null]}
            accessibilityRole="button"
            accessibilityLabel={item.kind === "video" ? t.player.photos.videoPosition(position + 1, count) : t.carousel.position(position + 1, count)}
            accessibilityState={{ selected }}
            testID={`photo-strip-${position}`}
          >
            <View style={styles.thumbInner}>
              {bad ? null : item.kind === "photo" ? (
                <Image
                  source={{ uri: item.uri }}
                  style={styles.thumbImage}
                  contentFit="cover"
                  enforceEarlyResizing
                  cachePolicy="none"
                  onError={() => onUnreadable(position)}
                  accessible={false}
                />
              ) : poster ? (
                <Image source={poster} style={styles.thumbImage} contentFit="cover" accessible={false} />
              ) : null}
              {item.kind === "video" ? (
                <View style={styles.playBadge} pointerEvents="none">
                  <PlayIcon size={10} fill={color.surImage} />
                </View>
              ) : null}
            </View>
          </Pressable>
        );
      }}
    />
  );
}

export interface PhotoStepperProps {
  index: number;
  /** Build 9 (lecteur officiel de TikTok) : null quand le nombre de photos n'est pas connu — « 3 » sans total, et
   * « › » éteint par l'appelant (`forwardDisabled`). Un nombre : le rendu d'avant. */
  count: number | null;
  onStep: (delta: 1 | -1) => void;
  /** Que des photos : « Photo précédente / suivante » ; publication mêlée : « Élément précédent / suivant ». */
  photosOnly: boolean;
  /** Nombre inconnu : « › » éteint (la photo suivante n'a pas répondu). */
  forwardDisabled?: boolean;
}

export function PhotoStepper({ index, count, onStep, photosOnly, forwardDisabled = false }: PhotoStepperProps) {
  const canBack = index > 0;
  const canForward = !forwardDisabled && (count === null || index < count - 1);
  return (
    <View style={styles.stepper}>
      <Pressable
        onPress={() => onStep(-1)}
        disabled={!canBack}
        style={styles.stepButton}
        accessibilityRole="button"
        accessibilityLabel={photosOnly ? t.carousel.previous : t.player.photos.previous}
        accessibilityState={{ disabled: !canBack }}
      >
        <ChevronIcon back stroke={canBack ? color.encre : color.acier} />
      </Pressable>
      <Text style={styles.counter} numberOfLines={1} maxFontSizeMultiplier={1.3} importantForAccessibility="no" accessibilityElementsHidden>
        {count === null ? photoPositionText(index, null) : positionText(index, count)}
      </Text>
      <Pressable
        onPress={() => onStep(1)}
        disabled={!canForward}
        style={styles.stepButton}
        accessibilityRole="button"
        accessibilityLabel={photosOnly ? t.carousel.next : t.player.photos.next}
        accessibilityState={{ disabled: !canForward }}
      >
        <ChevronIcon back={false} stroke={canForward ? color.encre : color.acier} />
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() => ({
  strip: { height: STRIP_HEIGHT, flexGrow: 0 },
  stripContent: { alignItems: "center", gap: THUMB_GAP, paddingHorizontal: 2 },
  thumb: { width: THUMB_WIDTH, height: THUMB_HEIGHT, borderRadius: radius.pieceThumb + 2, borderWidth: 2, borderColor: "transparent", padding: 1 },
  thumbSelected: { borderColor: color.encre },
  thumbInner: { flex: 1, borderRadius: radius.pieceThumb, overflow: "hidden", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  thumbImage: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  playBadge: { width: 18, height: 18, borderRadius: radius.full, backgroundColor: color.voileImage, alignItems: "center", justifyContent: "center", paddingLeft: 1 },
  stepper: { height: STEPPER_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.md },
  stepButton: { width: 52, height: 44, borderRadius: 22, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center" },
  counter: { minWidth: 64, textAlign: "center", fontSize: font.body, fontWeight: "600", color: color.encre, fontVariant: ["tabular-nums"] },
}));
