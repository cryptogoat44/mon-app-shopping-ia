import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { t } from "@/i18n";
import { openExternalLink } from "@/components/external-link-sheet";
import { SettingsRow } from "@/components/settings-rows";
import { Sheet } from "@/components/sheet";
import { PHOTO_CREDITS, PHOTO_LICENSE_URL } from "@/lib/photo-credits";
import { pressedStyle } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Crédits photos » (Réglages, Documents) : les auteurs des photos de l'accueil, que leur licence demande de nommer
// (lib/photo-credits.ts). Une ligne par photo, la pièce puis son auteur ; la toucher ouvre la photo d'origine.
export function PhotoCreditsSetting() {
  const [open, setOpen] = useState(false);
  const text = t.photoCredits;
  return (
    <>
      <SettingsRow title={text.title} onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={text.title} style={styles.sheet}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} alwaysBounceVertical={false} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <Text style={styles.note}>{text.note}</Text>
          <Pressable accessibilityRole="link" onPress={() => openExternalLink(PHOTO_LICENSE_URL)} style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}>
            <Text style={styles.license}>{text.license}</Text>
          </Pressable>
          <View>
            {PHOTO_CREDITS.map(({ piece, author, url }) => (
              <Pressable
                key={piece}
                accessibilityRole="link"
                accessibilityLabel={text.photoBy(text.pieces[piece], author)}
                onPress={() => openExternalLink(url)}
                style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}
              >
                <Text style={styles.piece}>{text.pieces[piece]}</Text>
                <Text style={styles.author}>{author}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </Sheet>
    </>
  );
}

const styles = themedStyles(() => ({
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center", maxHeight: "85%" },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: space.page, paddingBottom: space.page },
  note: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  row: { minHeight: size.touchTarget, justifyContent: "center", paddingVertical: space.xs },
  license: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  piece: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  author: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
}));
