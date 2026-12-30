import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import { Button } from "@/components/button";
import { CheckboxRow } from "@/components/checkbox-row";
import type { TryonModeProps } from "@/components/tryon-cabin-modes";
import { DecartReminder, ModeIntro, ModeInvitation, ModePieceLine, ModeScreen } from "@/components/tryon-mode-screen";
import { FilmingStage } from "@/components/tryon-video-camera";
import { TakeFrame } from "@/components/tryon-video-frame";
import { VideoFailed, VideoResult, VideoWaiting } from "@/components/tryon-video-result";
import { getActiveLocale } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { tryonLiveText } from "@/i18n/tryon-live";
import { useAnnounce } from "@/lib/accessibility";
import { useToast } from "@/lib/toast-context";
import { attestedFor } from "@/lib/tryon-cabin";
import { modeAccess } from "@/lib/tryon-modes";
import { showAccessRefused } from "@/lib/tryon-refused";
import { cameraOn, onAir } from "@/lib/tryon-video";
import { runningVideo } from "@/lib/tryon-video-jobs";
import { tellVideoNews, videoJobs } from "@/lib/tryon-video-store";
import { failedView } from "@/lib/tryon-video-words";
import { cameraAllowed, useFilming, useVideoJobs } from "@/lib/use-tryon-video";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { color, font, lineHeight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Le mode « Vidéo » de la cabine (croquis validés par le fondateur le 30 décembre 2026) : on pose l'iPhone, 5 secondes pour se
// placer, 10 secondes filmées, et la pièce suit. Chargé seulement quand on l'ouvre (components/tryon-cabin-modes.tsx).
// Ce fichier choisit l'écran ; chacun a le sien :
// - la caméra, le minuteur, la prise en cours : components/tryon-video-camera.tsx (étapes : lib/tryon-video.ts) ;
// - la prise à revoir : ici ;
// - l'envoi, l'attente, le résultat, l'échec : components/tryon-video-result.tsx. L'essai vit hors de l'écran
//   (lib/tryon-video-store.ts) : fermer la cabine ne l'arrête pas, et il se retrouve sur la même pièce.

export function TryonVideo(props: TryonModeProps) {
  const { mode, allowance, itemId, piece, userId, cabin } = props;
  const { video, intro, failed: failedWords } = tryonLiveText;
  const { showToast } = useToast();
  const status = useTryonStatus();
  const jobs = useVideoJobs();
  const filming = useFilming();
  const { state, tell } = filming;
  const { step } = state;
  // La case obligatoire : à cocher pour chaque prise.
  const [ticked, setTicked] = useState<string | null>(null);
  const attested = attestedFor(ticked, state.clip);
  const job = jobs.get(itemId) ?? null;
  const running = runningVideo(jobs);
  /** Une autre pièce a sa vidéo en cours : le serveur n'en prépare qu'une à la fois. */
  const elsewhere = running && running.itemId !== itemId ? video.ready.busy(running.name) : null;
  const access = modeAccess(allowance);
  const closed = access === "not_included" || access === "none_left";
  /** Ce qui attendait et l'autorisation de la caméra sont connus : avant, rien ne s'écrit, pour ne pas changer aussitôt. */
  const [known, setKnown] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    tellVideoNews(showToast);
    videoJobs.enter(userId);
    const leave = videoJobs.watch(itemId);
    void cameraAllowed(false).then((allowed) => {
      if (!mounted.current) return;
      setKnown(true);
      // Tout est déjà accordé : la caméra s'allume, comme dans l'appareil photo.
      if (allowed && access === "ready" && !videoJobs.all().has(itemId) && !runningVideo(videoJobs.all())) tell({ kind: "open" });
    });
    return () => {
      mounted.current = false;
      leave();
    };
  }, []);

  // La croix, le retour, un autre mode : ce qu'ils font à cette étape.
  useEffect(() => {
    const { leaveTitle, leaveBody } = tryonLiveText.video.take;
    cabin.setLeave(
      onAir(step) ? { kind: "own", onLeave: () => tell({ kind: "cancel" }) } : step === "take" ? { kind: "ask", title: leaveTitle, message: leaveBody, confirmLabel: tryonText.cabin.leave } : null
    );
  }, [step]);

  /** La caméra ne répond pas : dit dans la glace ; tout autre raison, sous elle. */
  const dark = state.notice === "camera" && !state.live ? { title: video.missed.cameraTitle, body: video.missed.camera } : null;
  const notice = state.notice && state.notice !== "camera" ? video.missed[state.notice] : null;
  useAnnounce(cameraOn(step) && !onAir(step) ? (dark ? `${dark.title}. ${dark.body}` : notice) : null);

  /** Un geste à la fois : une seconde pression pendant une question ne relance rien. */
  async function once(run: () => Promise<void>): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    try {
      await run();
    } finally {
      busy.current = false;
    }
  }

  /** Rien ne part, et la caméra ne s'allume pas, avant l'accord. iOS pose ensuite sa propre question, une seule fois. */
  const openCamera = () =>
    once(async () => {
      // Plus rien à utiliser : l'écran qui le dit, sans allumer la caméra.
      if (closed) return videoJobs.remove(itemId);
      if (!(await cabin.askConsent(video.acceptAndFilm))) return;
      const allowed = await cameraAllowed(true);
      if (!mounted.current) return;
      if (!allowed) return showAccessRefused("camera");
      if (videoJobs.all().get(itemId)?.state.step === "failed") videoJobs.remove(itemId);
      tell({ kind: "open" });
    });

  const send = () =>
    once(async () => {
      const { clip } = state;
      if (!clip || !attested || !(await cabin.askConsent(video.acceptAndSend)) || !mounted.current) return;
      if (!videoJobs.send({ itemId, name: piece.name, clip })) return tell({ kind: "gone" });
      filming.handOver();
      tell({ kind: "close" });
    });

  if (cameraOn(step)) {
    const kept = job?.state.step === "done";
    return (
      <FilmingStage
        filming={filming}
        cabin={cabin}
        dark={dark}
        foot={
          <>
            <ModePieceLine mode={mode} allowance={allowance} piece={piece} />
            {dark ? (
              <Button label={failedWords.retry} onPress={() => tell({ kind: "back" })} fullWidth testID="rallumer-camera" />
            ) : (
              <>
                <Button label={video.ready.shoot} onPress={() => tell({ kind: "start", room: filming.room() })} disabled={!state.live || elsewhere !== null} fullWidth testID="filmer" />
                <DecartReminder />
              </>
            )}
            {!dark && (notice || elsewhere || !kept) ? <Text style={styles.note}>{notice ?? elsewhere ?? video.ready.guidance}</Text> : null}
            {kept ? <Button variant="tertiary" label={video.ready.review} onPress={() => tell({ kind: "close" })} fullWidth testID="revoir-la-video" /> : null}
          </>
        }
      />
    );
  }

  if (step === "take" && state.clip) {
    const { clip } = state;
    return (
      <ModeScreen
        cabin={cabin}
        frame={(room) => <TakeFrame key={clip} room={room} clip={clip} onGone={() => tell({ kind: "gone" })} />}
        foot={
          <>
            <ModePieceLine mode={mode} allowance={allowance} piece={piece} />
            <CheckboxRow label={tryonLiveText.attest.video} checked={attested} onToggle={() => setTicked(attested ? null : clip)} />
            <Button label={video.take.use} onPress={() => void send()} disabled={elsewhere !== null || !attested} fullWidth testID="essayer-sur-cette-video" />
            <DecartReminder />
            <Button variant="secondary" label={video.take.again} onPress={() => tell({ kind: "retake", room: filming.room() })} fullWidth testID="refaire-video" />
            {elsewhere ? <Text style={styles.note}>{elsewhere}</Text> : null}
          </>
        }
      />
    );
  }

  if (job?.state.step === "sending" || job?.state.step === "waiting") return <VideoWaiting {...props} job={job} />;
  if (job?.state.step === "done") return <VideoResult {...props} job={job} film={job.state.film} onAgain={closed || elsewhere ? undefined : () => void openCamera()} />;
  // Plus de vidéo, ou plus dans la formule : l'écran qui le dit, avec la date, plutôt qu'un échec.
  const counted = job?.state.step === "failed" && failedView(job.state.why, status, null, getActiveLocale()).action === "status";
  if (job?.state.step === "failed" && !(closed && counted)) return <VideoFailed {...props} job={job} why={job.state.why} elsewhere={elsewhere} onRefilm={() => void openCamera()} />;
  if (closed) return <ModeInvitation {...props} />;

  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) => (known ? <ModeIntro room={room} title={intro.video.title} body={intro.video.body} /> : null)}
      foot={
        <>
          <ModePieceLine mode={mode} allowance={allowance} piece={piece} />
          <Button label={video.film} onPress={() => void openCamera()} disabled={elsewhere !== null} fullWidth testID="me-filmer" />
          <DecartReminder />
          {elsewhere ? <Text style={styles.note}>{elsewhere}</Text> : null}
        </>
      }
    />
  );
}

const styles = themedStyles(() => ({
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, textAlign: "center" },
}));
