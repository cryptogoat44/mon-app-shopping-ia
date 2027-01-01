import { Pressable, Text, View, useWindowDimensions } from "react-native";
import type { MessagePostCard as PostCard } from "@monapp/shared-types";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { MESSAGE_HOLD_MS } from "@/theme/motion";
import { t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { TEXT_SIGN, wordSafeMaxScale } from "@/lib/text-fit";
import { Avatar } from "@/components/avatar";
import { MessagePhoto, messageCardWidth } from "@/components/message-photo";
import { SignedText } from "@/components/text-signs";
import { themedStyles } from "@/theme/themed-styles";

// Publication envoyée dans un message (lot « messages, plus de confort »).
// Le serveur la relit pour vous à chaque affichage : si vous n'avez pas (ou
// plus) le droit de la voir, si elle a été supprimée ou masquée, ou si vous
// l'avez signalée, il ne transmet rien d'elle et la carte dit seulement
// « Publication indisponible ». Sinon (version 6, sans boîte) : sa photo,
// le petit visage de son auteur et « Publication de Camille D. › », le début
// de sa légende ; la toucher ouvre la publication.
// Build 11 (14 décembre 2026) : plus de « ••• » à côté des messages ; l'appui
// long sur la carte ouvre le menu des actions du message (`onLongPress`),
// comme sur le reste de la bulle (la carte, qui capte le doigt, le transmet).
/** Le visage de l'auteur, sur la ligne de son nom. */
const AUTHOR_FACE = 20;
const AUTHOR_GAP = 6;

export function MessagePostCard({ card, onOpen, onLongPress }: { card: PostCard; onOpen: (postId: string) => void; onLongPress?: () => void }) {
  const { width: windowWidth } = useWindowDimensions();
  // Très grand texte : aucun mot coupé dans la largeur de la photo (lib/text-fit.ts).
  const width = messageCardWidth(windowWidth);
  if (!card.available) {
    return (
      <View style={styles.unavailable} testID="carte-publication-indisponible">
        <Text style={styles.unavailableText}>{t.messageActions.postUnavailable}</Text>
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => onOpen(card.id)}
      onLongPress={onLongPress}
      delayLongPress={MESSAGE_HOLD_MS}
      // Elle ne pâlit pas sous le doigt (essai dans le simulateur, 1er janvier 2027) : un appui long la pâlissait, puis sa couleur
      // revenait d'un coup à l'ouverture du menu. Ce qui répond au doigt, c'est le message entier, qui se resserre, comme pour
      // une envie ou un texte.
      style={[styles.card, { width }]}
      testID="carte-publication"
      accessibilityRole="link"
      accessibilityLabel={card.tryon ? `${t.messageActions.openPost(card.author.displayName)}, ${tryonText.post.aiImage}` : t.messageActions.openPost(card.author.displayName)}
    >
      <MessagePhoto uri={card.thumbUrl} tryon={card.tryon} />
      <View style={styles.words}>
        <View style={styles.by}>
          <Avatar uri={card.author.avatarUrl} userId={card.author.id} displayName={card.author.displayName} username={card.author.username} size={AUTHOR_FACE} />
          <View style={styles.byText}>
            <SignedText
              text={t.messageActions.attachedPostBy(card.author.displayName)}
              sign="next"
              line={lineHeight.caption}
              style={styles.author}
              maxFontSizeMultiplier={wordSafeMaxScale(t.messageActions.attachedPostBy(card.author.displayName), font.caption, width - AUTHOR_FACE - AUTHOR_GAP - TEXT_SIGN.next - TEXT_SIGN.gap)}
            />
          </View>
        </View>
        {card.caption ? (
          <Text style={styles.caption} numberOfLines={2} maxFontSizeMultiplier={wordSafeMaxScale(card.caption, font.secondary, width)}>
            {card.caption}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  card: { gap: space.sm },
  words: { gap: 2 },
  by: { flexDirection: "row", alignItems: "flex-start", gap: AUTHOR_GAP },
  byText: { flex: 1, minWidth: 0, paddingTop: 1 },
  author: { fontSize: font.caption, lineHeight: lineHeight.caption, fontWeight: weight.semibold, color: color.encre },
  caption: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  // Rien à montrer : la bulle calme d'un message supprimé.
  unavailable: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.bubble, borderCurve: "continuous", backgroundColor: color.plinthe },
  unavailableText: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
}));
