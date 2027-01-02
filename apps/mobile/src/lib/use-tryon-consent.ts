// Essayage virtuel photo, app iPhone et site : le consentement du membre, lu sur le serveur
// (GET /api/tryon/consent) même quand l'essayage est éteint, pour que la ligne
// de retrait des Réglages reste là tant qu'un consentement est donné (le
// droit de retrait prime). Relu à chaque affichage et à chaque changement de
// compte ; une réponse partie pour un autre compte est ignorée, rien du
// compte précédent n'est gardé. null : pas (encore) de réponse lisible.
import { useEffect, useState } from "react";
import { useAuth } from "./auth-context";
import { fetchTryonConsents } from "./tryon-api";
import type { CabinMode } from "./tryon-modes";

/** Chaque accord, donné ou non ; null : inconnu, ou rien à accepter ni à retirer. */
export type ConsentsGiven = Record<CabinMode, boolean | null>;
const UNKNOWN: ConsentsGiven = { photo: null, video: null, miroir: null };

export function useTryonConsentGiven(): boolean | null {
  return useTryonConsentsGiven().photo;
}

export function useTryonConsentsGiven(): ConsentsGiven {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [given, setGiven] = useState<ConsentsGiven>(UNKNOWN);
  useEffect(() => {
    setGiven(UNKNOWN);
    if (!userId) return;
    let current = true;
    fetchTryonConsents().then(
      ({ photo, video, miroir }) => {
        if (current) setGiven({ photo: photo.given, video: video?.given ?? null, miroir: miroir?.given ?? null });
      },
      // Hors ligne, ancien serveur, réponse illisible : inconnu ; la ligne suit alors le statut.
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [userId]);
  return given;
}
