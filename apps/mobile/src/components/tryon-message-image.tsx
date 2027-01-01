import { useContext } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { LiftedPhoto } from "@/lib/lifted-photo";
import { useTryonMessageImage } from "@/lib/use-tryon-message-image";
import { ImageUnavailable } from "@/components/image-unavailable";
import { PhotoEdge } from "@/components/photo-edge";
import { duration, MESSAGE_HOLD_MS } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, radius } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

/** L'image d'un essai envoyé à un ami (« Avis »), entière : sa bande « Image générée par IA » n'est jamais rognée. Elle n'a
 * pas d'adresse : lue avec la connexion du membre, en mémoire (`cachePolicy="memory"`). Pas lue : un toucher la redemande. */
export function TryonMessageImage({ messageId, width, height, moderation = false, onLongPress }: { messageId: string; width: number; height: number; moderation?: boolean; onLongPress?: () => void }) {
  const { image, failed, retry } = useTryonMessageImage(messageId, moderation);
  const onLifted = useContext(LiftedPhoto);
  return (
    <View style={[styles.photo, { width, height }]}>
      {image ? (
        <Image
          source={{ uri: image }}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          cachePolicy="memory"
          transition={onLifted ? 0 : duration.quick}
          onLoad={() => onLifted?.()}
          accessible
          accessibilityLabel={tryonText.message.imageLabel}
          testID="image-essai-envoye"
        />
      ) : failed ? (
        <Pressable onPress={retry} onLongPress={onLongPress} delayLongPress={MESSAGE_HOLD_MS} style={withPressed(StyleSheet.absoluteFill)} accessibilityRole="button" accessibilityLabel={`${t.common.imageUnavailable}. ${t.common.retry}`} testID="relire-essai-envoye">
          <ImageUnavailable variant="tile" accessible={false} />
        </Pressable>
      ) : null}
      <PhotoEdge corner={radius.bubble} />
    </View>
  );
}

const styles = themedStyles(() => ({
  photo: { borderRadius: radius.bubble, borderCurve: "continuous", overflow: "hidden", backgroundColor: color.plinthe },
}));
