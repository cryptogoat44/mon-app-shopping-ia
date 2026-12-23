import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { PostAuthor } from "@monapp/shared-types";
import { ApiError, removePeopleTag } from "@/lib/api";
import { confirmDestructive } from "@/lib/confirm";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { useToast } from "@/lib/toast-context";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRows } from "@/components/sheet";

// Personnes identifiées sur une publication (lot « vie sociale », migration
// 0047). Le serveur ne donne que celles que ce lecteur peut voir (ni compte
// en blocage, ni suspendu, ni compte privé qu'il ne suit pas). Chaque ligne
// ouvre le profil ; la sienne propose « Retirer mon identification » (le
// serveur le permet toujours, même sans voir la publication).
// Charte d'homogénéité (16 décembre 2026) : la feuille type du croquis 27 (titre centré, lignes de 56 pt séparées par
// un filet, aucun bouton « Fermer ») ; retirer son identification ne revient jamais : l'alerte au centre d'abord (R3).

interface TaggedPeopleSheetProps {
  postId: string;
  people: PostAuthor[];
  visible: boolean;
  viewerId: string | null;
  onClose: () => void;
  /** Son identification est retirée : sa ligne quitte la liste. */
  onRemoved: (userId: string) => void;
}

export function TaggedPeopleSheet({ postId, people, visible, viewerId, onClose, onRemoved }: TaggedPeopleSheetProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  async function removeMine() {
    if (!viewerId || busy) return;
    setBusy(true);
    try {
      await removePeopleTag(postId, viewerId);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.carousel.tagRemoved);
      onRemoved(viewerId);
      onClose();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.carousel.tagRemoveError);
    } finally {
      setBusy(false);
    }
  }

  /** « Retirer mon identification » : la question au centre ; seul « Retirer » retire. */
  function askRemoveMine() {
    confirmDestructive({
      title: t.carousel.removeMyTagConfirm,
      message: t.carousel.removeMyTagLine,
      confirmLabel: t.carousel.removeMyTagCta,
      onConfirm: () => void removeMine(),
    });
  }

  function openProfile(person: PostAuthor) {
    onClose();
    router.push({ pathname: "/profil", params: { id: person.id } });
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={t.carousel.peopleTitle} style={styles.sheet}>
      <ScrollView style={styles.list} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        <SheetRows>
          {people.map((person) => (
            <View key={person.id} style={styles.row}>
              <Pressable style={withPressed(styles.person)} onPress={() => openProfile(person)} accessibilityRole="link" accessibilityLabel={t.common.viewProfile(person.displayName)}>
                <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={40} />
                <View style={styles.names}>
                  <Text style={styles.displayName} numberOfLines={1}>
                    {person.displayName}
                  </Text>
                  <Text style={styles.username} numberOfLines={1}>
                    @{person.username}
                  </Text>
                </View>
              </Pressable>
              {person.id === viewerId ? (
                <Button variant="destructive" size="compact" label={t.carousel.removeMyTag} onPress={askRemoveMine} loading={busy} testID="retirer-mon-identification" />
              ) : null}
            </View>
          ))}
        </SheetRows>
      </ScrollView>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { paddingBottom: space.md, maxHeight: "70%" },
  list: { flexGrow: 0 },
  // Une ligne du croquis 27 : 56 pt au moins, 20 pt de marge.
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: size.sheetRow, paddingHorizontal: space.page },
  person: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm + space.xs, minHeight: size.touchTarget },
  names: { flexShrink: 1 },
  displayName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  username: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
