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
import { createPieceChanges, withoutPieces, type HistoryRead } from "@/lib/history-marks";
import { turnOnKeepAlert } from "@/lib/keep-alert";
import { priceDropFor, recentTileState, type RecentTileState } from "@/lib/recent-search-state";
import { useToast } from "@/lib/toast-context";
import { removals } from "@/lib/undo-removal";
import type { HistoryEntry } from "@/lib/use-search-history";
import { useUnkeepPiece } from "@/lib/use-unkeep-piece";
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
// - « Retirer de mes Envies » (appui long, retours du fondateur sur le build 11, 16 décembre 2026, point 7) : une case
//   « Gardée » se retire comme sur la page du résultat (lib/use-unkeep-piece.ts) : « Gardée » s'efface tout de suite,
//   « Retirée de vos Envies · Annuler » 4 s ; « Garder » de nouveau pendant ce temps vaut « Annuler ».
// Rien n'est gardé ailleurs qu'en mémoire de l'écran.

export interface RecentSearchActions {
  /** La mention de la case, ou rien. */
  stateOf: (entry: HistoryEntry) => RecentTileState | null;
  /** L'alerte de la pièce de la case est allumée (la petite cloche) : dit par le serveur ; une pièce retirée ici ne l'a plus. */
  alertOn: (entry: HistoryEntry) => boolean;
  /** « Garder » ; absent hors de l'accueil. */
  keep?: (entry: HistoryEntry) => void;
  /** « Envoyer » ; absent hors de l'accueil. */
  send?: (entry: HistoryEntry) => void;
  /** Point 7 : « Retirer de mes Envies » (une case gardée) ; absent hors de l'accueil. */
  unkeep?: (entry: HistoryEntry) => void;
}

/** Hors de l'accueil : ce que dit le serveur seulement, sans « Garder » ni « Envoyer ». */
const SERVER_ONLY: RecentSearchActions = {
  stateOf: (entry) => recentTileState({ fresh: false, kept: entry.kept === true, bought: entry.bought === true, drop: null }),
  alertOn: (entry) => entry.alerted === true,
};

export const RecentSearchActionsContext = createContext<RecentSearchActions>(SERVER_ONLY);

/** L'accueil de Spotter : la valeur du contexte (à poser autour des cases) et la feuille « Envoyer » (toujours montée,
 * comme le veut components/send-sheet.tsx). `history.reload` : l'historique relu quand une recherche laissée en cours aboutit ;
 * `history.onRead` : prévenu quand il l'est. */
export function useRecentSearchActions(history: { reload: () => void; onRead: (listener: (read: HistoryRead) => void) => () => void }): { context: RecentSearchActions; sheet: ReactElement } {
  const { showToast } = useToast();
  const { profile } = useAuth();
  const news = useWishAlertNews();
  const background = useSyncExternalStore(subscribeBackground, backgroundSnapshot, backgroundSnapshot);
  // Gardées depuis une case : « Gardée » tout de suite, avant que l'historique relu ne le dise.
  const [keptHere, setKeptHere] = useState<ReadonlySet<string>>(() => new Set());
  // Point 7 : retirées des Envies depuis une case (« Gardée » effacé, même si l'historique relu le dit encore pendant les
  // 4 s d'« Annuler »), et l'Envie de chacune, tant que « Annuler » est possible.
  const [unkeptHere, setUnkeptHere] = useState<ReadonlySet<string>>(() => new Set());
  const unkeptWishes = useRef(new Map<string, string>());
  // Les deux listes ne servent que jusqu'à la relecture suivante de l'historique, partie une fois le geste fini
  // (lib/history-marks.ts) : la pièce a pu être retirée ou gardée de nouveau ailleurs, le serveur dit alors la vérité.
  const changes = useRef(createPieceChanges());
  const unkeepPiece = useUnkeepPiece();
  const [sendTarget, setSendTarget] = useState<Piece | null>(null);
  const shown = useSheetContent(sendTarget);
  // La pièce de la feuille « Envoyer » était-elle déjà gardée (ou achetée) quand la feuille s'est ouverte ?
  const sendKept = useRef(false);

  const reload = history.reload;
  useEffect(() => onBackgroundArrival(() => reload()), [reload]);
  const onRead = history.onRead;
  useEffect(
    () =>
      onRead((read) => {
        const settled = changes.current.settledIn(read);
        setKeptHere((previous) => withoutPieces(previous, settled));
        setUnkeptHere((previous) => withoutPieces(previous, settled));
      }),
    [onRead]
  );

  const stateOf = useCallback(
    (entry: HistoryEntry) =>
      recentTileState({
        fresh: isFreshSearch(background, entry.searchId),
        kept: (entry.kept === true || keptHere.has(entry.piece.id)) && !unkeptHere.has(entry.piece.id),
        bought: entry.bought === true,
        drop: priceDropFor(news.items, entry.piece.id),
      }),
    [background, keptHere, unkeptHere, news.items]
  );

  /** Garde la pièce ; rend son Envie (null : refusée ou pièce de démonstration). `alreadyKept` : la pièce est déjà dans
   * vos Envies (« Publier sur mon profil » d'une case « Gardée ») : le serveur rend la même Envie, et son alerte reste
   * comme vous l'avez réglée (jamais rallumée en douce : relecture finale du 16 décembre 2026). */
  const keepPiece = useCallback(
    async (piece: Piece, quiet: boolean, alreadyKept = false): Promise<string | null> => {
      changes.current.begin(piece.id);
      setKeptHere((previous) => new Set(previous).add(piece.id));
      // Build 12, lot 7 (fluidité, audit du 18 décembre 2026) : seule la demande dans le `try` (le compilateur React ne sait
      // pas y lire une condition et laissait tout le crochet de côté) ; la suite, sans rien qui puisse échouer, après.
      let wish: Awaited<ReturnType<typeof addToWishlist>>;
      try {
        wish = await addToWishlist(piece);
      } catch {
        changes.current.end(piece.id);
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
      changes.current.end(piece.id);
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (!quiet) showToast(t.result.kept);
      // Parcours 3 : l'alerte de baisse de prix, si la pièce le permet ; son refus ne défait jamais « Garder ».
      // Allumée, l'historique est relu sans bruit : la case porte sa petite cloche.
      if (wish && !alreadyKept) void turnOnKeepAlert(wish.id, piece, { country: searchCountryFrom(acceptLanguage()), bought: false }, "save").catch(() => null).then((alert) => (alert ? reload() : undefined));
      return wish?.id ?? null;
    },
    [showToast, reload]
  );

  const context = useMemo<RecentSearchActions>(() => {
    const keptNow = (entry: HistoryEntry) => (entry.kept === true || keptHere.has(entry.piece.id)) && !unkeptHere.has(entry.piece.id);
    const setUnkept = (pieceId: string, on: boolean) =>
      setUnkeptHere((previous) => {
        if (previous.has(pieceId) === on) return previous;
        const next = new Set(previous);
        if (on) next.add(pieceId);
        else next.delete(pieceId);
        return next;
      });
    return {
      stateOf,
      alertOn: (entry) => entry.alerted === true && !unkeptHere.has(entry.piece.id),
      keep: (entry) => {
        if (entry.bought || keptNow(entry)) return;
        // Retirée il y a moins de 4 s : « Garder », c'est « Annuler » (l'Envie revient telle quelle, rien n'est créé).
        const pendingWish = unkeptWishes.current.get(entry.piece.id);
        // « Gardée » remplace « Retirée de vos Envies · Annuler », dont le bouton ne ferait plus rien.
        if (pendingWish && removals.cancel("wish", pendingWish)) return showToast(t.result.kept);
        setUnkept(entry.piece.id, false);
        void keepPiece(entry.piece, false);
      },
      send: (entry) => {
        sendKept.current = entry.bought === true || keptNow(entry);
        setSendTarget(entry.piece);
      },
      unkeep: (entry) => {
        if (entry.bought || !keptNow(entry)) return;
        const pieceId = entry.piece.id;
        void unkeepPiece(entry.piece, {
          wishId: null,
          onRemoved: (wishId) => {
            changes.current.begin(pieceId);
            unkeptWishes.current.set(pieceId, wishId);
            setUnkept(pieceId, true);
          },
          onRestored: () => {
            changes.current.end(pieceId);
            unkeptWishes.current.delete(pieceId);
            setUnkept(pieceId, false);
          },
          onSent: () => {
            changes.current.end(pieceId);
            unkeptWishes.current.delete(pieceId);
            // Retirée pour de bon : gardée de nouveau plus tard, elle repartira d'une nouvelle Envie.
            setKeptHere((previous) => {
              if (!previous.has(pieceId)) return previous;
              const next = new Set(previous);
              next.delete(pieceId);
              return next;
            });
          },
        });
      },
    };
  }, [stateOf, keepPiece, keptHere, unkeptHere, unkeepPiece, showToast]);

  async function publish(piece: Piece, privacy: PrivacyLevel) {
    // Point 7 : retirée il y a moins de 4 s : la publier, c'est d'abord annuler le retrait (sinon l'Envie, et sa
    // publication avec elle, partiraient à la fin du message) ; elle est alors déjà gardée.
    const pendingWish = unkeptWishes.current.get(piece.id);
    const restored = pendingWish ? removals.cancel("wish", pendingWish) : false;
    const wishId = await keepPiece(piece, true, sendKept.current || restored);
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
    // Lot 7 (fluidité) : décidé avant le `try` (même règle).
    const copy = mode === "copy" || (Platform.OS === "web" && !(typeof navigator !== "undefined" && "share" in navigator));
    try {
      if (copy) {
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
