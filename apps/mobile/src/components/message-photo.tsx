import { useContext } from "react";
import { View } from "react-native";
import { color, radius } from "@/theme/tokens";
import { frameInnerWidth } from "@/lib/cell-width";
import { LiftedPhoto } from "@/lib/lifted-photo";
import { ImageUnavailable } from "@/components/image-unavailable";
import { PhotoEdge } from "@/components/photo-edge";
import { SpotImage } from "@/components/spot-image";
import { AiPill, TryonFrame } from "@/components/tryon-photo";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : ce qu'on partage dans une conversation (une publication, une envie) n'a plus de boîte. Sa photo, 4:5, est
// posée sur la page, aux coins des bulles ; ses mots viennent dessous.

/** La part de la largeur que prend un message, au plus (une bulle comme un partage). */
export const MESSAGE_MAX_SHARE = 0.78;
/** La largeur d'une conversation sur un grand écran. */
export const THREAD_MAX_WIDTH = 640;
const CARD_MAX_WIDTH = 208;
/** L'image d'un essai (components/message-tryon-card.tsx) : un peu plus large, elle se juge de la tête aux pieds. */
export const MAX_TRYON_WIDTH = 236;
const PHOTO_RATIO = 4 / 5;

/** La largeur la plus grande d'un message, dans cette fenêtre. */
export function messageMaxWidth(windowWidth: number): number {
  return Math.floor(frameInnerWidth(windowWidth, { maxWidth: THREAD_MAX_WIDTH }) * MESSAGE_MAX_SHARE);
}

/** La largeur d'un partage : 208 (la photo, 208 sur 260, laisse voir la conversation autour d'elle), moins sur un petit
 * écran. */
export function messageCardWidth(windowWidth: number): number {
  return Math.min(CARD_MAX_WIDTH, messageMaxWidth(windowWidth));
}

/** La hauteur de sa photo : la pastille des réactions se pose à son coin. */
export function messagePhotoHeight(windowWidth: number): number {
  return messageCardWidth(windowWidth) / PHOTO_RATIO;
}

/** La photo d'un partage. `hdUri` : l'image nette, quand le serveur la donne (la vignette d'abord, puis elle). `tryon` : un
 * essai publié, dans le cadre du Fil, avec « Image générée par IA » (components/tryon-photo.tsx). */
export function MessagePhoto({ hdUri = null, uri, label, tryon = false }: { hdUri?: string | null; uri: string | null; label?: string; tryon?: boolean }) {
  // Au-dessus du menu, la copie : la même photo, d'un coup.
  const onLifted = useContext(LiftedPhoto);
  const arrival = onLifted ? { onImageSize: onLifted, onImageLoadedWithoutSize: onLifted, onImageFailed: onLifted } : { fadeIn: true };
  if (tryon && uri)
    return (
      <View style={styles.photo}>
        <TryonFrame style={styles.fill}>
          <SpotImage hdUri={hdUri} fallbackUri={uri} style={styles.fill} fit="cover" position="top" size="small" {...arrival} ground accessibilityLabel={label} />
        </TryonFrame>
        <AiPill />
        <PhotoEdge corner={radius.bubble} />
      </View>
    );
  return (
    <View style={styles.photo}>
      {uri ? <SpotImage hdUri={hdUri} fallbackUri={uri} style={styles.fill} fit="cover" size={hdUri ? "card" : "small"} {...arrival} ground accessibilityLabel={label} /> : <ImageUnavailable variant="thumb" />}
      <PhotoEdge corner={radius.bubble} />
    </View>
  );
}

const styles = themedStyles(() => ({
  photo: { width: "100%", aspectRatio: PHOTO_RATIO, borderRadius: radius.bubble, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
  fill: { width: "100%", height: "100%" },
}));
