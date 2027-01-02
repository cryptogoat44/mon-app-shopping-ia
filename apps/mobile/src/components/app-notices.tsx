import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { POLICY_UPDATE_NOTICE, type LegalDocumentType } from "@monapp/shared-types";
import { acceptConsents, fetchLaunchConsents, recordAnalyticsChoice, recordPieceTrendsChoice } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { countryRules } from "@/lib/app-country";
import { useCountryRules } from "@/lib/use-app-country";
import { canAskQuestions, parseSeenNotices, seenNoticesKey, shouldAskAnalytics, shouldAskPieceTrends, shouldShowNotice, textsToAccept } from "@/lib/policy-notice";
import { t } from "@/i18n";
import { NoticeBanner } from "@/components/notice-banner";

// Messages discrets de l'app connectée, un seul à la fois :
// 0. les textes à jour à accepter, une fois, à partir de la version publique (éteint d'ici là : lib/policy-notice.ts) ; il passe
//    avant les autres, remplace l'information 1, et revient à chaque ouverture tant que ce n'est pas fait ;
// 1. information après une mise à jour de la politique sans nouvelle
//    acceptation (une fois par compte et par appareil) ;
// 2. demande « statistiques d'usage » aux comptes qui n'ont jamais choisi
//    (une seule fois : le choix, accord ou refus, est gardé sur le serveur ; jamais pendant les trois premiers jours du
//    compte, et plus du tout à l'inscription depuis le 1er janvier 2027) ;
// 3. demande « pièces qui plaisent », un autre choix, aux seuls membres à qui le
//    serveur la propose, une seule fois aussi, et jamais à la même ouverture
//    que la précédente : une question à la fois.
// Une lecture impossible (réseau) n'affiche rien. La collecte de statistiques
// selon le consentement est réglée par AnalyticsSession (lot 3).

type Notice = "accept" | "policy" | "analytics" | "pieces";

export function AppNotices() {
  const router = useRouter();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const createdAt = session?.user.created_at ?? null;
  const [queue, setQueue] = useState<Notice[]>([]);
  const [documents, setDocuments] = useState<LegalDocumentType[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQueue([]);
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const statuses = await fetchLaunchConsents(userId);
        if (cancelled) return;
        const next: Notice[] = [];
        const seen = parseSeenNotices(await AsyncStorage.getItem(seenNoticesKey(userId)).catch(() => null));
        const texts = textsToAccept(statuses);
        if (texts.length > 0) next.push("accept");
        else if (shouldShowNotice(statuses, seen, POLICY_UPDATE_NOTICE)) next.push("policy");
        // Jamais demandé là où les statistiques sont éteintes (les États-Unis : lib/app-country.ts).
        const settledIn = canAskQuestions(createdAt, Date.now());
        if (settledIn && shouldAskAnalytics(statuses) && countryRules().usageStats) next.push("analytics");
        else if (settledIn && shouldAskPieceTrends(statuses)) next.push("pieces");
        if (cancelled) return;
        setDocuments(texts);
        setQueue(next);
      } catch {
        // Lecture impossible (réseau) : rien cette fois-ci, nouvel essai au prochain lancement.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, createdAt]);

  // Le pays appris après coup : la question en attente disparaît.
  const { usageStats } = useCountryRules();
  const current = queue.find((notice) => notice === "accept" || notice === "policy" || usageStats);
  const next = () => {
    setError(null);
    setQueue((items) => items.filter((item) => item !== current));
  };

  async function markPolicySeen() {
    next();
    if (!userId) return;
    try {
      const key = seenNoticesKey(userId);
      const seen = parseSeenNotices(await AsyncStorage.getItem(key));
      await AsyncStorage.setItem(key, JSON.stringify([...new Set([...seen, POLICY_UPDATE_NOTICE.id])]));
    } catch {
      // Stockage indisponible : l'information pourra réapparaître une fois.
    }
  }

  async function answer(record: (granted: boolean) => Promise<void>, granted: boolean, failed = t.settings.analyticsFailed) {
    setSaving(true);
    setError(null);
    try {
      await record(granted);
      next();
    } catch {
      setError(failed);
    } finally {
      setSaving(false);
    }
  }

  if (current === "accept") {
    return (
      <NoticeBanner
        message={t.legal.acceptNotice}
        error={error}
        actions={[
          { label: t.legal.acceptNoticeTerms, accessibilityLabel: t.legal.readTerms, role: "link", onPress: () => router.push("/conditions") },
          { label: t.legal.acceptNoticePrivacy, accessibilityLabel: t.legal.readPrivacy, role: "link", onPress: () => router.push("/confidentialite") },
          { label: t.legal.acceptNoticeYes, role: "button", emphasis: true, disabled: saving, onPress: () => answer(() => acceptConsents(documents), true, t.legal.acceptFailed) },
        ]}
      />
    );
  }
  if (current === "policy") {
    return (
      <NoticeBanner
        message={t.legal.updateNotice}
        actions={[
          {
            label: t.legal.updateNoticeRead,
            role: "link",
            emphasis: true,
            onPress: () => {
              markPolicySeen();
              router.push("/confidentialite");
            },
          },
          { label: t.legal.updateNoticeDismiss, accessibilityLabel: t.legal.updateNoticeDismissLabel, role: "button", onPress: markPolicySeen },
        ]}
      />
    );
  }
  if (current === "analytics" || current === "pieces") {
    const record = current === "analytics" ? recordAnalyticsChoice : recordPieceTrendsChoice;
    return (
      <NoticeBanner
        message={current === "analytics" ? t.legal.analyticsPrompt : t.legal.pieceTrendsConsent}
        error={error}
        actions={[
          { label: t.legal.analyticsPromptNo, role: "button", disabled: saving, onPress: () => answer(record, false) },
          { label: t.legal.analyticsPromptYes, role: "button", emphasis: true, disabled: saving, onPress: () => answer(record, true) },
        ]}
      />
    );
  }
  return null;
}
