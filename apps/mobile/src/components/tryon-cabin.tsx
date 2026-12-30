import { useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Linking, Modal, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import type { TryonReportReason } from "@monapp/shared-types";
import { ACTION_ROW_ICON_SIZE, ActionCell, ActionCellMenu, ActionRow } from "@/components/action-row";
import { Button } from "@/components/button";
import { CHECKBOX_SIZE, CheckboxRow } from "@/components/checkbox-row";
import { ErrorMessage } from "@/components/error-message";
import { CloseIcon, DownloadIcon, MoreIcon, SendIcon } from "@/components/icons";
import { KeepIcon } from "@/components/living-icons";
import { Pop } from "@/components/pop";
import { SafeAreaView } from "@/components/safe-area";
import { BAR_TEXT_MAX_SCALE } from "@/components/screen-header";
import { SpotImage } from "@/components/spot-image";
import { RewardQuestionHost } from "@/components/reward-question";
import type { TryonKeep } from "@/components/tryon-window";
import { TryonOpinion } from "@/components/tryon-opinion";
import { CabinPill, EmptyFrame, PhotoFrame, WaitingLine, type Room } from "@/components/tryon-cabin-frame";
import { CabinModes } from "@/components/tryon-cabin-modes";
import { getActiveLocale, t } from "@/i18n";
import { formulesText } from "@/i18n/formules";
import { tryonText } from "@/i18n/tryon";
import { announce } from "@/lib/accessibility";
import { abortForTimeout } from "@/lib/app-timeout";
import { confirmDestructive } from "@/lib/confirm";
import { formulasForSale } from "@/lib/formulas-for-sale";
import { imageFileFromUri } from "@/lib/image-file";
import { membership, refreshMembership } from "@/lib/membership";
import { higherFormulaOffered } from "@/lib/month-searches";
import type { MenuAction } from "@/lib/native-menus";
import { OnNight } from "@/lib/on-night";
import { holdLightStatusBar } from "@/lib/preferences-context";
import { ACCESSIBILITY_TEXT_SCALE_FROM, contentWidth, wordSafeMaxScale } from "@/lib/text-fit";
import { useToast } from "@/lib/toast-context";
import { reportTryonResult, runTryon } from "@/lib/tryon-api";
import { attestedFor, cabinFailure, isQuotaFailure, opinionMessage, outOfTries, triesLeftText, type OwnPhoto, type OwnPhotoPick, type TryonPiece } from "@/lib/tryon-cabin";
import {
  CLIENT_TIMEOUT_MS,
  failureNeedsCounter,
  failureNeedsStatus,
  failureOf,
  parisDay,
  photoRefusalMessage,
  quotaMessage,
  reportFailureMessage,
  stepForStatus,
  type TryonFailure,
} from "@/lib/tryon-flow";
import { chooseOwnPhoto, readOwnPhoto, takeOwnPhoto } from "@/lib/tryon-own-photo";
import type { CabinMode } from "@/lib/tryon-modes";
import { REPORT_REASONS, buildReport } from "@/lib/tryon-read";
import { shareTryonImage } from "@/lib/tryon-share";
import { refreshTryonStatus, updateTryonStatus } from "@/lib/tryon-status";
import { rewardPromise } from "@/lib/rewards";
import { useMembership } from "@/lib/use-membership";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useRewards } from "@/lib/use-rewards";
import type { ResultWork } from "@/lib/use-tryon-result";
import { useTryonStatus } from "@/lib/use-tryon-status";
import { useWindowOpen } from "@/lib/open-windows";
import { WindowBelow, useWindowsAbove } from "@/lib/windows-above";
import { keepFill } from "@/theme/motion";
import { withPressed } from "@/theme/pressed";
import { color, font, lineHeight, serifFont, serifLineHeight, size, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// La cabine d'essayage (croquis validés par le fondateur le 30 décembre 2026) : un plein écran noir le jour et la nuit, comme
// l'attente du Spotter. Une glace (components/tryon-cabin-frame.tsx) et, dessous, ce qu'on peut faire : choisir sa photo,
// essayer, puis garder, demander un avis, enregistrer, aller à la boutique. La photo reste sur l'iPhone d'un essai à l'autre
// (lib/tryon-own-photo.ts) ; l'image produite ne vit qu'ici, en mémoire, sauf envoyée à un ami ou publiée (components/tryon-opinion.tsx). Les échecs ne comptent jamais, et le disent.
// `Scene` est la cabine PHOTO. La vidéo et le miroir, quand le serveur les propose, sont d'autres écrans posés par-dessus
// (components/tryon-cabin-modes.tsx, qui dit qui fait quoi), avec la même barre, la même glace et le même pied (exportés d'ici).

export type { CabinMode };

/** L'état d'un essai. `failure` : gardé tel quel, ses mots se calculent à l'affichage. */
type Try = { step: "idle" } | { step: "running" } | { step: "failed"; failure: TryonFailure } | { step: "result"; image: string };
const IDLE: Try = { step: "idle" };

/** La glace ne descend jamais sous cette hauteur : au-dessous, la page défile. En très grand texte, elle garde la largeur
 * de sa pastille (« Maintenir : avant »). */
const FRAME_MIN = 220;
const FRAME_MIN_LARGE = 360;
/** La case à cocher de la photo, sur deux lignes : un peu plus haute qu'un bouton. */
const ATTEST_HEIGHT = 2 * lineHeight.caption + (size.touchTarget - CHECKBOX_SIZE);
/** Le bas de la cabine garde sa hauteur d'une étape à l'autre (la ligne de la pièce, un bouton et la case, marges comprises) :
 * la photo ne bouge pas entre le choix, l'attente et le résultat. En passant d'un mode à l'autre, la glace ne change pas de
 * taille (components/tryon-mode-screen.tsx a le même pied). Texte très agrandi : la hauteur de ce qui est écrit. */
export const CABIN_FOOT_MIN = space.cell + 52 + space.cell + size.button + space.cell + ATTEST_HEIGHT + space.sm;

/** La place de la glace, au-dessus du pied ; null tant que l'écran n'est pas mesuré. La même dans tous les modes. */
export function cabinRoom(width: number, viewport: number, foot: number, large: boolean): Room | null {
  if (viewport <= 0 || foot <= 0) return null;
  return { width: Math.min(width, size.contentMaxWidth) - 2 * space.page, height: Math.max(large ? FRAME_MIN_LARGE : FRAME_MIN, viewport - foot) };
}

export interface TryonCabinProps {
  visible: boolean;
  itemId: string;
  piece: TryonPiece;
  /** « Garder », là où la pièce se garde (le résultat). */
  keep?: TryonKeep;
  /** « Voir chez … », le bouton de la fiche. */
  shop: ReactNode;
  userId: string | null;
  mode?: CabinMode;
  onClose: () => void;
  onDismiss: () => void;
  /** Le serveur redemande un accord (ou l'essayage vient de fermer) : la première feuille le dit. */
  onAccess: () => void;
  /** « Voir les formules », essais utilisés : la cabine se ferme, l'écran des formules s'ouvre. */
  onFormulas: () => void;
  /** « Voir ma publication » : la cabine se ferme, puis la publication s'ouvre. */
  onOpenPost: (postId: string) => void;
}

/** `Scene`, posée par CabinModes : la rangée des modes à son pied (null : la photo seule), et si elle est à l'écran. */
type SceneProps = Omit<TryonCabinProps, "visible" | "onDismiss" | "mode"> & { leave: { current: () => void }; row: ReactNode; shown: boolean };

export function TryonCabin({ visible, onClose, onDismiss, onFormulas, mode, onAccess, ...scene }: TryonCabinProps) {
  const reduceMotion = useReduceMotion();
  const { hold, held } = useWindowsAbove();
  useWindowOpen(visible || held);
  // Le retour d'Android et le geste d'échappement de VoiceOver passent par la même question que la croix.
  const leave = useRef(onClose);
  return (
    <Modal
      visible={visible || held}
      animationType={reduceMotion ? "fade" : "slide"}
      presentationStyle="fullScreen"
      supportedOrientations={["portrait"]}
      onRequestClose={() => leave.current()}
      onDismiss={onDismiss}
    >
      <WindowBelow.Provider value={hold}>
        <OnNight.Provider value>
          <CabinModes {...scene} asked={mode} onClose={onClose} onFormulas={onFormulas} leave={leave} photo={(place) => <Scene {...scene} {...place} onClose={onClose} onAccess={onAccess} onFormulas={onFormulas} />} />
        </OnNight.Provider>
        {/* « Voir chez … » peut poser la question du lien affilié : aux couleurs de l'app, par-dessus la cabine. */}
        <RewardQuestionHost />
      </WindowBelow.Provider>
    </Modal>
  );
}

function Scene({ itemId, piece, keep, shop, userId, onClose, onAccess, onFormulas, onOpenPost, leave, row, shown }: SceneProps) {
  const status = useTryonStatus();
  const member = useMembership();
  const gained = rewardPromise(member, useRewards())?.photos ?? 0;
  const { showToast } = useToast();
  const { width, fontScale } = useWindowDimensions();
  const large = fontScale >= ACCESSIBILITY_TEXT_SCALE_FROM;
  const locale = getActiveLocale();
  const sharing = status.enabled && status.sharing === true;
  const publishing = status.enabled && status.publishing === true;
  const [photo, setPhoto] = useState<OwnPhoto | null>(() => readOwnPhoto(userId));
  // La case obligatoire (avocat, 30 décembre 2026) : à cocher pour chaque photo, et à chaque ouverture de la cabine.
  const [ticked, setTicked] = useState<string | null>(null);
  const attested = attestedFor(ticked, photo?.uri ?? null);
  // « Changer » : l'écran du choix, la photo d'avant gardée tant qu'une autre n'est pas choisie.
  const [changing, setChanging] = useState(false);
  const [attempt, setAttempt] = useState<Try>(IDLE);
  const [picking, setPicking] = useState<"library" | "camera" | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  // « Avis » : l'image pour laquelle un avis est demandé (la feuille est ouverte).
  const [asking, setAsking] = useState<string | null>(null);
  const [viewport, setViewport] = useState(0);
  const [foot, setFoot] = useState(0);
  const running = useRef<AbortController | null>(null);
  const choosing = useRef(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  // Un autre mode est à l'écran : l'essai en cours continue dessous, sans rien dire ni rien ouvrir.
  const onScreen = useRef(shown);
  useEffect(() => {
    onScreen.current = shown;
  }, [shown]);

  useEffect(() => {
    mounted.current = true;
    const releaseBar = holdLightStatusBar();
    return () => {
      mounted.current = false;
      running.current?.abort();
      releaseBar();
    };
  }, []);

  /** Fermer pendant un essai l'abandonne : la question d'abord. */
  function askLeave() {
    if (attempt.step !== "running") return onClose();
    confirmDestructive({
      title: tryonText.cabin.leaveTitle,
      message: tryonText.cabin.leaveBody,
      confirmLabel: tryonText.cabin.leave,
      onConfirm: () => {
        // La réponse abandonnée ne dit plus rien pendant que la cabine descend.
        mounted.current = false;
        running.current?.abort();
        onClose();
      },
    });
  }
  useEffect(() => {
    leave.current = askLeave;
  });

  /** Avec la vidéo ou le miroir, la cabine a pu s'ouvrir sans l'accord de la photo (lib/tryon-modes.ts, opensOnCabin) : il se
   * demande ici, avant le premier geste pour elle. */
  function asksAccess(): boolean {
    if (row === null || stepForStatus(status).step === "photo") return false;
    onAccess();
    return true;
  }

  async function pick(from: "library" | "camera", ask: (owner: string) => Promise<OwnPhotoPick>) {
    if (choosing.current || !userId || asksAccess()) return;
    choosing.current = true;
    setPicking(from);
    setRefusal(null);
    const chosen = await ask(userId);
    choosing.current = false;
    if (!mounted.current) return;
    setPicking(null);
    if (chosen.kind === "cancelled") return;
    if (chosen.kind === "refused") {
      if (chosen.reason !== "camera_denied") return setRefusal(photoRefusalMessage(chosen.reason));
      Alert.alert(t.cameraCapture.denied, undefined, [
        { text: t.common.cancel, style: "cancel" },
        { text: t.push.openSettings, onPress: () => void Linking.openSettings().catch(() => {}) },
      ]);
      return;
    }
    setPhoto(chosen.photo);
    setChanging(false);
    setAttempt(IDLE);
  }

  /** Un essai a compté (ou peut-être) : la formule est relue, quand le serveur en a. */
  function countAgain() {
    if (membership()) refreshMembership().catch(() => {});
  }

  /** Un essai n'a pas abouti. Un accord ou un âge redemandé, la fonction coupée : la première feuille prend la suite. */
  async function settle(failure: TryonFailure) {
    if (failureNeedsStatus(failure)) {
      const fresh = await refreshTryonStatus().catch(() => null);
      if (!mounted.current) return;
      if (fresh && stepForStatus(fresh).step !== "photo" && onScreen.current) return onAccess();
    } else if (failureNeedsCounter(failure)) {
      refreshTryonStatus().catch(() => {});
      countAgain();
    }
    setAttempt({ step: "failed", failure });
  }

  async function launch() {
    // `running` est posé avant toute attente : un second appui ne relance rien.
    if (running.current || !photo || !attested || asksAccess()) return;
    // Effacée entre-temps (Réglages, iPhone à court de place) : on en redemande une.
    if (!readOwnPhoto(userId)) return setPhoto(null);
    const controller = new AbortController();
    running.current = controller;
    setAttempt({ step: "running" });
    announce(tryonText.cabin.waiting);
    const timer = setTimeout(() => abortForTimeout(controller), CLIENT_TIMEOUT_MS);
    try {
      const made = await runTryon({ itemId, photo: await imageFileFromUri(photo.uri), attestSelf: true, signal: controller.signal });
      if (!mounted.current) return;
      updateTryonStatus({ remaining: made.remaining });
      countAgain();
      setAttempt({ step: "result", image: made.image });
    } catch (error) {
      if (!mounted.current) return;
      await settle(controller.signal.aborted ? { kind: "no_answer" } : failureOf(error));
    } finally {
      clearTimeout(timer);
      if (running.current === controller) running.current = null;
    }
  }

  async function share(image: string, withPiece: boolean) {
    if (busy.current) return;
    busy.current = true;
    try {
      await shareTryonImage(image, `${tryonText.result.fileBase}-${parisDay(new Date())}.jpg`, withPiece ? opinionMessage(piece) : undefined);
    } catch {
      showToast(tryonText.cabin.shareError);
    } finally {
      busy.current = false;
    }
  }

  /** « Avis » : à un ami, dans son Fil ou dans une autre app, au choix ; sans les deux premiers, le partage de l'iPhone tout de
   * suite. */
  function askOpinion(image: string) {
    if (sharing || publishing) setAsking(image);
    else void share(image, true);
  }

  async function report(reason: TryonReportReason) {
    const body = buildReport(itemId, reason, "");
    if (!body || busy.current) return;
    busy.current = true;
    try {
      await reportTryonResult(body);
      showToast(tryonText.report.thanks);
    } catch (error) {
      showToast(reportFailureMessage(failureOf(error), status, locale));
    } finally {
      busy.current = false;
    }
  }

  function changePhoto() {
    setRefusal(null);
    setAttempt(IDLE);
    setChanging(true);
  }

  /** L'image n'existe qu'ici : la question d'abord, comme pour tout ce qui s'efface (R3). */
  function askRemove() {
    confirmDestructive({ title: tryonText.cabin.removeTitle, message: sharing || publishing ? tryonText.cabin.removeBodySent : tryonText.cabin.removeBody, confirmLabel: tryonText.cabin.remove, onConfirm: () => setAttempt(IDLE) });
  }

  const result = attempt.step === "result" ? attempt.image : null;
  const asksPhoto = photo === null || changing;
  const noTries = attempt.step !== "running" && result === null && (outOfTries(status) || (attempt.step === "failed" && isQuotaFailure(attempt.failure)));
  const failed = attempt.step === "failed" && !noTries ? cabinFailure(attempt.failure, status, locale) : null;
  useEffect(() => {
    if (failed && shown) announce(`${failed.title}. ${failed.message}`);
  }, [failed?.message]);

  const room = cabinRoom(width, viewport, foot, large);
  const line = <PieceLine piece={piece} left={attempt.step === "running" ? null : noTries ? tryonText.cabin.left(0) : triesLeftText(status)} large={large} />;

  function renderFailure({ title, message }: { title: string; message: string }, available: number) {
    return (
      <>
        <Text style={styles.failedTitle} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(title, font.title, available, "serif")}>
          {title}
        </Text>
        <Text style={[styles.failedText, large ? null : styles.failedTextNarrow]}>{message}</Text>
      </>
    );
  }

  function renderFoot() {
    if (result)
      return (
        <>
          <ResultActions keep={keep} onOpinion={() => askOpinion(result)} onSave={() => void share(result, false)} onReport={(reason) => void report(reason)} onChangePhoto={changePhoto} onRemove={askRemove} />
          {shop}
        </>
      );
    if (noTries)
      return (
        <>
          {line}
          <Text style={styles.back} accessibilityRole="header" maxFontSizeMultiplier={wordSafeMaxScale(quotaMessage(status, locale), font.part, contentWidth(width), "serif")}>
            {quotaMessage(status, locale)}
          </Text>
          {/* Croquis « mois » validé par le fondateur le 30 décembre 2026 : trois sorties, acheter, une formule, ou attendre. */}
          {gained > 0 ? <Text style={styles.waiting}>{tryonText.cabin.partnerBonus(gained)}</Text> : null}
          {shop}
          {formulasForSale(member, status) && higherFormulaOffered(member) ? <Button variant="secondary" label={formulesText.mine.see} onPress={onFormulas} fullWidth testID="voir-les-formules" /> : null}
        </>
      );
    if (attempt.step === "running")
      return (
        <>
          {line}
          <WaitingLine />
          <Text style={styles.waiting} accessibilityLiveRegion="polite">
            {tryonText.cabin.waiting}
          </Text>
        </>
      );
    if (failed)
      return (
        <>
          {/* Grand texte : sous la photo, où il a toute la place et défile. */}
          {large ? renderFailure(failed, contentWidth(width)) : null}
          {line}
          {failed.action === "photo" ? (
            <Button label={tryonText.photo.chooseAnother} onPress={changePhoto} fullWidth testID="autre-photo" />
          ) : failed.action === "retry" ? (
            <Button label={tryonText.sheet.retry} onPress={() => void launch()} fullWidth testID="reessayer-essayage" />
          ) : (
            <Button label={tryonText.sheet.close} onPress={onClose} fullWidth />
          )}
          {failed.note ? <Text style={styles.note}>{failed.note}</Text> : null}
        </>
      );
    if (asksPhoto)
      return (
        <>
          {line}
          <Button label={tryonText.photo.choose} onPress={() => void pick("library", chooseOwnPhoto)} loading={picking === "library"} disabled={picking === "camera"} fullWidth testID="choisir-photo" />
          <Button variant="secondary" label={tryonText.cabin.takePhoto} onPress={() => void pick("camera", takeOwnPhoto)} loading={picking === "camera"} disabled={picking === "library"} fullWidth testID="prendre-photo" />
        </>
      );
    return (
      <>
        {line}
        <CheckboxRow label={tryonText.photo.attest} checked={attested} onToggle={() => setTicked(attested ? null : photo.uri)} />
        <Button label={tryonText.cabin.tryOn} onPress={() => void launch()} disabled={!attested} fullWidth testID="essayer-sur-moi" />
      </>
    );
  }

  return (
    <View style={styles.screen} accessibilityViewIsModal={shown} onAccessibilityEscape={askLeave}>
      <StatusBar style="light" />
      <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
        <CabinBar onClose={askLeave} />
        <ScrollView
          contentContainerStyle={styles.page}
          alwaysBounceVertical={false}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
          onLayout={(event) => setViewport(Math.floor(event.nativeEvent.layout.height))}
        >
          <View style={styles.stage}>
            {room === null ? null : photo === null || changing ? (
              <EmptyFrame room={room} large={large}>
                {refusal ? (
                  <ErrorMessage style={styles.refusal} tone="plain">
                    {refusal}
                  </ErrorMessage>
                ) : null}
                {photo ? <CabinPill label={tryonText.cabin.cancelChange} onPress={() => setChanging(false)} style={styles.pillTop} testID="annuler-changer-photo" /> : null}
              </EmptyFrame>
            ) : (
              <PhotoFrame
                room={room}
                photo={photo}
                result={result}
                waiting={attempt.step === "running"}
                shade={attempt.step === "running" ? 0.3 : failed ? 0.58 : 0}
                onReveal={() => {
                  if (!shown) return;
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                  announce(tryonText.result.imageLabel);
                }}
                onPhotoGone={() => setPhoto(null)}
                onResultFailed={() => setAttempt({ step: "failed", failure: { kind: "unexpected" } })}
              >
                {attempt.step === "idle" && !noTries ? <CabinPill label={tryonText.cabin.change} onPress={changePhoto} style={styles.pillTop} testID="changer-photo" /> : null}
                {failed && !large ? (
                  <View style={styles.failed} pointerEvents="none">
                    {renderFailure(failed, room.width - 2 * space.lg)}
                  </View>
                ) : null}
              </PhotoFrame>
            )}
          </View>
          <View style={[styles.foot, large ? null : { minHeight: CABIN_FOOT_MIN }]} onLayout={(event) => setFoot(Math.ceil(event.nativeEvent.layout.height))}>
            {renderFoot()}
          </View>
        </ScrollView>
        {row}
      </SafeAreaView>
      {sharing || publishing ? <TryonOpinion image={asking} piece={piece} sharing={sharing} publishing={publishing} onClose={() => setAsking(null)} onOtherApp={(image) => void share(image, true)} onOpenPost={onOpenPost} /> : null}
    </View>
  );
}

/** La barre du haut : la croix et « Essayage ». La même dans tous les modes. */
export function CabinBar({ onClose }: { onClose: () => void }) {
  return (
    <View style={styles.bar}>
      <Pressable onPress={onClose} style={withPressed(styles.close)} accessibilityRole="button" accessibilityLabel={tryonText.cabin.close} testID="fermer-essayage">
        <CloseIcon size={22} tint={color.surNuit} />
      </Pressable>
      <Text style={styles.barTitle} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_MAX_SCALE}>
        {tryonText.cabin.title}
      </Text>
      <View style={styles.close} />
    </View>
  );
}

/** La pièce essayée, et les essais restants. En très grand texte, ils passent sous le prix. */
export function PieceLine({ piece, left, large }: { piece: TryonPiece; left: string | null; large: boolean }) {
  const facts = [piece.price, piece.shop].filter(Boolean).join(" · ");
  return (
    <View style={styles.line} accessible accessibilityLabel={[piece.name, facts, left].filter(Boolean).join(", ")}>
      <SpotImage hdUri={piece.imageHdUrl} fallbackUri={piece.imageUrl} size="small" fit="cover" style={styles.thumb} />
      <View style={styles.lineText}>
        <Text style={styles.name} numberOfLines={large ? 2 : 1}>
          {piece.name}
        </Text>
        {facts ? (
          <Text style={styles.fact} numberOfLines={large ? 2 : 1}>
            {facts}
          </Text>
        ) : null}
        {left && large ? <Text style={styles.fact}>{left}</Text> : null}
      </View>
      {left && !large ? (
        <Text style={styles.fact} testID="essais-restants">
          {left}
        </Text>
      ) : null}
    </View>
  );
}

/** Sous le résultat : Garder · Avis · Enregistrer · Plus. `onChangePhoto` : la photo seulement. */
export function ResultActions({
  keep,
  onOpinion,
  onSave,
  onReport,
  onChangePhoto,
  onRemove,
  extra,
  working = null,
}: {
  keep: TryonKeep | undefined;
  onOpinion: () => void;
  onSave: () => void;
  onReport: (reason: TryonReportReason) => void;
  onChangePhoto?: () => void;
  onRemove: () => void;
  /** Les gestes propres à un autre mode, en tête de « Plus » (« Nouvelle vidéo »). */
  extra?: readonly MenuAction[];
  /** Le geste dont le fichier se prépare (une vidéo) : sa case attend. */
  working?: ResultWork | null;
}) {
  const { cabin, report } = tryonText;
  const more: MenuAction[] = [
    ...(extra ?? []),
    ...(onChangePhoto ? [{ key: "photo", label: cabin.changePhoto, systemImage: "photo.on.rectangle", onPress: onChangePhoto } as const] : []),
    { key: "report", label: tryonText.result.report, systemImage: "flag", submenu: REPORT_REASONS.map((reason) => ({ key: reason, label: report.reasons[reason], onPress: () => onReport(reason) })) },
    { key: "remove", label: cabin.remove, systemImage: "trash", destructive: true, onPress: onRemove },
  ];
  return (
    <ActionRow labels={[...(keep ? [t.result.keep] : []), cabin.opinion, cabin.save, t.result.moreShort]}>
      {keep ? (
        <ActionCell
          icon={(tint) => (
            <Pop active={keep.kept} delay={keepFill.fill}>
              <KeepIcon kept={keep.kept} size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />
            </Pop>
          )}
          label={keep.kept ? t.result.kept : t.result.keep}
          onPress={keep.onPress}
          busy={keep.busy}
          selected={keep.kept}
          accessibilityHint={keep.kept ? t.result.keptRemoveHint : undefined}
          testID="garder-depuis-essayage"
        />
      ) : null}
      <ActionCell icon={(tint) => <SendIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />} label={cabin.opinion} accessibilityLabel={cabin.opinionLabel} onPress={onOpinion} busy={working === "opinion"} testID="demander-un-avis" />
      <ActionCell icon={(tint) => <DownloadIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />} label={cabin.save} accessibilityLabel={tryonText.result.save} onPress={onSave} busy={working === "save"} testID="enregistrer-essayage" />
      <ActionCellMenu icon={(tint) => <MoreIcon size={ACTION_ROW_ICON_SIZE} tint={tint} />} label={t.result.moreShort} menuLabel={t.common.moreOptions} actions={more} testID="plus-essayage" />
    </ActionRow>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.nuit },
  safe: { flex: 1 },
  bar: { minHeight: 48, flexDirection: "row", alignItems: "center", paddingHorizontal: space.page - space.cell },
  close: { width: size.touchTarget, height: size.touchTarget, alignItems: "center", justifyContent: "center" },
  barTitle: { flex: 1, textAlign: "center", fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.surNuit },
  page: { flexGrow: 1, width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  stage: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  foot: { paddingHorizontal: space.page, paddingTop: space.cell, paddingBottom: space.sm, gap: space.cell },
  pillTop: { top: space.cell, right: space.cell },
  refusal: { maxWidth: 270, fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center" },
  failed: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", padding: space.lg, gap: space.sm },
  failedTitle: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.title, lineHeight: serifLineHeight.title, color: color.surNuit, textAlign: "center" },
  failedTextNarrow: { maxWidth: 300 },
  failedText: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.surNuit, textAlign: "center" },
  line: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.cell },
  thumb: { width: 44, height: 52, borderRadius: 8, borderCurve: "continuous", overflow: "hidden" },
  lineText: { flex: 1, minWidth: 0 },
  name: { fontSize: font.button, lineHeight: lineHeight.button, color: color.surNuit },
  fact: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume },
  back: { fontFamily: serifFont, fontWeight: weight.medium, fontSize: font.part, lineHeight: serifLineHeight.part, color: color.surNuit, textAlign: "center" },
  waiting: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.brume, textAlign: "center" },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.brume, textAlign: "center" },
}));
