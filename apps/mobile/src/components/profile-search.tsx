import { useCallback, useRef, useState } from "react";
import { BackHandler, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import type { FollowState, PublicProfile } from "@monapp/shared-types";
import { ApiError, followUser, unfollowUser } from "@/lib/api";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { t } from "@/i18n";
import { Avatar } from "@/components/avatar";
import { AccountSuggestions } from "@/components/account-suggestions";
import { CloseIcon, MoreIcon } from "@/components/icons";
import { ErrorMessage } from "@/components/error-message";
import { Button } from "@/components/button";
import { Skeleton } from "@/components/skeleton";
import { ActionContextMenu, ActionMenu } from "@/components/action-menu";
import { useReportBlock } from "@/components/report-block-menu";
import { confirmDestructive } from "@/lib/confirm";
import type { MenuAction } from "@/lib/native-menus";
import { listRowPress, pressedStyle, withPressed } from "@/theme/pressed";
import { FADE_LAYOUT, SEARCH_LAYOUT } from "@/theme/motion";
import { followActionFor, followButton, followStateOf } from "@/lib/follow-state";
import { profileSearchQuery } from "@/lib/people-search-query";
import { useToast } from "@/lib/toast-context";
import { usePeopleSearch } from "@/lib/use-people-search";
import { useRecentProfiles } from "@/lib/use-recent-profiles";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useAnnounce } from "@/lib/accessibility";
import type { RecentProfile } from "@/lib/recent-profiles";
import { rowWidth, textButtonMaxWidth } from "@/lib/cell-width";

/** Les lignes de la recherche de profils (styles `resultRow`, `recentRow`, `person`, `more`, `remove`) : l'écart entre
 * leurs morceaux, et la place prise par le « ••• » ou la croix (leur zone de 44 pt, dont 12 pt débordent à droite). */
const ROW_GAP = 12;
const TRAILING_ZONE = size.touchTarget - ROW_GAP;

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
// Charte d'homogénéité (16 décembre 2026) : le « ••• » d'un résultat est le menu d'iOS (R2 : Signaler ›, Bloquer en
// rouge) ; l'appui long sur un résultat ouvre ce même menu, sur un récent « Retirer des récents » (R4) ; « Tout
// effacer » demande d'abord, au centre (R3) ; le bouton d'abonnement est le bouton compact commun (R9), qui change tout
// de suite et revient en arrière avec un message si le serveur refuse (R26), sans vibrer (R17) ; 20 pt de marge (R19).
// L'écran « Rechercher un profil » (app/(app)/people-search.tsx) est cette même recherche, ouverte d'emblée.

/** L'étirement de la pastille (et le fondu de ce qui paraît ou s'en va). Build 11, troisième vague : aussi celui de la
 * recherche des Envies, qui monte en haut de l'écran (components/wishlist-tools.tsx), et des écrans « Envoyer à… ».
 * Analyse « mouvement » du 16 décembre 2026 : LE mouvement de la recherche qui monte en haut (theme/motion.ts), le même
 * que sur Spotter (320 ms, décélération ; avant : 240 ms ici, 320 sur Spotter, deux courbes). */
export const EXPAND = SEARCH_LAYOUT;
/** « Réduire les animations » : rien ne bouge, ce qui paraît ou s'en va passe en fondu (le fondu commun, 180 ms). */
export const FADE_ONLY = FADE_LAYOUT;

/** La recherche de profils du Fil : fermée (la loupe) ou ouverte sur place. `openAtStart` : ouverte d'emblée (l'écran
 * « Rechercher un profil », où le champ est tout l'écran). */
export function useProfileSearch({ openAtStart = false }: { openAtStart?: boolean } = {}) {
  const reduceMotion = useReduceMotion();
  const [active, setActive] = useState(openAtStart);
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

/** 32 × 40 dessinés + ces marges : 44 pt sous le doigt (R13). */
const CLEAR_HIT_SLOP = { top: 2, bottom: 2, left: 6, right: 6 };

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
        // Le clavier aux couleurs du thème de l'app (R12).
        keyboardAppearance={getActiveScheme()}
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
        // Charte (R13) : 44 pt sous le doigt autour de la croix (32 × 40 dessinés dans le champ de 40).
        <Pressable onPress={search.clear} hitSlop={CLEAR_HIT_SLOP} style={withPressed(styles.clear)} accessibilityRole="button" accessibilityLabel={t.retrouverPieces.historySearchClear}>
          <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
        </Pressable>
      ) : null}
    </>
  );
}

/** « Annuler », à droite du champ. `onCancel` : ce qu'il fait d'autre que refermer la recherche sur place (l'écran
 * « Rechercher un profil » revient en arrière). */
export function ProfileSearchCancel({ search, onCancel }: { search: ProfileSearch; onCancel?: () => void }) {
  return (
    <Pressable onPress={onCancel ?? search.stop} style={withPressed(styles.cancel)} accessibilityRole="button" testID="fil-recherche-annuler">
      <Text style={styles.cancelLabel}>{t.common.cancel}</Text>
    </Pressable>
  );
}

/** Un résultat : le profil (photo, nom, @pseudo), le bouton d'abonnement à trois états, et « ••• » (Signaler, Bloquer),
 * dont le menu s'ouvre aussi par l'appui long sur la ligne. */
function ResultRow({ person, onOpenProfile, menuActions }: { person: PublicProfile; onOpenProfile: () => void; menuActions: readonly MenuAction[] }) {
  // Suivre, Demandé (compte privé : demande en attente) ou Suivi, comme partout.
  const [state, setState] = useState<FollowState>(followStateOf(person));
  const busy = useRef(false);
  const { showToast } = useToast();

  async function handleToggle() {
    if (busy.current) return;
    busy.current = true;
    // R26 : le bouton change tout de suite (compte privé : « Demandé ») ; la réponse du serveur fait foi.
    const before = state;
    const follow = followActionFor(state) === "follow";
    setState(follow ? (person.isPrivate ? "requested" : "following") : "none");
    try {
      if (follow) setState(await followUser(person.id, "search"));
      else {
        await unfollowUser(person.id);
        setState("none");
      }
    } catch (e) {
      setState(before);
      showToast(e instanceof ApiError ? e.message : t.userProfile.followError);
    } finally {
      busy.current = false;
    }
  }

  const button = followButton(state, t.peopleSearch.following, person.displayName);
  // Retours du build 12 dans le simulateur (point 41, 17 décembre 2026) : la largeur de la case du menu d'appui long
  // d'iOS, calculée dès le premier rendu (lib/cell-width.ts) : la ligne, moins le « ••• », les écarts et une borne haute
  // du bouton « Suivre » (sa largeur suit son texte) ; jamais plus large que la case, que SwiftUI élargit ensuite à sa
  // vraie place. Le texte : au plus la ligne moins la photo.
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const line = rowWidth(windowWidth);
  const personWidth = Math.max(0, line - 2 * ROW_GAP - TRAILING_ZONE - textButtonMaxWidth(button.label, { fontSize: font.secondary, fontScale, padding: space.md }));
  return (
    <View style={styles.resultRow}>
      <View style={styles.personCell}>
        <ActionContextMenu actions={menuActions} width={personWidth}>
          {(menu) => (
            <Pressable {...listRowPress} onPress={onOpenProfile} {...menu} style={withPressed(styles.person)} accessibilityRole="link" accessibilityLabel={t.common.viewProfile(person.displayName)}>
              <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={48} />
              <View style={[styles.personText, { maxWidth: Math.max(0, line - 48 - ROW_GAP) }]}>
                <Text style={styles.resultName} numberOfLines={1}>
                  {person.displayName}
                </Text>
                <Text style={styles.handle} numberOfLines={1}>
                  @{person.username}
                </Text>
              </View>
            </Pressable>
          )}
        </ActionContextMenu>
      </View>
      <Button variant={button.primary ? "primary" : "secondary"} size="compact" label={button.label} accessibilityLabel={button.accessibilityLabel} accessibilityHint={button.hint} onPress={() => void handleToggle()} />
      {/* Relecture du build 11 : signaler ou bloquer un compte directement depuis les résultats, comme sur l'écran
          « Rechercher un profil » (règle 1.2 d'Apple). Le menu d'iOS, accroché au « ••• » (R2). Le clavier se range
          d'abord : sur le site et Android, la feuille du menu passerait dessous. */}
      <View onTouchStart={() => Keyboard.dismiss()}>
        <ActionMenu label={t.common.moreOptions} actions={menuActions} style={styles.more}>
          <MoreIcon size={22} tint={color.encre} />
        </ActionMenu>
      </View>
    </View>
  );
}

/** Un profil récent : photo, nom, @pseudo, et la croix qui le retire (l'appui long aussi : « Retirer des récents »). */
function RecentRow({ person, onOpenProfile, onRemove }: { person: RecentProfile; onOpenProfile: () => void; onRemove: () => void }) {
  const actions: MenuAction[] = [{ key: "remove", label: t.peopleSearch.recentRemoveAction, systemImage: "minus.circle", destructive: true, onPress: onRemove }];
  // Point 41 (17 décembre 2026) : la ligne moins la croix et son écart, calculée (lib/cell-width.ts), dès le premier rendu.
  const { width: windowWidth } = useWindowDimensions();
  const personWidth = rowWidth(windowWidth, { beside: ROW_GAP + TRAILING_ZONE });
  return (
    <View style={styles.recentRow}>
      <View style={styles.personCell}>
        <ActionContextMenu actions={actions} width={personWidth}>
          {(menu) => (
            <Pressable {...listRowPress} onPress={onOpenProfile} {...menu} style={withPressed(styles.person)} accessibilityRole="link" accessibilityLabel={t.common.viewProfile(person.displayName)}>
              <Avatar uri={person.avatarUrl} userId={person.id} displayName={person.displayName} username={person.username} size={44} />
              <View style={[styles.personText, { maxWidth: Math.max(0, personWidth - 44 - ROW_GAP) }]}>
                <Text style={styles.recentName} numberOfLines={1}>
                  {person.displayName}
                </Text>
                <Text style={styles.handle} numberOfLines={1}>
                  @{person.username}
                </Text>
              </View>
            </Pressable>
          )}
        </ActionContextMenu>
      </View>
      <Pressable onPress={onRemove} style={({ pressed }) => [styles.remove, pressed ? pressedStyle : null]} accessibilityRole="button" accessibilityLabel={t.peopleSearch.recentRemove(person.displayName)}>
        <CloseIcon size={14} tint={color.acier} />
      </Pressable>
    </View>
  );
}

/** Pendant la recherche : des lignes qui ont la forme d'un résultat (R25), jamais une roue seule. */
function ResultSkeleton() {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0, 1].map((index) => (
        <View key={index} style={styles.resultRow}>
          <Skeleton style={styles.avatarSkeleton} />
          <View style={styles.personText}>
            <Skeleton style={{ width: "50%", height: 13, marginBottom: 6 }} />
            <Skeleton style={{ width: "30%", height: 11 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** Sous la ligne du titre, par-dessus le Fil (`top` : le bas de cette ligne) : résultats, puis « Récents ».
 * `hiddenIds` : les comptes bloqués depuis le Fil ; `onBlocked` : un compte bloqué d'ici (le Fil retire ses publications).
 * `onCancel` : le retour d'Android, s'il fait autre chose que refermer la recherche sur place (l'écran « Rechercher un
 * profil » revient en arrière). */
export function ProfileSearchPanel({
  search,
  top,
  bottomSpace,
  hiddenIds,
  onBlocked,
  onCancel,
}: {
  search: ProfileSearch;
  top: number;
  bottomSpace: number;
  hiddenIds: string[];
  onBlocked: (userId: string) => void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const { results, loading, error, recents } = search;
  const reportBlock = useReportBlock();

  // Android : le bouton retour ferme la recherche (comme « Annuler »), seulement tant que le Fil est à l'écran
  // (relecture du build 11). La recherche reste ouverte sous le profil ouvert, ou sous un autre onglet : là, le retour
  // fait son travail habituel, et la recherche est toujours là au retour, avec ses mots. Android appelle d'abord
  // l'écouteur inscrit en dernier : celui-ci, inscrit à chaque retour sur le Fil, passe avant celui d'expo-router.
  const stopRef = useRef(onCancel ?? search.stop);
  stopRef.current = onCancel ?? search.stop;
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

  /** « Tout effacer » : la question au centre (R3) ; seul « Effacer » efface. */
  function askClearAll() {
    Keyboard.dismiss();
    confirmDestructive({ title: t.peopleSearch.recentClearConfirm, confirmLabel: t.peopleSearch.recentClearCta, onConfirm: recents.clearAll });
  }

  // Relecture du build 11 : un compte bloqué ne reste pas dans « Récents » (ni son nom ni sa photo).
  const recentShown = recents.profiles.filter((person) => !hiddenIds.includes(person.id));
  const emptyField = profileSearchQuery(search.query) === "";
  // « Aucun profil trouvé », dit aussi sur l'iPhone (analyse VoiceOver du 16 décembre 2026).
  useAnnounce(results?.length === 0 && !loading ? t.peopleSearch.empty : null);
  return (
    <View style={[styles.panel, { top }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
        scrollIndicatorInsets={{ bottom: bottomSpace }}
        // Clavier levé, le premier toucher ouvre un profil ou suit ; glisser la liste range le clavier.
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
        {loading ? <ResultSkeleton /> : null}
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
            menuActions={reportBlock.actionsFor({ userId: person.id }, { name: person.displayName, onBlocked: handleBlocked })}
          />
        ))}

        {recentShown.length > 0 ? (
          <View style={styles.recents}>
            <View style={styles.recentHead}>
              <Text style={styles.recentTitle} accessibilityRole="header">
                {t.peopleSearch.recentTitle}
              </Text>
              <Pressable onPress={askClearAll} style={withPressed(styles.clearAll)} accessibilityRole="button" accessibilityLabel={t.peopleSearch.recentClearAllLabel}>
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
    </View>
  );
}

const styles = themedStyles(() => ({
  // Dans le champ (fond plinthe) : le texte d'attente au gris lisible sur la plinthe ; 16 pt (croquis 15).
  input: { flex: 1, minWidth: 0, fontSize: font.button, color: color.encre, paddingVertical: space.sm },
  clear: { flexShrink: 0, minWidth: 32, minHeight: 40, alignItems: "center", justifyContent: "center", marginRight: -space.sm },
  cancel: { flexShrink: 0, minHeight: size.touchTarget, justifyContent: "center", paddingLeft: 12 },
  cancelLabel: { fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  // Par-dessus le Fil, sous la ligne du titre, jusqu'en bas (la barre flottante passe dessus).
  panel: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: color.porcelaine },
  content: { paddingHorizontal: space.page, paddingTop: space.sm, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  error: { fontSize: font.caption, color: color.acier, marginBottom: space.md },
  empty: { fontSize: font.secondary, color: color.acier, textAlign: "center", marginTop: space.lg },
  resultRow: { minHeight: 68, flexDirection: "row", alignItems: "center", gap: 12 },
  recentRow: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12 },
  // La case du menu d'appui long : sa largeur, le reste de la ligne.
  personCell: { flex: 1, minWidth: 0 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: size.touchTarget },
  avatarSkeleton: { width: 48, height: 48, borderRadius: radius.full },
  personText: { flex: 1, minWidth: 0, gap: 2 },
  resultName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  recentName: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.medium, color: color.encre },
  handle: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  recents: { marginTop: space.sm },
  recentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: space.sm },
  recentTitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre },
  clearAll: { minHeight: size.touchTarget, minWidth: size.touchTarget, justifyContent: "center", alignItems: "flex-end" },
  clearAllLabel: { fontSize: font.secondary, color: color.acier },
  remove: { flexShrink: 0, width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center", marginRight: -12 },
  // « ••• » : 44 pt au toucher, l'icône au bord de la colonne, comme la croix des récents.
  more: { flexShrink: 0, marginRight: -12 },
  // La rangée défile jusqu'aux bords de l'écran (elle a ses propres marges).
  suggestions: { marginHorizontal: -space.page, marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.filet },
}));
