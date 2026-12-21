import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import type { ConversationSummary, PublicProfile } from "@monapp/shared-types";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { fetchConversations, searchUsers } from "@/lib/api";
import { useBackGesture } from "@/lib/use-back-gesture";
import { loadErrorMessage } from "@/lib/load-error";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { ConversationRow } from "@/components/conversation-row";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { LoadFailure } from "@/components/load-failure";
import { AppRefreshControl } from "@/components/refresh-control";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { Skeleton } from "@/components/skeleton";
// Le mouvement de la recherche de profils du Fil : l'étirement, ou le fondu seul de « Réduire les animations ».
import { EXPAND, FADE_ONLY } from "@/components/profile-search";
import { themedStyles } from "@/theme/themed-styles";
import { Avatar } from "@/components/avatar";

// « Envoyer dans une conversation » (lot messages), depuis une envie
// (`wishId`), ou « Envoyer à un ami » depuis l'écran Résultat (`matchId`, une
// proposition d'une de vos recherches) : le choix d'une conversation ouverte,
// ou d'une autre personne (recherche par nom) pour une nouvelle conversation.
// La carte y est jointe, la personne peut ajouter un mot avant d'envoyer
// (écran de la conversation, qui applique les règles d'invitation).
// Lot « messages, plus de confort » : ou une publication du fil (`postId`),
// que la personne choisie ne verra que si elle a le droit de la voir.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - la barre commune des écrans poussés (« ‹ » de 44 pt, le titre en 16 pt demi-gras, R11), un filet dessous quand la
//   liste passe dessous (R32) ; tirer pour relire les conversations (R24) ; pendant leur lecture, des lignes de la
//   forme d'une conversation (R25, comme la liste des messages) ; un échec, avec « Réessayer » (R16) ;
// - toucher le champ ouvre la recherche en haut de l'écran, comme celle du Fil, de Spotter et d'« Envoyer à… » (R5) :
//   la barre, le titre, les conversations s'effacent dans un seul mouvement (un fondu sous « Réduire les animations »),
//   le champ monte, et « Annuler » à sa droite efface les mots et rend l'écran ; pendant la recherche, ni le geste de
//   retour par le bord ni le retour d'Android ne quittent l'écran (« Annuler » d'abord, R6) ;
// - les résultats ont la ligne de la recherche du Fil (photo de 48 pt, sans filet) ; aucun résultat : l'écran vide
//   commun.
// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience », point
// 22) : ouvert SANS carte jointe par le crayon « Nouveau message » de la liste des conversations, c'est le choix de la
// personne à qui écrire (« écrire à quelqu'un sans passer par son profil ») : le titre « Nouveau message », le champ
// « Rechercher un profil » en premier (le même champ, la même montée en haut de l'écran), puis les conversations
// ouvertes en raccourci ; chaque ligne se lit « Écrire à … » ; la conversation choisie s'ouvre, sans rien de joint.
export default function ChooseConversationScreen() {
  const { wishId, matchId, postId } = useLocalSearchParams<{ wishId?: string; matchId?: string; postId?: string }>();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const people = usePeopleSearch();
  const { scrolled, scrollProps } = useScrolledUnder();
  const list = useRef<ScrollView>(null);
  // La recherche reste en haut tant qu'un mot est tapé (jamais un filtre invisible).
  const searching = searchOpen || people.query.length > 0;
  // Pendant la recherche, revenir passe par « Annuler » (R6) ; sinon, le geste de l'écran (lot 6, point 66 : n'importe
  // où à partir d'iOS 26, lib/back-gesture.ts).
  useBackGesture(!searching);
  // La carte suit la personne choisie jusqu'à l'écran de la conversation (une seule à la fois).
  const attached = wishId ? { wishId } : matchId ? { matchId } : postId ? { postId } : {};
  // Croquis 43 : aucune carte à envoyer, c'est « Nouveau message » (le crayon de la liste des conversations).
  const compose = !wishId && !matchId && !postId;
  /** Le nom lu d'une ligne : « Écrire à … » pour un nouveau message, « Envoyer à … » avec une carte jointe. */
  const rowLabel = (name: string) => (compose ? t.messages.messageButtonLabel(name) : t.messages.chooseLabel(name));

  const loadConversations = useCallback(
    () =>
      fetchConversations()
        .then((page) => {
          setConversations(page.conversations.filter((summary) => summary.state === "open"));
          setError(null);
        })
        .catch((e) => setError(loadErrorMessage(e, t.messages.loadError))),
    []
  );

  useFocusEffect(
    useCallback(() => {
      void loadConversations();
    }, [loadConversations])
  );

  async function refresh() {
    setRefreshing(true);
    await loadConversations();
    setRefreshing(false);
  }

  function goBack() {
    if (router.canGoBack()) router.back();
    else if (wishId) router.replace({ pathname: "/envie", params: { id: wishId } });
    else if (compose) router.replace("/messages");
    else router.replace("/profile");
  }

  function nextLayout() {
    if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND);
  }

  /** Le champ touché : la recherche monte en haut de l'écran (ce qui est au-dessus de lui s'efface). */
  function startSearch() {
    if (searchOpen) return;
    nextLayout();
    setSearchOpen(true);
    list.current?.scrollTo({ y: 0, animated: false });
  }

  /** « Annuler » (et le retour d'Android) : les mots sont effacés, l'écran revient. */
  const cancelRef = useRef(() => {});
  cancelRef.current = () => {
    Keyboard.dismiss();
    nextLayout();
    people.search("");
    setSearchOpen(false);
  };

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

  // Toujours le même champ (il garde le clavier) : sous les conversations, puis en haut pendant la recherche ; pour un
  // nouveau message (croquis 43), en premier, au-dessus des conversations.
  const searchField = (
    <View style={styles.searchRow}>
      <View style={styles.searchBar}>
        <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
        <TextInput
          style={styles.searchInput}
          placeholder={t.messages.chooseSearchLabel}
          placeholderTextColor={color.acierSurPlinthe}
          value={people.query}
          onChangeText={people.search}
          onFocus={startSearch}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          // Build 11 : un champ de recherche, jamais la bulle « Remplir » d'iOS ni le remplissage d'Android.
          textContentType="none"
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="search"
          keyboardAppearance={getActiveScheme()}
          accessibilityLabel={t.messages.chooseSearchLabel}
          testID="choisir-conversation-recherche"
        />
        {people.query.length > 0 ? (
          <Pressable
            onPress={() => people.search("")}
            style={({ pressed }) => [styles.clear, pressed ? pressedStyle : null]}
            accessibilityRole="button"
            accessibilityLabel={t.wishlist.clearSearch}
          >
            <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
          </Pressable>
        ) : null}
      </View>
      {searching ? (
        <Pressable onPress={() => cancelRef.current()} style={withPressed(styles.cancel)} accessibilityRole="button" testID="choisir-conversation-annuler">
          <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.screen}>
      {searching ? null : <PushedHeader onBack={goBack} title={compose ? t.messages.newMessage : t.messages.chooseTitle} backLabel={t.messages.back} scrolled={scrolled} />}
      {/* Build 11 (revue des champs, décision du fondateur du 14 décembre 2026) : au clavier, la liste se range au-dessus
          du champ en un seul mouvement ; glisser la liste range le clavier (R24). */}
      <ScrollView
        ref={list}
        {...scrollProps}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        refreshControl={searching ? undefined : <AppRefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {compose ? searchField : null}
        {searching ? null : (
          <>
            {/* Nouveau message (croquis 43) : rien à joindre, donc rien à expliquer ; les conversations ouvertes viennent
                sous le champ, en raccourci, avec leur surtitre. */}
            {compose ? (
              conversations && conversations.length > 0 ? (
                <Text style={[styles.sectionTitle, styles.sectionTitleCompose]} accessibilityRole="header">
                  {t.messages.conversations}
                </Text>
              ) : null
            ) : (
              <Text style={styles.hint}>{postId ? t.messageActions.chooseHintPost : matchId ? t.messages.chooseHintPiece : t.messages.chooseHint}</Text>
            )}
            {error ? (
              <LoadFailure message={error} onRetry={() => void loadConversations()} />
            ) : conversations === null ? (
              // Des lignes de la forme d'une conversation (R25), comme la liste des messages.
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {[0, 1, 2].map((index) => (
                  <View key={index} style={styles.skeletonRow}>
                    <Skeleton style={styles.conversationAvatarSkeleton} />
                    <Skeleton style={styles.conversationLineSkeleton} />
                  </View>
                ))}
              </View>
            ) : conversations.length === 0 ? (
              // Nouveau message : le champ est déjà au-dessus, aucune phrase à ajouter.
              compose ? null : <Text style={styles.empty}>{t.messages.chooseEmpty}</Text>
            ) : (
              conversations.map((summary, index) => (
                <ConversationRow
                  key={summary.id}
                  summary={summary}
                  label={rowLabel(summary.other.displayName)}
                  separator={index < conversations.length - 1}
                  onPress={() => router.replace({ pathname: "/conversation", params: { id: summary.id, ...attached } })}
                />
              ))
            )}

            {/* Une nouvelle conversation : la personne est cherchée par son nom ; l'écran de la
                conversation dit si le premier message sera une invitation, ou s'il n'est pas possible. */}
            {compose ? null : (
              <Text style={styles.sectionTitle} accessibilityRole="header">
                {t.messages.chooseSomeoneElse}
              </Text>
            )}
          </>
        )}
        {compose ? null : searchField}
        {people.error ? <ErrorMessage style={styles.error}>{people.error}</ErrorMessage> : null}
        {people.loading ? (
          // Des lignes de la forme des résultats (R25), le temps de la recherche.
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[0, 1].map((index) => (
              <View key={index} style={styles.person}>
                <Skeleton style={styles.avatarSkeleton} />
                <View style={styles.personText}>
                  <Skeleton style={styles.nameSkeleton} />
                  <Skeleton style={styles.handleSkeleton} />
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {!people.loading && people.results?.length === 0 ? <EmptyState title={t.messages.chooseSearchEmpty} /> : null}
        {people.loading
          ? null
          : people.results?.map((person) => (
              <Pressable
                key={person.id}
                style={withPressed(styles.person)}
                onPress={() => router.replace({ pathname: "/conversation", params: { userId: person.id, ...attached } })}
                accessibilityRole="button"
                accessibilityLabel={rowLabel(person.displayName)}
              >
                <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={48} />
                <View style={styles.personText}>
                  <Text style={styles.displayName} numberOfLines={1}>
                    {person.displayName}
                  </Text>
                  <Text style={styles.username} numberOfLines={1}>
                    @{person.username}
                  </Text>
                </View>
              </Pressable>
            ))}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Recherche d'une personne par son nom, 350 ms après la dernière frappe ;
 * seule la réponse de la dernière recherche est gardée. */
function usePeopleSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicProfile[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    []
  );

  function search(text: string) {
    setQuery(text);
    setError(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const thisRequestId = ++requestIdRef.current;
    if (!text.trim()) {
      setResults(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(() => {
      searchUsers(text.trim())
        .then((found) => {
          if (thisRequestId === requestIdRef.current) setResults(found);
        })
        .catch((e) => {
          if (thisRequestId === requestIdRef.current) setError(loadErrorMessage(e, t.messages.chooseSearchError));
        })
        .finally(() => {
          if (thisRequestId === requestIdRef.current) setLoading(false);
        });
    }, 350);
  }

  return { query, results, loading, error, search };
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  // R19 : 16 pt de marge, la largeur du contenu gardée sur le site.
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingTop: space.xs, marginBottom: space.sm },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.sm, marginBottom: space.sm },
  empty: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginTop: space.md },
  sectionTitle: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.encre, marginTop: space.xl, marginBottom: space.sm },
  // Nouveau message (croquis 43) : « Conversations » juste sous le champ, sans le grand blanc d'une seconde section.
  sectionTitleCompose: { marginTop: space.md },
  // La ligne d'une conversation à venir (app/(app)/(tabs)/messages.tsx) : 76 pt, photo de 52.
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 76 },
  conversationAvatarSkeleton: { width: 52, height: 52, borderRadius: radius.full },
  conversationLineSkeleton: { width: "60%", height: 13 },
  // Le champ et « Annuler », comme « Envoyer à… » (envoyer-envie.tsx) : plein, coins de 12, la loupe, la croix.
  searchRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: space.sm },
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
  // La ligne de la recherche du Fil (components/profile-search.tsx) : 68 pt, photo de 48, aucun filet.
  person: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12 },
  personText: { flex: 1, minWidth: 0, gap: 2 },
  displayName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  username: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  avatarSkeleton: { width: 48, height: 48, borderRadius: radius.full },
  nameSkeleton: { width: "55%", height: 13, marginBottom: space.xs },
  handleSkeleton: { width: "35%", height: 11 },
}));
