import { Pressable, Text, View, useWindowDimensions } from "react-native";
import type { ConversationSummary } from "@monapp/shared-types";
import { NoticeDot } from "@/components/notice-fill";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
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

/** La photo, et l'écart qui la suit (version 6 : 56 points, plus de filet entre deux lignes : le vide les sépare). */
export const CONVERSATION_AVATAR = 56;
export const CONVERSATION_ROW_PADDING = space.sm;
/** Très grand texte : l'heure grandit moins que le nom, qui garde la place. */
const TIME_MAX_SCALE = 1.6;

// Une conversation dans la liste des messages (lot messages) : l'autre
// membre, le dernier message, sa date et une pastille quand il n'est pas lu.
// Build 11 (croquis « Conversations » validé par le fondateur le 14 décembre
// 2026) : l'heure du dernier message comme le croquis (« 14 h 32 », « Hier »,
// « lun. » ; lib/message-thread.ts). Version 6 : des lignes sans filet ; non
// lu, le nom et l'aperçu en demi-gras, avec le point.
// Charte d'homogénéité (R4, 16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne
// veux que tu rates aucun endroit ») : avec `actions`, l'appui long ouvre le menu d'iOS de la ligne (la ligne se
// soulève : « Voir le profil », « Signaler › », « Bloquer » en rouge, les actions du « ••• » de la conversation) ;
// VoiceOver les trouve sur la ligne (balayer vers le haut ou le bas) ; le site, la feuille commune des menus.
export function ConversationRow({
  summary,
  onPress,
  onPressIn,
  label,
  actions,
  choice = false,
}: {
  summary: ConversationSummary;
  onPress: () => void;
  /** Le doigt se pose : la conversation se lit déjà (lib/prepared-messages.ts). */
  onPressIn?: () => void;
  label?: string;
  /** Version 6 : la ligne d'un choix (« Envoyer dans… », « Nouveau message ») : on choisit une personne, son nom en
   * demi-gras et l'aperçu en gris ; ni gras, ni point pour un message non lu. */
  choice?: boolean;
  /** Les actions de l'appui long (facultatives : sans elles, la ligne se touche seulement). */
  actions?: readonly MenuAction[];
}) {
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : dans le menu d'appui long d'iOS, la largeur de
  // la ligne est calculée (la fenêtre, 480 pt au plus, les marges de 16 pt de la liste : lib/cell-width.ts), jamais
  // mesurée, et donnée dès le premier rendu ; le texte reçoit sa largeur maximale (la ligne moins la photo et son
  // écart) : un nom ou un message longs se coupent, l'heure et la pastille restent.
  const { width: windowWidth } = useWindowDimensions();
  if (!actions || actions.length === 0) return <RowContent summary={summary} onPress={onPress} onPressIn={onPressIn} label={label} choice={choice} />;
  const width = rowWidth(windowWidth);
  return (
    <View>
      <ActionContextMenu actions={actions} width={width}>
        {(menu) => <RowContent summary={summary} onPress={onPress} onPressIn={onPressIn} label={label} menu={menu} textMaxWidth={width - CONVERSATION_AVATAR - space.cell} />}
      </ActionContextMenu>
    </View>
  );
}

function RowContent({
  summary,
  onPress,
  onPressIn,
  label,
  menu,
  textMaxWidth,
  choice = false,
}: {
  summary: ConversationSummary;
  onPress: () => void;
  onPressIn?: () => void;
  label?: string;
  menu?: ContextMenuTriggerProps;
  /** Dans le menu d'appui long d'iOS : la largeur maximale calculée du texte (point 41). */
  textMaxWidth?: number;
  choice?: boolean;
}) {
  const preview = conversationPreview(summary);
  // L'aperçu que l'app écrit elle-même tient toujours sur sa ligne ; VoiceOver lit la phrase entière.
  const shownPreview = preview === t.messages.previewInvitationSent ? t.messages.previewInvitationShort : preview;
  const unread = summary.unread && !choice;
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
      <Avatar uri={summary.other.avatarUrl} userId={summary.other.id} displayName={summary.other.displayName} username={summary.other.username} size={CONVERSATION_AVATAR} />
      <View style={[styles.text, textMaxWidth === undefined ? null : { maxWidth: textMaxWidth }]}>
        <View style={styles.topLine}>
          <Text style={[styles.name, unread || choice ? styles.nameUnread : null]} numberOfLines={1}>
            {summary.other.displayName}
          </Text>
          <Text style={styles.time} maxFontSizeMultiplier={TIME_MAX_SCALE}>{conversationTime(summary.lastMessageAt, getActiveLocale(), today)}</Text>
        </View>
        <View style={styles.bottomLine}>
          <Text style={[styles.preview, unread ? styles.previewUnread : null]} numberOfLines={1}>
            {shownPreview}
          </Text>
          {unread ? <NoticeDot /> : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  // Le fond de l'écran sous la ligne : soulevée par l'appui long (iPhone), elle reste lisible.
  row: { flexDirection: "row", alignItems: "center", gap: space.cell, paddingVertical: CONVERSATION_ROW_PADDING, minHeight: CONVERSATION_AVATAR + 2 * CONVERSATION_ROW_PADDING, backgroundColor: color.porcelaine },
  text: { flex: 1, minWidth: 0, gap: 2 },
  topLine: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  bottomLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { flex: 1, fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
  // Non lu (version 6) : le nom ET l'aperçu en demi-gras, avec le point (jamais la couleur seule, R22).
  nameUnread: { fontWeight: weight.semibold },
  time: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  preview: { flex: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  previewUnread: { fontWeight: weight.semibold, color: color.encre },
}));
