import { useCallback, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useRouter } from "expo-router";
import type { ConversationSummary, ConversationsPage } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space } from "@/theme/tokens";
import { withPressed } from "@/theme/pressed";
import { surtitre } from "@/theme/surtitre";
import { t } from "@/i18n";
import { fetchConversations, fetchMessagesStatus } from "@/lib/api";
import { errorKind, loadErrorMessage } from "@/lib/load-error";
import { useToast } from "@/lib/toast-context";
import { usePolling } from "@/lib/use-polling";
import { useResumeRefresh } from "@/lib/use-resume-refresh";
import type { MenuAction } from "@/lib/native-menus";
import { ConversationRow } from "@/components/conversation-row";
import { ErrorMessage } from "@/components/error-message";
import { LoadFailure } from "@/components/load-failure";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { Button } from "@/components/button";
import { EmptyState, EMPTY_ICON_SIZE, EMPTY_ICON_STROKE } from "@/components/empty-state";
import { AppRefreshControl } from "@/components/refresh-control";
import { PushedHeader, ScreenTitle, useScrolledUnder } from "@/components/screen-header";
import { ComposeIcon, MessagesIcon } from "@/components/message-icons";
import { useReportBlock } from "@/components/report-block-menu";
import { themedStyles } from "@/theme/themed-styles";

// Messages (lot messages), ouvert depuis l'icône des messages en haut à droite du Fil et de Spotter (croquis 21) :
// les invitations reçues (des membres qui ne sont pas vos amis), puis les conversations, des plus récentes aux plus
// anciennes. Relu toutes les 5 s environ tant que l'écran est ouvert (pas de temps réel).
// Build 11 (croquis « Conversations » validé par le fondateur le 14 décembre
// 2026) : un retour en chevron (« Retour » pour VoiceOver), le grand titre
// en Bodoni, les sections « Invitations » puis « Conversations » en
// surtitres, des lignes séparées par un filet fin qui commence après la
// photo (components/conversation-row.tsx).
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») : la barre commune des écrans poussés (« ‹ » de 44 pt, un filet seulement quand la
// liste passe dessous, R11, R32) ; le grand titre dans la liste (croquis 3) ; tirer pour relire (R24) ; l'appui long
// sur une conversation ouvre ses actions (R4 : « Voir le profil », « Signaler › », « Bloquer ») ; liste vide : l'écran
// vide commun, une phrase et UNE action (R16, croquis 26) ; « Afficher les conversations plus anciennes » : le bouton
// encadré commun (R9).
// Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience », point
// 22 ; la note du croquis : « Le crayon en haut à droite : écrire à quelqu'un sans passer par son profil ») : le crayon
// « Nouveau message » à droite de la barre ouvre le choix de la personne (app/(app)/choisir-conversation.tsx, sans
// carte jointe : sa recherche de profils, ses conversations ouvertes en raccourci).
export default function MessagesScreen() {
  const router = useRouter();
  const reportBlock = useReportBlock();
  const { scrolled, scrollProps } = useScrolledUnder();
  const [page, setPage] = useState<ConversationsPage | null>(null);
  const [older, setOlder] = useState<ConversationSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const lastSeen = useRef("");
  const loadedOlder = useRef(false);
  // Build 11 (erreurs, point 8) : une liste déjà affichée ne laisse plus clignoter une ligne rouge à chaque relecture
  // ratée (toutes les 5 s sur un réseau qui hoquette) : elle reste, sans un mot ; hors ligne, la capsule le dit.
  const shownRef = useRef(false);
  const { showToast } = useToast();

  const load = useCallback(async (): Promise<"new" | "same"> => {
    try {
      const data = await fetchConversations();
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
    } catch (e) {
      if (!shownRef.current) setError(loadErrorMessage(e, t.messages.loadError));
      throw e;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load])
  );
  usePolling(load);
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
    try {
      const data = await fetchConversations(nextCursor);
      loadedOlder.current = true;
      setOlder((current) => [...current, ...data.conversations]);
      setNextCursor(data.nextCursor);
    } catch (e) {
      setMoreError(loadErrorMessage(e, t.messages.loadError));
    } finally {
      setLoadingMore(false);
    }
  }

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
    ...reportBlock.actionsFor({ userId: summary.other.id }, { name: summary.other.displayName, onBlocked: () => void load().catch(() => {}) }),
  ];
  const recentIds = new Set(page?.conversations.map((summary) => summary.id));
  const conversations = [...(page?.conversations ?? []), ...older.filter((summary) => !recentIds.has(summary.id))];
  const isEmpty = page !== null && conversations.length === 0 && page.invitations.length === 0;

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {/* Sans écran d'avant (ouvert par son adresse) : le Fil, d'où s'ouvrent les messages (croquis 21). */}
      <PushedHeader
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/feed"))}
        backLabel={t.messages.back}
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
      {page === null && error ? (
        <LoadFailure message={error} onRetry={() => void load().catch(() => {})} />
      ) : (
        <ScrollView contentContainerStyle={styles.content} refreshControl={<AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} />} {...scrollProps}>
          <ScreenTitle style={styles.title}>{t.messages.title}</ScreenTitle>
          {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
          {page === null ? (
            // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
            <View {...loadingAccessibility()}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.skeletonRow}>
                  <Skeleton style={styles.skeletonAvatar} />
                  <Skeleton style={styles.skeletonLine} />
                </View>
              ))}
            </View>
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
          ) : (
            <>
              {page.invitations.length > 0 ? (
                <View style={styles.section} testID="invitations">
                  <Text style={styles.sectionTitle} accessibilityRole="header">
                    {t.messages.invitations}
                  </Text>
                  <Text style={styles.hint}>{t.messages.invitationsHint}</Text>
                  {page.invitations.map((summary, index) => (
                    <ConversationRow
                      key={summary.id}
                      summary={summary}
                      onPress={() => open(summary)}
                      separator={index < page.invitations.length - 1}
                      actions={rowActions(summary)}
                    />
                  ))}
                </View>
              ) : null}
              {conversations.length > 0 ? (
                <View style={styles.section}>
                  {page.invitations.length > 0 ? (
                    <Text style={styles.sectionTitle} accessibilityRole="header">
                      {t.messages.conversations}
                    </Text>
                  ) : null}
                  {conversations.map((summary, index) => (
                    <ConversationRow key={summary.id} summary={summary} onPress={() => open(summary)} separator={index < conversations.length - 1} actions={rowActions(summary)} />
                  ))}
                </View>
              ) : null}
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

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  compose: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: space.md, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  title: { marginBottom: space.sm },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, marginBottom: space.md },
  section: { marginBottom: space.md },
  // « INVITATIONS », « CONVERSATIONS » : les surtitres du croquis.
  sectionTitle: { ...surtitre, color: color.acier, marginTop: space.sm, marginBottom: space.xs },
  hint: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption, marginBottom: space.xs },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 76 },
  skeletonAvatar: { width: 52, height: 52, borderRadius: radius.full },
  skeletonLine: { width: "60%", height: 13 },
  loadMore: { alignSelf: "center" },
}));
