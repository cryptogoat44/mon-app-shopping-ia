// Nouveautés des Envies (lot « alertes visibles ») branchées sur le Profil :
// lues à chaque retour sur le Profil, avec ce que ce compte a déjà vu sur cet
// appareil (lib/wish-alert-news.ts). Le Profil en tire la pastille de
// l'onglet Envies ; la grille des Envies, le bandeau (et le marque « vu »).
// Croquis 30 « Alertes de prix qui préviennent » (validé par le fondateur le
// 16 décembre 2026) : UNE seule copie pour toute l'app (la barre du bas pour
// ses pastilles de la cloche et de Profil, Activité pour sa section « Baisses
// de prix », le Profil et ses Envies) : une nouveauté vue à un endroit l'est
// partout, sans relecture. Rien n'est gardé ailleurs qu'en mémoire de l'app
// (et « vu » sur l'appareil, comme avant).
import { useCallback, useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { WishAlertNews } from "@monapp/shared-types";
import { fetchWishAlertNews } from "./api";
import { useAuth } from "./auth-context";
import { hasUnseenDrops, loadSeenNews, markNewsSeen, priceDrops, unseenItems } from "./wish-alert-news";

export interface WishAlertNewsState {
  /** Les nouveautés du serveur (vides tant que rien n'est lu). */
  items: WishAlertNews[];
  /** Celles déjà vues par ce compte sur cet appareil. */
  seen: ReadonlySet<string>;
  /** Il reste du non-vu (la pastille de l'onglet Envies, et de Profil dans la barre du bas). */
  hasUnseen: boolean;
  /** Il reste une baisse de prix non vue (la pastille de la cloche, Activité). */
  hasUnseenDrops: boolean;
  /** Les mêmes, comptées : la pastille de Profil et celle de la cloche montrent un nombre, comme Messages (version 8). */
  unseenCount: number;
  unseenDropsCount: number;
  refresh(): void;
  /** Note ces nouveautés vues (sur l'appareil seulement). */
  markSeen(ids: readonly string[]): void;
}

/** Ce que l'app sait, pour UN compte (`owner`) à la fois. */
interface NewsSnapshot {
  owner: string | null;
  items: WishAlertNews[];
  seen: ReadonlySet<string>;
}

const EMPTY_SEEN: ReadonlySet<string> = new Set();
let snapshot: NewsSnapshot = { owner: null, items: [], seen: EMPTY_SEEN };
// Numéro de la lecture en cours : une plus récente (ou un autre compte) l'abandonne.
let run = 0;
const listeners = new Set<() => void>();

function publish(next: NewsSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => snapshot;

export function useWishAlertNews(): WishAlertNewsState {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const shared = useSyncExternalStore(subscribe, read, read);

  // Autre compte, ou déconnexion : rien du compte précédent ne reste.
  useEffect(() => {
    if (snapshot.owner === userId) return;
    run += 1;
    publish({ owner: userId, items: [], seen: new Set() });
  }, [userId]);
  // Avant ce nettoyage (premier rendu après un changement de compte) : jamais ce qui appartient à un autre compte.
  const mine = shared.owner === userId ? shared : null;
  const items = mine?.items ?? [];
  const seen = mine?.seen ?? EMPTY_SEEN;

  const refresh = useCallback(() => {
    if (!userId) return;
    const current = ++run;
    // La liste et les marques arrivent ensemble : jamais de pastille d'un instant.
    Promise.all([fetchWishAlertNews(), loadSeenNews(AsyncStorage, userId)])
      .then(([news, marks]) => {
        if (current !== run || snapshot.owner !== userId) return;
        // Ajoutées à celles déjà connues : une marque posée pendant la lecture reste.
        publish({ owner: userId, items: news, seen: new Set([...snapshot.seen, ...marks]) });
      })
      .catch(() => {
        // Hors ligne : ce qui est affiché reste.
      });
  }, [userId]);

  const markSeen = useCallback(
    (ids: readonly string[]) => {
      if (!userId || ids.length === 0 || snapshot.owner !== userId) return;
      publish({ ...snapshot, seen: new Set([...snapshot.seen, ...ids]) });
      void markNewsSeen(AsyncStorage, userId, ids);
    },
    [userId]
  );

  return { items, seen, hasUnseen: unseenItems(items, seen).length > 0, hasUnseenDrops: hasUnseenDrops(items, seen), unseenCount: unseenItems(items, seen).length, unseenDropsCount: unseenItems(priceDrops(items), seen).length, refresh, markSeen };
}
