import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Keyboard, Linking, Platform, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { t } from "@/i18n";
import { useAuth } from "@/lib/auth-context";
import { disablePush, enablePush, loadActivityDecisions, loadPushDecision, pushPermission, pushSupported } from "@/lib/push";
import { alertsPushStep, shouldOfferActivityPush, shouldOfferPush } from "@/lib/push-state";
import { wishAlertsStatus } from "@/lib/wish-alerts";
import { afterKeyboardHidden } from "@/lib/after-keyboard";
import { useMessagesStatus } from "@/lib/use-messages-status";
import { useToast } from "@/lib/toast-context";
import { ErrorMessage } from "@/components/error-message";
import { Button } from "@/components/button";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetScroll } from "@/components/sheet";

// Lot notifications : la feuille qui explique, AVANT la fenêtre d'iOS, à quoi
// servent les notifications et ce qu'elles montrent (qui écrit, jamais le
// contenu). Seul « Activer les notifications » fait demander l'autorisation à
// iOS ; « Plus tard » ne demande rien et la feuille ne revient pas (les
// Réglages gardent l'interrupteur). Jamais au lancement de l'app.
// Lot alertes prix : la même explication pour les alertes (`kind`
// « alerts ») — dans cette feuille (Réglages), ou comme seconde étape de la
// feuille de la cloche (PushOfferPanel, components/wish-alert-sheet.tsx).
// Lot « découverte » : celle de l'activité (`kind` « activity ») : « Activer »
// allume les quatre sortes d'un coup, « Plus tard » est gardé pour les quatre.
// Charte d'homogénéité (16 décembre 2026 ; croquis 27 « La feuille type », validé par le fondateur le même jour) : le
// titre centré, puis l'explication ; en bas, UN bouton plein, toute la largeur (« Activer les notifications », la roue
// à la place du libellé pendant la demande, R9, R25), et « Plus tard » en texte seul dessous. Refusées par iOS :
// « Ouvrir les Réglages » seul (R29) ; plus de bouton « Fermer » (on tire la feuille vers le bas ou on touche le fond).

/** Ce qu'une feuille propose : les messages, les alertes, ou l'activité (ses quatre sortes ensemble). */
export type PushOfferKind = "messages" | "alerts" | "activity";

/** Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : le titre et la phrase
 * d'une proposition faite au bon moment (« Gardée. On vous prévient si le prix baisse ? »), à la place de ceux de la
 * sorte ; `hint` null : pas de ligne de plus. Le reste de la feuille ne change pas (« Activer », « Plus tard », R29). */
export interface PushOfferTexts {
  title: string;
  body: string;
  hint?: string | null;
}

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; la fermer sans répondre
// (voile, glissé vers le bas, retour) vaut toujours « Plus tard ».
export function PushOfferSheet({ visible, onClose, kind = "messages", texts }: { visible: boolean; onClose: (enabled: boolean) => void; kind?: PushOfferKind; texts?: PushOfferTexts }) {
  const offer = usePushOfferAnswer(kind, onClose, visible);
  return (
    <Sheet visible={visible} onClose={offer.dismiss} closeLabel={t.push.offerClose}>
      <SheetScroll contentStyle={styles.sheet}>
        <PushOfferPanel kind={kind} offer={offer} texts={texts} />
      </SheetScroll>
    </Sheet>
  );
}

type PushOfferAnswer = ReturnType<typeof usePushOfferAnswer>;

/** « Activer » et « Plus tard » de la feuille d'explication. `onClose(true)` :
 * notifications activées sur cet appareil. `dismiss` : fermer sans répondre
 * vaut « Plus tard » (sauf si iOS les a déjà refusées : rien de plus à dire). */
export function usePushOfferAnswer(kind: PushOfferKind, onClose: (enabled: boolean) => void, visible = true) {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<"denied" | "failed" | "open_failed" | null>(null);

  useEffect(() => {
    if (visible) setOutcome(null);
  }, [visible]);

  async function accept() {
    if (!userId || busy) return;
    setBusy(true);
    setOutcome(null);
    try {
      const permission = await enablePush(userId, kind);
      if (permission === "granted") {
        showToast(t.push.enabled);
        onClose(true);
      } else {
        setOutcome("denied");
      }
    } catch {
      setOutcome("failed");
    } finally {
      setBusy(false);
    }
  }

  function later() {
    if (userId) disablePush(userId, kind).catch(() => {});
    onClose(false);
  }

  const denied = outcome === "denied" || outcome === "open_failed";
  const dismiss = () => (denied ? onClose(false) : later());
  return { busy, outcome, denied, accept, later, dismiss, close: () => onClose(false), openFailed: () => setOutcome("open_failed") };
}

/** Les textes d'une feuille. L'activité dit elle-même qu'on choisira dans
 * les Réglages : pas de phrase de plus. */
function offerTexts(kind: PushOfferKind): { title: string; body: string; hint: string | null; accept: string; later: string } {
  if (kind === "activity") return { title: t.activityPush.offerTitle, body: t.activityPush.offerBody, hint: null, accept: t.activityPush.enable, later: t.activityPush.later };
  const title = kind === "alerts" ? t.wishAlerts.pushOfferTitle : t.push.offerTitle;
  const body = kind === "alerts" ? t.wishAlerts.pushOfferBody : t.push.offerBody;
  return { title, body, hint: t.push.offerSettingsHint, accept: t.push.offerAccept, later: t.push.offerLater };
}

/** Le contenu de la feuille : à quoi servent les notifications, ce qu'elles
 * montrent, « Activer » et « Plus tard ». `saving` : la réponse donnée est en
 * train d'être enregistrée ailleurs (cloche) — plus aucune autre réponse. */
export function PushOfferPanel({ kind, offer, saving = false, texts: custom }: { kind: PushOfferKind; offer: PushOfferAnswer; saving?: boolean; texts?: PushOfferTexts }) {
  const { outcome, denied, accept, later } = offer;
  const busy = offer.busy || saving;
  const texts = custom ? { ...offerTexts(kind), ...custom, hint: custom.hint ?? null } : offerTexts(kind);
  return (
    <>
      <Text style={styles.title} accessibilityRole="header">
        {texts.title}
      </Text>
      <Text style={styles.body}>{texts.body}</Text>
      {texts.hint ? <Text style={styles.hint}>{texts.hint}</Text> : null}
      {denied ? <Text style={styles.body}>{kind === "activity" ? t.activityPush.denied : t.push.deniedHint}</Text> : null}
      {outcome === "failed" ? <ErrorMessage style={styles.hint}>{t.push.failed}</ErrorMessage> : null}
      {outcome === "open_failed" ? <ErrorMessage style={styles.hint}>{t.push.openSettingsFailed}</ErrorMessage> : null}
      <View style={styles.buttons}>
        {denied ? (
          <Button fullWidth label={t.push.openSettings} onPress={() => void Linking.openSettings().catch(offer.openFailed)} testID="notifications-reglages" />
        ) : (
          <>
            {/* Occupé : la roue à la place du libellé ; VoiceOver lit « Activation… ». */}
            <Button
              fullWidth
              label={texts.accept}
              accessibilityLabel={busy ? t.push.enabling : undefined}
              loading={busy}
              onPress={() => void accept()}
              testID="notifications-activer"
            />
            <Button variant="tertiary" fullWidth label={texts.later} onPress={later} disabled={busy} testID="notifications-plus-tard" />
          </>
        )}
      </View>
    </>
  );
}

/** Propose la feuille une seule fois, au bon moment : après votre premier
 * message envoyé (écran d'une conversation, build 11, point 10b), seulement
 * sur l'iPhone, quand le serveur a allumé les notifications et que la
 * personne n'a encore rien répondu. `offer()` ne fait rien dans les autres cas.
 * Lot « découverte » : `kind` « activity », la première fois que l'onglet
 * Activité montre une activité, quand le serveur propose l'activité et que la
 * personne n'a encore rien répondu pour aucune de ses quatre sortes.
 * Build 11 (point 10b, relu après la revue) : jamais clavier ouvert. Le
 * clavier est fermé seulement quand la feuille va vraiment s'ouvrir (pas à
 * chaque message envoyé), et elle attend qu'il ait fini de descendre
 * (lib/after-keyboard.ts). Écran quitté avant (retour, autre onglet) : elle
 * ne s'ouvre pas, et pourra être proposée à la prochaine visite.
 * Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le 16 décembre 2026) : `kind` « alerts »,
 * juste après le premier « Garder » qui allume une alerte de baisse de prix (écran Résultat) : la phrase de la pièce
 * (`texts`), puis la demande d'iOS par « Activer ». Seulement quand les alertes du serveur peuvent notifier et que cet
 * appareil n'a encore rien répondu pour elles (lib/push-state.ts, alertsPushStep « offer ») : jamais au lancement,
 * plus jamais une fois répondu (« Activer » ou « Plus tard », gardé sur l'appareil pour ce compte). */
export function usePushOffer(kind: "messages" | "activity" | "alerts" = "messages"): { offer: (texts?: PushOfferTexts) => void; sheet: ReactNode; open: boolean } {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const status = useMessagesStatus();
  const statusRef = useRef(status);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  const [visible, setVisible] = useState(false);
  const [texts, setTexts] = useState<PushOfferTexts | undefined>(undefined);
  const offered = useRef(false);
  // L'écran est-il au premier plan ? Et l'attente du clavier en cours, à annuler si on le quitte.
  const focused = useRef(false);
  const waiting = useRef<(() => void) | null>(null);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      // Écran quitté ou fermé (le nettoyage passe aussi au démontage) : la feuille ne s'ouvre plus.
      return () => {
        focused.current = false;
        if (!waiting.current) return;
        waiting.current();
        waiting.current = null;
        offered.current = false;
      };
    }, [])
  );

  /** Les vérifications faites : la feuille, une fois le clavier fermé ; rien si l'écran a été quitté entre-temps. */
  const present = useCallback(() => {
    if (!focused.current) {
      offered.current = false;
      return;
    }
    waiting.current = afterKeyboardHidden(Keyboard, () => {
      waiting.current = null;
      setVisible(true);
    });
  }, []);

  // Stable (ne dépend que du compte et de la sorte) : l'écran peut l'appeler depuis ses relectures.
  const offer = useCallback((custom?: PushOfferTexts) => {
    const current = statusRef.current;
    if (offered.current || !userId || Platform.OS !== "ios") return;
    if (kind === "alerts") {
      offered.current = true;
      Promise.all([pushSupported(), loadPushDecision(userId, "messages"), loadPushDecision(userId, "alerts"), pushPermission()])
        .then(([supported, messages, alerts, permission]) => {
          if (alertsPushStep({ platform: Platform.OS, status: wishAlertsStatus(), supported }, { messages, alerts }, permission) !== "offer") return;
          setTexts(custom);
          present();
        })
        .catch(() => {});
      return;
    }
    if (kind === "activity") {
      if (current.activityPush !== true) return;
      offered.current = true;
      Promise.all([pushSupported(), loadActivityDecisions(userId), pushPermission()])
        .then(([supported, decisions, permission]) => {
          if (shouldOfferActivityPush({ platform: Platform.OS, status: statusRef.current, supported }, decisions, permission)) present();
        })
        .catch(() => {});
      return;
    }
    if (!current.enabled || current.push !== true) return;
    offered.current = true;
    Promise.all([pushSupported(), loadPushDecision(userId), pushPermission()])
      .then(([supported, decision, permission]) => {
        if (shouldOfferPush({ platform: Platform.OS, status: statusRef.current, supported }, decision, permission)) present();
      })
      .catch(() => {});
  }, [userId, kind, present]);

  return { offer, open: visible, sheet: <PushOfferSheet kind={kind} visible={visible} onClose={() => setVisible(false)} texts={texts} /> };
}

const styles = themedStyles(() => ({
  // R19 : 16 pt de marge ; le bas de la feuille garde la place de la barre d'accueil (components/sheet.tsx).
  sheet: { paddingHorizontal: space.page, paddingBottom: space.lg, gap: space.sm },
  // Le titre des feuilles (croquis 27) : centré, 17 pt demi-gras.
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, textAlign: "center", marginBottom: space.xs },
  body: { fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  hint: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary },
  // Le bouton plein, toute la largeur, puis « Plus tard » dessous (le pouce les atteint, R19).
  buttons: { gap: space.xs, marginTop: space.sm },
}));
