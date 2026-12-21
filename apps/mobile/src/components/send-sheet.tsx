import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { PRIVACY_LEVELS, type Post, type PrivacyLevel } from "@monapp/shared-types";
import * as Haptics from "expo-haptics";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { pressedStyle, withPressed } from "@/theme/pressed";
import { t } from "@/i18n";
import { ApiError, fetchConversations, fetchFollowing, fetchMessagesStatus, republishWish, searchUsers, sendMessage, sendPiece } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { loadErrorMessage } from "@/lib/load-error";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useToast } from "@/lib/toast-context";
import type { MenuAction } from "@/lib/native-menus";
import { copyWishLink, shareWishOutside } from "@/lib/share-wish";
import {
  peopleMatching,
  rememberedPeople,
  rememberPeople,
  searchedPeople,
  sendPeople,
  sendRequest,
  sendRoute,
  SEND_PEOPLE_SHOWN,
  type SendContent,
  type SendPerson,
} from "@/lib/send-sheet";
import { ActionMenu } from "@/components/action-menu";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { CloseIcon, LinkIcon, PlusIcon, SearchIcon, ShareIcon } from "@/components/icons";
import { Sheet, useSheetContent } from "@/components/sheet";
import { Skeleton } from "@/components/skeleton";
import { themedStyles } from "@/theme/themed-styles";

// La feuille « Envoyer » d'une pièce (croquis 39 « Un seul Envoyer », validé par le fondateur le 16 décembre 2026 ;
// analyse « expérience » n° 12 : « cinq façons d'envoyer une pièce et deux boîtes de réception »). La même partout où
// une pièce part : la rangée d'actions d'un résultat (« Garder · Envoyer · Plus »), la fiche d'une envie, une
// publication du fil. Comme la feuille de partage d'Instagram :
// - en haut, le champ « Rechercher un profil » puis deux rangées de quatre visages : vos conversations ouvertes, les
//   plus récentes d'abord, puis les comptes que vous suivez (lib/send-sheet.ts) ; taper filtre aussitôt les visages
//   connus, puis ajoute ceux du serveur. Un toucher choisit la personne (l'anneau à l'encre autour du visage), un
//   second la retire ;
// - « Envoyer à … », le bouton principal en bas (croquis 27 : au plus un) : la pièce part dans vos Messages par le
//   chemin d'« Envoyer dans une conversation » (POST /api/messages, la carte jointe ; le serveur applique ses règles
//   d'invitation et de blocage, son refus s'affiche dans la feuille) ; la feuille se referme, un message court le dit.
//   Serveur sans messagerie : une envie part dans les « Reçues » de la personne (l'ancien « Envoyer à quelqu'un sur
//   Spotto ») ; une proposition ou une publication n'a alors que les actions du dessous ;
// - dessous, en ronds : « Publier sur mon profil » (le menu d'iOS des visibilités, R2 : la vôtre par défaut cochée ;
//   compte privé, l'en-tête du menu le rappelle), « Copier le lien », « Partager vers… » (la feuille de partage
//   d'iOS). Chaque appelant dit lesquelles s'appliquent et ce qu'elles font.
// Sur l'iPhone, ce qui suit la feuille (feuille de partage d'iOS, « Créer le lien », message court) part une fois sa
// fenêtre fermée (lib/after-sheet-close.ts : une fenêtre demandée pendant qu'une autre se referme n'est jamais
// montrée) ; sur le site, tout de suite, dans le geste même (le navigateur refuse sinon le partage ou la copie).
// La feuille reste montée par l'appelant (`visible`), jamais montée seulement quand elle est ouverte : la suite
// attend la fin de sa fermeture.
// Croquis 59 « Réactions comme Instagram » (validé par le fondateur le 18 décembre 2026) : « Transférer » un message
// ouvre cette même feuille, titrée « Transférer » (`title`), sans les ronds du dessous. On y choisit une OU PLUSIEURS
// personnes (`multiple` : chaque toucher ajoute ou retire un visage) ; « Envoyer à 3 personnes » les fait partir l'une
// après l'autre. Un refus garde la feuille ouverte, nomme la personne, et ne garde choisies que celles qui n'ont encore
// rien reçu (rien ne part deux fois).

/** Les actions du dessous ; absente, l'action n'est pas proposée. */
export interface SendSheetActions {
  /** « Publier sur mon profil » : `onPublish` reçoit la visibilité choisie dans le menu. */
  publish?: { defaultPrivacy: PrivacyLevel; onPublish: (privacy: PrivacyLevel) => void };
  /** « Copier le lien » (le lien et, pour un lien affilié, sa mention). */
  copyLink?: () => void;
  /** « Partager vers… » : la feuille de partage du téléphone. */
  shareTo?: () => void;
}

export interface SendSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Ce qui part vers une personne ; null : personne à qui l'envoyer (ex. une pièce de démonstration). */
  card: SendContent | null;
  actions: SendSheetActions;
  /** La pièce est partie vers cette personne (statistiques de l'appelant). */
  onSent?: (to: SendPerson) => void;
  /** Croquis 59 : le titre de la feuille (« Transférer ») ; absent, « Envoyer ». */
  title?: string;
  /** Croquis 59 : plusieurs personnes à la fois (un message transféré seulement) ; absent, une seule. */
  multiple?: boolean;
  testID?: string;
}

/** Le visage de 64 pt du croquis 39, dans son anneau (réservé même vide : rien ne bouge quand on choisit). */
const FACE = 64;
const RING = 2;

export function SendSheet({ visible, onClose, card, actions, onSent, title, multiple = false, testID = "feuille-envoyer" }: SendSheetProps) {
  const { showToast } = useToast();
  const { session, profile } = useAuth();
  const owner = session?.user.id ?? null;
  const status = useMessagesStatus();
  // Messagerie pas encore lue (site rechargé, app à peine ouverte) : lue à l'ouverture ; d'ici là, une envie ne part
  // pas vers les « Reçues » par erreur.
  const [statusChecked, setStatusChecked] = useState(false);
  const known = status.enabled || statusChecked;
  const route = card && known ? sendRoute(card, status) : null;
  const peopleShown = card !== null && (route !== null || !known);
  const [people, setPeople] = useState<SendPerson[] | null>(null);
  const [peopleFailed, setPeopleFailed] = useState(false);
  // Les personnes choisies, dans l'ordre du choix (une seule, sauf un message transféré : croquis 59).
  const [selected, setSelected] = useState<SendPerson[]>([]);
  const many = multiple && card?.kind === "forward";
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const search = usePeopleSearch();
  const after = useMemo(() => afterSheetClose(Platform.OS === "web"), []);
  useEffect(() => () => after.cancel(), [after]);

  // Chaque ouverture repart de zéro : personne de choisi, aucun mot, aucun message.
  useEffect(() => {
    if (!visible) return;
    setSelected([]);
    setError(null);
    search.reset();
    if (status.enabled || card === null) return;
    let alive = true;
    fetchMessagesStatus()
      .catch(() => null)
      .finally(() => {
        if (alive) setStatusChecked(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Les visages : ceux de la dernière ouverture tout de suite (gardés en mémoire pour ce compte), puis relus.
  useEffect(() => {
    if (!visible || route === null) return;
    let alive = true;
    setPeople(rememberedPeople(owner));
    setPeopleFailed(false);
    const conversations = route === "messages" ? fetchConversations().then((page) => page.conversations).catch(() => null) : Promise.resolve([]);
    const following = owner ? fetchFollowing(owner).then((page) => page.members).catch(() => null) : Promise.resolve([]);
    void Promise.all([conversations, following]).then(([open, follows]) => {
      if (!alive) return;
      if (open === null && follows === null) {
        // Rien n'a pu être lu : les visages déjà connus restent, sinon une phrase ; la recherche marche toujours.
        setPeopleFailed(true);
        setPeople((current) => current ?? []);
        return;
      }
      const next = sendPeople(open, follows, owner);
      rememberPeople(owner, next);
      setPeople(next);
    });
    return () => {
      alive = false;
    };
  }, [visible, route, owner]);

  /** Ferme la feuille, puis lance la suite (sur l'iPhone, une fois sa fenêtre partie ; sur le site, tout de suite). */
  function closeThen(run: () => void) {
    after.schedule(run);
    onClose();
  }

  async function send() {
    if (!card || !route || selected.length === 0 || sending) return;
    const recipients = selected;
    setSending(true);
    setError(null);
    // Croquis 59 : vers chaque personne choisie, l'une après l'autre ; celles déjà servies, si l'une refuse.
    const done: SendPerson[] = [];
    let message = "";
    try {
      for (const to of recipients) {
        if (route === "received" && card.kind === "wish") {
          await sendPiece(card.id, to.id);
          message = t.sendPiece.sent(to.displayName);
        } else {
          const sent = await sendMessage(sendRequest(card, to.id));
          const invitation = sent.state === "invitation_sent";
          message =
            card.kind === "forward"
              ? invitation
                ? t.sendSheet.forwardedInvitation(to.displayName)
                : t.sendSheet.forwarded(to.displayName)
              : card.kind === "post"
                ? invitation
                  ? t.sendSheet.postSentInvitation(to.displayName)
                  : t.sendSheet.postSent(to.displayName)
                : invitation
                  ? t.messages.pieceSentInvitation(to.displayName)
                  : t.messages.pieceSent(to.displayName);
        }
        done.push(to);
        onSent?.(to);
      }
      if (done.length > 1) message = t.sendSheet.forwardedMany(done.length);
      closeThen(() => showToast(message));
    } catch (e) {
      // Le refus du serveur, tel quel (ne reçoit pas de messages de votre part, invitation en attente…), sans fermer.
      const reason = loadErrorMessage(e, t.messages.sendError);
      const failed = recipients[done.length];
      // Plusieurs personnes : le refus dit pour qui, et seules restent choisies celles qui n'ont encore rien reçu.
      setSelected(recipients.slice(done.length));
      setError(recipients.length > 1 && failed ? t.sendSheet.failedFor(failed.displayName, reason) : reason);
    } finally {
      setSending(false);
    }
  }

  const query = search.query.trim();
  const shown = query ? searchedPeople(peopleMatching(people ?? [], query), search.results, owner) : (people ?? []).slice(0, SEND_PEOPLE_SHOWN);
  const loadingPeople = !known || (query ? search.loading && shown.length === 0 : people === null);

  const publish = actions.publish;
  const publishActions: MenuAction[] = publish
    ? PRIVACY_LEVELS.map((level) => ({
        key: level,
        label: t.vaultLabels.privacy[level],
        checked: level === publish.defaultPrivacy,
        onPress: () => closeThen(() => publish.onPublish(level)),
      }))
    : [];
  const copyLink = actions.copyLink;
  const shareTo = actions.shareTo;
  const hasActions = publish !== undefined || copyLink !== undefined || shareTo !== undefined;

  const footer =
    peopleShown ? (
      <Button
        label={selected.length > 1 ? t.sendSheet.sendToMany(selected.length) : selected[0] ? t.sendSheet.sendTo(selected[0].displayName) : t.sendSheet.title}
        onPress={send}
        loading={sending}
        disabled={selected.length === 0 || route === null}
        // R28 : le bouton grisé dit pourquoi (VoiceOver).
        accessibilityHint={selected.length > 0 ? undefined : t.sendSheet.chooseFirst}
        fullWidth
        testID="envoyer-a"
      />
    ) : undefined;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      onDismiss={() => after.flush()}
      title={title ?? t.sendSheet.title}
      footer={footer}
      dismissible={!sending}
      avoidKeyboard={peopleShown}
      style={styles.sheet}
      testID={testID}
    >
      <ScrollView
        style={styles.body}
        keyboardShouldPersistTaps="handled"
        // R24 : glisser la liste range le clavier (pas sur le site, où tout défilement le fermerait).
        keyboardDismissMode={Platform.OS === "web" ? "none" : "on-drag"}
        bounces={false}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        {peopleShown ? (
          <>
            {/* Le champ de recherche commun (R5 : plein, coins de 12, la loupe, la croix), déjà en haut de la feuille. */}
            <View style={styles.searchBar}>
              <SearchIcon size={18} tint={color.acierSurPlinthe} strokeWidth={1.6} />
              <TextInput
                style={styles.searchInput}
                placeholder={t.messages.chooseSearchLabel}
                placeholderTextColor={color.acierSurPlinthe}
                value={search.query}
                onChangeText={search.search}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                // Un champ de recherche : jamais la bulle « Remplir » d'iOS ni le remplissage d'Android.
                textContentType="none"
                autoComplete="off"
                importantForAutofill="no"
                returnKeyType="search"
                keyboardAppearance={getActiveScheme()}
                accessibilityLabel={t.messages.chooseSearchLabel}
                testID="envoyer-recherche"
              />
              {search.query.length > 0 ? (
                <Pressable
                  onPress={() => search.search("")}
                  style={({ pressed }) => [styles.clear, pressed ? pressedStyle : null]}
                  accessibilityRole="button"
                  accessibilityLabel={t.wishlist.clearSearch}
                >
                  <CloseIcon size={18} filled tint={color.acierSurPlinthe} cross={color.plinthe} />
                </Pressable>
              ) : null}
            </View>

            {loadingPeople ? (
              // La forme des visages (R25), le temps de la lecture.
              <View style={styles.grid} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {[0, 1, 2, 3].map((index) => (
                  <View key={index} style={styles.personCell}>
                    <Skeleton style={styles.faceSkeleton} />
                    <Skeleton style={styles.nameSkeleton} />
                  </View>
                ))}
              </View>
            ) : shown.length > 0 ? (
              <View style={styles.grid}>
                {shown.map((candidate) => {
                  const chosen = selected.some((person) => person.id === candidate.id);
                  return (
                    <Pressable
                      key={candidate.id}
                      // Un second toucher retire la personne ; un autre visage la remplace, ou s'ajoute (croquis 59).
                      onPress={() =>
                        setSelected(chosen ? selected.filter((person) => person.id !== candidate.id) : many ? [...selected, candidate] : [candidate])
                      }
                      style={withPressed(styles.personCell)}
                      accessibilityRole="button"
                      accessibilityLabel={candidate.displayName}
                      accessibilityState={{ selected: chosen }}
                      aria-selected={chosen}
                      testID={`envoyer-personne-${candidate.id}`}
                    >
                      {/* Choisie : l'anneau à l'encre autour du visage (une forme, pas seulement une couleur, R22). */}
                      <View style={[styles.ring, chosen ? styles.ringOn : null]}>
                        <Avatar uri={candidate.avatarUrl} userId={candidate.id} displayName={candidate.displayName} username={candidate.username} size={FACE} />
                      </View>
                      <Text style={[styles.personName, chosen ? styles.personNameOn : null]} numberOfLines={1}>
                        {candidate.displayName}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <Text style={styles.note}>
                {query
                  ? (search.error ?? t.messages.chooseSearchEmpty)
                  : peopleFailed
                    ? t.sendSheet.peopleError
                    : card?.kind === "forward"
                      ? t.sendSheet.forwardPeopleEmpty
                      : t.sendSheet.peopleEmpty}
              </Text>
            )}
            {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
            {hasActions ? <View style={styles.divider} /> : null}
          </>
        ) : null}

        {hasActions ? (
          <View style={styles.actions}>
            {publish ? (
              // R2 : la visibilité se choisit dans le menu d'iOS accroché au rond ; la vôtre par défaut est cochée.
              <ActionMenu
                label={t.wishlistItem.republish}
                title={profile?.isPrivate === true ? t.privateAccount.postNote : t.wishlistItem.republishVisibility}
                actions={publishActions}
                style={styles.actionSlot}
                testID="envoyer-publier"
              >
                <RoundAction icon={<PlusIcon size={24} tint={color.encre} strokeWidth={1.5} />} label={t.wishlistItem.republish} />
              </ActionMenu>
            ) : null}
            {copyLink ? (
              <Pressable
                onPress={() => closeThen(copyLink)}
                style={withPressed(styles.actionSlot)}
                accessibilityRole="button"
                accessibilityLabel={t.sendSheet.copyLink}
                testID="envoyer-copier-lien"
              >
                <RoundAction icon={<LinkIcon size={24} tint={color.encre} strokeWidth={1.5} />} label={t.sendSheet.copyLink} />
              </Pressable>
            ) : null}
            {shareTo ? (
              <Pressable
                onPress={() => closeThen(shareTo)}
                style={withPressed(styles.actionSlot)}
                accessibilityRole="button"
                accessibilityLabel={t.sendSheet.shareTo}
                testID="envoyer-partager-vers"
              >
                <RoundAction icon={<ShareIcon size={24} tint={color.encre} strokeWidth={1.5} />} label={t.sendSheet.shareTo} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

/** Ce que la feuille sait d'une envie : la fiche d'une envie (app/(app)/envie.tsx) et l'appui long sur une envie de la
 * grille (components/wishlist-panel.tsx) l'ouvrent avec. `sharedPost` inconnu (la grille) : « Publier sur mon profil »
 * est proposé, et le serveur dit si l'envie y est déjà. */
export interface SendableWish {
  id: string;
  title: string;
  merchantName: string | null;
  merchantUrl: string | null;
  affiliateUrl: string | null;
  sharedPost?: { id: string } | null;
}

/** La feuille « Envoyer » d'une envie, toute prête : `open(envie)`, et `sheet` à poser dans l'écran (toujours monté).
 * « Publier sur mon profil » (tant qu'elle n'est pas publiée), « Copier le lien » et « Partager vers… » (avec un lien de
 * boutique ; sa mention « lien affilié » voyage avec lui, lib/share-wish.ts). `onPublished` : l'écran tient son état à
 * jour. Un échec de la publication : un message court (le refus du serveur tel quel). */
export function useWishSendSheet({ onPublished }: { onPublished?: (wishId: string, post: Post) => void } = {}): {
  open: (wish: SendableWish) => void;
  isOpen: boolean;
  sheet: ReactElement;
} {
  const { showToast } = useToast();
  const { profile } = useAuth();
  const [wish, setWish] = useState<SendableWish | null>(null);
  // Gardée affichée pendant que la feuille redescend.
  const shown = useSheetContent(wish);

  async function publish(target: SendableWish, privacy: PrivacyLevel) {
    try {
      const post = await republishWish(target.id, privacy);
      // R17 : la vibration « enregistré » d'iOS, une fois la publication faite.
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.wishlistItem.republished);
      onPublished?.(target.id, post);
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : t.wishlistItem.republishError);
    }
  }

  async function copy(target: SendableWish) {
    if (await copyWishLink(target)) showToast(t.wishlistItem.linkCopied);
  }

  async function share(target: SendableWish) {
    if ((await shareWishOutside(target)) === "copied") showToast(t.wishlistItem.linkCopied);
  }

  const sheet = (
    <SendSheet
      visible={wish !== null}
      onClose={() => setWish(null)}
      card={shown ? { kind: "wish", id: shown.id } : null}
      actions={
        shown
          ? {
              publish: shown.sharedPost ? undefined : { defaultPrivacy: profile?.defaultPrivacy ?? "followers", onPublish: (privacy) => void publish(shown, privacy) },
              copyLink: shown.merchantUrl ? () => void copy(shown) : undefined,
              shareTo: shown.merchantUrl ? () => void share(shown) : undefined,
            }
          : {}
      }
    />
  );
  return { open: setWish, isOpen: wish !== null, sheet };
}

/** Un rond de 52 pt et son petit libellé dessous (croquis 39) ; le nom pour VoiceOver est porté par le bouton. */
function RoundAction({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <View style={styles.action} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.round}>{icon}</View>
      <Text style={styles.actionLabel}>{label}</Text>
    </View>
  );
}

/** La recherche d'un profil par son nom, 350 ms après la dernière frappe ; seule la dernière réponse compte. */
function usePeopleSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SendPerson[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestId = useRef(0);

  useEffect(
    () => () => {
      if (debounce.current) clearTimeout(debounce.current);
    },
    []
  );

  function search(text: string) {
    setQuery(text);
    setError(null);
    if (debounce.current) clearTimeout(debounce.current);
    const thisRequest = ++requestId.current;
    if (!text.trim()) {
      setResults(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    debounce.current = setTimeout(() => {
      searchUsers(text.trim())
        .then((found) => {
          if (thisRequest === requestId.current) setResults(found);
        })
        .catch((e) => {
          if (thisRequest === requestId.current) setError(loadErrorMessage(e, t.messages.chooseSearchError));
        })
        .finally(() => {
          if (thisRequest === requestId.current) setLoading(false);
        });
    }, 350);
  }

  return { query, results, loading, error, search, reset: () => search("") };
}

const styles = themedStyles(() => ({
  // La feuille rétrécit au-dessus du clavier ou sur un petit écran : son contenu défile alors, « Envoyer à … » reste en bas.
  sheet: { flexShrink: 1 },
  body: { flexGrow: 0, flexShrink: 1 },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: size.touchTarget,
    marginHorizontal: space.md,
    backgroundColor: color.plinthe,
    borderRadius: radius.field,
    borderCurve: "continuous",
    paddingLeft: 12,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: font.secondary, color: color.encre, paddingVertical: space.sm },
  clear: { minWidth: size.touchTarget, minHeight: size.touchTarget, alignItems: "center", justifyContent: "center" },
  // Quatre visages par rangée, à parts égales (croquis 39).
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: space.md, marginTop: space.md, paddingHorizontal: space.md },
  personCell: { width: "25%", alignItems: "center", gap: 6, minHeight: size.touchTarget },
  ring: { padding: RING, borderWidth: RING, borderColor: "transparent", borderRadius: radius.full },
  ringOn: { borderColor: color.encre },
  personName: { fontSize: font.label, lineHeight: lineHeight.label, color: color.encre, maxWidth: "100%", paddingHorizontal: space.xs, textAlign: "center" },
  personNameOn: { fontWeight: weight.semibold },
  faceSkeleton: { width: FACE, height: FACE, borderRadius: radius.full, margin: 2 * RING },
  nameSkeleton: { width: 48, height: 10 },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", marginTop: space.md, paddingHorizontal: space.md },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", marginTop: space.md, paddingHorizontal: space.md },
  divider: { height: 1, backgroundColor: color.filet, marginTop: space.md },
  // Les ronds, répartis comme le croquis 39 ; chaque case fait 44 pt au moins sous le doigt.
  actions: { flexDirection: "row", justifyContent: "space-around", paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm },
  actionSlot: { width: 88, minHeight: size.touchTarget, alignItems: "center" },
  action: { alignItems: "center", gap: 6 },
  round: { width: 52, height: 52, borderRadius: radius.full, backgroundColor: color.plinthe, alignItems: "center", justifyContent: "center" },
  actionLabel: { fontSize: font.label, lineHeight: lineHeight.label, color: color.encre, textAlign: "center" },
}));
