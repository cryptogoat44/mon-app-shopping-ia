import { useEffect, useMemo } from "react";
import { Platform, Pressable, Text } from "react-native";
import type { CollectionSummary } from "@monapp/shared-types";
import { color, font, radius, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { collectionState } from "@/lib/collections";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, useSheetContent } from "@/components/sheet";

// Retours du build 2 (Envies compactes) : « … » au bout des puces, pour la
// collection choisie. Ce qui était sous les puces y passe : qui la voit
// (textes inchangés), ses publications enregistrées (seulement quand le
// serveur les connaît) et « Gérer ». Jamais deux fenêtres à la fois : la
// suite (« Gérer » ouvre une autre feuille) attend que celle-ci soit fermée
// (lib/after-sheet-close.ts).
// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
// feuille qui monte, glisser vers le bas pour fermer ; la suite part quand elle a fini de descendre (onDismiss), et elle
// garde la collection affichée pendant qu'elle redescend.
export function CollectionOptionsSheet({
  collection: opened,
  visible,
  savedPosts,
  onClose,
  onPosts,
  onManage,
}: {
  collection: CollectionSummary | null;
  visible: boolean;
  /** Le serveur connaît les publications enregistrées (migration 0048). */
  savedPosts: boolean;
  onClose: () => void;
  onPosts: (collection: CollectionSummary) => void;
  onManage: (collection: CollectionSummary) => void;
}) {
  const afterClose = useMemo(() => afterSheetClose(Platform.OS === "web"), []);
  // La collection reste affichée pendant que la feuille redescend.
  const collection = useSheetContent(opened);
  useEffect(() => () => afterClose.cancel(), [afterClose]);

  function then(run: () => void) {
    onClose();
    afterClose.schedule(run);
  }

  return (
    <Sheet visible={visible && opened !== null} onClose={onClose} onDismiss={() => afterClose.flush()} style={styles.sheet}>
      {collection ? (
        <>
          <Text style={styles.title} accessibilityRole="header" numberOfLines={2}>
            {collection.name}
          </Text>
          <Text style={styles.body}>{collectionState(collection)}</Text>
          {/* Les publications enregistrées rangées dans cette collection (vous seul les voyez). */}
          {savedPosts ? (
            <Pressable
              style={styles.button}
              onPress={() => then(() => onPosts(collection))}
              accessibilityRole="link"
              accessibilityLabel={t.savedPosts.collectionTabLabel(collection.name)}
              testID="publications-de-la-collection"
            >
              <Text style={styles.buttonLabel}>{t.collections.ownOptionsPosts}</Text>
            </Pressable>
          ) : null}
          <Pressable
            style={styles.button}
            onPress={() => then(() => onManage(collection))}
            accessibilityRole="button"
            accessibilityLabel={t.collections.manageLabel(collection.name)}
            testID="gerer-collection"
          >
            <Text style={styles.buttonLabel}>{t.collections.manage}</Text>
          </Pressable>
          <Pressable style={styles.button} onPress={onClose} accessibilityRole="button">
            <Text style={styles.buttonLabel}>{t.common.close}</Text>
          </Pressable>
        </>
      ) : null}
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { paddingHorizontal: space.lg, paddingBottom: space.xl, gap: space.sm },
  title: { fontSize: font.body, fontWeight: "600", color: color.encre },
  body: { fontSize: font.secondary, color: color.acier, lineHeight: 20 },
  button: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: color.filet, alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  buttonLabel: { fontSize: font.secondary, fontWeight: "600", color: color.encre, textAlign: "center" },
}));
