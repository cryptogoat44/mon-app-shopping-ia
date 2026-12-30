import { useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { Post, PostPhoto } from "@monapp/shared-types";
import { tryonText } from "@/i18n/tryon";
import { photoKey } from "@/lib/photo-source";
import { photosOf } from "@/lib/post-extras";
import { TRYON_BAND_OUT, TRYON_PHOTO_RATIO, tryonPhotoFit } from "@/lib/tryon-publish";
import { PhotoEdge } from "@/components/photo-edge";
import { SpotImage } from "@/components/spot-image";
import { CabinPill } from "@/components/tryon-cabin-frame";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// L'image d'un essai publié dans le Fil (croquis « publier », « fil » et « filchoix », validés par le fondateur le 30 décembre
// 2026). Son cadre garde le haut de l'image et laisse la bande du serveur dehors (lib/tryon-publish.ts, TRYON_BAND_OUT) :
// « Image générée par IA » est donc toujours écrit par l'app, une seule fois, assez grand pour se lire.

/** Le cadre : ce qu'il porte est un peu plus haut que lui, la bande passe dessous. */
export function TryonFrame({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <View style={[styles.frame, style]}>
      <View style={styles.taller}>{children}</View>
    </View>
  );
}

/** Une image dans le cadre 4:5 (seule, ou une page du carrousel) : entière, sauf une photo large. */
export function PostedPhoto({ photo, recyclingKey, corners }: { photo: PostPhoto; recyclingKey: string; corners?: StyleProp<ViewStyle> }) {
  const [fit, setFit] = useState<"contain" | "cover">("contain");
  return (
    <TryonFrame style={[styles.single, corners]}>
      <SpotImage hdUri={photo.url} fallbackUri={photo.thumbUrl} style={StyleSheet.absoluteFill} fit={fit} position="top" recyclingKey={recyclingKey} ground onImageSize={(size) => setFit(tryonPhotoFit(size))} />
    </TryonFrame>
  );
}

/** « Image générée par IA », posée sur l'image (VoiceOver l'entend avec le nom de l'image). */
export function AiPill() {
  return (
    <View style={styles.pillPlace} pointerEvents="none">
      <CabinPill label={tryonText.post.aiImage} style={styles.pill} />
    </View>
  );
}

/** Les images d'une publication : une seule, sa mention dessus ; deux ou trois côte à côte, la mention dessous
 * (AiLine). Rien ne se touche ici : la carte qui les porte s'en charge (components/post-card.tsx). */
export function TryonPictures({ photos, recyclingKey }: { photos: readonly PostPhoto[]; recyclingKey: string }) {
  const [only] = photos;
  if (photos.length === 1 && only)
    return (
      <View>
        <PostedPhoto photo={only} recyclingKey={recyclingKey} corners={styles.corners} />
        <AiPill />
        <PhotoEdge corner={radius.photo} />
      </View>
    );
  return (
    <View style={styles.row}>
      {photos.map((photo, index) => (
        <TryonFrame key={`${index}-${photoKey(photo.url)}`} style={[styles.tile, index === 0 ? styles.tileFirst : null, index === photos.length - 1 ? styles.tileLast : null]}>
          <SpotImage hdUri={photo.url} fallbackUri={photo.thumbUrl} style={StyleSheet.absoluteFill} fit="cover" position="top" recyclingKey={`${recyclingKey}-${index}`} ground />
        </TryonFrame>
      ))}
    </View>
  );
}

/** Sous plusieurs images : trop petites pour porter la mention chacune (VoiceOver l'entend avec leur nom). */
export function AiLine() {
  return (
    <Text style={styles.line} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {tryonText.post.aiImages}
    </Text>
  );
}

/** Le nom d'une publication dans une grille : sa légende, et « Image générée par IA » pour un essai. */
export function gridPostLabel(post: Post, untitled: string): string {
  const label = post.caption ?? untitled;
  return post.tryon ? `${label}, ${tryonText.post.aiImage}` : label;
}

/** La case d'une grille (profil, enregistrées) : la même image, et « IA » dans le coin libre. */
export function TryonThumb({ post }: { post: Post }) {
  const [photo] = photosOf(post);
  if (!photo) return null;
  return (
    <>
      <TryonFrame style={StyleSheet.absoluteFill}>
        <SpotImage size="small" hdUri={photo.url} fallbackUri={photo.thumbUrl} style={StyleSheet.absoluteFill} fit="cover" position="top" recyclingKey={post.id} />
      </TryonFrame>
      <View style={styles.mark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="marque-ia">
        <Text style={styles.markText} maxFontSizeMultiplier={1.4}>
          {tryonText.post.aiShort}
        </Text>
      </View>
    </>
  );
}

const styles = themedStyles(() => ({
  frame: { overflow: "hidden", backgroundColor: color.plinthe },
  taller: { position: "absolute", top: 0, left: 0, right: 0, height: `${100 / (1 - TRYON_BAND_OUT)}%` },
  single: { width: "100%", aspectRatio: TRYON_PHOTO_RATIO },
  corners: { borderRadius: radius.photo, borderCurve: "continuous" },
  // Très grand texte sur une petite image : la mention passe sur deux lignes, jamais coupée, ses coins hors des mots.
  pillPlace: { position: "absolute", left: space.sm, right: space.sm, bottom: space.sm, flexDirection: "row" },
  pill: { position: "relative", flexShrink: 1, borderRadius: radius.tile },
  // Trois personnes en pied, côte à côte : les coins du dehors sont ceux d'une photo, ceux du dedans à peine arrondis.
  row: { width: "100%", aspectRatio: 4 / 3, flexDirection: "row", gap: 6 },
  tile: { flex: 1, borderRadius: radius.vignette, borderCurve: "continuous" },
  tileFirst: { borderTopLeftRadius: radius.photo, borderBottomLeftRadius: radius.photo },
  tileLast: { borderTopRightRadius: radius.photo, borderBottomRightRadius: radius.photo },
  line: { marginTop: 6, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  mark: { position: "absolute", left: 6, bottom: 6, minHeight: 22, justifyContent: "center", paddingHorizontal: 7, borderRadius: radius.full, backgroundColor: color.voileImage },
  markText: { fontSize: font.label, lineHeight: lineHeight.label, fontWeight: weight.semibold, color: color.surImage },
}));
