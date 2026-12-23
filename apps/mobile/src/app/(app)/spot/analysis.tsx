import { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { color, size, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { closeSpotter } from "@/lib/spot-navigation";
import { draftImageUri, getDraft } from "@/lib/spot-draft";
import { checkSearch, identifyDraft, type IdentifyOutcome } from "@/lib/spot-identify";
import { notifyAppForeground, recheckOnReturn, type UnsettledState } from "@/lib/spot-recovery";
import { getSpotVideo } from "@/lib/spot-video";
import { rememberLaunch } from "@/lib/your-piece";
import { useForegroundReturn } from "@/lib/use-foreground-return";
import { useBackGesture } from "@/lib/use-back-gesture";
import { track } from "@/lib/analytics";
import { handedIssue, waitBeforeResults } from "@/lib/use-spot-launch";
import { handOverSearch, settleHandedOver } from "@/lib/background-search";
import { WAITING_ENTRY } from "@/lib/waiting-timeline";
import { SpotWaitingScreen } from "@/components/spot-waiting";
import { SearchRecoveryView } from "@/components/search-recovery";
import { SpotFlowHeader } from "@/components/spot-flow-header";
import { themedStyles } from "@/theme/themed-styles";

const SLOW_AFTER_MS = 20_000;

// Identification après une correction (recadrage, autre moment de la vidéo,
// image choisie au curseur) : 1 crédit SerpApi. Même écran d'attente que le
// parcours unique (lot 4 ter). « Annuler » abandonne la requête côté app ; il
// ne promet rien sur le crédit, qui peut déjà être engagé — le numéro reste
// dans le brouillon : relancée à l'identique, la recherche est relue, pas
// repayée. Recherche coupée : « Relancer » ou « Vérifier à nouveau », jamais
// de relance sans geste (lib/spot-recovery.ts).
export default function AnalysisScreen() {
  const router = useRouter();
  const draft = getDraft();
  const imageUri = draft ? draftImageUri(draft) : null;
  const controller = useRef<AbortController | null>(null);
  // Croquis 45 « Ne plus attendre sans rien faire » (validé par le fondateur le 16 décembre 2026) : les identifications
  // confiées à l'arrière-plan par « Continuer à naviguer » (leur contrôleur → le ticket de lib/background-search.ts).
  const handedOver = useRef(new Map<AbortController, number>());
  const [unsettled, setUnsettled] = useState<{ searchId: string; state: UnsettledState } | null>(null);
  // Build 11, troisième vague (lib/back-gesture.ts) : pendant l'identification, aucun geste de retour (il abandonnerait
  // la requête) ; une recherche restée sans issue, où rien ne tourne : glisser depuis le bord gauche, comme « Retour ».
  useBackGesture(unsettled !== null);

  /** Une tâche à la fois (la précédente est abandonnée) : son issue ouvre le
   * résultat, ou dit où en est la recherche. Build 7 : le résultat s'ouvre après
   * le squelette minimal et le préchargement de la grande image, sans animation
   * (`entree: "attente"`) ; « Annuler » ou l'écran quitté pendant ce temps :
   * rien ne s'ouvre. */
  function follow(task: (signal: AbortSignal) => Promise<IdentifyOutcome>) {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const startedAt = Date.now();
    setUnsettled(null);
    void task(abort.signal).then(async (outcome) => {
      const ticket = handedOver.current.get(abort);
      if (ticket !== undefined) {
        // Confiée à l'arrière-plan : son issue part à la bannière, rien ne s'ouvre ici.
        handedOver.current.delete(abort);
        settleHandedOver(ticket, handedIssue(outcome.kind === "done" ? { kind: "result", searchId: outcome.searchId } : outcome));
        return;
      }
      if (abort.signal.aborted || outcome.kind === "cancelled") return;
      if (outcome.kind === "unsettled") return setUnsettled({ searchId: outcome.searchId, state: outcome.state });
      await waitBeforeResults(startedAt);
      // « Continuer à naviguer » touché pendant ces 500 ms : la bannière, pas l'écran.
      const late = handedOver.current.get(abort);
      if (late !== undefined) {
        handedOver.current.delete(abort);
        settleHandedOver(late, handedIssue({ kind: "result", searchId: outcome.searchId }));
        return;
      }
      if (abort.signal.aborted || controller.current !== abort) return;
      controller.current = null;
      // Version 6 : l'image vue, sa zone, son moment et ses mots prennent le numéro de cette recherche (lib/your-piece.ts).
      rememberLaunch(outcome.searchId, getDraft(), imageUri, getSpotVideo() !== null);
      const params: Record<string, string> = { entree: WAITING_ENTRY };
      if (outcome.searchId) params.searchId = outcome.searchId;
      router.replace({ pathname: "/spot/result", params });
    });
  }
  const recheck = (searchId: string) => follow((signal) => checkSearch(searchId, signal));
  function relaunch() {
    const current = getDraft();
    if (!current) return closeSpotter(router);
    follow((signal) => identifyDraft(current, signal));
  }

  useEffect(() => {
    if (!draft || !imageUri) {
      closeSpotter(router);
      return;
    }
    follow((signal) => identifyDraft(draft, signal));
    // Quitter l'écran abandonne la requête ; son numéro reste dans le brouillon.
    return () => controller.current?.abort();
    // Une seule identification par ouverture de l'écran.
  }, []);

  // Retour dans l'app : l'identification en cours relit sa recherche ; une
  // recherche restée sans issue est relue (gratuit), jamais relancée seule.
  useForegroundReturn(() => {
    notifyAppForeground();
    if (unsettled && recheckOnReturn(unsettled.state)) recheck(unsettled.searchId);
  });

  function handleCancel() {
    controller.current?.abort();
    track("spot_cancelled");
    router.back();
  }

  function handleClose() {
    controller.current?.abort();
    closeSpotter(router);
  }

  /** Croquis 45 : « Continuer à naviguer » — l'identification continue (son contrôleur n'est plus celui de l'écran :
   * le quitter ne l'annule plus), le parcours se referme comme « Fermer », la bannière dira la suite. */
  function handleLeave() {
    const running = controller.current;
    if (!running) return;
    handedOver.current.set(running, handOverSearch());
    controller.current = null;
    closeSpotter(router);
  }

  if (!draft || !imageUri) return <View style={styles.screen} />;

  if (unsettled) {
    return (
      <SafeAreaView style={styles.page}>
        {/* Charte d'homogénéité (R11, 16 décembre 2026) : la barre commune des écrans du Spotter, « Fermer » seul (le
            retour est l'action du contenu). */}
        <SpotFlowHeader onClose={handleClose} gutter={space.page} />
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
          <SearchRecoveryView
            state={unsettled.state}
            onRelaunch={relaunch}
            onCheck={() => recheck(unsettled.searchId)}
            back={{ label: t.common.back, onPress: () => router.back() }}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SpotWaitingScreen
      image={{ source: { uri: imageUri }, size: draft.imageSize, crop: draft.crop }}
      title={t.analysis.title}
      usual={t.analysis.usual}
      slowAfterMs={SLOW_AFTER_MS}
      onCancel={handleCancel}
      onClose={handleClose}
      onLeave={handleLeave}
    />
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  page: { flex: 1, backgroundColor: color.porcelaine },
  // Charte d'homogénéité (R19, 16 décembre 2026) : 20 pt de marge, comme les autres écrans du Spotter.
  content: { paddingHorizontal: space.page, paddingBottom: space.xxl, maxWidth: size.contentMaxWidth, alignSelf: "center", width: "100%" },
}));
