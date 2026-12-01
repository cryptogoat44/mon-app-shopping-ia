import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Post, PrivacyLevel } from "@monapp/shared-types";
import { ApiError, deletePost, fetchPost, updatePostPin, updatePostPrivacy } from "@/lib/api";
import { pinActionOf, pinEntryShown } from "@/lib/profile-pins";
import { PinIcon } from "@/components/icons";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { color, font, radius, space } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { PostCard } from "@/components/post-card";
import { CommentsSection } from "@/components/comments-section";
import { ReportBlockMenu } from "@/components/report-block-menu";
import { ErrorMessage } from "@/components/error-message";
import { themedStyles } from "@/theme/themed-styles";

// Détail d'une publication (Lot Q, bloc 3, UX-03) : la sienne peut être
// supprimée (après confirmation) ; celle d'un autre se signale ou mène à
// son profil. Visible seulement si le serveur l'autorise (confidentialité,
// blocages) — sinon « n'est pas disponible ».
export default function PostDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const { showToast } = useToast();
  const [post, setPost] = useState<Post | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [commentCount, setCommentCount] = useState<number | null>(null);
  const [changingPrivacy, setChangingPrivacy] = useState(false);
  const [pinning, setPinning] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setState("loading");
    try {
      setPost(await fetchPost(id));
      setState("ready");
    } catch (e) {
      setState(e instanceof ApiError && e.status === 404 ? "not_found" : "error");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Le nombre de commentaires vient du serveur (réponses comprises, sans les
  // comptes bloqués), jamais de la longueur de la liste affichée : le fil ne
  // charge que les commentaires d'origine. Relu après chaque ajout ou retrait ;
  // en cas d'échec, le dernier nombre connu reste affiché.
  const refreshCommentCount = useCallback(async () => {
    if (!id) return;
    try {
      setCommentCount((await fetchPost(id)).commentCount);
    } catch {
      // Rien : le nombre déjà affiché reste.
    }
  }, [id]);

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace("/profile");
  }

  // Visibilité et épingle : une seule demande à la fois. Chaque réponse rend
  // la publication entière ou une partie ; deux demandes croisées pouvaient
  // remettre à l'écran l'ancienne visibilité (ou l'ancienne épingle) alors que
  // le serveur gardait la nouvelle.
  const ownerBusy = changingPrivacy || pinning;

  async function handlePrivacy(privacy: PrivacyLevel) {
    if (!post || post.privacy === privacy || ownerBusy) return;
    setChangingPrivacy(true);
    setError(null);
    try {
      const updated = await updatePostPrivacy(post.id, privacy);
      setPost(updated);
      showToast(t.postDetail.visibilityChanged(t.vaultLabels.privacy[privacy]));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.postDetail.visibilityError);
    } finally {
      setChangingPrivacy(false);
    }
  }

  // Épingler sur son profil (migration 0049) : la réponse du serveur fait
  // foi ; un refus (3 au plus) montre sa phrase. Seule la date de l'épingle
  // change, sur la publication telle qu'elle est À LA RÉPONSE.
  async function handlePin() {
    if (!post || ownerBusy) return;
    const action = pinActionOf(post);
    setPinning(true);
    setError(null);
    try {
      const { pinnedAt } = await updatePostPin(post.id, action === "pin");
      setPost((current) => (current ? { ...current, pinnedAt } : current));
      showToast(pinnedAt === null ? t.profilePins.unpinned : t.profilePins.pinned);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.profilePins.pinError);
    } finally {
      setPinning(false);
    }
  }

  async function handleDelete() {
    if (!post) return;
    setDeleting(true);
    setError(null);
    try {
      await deletePost(post.id);
      showToast(t.postDetail.deleted);
      goBack();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.postDetail.deleteError);
      setDeleting(false);
    }
  }

  const isMine = post !== null && post.author.id === session?.user.id;

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.nav}>
        <Pressable onPress={goBack} hitSlop={12} style={styles.navSide} accessibilityRole="button" accessibilityLabel={t.common.back}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.navTitle}>{t.postDetail.title}</Text>
        <View style={styles.navSide} />
      </View>

      {state !== "ready" || !post ? (
        <View style={styles.centered}>
          {state === "loading" ? (
            <ActivityIndicator color={color.encre} />
          ) : (
            <>
              <ErrorMessage style={styles.message}>{state === "not_found" ? t.postDetail.notFound : t.userProfile.loadError}</ErrorMessage>
              {state === "error" ? (
                <Pressable onPress={load} style={styles.retry} accessibilityRole="button">
                  <Text style={styles.retryLabel}>{t.common.retry}</Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      ) : (
        <View style={styles.flex}>
        {/* iPhone : le champ touché (ex. commentaire, en bas de page) remonte au-dessus du clavier — lot 3bis. */}
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <PostCard
            post={post}
            onOpenMenu={isMine ? undefined : () => setMenuOpen(true)}
            onPressAuthor={isMine ? undefined : () => router.push({ pathname: "/profil", params: { id: post.author.id } })}
            commentCount={commentCount ?? post.commentCount}
          />

          {isMine ? (
            <View style={styles.owner}>
              {/* Lot F : l'auteur change la visibilité sans supprimer la
                  publication (« j'aime » et commentaires conservés). */}
              <Text style={styles.label}>{t.postDetail.visibility}</Text>
              <View style={styles.pillRow} accessibilityRole="radiogroup">
                {PRIVACY_LEVELS.map((level) => (
                  <Pressable
                    key={level}
                    hitSlop={{ top: 8, bottom: 8, left: 2, right: 2 }}
                    style={[styles.pill, post.privacy === level ? styles.pillActive : null]}
                    onPress={() => handlePrivacy(level)}
                    disabled={ownerBusy}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: post.privacy === level, disabled: ownerBusy }}
                  >
                    <Text style={[styles.pillLabel, post.privacy === level ? styles.pillLabelActive : null]}>{t.vaultLabels.privacy[level]}</Text>
                  </Pressable>
                ))}
              </View>
              {/* Épingler sur mon profil (migration 0049) : ses photos seulement ; caché sans 0049. */}
              {pinEntryShown(post, isMine) ? (
                <Pressable
                  onPress={handlePin}
                  disabled={ownerBusy}
                  hitSlop={8}
                  style={[styles.pinRow, ownerBusy ? styles.busy : null]}
                  accessibilityRole="button"
                  accessibilityHint={t.profilePins.pinHint}
                  accessibilityState={{ disabled: ownerBusy }}
                  testID="epingler"
                >
                  <PinIcon size={16} tint={color.encre} />
                  <Text style={styles.pinLabel}>{pinActionOf(post) === "pin" ? t.profilePins.pin : t.profilePins.unpin}</Text>
                </Pressable>
              ) : null}
              {error ? <ErrorMessage style={styles.message}>{error}</ErrorMessage> : null}
              {!confirming ? (
                <Pressable onPress={() => setConfirming(true)} hitSlop={12} style={styles.deleteRow} accessibilityRole="button">
                  <Text style={styles.deleteLabel}>{t.postDetail.delete}</Text>
                </Pressable>
              ) : (
                <View style={styles.confirm}>
                  <Text style={styles.confirmText} accessibilityRole="alert">
                    {post.type === "purchase"
                      ? t.postDetail.deleteConfirmPurchase
                      : post.type === "wish"
                        ? t.postDetail.deleteConfirmWish
                        : t.postDetail.deleteConfirm}
                  </Text>
                  <View style={styles.confirmButtons}>
                    <Pressable onPress={() => setConfirming(false)} disabled={deleting} hitSlop={12} accessibilityRole="button">
                      <Text style={styles.cancelLabel}>{t.postDetail.cancel}</Text>
                    </Pressable>
                    <Pressable onPress={handleDelete} disabled={deleting} hitSlop={12} accessibilityRole="button">
                      <Text style={styles.deleteLabel}>{deleting ? t.postDetail.deleting : t.postDetail.confirm}</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </View>
          ) : null}

          <CommentsSection
            postId={post.id}
            viewerId={session?.user.id}
            onChanged={refreshCommentCount}
            onOpenProfile={(userId) => router.push({ pathname: "/profil", params: { id: userId } })}
          />
        </ScrollView>
        </View>
      )}

      {post && !isMine ? (
        <ReportBlockMenu visible={menuOpen} onClose={() => setMenuOpen(false)} userId={post.author.id} postId={post.id} onBlocked={goBack} onReported={goBack} />
      ) : null}
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  nav: { height: 47, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12 },
  navSide: { minWidth: 44, height: 44, justifyContent: "center" },
  navTitle: { fontSize: font.caption, color: color.acier },
  back: { fontSize: 26, color: color.encre },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xl },
  message: { fontSize: font.secondary, textAlign: "center" },
  retry: { marginTop: space.md, minHeight: 44, justifyContent: "center" },
  retryLabel: { ...lienSouligne, fontSize: font.body, color: color.vert, fontWeight: "600", alignSelf: "flex-start" },
  content: { paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: 480, alignSelf: "center", width: "100%" },
  owner: { paddingHorizontal: space.lg },
  label: { fontSize: font.caption, color: color.acier, marginBottom: 10 },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: space.xs, marginBottom: space.md },
  pill: { borderWidth: 1, borderColor: color.filet, borderRadius: radius.full, paddingVertical: 6, paddingHorizontal: 12 },
  pillActive: { backgroundColor: color.vert, borderColor: color.vert },
  pillLabel: { fontSize: font.caption, color: color.acier },
  pillLabelActive: { color: color.blanc, fontWeight: "600" },
  pinRow: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 44, marginBottom: space.sm },
  pinLabel: { fontSize: font.secondary, color: color.encre, fontWeight: "600" },
  busy: { opacity: 0.6 },
  deleteRow: { alignItems: "center", minHeight: 44, justifyContent: "center" },
  deleteLabel: { color: color.danger, fontSize: font.secondary, fontWeight: "600" },
  confirm: { backgroundColor: color.plinthe, borderRadius: radius.md, padding: space.md },
  confirmText: { fontSize: font.secondary, color: color.encre, marginBottom: space.sm, lineHeight: 20 },
  confirmButtons: { flexDirection: "row", gap: space.lg },
  cancelLabel: { color: color.acier, fontSize: font.secondary, fontWeight: "600" },
}));
