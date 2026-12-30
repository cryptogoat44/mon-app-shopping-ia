import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Keyboard, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import * as Haptics from "expo-haptics";
import { useSegments } from "expo-router";
import { PurchaseQuestionSheet, type PurchaseQuestionActions } from "@/components/purchase-question-sheet";
import { track } from "@/lib/analytics";
import { ApiError, addVaultItemFromMatch, fetchVault } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { memberSees } from "@/lib/formulas";
import { membership, refreshMembership } from "@/lib/membership";
import { afterOpening } from "@/lib/opening";
import { onWindowsChange, windowsOpen } from "@/lib/open-windows";
import { neighboursOf } from "@/lib/purchase-party";
import { calmScreen, createPurchaseArrivals, onLookForPurchases, type Arrival, type ArrivalSources } from "@/lib/purchase-arrivals";
import { addToVaultFromQuestion, type YesOutcome } from "@/lib/purchase-question";
import { answerReportedPurchase, fetchReportedPurchases } from "@/lib/purchases-api";
import { withTimeout } from "@/lib/retry";
import { QUESTION_SHOWN_TIMEOUT_MS, givenGain, onRewards, rewardQuestion, rewards } from "@/lib/rewards";
import { claimPieceQuestion, doubtsLeftAlone, forgetShopVisits, passDoubt, silentVisit } from "@/lib/shop-visits";
import { tryonStatus } from "@/lib/tryon-status";
import { useForegroundReturn } from "@/lib/use-foreground-return";
import { isWriting } from "@/lib/writing";
import type { PendingQuestion } from "@/lib/use-purchase-question";
import { vaultChanged } from "@/lib/vault-changes";

// L'achat confirmé arrive tout seul (décisions du fondateur du 30 décembre 2026 : « féliciter l'utilisateur de son achat
// lorsqu'il revient sur l'application ») : à l'ouverture et à chaque retour dans l'app, dès que le serveur a un achat signalé.
// L'ordre des choses : lib/purchase-arrivals.ts. Ici : quand demander, quand l'écran est calme, et la feuille, celle de
// « Vous l'avez achetée ? » (components/purchase-question-sheet.tsx).
// Affiliation éteinte (ou pas encore lue) : rien n'est demandé au serveur.

/** L'écran est calme depuis ce temps : l'animation de l'ouverture, d'une feuille ou d'un écran est finie. */
const CALM_MS = 800;
/** Revenir deux fois de suite dans l'app ne redemande pas. */
const ASK_AGAIN_MS = 10_000;
/** Ce qu'on laisse au serveur pour relire les compteurs du membre avant la fête ; au-delà, ceux déjà connus. */
const MEMBER_WAIT_MS = 1_500;

export function PurchaseArrivals() {
  const userId = useAuth().session?.user.id;
  const known = useSyncExternalStore(onRewards, rewards, rewards) !== null;
  return userId && known ? <ArrivalsHost key={userId} userId={userId} /> : null;
}

const failed: YesOutcome = { kind: "failed" };

/** « Oui » pour un achat signalé : la pièce dans Mes achats, et ce que le serveur dit avoir vraiment donné. */
async function accept(id: string): Promise<YesOutcome> {
  try {
    const answer = await answerReportedPurchase(id, "yes");
    if (!answer?.vaultItemId) return failed;
    const { vaultItemId, alreadyInVault, verified, reported, bonus } = answer;
    vaultChanged();
    if (bonus) await withTimeout(MEMBER_WAIT_MS, () => refreshMembership()).catch(() => {});
    return { kind: "added", vaultItemId, alreadyInVault, verified, reported, gain: givenGain(memberSees(membership(), tryonStatus()), bonus), signalled: true };
  } catch (e) {
    // Déjà répondu ailleurs, ou repris par la boutique : il n'attend plus.
    if (e instanceof ApiError && e.status === 404) return failed;
    throw e;
  }
}

function sources(userId: string, quiet: () => boolean, show: ArrivalSources["show"], askAgain: (inMs: number) => void): ArrivalSources {
  return {
    async reported(fromShop) {
      const { purchases, askAgainInMs } = await fetchReportedPurchases(fromShop);
      if (askAgainInMs !== null) askAgain(askAgainInMs);
      if (purchases.length === 0) return purchases;
      const matchIds = purchases.map((purchase) => purchase.matchId);
      await forgetShopVisits(AsyncStorage, userId, matchIds, Date.now());
      const left = await doubtsLeftAlone(AsyncStorage, userId, Date.now());
      return purchases.filter((purchase) => purchase.sure || !left.has(purchase.id));
    },
    accept,
    neighbours: (matchId) => neighboursOf(matchId, () => fetchVault()),
    async silent() {
      const visit = await silentVisit(AsyncStorage, userId, Date.now());
      if (!visit) return null;
      const { items } = await fetchVault();
      if (!items.some((item) => item.productMatchId === visit.matchId)) return visit;
      await forgetShopVisits(AsyncStorage, userId, [visit.matchId], Date.now());
      return null;
    },
    claim: (visit) => claimPieceQuestion(AsyncStorage, userId, visit.matchId, Date.now(), "forget"),
    quiet,
    show,
  };
}

const lightTap = () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

function actionsFor(arrival: Arrival, answered: () => void): PurchaseQuestionActions {
  const nothing = async () => false;
  return {
    async addToVault() {
      answered();
      const { matchId, title, imageUrl } = arrival.target;
      const outcome =
        arrival.kind === "silent"
          ? await addToVaultFromQuestion({ matchId, title, imageUrl }, { add: addVaultItemFromMatch, changed: vaultChanged })
          : await accept(arrival.id).catch(() => failed);
      if (outcome.kind === "added") lightTap();
      return outcome;
    },
    // « Non, autre chose » écarte l'achat signalé ; « Non, pas encore » ferme, sans rien proposer d'autre.
    noStep() {
      answered();
      if (arrival.kind === "doubt") answerReportedPurchase(arrival.id, "no").catch(() => {});
      return "close";
    },
    keep: async () => null,
    turnOnAlert: nothing,
    turnOffAlert: nothing,
    undone() {},
  };
}

function questionOf(arrival: Arrival): PendingQuestion {
  const { target } = arrival;
  if (arrival.kind === "party") return { target, context: null, party: arrival.party };
  return arrival.kind === "doubt" ? { target, context: null, doubt: true } : { target, context: arrival.context };
}

/** Les photos de la fête, déjà là quand la feuille monte (sinon la soie découvrirait un cadre vide). */
function preload(arrival: Arrival): void {
  const near = arrival.kind === "party" ? arrival.party.neighbours : [];
  const photos = [arrival.target, ...near].map((piece) => piece.imageHdUrl ?? piece.imageUrl);
  Image.prefetch(photos, "memory-disk").catch(() => {});
}

function ArrivalsHost({ userId }: { userId: string }) {
  const segments = useSegments() as string[];
  const [shown, setShown] = useState<{ question: PendingQuestion; actions: PurchaseQuestionActions } | null>(null);
  const calm = useRef(false);
  const disturbed = useRef(() => {});
  const opened = useRef(() => {});
  const close = useRef(() => {});
  const look = useRef((_now?: boolean, _fromShop?: boolean) => {});

  useEffect(() => {
    let changedAt = Date.now();
    let askedAt = 0;
    let later: ReturnType<typeof setTimeout> | undefined;
    let missing: ReturnType<typeof setTimeout> | undefined;
    let again: ReturnType<typeof setTimeout> | undefined;
    let openingOver = false;

    const quiet = () =>
      openingOver &&
      calm.current &&
      Date.now() - changedAt >= CALM_MS &&
      AppState.currentState === "active" &&
      !windowsOpen() &&
      rewardQuestion() === null &&
      !isWriting();

    const current = createPurchaseArrivals(
      sources(
        userId,
        quiet,
        (arrival) => {
          clearTimeout(missing);
          if (!arrival) return setShown(null);
          preload(arrival);
          let answered = arrival.kind !== "doubt";
          setShown({ question: questionOf(arrival), actions: actionsFor(arrival, () => (answered = true)) });
          close.current = () => {
            if (!answered && arrival.kind === "doubt") passDoubt(AsyncStorage, userId, arrival.id, Date.now()).catch(() => {});
            current.close();
          };
          opened.current = () => {
            clearTimeout(missing);
            if (arrival.kind === "party") lightTap();
            if (arrival.kind === "silent") track("purchase_question", { action: "shown", context: arrival.context });
          };
          // iPhone : une fenêtre demandée pendant qu'une autre se ferme n'est jamais montrée.
          if (Platform.OS === "ios") missing = setTimeout(current.missed, QUESTION_SHOWN_TIMEOUT_MS);
        },
        // Le serveur relit les achats chez le réseau : redemandé une seule fois, sans rien montrer.
        (inMs) => {
          clearTimeout(again);
          again = setTimeout(() => void current.refresh(), inMs);
        }
      )
    );
    disturbed.current = () => {
      changedAt = Date.now();
      clearTimeout(later);
      later = setTimeout(() => void current.settle(), CALM_MS + 50);
    };
    look.current = (now = false, fromShop = false) => {
      disturbed.current();
      if (!openingOver || (!now && Date.now() - askedAt < ASK_AGAIN_MS)) return;
      askedAt = Date.now();
      void current.refresh(fromShop);
    };

    const stops = [
      afterOpening(() => {
        openingOver = true;
        look.current();
      }),
      onLookForPurchases((fromShop) => look.current(true, fromShop)),
      onWindowsChange(() => disturbed.current()),
    ];
    const keyboard = Keyboard.addListener("keyboardDidHide", () => disturbed.current());
    return () => {
      current.stop();
      clearTimeout(later);
      clearTimeout(missing);
      clearTimeout(again);
      keyboard.remove();
      for (const stop of stops) stop();
    };
  }, [userId]);

  const place = segments.join("/");
  useEffect(() => {
    calm.current = calmScreen(place.split("/"));
    disturbed.current();
  }, [place]);

  useForegroundReturn(() => look.current());

  return <PurchaseQuestionSheet question={shown?.question ?? null} actions={shown?.actions ?? null} onClose={() => close.current()} onShow={() => opened.current()} />;
}
