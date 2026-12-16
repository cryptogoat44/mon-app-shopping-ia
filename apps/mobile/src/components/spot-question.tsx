// Le bloc « question » de « Entourez la pièce » (lot « socle » du build 7), sorti de app/(app)/spot/lancer.tsx pour
// qu'un autre écran puisse l'afficher sous un autre média ; son état vient de lib/use-spot-question.ts. Rien n'a
// changé de ce qu'il montre : mêmes textes, mêmes hauteurs, même attente, mêmes retours.
//   <SpotQuestion>        : sous l'image — la pastille du lien, la question, le champ, l'accord, « Spotter cette pièce »,
//                           ou l'état du lancement (accord de l'IA, pièce non trouvée, panne, recherche à vérifier).
//   <SpotQuestionLimits>  : l'avis des limites (Spotter en pause, part du jour épuisée), au-dessus de l'image.
//   <SpotQuestionWaiting> : l'attente de la recherche, en plein écran — LE SEUL endroit où elle est rendue.
import type { StyleProp, ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { t } from "@/i18n";
import type { LaunchPhase, useSpotLaunch } from "@/lib/use-spot-launch";
import type { SpotQuestionState } from "@/lib/use-spot-question";
import { AskView, ConsentView, FallbackView, type Action, type AskProps } from "@/components/spot-launch-views";
import { SpotWaitingScreen } from "@/components/spot-waiting";
import { CancelledNote, SearchRecoveryView } from "@/components/search-recovery";
import { SearchLimitsNotice } from "@/components/search-limits-notice";
import { VideoContextLabel } from "@/components/video-context-label";

const SLOW_VIDEO_MS = 45_000;
const SLOW_PHOTO_MS = 20_000;

/** Vue de chaque état, hors attente (plein écran). Le choix manuel n'apparaît
 * qu'en repli : pièce non repérée ou panne. */
function PhaseContent({ phase, flow, ask }: { phase: LaunchPhase; flow: ReturnType<typeof useSpotLaunch>; ask: AskProps }) {
  const router = useRouter();
  const manual: Action = { label: t.videoAuto.chooseMyself, onPress: flow.chooseMyself };
  switch (phase.kind) {
    case "ask":
    case "working":
      return (
        <>
          {phase.kind === "ask" && phase.cancelled ? <CancelledNote /> : null}
          <AskView {...ask} />
        </>
      );
    case "consent":
      return (
        <ConsentView saving={flow.saving} error={flow.consentError} onAccept={flow.accept} onChooseMyself={flow.decline} onPolicy={() => router.push("/confidentialite")} />
      );
    case "not_found":
      return <FallbackView failure={false} title={t.videoAuto.notFoundTitle} text={t.videoAuto.notFound} actions={[manual, { label: t.videoAuto.editQuery, onPress: flow.ask }]} />;
    case "failed": {
      const retryable = phase.reason === "check" || phase.reason === "unavailable" || phase.reason === "network" || phase.reason === "video";
      const text = phase.reason === "check" ? t.videoAuto.checkFailed : t.videoAuto.failure[phase.reason];
      return <FallbackView failure title={t.videoAuto.failedTitle} text={text} actions={retryable ? [{ label: t.common.retry, onPress: flow.retry }, manual] : [manual]} />;
    }
    case "prepare_failed":
      return <FallbackView failure title={t.videoAuto.failedTitle} text={t.video.frameError} actions={[{ label: t.common.retry, onPress: flow.retryPrepare }, manual]} />;
    case "unsettled":
      return <SearchRecoveryView state={phase.state} onRelaunch={flow.relaunch} onCheck={flow.recheck} back={{ label: t.common.back, onPress: flow.ask }} />;
  }
}

export interface SpotQuestionProps {
  question: SpotQuestionState;
  /** Une image est affichée au-dessus (photo, image d'une vidéo) : la pastille du lien vidéo associé s'y rattache. */
  photoShown: boolean;
}

/** Sous l'image : la question et « Spotter cette pièce », ou l'état du lancement. */
export function SpotQuestion({ question, photoShown }: SpotQuestionProps) {
  const { flow, ask, blocked, measureAsk, launchButton, remaining } = question;
  return (
    // Mission « liens vidéo » : recherche associée à une vidéo (lecteur, ou lien en attente), avec sa croix — sous la photo, avant le bouton.
    <PhaseContent
      phase={flow.phase}
      flow={flow}
      ask={{
        ...(blocked ? { ...ask, canLaunch: false } : ask),
        context: photoShown ? <VideoContextLabel /> : undefined,
        onMeasure: measureAsk,
        buttonRef: launchButton,
        // Croquis 48 : les recherches restantes, juste au-dessus de « Spotter cette pièce ».
        remaining,
      }}
    />
  );
}

/** L'avis des limites, seulement à la question et quand le serveur refuserait. */
export function SpotQuestionLimits({ question, style }: { question: SpotQuestionState; style?: StyleProp<ViewStyle> }) {
  return question.flow.phase.kind === "ask" && question.blocked ? <SearchLimitsNotice notice={question.limits.notice} style={style} /> : null;
}

/** La recherche est partie : l'écran entier cède la place à l'attente (null sinon). Le seul endroit où l'attente de
 * « Spotter cette pièce » est rendue ; le lot « attente » la remplacera ici. */
export function SpotQuestionWaiting({ question }: { question: SpotQuestionState }) {
  const { flow, media, query } = question;
  if (flow.phase.kind !== "working") return null;
  const isVideo = media.source === "video";
  const identifying = !isVideo || Boolean(flow.waitingImage?.crop);
  return (
    <SpotWaitingScreen
      image={flow.waitingImage}
      title={identifying ? t.analysis.title : t.launch.waitingVideo}
      query={identifying ? "" : query}
      usual={isVideo ? t.launch.usualVideo : t.analysis.usual}
      slowAfterMs={isVideo ? SLOW_VIDEO_MS : SLOW_PHOTO_MS}
      onCancel={flow.cancel}
      onClose={flow.close}
      onLeave={flow.leave}
    />
  );
}
