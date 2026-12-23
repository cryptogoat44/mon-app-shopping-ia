import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Platform, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import type { VaultCategory } from "@monapp/shared-types";
import { color, font, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { afterSheetClose } from "@/lib/after-sheet-close";
import { vaultItemRoute, type NoStep, type YesOutcome } from "@/lib/purchase-question";
import type { PendingQuestion } from "@/lib/use-purchase-question";
import { VAULT_CATEGORIES } from "@/lib/vault-labels";
import { Button } from "@/components/button";
import { ErrorMessage } from "@/components/error-message";
import { PhotoEdge } from "@/components/photo-edge";
import { SpotImage } from "@/components/spot-image";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";

// Parcours 3 : « Vous l'avez achetée ? » au retour de la boutique
// (lib/purchase-question.ts, décision B1 du fondateur). Même style que
// « Dans quelle catégorie ? ». Une seule feuille, dont le contenu change
// d'étape : deux fenêtres modales l'une sur l'autre s'affichent mal sur
// iPhone. « Oui » → la catégorie, la pièce au Vault, puis « La partager dans
// votre fil ? » (« Partager… » ouvre seulement la fiche de la pièce : rien
// n'est publié sans « Partager dans mon fil »). « Non » → garder la pièce et
// suivre son prix, ou suivre son prix, ou rien (la feuille se ferme). Le
// fond, « Fermer » ou le geste de retour valent « Plus tard ».

/** Ce que l'écran fait pour la pièce visée (écran Résultat ou fiche d'une Envie). */
export interface PurchaseQuestionActions {
  /** « Oui » puis la catégorie : la pièce au Vault. */
  addToVault(category: VaultCategory): Promise<YesOutcome>;
  /** Ce que « Non, pas encore » propose (lib/purchase-question.ts, noStepFor). */
  noStep(): NoStep;
  /** « Garder » : l'alerte allumée (true) ou non (false) ; null : l'Envie n'a pas pu être créée. */
  keep(): Promise<boolean | null>;
  /** « Activer l'alerte » : true si elle est allumée. */
  turnOnAlert(): Promise<boolean>;
  /** « Couper l'alerte » : true si elle est coupée. */
  turnOffAlert(): Promise<boolean>;
}

type DoneMessage = "kept" | "keptWithAlert" | "alertOn" | "alertOff";

type Step =
  | { kind: "ask" }
  | { kind: "category" }
  | { kind: "adding" }
  | { kind: "addFailed"; category: VaultCategory }
  | { kind: "added"; vaultItemId: string; alreadyInVault: boolean }
  | { kind: "offerKeep"; withAlert: boolean; busy: boolean; failed: boolean }
  | { kind: "offerFollow"; busy: boolean; failed: boolean }
  | { kind: "done"; message: DoneMessage; busy: boolean; failed: boolean };

function doneText(message: DoneMessage): string {
  if (message === "keptWithAlert") return t.firstTry.keptWithAlert;
  if (message === "kept") return t.firstTry.kept;
  if (message === "alertOn") return t.wishAlerts.saved;
  return t.firstTry.alertTurnedOff;
}

function isBusy(step: Step): boolean {
  return step.kind === "adding" || ((step.kind === "offerKeep" || step.kind === "offerFollow" || step.kind === "done") && step.busy);
}

export function PurchaseQuestionSheet({ question, actions, onClose }: { question: PendingQuestion | null; actions: PurchaseQuestionActions | null; onClose: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: "ask" });
  // La dernière question, gardée pendant que la feuille se referme.
  const [shown, setShown] = useState<PendingQuestion | null>(question);
  // Une nouvelle question repart de la première étape dès son premier
  // affichage (jamais l'étape de la précédente, même un instant).
  if (question && question !== shown) {
    setShown(question);
    setStep({ kind: "ask" });
  }
  // Une seule réponse comptée par question ; `run` : la question en cours
  // (une réponse du serveur arrivée pour une autre est ignorée).
  const answered = useRef(false);
  const run = useRef(0);
  // « Partager… » : la fiche de la pièce s'ouvre une fois la feuille fermée (lib/after-sheet-close.ts).
  const afterClose = useMemo(() => afterSheetClose(Platform.OS === "web"), []);
  useEffect(() => () => afterClose.cancel(), [afterClose]);

  useEffect(() => {
    if (!question) return;
    run.current += 1;
    answered.current = false;
    // La question est annoncée par VoiceOver (iPhone), après ce qu'il lit déjà.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.result.purchaseQuestion.announcement(question.target.title), { queue: true });
  }, [question]);

  const target = shown?.target ?? null;
  const busy = isBusy(step);

  function answer(action: "yes" | "no" | "later") {
    if (answered.current || !question) return;
    answered.current = true;
    track("purchase_question", { action, context: question.context });
  }

  /** Le fond, « Fermer », le geste de retour : « Plus tard » à la première étape. */
  function dismiss() {
    if (busy) return;
    if (step.kind === "ask") answer("later");
    onClose();
  }

  function sayYes() {
    answer("yes");
    setStep({ kind: "category" });
  }

  function sayNo() {
    answer("no");
    const next = actions?.noStep() ?? "close";
    if (next === "close") onClose();
    else if (next === "follow") setStep({ kind: "offerFollow", busy: false, failed: false });
    else setStep({ kind: "offerKeep", withAlert: next === "keep_follow", busy: false, failed: false });
  }

  async function addToVault(category: VaultCategory) {
    if (!actions) return;
    const current = run.current;
    setStep({ kind: "adding" });
    const outcome = await actions.addToVault(category);
    if (current !== run.current) return;
    setStep(outcome.kind === "added" ? { kind: "added", vaultItemId: outcome.vaultItemId, alreadyInVault: outcome.alreadyInVault } : { kind: "addFailed", category });
  }

  function share(vaultItemId: string) {
    afterClose.schedule(() => router.push(vaultItemRoute(vaultItemId)));
    onClose();
  }

  async function keep(withAlert: boolean) {
    if (!actions) return;
    const current = run.current;
    setStep({ kind: "offerKeep", withAlert, busy: true, failed: false });
    const alert = await actions.keep();
    if (current !== run.current) return;
    setStep(alert === null ? { kind: "offerKeep", withAlert, busy: false, failed: true } : { kind: "done", message: alert ? "keptWithAlert" : "kept", busy: false, failed: false });
  }

  async function follow() {
    if (!actions) return;
    const current = run.current;
    setStep({ kind: "offerFollow", busy: true, failed: false });
    const on = await actions.turnOnAlert();
    if (current !== run.current) return;
    setStep(on ? { kind: "done", message: "alertOn", busy: false, failed: false } : { kind: "offerFollow", busy: false, failed: true });
  }

  async function turnOff(message: DoneMessage) {
    if (!actions) return;
    const current = run.current;
    setStep({ kind: "done", message, busy: true, failed: false });
    const off = await actions.turnOffAlert();
    if (current !== run.current) return;
    // En échec, le message d'erreur s'affiche et la ligne reste.
    setStep(off ? { kind: "done", message: "alertOff", busy: false, failed: false } : { kind: "done", message, busy: false, failed: true });
  }

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte (un fondu avec « Réduire les animations »), glisser vers le bas pour fermer ; pendant un envoi,
  // rien d'autre que ses boutons ne la ferme. « Partager… » attend toujours qu'elle soit partie (onDismiss).
  // Charte d'homogénéité (croquis 27 « La feuille type », R9 ; décision du fondateur du 16 décembre 2026) : la question
  // de chaque étape au format du titre des feuilles (17 pt demi-gras, centré), les boutons communs, et les catégories
  // en lignes de feuille (56 pt, séparées par un filet).
  return (
    <Sheet visible={question !== null} onClose={dismiss} dismissible={!busy} onDismiss={() => afterClose.flush()} testID="vous-l-avez-achetee" style={styles.sheet}>
      {/* Défile quand tout ne tient pas (petit iPhone, très grand texte) : les sept catégories restent à portée. */}
      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} bounces={false} testID="vous-l-avez-achetee-defilement" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {target ? (
          <View style={styles.piece}>
            <View style={styles.thumb}>
              <SpotImage hdUri={target.imageHdUrl} fallbackUri={target.imageUrl} style={styles.fill} fit="cover" size="small" />
              <PhotoEdge corner={radius.vignette} />
            </View>
            <Text style={styles.pieceName} numberOfLines={2}>
              {target.title}
            </Text>
          </View>
        ) : null}

        {step.kind === "ask" ? (
          <>
            <Text style={styles.title} accessibilityRole="header">
              {t.result.purchaseQuestion.title}
            </Text>
            <Button label={t.result.purchaseQuestion.yes} onPress={sayYes} fullWidth style={styles.button} />
            <Button variant="secondary" label={t.result.purchaseQuestion.no} onPress={sayNo} fullWidth style={styles.button} />
            <Button variant="tertiary" label={t.result.purchaseQuestion.later} onPress={dismiss} style={styles.textButton} />
          </>
        ) : null}

        {step.kind === "category" ? (
          <>
            <Text style={styles.title} accessibilityRole="header">
              {t.result.categoryTitle}
            </Text>
            <View style={styles.rows}>
              <SheetRows>
                {VAULT_CATEGORIES.map((category) => (
                  <SheetRow key={category} label={t.vaultLabels.categories[category]} onPress={() => void addToVault(category)} />
                ))}
              </SheetRows>
            </View>
          </>
        ) : null}

        {step.kind === "adding" ? (
          <Text style={styles.status} accessibilityLiveRegion="polite">
            {t.vaultForm.submitting}
          </Text>
        ) : null}

        {step.kind === "addFailed" ? (
          <>
            <ErrorMessage style={styles.error}>{t.result.boughtError}</ErrorMessage>
            <Button label={t.common.retry} onPress={() => addToVault(step.category)} fullWidth style={styles.button} />
            <Button variant="tertiary" label={t.common.close} onPress={onClose} style={styles.textButton} />
          </>
        ) : null}

        {step.kind === "added" ? (
          <>
            <Text style={styles.status} accessibilityLiveRegion="polite">
              {step.alreadyInVault ? t.retrouverPieces.alreadyInVault : t.result.boughtToast}
            </Text>
            <Text style={styles.title} accessibilityRole="header">
              {t.result.purchaseQuestion.shareTitle}
            </Text>
            <Button label={t.result.purchaseQuestion.share} onPress={() => share(step.vaultItemId)} fullWidth style={styles.button} />
            <Button variant="tertiary" label={t.result.purchaseQuestion.later} onPress={onClose} style={styles.textButton} />
          </>
        ) : null}

        {step.kind === "offerKeep" ? (
          <>
            <Text style={styles.title} accessibilityRole="header">
              {step.withAlert ? t.result.purchaseQuestion.keepAndFollow : t.result.purchaseQuestion.keepOnly}
            </Text>
            {step.failed ? <ErrorMessage style={styles.error}>{t.result.keepError}</ErrorMessage> : null}
            <Button label={t.result.keep} onPress={() => void keep(step.withAlert)} loading={step.busy} fullWidth style={styles.button} />
            <Button variant="tertiary" label={t.result.purchaseQuestion.noThanks} onPress={onClose} disabled={step.busy} style={styles.textButton} />
          </>
        ) : null}

        {step.kind === "offerFollow" ? (
          <>
            <Text style={styles.title} accessibilityRole="header">
              {t.result.purchaseQuestion.follow}
            </Text>
            {step.failed ? <ErrorMessage style={styles.error}>{t.wishAlerts.saveError}</ErrorMessage> : null}
            <Button label={t.result.purchaseQuestion.turnOnAlert} onPress={() => void follow()} loading={step.busy} fullWidth style={styles.button} />
            <Button variant="tertiary" label={t.result.purchaseQuestion.noThanks} onPress={onClose} disabled={step.busy} style={styles.textButton} />
          </>
        ) : null}

        {step.kind === "done" ? (
          <>
            <DoneLine text={doneText(step.message)} />
            {step.failed ? <ErrorMessage style={styles.error}>{t.wishAlerts.saveError}</ErrorMessage> : null}
            <Button label={t.common.close} onPress={onClose} disabled={step.busy} fullWidth style={styles.button} />
            {step.message === "keptWithAlert" || step.message === "alertOn" ? (
              <Button variant="tertiary" label={t.firstTry.turnOffAlert} onPress={() => void turnOff(step.message)} loading={step.busy} style={styles.textButton} />
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

/** Le message après « Garder », « Activer l'alerte » ou « Couper l'alerte » :
 * annoncé sur iPhone (VoiceOver ignore les zones annoncées). */
function DoneLine({ text }: { text: string }) {
  useEffect(() => {
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
  return (
    <Text style={styles.done} accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}

const styles = themedStyles(() => ({
  sheet: {
    maxHeight: "90%",
    width: "100%",
    maxWidth: size.contentMaxWidth,
    alignSelf: "center",
  },
  // Rétrécit dans les 90 % de la feuille (hauteur naturelle quand tout tient), comme components/external-link-sheet.tsx.
  scroll: { flexGrow: 0, flexShrink: 1 },
  // 20 pt de marge (croquis 27) ; l'espace au-dessus de la barre d'accueil.
  content: { paddingHorizontal: space.page, paddingBottom: space.lg },
  piece: { flexDirection: "row", alignItems: "center", gap: space.cell, marginBottom: space.md },
  thumb: { width: 56, aspectRatio: 4 / 5, backgroundColor: color.plinthe, borderRadius: radius.vignette, borderCurve: "continuous", overflow: "hidden" },
  fill: { width: "100%", height: "100%" },
  pieceName: { flex: 1, fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.encre },
  // La question de l'étape, au format du titre des feuilles (croquis 27).
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, textAlign: "center", marginBottom: space.sm },
  status: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, marginBottom: space.sm },
  done: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary, marginBottom: space.sm },
  error: { fontSize: font.caption, marginBottom: space.sm },
  // Les lignes de feuille vont d'un bord à l'autre (leurs 20 pt de marge sont les leurs).
  rows: { marginHorizontal: -space.page },
  button: { marginTop: space.sm },
  textButton: { alignSelf: "center", marginTop: space.xs },
}));
