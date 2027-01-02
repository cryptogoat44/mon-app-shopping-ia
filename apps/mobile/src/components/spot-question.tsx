// Le bloc « question » de « Entourez la pièce » (lot « socle » du build 7), sorti de app/(app)/spot/lancer.tsx pour
// qu'un autre écran puisse l'afficher sous un autre média ; son état vient de lib/use-spot-question.ts. Rien n'a
// changé de ce qu'il montre : mêmes textes, mêmes hauteurs, même attente, mêmes retours.
//   <SpotQuestion>        : sous l'image — la pastille du lien, la question, le champ, l'accord, « Spotter cette pièce »,
//                           ou l'état du lancement (recherche à vérifier) ; et la feuille de la limite du mois.
//   <SpotQuestionLimits>  : l'avis des limites (Spotter en pause, part du jour épuisée), au-dessus de l'image.
//   <SpotQuestionWaiting> : l'attente de la recherche, en plein écran — LE SEUL endroit où elle est rendue.
// Décision du fondateur du 16 décembre 2026 (au soir) : l'analyse automatique d'une vidéo par l'IA est retirée ; plus
// d'écran d'accord, de « pièce non repérée » ni d'« analyse interrompue » ici. Une vidéo arrive sur ce bloc comme une
// photo (l'image du moment choisi), et son attente est celle d'une photo.
import type { StyleProp, ViewStyle } from "react-native";
import { t } from "@/i18n";
import type { LaunchPhase, useSpotLaunch } from "@/lib/use-spot-launch";
import type { SpotQuestionState } from "@/lib/use-spot-question";
import { LimitSheet } from "@/components/limit-sheet";
import { AskView, type AskProps } from "@/components/spot-launch-views";
import { SpotWaitingScreen } from "@/components/spot-waiting";
import { CancelledNote, SearchRecoveryView } from "@/components/search-recovery";
import { SearchLimitsNotice } from "@/components/search-limits-notice";
import { VideoContextLabel } from "@/components/video-context-label";

const SLOW_PHOTO_MS = 20_000;

/** Vue de chaque état, hors attente (plein écran) : la question, ou la recherche à vérifier. */
function PhaseContent({ phase, flow, ask }: { phase: LaunchPhase; flow: ReturnType<typeof useSpotLaunch>; ask: AskProps }) {
  switch (phase.kind) {
    case "ask":
    case "working":
      return (
        <>
          {phase.kind === "ask" && phase.cancelled ? <CancelledNote /> : null}
          <AskView {...ask} />
        </>
      );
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
  const { flow, ask, blocked, measureAsk, launchButton, remaining, limitSheet, closeLimit } = question;
  return (
    <>
      {/* Mission « liens vidéo » : recherche associée à une vidéo (lecteur, ou lien en attente), avec sa croix — sous la photo, avant le bouton. */}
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
      {/* Formules : la part du mois utilisée, ce qu'on peut faire (rien sans formules). */}
      <LimitSheet visible={limitSheet.open} resumesOn={limitSheet.resumesOn} onClose={closeLimit} />
    </>
  );
}

/** L'avis des limites, seulement à la question et quand le serveur refuserait. */
export function SpotQuestionLimits({ question, style }: { question: SpotQuestionState; style?: StyleProp<ViewStyle> }) {
  return question.flow.phase.kind === "ask" && question.blocked ? <SearchLimitsNotice notice={question.limits.notice} style={style} /> : null;
}

/** La recherche est partie : l'écran entier cède la place à l'attente (null sinon). Le seul endroit où l'attente de
 * « Spotter cette pièce » est rendue ; le lot « attente » la remplacera ici. Toujours l'identification de la zone
 * entourée (photo, capture ou image du moment d'une vidéo) : jamais les mots sous le titre. */
export function SpotQuestionWaiting({ question }: { question: SpotQuestionState }) {
  const { flow } = question;
  if (flow.phase.kind !== "working") return null;
  return (
    <SpotWaitingScreen
      image={flow.waitingImage}
      title={t.analysis.title}
      query=""
      usual={t.analysis.usual}
      slowAfterMs={SLOW_PHOTO_MS}
      onCancel={flow.cancel}
      onClose={flow.close}
      onLeave={flow.leave}
    />
  );
}
