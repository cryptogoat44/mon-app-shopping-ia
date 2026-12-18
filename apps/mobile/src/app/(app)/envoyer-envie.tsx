import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { PublicProfile } from "@monapp/shared-types";
import { ApiError, searchUsers, sendPiece } from "@/lib/api";
import { useBackGesture } from "@/lib/use-back-gesture";
import { loadErrorMessage } from "@/lib/load-error";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useToast } from "@/lib/toast-context";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { CloseIcon, SearchIcon } from "@/components/icons";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorMessage } from "@/components/error-message";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { Skeleton } from "@/components/skeleton";
// Le mouvement de la recherche de profils du Fil : l'étirement, ou le fondu seul de « Réduire les animations ».
import { EXPAND, FADE_ONLY } from "@/components/profile-search";
import { themedStyles } from "@/theme/themed-styles";
import { t } from "@/i18n";
import { Avatar } from "@/components/avatar";

// Envoyer une envie à une personne sur Spotto (lot 5, 5.C) : un geste
// volontaire, vers une personne choisie. Le serveur applique son réglage
// « Qui peut m'envoyer des pièces », les blocages et la limite de débit ; un
// refus est expliqué sans dire pourquoi la personne refuse.
// Charte d'homogénéité (16 décembre 2026, règles R5, R6, R9, R11, R16, R24, R25 ; décision du fondateur : « une
// application homogène, élégante… ») :
// - la barre commune des écrans poussés (« ‹ » de 44 pt, le titre en 16 pt demi-gras) ;
// - toucher le champ ouvre la recherche en haut de l'écran, comme celle du Fil et de Spotter : la barre, le titre et
//   l'explication s'effacent dans un seul mouvement (un fondu sous « Réduire les animations »), le champ monte, et
//   « Annuler » à sa droite efface les mots et rend l'écran ; pendant la recherche, ni le geste de retour par le bord
//   ni le retour d'Android ne quittent l'écran (« Annuler » d'abord) ;
// - les résultats ont la ligne de la recherche du Fil (photo de 48 pt, sans filet) et « Envoyer » est le bouton
//   compact commun, qui tourne sur place pendant l'envoi ; pendant la recherche, des lignes-squelettes ; aucun
//   résultat : l'écran vide commun.
export default function SendPieceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  const reduceMotion = useReduceMotion();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicProfile[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);
  const { scrolled, scrollProps } = useScrolledUnder();
  // La recherche reste en haut tant qu'un mot est tapé (jamais un filtre invisible).
  const searching = searchOpen || query.length > 0;
  // Pendant la recherche, revenir passe par « Annuler » (R6) ; sinon, le geste de l'écran (lot 6, point 66 : n'importe
  // où à partir d'iOS 26, lib/back-gesture.ts).
  useBackGesture(!searching);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  function goBack() {
    if (router.canGoBack()) router.back();
    else if (id) router.replace({ pathname: "/envie", params: { id } });
    else router.replace("/profile");
  }

  function handleSearch(text: string) {
    setQuery(text);
    setError(null);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!text.trim()) {
      requestIdRef.current += 1;
      setResults(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      const thisRequestId = ++requestIdRef.current;
      try {
        const data = await searchUsers(text.trim());
        if (thisRequestId === requestIdRef.current) setResults(data);
      } catch (e) {
        if (thisRequestId === requestIdRef.current) setError(loadErrorMessage(e, t.sendPiece.searchError));
      } finally {
        if (thisRequestId === requestIdRef.current) setLoading(false);
      }
    }, 350);
  }

  function nextLayout() {
    if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND);
  }

  /** Le champ touché : la recherche monte en haut de l'écran. */
  function startSearch() {
    if (searchOpen) return;
    nextLayout();
    setSearchOpen(true);
  }

  /** « Annuler » (et le retour d'Android) : les mots sont effacés, l'écran revient. */
  const cancelRef = useRef(() => {});
  cancelRef.current = () => {
    Keyboard.dismiss();
    nextLayout();
    handleSearch("");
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

  async function handleSend(person: PublicProfile) {
    if (!id || sendingTo) return;
    setSendingTo(person.id);
    setError(null);
    try {
      await sendPiece(id, person.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.sendPiece.sent(person.displayName));
      goBack();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : loadErrorMessage(e, t.sendPiece.sendError));
      setSendingTo(null);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      {searching ? null : (
        <>
          <PushedHeader onBack={goBack} title={t.sendPiece.title} backLabel={t.sendPiece.back} />
          <Text style={styles.hint}>{t.sendPiece.hint}</Text>
        </>
      )}
      {/* Build 11 (revue des champs, 14 décembre 2026) : un champ de recherche, jamais la bulle « Remplir » d'iOS. */}
      <View style={[styles.searchRow, scrolled ? styles.searchRowScrolled : null]}>
        <View style={styles.searchBar}>
          <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
          <TextInput
            style={styles.searchInput}
            placeholder={t.sendPiece.searchLabel}
            placeholderTextColor={color.acierSurPlinthe}
            value={query}
            onChangeText={handleSearch}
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
            // Lot « simplicité » : plus de clavier d'office ; il s'ouvre quand le membre touche le champ.
            accessibilityLabel={t.sendPiece.searchLabel}
            testID="envoyer-envie-recherche"
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => handleSearch("")}
              style={({ pressed }) => [styles.clear, pressed ? pressedStyle : null]}
              accessibilityRole="button"
              accessibilityLabel={t.wishlist.clearSearch}
            >
              <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
            </Pressable>
          ) : null}
        </View>
        {searching ? (
          <Pressable onPress={() => cancelRef.current()} style={({ pressed }) => [styles.cancel, pressed ? pressedStyle : null]} accessibilityRole="button" testID="envoyer-envie-annuler">
            <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
          </Pressable>
        ) : null}
      </View>
      {/* Clavier ouvert, les derniers membres trouvés restent atteignables au-dessus de lui ; glisser la liste le range. */}
      <ScrollView
        {...scrollProps}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
        {loading ? (
          // Des lignes de la forme des résultats (R25), le temps de la recherche.
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.row}>
                <Skeleton style={styles.avatarSkeleton} />
                <View style={styles.rowText}>
                  <Skeleton style={styles.nameSkeleton} />
                  <Skeleton style={styles.handleSkeleton} />
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {!loading && results?.length === 0 ? <EmptyState title={t.sendPiece.empty} /> : null}

        {loading
          ? null
          : results?.map((person) => (
              <View key={person.id} style={styles.row}>
                <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={48} />
                <View style={styles.rowText}>
                  <Text style={styles.displayName} numberOfLines={1}>
                    {person.displayName}
                  </Text>
                  <Text style={styles.username} numberOfLines={1}>
                    @{person.username}
                  </Text>
                </View>
                <Button
                  size="compact"
                  label={t.sendPiece.send}
                  accessibilityLabel={t.sendPiece.sendTo(person.displayName)}
                  onPress={() => handleSend(person)}
                  loading={sendingTo === person.id}
                  disabled={sendingTo !== null && sendingTo !== person.id}
                />
              </View>
            ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, paddingHorizontal: space.md, paddingTop: space.xs, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  // Le champ, à la largeur du contenu (480 au plus) ; le filet dessous seulement quand la liste passe dessous (R32).
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    maxWidth: size.contentMaxWidth,
    alignSelf: "center",
    width: "100%",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.porcelaine,
  },
  searchRowScrolled: { borderBottomColor: color.filet },
  // Le champ de Spotter en haut de l'écran (components/recent-searches.tsx, croquis 14) : plein, coins de 12.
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
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginTop: space.sm, marginBottom: space.sm },
  // La ligne de la recherche du Fil (components/profile-search.tsx) : 68 pt, photo de 48, aucun filet.
  row: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  displayName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  username: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  avatarSkeleton: { width: 48, height: 48, borderRadius: radius.full },
  nameSkeleton: { width: "55%", height: 13, marginBottom: space.xs },
  handleSkeleton: { width: "35%", height: 11 },
}));
