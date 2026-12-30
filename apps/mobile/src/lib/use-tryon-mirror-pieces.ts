import { useEffect, useRef, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { getWishlist, loadSpotResult } from "@/api/client";
import { getLastSpotResult } from "@/api/spotSession";
import type { SpotResult, WishlistItem } from "@/api/types";
import { getActiveLocale } from "@/i18n";
import type { TryonPiece } from "@/lib/tryon-cabin";
import { inSearch, keepTray, knownPiece, openTray, refusePiece, toggled, trayChoices, type TrayChoices, type TrayPiece } from "@/lib/tryon-mirror-pieces";
import { removals } from "@/lib/undo-removal";
import { cachedWishlist } from "@/lib/wishlist-cache";

// La cabine du miroir et ce qu'on peut y mettre (lib/tryon-mirror-pieces.ts, les règles). Rien n'est demandé au serveur avant
// que la feuille « Dans votre cabine » s'ouvre : la recherche et les Envies déjà lues par l'app servent telles quelles.

export interface MirrorTray {
  tray: readonly TrayPiece[];
  /** Toutes celles passées par la cabine depuis son ouverture, retirées comprises : pour les y remettre, et pour les photos. */
  seen: readonly TrayPiece[];
  /** Ajoute ou retire. false : la cabine est pleine, ou c'est sa dernière pièce. */
  toggle: (piece: TrayPiece) => boolean;
  /** Le serveur ne peut pas poser cette pièce : elle s'en va. */
  refuse: (itemId: string) => void;
}

const shownWishes = (wishes: readonly WishlistItem[]) => wishes.filter(({ id }) => !removals.hidden("wish", id));

export function useMirrorTray(userId: string | null, itemId: string, piece: TryonPiece): MirrorTray {
  const [tray, setTray] = useState<readonly TrayPiece[]>(() => {
    const known = knownPiece(itemId, getLastSpotResult(), cachedWishlist<WishlistItem>(userId, null)?.items ?? []);
    return openTray(userId, { itemId, piece, ...known });
  });
  const [seen, setSeen] = useState(tray);
  useEffect(() => keepTray(userId, tray), [userId, tray]);
  return {
    tray,
    seen,
    toggle: (chosen) => {
      const next = toggled(tray, chosen);
      if (!next) return false;
      setTray(next);
      setSeen((now) => (now.some((other) => other.itemId === chosen.itemId) ? now : [...now, chosen]));
      return true;
    },
    refuse: (refused) => {
      refusePiece(refused);
      if (tray.length < 2) return;
      setTray((now) => now.filter((other) => other.itemId !== refused));
      setSeen((now) => now.filter((other) => other.itemId !== refused));
    },
  };
}

export interface MirrorChoices extends TrayChoices {
  /** Premier chargement : rien encore à montrer. */
  loading: boolean;
  failed: boolean;
  retry: () => void;
  /** La suite des Envies, en bas de la liste. */
  more: () => void;
}

interface Read {
  result: SpotResult | null;
  wishes: readonly WishlistItem[];
  /** La suite des Envies ; null : tout est lu. */
  cursor: string | null;
  loading: boolean;
  failed: boolean;
}

/** `open` : la feuille est ouverte. Lu une fois, puis gardé tant que la cabine l'est. */
export function useMirrorChoices(open: boolean, userId: string | null, itemId: string): MirrorChoices {
  const { searchId } = useLocalSearchParams<{ searchId?: string }>();
  const [read, setRead] = useState<Read>({ result: null, wishes: [], cursor: null, loading: true, failed: false });
  const [tries, setTries] = useState(0);
  const done = useRef(false);
  const paging = useRef(false);

  useEffect(() => {
    if (!open) return;
    // Déjà lu : la liste est refaite, sans la pièce refusée ou l'Envie retirée entre-temps.
    if (done.current) return setRead((now) => ({ ...now, wishes: [...now.wishes] }));
    let live = true;
    const last = getLastSpotResult();
    const known = last && (searchId ? last.searchId === searchId : inSearch(last, itemId)) ? last : null;
    const ready = cachedWishlist<WishlistItem>(userId, null);
    setRead((now) => ({ ...now, result: known, loading: true, failed: false }));
    // L'une sans l'autre vaut mieux que rien : l'échec n'est dit que si aucune des deux n'est là.
    Promise.allSettled([known ?? (searchId ? loadSpotResult(searchId) : null), ready ?? getWishlist()]).then(([search, wishes]) => {
      if (!live) return;
      done.current = wishes.status === "fulfilled";
      setRead({
        result: search.status === "fulfilled" ? search.value : null,
        wishes: wishes.status === "fulfilled" ? wishes.value.items : [],
        cursor: wishes.status === "fulfilled" ? wishes.value.nextCursor : null,
        loading: false,
        failed: wishes.status === "rejected",
      });
    });
    return () => {
      live = false;
    };
  }, [open, tries]);

  function more() {
    if (paging.current || !read.cursor) return;
    paging.current = true;
    getWishlist(read.cursor)
      .then((page) => setRead((now) => ({ ...now, wishes: [...now.wishes, ...page.items], cursor: page.nextCursor })))
      // La suite se redemande en revenant au bas de la liste.
      .catch(() => {})
      .finally(() => {
        paging.current = false;
      });
  }

  return { ...trayChoices(read.result, shownWishes(read.wishes), getActiveLocale()), loading: read.loading, failed: read.failed, retry: () => setTries((now) => now + 1), more };
}
