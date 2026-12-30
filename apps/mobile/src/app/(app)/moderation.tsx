import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { useFocusEffect, useRouter } from "expo-router";
import { REPORT_REASONS, type ModerationPage, type ModerationStatus, type ReportReason } from "@monapp/shared-types";
import { color, font, radius, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { fetchModerationQueue } from "@/lib/api";
import { loadErrorMessage } from "@/lib/load-error";
import { confirmDestructive } from "@/lib/confirm";
import { useToast } from "@/lib/toast-context";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { TextTabs } from "@/components/text-tabs";
import { Skeleton, loadingAccessibility } from "@/components/skeleton";
import { LoadFailure } from "@/components/load-failure";
import { ErrorMessage } from "@/components/error-message";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { AppRefreshControl } from "@/components/refresh-control";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { ModerationItemCard } from "@/components/moderation-item";
import { ACCESSIBILITY_TEXT_SCALE_FROM } from "@/lib/text-fit";
import { themedStyles } from "@/theme/themed-styles";
import { ApiError } from "@/lib/api-error";
import { stopLookAsAdmin, useLookPagesStatus } from "@/lib/look-pages";
import { reportReasonLabel } from "@/lib/moderation-labels";
import { choiceActions, SettingsRow } from "@/components/settings-rows";

// Modération (lot 5, section 5.B) : réservée aux administrateurs — l'entrée
// des Réglages ne s'affiche que pour eux, et le serveur revérifie le rôle à
// chaque appel (404 pour tout autre compte). Signalements regroupés par
// contenu, « À traiter » et « Traités ».
// Charte d'homogénéité (16 décembre 2026) : la barre des écrans poussés, titre compris (R11) ; « À traiter | Traités »
// en pastilles compactes (R14) ; le champ du lien est le champ commun, clavier d'adresse (R8) ; « Arrêter » demande
// d'abord, au centre (R3), et son résultat est un message flottant (R10), son échec une erreur sous le champ ; les
// boutons sont les boutons communs (R9) ; la file vide est l'écran vide commun (R16) ; tirer pour rafraîchir (R24).
// Version 6 : la page des Réglages (fond à peine gris, blocs blancs) ; chaque signalement est un bloc, le champ du
// lien est posé sur la page.

const STATUSES: readonly ModerationStatus[] = ["open", "handled"];

function useModerationQueue(status: ModerationStatus) {
  const [queue, setQueue] = useState<ModerationPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Une réponse arrivée après un changement d'onglet est ignorée.
  const generation = useRef(0);

  const reload = useCallback(async (): Promise<RefreshOutcome> => {
    const current = ++generation.current;
    setError(null);
    setMoreError(null);
    try {
      const page = await fetchModerationQueue(status);
      if (current !== generation.current) return "failed";
      setQueue(page);
      return "done";
    } catch (e) {
      if (current === generation.current) setError(loadErrorMessage(e, t.moderationQueue.loadError));
      return "failed";
    }
  }, [status]);

  const loadMore = useCallback(async () => {
    if (!queue?.nextCursor || loadingMore) return;
    const current = generation.current;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await fetchModerationQueue(status, queue.nextCursor);
      if (current === generation.current) setQueue({ items: [...queue.items, ...page.items], nextCursor: page.nextCursor });
    } catch (e) {
      if (current === generation.current) setMoreError(loadErrorMessage(e, t.moderationQueue.loadError));
    } finally {
      setLoadingMore(false);
    }
  }, [queue, status, loadingMore]);

  useEffect(() => {
    setQueue(null);
  }, [status]);

  return { queue, error, moreError, loadingMore, reload, loadMore };
}

function QueueSkeleton() {
  return (
    // VoiceOver : un seul élément « Chargement… », occupé (analyse VoiceOver du 16 décembre 2026).
    <View {...loadingAccessibility()}>
      {[0, 1].map((i) => (
        <View key={i} style={styles.skeletonCard}>
          <Skeleton style={{ width: "45%", height: 14, marginBottom: space.sm }} />
          <Skeleton style={{ width: "80%", height: 12, marginBottom: space.xs }} />
          <Skeleton style={{ width: "60%", height: 12 }} />
        </View>
      ))}
    </View>
  );
}

/** Les motifs, dans la langue du moment. */
const stopReasons = () => REPORT_REASONS.map((value) => ({ value, label: reportReasonLabel(value) }));

/** Lot « page look » : arrêter une page signalée, à partir du lien collé (le serveur revérifie le rôle). */
function StopLookField() {
  const status = useLookPagesStatus();
  const { fontScale } = useWindowDimensions();
  const { showToast } = useToast();
  const [link, setLink] = useState("");
  const [reason, setReason] = useState<ReportReason>("inappropriate");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!status?.manage) return null;

  async function stop() {
    setBusy(true);
    setError(null);
    try {
      await stopLookAsAdmin(link.trim(), reason);
      setLink("");
      showToast(t.look.moderationStopped);
    } catch (e) {
      // R28 : l'erreur sous son champ, le lien collé reste.
      setError(e instanceof ApiError ? e.message : t.common.genericError);
    } finally {
      setBusy(false);
    }
  }

  /** Arrêter une page la coupe pour tout le monde, tout de suite : la question au centre d'abord (R3). */
  function askStop() {
    confirmDestructive({ title: t.look.stopConfirm, message: t.look.stopConfirmLine, confirmLabel: t.look.stopConfirmCta, onConfirm: () => void stop() });
  }

  return (
    <View style={styles.lookField}>
      <TextField
        ground="groups"
        label={t.look.moderationField}
        labelAbove={fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM}
        value={link}
        onChangeText={(text) => {
          setLink(text);
          setError(null);
        }}
        error={error}
        keyboardType="url"
        inputMode="url"
        textContentType="URL"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        returnKeyType="done"
        submitBehavior="blurAndSubmit"
        onSubmitEditing={() => {
          if (link.trim() !== "" && !busy) askStop();
        }}
      />
      {/* Le bouton arrive avec un lien : rien à toucher tant qu'il n'y a rien à arrêter. */}
      {link.trim() !== "" || busy ? (
        <>
          <SettingsRow
            title={t.moderationQueue.reasonRow}
            value={reportReasonLabel(reason)}
            menu={{ label: t.moderationQueue.reason, title: t.moderationQueue.reason, actions: choiceActions(stopReasons(), reason, setReason) }}
          />
          <Button variant="secondary" fullWidth label={t.look.stop} onPress={askStop} loading={busy} />
        </>
      ) : null}
    </View>
  );
}

export default function ModerationScreen() {
  const router = useRouter();
  const [status, setStatus] = useState<ModerationStatus>("open");
  const { queue, error, moreError, loadingMore, reload, loadMore } = useModerationQueue(status);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  const { scrolled, scrollProps } = useScrolledUnder();

  const items = queue?.items ?? [];
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={() => (router.canGoBack() ? router.back() : router.replace("/settings"))} title={t.moderationQueue.title} scrolled={scrolled} ground="groups" />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        // Retour du build 14 : la précision d'une décision s'écrit au-dessus du clavier, jamais dessous.
        automaticallyAdjustKeyboardInsets
        refreshControl={<AppRefreshControl onRefresh={reload} />}
        {...scrollProps}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      >
        <StopLookField />
        <View style={styles.tabs}>
          <TextTabs
            gutter={0}
            label={t.moderationQueue.tabs}
            options={STATUSES.map((value) => ({ value, label: value === "open" ? t.moderationQueue.open : t.moderationQueue.handled }))}
            value={status}
            onChange={setStatus}
          />
        </View>

        {error && !queue ? (
          <LoadFailure message={error} onRetry={() => void reload()} />
        ) : !queue ? (
          <QueueSkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            titleFont="system"
            title={status === "open" ? t.moderationQueue.emptyOpen : t.moderationQueue.emptyHandled}
            action={{ label: t.moderationQueue.refresh, onPress: () => reload() }}
          />
        ) : (
          <>
            {error ? <ErrorMessage style={styles.inlineError}>{error}</ErrorMessage> : null}
            {items.map((item) => (
              <ModerationItemCard key={`${item.targetType}:${item.targetId}`} item={item} status={status} onChanged={() => void reload()} />
            ))}
            {moreError ? <ErrorMessage style={styles.inlineError}>{moreError}</ErrorMessage> : null}
            {queue.nextCursor ? <Button variant="secondary" label={t.moderationQueue.loadMore} onPress={() => loadMore()} loading={loadingMore} style={styles.loadMore} /> : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.fondGroupes },
  // Les écrans de réglages : la largeur du contenu de l'app (R19), 16 pt de marge.
  content: { paddingHorizontal: space.page, paddingTop: space.xs, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
  tabs: { marginTop: space.cell, marginBottom: space.md },
  skeletonCard: { backgroundColor: color.surface, borderRadius: radius.photo, borderCurve: "continuous", padding: space.md, marginBottom: space.md },
  inlineError: { fontSize: font.secondary, marginBottom: space.md },
  loadMore: { alignSelf: "center" },
  // Posé sur la page, sans bloc autour.
  lookField: { gap: space.cell },
}));
