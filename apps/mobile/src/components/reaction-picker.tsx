import { useEffect, useMemo, useRef } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { MESSAGE_REACTION_EMOJI_GROUPS, reactionOfEmoji, type MessageReaction } from "@monapp/shared-types";
import { t } from "@/i18n";
import { Sheet, type SheetHandle } from "@/components/sheet";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { reactionActionLabel } from "@/lib/conversations";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le petit « + » des réactions (retour du fondateur sur le build 15 : « choisir d'autres smileys comme sur Instagram […]
// avec le petit (+) » ; croquis validé le 28 décembre 2026). Les émojis sont ceux du téléphone (du texte) : aucune image,
// aucune bibliothèque. La liste est partagée avec le serveur, qui refuse tout le reste (packages/shared-types).
// Ouverte par-dessus le menu d'un message, dans sa fenêtre : la feuille descend et sa fenêtre part d'abord, le menu ensuite
// (`onPick`) ; deux fenêtres fermées ensemble laissent la première à l'écran, sur l'iPhone.

const COLUMNS = 7;

/** Des rangées de sept ; la dernière garde ses places vides (les émojis restent alignés). */
function rowsOf(emojis: readonly string[]): (string | null)[][] {
  const rows: (string | null)[][] = [];
  for (let start = 0; start < emojis.length; start += COLUMNS) rows.push(Array.from({ length: COLUMNS }, (_, index) => emojis[start + index] ?? null));
  return rows;
}

export function ReactionPicker({ visible, mine, onClose, onPick }: { visible: boolean; mine: MessageReaction | null; onClose: () => void; onPick: (reaction: MessageReaction) => void }) {
  const sheet = useRef<SheetHandle>(null);
  const after = useMemo(() => afterSheetClose(Platform.OS === "web"), []);
  useEffect(() => () => after.cancel(), [after]);

  function pick(reaction: MessageReaction) {
    sheet.current?.close(() => {
      after.schedule(() => onPick(reaction));
      onClose();
    });
  }

  return (
    <Sheet ref={sheet} visible={visible} onClose={onClose} onDismiss={after.flush} title={t.messageActions.pickTitle} style={styles.sheet} testID="feuille-emojis">
      <EmojiGrid mine={mine} onPick={pick} />
    </Sheet>
  );
}

function EmojiGrid({ mine, onPick }: { mine: MessageReaction | null; onPick: (reaction: MessageReaction) => void }) {
  return (
    <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.body}>
      {MESSAGE_REACTION_EMOJI_GROUPS.map(({ group, emojis }) => (
        <View key={group}>
          <Text style={styles.group} accessibilityRole="header">
            {t.messageActions.pickGroups[group]}
          </Text>
          {rowsOf(emojis).map((row) => (
            <View key={row[0]} style={styles.row}>
              {row.map((emoji, index) => {
                const reaction = emoji ? reactionOfEmoji(emoji) : null;
                if (!emoji || !reaction) return <View key={index} style={styles.cell} />;
                return (
                  <Pressable
                    key={emoji}
                    onPress={() => onPick(reaction)}
                    style={withPressed(styles.cell)}
                    accessibilityRole="button"
                    accessibilityLabel={reactionActionLabel(reaction, mine)}
                    accessibilityState={{ selected: reaction === mine }}
                    testID={`emoji-${emoji}`}
                  >
                    <View style={[styles.disc, reaction === mine ? styles.chosen : null]}>
                      {/* Un dessin, comme une icône : sa taille ne suit pas le texte agrandi. */}
                      <Text style={styles.glyph} allowFontScaling={false}>
                        {emoji}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = themedStyles(() => ({
  sheet: { height: "58%" },
  scroll: { flex: 1 },
  body: { paddingHorizontal: space.sm, paddingBottom: space.lg },
  group: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, paddingHorizontal: space.sm, marginTop: space.sm, marginBottom: space.xs },
  row: { flexDirection: "row" },
  cell: { flex: 1, height: size.touchTarget + space.xs, alignItems: "center", justifyContent: "center" },
  disc: { width: size.touchTarget, height: size.touchTarget, borderRadius: size.touchTarget / 2, alignItems: "center", justifyContent: "center" },
  // La vôtre, sur le même rond que dans la capsule.
  chosen: { backgroundColor: color.filet },
  glyph: { fontSize: 30, lineHeight: 38 },
}));
