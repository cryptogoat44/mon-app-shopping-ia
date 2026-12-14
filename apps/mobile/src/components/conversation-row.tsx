import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ConversationSummary } from "@monapp/shared-types";
import { color, font, radius, space } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { conversationTime } from "@/lib/message-thread";
import { conversationPreview } from "@/lib/conversations";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";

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
export function ConversationRow({
  summary,
  onPress,
  label,
  separator = false,
}: {
  summary: ConversationSummary;
  onPress: () => void;
  label?: string;
  separator?: boolean;
}) {
  const preview = conversationPreview(summary);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
      accessibilityRole="button"
      accessibilityLabel={label ?? t.messages.rowLabel(summary.other.displayName, preview, summary.unread)}
      testID={`conversation-${summary.id}`}
    >
      <Avatar uri={summary.other.avatarUrl} userId={summary.other.id} displayName={summary.other.displayName} username={summary.other.username} size={AVATAR_SIZE} />
      <View style={styles.text}>
        <View style={styles.topLine}>
          <Text style={[styles.name, summary.unread ? styles.nameUnread : null]} numberOfLines={1}>
            {summary.other.displayName}
          </Text>
          <Text style={styles.time}>{conversationTime(summary.lastMessageAt, getActiveLocale())}</Text>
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
  row: { flexDirection: "row", alignItems: "center", gap: AVATAR_GAP, paddingVertical: space.sm + 4, minHeight: 76 },
  rowPressed: { opacity: 0.6 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  topLine: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  bottomLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { flex: 1, fontSize: font.body, fontWeight: "500", color: color.encre },
  nameUnread: { fontWeight: "700" },
  time: { fontSize: font.caption, color: color.acier },
  preview: { flex: 1, fontSize: font.secondary, color: color.acier },
  previewUnread: { color: color.encre },
  dot: { width: 9, height: 9, borderRadius: radius.full, backgroundColor: color.vert },
  separator: { position: "absolute", left: AVATAR_SIZE + AVATAR_GAP, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet },
}));
