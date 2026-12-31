import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useFocusEffect } from "expo-router";
import type { SupportOverview } from "@monapp/shared-types";
import { useAuth } from "@/lib/auth-context";
import type { RefreshOutcome } from "@/lib/refresh-band";
import { SUPPORT_CLOSED } from "@/lib/support";
import { knownSupport, onSupport, onSupportNews, readSupport } from "@/lib/support-store";
import { useForegroundReturn } from "@/lib/use-foreground-return";

/** « Nous écrire » pour le compte connecté, relu à chaque ouverture de l'écran, au retour dans l'app et quand une réponse
 * arrive. `known` : le serveur a répondu à ce compte ; avant, l'app propose l'e-mail. `failure` : la dernière lecture a
 * échoué (à dire seulement par l'écran qui en dépend). Personne de connecté : rien n'est
 * demandé (la page « Aide et contact » est publique). */
export function useSupport(): { overview: SupportOverview; known: boolean; failure: unknown; refresh: () => Promise<RefreshOutcome> } {
  const userId = useAuth().session?.user.id ?? null;
  const last = useSyncExternalStore(onSupport, knownSupport, knownSupport);
  const known = userId !== null && last.userId === userId;
  const [failure, setFailure] = useState<unknown>(null);
  const refresh = useCallback(async (): Promise<RefreshOutcome> => {
    if (!userId) return "done";
    try {
      await readSupport(userId);
      setFailure(null);
      return "done";
    } catch (error) {
      setFailure(error);
      return "failed";
    }
  }, [userId]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );
  useForegroundReturn(() => void refresh());
  useEffect(() => onSupportNews(() => void refresh()), [refresh]);
  return { overview: known ? last.overview : SUPPORT_CLOSED, known, failure, refresh };
}
