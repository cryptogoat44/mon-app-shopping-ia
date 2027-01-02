import { useEffect, useRef, useState } from "react";
import type { TryonReportReason } from "@monapp/shared-types";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { getActiveLocale } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { tryonLiveText } from "@/i18n/tryon-live";
import { refreshMembership } from "@/lib/membership";
import { useToast } from "@/lib/toast-context";
import { reportTryonResult } from "@/lib/tryon-api";
import { opinionMessage, type TryonPiece } from "@/lib/tryon-cabin";
import { mentionedClip, saveToPhotos, shareFile } from "@/lib/tryon-clip";
import { failureOf, reportFailureMessage } from "@/lib/tryon-flow";
import { buildReport } from "@/lib/tryon-read";
import { showAccessRefused } from "@/lib/tryon-refused";
import { refreshTryonStatus, tryonStatus } from "@/lib/tryon-status";

// Ce qu'on fait d'une vidéo produite ou d'une photo du miroir, les mêmes gestes que sous l'essai photo (ResultActions,
// components/tryon-cabin.tsx) : l'enregistrer dans Photos, demander un avis, la signaler. Un geste à la fois.

type Kind = "video" | "photo";

export interface ResultGestures {
  /** « Enregistrer » : dans Photos, seulement par ce geste. Le dit ; refusé par le membre, ouvre les réglages de l'iPhone. Vrai :
   * elle y est. */
  save: (uri: string, kind: Kind) => Promise<boolean>;
  /** « Avis ». LE point unique : le serveur n'envoie aujourd'hui à un ami que l'image d'un essai photo (« Avis »,
   * lib/tryon/shareEligibility côté serveur) ; une vidéo ou une photo du miroir passe donc par la feuille de partage de
   * l'iPhone, avec la question et le lien de la pièce. Le jour où le serveur les accepte, la feuille « Demander un avis »
   * (components/tryon-opinion.tsx) s'ouvre d'ici. */
  askOpinion: (uri: string, kind: Kind, piece: TryonPiece) => Promise<void>;
  /** « Signaler » : la pièce et le motif, aucune image. */
  report: (itemId: string, reason: TryonReportReason) => Promise<void>;
  busy: boolean;
  /** Le geste qui prépare une vidéo (sa mention s'y grave, quelques secondes) : sa case le montre. */
  working: ResultWork | null;
}

export type ResultWork = "save" | "opinion";

/** Ce qui sort de l'app dit toujours qu'une IA l'a fait : gravé dans la photo du miroir dès la prise, dans la vidéo ici. */
const readyToLeave = (uri: string, kind: Kind) => (kind === "video" ? mentionedClip(uri, `${tryonLiveText.video.madeByAi} · ${APP_NAME_DISPLAY}`) : Promise.resolve(uri));

export function useTryonResult(): ResultGestures {
  const { showToast } = useToast();
  const acting = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState<ResultWork | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function once(run: () => Promise<void>): Promise<void> {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    try {
      await run();
    } finally {
      acting.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  /** Le fichier à faire sortir, sa case occupée le temps qu'il soit prêt. */
  async function prepared(uri: string, kind: Kind, work: ResultWork): Promise<string | null> {
    if (kind === "video") setWorking(work);
    const file = await readyToLeave(uri, kind);
    if (mounted.current) setWorking(null);
    return file;
  }

  return {
    busy,
    working,
    save: async (uri, kind) => {
      let saved = false;
      await once(async () => {
        const { save } = tryonLiveText;
        const file = await prepared(uri, kind, "save");
        const done = file ? await saveToPhotos(file) : "failed";
        saved = done === "saved";
        if (done === "saved") return showToast(save[kind]);
        if (done === "failed") return showToast(save.failed);
        showAccessRefused("photos");
      });
      return saved;
    },
    askOpinion: (uri, kind, piece) =>
      once(async () => {
        const file = await prepared(uri, kind, "opinion");
        if (!file) return showToast(tryonText.cabin.shareError);
        await shareFile(file, opinionMessage(piece)).catch(() => showToast(tryonText.cabin.shareError));
      }),
    report: (itemId, reason) =>
      once(async () => {
        const body = buildReport(itemId, reason, "");
        if (!body) return;
        try {
          await reportTryonResult(body);
          showToast(tryonText.report.thanks);
        } catch (error) {
          showToast(reportFailureMessage(failureOf(error), tryonStatus(), getActiveLocale()));
        }
      }),
  };
}

/** Après un essai lancé, réussi ou perdu de vue : ce qu'il reste est relu, dans la cabine et dans les écrans des formules. */
export function countAgain(): void {
  refreshTryonStatus().catch(() => {});
  refreshMembership().catch(() => {});
}
