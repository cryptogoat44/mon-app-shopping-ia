import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useRouter } from "expo-router";
import type { BlockedUser } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, fetchBlockedUsers, unblockUser } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import type { MenuAction } from "@/lib/native-menus";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { useToast } from "@/lib/toast-context";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { ActionContextMenu } from "@/components/action-menu";
import { AppRefreshControl } from "@/components/refresh-control";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { withBreakHints } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { SettingsGroup, SettingsLine } from "@/components/settings-rows";
import { rowWidth, textButtonMaxWidth } from "@/lib/cell-width";
import { MEMBER_NAME_MIN_WIDTH, MEMBER_ROW_GAP } from "@/lib/member-lists";

// Comptes bloqués (Réglages › Compte).
// Charte d'homogénéité (16 décembre 2026) : la barre des écrans poussés (R11) ; « Débloquer » est le bouton compact
// commun (R9, 44 pt sous le doigt), nommé avec le compte pour VoiceOver (R13 : « Débloquer Alice ») ; l'appui long
// sur une ligne propose aussi « Débloquer » (R4) ; un échec de chargement a « Réessayer », la liste vide est l'écran
// vide commun (R16) ; tirer pour rafraîchir (R24) ; 16 pt de marge (R19).
// Version 6 : une page des Réglages (fond à peine gris), les comptes dans un bloc blanc : photo, nom, @nom, bouton gris ;
// texte agrandi : le bouton passe sous le nom plutôt que de l'écraser.

function BlockedUserRow({ user, onUnblocked }: { user: BlockedUser; onUnblocked: (id: string) => void }) {
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  async function handleUnblock() {
    if (busy) return;
    setBusy(true);
    try {
      await unblockUser(user.id);
      onUnblocked(user.id);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.blockedUsers.unblockError);
    }
    // Plus de `finally` (le compilateur React ne sait pas le lire) ; l'erreur ne relance rien, rendu aux mêmes moments.
    setBusy(false);
  }

  const actions: MenuAction[] = [{ key: "unblock", label: t.blockedUsers.unblock, systemImage: "hand.raised", disabled: busy, onPress: () => void handleUnblock() }];
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case du menu d'appui long
  // d'iOS, calculée dès le premier rendu (lib/cell-width.ts) : la ligne, moins l'écart et une borne haute du bouton
  // « Débloquer » (sa largeur suit son texte) ; jamais plus large que la case, que SwiftUI élargit ensuite à sa place.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const personWidth = rowWidth(windowWidth, { beside: 2 * space.md + MEMBER_ROW_GAP + textButtonMaxWidth(t.blockedUsers.unblock, { fontSize: font.secondary, fontScale, padding: space.md }) });
  return (
    <SettingsLine>
      <View style={styles.row}>
        <View style={styles.person}>
          <ActionContextMenu actions={actions} width={personWidth}>
            {(menu) => (
              // Rien à ouvrir : la ligne ne porte que l'appui long (et ses actions pour VoiceOver).
              <Pressable {...menu} style={styles.personLine} accessibilityLabel={`${user.displayName}, @${user.username}`}>
                <Avatar uri={user.avatarUrl} userId={user.id} displayName={user.displayName} username={user.username} size={44} />
                <View style={styles.rowText}>
                  <Text style={styles.displayName}>{user.displayName}</Text>
                  <Text style={styles.username}>{withBreakHints(`@${user.username}`)}</Text>
                </View>
              </Pressable>
            )}
          </ActionContextMenu>
        </View>
        <Button
          variant="secondary"
          size="compact"
          ground="block"
          label={t.blockedUsers.unblock}
          accessibilityLabel={t.blockedUsers.unblockLabel(user.displayName)}
          onPress={handleUnblock}
          loading={busy}
          style={styles.unblock}
        />
      </View>
    </SettingsLine>
  );
}

export default function BlockedUsersScreen() {
  const router = useRouter();
  const [users, setUsers] = useState<BlockedUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { scrolled, scrollProps } = useScrolledUnder();

  const load = useCallback(
    (): Promise<RefreshOutcome> =>
      fetchBlockedUsers()
        .then((data) => {
          setUsers(data);
          setError(null);
          return "done" as const;
        })
        .catch((e) => {
          setError(loadErrorMessage(e, t.blockedUsers.loadError));
          return "failed" as const;
        }),
    []
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  function handleUnblocked(id: string) {
    setUsers((prev) => (prev ? prev.filter((u) => u.id !== id) : prev));
  }

  const isEmpty = !error && users?.length === 0;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} title={t.blockedUsers.title} scrolled={scrolled} ground="groups" />

      <ScrollView contentContainerStyle={styles.content} refreshControl={<AppRefreshControl onRefresh={load} />} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {users === null && !error ? (
          // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
          <View {...loadingAccessibility()} style={styles.loading}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.row}>
                <Skeleton style={styles.avatar} />
                <View style={[styles.rowText, styles.skeletonText]}>
                  <Skeleton style={{ width: "50%", height: 13 }} />
                  <Skeleton style={{ width: "30%", height: 11 }} />
                </View>
              </View>
            ))}
          </View>
        ) : error && users === null ? (
          <LoadFailure message={error} onRetry={() => void load()} />
        ) : isEmpty ? (
          <EmptyState titleFont="system" title={t.blockedUsers.empty} message={t.blockedUsers.emptyBody} />
        ) : (
          <SettingsGroup first>
            {users?.map((user) => (
              <BlockedUserRow key={user.id} user={user} onUnblocked={handleUnblocked} />
            ))}
          </SettingsGroup>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.fondGroupes },
  content: { paddingHorizontal: space.page, paddingTop: space.xs, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: MEMBER_ROW_GAP, paddingHorizontal: space.md, paddingVertical: space.sm },
  person: { flex: 1, minWidth: MEMBER_NAME_MIN_WIDTH },
  personLine: { flexDirection: "row", alignItems: "center", gap: space.sm + space.xs, minHeight: size.touchTarget },
  unblock: { marginLeft: "auto" },
  avatar: { width: 44, height: 44, borderRadius: radius.full },
  skeletonText: { gap: space.xs },
  loading: { marginTop: space.cell, backgroundColor: color.surface, borderRadius: radius.photo, borderCurve: "continuous" },
  rowText: { flex: 1 },
  displayName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  username: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
