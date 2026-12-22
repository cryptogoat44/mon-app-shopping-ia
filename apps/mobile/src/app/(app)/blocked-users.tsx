import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import type { BlockedUser } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, fetchBlockedUsers, unblockUser } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import type { MenuAction } from "@/lib/native-menus";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { useToast } from "@/lib/toast-context";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { ActionContextMenu } from "@/components/action-menu";
import { AppRefreshControl } from "@/components/refresh-control";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { rowWidth, textButtonMaxWidth } from "@/lib/cell-width";

// Comptes bloqués (Réglages › Compte).
// Charte d'homogénéité (16 décembre 2026) : la barre des écrans poussés (R11) ; « Débloquer » est le bouton compact
// commun (R9, 44 pt sous le doigt), nommé avec le compte pour VoiceOver (R13 : « Débloquer Alice ») ; l'appui long
// sur une ligne propose aussi « Débloquer » (R4) ; un échec de chargement a « Réessayer », la liste vide est l'écran
// vide commun (R16) ; tirer pour rafraîchir (R24) ; 20 pt de marge (R19).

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
    } finally {
      setBusy(false);
    }
  }

  const actions: MenuAction[] = [{ key: "unblock", label: t.blockedUsers.unblock, systemImage: "hand.raised", disabled: busy, onPress: () => void handleUnblock() }];
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case du menu d'appui long
  // d'iOS, calculée dès le premier rendu (lib/cell-width.ts) : la ligne, moins l'écart et une borne haute du bouton
  // « Débloquer » (sa largeur suit son texte) ; jamais plus large que la case, que SwiftUI élargit ensuite à sa place.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const personWidth = rowWidth(windowWidth, { beside: space.sm + space.xs + textButtonMaxWidth(t.blockedUsers.unblock, { fontSize: font.secondary, fontScale, padding: space.md }) });
  return (
    <View style={styles.row}>
      <View style={styles.person}>
        <ActionContextMenu actions={actions} width={personWidth}>
          {(menu) => (
            // Rien à ouvrir : la ligne ne porte que l'appui long (et ses actions pour VoiceOver).
            <Pressable {...menu} style={styles.personLine} accessibilityLabel={`${user.displayName}, @${user.username}`}>
              <Avatar uri={user.avatarUrl} userId={user.id} displayName={user.displayName} username={user.username} size={44} />
              <View style={styles.rowText}>
                <Text style={styles.displayName}>{user.displayName}</Text>
                <Text style={styles.username}>@{user.username}</Text>
              </View>
            </Pressable>
          )}
        </ActionContextMenu>
      </View>
      <Button
        variant="secondary"
        size="compact"
        label={t.blockedUsers.unblock}
        accessibilityLabel={t.blockedUsers.unblockLabel(user.displayName)}
        onPress={handleUnblock}
        loading={busy}
      />
    </View>
  );
}

export default function BlockedUsersScreen() {
  const router = useRouter();
  const [users, setUsers] = useState<BlockedUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { scrolled, scrollProps } = useScrolledUnder();

  const load = useCallback(
    () =>
      fetchBlockedUsers()
        .then((data) => {
          setUsers(data);
          setError(null);
        })
        .catch((e) => setError(loadErrorMessage(e, t.blockedUsers.loadError))),
    []
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  async function handleRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function handleUnblocked(id: string) {
    setUsers((prev) => (prev ? prev.filter((u) => u.id !== id) : prev));
  }

  const isEmpty = !error && users?.length === 0;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} title={t.blockedUsers.title} scrolled={scrolled} />

      <ScrollView contentContainerStyle={styles.content} refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={() => void handleRefresh()} />} {...scrollProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {users === null && !error ? (
          // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
          <View {...loadingAccessibility()}>
            {[0, 1].map((i) => (
              <View key={i} style={styles.row}>
                <Skeleton style={styles.avatar} />
                <View style={styles.rowText}>
                  <Skeleton style={{ width: "50%", height: 13 }} />
                </View>
              </View>
            ))}
          </View>
        ) : error && users === null ? (
          <LoadFailure message={error} onRetry={() => void load()} />
        ) : isEmpty ? (
          <EmptyState title={t.blockedUsers.empty} message={t.blockedUsers.emptyBody} />
        ) : (
          users?.map((user) => <BlockedUserRow key={user.id} user={user} onUnblocked={handleUnblocked} />)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm + space.xs,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.filet,
  },
  person: { flex: 1 },
  personLine: { flexDirection: "row", alignItems: "center", gap: space.sm + space.xs, minHeight: size.touchTarget },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: color.plinthe,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  rowText: { flex: 1 },
  displayName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  username: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
}));
