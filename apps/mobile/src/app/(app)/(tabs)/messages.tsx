import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import type { ConversationSummary, ConversationsPage } from "@monapp/shared-types";
import { color, font, getActiveScheme, lineHeight, radius, size, space } from "@/theme/tokens";
import { contentWidth, overlineMaxScale } from "@/lib/text-fit";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { surtitre } from "@/theme/surtitre";
import { t } from "@/i18n";
import { fetchConversations, fetchMessagesStatus } from "@/lib/api";
import { conversationsMatching, isBlankConversationSearch } from "@/lib/conversation-search";
import { errorKind, loadErrorMessage } from "@/lib/load-error";
import { useToast } from "@/lib/toast-context";
import { usePolling } from "@/lib/use-polling";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import { useTabBarSpace } from "@/lib/use-tab-bar-space";
import { useTabScrollToTop } from "@/lib/use-tab-scroll-to-top";
import type { MenuAction } from "@/lib/native-menus";
import { ConversationRow } from "@/components/conversation-row";
import { ProfileTabs } from "@/components/profile-tabs";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { Button } from "@/components/button";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { AppRefreshControl, FirstLoadPlaceholder } from "@/components/refresh-control";
import { TabRootHeader, useScrolledUnder } from "@/components/screen-header";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { ComposeIcon, MessagesIcon } from "@/components/message-icons";
import { useReportBlock } from "@/components/report-block-menu";
// Le mouvement de la recherche de profils du Fil : l'étirement, ou le fondu seul de « Réduire les animations ».
import { EXPAND, FADE_ONLY } from "@/components/profile-search";
import { themedStyles } from "@/theme/themed-styles";

// Messages (lot messages) : les invitations reçues (des membres qui ne sont pas vos amis), puis les conversations, des
// plus récentes aux plus anciennes. Relu toutes les 5 s environ tant que l'écran est ouvert (pas de temps réel).
// Build 11 (croquis « Conversations » validé par le fondateur le 14 décembre 2026) : le grand titre en Bodoni, les
// sections « Invitations » puis « Conversations » en surtitres, des lignes séparées par un filet fin qui commence après
// la photo (components/conversation-row.tsx).
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») : tirer pour relire (R24) ; l'appui long sur une conversation ouvre ses actions (R4 :
// « Voir le profil », « Signaler › », « Bloquer ») ; liste vide : l'écran vide commun, une phrase et UNE action (R16,
// croquis 26) ; « Afficher les conversations plus anciennes » : le bouton encadré commun (R9).
// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026 ; la note du croquis : « Le crayon
// en haut à droite : écrire à quelqu'un sans passer par son profil ») : le crayon « Nouveau message » à droite de la
// barre ouvre le choix de la personne (app/(app)/choisir-conversation.tsx, sans carte jointe).
// Croquis 53, variante A (validée par le fondateur le 16 décembre 2026 : « Messages devient l'onglet central ») :
// - c'est la racine de l'onglet Messages, au milieu de la barre du bas (plus d'icône en haut du Fil et de Spotter) :
//   la barre commune des racines d'onglet (le grand titre à gauche, R11), plus de flèche de retour, le crayon reste en
//   haut à droite ; l'adresse reste « /messages » (liens, notifications, partages, anciennes versions de l'app) ; une
//   conversation s'ouvre par-dessus les onglets ;
// - la liste passe sous la barre flottante et garde sa place en bas ; toucher l'onglet déjà ouvert la remonte ;
// - le champ « Rechercher » au-dessus de la liste (le dessin du croquis) : le serveur n'a pas de recherche de
//   conversations, il filtre donc celles déjà chargées, sur le téléphone, par nom ou nom d'utilisateur
//   (lib/conversation-search.ts). Touché, il monte en haut de l'écran comme les autres recherches (R5) : le titre
//   s'efface dans un seul mouvement (un fondu sous « Réduire les animations »), « Annuler » à sa droite efface les mots
//   et rend l'écran ; aucune conversation trouvée : l'écran vide commun, une phrase.
// Croquis 58 « Messages : Principal et Demandes » (validé par le fondateur le 16 décembre 2026 ; retour du build 11
// n° 10 : voir à part les personnes qui écrivent sans être de vos amis) : sous le champ, deux pastilles (le choix
// commun, forme compacte, R14) : « Principal », vos conversations, et « Demandes · N », les invitations reçues en
// attente (N), avec la phrase du croquis au-dessus d'elles ; sans aucune demande, les pastilles ne sont pas là (il n'y
// a que « Principal »). Toucher une demande l'ouvre, avec « Accepter » / « Refuser » en bas, comme avant. Les
// invitations ENVOYÉES restent dans « Principal », à leur place dans l'ordre des conversations (la plus récente en
// haut), avec leur ligne « Invitation envoyée, en attente de réponse » : ce sont vos conversations, en attente de
// l'autre. Pendant une recherche, les pastilles s'effacent : les deux listes filtrées, « Demandes » puis
// « Conversations », comme avant.
type MessagesBox = "main" | "requests";

export default function MessagesScreen() {
  const router = useRouter();
  // Plus grande taille du texte (retours du build 11, point 69) : les surtitres « Demandes » et « Conversations » ne
  // grandissent que tant que chacun de leurs mots, en capitales espacées, tient sur la largeur du contenu.
  const { width: windowWidth } = useWindowDimensions();
  const reportBlock = useReportBlock();
  const reduceMotion = useReduceMotion();
  const { scrolled, scrollProps } = useScrolledUnder();
  const [page, setPage] = useState<ConversationsPage | null>(null);
  const [older, setOlder] = useState<ConversationSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Croquis 58 : la pastille choisie (« Principal » à l'arrivée).
  const [box, setBox] = useState<MessagesBox>("main");
  const lastSeen = useRef("");
  const loadedOlder = useRef(false);
  // Build 11 (erreurs, point 8) : une liste déjà affichée ne laisse plus clignoter une ligne rouge à chaque relecture
  // ratée (toutes les 5 s sur un réseau qui hoquette) : elle reste, sans un mot ; hors ligne, la capsule le dit.
  const shownRef = useRef(false);
  const { showToast } = useToast();
  // Retours du build 3 (point 5) : la barre flotte au-dessus de la liste ; la dernière ligne remonte au-dessus d'elle.
  const tabBarSpace = useTabBarSpace();
  // Retours du build 4 (point 2) : toucher « Messages » quand on y est déjà remonte la liste.
  const list = useRef<ScrollView>(null);
  useTabScrollToTop(() => list.current);
  // La recherche reste en haut tant qu'un mot est tapé (jamais un filtre invisible).
  const searching = searchOpen || query.length > 0;

  const load = useCallback(async (): Promise<"new" | "same"> => {
    // Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : seule la demande dans le `try` (le compilateur React ne
    // sait pas y lire une condition et laissait tout l'écran de côté) ; la suite, sans rien qui puisse échouer, après.
    let data: ConversationsPage;
    try {
      data = await fetchConversations();
    } catch (e) {
      if (!shownRef.current) setError(loadErrorMessage(e, t.messages.loadError));
      throw e;
    }
    const seen = JSON.stringify(data);
    const changed = seen !== lastSeen.current;
    lastSeen.current = seen;
    shownRef.current = true;
    // Analyse « fluidité » du 16 décembre 2026 : rien de nouveau, rien ne change à l'écran (avant, chaque relecture,
    // toutes les 5 à 30 s, redessinait toutes les lignes pendant que le membre faisait défiler).
    if (changed) setPage(data);
    if (!loadedOlder.current) setNextCursor(data.nextCursor);
    setError(null);
    if (changed) fetchMessagesStatus().catch(() => {});
    return changed ? "new" : "same";
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load])
  );
  usePolling(load);
  // Build 12, lot 7 (fluidité) : un compte bloqué depuis l'appui long d'une conversation : la liste se relit juste après
  // (par cet effet, et non plus directement depuis le menu, que l'écran prépare pendant son rendu : le compilateur
  // React laissait alors tout l'écran de côté).
  const [blockedCount, setBlockedCount] = useState(0);
  useEffect(() => {
    if (blockedCount > 0) void load().catch(() => {});
  }, [blockedCount, load]);
  // Build 11 (erreurs) : la connexion revenue, la liste se relit aussitôt (sans attendre la relecture ralentie).
  useResumeRefresh(() => void load().catch(() => {}));

  async function handleRefresh() {
    setRefreshing(true);
    // Tirer pour relire, liste déjà là : un échec le dit une fois (hors ligne : la capsule s'en charge).
    await load().catch((e: unknown) => {
      if (shownRef.current && errorKind(e) !== "offline") showToast(loadErrorMessage(e, t.messages.loadError));
    });
    setRefreshing(false);
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    // Lot 7 (fluidité) : plus de `finally` (le compilateur React ne sait pas le lire) ; rendu aux mêmes moments.
    try {
      const data = await fetchConversations(nextCursor);
      loadedOlder.current = true;
      setOlder((current) => [...current, ...data.conversations]);
      setNextCursor(data.nextCursor);
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.messages.loadError));
    }
    setLoadingMore(false);
  }

  function nextLayout() {
    if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND);
  }

  /** Le champ touché : la recherche monte en haut de l'écran (le titre au-dessus d'elle s'efface). */
  function startSearch() {
    if (searchOpen) return;
    nextLayout();
    setSearchOpen(true);
    list.current?.scrollTo({ y: 0, animated: false });
  }

  /** « Annuler » (et le retour d'Android) : les mots sont effacés, l'écran revient. */
  const cancelRef = useRef(() => {});
  // Lot 7 (fluidité) : posée après chaque rendu, jamais pendant (même raison).
  useLayoutEffect(() => {
    cancelRef.current = () => {
      Keyboard.dismiss();
      nextLayout();
      setQuery("");
      setSearchOpen(false);
    };
  });

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android" || !searching) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        cancelRef.current();
        return true;
      });
      return () => subscription.remove();
    }, [searching])
  );

  const open = (summary: ConversationSummary) => router.push({ pathname: "/conversation", params: { id: summary.id } });
  /** L'appui long sur une conversation : les actions du « ••• » de la conversation, et son profil. */
  const rowActions = (summary: ConversationSummary): MenuAction[] => [
    {
      key: "profile",
      label: t.messages.viewProfile,
      systemImage: "person.crop.circle",
      onPress: () => router.push({ pathname: "/profil", params: { id: summary.other.id } }),
    },
    // Bloqué : la conversation quitte la liste à la relecture.
    ...reportBlock.actionsFor({ userId: summary.other.id }, { name: summary.other.displayName, onBlocked: () => setBlockedCount((count) => count + 1) }),
  ];
  const recentIds = new Set(page?.conversations.map((summary) => summary.id));
  const conversations = [...(page?.conversations ?? []), ...older.filter((summary) => !recentIds.has(summary.id))];
  const isEmpty = page !== null && conversations.length === 0 && page.invitations.length === 0;
  // Croquis 53 : la recherche filtre ce qui est chargé (rien ne part au serveur).
  const invitations = conversationsMatching(page?.invitations ?? [], query);
  const shownConversations = conversationsMatching(conversations, query);
  const noMatch = page !== null && !isBlankConversationSearch(query) && invitations.length === 0 && shownConversations.length === 0;
  // Croquis 58 : le nombre de demandes en attente ; la dernière acceptée ou refusée, l'écran revient sur « Principal ».
  const requestCount = page?.invitations.length ?? 0;
  const shownBox: MessagesBox = box === "requests" && requestCount > 0 ? "requests" : "main";
  // Relecture finale du build 12 : revenu sur « Principal » faute de demandes, l'écran y reste ; une demande arrivée plus
  // tard (relecture au retour sur l'onglet) ne rouvre pas « Demandes » d'elle-même.
  if (box === "requests" && page !== null && requestCount === 0) setBox("main");
  const boxes =
    searching || requestCount === 0 ? null : (
      <View style={styles.boxes} testID="messages-pastilles">
        <ProfileTabs
          testID="messages-onglets"
          label={t.messages.boxesLabel}
          options={[
            { value: "main", label: t.messages.main },
            { value: "requests", label: t.messages.requests, accessibilityLabel: t.messages.requestsLabel(requestCount), badge: <View style={styles.requestBadge}><Text style={styles.requestBadgeLabel} allowFontScaling={false}>{requestCount}</Text></View> },
          ]}
          value={shownBox}
          onChange={(next) => {
            setBox(next);
            list.current?.scrollTo({ y: 0, animated: false });
          }}
        />
      </View>
    );
  const invitationRows = invitations.map((summary, index) => (
    <ConversationRow key={summary.id} summary={summary} onPress={() => open(summary)} separator={index < invitations.length - 1} actions={rowActions(summary)} />
  ));
  const conversationRows = shownConversations.map((summary, index) => (
    <ConversationRow
      key={summary.id}
      summary={summary}
      onPress={() => open(summary)}
      separator={index < shownConversations.length - 1}
      actions={rowActions(summary)}
    />
  ));

  // Le champ du croquis 53, au-dessus de la liste ; en haut de l'écran pendant la recherche, « Annuler » à sa droite.
  const searchField = (
    <View style={[styles.searchRow, searching ? styles.searchRowTop : null]}>
      <View style={styles.searchBar}>
        <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
        <TextInput
          style={styles.searchInput}
          placeholder={t.messages.search}
          placeholderTextColor={color.acierSurPlinthe}
          value={query}
          onChangeText={setQuery}
          onFocus={startSearch}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          // Un champ de recherche, jamais la bulle « Remplir » d'iOS ni le remplissage d'Android.
          textContentType="none"
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="search"
          keyboardAppearance={getActiveScheme()}
          accessibilityLabel={t.messages.searchLabel}
          testID="messages-recherche"
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => setQuery("")}
            style={({ pressed }) => [styles.clear, pressed ? pressedStyle : null]}
            accessibilityRole="button"
            accessibilityLabel={t.wishlist.clearSearch}
          >
            <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
          </Pressable>
        ) : null}
      </View>
      {searching ? (
        <Pressable onPress={() => cancelRef.current()} style={withPressed(styles.cancel)} accessibilityRole="button" testID="messages-recherche-annuler">
          <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* La racine de l'onglet (croquis 53) : le grand titre à gauche, le crayon à droite ; pendant la recherche, le
          champ prend sa place en haut de l'écran. */}
      {searching ? null : (
        <TabRootHeader
          title={t.messages.title}
          scrolled={scrolled}
          right={
            <Pressable
              onPress={() => router.push("/choisir-conversation")}
              style={withPressed(styles.compose)}
              accessibilityRole="button"
              accessibilityLabel={t.messages.newMessage}
              testID="nouveau-message"
            >
              <ComposeIcon size={COMPOSE_ICON_SIZE} tint={color.encre} />
            </Pressable>
          }
        />
      )}
      {page === null && error ? (
        <LoadFailure message={error} onRetry={() => void load().catch(() => {})} />
      ) : (
        <ScrollView
          ref={list}
          contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
          scrollIndicatorInsets={{ bottom: tabBarSpace }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          // Retours du build 11 (point 9) : le premier chargement est cette même roue, en haut de la liste déjà posée
          // (components/refresh-control.tsx), plus des silhouettes au milieu.
          refreshControl={searching ? undefined : <AppRefreshControl refreshing={refreshing} loading={page === null} onRefresh={handleRefresh} />}
          {...scrollProps}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        >
          {/* Rien à chercher dans une liste vide : le champ n'y est pas. */}
          {isEmpty ? null : searchField}
          {isEmpty ? null : boxes}
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
          {page === null ? (
            <FirstLoadPlaceholder />
          ) : isEmpty ? (
            // Analyse « expérience », n° 21 (un écran vide qui montre ce qu'on y gagne, dans le modèle du croquis 26) : la
            // phrase dit ce qui arrivera ici ; sa seule action est « Nouveau message » (croquis 43 : le choix de la
            // personne, le même que le crayon de la barre), plus besoin de passer par un profil.
            <EmptyState
              icon={<MessagesIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
              title={t.messages.emptyTitle}
              message={t.messages.emptyBody}
              action={{ label: t.messages.newMessage, onPress: () => router.push("/choisir-conversation"), testID: "messages-vide-nouveau" }}
            />
          ) : noMatch ? (
            // Croquis 53 : rien ne répond aux mots tapés ; « Annuler » rend la liste.
            <EmptyState title={t.messages.searchEmpty} />
          ) : searching ? (
            // Pendant une recherche (croquis 53) : les demandes puis les conversations qui répondent aux mots tapés.
            <>
              {invitations.length > 0 ? (
                <View style={styles.section} testID="invitations">
                  <Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={overlineMaxScale(t.messages.invitations, contentWidth(windowWidth))}>
                    {t.messages.invitations}
                  </Text>
                  {invitationRows}
                </View>
              ) : null}
              {shownConversations.length > 0 ? (
                <View style={styles.section}>
                  {invitations.length > 0 ? (
                    <Text style={styles.sectionTitle} accessibilityRole="header" maxFontSizeMultiplier={overlineMaxScale(t.messages.conversations, contentWidth(windowWidth))}>
                      {t.messages.conversations}
                    </Text>
                  ) : null}
                  {conversationRows}
                </View>
              ) : null}
            </>
          ) : shownBox === "requests" ? (
            // Croquis 58, « Demandes » : la phrase du croquis, puis les invitations reçues.
            <View style={styles.section} testID="invitations">
              <Text style={styles.hint}>{t.messages.invitationsHint}</Text>
              {invitationRows}
            </View>
          ) : shownConversations.length === 0 ? (
            // Croquis 58, « Principal » sans conversation (seulement des demandes) : l'écran vide commun, et « Nouveau message ».
            <EmptyState
              icon={<MessagesIcon size={EMPTY_ICON_SIZE} tint={color.acier} strokeWidth={EMPTY_ICON_STROKE} />}
              title={t.messages.emptyTitle}
              message={t.messages.emptyBody}
              action={{ label: t.messages.newMessage, onPress: () => router.push("/choisir-conversation"), testID: "messages-vide-nouveau" }}
            />
          ) : (
            // Croquis 58, « Principal » : vos conversations, invitations envoyées comprises, puis les plus anciennes.
            <>
              <View style={styles.section}>{conversationRows}</View>
              {moreError ? <ErrorMessage style={styles.error}>{moreError}</ErrorMessage> : null}
              {nextCursor ? <Button variant="secondary" label={t.messages.loadMore} onPress={loadMore} loading={loadingMore} style={styles.loadMore} /> : null}
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

/** Le crayon du croquis 43 : 24 points (la taille des icônes de rangée, R31), dans les 44 de la place de droite. */
const COMPOSE_ICON_SIZE = 24;
/** Sa zone de 44 pt dépasse dans la marge : le bord du crayon rejoint celui du contenu (comme les icônes du Fil). */
const COMPOSE_EDGE = -(size.touchTarget - COMPOSE_ICON_SIZE) / 2;

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  compose: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center", marginRight: COMPOSE_EDGE },
  content: { paddingHorizontal: space.md, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginBottom: space.md },
  section: { marginBottom: space.md },
  // « INVITATIONS », « CONVERSATIONS » : les surtitres du croquis.
  sectionTitle: { ...surtitre, color: color.acier, marginTop: space.sm, marginBottom: space.xs },
  // Croquis 58 : la phrase des demandes, au-dessus de leurs lignes.
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginTop: space.xs, marginBottom: space.xs },
  // Croquis 58 : les deux pastilles, sous le champ.
  boxes: { marginHorizontal: -space.md, marginBottom: space.xs },
  requestBadge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: "center", justifyContent: "center", backgroundColor: color.repere },
  requestBadgeLabel: { fontSize: font.label, lineHeight: 16, fontWeight: "600", color: color.surRepere },
  loadMore: { alignSelf: "center" },
  // Le champ et « Annuler », comme le choix de la personne (choisir-conversation.tsx) : plein, coins de 12, la loupe,
  // la croix.
  searchRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: space.sm },
  // En haut de l'écran (le titre effacé) : un peu d'air sous l'heure.
  searchRowTop: { paddingTop: space.sm },
  searchBar: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: size.touchTarget,
    backgroundColor: color.plinthe,
    borderRadius: radius.field,
    borderCurve: "continuous",
    paddingLeft: 12,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: font.secondary, color: color.encre, paddingVertical: space.sm },
  clear: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center" },
  cancelLabel: { fontSize: font.body, lineHeight: lineHeight.body, color: color.encre },
}));
