import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Post, PrivacyLevel } from "@monapp/shared-types";
import { ApiError, deletePost, fetchPost, updatePostPin, updatePostPrivacy } from "@/lib/api";
import { pinActionOf, pinEntryShown } from "@/lib/profile-pins";
import { PRIVACY_LEVELS } from "@/lib/vault-labels";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import type { MenuAction } from "@/lib/native-menus";
import { color, radius, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { PostCard } from "@/components/post-card";
import { CommentsSection } from "@/components/comments-section";
import { useReportBlock } from "@/components/report-block-menu";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { EmptyState } from "@/components/empty-state";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton } from "@/components/skeleton";
import { themedStyles } from "@/theme/themed-styles";

// Détail d'une publication (Lot Q, bloc 3, UX-03) : la sienne peut être
// supprimée (après confirmation) ; celle d'un autre se signale ou mène à
// son profil. Visible seulement si le serveur l'autorise (confidentialité,
// blocages) — sinon « n'est pas disponible ».
// Charte d'homogénéité (16 décembre 2026 ; croquis 24 « Publication », validé par le fondateur le même jour) : la
// barre des écrans poussés (R11) ; sur SA publication, le « ••• » (et l'appui long sur la photo) ouvre le menu d'iOS
// (R2) : Épingler ou Retirer l'épingle, Visibilité › (la coche sur le choix en cours), Supprimer en rouge, qui demande
// d'abord au centre (R3, une ligne : ce qui reste) ; sur celle d'un autre : Signaler ›, Bloquer ; chargement en
// silhouette de publication (R25), échec avec « Réessayer » (R16) ; le résultat d'un geste est un message flottant
// (R10), qui ne couvre jamais le champ du commentaire (components/comments-section.tsx).
export default function PostDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { session } = useAuth();
  const { showToast } = useToast();
  const reportBlock = useReportBlock();
  const { scrolled, scrollProps } = useScrolledUnder();
  const [post, setPost] = useState<Post | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "not_found" | "error">("loading");
  const [deleting, setDeleting] = useState(false);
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
    try {
      const updated = await updatePostPrivacy(post.id, privacy);
      setPost(updated);
      showToast(t.postDetail.visibilityChanged(t.vaultLabels.privacy[privacy]));
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.postDetail.visibilityError);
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
    try {
      const { pinnedAt } = await updatePostPin(post.id, action === "pin");
      setPost((current) => (current ? { ...current, pinnedAt } : current));
      showToast(pinnedAt === null ? t.profilePins.unpinned : t.profilePins.pinned);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.profilePins.pinError);
    } finally {
      setPinning(false);
    }
  }

  async function handleDelete() {
    if (!post || deleting) return;
    setDeleting(true);
    try {
      await deletePost(post.id);
      showToast(t.postDetail.deleted);
      goBack();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.postDetail.deleteError);
      setDeleting(false);
    }
  }

  /** « Supprimer » : la question au centre (R3) et une ligne, ce qui part ou ce qui reste ; seul le bouton rouge supprime. */
  function askDelete(current: Post) {
    confirmDestructive({
      title: t.postDetail.deleteTitle,
      message: current.type === "purchase" ? t.postDetail.deleteConfirmPurchase : current.type === "wish" ? t.postDetail.deleteConfirmWish : t.postDetail.deleteConfirm,
      confirmLabel: t.postDetail.confirm,
      onConfirm: () => void handleDelete(),
    });
  }

  const isMine = post !== null && post.author.id === session?.user.id;

  /** Le menu de la publication, après Enregistrer et Partager (components/post-card.tsx). */
  function menuActions(current: Post): MenuAction[] {
    if (!isMine) {
      return reportBlock.actionsFor({ userId: current.author.id, postId: current.id }, { name: current.author.displayName, onBlocked: goBack, onReported: goBack });
    }
    const actions: MenuAction[] = [];
    // Épingler sur mon profil (migration 0049) : ses photos seulement ; caché sans 0049.
    if (pinEntryShown(current, isMine)) {
      actions.push({ key: "pin", label: pinActionOf(current) === "pin" ? t.profilePins.pin : t.profilePins.unpin, disabled: ownerBusy, onPress: () => void handlePin() });
    }
    // Lot F : l'auteur change la visibilité sans supprimer la publication (« j'aime » et commentaires conservés) ;
    // un choix parmi trois, la coche sur celui en cours (R2).
    actions.push({
      key: "visibility",
      label: t.postDetail.visibilityMenu,
      disabled: ownerBusy,
      submenu: PRIVACY_LEVELS.map((level) => ({ key: level, label: t.vaultLabels.privacy[level], checked: current.privacy === level, onPress: () => void handlePrivacy(level) })),
    });
    actions.push({ key: "delete", label: t.postDetail.delete, systemImage: "trash", destructive: true, disabled: deleting, onPress: () => askDelete(current) });
    return actions;
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={goBack} title={t.postDetail.title} scrolled={scrolled} />

      {state === "loading" ? (
        <PostSkeleton />
      ) : state !== "ready" || !post ? (
        state === "not_found" ? (
          <EmptyState title={t.postDetail.notFound} style={styles.centered} />
        ) : (
          <View style={styles.centered}>
            <LoadFailure message={t.userProfile.loadError} onRetry={() => void load()} />
          </View>
        )
      ) : (
        <View style={styles.flex}>
        {/* iPhone : le champ touché (ex. commentaire, en bas de page) remonte au-dessus du clavier — lot 3bis ; glisser la
            page range le clavier, le premier toucher agit (R24). */}
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          {...scrollProps}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          <PostCard
            post={post}
            menuActions={menuActions(post)}
            onPressAuthor={isMine ? undefined : () => router.push({ pathname: "/profil", params: { id: post.author.id } })}
            commentCount={commentCount ?? post.commentCount}
          />

          <CommentsSection
            postId={post.id}
            viewerId={session?.user.id}
            onChanged={refreshCommentCount}
            onOpenProfile={(userId) => router.push({ pathname: "/profil", params: { id: userId } })}
          />
        </ScrollView>
        </View>
      )}
    </SafeAreaView>
  );
}

/** La silhouette d'une publication (R25) : l'auteur, la photo en 4:5, une ligne. */
function PostSkeleton() {
  return (
    <View style={styles.skeleton} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.skeletonAuthor}>
        <Skeleton style={styles.skeletonAvatar} />
        <Skeleton style={{ width: 100, height: 12 }} />
      </View>
      <Skeleton style={styles.skeletonMedia} />
      <Skeleton style={{ width: "70%", height: 12, marginTop: 12 }} />
    </View>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  flex: { flex: 1 },
  centered: { flex: 1, justifyContent: "center" },
  content: { paddingTop: space.sm, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  skeleton: { paddingHorizontal: space.page, paddingTop: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  skeletonAuthor: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: space.sm },
  skeletonAvatar: { width: 32, height: 32, borderRadius: radius.full },
  skeletonMedia: { width: "100%", aspectRatio: 4 / 5, borderRadius: radius.photo, borderCurve: "continuous" },
}));
