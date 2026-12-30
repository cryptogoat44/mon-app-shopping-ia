import { useEffect, useReducer, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import type { CollectionSummary, Post } from "@monapp/shared-types";
import { ApiError, reactToPost, savePost, unsavePost } from "@/lib/api";
import { RollingNumber } from "@/components/rolling-number";
import { likeCountOpensList, likesListRoute } from "@/lib/member-lists";
import { openMerchantLink } from "@/lib/merchant-links";
import { color, font, lineHeight, radius, space, weight } from "@/theme/tokens";
import { CommentIcon, HeartIcon, MoreIcon, SendIcon, TaggedPeopleIcon, VerifiedIcon, iconEdge, iconStroke } from "@/components/icons";
import { copyPostLink, sharePost } from "@/lib/share-post";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { FadeInImage } from "@/components/fade-in-image";
import { PhotoEdge } from "@/components/photo-edge";
import { SpotImage } from "@/components/spot-image";
import { ProductFrame } from "@/components/product-frame";
import { ImageUnavailable } from "@/components/image-unavailable";
import { showsProductPicture } from "@/lib/post-media";
import { useToast } from "@/lib/toast-context";
import { removals } from "@/lib/undo-removal";
import { useUndoableRemoval } from "@/lib/use-undo-removal";
import { getActiveLocale, t } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { formatPrice, timeAgo, timeAgoSpoken } from "@/lib/format";
import { useNow } from "@/lib/use-clock";
import { MerchantLinkButton } from "@/components/merchant-link-button";
import { LeaveSign } from "@/components/text-signs";
import { AffiliateMention } from "@/components/affiliate-mention";
import { mentionBelowShop } from "@/lib/affiliate-link";
import { affiliateNow } from "@/lib/rewards";
import { useRewardedShops } from "@/lib/use-rewards";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";
import { PostCarousel } from "@/components/post-carousel";
import { PostTryonDetails } from "@/components/post-tryon";
import { AiLine, TryonPictures } from "@/components/tryon-photo";
import { TaggedPeopleSheet } from "@/components/tagged-people-sheet";
import { peopleShown, photosOf } from "@/lib/post-extras";
import { imagesSideBySide } from "@/lib/tryon-publish";
import { likeReducer, likeStateOf } from "@/lib/post-like";
import { useAuth } from "@/lib/auth-context";
import { SavePostSheet } from "@/components/save-post-sheet";
import { SendSheet } from "@/components/send-sheet";
import { bookmarkA11y, bookmarkShown, bookmarkTapAction, filedMessage, saveReducer, saveRequestCollection, saveStateOf, type SaveState } from "@/lib/saved-posts";
import type { MenuAction } from "@/lib/native-menus";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { rowWidth } from "@/lib/cell-width";
import { cappedType } from "@/lib/capped-type";
import { asOneWord, contentWidth, sideBySideMaxScale, widestWord, wordSafeMaxScale } from "@/lib/text-fit";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { DOUBLE_TAP_MS, duration, easing, keepFill, spring } from "@/theme/motion";
import { KeepIcon } from "@/components/living-icons";
import { Pop } from "@/components/pop";

/** Deux touchers dans cette fenêtre font un double toucher (la même partout : publications, messages ; theme/motion.ts). */
const DOUBLE_TAP_DELAY_MS = DOUBLE_TAP_MS;
/** Le cœur du double toucher reste ce temps à l'écran avant de s'effacer. */
const HEART_HOLD_MS = 300;
const useNativeDriver = Platform.OS !== "web";

// Charte d'homogénéité (16 décembre 2026, règles R2, R4, R7, R13, R17, R31 ; croquis 24 « Publication », validé par le
// fondateur le même jour : « Comme Instagram : icônes seules avec leur nombre, cibles de 44 pt, Enregistrer à droite.
// « ••• » ou appui long sur la publication → ce menu d'iOS (le même partout). Bloquer → alerte au centre. ») :
// - la rangée : le cœur et son nombre, les commentaires et leur nombre, « Envoyer », puis le signet tout à droite ;
//   icônes de 26 pt à l'encre, chacune dans sa cible de 44 pt (le remplissage, pas `hitSlop` que le site ignore) ;
//   « Partager » passe dans le menu (croquis 24) ;
// - « ••• » (en haut à droite) et l'appui long sur la photo ouvrent LE MÊME menu : Enregistrer, Ajouter à une
//   collection, Partager, puis les actions de l'écran (`menuActions` : Signaler › et Bloquer, ou celles de l'auteur) ;
//   VoiceOver les garde sur la photo (actions d'accessibilité) ;
// - aimer ne fait plus vibrer (R17 : jamais à chaque toucher) ; enregistrer, si (le « succès » d'iOS) ;
// - « Réduire les animations » : le cœur du double toucher paraît en fondu, sans rebond (R13).

/** « ••• », à côté du nom de l'auteur. */
const MORE_ICON = 22;
/** La taille des icônes de la rangée d'actions (R31 : 26 pt, croquis 10 et 24). */
const ACTION_ICON = 26;
/** Leur trait : 1,5 pt à l'écran, comme toutes les icônes. */
const ACTION_STROKE = iconStroke(ACTION_ICON);
/** Le cœur, plus large dans sa boîte que les trois autres dessins, paraissait plus gros : un point de moins, même trait. */
const HEART_ICON = 25;
const HEART_STROKE = iconStroke(HEART_ICON, 18);

function mediaLabel(post: Post): string {
  const label = post.type === "wish" ? t.post.wishBy(post.author.displayName) : t.post.photoBy(post.author.displayName);
  if (post.mediaUrl === null) return `${label}. ${t.common.imageUnavailable}`;
  if (!post.tryon) return label;
  // Un essai : une image faite par une IA, et de quelles pièces, dans l'ordre des images.
  if (photosOf(post).length <= 1) return `${label}. ${tryonText.post.aiImage}`;
  const pieces = post.tryon.pieces.map((piece) => piece.title).join(", ");
  return `${label}. ${pieces ? tryonText.post.sideBySide(pieces) : tryonText.post.aiImages}`;
}

/** Image d'une pièce (envie republiée : notre copie ; « achat » venu du
 * Spotter : image HD du marchand, repli sur la miniature) : entière, dans le
 * cadre 4:5 de l'écran d'une envie. Photo de la personne : version
 * d'affichage (1 600 px), en 4:5 aussi (version 6). Image retirée par la
 * modération (lot 5, partie B) : « Image indisponible », même cadre. Un
 * essai publié : components/tryon-photo.tsx. */
function PostMedia({ post }: { post: Post }) {
  if (post.mediaUrl === null) return <ImageUnavailable variant="frame" accessible={false} />;
  if (post.tryon) return <TryonPictures photos={photosOf(post)} recyclingKey={post.id} />;
  if (showsProductPicture(post)) return <ProductFrame hdUri={post.mediaHdUrl} fallbackUri={post.mediaUrl} recyclingKey={post.id} />;
  return (
    <View style={styles.media}>
      <SpotImage hdUri={post.mediaHdUrl} fallbackUri={post.mediaUrl} style={StyleSheet.absoluteFill} fit="cover" recyclingKey={post.id} ground />
      <PhotoEdge corner={radius.photo} />
    </View>
  );
}

// Une publication (fil, détail, profil d'un utilisateur). Le nom et la
// photo de l'auteur ouvrent son profil quand `onPressAuthor` est fourni.
export function PostCard({
  post,
  menuActions,
  onPressAuthor,
  onOpenComments,
  commentCount,
}: {
  post: Post;
  /** Les actions de l'écran dans le menu « ••• » et l'appui long (Signaler › et Bloquer, ou celles de l'auteur), après
   * Enregistrer et Partager. */
  menuActions?: readonly MenuAction[];
  onPressAuthor?: () => void;
  /** Ouvre la publication et ses commentaires (absent : déjà dessus). */
  onOpenComments?: () => void;
  /** Nombre à afficher quand l'écran le tient à jour lui-même. */
  commentCount?: number;
}) {
  const { showToast } = useToast();
  // Croquis 41 « Annuler plutôt que confirmer » : « Retirer des enregistrées » avec « Annuler » (lib/use-undo-removal.ts).
  const removeWithUndo = useUndoableRemoval();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  // Point 41 (retours du build 12 dans le simulateur, 17 décembre 2026) : la largeur de la photo dans le menu d'appui
  // long d'iOS, calculée (la fenêtre, 480 pt au plus, les marges de 16 pt de la carte : lib/cell-width.ts).
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const rewardedShops = useRewardedShops();
  // En anglais, la mention est une phrase : sous le nom de la boutique, jamais à sa suite.
  const mentionBelow = mentionBelowShop(t.result.affiliateDisclosure);
  // Lot « messages, plus de confort » : « Envoyer dans un message », seulement
  // si le serveur sait envoyer une publication (migration 0044).
  const canSendInMessage = useMessagesStatus().actions === true;
  // Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : l'avion en papier ouvre la feuille
  // commune (components/send-sheet.tsx), comme sur Instagram : une personne → la publication part dans vos Messages
  // (l'ancien choix d'une conversation), puis « Copier le lien » et « Partager vers… ». Posée au premier toucher
  // seulement (un fil a beaucoup de cartes), puis gardée : ce qui la suit attend la fin de sa fermeture.
  const [sendMounted, setSendMounted] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [likes, dispatchLikes] = useReducer(likeReducer, post, likeStateOf);
  const { reacted, count: reactionCount } = likes;
  const [busy, setBusy] = useState(false);
  const lastTapRef = useRef(0);
  // Lot 7 (fluidité, audit du 18 décembre 2026) : gardée par useState (la même valeur pour toute la vie de la carte), plus
  // lue dans une référence pendant le rendu, que le compilateur React refuse.
  const [heartPop] = useState(() => new Animated.Value(0));
  // Plusieurs photos, personnes identifiées (migration 0047) : absents d'un serveur sans elles.
  const { session } = useAuth();
  // Relecture finale du lot 7, puis point 74 des retours du build 12 : l'heure de l'horloge commune (lib/use-clock.ts,
  // useNow), pour que « il y a 5 min » suive le temps (la carte compilée gardait sinon le texte de son premier
  // affichage) : à la minute tant que l'écran est au premier plan, au retour sur l'écran et sur l'app.
  const now = useNow();
  const photos = photosOf(post);
  const tryon = post.tryon ?? null;
  // Les personnes se relisent dans la publication à chaque affichage (fil
  // relu, visibilité changée : le serveur a pu en retirer) ; seuls les
  // retraits faits ici restent en mémoire. Une identification retirée ne
  // revient jamais du serveur.
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const people = peopleShown(post, removedIds);
  const [peopleOpen, setPeopleOpen] = useState(false);
  // Publications enregistrées (migration 0048) : le signet, absent d'un serveur sans elles.
  const withBookmark = bookmarkShown(post);
  const [saveState, dispatchSave] = useReducer(saveReducer, post, saveStateOf);
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  // La carte reste à l'écran quand le fil se relit (même clé) : le signet se
  // recale sur ce que le serveur dit maintenant (enregistrée ou rangée sur un
  // autre écran), sauf pendant une demande, dont la réponse fait foi.
  useEffect(() => {
    if (!saveBusy) dispatchSave({ type: "synced", state: saveStateOf(post) });
    // Seulement quand le serveur dit autre chose (pas à la fin d'une demande). Lot 7 (fluidité, audit du 18 décembre
    // 2026) : sans consigne pour l'outil de relecture, que le compilateur React refuse ; le comportement ne change pas.
  }, [post.viewerHasSaved, post.viewerSavedCollectionId]);

  // Le cœur aussi : aimée sur l'écran de la publication, la carte du Fil le montre au retour (lib/post-like.ts ; pendant
  // une demande, sa réponse fait foi). Le serveur n'a pas pu lire les « j'aime » : son 0 ne vide pas un vrai cœur.
  useEffect(() => {
    if (!post.likesUnread) dispatchLikes({ type: "synced", post });
  }, [post.viewerHasReacted, post.reactionCount, post.likesUnread]);

  /** Trop de « j'aime » en peu de temps (429) : le serveur le dit, l'app le répète. Build 11 (erreurs, R26) : tout
   * autre échec (réseau, panne) le dit aussi ; avant, le cœur revenait en arrière sans un mot. */
  function likeFailed(e: unknown) {
    if (e instanceof ApiError && e.status === 429) showToast(e.message);
    else showToast(t.feed.likeError);
  }

  // Aimer : affiché tout de suite, confirmé par le serveur, annulé s'il refuse (R26) ; sans vibration (R17).
  async function like() {
    if (reacted) return;
    const before = likes;
    dispatchLikes({ type: "toggled" });
    try {
      dispatchLikes({ type: "confirmed", post: await reactToPost(post.id) });
    } catch (e) {
      dispatchLikes({ type: "rollback", before });
      likeFailed(e);
    }
  }

  async function handleReactButton() {
    const before = likes;
    setBusy(true);
    dispatchLikes({ type: "toggled" });
    try {
      dispatchLikes({ type: "confirmed", post: await reactToPost(post.id) });
    } catch (e) {
      dispatchLikes({ type: "rollback", before });
      likeFailed(e);
    }
    // Lot 7 (fluidité, audit du 18 décembre 2026) : plus de `finally`, que le compilateur React refuse (la carte entière
    // se redessinait à chaque rendu du fil) ; l'erreur ne relance rien, le bouton se libère aux mêmes moments.
    setBusy(false);
  }

  /** Un geste sur le signet : affiché tout de suite, confirmé par le serveur,
   * annulé (avec la phrase du serveur) s'il refuse. */
  async function changeSave(action: "save" | { collectionId: string | null }, collections: readonly CollectionSummary[] | null = null) {
    if (saveBusy) return;
    // Croquis 41 : enregistrée de nouveau pendant les 4 s d'« Annuler » : le retrait en attente est abandonné (rien
    // n'était parti : le serveur la garde, avec sa collection) et le signet revient tel qu'il était. Un simple toucher
    // s'arrête là (relecture finale du 16 décembre 2026) : une nouvelle demande partirait d'un état d'avant périmé
    // (« pas enregistrée » : hors ligne, le signet se viderait alors qu'elle l'est toujours) et compterait une seconde
    // fois « enregistrée » dans les statistiques. Un choix de collection, lui, part comme d'habitude.
    if (removals.cancel("savedPost", post.id) && action === "save") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.savedPosts.saved);
      return;
    }
    const before: SaveState = saveState;
    setSaveBusy(true);
    if (action === "save") dispatchSave({ type: "save" });
    else dispatchSave({ type: "file", collectionId: action.collectionId });
    try {
      const result = await savePost(post.id, saveRequestCollection(action), { firstSave: !before.saved });
      dispatchSave({ type: "confirmed", state: { saved: true, collectionId: result.collectionId } });
      // Enregistrée (ou ajoutée à une collection) : le « succès » d'iOS ; retirée : rien (R17). Build 11 (erreurs,
      // point 20) : une fois le serveur d'accord seulement (avant : la vibration, puis hors ligne le signet se vidait).
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      // Croquis 56 (validé le 16 décembre 2026) : le signet rempli le dit, sans message ; une collection choisie, si.
      if (action !== "save") showToast(filedMessage(result.collectionId, collections));
      setSaveSheetOpen(false);
    } catch (e) {
      dispatchSave({ type: "rollback", state: before });
      showToast(e instanceof ApiError ? e.message : t.savedPosts.saveError);
    }
    // Lot 7 (fluidité) : plus de `finally` (voir handleReactButton).
    setSaveBusy(false);
  }

  /** « Retirer des enregistrées » (croquis 41) : le signet se vide tout de suite, « Retirée des enregistrées · Annuler »
   * pendant 4 s ; le serveur n'est appelé qu'à la fin du message. « Annuler », ou un refus du serveur (avec sa phrase) :
   * le signet revient tel qu'il était, sa collection comprise. Rien ne vibre pour un retrait (R17). */
  function unsave() {
    if (saveBusy) return;
    const before: SaveState = saveState;
    dispatchSave({ type: "unsave" });
    setSaveSheetOpen(false);
    removeWithUndo({
      kind: "savedPost",
      id: post.id,
      send: () => unsavePost(post.id),
      onUndone: () => dispatchSave({ type: "rollback", state: before }),
      onFailed: () => dispatchSave({ type: "rollback", state: before }),
      message: t.savedPosts.removed,
      failedMessage: (e) => (e instanceof ApiError ? e.message : t.savedPosts.unsaveError),
    });
  }

  function handleBookmarkPress() {
    if (bookmarkTapAction(saveState) === "openSheet") setSaveSheetOpen(true);
    else void changeSave("save");
  }

  async function share() {
    const outcome = await sharePost(post);
    if (outcome === "copied") showToast(t.comments.linkCopied);
  }

  function handleMediaPress() {
    const now = Date.now();
    if (now - lastTapRef.current < DOUBLE_TAP_DELAY_MS) {
      like();
      heartPop.setValue(0);
      // « Réduire les animations » (suivi en direct) : le cœur paraît et s'efface en fondu, sans rebond ni changement
      // de taille. Sinon le petit ressort commun (`spring.pop`, celui du menu des messages : vif, à peine un rebond ;
      // avant, un ressort très souple qui rebondissait près d'une seconde), puis le fondu court commun.
      Animated.sequence([
        reduceMotion
          ? Animated.timing(heartPop, { toValue: 1, duration: duration.quick, easing: easing.standard, useNativeDriver })
          : Animated.spring(heartPop, { toValue: 1, ...spring.pop, useNativeDriver }),
        Animated.timing(heartPop, { toValue: 0, duration: duration.quick, delay: HEART_HOLD_MS, easing: easing.standard, useNativeDriver }),
      ]).start();
    }
    lastTapRef.current = now;
  }

  // Le menu de la publication (croquis 24) : le même pour « ••• », l'appui long et VoiceOver.
  const actions: MenuAction[] = [];
  if (withBookmark) {
    actions.push(
      saveState.saved
        ? { key: "unsave", label: t.savedPosts.unsave, systemImage: "bookmark", disabled: saveBusy, onPress: unsave }
        : { key: "save", label: t.savedPosts.save, systemImage: "bookmark", disabled: saveBusy, onPress: () => void changeSave("save") },
      { key: "file", label: t.savedPosts.file, disabled: saveBusy, onPress: () => setSaveSheetOpen(true) }
    );
  }
  actions.push({ key: "share", label: t.post.share, systemImage: "square.and.arrow.up", onPress: () => void share() });
  actions.push(...(menuActions ?? []));

  // Recette à la plus grande taille du texte (point 69 : « Camille » coupé et posé sur « il y a 1 h »). Sur la ligne de
  // l'auteur, l'avatar (32), « ••• » (44) et leurs écarts (8) ne grandissent pas : le nom
  // et le temps ne grandissent que tant que le plus large mot du nom tient à côté du temps (lib/text-fit.ts ; le nom passe
  // à la ligne entre ses mots ; aucun effet à la taille normale). Ce plafond change avec la date : la taille est écrite en
  // clair (lib/capped-type.ts), sinon le même nom, deux fois dans le Fil, était coupé.
  const ago = timeAgo(post.createdAt, getActiveLocale(), now);
  const verified = post.type !== "wish" && post.vaultItem?.verified === true;
  const authorCap = sideBySideMaxScale(rowWidth(windowWidth, { beside: 32 + 44 + 3 * space.sm }), [
    { text: widestWord(post.author.displayName), size: font.secondary },
    { text: asOneWord(ago), size: font.caption },
  ]);

  // Version 6 : le nom sur une ligne (« … », le nom entier est sur le profil) ; texte agrandi, il passe à la ligne.
  const nameLines = fontScale > 1.3 ? undefined : 1;
  // La place du nom d'une pièce liée : à côté de sa vignette de 40 et du carré fléché.
  const pieceWidth = contentWidth(windowWidth) - 40 - 2 * space.cell - 16;

  return (
    <View style={styles.post}>
      <View style={styles.author}>
        <Pressable
          onPress={onPressAuthor}
          disabled={!onPressAuthor}
          style={withPressed(styles.authorLink)}
          accessibilityRole={onPressAuthor ? "link" : undefined}
          accessibilityLabel={onPressAuthor ? t.common.viewProfile(post.author.displayName) : undefined}
        >
          <Avatar uri={post.author.avatarUrl} userId={post.author.id} displayName={post.author.displayName} username={post.author.username} size={32} />
          <Text style={[styles.authorName, cappedType(font.secondary, lineHeight.secondary, fontScale, authorCap)]} allowFontScaling={false} numberOfLines={nameLines}>
            {post.author.displayName}
          </Text>
        </Pressable>
        {/* VoiceOver lit le temps en mots entiers (« il y a 3 jours », pas « 3 j ») : analyse VoiceOver du 16 décembre 2026. */}
        <Text style={[styles.timestamp, cappedType(font.caption, lineHeight.caption, fontScale, authorCap)]} accessibilityLabel={timeAgoSpoken(post.createdAt, getActiveLocale(), now)} allowFontScaling={false}>
          {ago}
        </Text>
        {/* « ••• », seul au bord droit : le menu d'iOS accroché au bouton (R2), dans sa zone de 44 pt. */}
        <View style={styles.moreButton}>
          <ActionMenu label={t.common.moreOptions} actions={actions} testID="publication-options">
            <MoreIcon size={MORE_ICON} tint={color.encre} />
          </ActionMenu>
        </View>
      </View>

      <View>
      {photos.length > 1 && !(tryon && imagesSideBySide(photos.length)) ? (
        <PostCarousel photos={photos} label={mediaLabel(post)} recyclingKey={post.id} onPress={handleMediaPress} menuActions={actions} tryon={tryon !== null} />
      ) : (
      // L'appui long sur la photo : le même menu que « ••• » (R4) ; deux touchers aiment toujours.
      <ActionContextMenu actions={actions} width={rowWidth(windowWidth)}>
        {(menu) => (
          <Pressable
            onPress={handleMediaPress}
            {...menu}
            accessibilityRole="image"
            accessibilityLabel={mediaLabel(post)}
          >
            <PostMedia post={post} />
          </Pressable>
        )}
      </ActionContextMenu>
      )}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.heartOverlay,
            {
              opacity: heartPop,
              transform: reduceMotion ? [] : [{ scale: heartPop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.15] }) }],
            },
          ]}
        >
          <HeartIcon size={64} tint={color.surImage} filled />
        </Animated.View>
        {/* Personnes identifiées : une icône posée sur la photo, qui ouvre la liste (la rangée des actions ne change pas). */}
        {people.length > 0 ? (
          <Pressable
            onPress={() => setPeopleOpen(true)}
            style={withPressed(styles.peopleButton)}
            accessibilityRole="button"
            accessibilityLabel={t.carousel.showPeople(people.length)}
            testID="personnes-identifiees"
          >
            <View style={styles.peopleBadge}>
              <TaggedPeopleIcon size={15} />
            </View>
          </Pressable>
        ) : null}
      </View>
      {tryon && photos.length > 1 ? <AiLine /> : null}

      {/* Croquis 24 : la rangée d'actions juste sous la photo, puis la légende. */}
      <View style={styles.actions}>
        {/* Le cœur aime ou n'aime plus ; le nombre, à côté, ouvre la liste
            « Aimé par » (lot « vie sociale »). À zéro : un simple texte, dans
            le bouton du cœur — le toucher aime, comme avant. */}
        <View style={styles.likeGroup}>
          <Pressable
            onPress={handleReactButton}
            disabled={busy}
            style={({ pressed }) => [styles.likeButton, likeCountOpensList(reactionCount) ? styles.likeButtonBeforeCount : styles.likeButtonAlone, pressed ? pressedStyle : null]}
            accessibilityRole="button"
            accessibilityLabel={reacted ? t.post.unlike : t.post.like}
            accessibilityState={{ selected: reacted }}
            testID="bouton-jaime"
          >
            {/* Analyse « expérience » (n° 23) : le cœur du bouton prend un petit ressort quand on aime (rien sous « Réduire
                les animations », aucune vibration de plus) ; une autre publication dans la même case repart sans ressort. */}
            <Pop key={post.id} active={reacted}>
              <HeartIcon size={HEART_ICON} tint={reacted ? color.signeMot : color.encre} filled={reacted} strokeWidth={HEART_STROKE} />
            </Pop>
            {likeCountOpensList(reactionCount) ? null : <RollingNumber value={reactionCount} text={reactionCount.toLocaleString(getActiveLocale())} style={styles.reactCount} />}
          </Pressable>
          {likeCountOpensList(reactionCount) ? (
            <Pressable
              onPress={() => router.push(likesListRoute(post.id, reactionCount))}
              style={withPressed(styles.likeCount)}
              accessibilityRole="link"
              accessibilityLabel={t.memberLists.openLikes(reactionCount)}
              testID="nombre-jaime"
            >
              <RollingNumber value={reactionCount} text={reactionCount.toLocaleString(getActiveLocale())} style={styles.reactCount} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={onOpenComments}
          disabled={!onOpenComments}
          style={withPressed(likeCountOpensList(reactionCount) ? [styles.reactRow, styles.reactRowAfterCount] : styles.reactRow)}
          accessibilityRole="button"
          accessibilityLabel={t.comments.countLabel(commentCount ?? post.commentCount)}
        >
          <CommentIcon size={ACTION_ICON} tint={color.encre} strokeWidth={ACTION_STROKE} />
          <Text style={styles.reactCount}>{(commentCount ?? post.commentCount).toLocaleString(getActiveLocale())}</Text>
        </Pressable>
        {/* Envoyer cette publication : la feuille « Envoyer » (croquis 39). La personne
            qui la reçoit ne la voit que si elle a le droit de la voir (jamais proposé
            pour une publication que vous seul pouvez voir). */}
        {canSendInMessage && post.privacy !== "private" ? (
          <Pressable
            onPress={() => {
              setSendMounted(true);
              setSendOpen(true);
            }}
            style={withPressed(styles.iconButton)}
            accessibilityRole="button"
            accessibilityLabel={t.messageActions.sendPost}
            testID="envoyer-publication"
          >
            <SendIcon size={ACTION_ICON} tint={color.encre} strokeWidth={ACTION_STROKE} />
          </Pressable>
        ) : null}
        {/* Publications enregistrées (migration 0048) : le signet, au bout de la
            rangée (croquis 24 : « Enregistrer à droite »). Pas enregistrée : le
            toucher l'enregistre ; enregistrée : il ouvre les choix (ajouter à une
            collection, retirer). L'appui long les ouvre aussi (iPhone). */}
        {withBookmark ? (
          <Pressable
            onPress={handleBookmarkPress}
            onLongPress={() => setSaveSheetOpen(true)}
            disabled={saveBusy}
            style={({ pressed }) => [styles.bookmarkButton, pressed ? pressedStyle : null]}
            accessibilityRole="button"
            accessibilityLabel={bookmarkA11y(saveState).label}
            accessibilityHint={bookmarkA11y(saveState).hint}
            accessibilityState={{ selected: saveState.saved, disabled: saveBusy }}
            // VoiceOver : « Ajouter à une collection » ouvre les choix, comme l'appui long, même avant d'enregistrer.
            accessibilityActions={[{ name: "file", label: t.savedPosts.file }]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "file") setSaveSheetOpen(true);
            }}
            testID="bouton-enregistrer"
          >
            <Pop key={post.id} active={saveState.saved} delay={keepFill.fill}>
              <KeepIcon kept={saveState.saved} size={ACTION_ICON} tint={color.encre} strokeWidth={ACTION_STROKE} />
            </Pop>
          </Pressable>
        ) : null}
      </View>

      {post.caption ? <Text style={styles.caption}>{post.caption}</Text> : null}
      {/* « Achat vérifié », écrit sous la pièce comme dans Mes achats (à côté du nom, la coche seule se lisait comme un
          compte certifié) ; jamais sur une envie (lot 5). */}
      {verified ? (
        <View style={styles.verified} accessible accessibilityLabel={t.profile.verified}>
          <VerifiedIcon size={13} tint={color.acier} />
          <Text style={styles.verifiedLabel}>{t.profile.verified}</Text>
        </View>
      ) : null}

      {/* Publication « envie » (lot 5) : une pièce qu'on aimerait avoir,
          distincte d'un achat. Lien marchand ; la mention « lien affilié »
          est affichée par le bouton lui-même. */}
      {post.wish ? (
        <View style={styles.wishBox} testID="publication-envie">
          {/* Dans le Fil, une ligne ; sur l'écran de la publication, le nom entier. */}
          <Text style={styles.wishTitle} numberOfLines={onOpenComments ? nameLines : undefined}>
            {post.wish.title}
          </Text>
          {/* Le prix, puis « Envie » (jamais un achat). La boutique est écrite par le lien ; sans lien, à la suite. */}
          <View style={styles.wishFacts}>
            {post.wish.priceMin !== null ? <Text style={styles.wishPrice}>{formatPrice(post.wish.priceMin, post.wish.currency, getActiveLocale())}</Text> : null}
            <Text style={styles.wishMeta}>{[t.post.wishLabel, post.wish.merchantUrl ? null : post.wish.merchantName].filter(Boolean).join(", ")}</Text>
          </View>
          {post.wish.merchantUrl ? (
            // « Lien affilié » à côté du lien, sur la même ligne ; dessous au grand texte, ou quand la place manque.
            <View style={fontScale > 1.3 ? null : styles.wishShop}>
              <MerchantLinkButton
                url={post.wish.merchantUrl}
                merchantName={post.wish.merchantName}
                matchId={post.wish.productMatchId}
                context="post"
                isAffiliate={post.wish.isAffiliate}
                compact
              />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Un essai publié : l'avis demandé et ses pièces. Les mêmes pièces sont aussi dans `taggedPieces`, pour les anciennes
          versions de l'app, et pour quand le serveur n'a pas pu lire celles de l'essai : jamais les deux. */}
      {tryon && tryon.pieces.length > 0 ? <PostTryonDetails post={post} tryon={tryon} mine={session?.user.id === post.author.id} /> : null}

      {!tryon?.pieces.length && post.taggedPieces.length > 0 ? (
        <View style={styles.tagRow}>
          {post.taggedPieces.map((piece) =>
            piece.merchantUrl ? (
              <Pressable
                key={piece.id}
                style={withPressed(styles.tagLine)}
                onPress={() =>
                  openMerchantLink({ matchId: piece.productMatchId, url: piece.merchantUrl!, context: "post" })
                }
                accessibilityRole="button"
                accessibilityLabel={[
                  piece.merchantName ? t.post.viewPieceAt(piece.productName, piece.merchantName) : piece.productName,
                  affiliateNow(rewardedShops, piece.isAffiliate, piece.merchantUrl) ? t.result.affiliateDisclosure : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
              >
                {/* Pièce taguée (version 6) : une ligne posée sur la page, sans fond ; le carré fléché dit qu'elle ouvre la
                    boutique. Un nom long se raccourcit (« … ») ; la mention « Lien affilié » reste entière. */}
                {piece.imageUrl ? <FadeInImage source={{ uri: piece.imageUrl }} corner="vignette" style={styles.tagThumb} /> : null}
                <View style={styles.tagText}>
                  <Text style={styles.tagName} numberOfLines={nameLines} maxFontSizeMultiplier={wordSafeMaxScale(piece.productName, font.secondary, pieceWidth)}>
                    {piece.productName}
                  </Text>
                  <View style={[styles.tagFacts, fontScale > 1.3 || mentionBelow ? styles.tagFactsLarge : null]}>
                    {piece.merchantName ? (
                      <>
                        <Text style={styles.tagShop} numberOfLines={nameLines} maxFontSizeMultiplier={wordSafeMaxScale(piece.merchantName, font.caption, pieceWidth)}>
                          {affiliateNow(rewardedShops, piece.isAffiliate, piece.merchantUrl) && !mentionBelow ? `${piece.merchantName},` : piece.merchantName}
                        </Text>
                        <AffiliateMention isAffiliate={piece.isAffiliate} url={piece.merchantUrl} inline={!mentionBelow} />
                      </>
                    ) : (
                      <AffiliateMention isAffiliate={piece.isAffiliate} url={piece.merchantUrl} />
                    )}
                  </View>
                </View>
                <LeaveSign />
              </Pressable>
            ) : (
              <View key={piece.id} style={styles.tagLine}>
                {piece.imageUrl ? <FadeInImage source={{ uri: piece.imageUrl }} corner="vignette" style={styles.tagThumb} /> : null}
                <View style={styles.tagText}>
                  <Text style={styles.tagName} numberOfLines={nameLines} maxFontSizeMultiplier={wordSafeMaxScale(piece.productName, font.secondary, pieceWidth)}>
                    {piece.productName}
                  </Text>
                  {piece.merchantName ? (
                    <Text style={styles.tagShop} numberOfLines={nameLines} maxFontSizeMultiplier={wordSafeMaxScale(piece.merchantName, font.caption, pieceWidth)}>
                      {piece.merchantName}
                    </Text>
                  ) : null}
                </View>
              </View>
            )
          )}
        </View>
      ) : null}

      {sendMounted ? (
        <SendSheet
          visible={sendOpen}
          onClose={() => setSendOpen(false)}
          card={{ kind: "post", id: post.id }}
          actions={{
            copyLink: () => {
              void copyPostLink(post).then((copied) => {
                if (copied) showToast(t.comments.linkCopied);
              });
            },
            shareTo: () => void share(),
          }}
        />
      ) : null}
      {withBookmark ? (
        <SavePostSheet
          visible={saveSheetOpen}
          state={saveState}
          busy={saveBusy}
          onClose={() => setSaveSheetOpen(false)}
          onChoose={(collectionId, collections) => void changeSave({ collectionId }, collections)}
          onRemove={unsave}
        />
      ) : null}
      {people.length > 0 ? (
        <TaggedPeopleSheet
          postId={post.id}
          people={people}
          visible={peopleOpen}
          viewerId={session?.user.id ?? null}
          onClose={() => setPeopleOpen(false)}
          onRemoved={(userId) => setRemovedIds((ids) => [...ids, userId])}
        />
      ) : null}
    </View>
  );
}

/** Une cible de 44 pt autour d'une icône de 26 : 9 pt de chaque côté. */
const ICON_PAD = (44 - ACTION_ICON) / 2;
/** La place gardée au nombre de J'aime et à celui des commentaires (26, jusqu'à trois chiffres environ) : le cœur, la bulle
 * et l'avion sont à pas égal, et ne bougent pas quand un nombre prend un chiffre de plus. */
const COUNT_ROOM = 44 - 2 * ICON_PAD;

const styles = themedStyles(() => ({
  // R19 : 16 pt de marge, comme le reste de l'app.
  // Version 6 : 28 pt de vide entre deux publications (20 ici, le reste dans la ligne de l'auteur), sans filet.
  post: { paddingHorizontal: space.page, paddingBottom: space.page },
  author: { flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.xs },
  authorName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, flexShrink: 1 },
  // Recette du lot 3 (très grand texte) : flexShrink 0 écrit, comme sur l'iPhone (Yoga) ; sur le site, un texte
  // rétrécit par défaut et « il y a 3 h » passait sur trois lignes à côté d'un long nom. C'est le nom qui passe à la ligne.
  timestamp: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, flexShrink: 0 },
  // « ••• » : sa zone de 44 pt déborde dans la marge, le DESSIN (pas sa boîte) finit au bord du contenu (croquis 24,
  // version 6 ; components/icons.tsx, iconEdge). La marge est sur une vue à part : dans le menu d'iOS, elle se perdrait.
  moreButton: { marginLeft: "auto", marginRight: -((44 - MORE_ICON) / 2 + iconEdge("more", MORE_ICON)) },
  // Carrée, comme le carrousel (components/post-carousel.tsx) et l'app d'avant.
  media: { width: "100%", aspectRatio: 1, borderRadius: radius.photo, borderCurve: "continuous", overflow: "hidden" },
  heartOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  // Cible de 44 points, l'icône de 28 dans le coin bas gauche de la photo.
  peopleButton: { position: "absolute", left: 0, bottom: 0, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  peopleBadge: { width: 28, height: 28, borderRadius: radius.full, backgroundColor: color.voileImage, alignItems: "center", justifyContent: "center" },
  caption: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre, marginTop: space.xs },
  verified: { flexDirection: "row", alignItems: "center", gap: space.xs, marginTop: space.xs },
  verifiedLabel: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Version 6 : les pièces de la publication, une ligne chacune, sans fond : vignette de 40, nom, boutique, signe.
  tagRow: { marginTop: space.sm },
  tagLine: { flexDirection: "row", alignItems: "center", gap: space.cell, minHeight: 48, paddingVertical: space.xs },
  tagThumb: { width: 40, height: 40 },
  tagText: { flex: 1, minWidth: 0 },
  tagName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  tagFacts: { flexDirection: "row", alignItems: "center", columnGap: space.xs },
  tagFactsLarge: { flexDirection: "column", alignItems: "flex-start" },
  tagShop: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  wishBox: { marginTop: space.sm },
  wishTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  wishFacts: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: space.sm },
  wishPrice: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  wishShop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.cell },
  wishMeta: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // La rangée du croquis 24 : chaque icône dans sa cible de 44 pt ; la rangée déborde de 9 pt dans les marges pour
  // que la première icône et le signet rejoignent le bord du contenu. Le signet va tout à droite.
  actions: { flexDirection: "row", alignItems: "center", marginTop: space.xs, marginHorizontal: -ICON_PAD },
  reactRow: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, minWidth: 44, paddingHorizontal: ICON_PAD },
  iconButton: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" },
  likeGroup: { flexDirection: "row", alignItems: "center", marginLeft: -iconEdge("heart", HEART_ICON) },
  // Le cœur : une cible de 44 points au moins, par le remplissage (pas par
  // « hitSlop », que le site ignore) : 9 + 25 (l'icône) + 9, et jamais moins de 44.
  likeButton: { flexDirection: "row", alignItems: "center", minHeight: 44, minWidth: 44, paddingLeft: 9 },
  likeButtonBeforeCount: { paddingRight: 9 },
  // À zéro, le nombre est dans le bouton : le toucher aime.
  likeButtonAlone: { gap: 6, paddingRight: 9 },
  // Le nombre qui ouvre « Aimé par » : 44 points de haut et de large par le remplissage (COUNT_ROOM et le vide de 18 qui le
  // sépare de la bulle, que la bulle ne reprend pas), sans grossir le texte.
  likeCount: { minHeight: 44, minWidth: 44, paddingRight: 2 * ICON_PAD, justifyContent: "center", marginLeft: -3 },
  reactRowAfterCount: { paddingLeft: 0 },
  // Le signet, au bout de la rangée.
  bookmarkButton: { minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center", marginLeft: "auto", marginRight: -iconEdge("bookmark", ACTION_ICON) },
  reactCount: { minWidth: COUNT_ROOM, fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  authorLink: { flexDirection: "row", alignItems: "center", gap: space.sm, flexShrink: 1, minHeight: 44 },
}));
