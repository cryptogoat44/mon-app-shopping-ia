import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import type { ConversationSummary } from "@monapp/shared-types";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { getActiveLocale, t } from "@/i18n";
import { conversationTime, conversationTimeSpoken } from "@/lib/message-thread";
import { useDayStart } from "@/lib/use-clock";
import { conversationPreview } from "@/lib/conversations";
import type { MenuAction } from "@/lib/native-menus";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { ActionContextMenu, type ContextMenuTriggerProps } from "@/components/action-menu";
import { rowWidth } from "@/lib/cell-width";

/** Taille de la photo (croquis « Conversations »), et l'écart qui la suit : le filet commence après eux. */
const AVATAR_SIZE = 52;
const AVATAR_GAP = 12;

// Une conversation dans la liste des messages (lot messages) : l'autre
// membre, le dernier message, sa date et une pastille quand il n'est pas lu.
// Build 11 (croquis « Conversations » validé par le fondateur le 14 décembre
// 2026) : une photo de 52 points, le nom en gras et une pastille quand ce
// n'est pas lu, l'heure du dernier message comme le croquis (« 14 h 32 »,
// « Hier », « lun. » ; lib/message-thread.ts), et un filet fin entre deux
// lignes, qui commence après la photo (`separator` : jamais sous la dernière).
// Charte d'homogénéité (R4, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne
// veux que tu rates aucun endroit ») : avec `actions`, l'appui long ouvre le menu d'iOS de la ligne (la ligne se
// soulève : « Voir le profil », « Signaler › », « Bloquer » en rouge, les actions du « ••• » de la conversation) ;
// VoiceOver les trouve sur la ligne (balayer vers le haut ou le bas) ; le site, la feuille commune des menus.
export function ConversationRow({
  summary,
  onPress,
  label,
  separator = false,
  actions,
}: {
  summary: ConversationSummary;
  onPress: () => void;
  label?: string;
  separator?: boolean;
  /** Les actions de l'appui long (facultatives : sans elles, la ligne se touche seulement). */
  actions?: readonly MenuAction[];
}) {
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : dans le menu d'appui long d'iOS, la largeur de
  // la ligne est calculée (la fenêtre, 480 pt au plus, les marges de 20 pt de la liste : lib/cell-width.ts), jamais
  // mesurée, et donnée dès le premier rendu ; le texte reçoit sa largeur maximale (la ligne moins la photo et son
  // écart) : un nom ou un message longs se coupent, l'heure et la pastille restent.
  const { width: windowWidth } = useWindowDimensions();
  if (!actions || actions.length === 0) return <RowContent summary={summary} onPress={onPress} label={label} separator={separator} />;
  const width = rowWidth(windowWidth);
  return (
    <View>
      <ActionContextMenu actions={actions} width={width}>
        {(menu) => <RowContent summary={summary} onPress={onPress} label={label} separator={separator} menu={menu} textMaxWidth={width - AVATAR_SIZE - AVATAR_GAP} />}
      </ActionContextMenu>
    </View>
  );
}

function RowContent({
  summary,
  onPress,
  label,
  separator,
  menu,
  textMaxWidth,
}: {
  summary: ConversationSummary;
  onPress: () => void;
  label?: string;
  separator: boolean;
  menu?: ContextMenuTriggerProps;
  /** Dans le menu d'appui long d'iOS : la largeur maximale calculée du texte (point 41). */
  textMaxWidth?: number;
}) {
  const preview = conversationPreview(summary);
  // Point 74 des retours du build 12 (au vrai passage de minuit, la liste gardait « 23 h 55 » au lieu de « Hier ») :
  // l'heure du dernier message dépend aussi du jour en cours. Sans lui, la ligne, gardée par le compilateur React tant
  // que la conversation ne change pas, ne le relisait jamais. Le jour de l'horloge commune (lib/use-clock.ts) prévient la
  // ligne à minuit, au retour sur l'écran et sur l'app ; elle ne se redessine que ce jour-là.
  const today = new Date(useDayStart());
  return (
    <Pressable
      {...listRowPress}
      onPress={onPress}
      {...menu}
      style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}
      accessibilityRole="button"
      // L'heure du dernier message aussi, en mots entiers (analyse VoiceOver du 16 décembre 2026).
      accessibilityLabel={label ?? [t.messages.rowLabel(summary.other.displayName, preview, summary.unread), conversationTimeSpoken(summary.lastMessageAt, getActiveLocale(), today)].filter(Boolean).join(". ")}
      testID={`conversation-${summary.id}`}
    >
      <Avatar uri={summary.other.avatarUrl} userId={summary.other.id} displayName={summary.other.displayName} username={summary.other.username} size={AVATAR_SIZE} />
      <View style={[styles.text, textMaxWidth === undefined ? null : { maxWidth: textMaxWidth }]}>
        <View style={styles.topLine}>
          <Text style={[styles.name, summary.unread ? styles.nameUnread : null]} numberOfLines={1}>
            {summary.other.displayName}
          </Text>
          <Text style={styles.time}>{conversationTime(summary.lastMessageAt, getActiveLocale(), today)}</Text>
        </View>
        <View style={styles.bottomLine}>
          <Text style={[styles.preview, summary.unread ? styles.previewUnread : null]} numberOfLines={1}>
            {preview}
          </Text>
          {summary.unread ? <View style={styles.dot} accessibilityElementsHidden importantForAccessibility="no" /> : null}
        </View>
      </View>
      {separator ? <View style={styles.separator} /> : null}
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  // Le fond de l'écran sous la ligne : soulevée par l'appui long (iPhone), elle reste lisible.
  row: { flexDirection: "row", alignItems: "center", gap: AVATAR_GAP, paddingVertical: space.sm + 4, minHeight: 76, backgroundColor: color.porcelaine },
  text: { flex: 1, minWidth: 0, gap: 2 },
  topLine: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  bottomLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { flex: 1, fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
  // Non lu (version 6) : le nom ET l'aperçu en demi-gras, avec le point (jamais la couleur seule, R22).
  nameUnread: { fontWeight: weight.semibold },
  time: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  preview: { flex: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  previewUnread: { fontWeight: weight.semibold, color: color.encre },
  dot: { width: 9, height: 9, borderRadius: radius.full, backgroundColor: color.point },
  separator: { position: "absolute", left: AVATAR_SIZE + AVATAR_GAP, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
}));
