import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { color, font, radius, size, weight } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { messagesEntry } from "@/lib/conversations";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { MessagesIcon } from "@/components/message-icons";
import { themedStyles } from "@/theme/themed-styles";

// Croquis 21 « Messages en haut à droite » (validé par le fondateur le 15
// décembre 2026, « comme Instagram ») : l'entrée des messages n'est plus une
// ligne de l'onglet Activité, qui ne garde que les notifications ; c'est une
// icône en haut à droite du Fil et du Spotter, avec le nombre de
// conversations non lues. La toucher ouvre la liste des conversations, comme
// l'ancienne ligne. Cachée tant que la messagerie n'est pas disponible sur le
// serveur (messagesEntry). Le compteur vient du même état partagé que tous
// les écrans (relu à chaque changement d'écran par la barre du bas).
// VoiceOver : « Messages, 3 non lus » (le chiffre de la pastille, dessin
// fixe comme une icône, est dans le libellé).

/** L'icône dessinée dans le rond de 44 points : son bord rejoint celui du contenu de l'écran, comme une icône de
 * barre de l'iPhone (la zone de toucher dépasse dans la marge). */
const ICON_SIZE = 25;
const OPTICAL_EDGE = -(size.touchTarget - ICON_SIZE) / 2;

export function MessagesButton({ testID }: { testID: string }) {
  const router = useRouter();
  const entry = messagesEntry(useMessagesStatus());
  if (!entry) return null;
  return (
    <Pressable
      onPress={() => router.push("/messages")}
      style={({ pressed }) => [styles.button, pressed ? pressedStyle : null]}
      accessibilityRole="button"
      accessibilityLabel={entry.label}
      // L'icône et sa pastille ne grandissent pas avec le texte : l'appui long montre « Messages, 3 non lus » en grand,
      // comme la barre du bas (analyse VoiceOver du 16 décembre 2026).
      accessibilityLargeContentTitle={entry.label}
      accessibilityShowsLargeContentViewer
      testID={testID}
    >
      <MessagesIcon size={ICON_SIZE} tint={color.encre} />
      {entry.badge ? (
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText} allowFontScaling={false} numberOfLines={1}>
            {entry.badge}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  button: {
    width: size.touchTarget,
    height: size.touchTarget,
    marginRight: OPTICAL_EDGE,
    alignItems: "center",
    justifyContent: "center",
  },
  // La pastille du croquis, en haut à droite de la bulle : l'accent de l'app (comme le point des onglets), le chiffre
  // en blanc, cerclée du fond de l'écran pour se détacher du trait de l'icône, dans les deux thèmes.
  badge: {
    position: "absolute",
    top: 3,
    right: 1,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 3,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: color.porcelaine,
    backgroundColor: color.vert,
    alignItems: "center",
    justifyContent: "center",
  },
  // Charte (R21) : le petit libellé de 12 pt (croquis 21 : 11, en gras), en demi-gras (les trois graisses des jetons) ; une
  // hauteur de ligne de 16, celle du rond (20 moins son cerclage) : la pastille ne grandit pas avec le texte.
  badgeText: { fontSize: font.label, lineHeight: 16, fontWeight: weight.semibold, color: color.blanc },
}));
