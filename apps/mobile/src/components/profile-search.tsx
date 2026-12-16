import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import type { FollowState, PublicProfile } from "@monapp/shared-types";
import { ApiError, followUser, unfollowUser } from "@/lib/api";
import { color, font, radius, size, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { t } from "@/i18n";
import { Avatar } from "@/components/avatar";
import { AccountSuggestions } from "@/components/account-suggestions";
import { CloseIcon, MoreIcon } from "@/components/icons";
import { ErrorMessage } from "@/components/error-message";
import { ReportBlockMenu } from "@/components/report-block-menu";
import { followActionFor, followButton, followStateOf } from "@/lib/follow-state";
import { profileSearchQuery } from "@/lib/people-search-query";
import { useToast } from "@/lib/toast-context";
import { usePeopleSearch } from "@/lib/use-people-search";
import { useRecentProfiles } from "@/lib/use-recent-profiles";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import type { RecentProfile } from "@/lib/recent-profiles";

// Build 11 (croquis « Rechercher un profil, sur place », validé par le
// fondateur le 14 décembre 2026) : la pastille « Rechercher un profil » du Fil
// s'ouvre sur place, sans changer d'écran. Elle s'étire sur toute la ligne du
// titre, « Annuler » à sa droite, le clavier levé ; les résultats paraissent
// dessous, puis « Récents » : les profils ouverts depuis la recherche, gardés
// sur ce téléphone seulement (lib/recent-profiles.ts), 10 au plus, pour ce
// compte, chacun retirable (×), tous par « Tout effacer ». La recherche est
// celle de l'écran « Rechercher un profil » (lib/use-people-search.ts), qui
// reste pour les autres chemins et les liens. « Réduire les animations » :
// la pastille ne s'étire pas, la recherche paraît en fondu.

/** L'étirement de la pastille (et le fondu de ce qui paraît ou s'en va). Build 11, troisième vague : aussi celui de la
 * recherche des Envies, qui monte en haut de l'écran (components/wishlist-tools.tsx). */
export const EXPAND = LayoutAnimation.create(240, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity);
/** « Réduire les animations » : rien ne bouge, ce qui paraît ou s'en va passe en fondu. */
export const FADE_ONLY = {
  duration: 200,
  create: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
  delete: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
};

/** La recherche de profils du Fil : fermée (la pastille) ou ouverte sur place. */
export function useProfileSearch() {
  const reduceMotion = useReduceMotion();
  const [active, setActive] = useState(false);
  const search = usePeopleSearch();
  // Lus seulement à l'ouverture : rien n'est lu sur le téléphone tant que la recherche reste fermée.
  const recents = useRecentProfiles(active);

  function nextLayout() {
    if (Platform.OS !== "web") LayoutAnimation.configureNext(reduceMotion ? FADE_ONLY : EXPAND);
  }

  /** Toucher la pastille. */
  function start() {
    if (active) return;
    nextLayout();
    setActive(true);
  }

  /** « Annuler » (et le retour d'Android) : les mots sont effacés, le Fil revient. */
  function stop() {
    Keyboard.dismiss();
    nextLayout();
    search.clear();
    setActive(false);
  }

  return { ...search, active, start, stop, recents };
}

export type ProfileSearch = ReturnType<typeof useProfileSearch>;

/** Le champ, dans la pastille étirée. Jamais la bulle « Remplir » d'iOS : rien à remplir ici. */
export function ProfileSearchInput({ search }: { search: ProfileSearch }) {
  return (
    <>
      <TextInput
        style={styles.input}
        value={search.query}
        onChangeText={search.onChangeText}
        placeholder={t.feed.searchProfiles}
        placeholderTextColor={color.acierSurPlinthe}
        accessibilityLabel={t.peopleSearch.label}
        // Ouverte par un toucher sur la pastille : le clavier vient avec elle.
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        textContentType="none"
        autoComplete="off"
        importantForAutofill="no"
        returnKeyType="search"
        maxLength={60}
        testID="fil-recherche-champ"
      />
      {search.query.length > 0 ? (
        <Pressable onPress={search.clear} style={styles.clear} accessibilityRole="button" accessibilityLabel={t.retrouverPieces.historySearchClear}>
          <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
        </Pressable>
      ) : null}
    </>
  );
}

/** « Annuler », à droite de la pastille étirée. */
export function ProfileSearchCancel({ search }: { search: ProfileSearch }) {
  return (
    <Pressable onPress={search.stop} style={styles.cancel} accessibilityRole="button" testID="fil-recherche-annuler">
      <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
    </Pressable>
  );
}

/** Un résultat : le profil (photo, nom, @pseudo), le bouton d'abonnement à trois états, et « ••• » (Signaler, Bloquer). */
function ResultRow({ person, onOpenProfile, onOpenMenu }: { person: PublicProfile; onOpenProfile: () => void; onOpenMenu: () => void }) {
  // Suivre, Demandé (compte privé : demande en attente) ou Suivi(e), comme l'écran « Rechercher un profil ».
  const [state, setState] = useState<FollowState>(followStateOf(person));
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();

  async function handleToggle() {
    setBusy(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      if (followActionFor(state) === "follow") setState(await followUser(person.id, "search"));
      else {
        await unfollowUser(person.id);
        setState("none");
      }
    } catch (e) {
      // Une limite dépassée le dit ; le reste laisse le bouton tel quel, à retoucher.
      if (e instanceof ApiError && e.status === 429) showToast(e.message);
    } finally {
      setBusy(false);
    }
  }

  const button = followButton(state, t.peopleSearch.following);
  return (
    <View style={styles.resultRow}>
      <Pressable onPress={onOpenProfile} style={styles.person} accessibilityRole="link" accessibilityLabel={t.common.viewProfile(person.displayName)}>
        <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={48} />
        <View style={styles.personText}>
          <Text style={styles.resultName} numberOfLines={1}>
            {person.displayName}
          </Text>
          <Text style={styles.handle} numberOfLines={1}>
            @{person.username}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={handleToggle}
        disabled={busy}
        hitSlop={6}
        style={[styles.follow, button.primary ? styles.followPrimary : null]}
        accessibilityRole="button"
        accessibilityLabel={button.label}
        accessibilityHint={button.hint}
      >
        <Text style={[styles.followLabel, button.primary ? styles.followPrimaryLabel : null]}>{button.label}</Text>
      </Pressable>
      {/* Relecture du build 11 : signaler ou bloquer un compte directement depuis les résultats, comme sur l'écran
          « Rechercher un profil » que cette recherche remplace dans le Fil (règle 1.2 d'Apple). */}
      <Pressable onPress={onOpenMenu} style={styles.more} accessibilityRole="button" accessibilityLabel={t.common.moreOptions}>
        <MoreIcon size={18} tint={color.acier} />
      </Pressable>
    </View>
  );
}

/** Un profil récent : photo, nom, @pseudo, et la croix qui le retire. */
function RecentRow({ person, onOpenProfile, onRemove }: { person: RecentProfile; onOpenProfile: () => void; onRemove: () => void }) {
  return (
    <View style={styles.recentRow}>
      <Pressable onPress={onOpenProfile} style={styles.person} accessibilityRole="link" accessibilityLabel={t.common.viewProfile(person.displayName)}>
        <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={44} />
        <View style={styles.personText}>
          <Text style={styles.recentName} numberOfLines={1}>
            {person.displayName}
          </Text>
          <Text style={styles.handle} numberOfLines={1}>
            @{person.username}
          </Text>
        </View>
      </Pressable>
      <Pressable onPress={onRemove} style={styles.remove} accessibilityRole="button" accessibilityLabel={t.peopleSearch.recentRemove(person.displayName)}>
        <CloseIcon size={14} tint={color.acier} />
      </Pressable>
    </View>
  );
}

/** Sous la ligne du titre, par-dessus le Fil (`top` : le bas de cette ligne) : résultats, puis « Récents ».
 * `hiddenIds` : les comptes bloqués depuis le Fil ; `onBlocked` : un compte bloqué d'ici (le Fil retire ses publications). */
export function ProfileSearchPanel({
  search,
  top,
  bottomSpace,
  hiddenIds,
  onBlocked,
}: {
  search: ProfileSearch;
  top: number;
  bottomSpace: number;
  hiddenIds: string[];
  onBlocked: (userId: string) => void;
}) {
  const router = useRouter();
  const { results, loading, error, recents } = search;
  // Le compte du « ••• » touché : le menu « Signaler / Bloquer » existant.
  const [menuUserId, setMenuUserId] = useState<string | null>(null);

  // Android : le bouton retour ferme la recherche (comme « Annuler »), seulement tant que le Fil est à l'écran
  // (relecture du build 11). La recherche reste ouverte sous le profil ouvert, ou sous un autre onglet : là, le retour
  // fait son travail habituel, et la recherche est toujours là au retour, avec ses mots. Android appelle d'abord
  // l'écouteur inscrit en dernier : celui-ci, inscrit à chaque retour sur le Fil, passe avant celui d'expo-router.
  const stopRef = useRef(search.stop);
  stopRef.current = search.stop;
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        stopRef.current();
        return true;
      });
      return () => subscription.remove();
    }, [])
  );

  /** Un profil ouvert depuis la recherche rejoint « Récents » (en tête). */
  function open(person: RecentProfile) {
    recents.remember(person);
    // Le profil s'ouvre clavier rangé ; au retour, la recherche est là, avec ses mots.
    Keyboard.dismiss();
    router.push({ pathname: "/profil", params: { id: person.id } });
  }

  /** Un compte bloqué d'ici quitte les résultats et « Récents » ; le Fil retire ses publications et ses suggestions. */
  function handleBlocked(userId: string) {
    search.dropResult(userId);
    recents.forget(userId);
    onBlocked(userId);
  }

  // Relecture du build 11 : un compte bloqué ne reste pas dans « Récents » (ni son nom ni sa photo).
  const recentShown = recents.profiles.filter((person) => !hiddenIds.includes(person.id));
  const emptyField = profileSearchQuery(search.query) === "";
  return (
    <View style={[styles.panel, { top }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        scrollIndicatorInsets={{ bottom: bottomSpace }}
        // Clavier levé, le premier toucher ouvre un profil ou suit ; glisser la liste range le clavier.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
        {loading ? <ActivityIndicator color={color.encre} style={styles.loader} /> : null}
        {results?.length === 0 && !loading ? (
          <Text style={styles.empty} accessibilityLiveRegion="polite">
            {t.peopleSearch.empty}
          </Text>
        ) : null}
        {results?.map((person) => (
          <ResultRow
            key={person.id}
            person={person}
            onOpenProfile={() => open(person)}
            onOpenMenu={() => {
              // Clavier ouvert, la feuille « Signaler / Bloquer » serait cachée dessous sur iPhone.
              Keyboard.dismiss();
              setMenuUserId(person.id);
            }}
          />
        ))}

        {recentShown.length > 0 ? (
          <View style={styles.recents}>
            <View style={styles.recentHead}>
              <Text style={styles.recentTitle} accessibilityRole="header">
                {t.peopleSearch.recentTitle}
              </Text>
              <Pressable onPress={recents.clearAll} style={styles.clearAll} accessibilityRole="button" accessibilityLabel={t.peopleSearch.recentClearAllLabel}>
                <Text style={styles.clearAllLabel}>{t.peopleSearch.recentClearAll}</Text>
              </Pressable>
            </View>
            {recentShown.map((person) => (
              <RecentRow key={person.id} person={person} onOpenProfile={() => open(person)} onRemove={() => recents.forget(person.id)} />
            ))}
          </View>
        ) : null}

        {/* Champ vide (ou un « @ » seul) : les comptes à découvrir, comme sur l'écran « Rechercher un profil ». */}
        {emptyField ? (
          <View style={styles.suggestions}>
            <AccountSuggestions hiddenIds={hiddenIds} />
          </View>
        ) : null}
      </ScrollView>
      <ReportBlockMenu visible={menuUserId !== null} onClose={() => setMenuUserId(null)} userId={menuUserId ?? ""} onBlocked={handleBlocked} />
    </View>
  );
}

const styles = themedStyles(() => ({
  // Dans la pastille étirée (fond plinthe) : le texte d'attente au gris lisible sur la plinthe.
  input: { flex: 1, minWidth: 0, fontSize: font.secondary, color: color.encre, paddingVertical: space.sm },
  clear: { flexShrink: 0, minWidth: 32, minHeight: 40, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center", paddingLeft: 12 },
  cancelLabel: { fontSize: font.body, color: color.encre },
  // Par-dessus le Fil, sous la ligne du titre, jusqu'en bas (la barre flottante passe dessus).
  panel: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.lg, paddingTop: space.sm, maxWidth: 480, alignSelf: "center", width: "100%" },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  loader: { marginTop: space.md, minHeight: size.touchTarget },
  empty: { fontSize: font.secondary, color: color.acier, textAlign: "center", marginTop: space.lg },
  resultRow: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12 },
  recentRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12 },
  person: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12, minHeight: size.touchTarget },
  personText: { flex: 1, minWidth: 0, gap: 2 },
  resultName: { fontSize: font.secondary, fontWeight: "600", color: color.encre },
  recentName: { fontSize: font.secondary, fontWeight: "500", color: color.encre },
  handle: { fontSize: font.caption, color: color.acier },
  // Le bouton d'abonnement du croquis : 32 de haut (44 au toucher), coins de 8 ; « Suivre » plein, les autres sur la plinthe.
  follow: { flexShrink: 0, minHeight: 32, paddingHorizontal: 14, borderRadius: 8, borderCurve: "continuous", backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  followPrimary: { backgroundColor: color.encre },
  followLabel: { fontSize: font.caption, fontWeight: "600", color: color.encre },
  followPrimaryLabel: { color: color.blanc },
  recents: { marginTop: space.sm },
  recentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: space.sm },
  recentTitle: { fontSize: font.secondary, fontWeight: "600", color: color.encre },
  clearAll: { minHeight: size.touchTarget, minWidth: size.touchTarget, justifyContent: "center", alignItems: "flex-end" },
  clearAllLabel: { fontSize: font.secondary, color: color.acier },
  remove: { flexShrink: 0, width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center", marginRight: -12 },
  // « ••• » : 44 pt au toucher, l'icône au bord de la colonne, comme la croix des récents.
  more: { flexShrink: 0, width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center", marginRight: -12 },
  // La rangée défile jusqu'aux bords de l'écran (elle a ses propres marges).
  suggestions: { marginHorizontal: -space.lg, marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
}));
