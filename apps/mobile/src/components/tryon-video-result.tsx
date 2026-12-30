import type { ReactNode } from "react";
import { Text } from "react-native";
import * as Haptics from "expo-haptics";
import { Button } from "@/components/button";
import { ResultActions } from "@/components/tryon-cabin";
import type { TryonModeProps } from "@/components/tryon-cabin-modes";
import { DecartReminder, ModeIntro, ModePieceLine, ModeScreen } from "@/components/tryon-mode-screen";
import { ResultFrame, VideoWaitLine, WaitFrame } from "@/components/tryon-video-frame";
import { getActiveLocale } from "@/i18n";
import { tryonText } from "@/i18n/tryon";
import { tryonLiveText } from "@/i18n/tryon-live";
import { announce, useAnnounce } from "@/lib/accessibility";
import { confirmDestructive } from "@/lib/confirm";
import { modeAccess } from "@/lib/tryon-modes";
import { canBringAgain, type VideoFailure, type VideoJob } from "@/lib/tryon-video-jobs";
import { videoJobs } from "@/lib/tryon-video-store";
import { failedView } from "@/lib/tryon-video-words";
import { useMembership } from "@/lib/use-membership";
import { useRecount } from "@/lib/use-tryon-recount";
import { useTryonResult } from "@/lib/use-tryon-result";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { color, font, lineHeight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Après la prise (croquis « vattente » et « clip », validés par le fondateur le 30 décembre 2026) : elle part, se prépare, et
// revient avec la pièce. L'essai lui-même vit dans lib/tryon-video-store.ts : cet écran peut se fermer et revenir.

/** L'envoi et l'attente. */
export function VideoWaiting({ job, ...props }: TryonModeProps & { job: VideoJob }) {
  const { mode, allowance, piece, cabin } = props;
  const text = tryonLiveText.video;
  const words = job.state.step === "sending" ? text.sending : job.again ? text.coming : text.waiting;
  useAnnounce(words);
  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) => <WaitFrame room={room} clip={job.clip} piece={piece} />}
      foot={
        <>
          <ModePieceLine mode={mode} allowance={allowance} piece={piece} left={false} />
          <VideoWaitLine since={job.at} />
          <Text style={styles.waiting} accessibilityLiveRegion="polite" testID="attente-video">
            {words}
          </Text>
        </>
      }
    />
  );
}

/** Le résultat : en boucle, muet, avec les gestes de l'essai photo. */
export function VideoResult({ job, film, onAgain, ...props }: TryonModeProps & { job: VideoJob; film: string; /** « Nouvelle vidéo » ; absent quand il n'en reste plus. */ onAgain?: () => void }) {
  const { itemId, piece, keep, shop, cabin } = props;
  const { result } = tryonLiveText.video;
  const gestures = useTryonResult();

  /** La vidéo n'est nulle part ailleurs : la question d'abord (R3). */
  function askRemove() {
    confirmDestructive({ title: result.removeTitle, message: tryonText.cabin.removeBody, confirmLabel: tryonText.cabin.remove, onConfirm: () => videoJobs.remove(itemId) });
  }

  /** Pas enregistrée, elle n'est nulle part ailleurs non plus : la nouvelle prendrait sa place sans un mot. */
  function askAgain(then: () => void) {
    if (job.saved) return then();
    confirmDestructive({ title: result.replaceTitle, message: result.replaceBody, confirmLabel: result.replace, onConfirm: then });
  }

  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) => (
        <ResultFrame
          key={film}
          room={room}
          film={film}
          clip={job.clip}
          onGone={() => videoJobs.filmGone(itemId)}
          onShown={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            announce(result.label);
          }}
        />
      )}
      foot={
        <>
          <ResultActions
            keep={keep}
            onOpinion={() => void gestures.askOpinion(film, "video", piece)}
            onSave={() => void gestures.save(film, "video").then((saved) => saved && videoJobs.saved(itemId))}
            onReport={(reason) => void gestures.report(itemId, reason)}
            onRemove={askRemove}
            working={gestures.working}
            extra={onAgain ? [{ key: "again", label: result.again, systemImage: "camera", onPress: () => askAgain(onAgain) }] : undefined}
          />
          {shop}
        </>
      }
    />
  );
}

/** La vidéo n'a pas abouti : pourquoi, si elle compte, et ce qu'on peut faire. `onRefilm` : devant la caméra. */
export function VideoFailed({ job, why, elsewhere, onRefilm, ...props }: TryonModeProps & { job: VideoJob; why: VideoFailure; /** Une autre vidéo se prépare : sa phrase ; rien ne part avant sa fin. */ elsewhere: string | null; onRefilm: () => void }) {
  const { mode, allowance, itemId, piece, shop, cabin } = props;
  const { video, failed } = tryonLiveText;
  const status = useTryonStatus();
  const member = useMembership();
  const view = failedView(why, status, member, getActiveLocale());
  useAnnounce(`${view.title}. ${view.message}`);

  // L'accord ou l'âge à redonner, la fonction coupée : le statut est relu après chaque essai (lib/tryon-video-store.ts), il décide.
  const consentAsked = modeAccess(allowance) === "consent" || modeAccess(allowance) === "update";
  const action = view.action === "status" ? (consentAsked ? "retry" : "later") : view.action;
  const canRetry = canBringAgain(job) || job.clip !== null;
  const held = elsewhere !== null && !canBringAgain(job);
  // Un envoi perdu a pu être compté : le nombre d'avant serait faux, juste à côté de « regardez ce qu'il vous reste ».
  const recounted = useRecount(why.kind === "server" && why.lost);

  /** Une réponse perdue a pu être comptée : le membre le sait avant d'en utiliser une autre. */
  function askRetry() {
    if (why.kind !== "server" || !why.lost) return void retry();
    const { resendTitle, resendBody, resend } = video.failed;
    confirmDestructive({ title: resendTitle, message: resendBody, confirmLabel: resend, onConfirm: () => void retry() });
  }
  async function retry() {
    if (!(await cabin.askConsent(video.acceptAndSend))) return;
    if (!videoJobs.retry(itemId)) onRefilm();
  }

  let buttons: ReactNode;
  if (action === "retry" && canRetry)
    buttons = (
      <>
        <Button label={failed.retry} onPress={askRetry} disabled={held} fullWidth testID="reessayer-video" />
        {/* Une vidéo déjà prête se rapporte sans rien renvoyer à Decart. */}
        {canBringAgain(job) ? null : (
          <>
            <DecartReminder />
            <Button variant="secondary" label={video.take.again} onPress={onRefilm} disabled={held} fullWidth testID="refaire-video" />
          </>
        )}
      </>
    );
  else if (action === "retry" || action === "restart") buttons = <Button label={failed.restart} onPress={onRefilm} disabled={held} fullWidth testID="recommencer-video" />;
  else {
    // Cette pièce ne peut pas être essayée : fermer ramène là où l'on en choisit une autre. La boutique, elle, la vend toujours.
    const close = <Button variant={shop ? "secondary" : "primary"} label={tryonText.sheet.close} onPress={cabin.askLeave} fullWidth testID="fermer-echec" />;
    buttons = !shop ? (
      close
    ) : action === "piece" ? (
      <>
        {shop}
        {close}
      </>
    ) : (
      shop
    );
  }

  return (
    <ModeScreen
      cabin={cabin}
      frame={(room) => <ModeIntro room={room} title={view.title} body={view.message} note={view.note ?? undefined} />}
      foot={
        <>
          <ModePieceLine mode={mode} allowance={allowance} piece={piece} left={recounted} />
          {buttons}
          {held && (action === "retry" || action === "restart") ? <Text style={styles.held}>{elsewhere}</Text> : null}
        </>
      }
    />
  );
}

const styles = themedStyles(() => ({
  held: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, textAlign: "center" },
  waiting: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.brume, textAlign: "center" },
}));
