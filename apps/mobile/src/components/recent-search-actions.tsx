import { createContext, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { Platform, Share } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import type { PrivacyLevel } from "@monapp/shared-types";
import { acceptLanguage, t } from "@/i18n";
import { addToWishlist } from "@/api/client";
import type { Piece } from "@/api/types";
import { republishWish } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { isAffiliateLink } from "@/lib/affiliate-link";
import { useAuth } from "@/lib/auth-context";
import { backgroundSnapshot, isFreshSearch, onBackgroundArrival, subscribeBackground } from "@/lib/background-search";
import { afterForeignScreen } from "@/lib/foreign-screen";
import { searchCountryFrom } from "@/lib/foreign-shop";
import { turnOnKeepAlert } from "@/lib/keep-alert";
import { priceDropFor, recentTileState, type RecentTileState } from "@/lib/recent-search-state";
import { useToast } from "@/lib/toast-context";
import type { HistoryEntry } from "@/lib/use-search-history";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";
import { SendSheet } from "@/components/send-sheet";
import { useSheetContent } from "@/components/sheet";

// Croquis 44 « Un historique qui raconte » (validé par le fondateur le 16 décembre 2026 ; analyse « expérience » n° 24) :
// ce que les cases de « Récemment spottées » savent et font, pour l'accueil de Spotter et sa recherche ouverte en haut
// (components/history-search-mode.tsx) — les mêmes mentions et le même menu aux deux endroits (R4).
// - la mention de chaque case (lib/recent-search-state.ts) : « Nouveau » (croquis 45), « Achetée », « −20 % »,
//   « Gardée » ;
// - « Garder » (appui long) : la pièce de la case va dans vos Envies comme « Garder » d'un résultat — l'alerte de baisse
//   de prix allumée si la pièce le permet (lib/keep-alert.ts), la vibration « enregistré » d'iOS (R17) ; la case dit
//   « Gardée » tout de suite et revient si le serveur refuse, avec un message court (R26) ;
// - « Envoyer » (appui long) : la feuille commune du croquis 39 (components/send-sheet.tsx) pour cette proposition —
//   une personne (Messages), « Publier sur mon profil » (gardée d'abord : une publication part d'une Envie), « Copier
//   le lien » et « Partager vers… » (le lien de la boutique et sa mention « lien affilié », comme sur un résultat).
// - une recherche qui aboutit pendant la navigation (croquis 45) : l'historique est relu, sa case paraît avec « Nouveau ».
// Rien n'est gardé ailleurs qu'en mémoire de l'écran.

export interface RecentSearchActions {
  /** La mention de la case, ou rien. */
  stateOf: (entry: HistoryEntry) => RecentTileState | null;
  /** « Garder » ; absent hors de l'accueil. */
  keep?: (entry: HistoryEntry) => void;
  /** « Envoyer » ; absent hors de l'accueil. */
  send?: (entry: HistoryEntry) => void;
}

/** Hors de l'accueil : ce que dit le serveur seulement, sans « Garder » ni « Envoyer ». */
const SERVER_ONLY: RecentSearchActions = {
  stateOf: (entry) => recentTileState({ fresh: false, kept: entry.kept === true, bought: entry.bought === true, drop: null }),
};

export const RecentSearchActionsContext = createContext<RecentSearchActions>(SERVER_ONLY);

/** L'accueil de Spotter : la valeur du contexte (à poser autour des cases) et la feuille « Envoyer » (toujours montée,
 * comme le veut components/send-sheet.tsx). `history.reload` : l'historique relu quand une recherche laissée en cours aboutit. */
export function useRecentSearchActions(history: { reload: () => void }): { context: RecentSearchActions; sheet: ReactElement } {
  const { showToast } = useToast();
  const { profile } = useAuth();
  const news = useWishAlertNews();
  const background = useSyncExternalStore(subscribeBackground, backgroundSnapshot, backgroundSnapshot);
  // Gardées depuis une case pendant cette visite : « Gardée » tout de suite, même avec un serveur qui ne le dit pas encore.
  const [keptHere, setKeptHere] = useState<ReadonlySet<string>>(() => new Set());
  const [sendTarget, setSendTarget] = useState<Piece | null>(null);
  const shown = useSheetContent(sendTarget);
  // La pièce de la feuille « Envoyer » était-elle déjà gardée (ou achetée) quand la feuille s'est ouverte ?
  const sendKept = useRef(false);

  const reload = history.reload;
  useEffect(() => onBackgroundArrival(() => reload()), [reload]);

  const stateOf = useCallback(
    (entry: HistoryEntry) =>
      recentTileState({
        fresh: isFreshSearch(background, entry.searchId),
        kept: entry.kept === true || keptHere.has(entry.piece.id),
        bought: entry.bought === true,
        drop: priceDropFor(news.items, entry.piece.id),
      }),
    [background, keptHere, news.items]
  );

  /** Garde la pièce ; rend son Envie (null : refusée ou pièce de démonstration). `alreadyKept` : la pièce est déjà dans
   * vos Envies (« Publier sur mon profil » d'une case « Gardée ») : le serveur rend la même Envie, et son alerte reste
   * comme vous l'avez réglée (jamais rallumée en douce : relecture finale du 16 décembre 2026). */
  const keepPiece = useCallback(
    async (piece: Piece, quiet: boolean, alreadyKept = false): Promise<string | null> => {
      setKeptHere((previous) => new Set(previous).add(piece.id));
      try {
        const wish = await addToWishlist(piece);
        if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        if (!quiet) showToast(t.result.kept);
        // Parcours 3 : l'alerte de baisse de prix, si la pièce le permet ; son refus ne défait jamais « Garder ».
        if (wish && !alreadyKept) void turnOnKeepAlert(wish.id, piece, { country: searchCountryFrom(acceptLanguage()), bought: false }, "save").catch(() => null);
        return wish?.id ?? null;
      } catch {
        // Déjà gardée : elle le reste (seule la publication a échoué).
        if (!alreadyKept)
          setKeptHere((previous) => {
            const next = new Set(previous);
            next.delete(piece.id);
            return next;
          });
        showToast(t.result.keepError);
        return null;
      }
    },
    [showToast]
  );

  const context = useMemo<RecentSearchActions>(
    () => ({
      stateOf,
      keep: (entry) => {
        if (entry.kept || entry.bought || keptHere.has(entry.piece.id)) return;
        void keepPiece(entry.piece, false);
      },
      send: (entry) => {
        sendKept.current = entry.kept === true || entry.bought === true || keptHere.has(entry.piece.id);
        setSendTarget(entry.piece);
      },
    }),
    [stateOf, keepPiece, keptHere]
  );

  async function publish(piece: Piece, privacy: PrivacyLevel) {
    const wishId = await keepPiece(piece, true, sendKept.current);
    if (!wishId) return;
    try {
      await republishWish(wishId, privacy);
      showToast(t.wishlistItem.republished);
    } catch (error) {
      showToast(error instanceof ApiError ? error.message : t.wishlistItem.republishError);
    }
  }

  /** Le lien de la boutique et, pour un lien affilié, sa mention (le message du partage d'un résultat). */
  async function shareLink(piece: Piece, mode: "share" | "copy") {
    const url = piece.affiliateUrl ?? piece.merchantUrl ?? "";
    const message = t.result.shareMessage(piece.name, url, isAffiliateLink(piece));
    try {
      if (mode === "copy" || (Platform.OS === "web" && !(typeof navigator !== "undefined" && "share" in navigator))) {
        await Clipboard.setStringAsync(message);
        showToast(t.result.linkCopied);
        return;
      }
      await afterForeignScreen(Share.share({ message }));
    } catch {
      // Partage annulé : rien à dire.
    }
  }

  const linked = shown !== null && Boolean(shown.affiliateUrl ?? shown.merchantUrl);
  const sheet = (
    <SendSheet
      visible={sendTarget !== null}
      onClose={() => setSendTarget(null)}
      card={shown?.real ? { kind: "match", id: shown.id } : null}
      actions={
        shown
          ? {
              publish: shown.real ? { defaultPrivacy: profile?.defaultPrivacy ?? "followers", onPublish: (privacy) => void publish(shown, privacy) } : undefined,
              copyLink: linked ? () => void shareLink(shown, "copy") : undefined,
              shareTo: linked ? () => void shareLink(shown, "share") : undefined,
            }
          : {}
      }
      testID="feuille-envoyer-historique"
    />
  );
  return { context, sheet };
}
