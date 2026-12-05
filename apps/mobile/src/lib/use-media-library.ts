// « Mes vidéos » pour les écrans (build 7, lot « garder ») : les publications
// gardées du compte connecté, relues à chaque changement de la bibliothèque
// et quand l'écran le demande (retour sur Spotter). Vide sur le site et tant
// que rien n'est gardé : rien ne s'affiche alors.
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "./auth-context";
import { listKept, subscribeLibrary, type KeptMedia } from "./media-library";

export function useKeptMedia(): { items: KeptMedia[]; reload: () => void; userId: string | null } {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [items, setItems] = useState<KeptMedia[]>([]);
  // Chaque lecture porte un numéro : seule la dernière écrit (compte changé entre-temps).
  const run = useRef(0);
  const reload = useCallback(() => {
    const current = ++run.current;
    void listKept(userId).then((next) => {
      if (current === run.current) setItems(next);
    });
  }, [userId]);
  useEffect(() => {
    reload();
    return subscribeLibrary(reload);
  }, [reload]);
  return { items, reload, userId };
}
