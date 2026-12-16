import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useAuth } from "@/lib/auth-context";
import { recentProfiles } from "@/lib/recent-profiles-store";
import { recentProfileOf, withRecentProfile, withoutRecentProfile, type RecentProfile } from "@/lib/recent-profiles";

/** « Récents » de la recherche de profils (lib/recent-profiles.ts), pour le
 * compte connecté : la liste affichée (lue seulement si `shown`), et les gestes
 * qui la changent. Chaque geste change la liste tout de suite, puis prend la
 * liste rangée sur le téléphone (deux gestes rapides ne se perdent pas). */
export function useRecentProfiles(shown: boolean) {
  const { session } = useAuth();
  const owner = session?.user.id ?? null;
  const [profiles, setProfiles] = useState<RecentProfile[]>([]);

  // Relue aussi au retour sur l'écran (relecture du build 11) : la recherche reste ouverte sous le profil ouvert, et
  // un compte bloqué là-bas (ou ailleurs) a quitté la liste rangée (lib/recent-profiles-store.ts).
  useFocusEffect(
    useCallback(() => {
      if (!owner || !shown) return;
      let live = true;
      void recentProfiles.load(owner).then((list) => {
        if (live) setProfiles(list);
      });
      return () => {
        live = false;
      };
    }, [owner, shown])
  );

  /** Un profil ouvert depuis la recherche. */
  const remember = useCallback(
    (person: RecentProfile) => {
      const kept = recentProfileOf(person);
      if (!owner || !kept) return;
      setProfiles((previous) => withRecentProfile(previous, kept));
      void recentProfiles.remember(owner, kept).then(setProfiles);
    },
    [owner]
  );

  /** La croix d'une ligne. */
  const forget = useCallback(
    (id: string) => {
      if (!owner) return;
      setProfiles((previous) => withoutRecentProfile(previous, id));
      void recentProfiles.forget(owner, id).then(setProfiles);
    },
    [owner]
  );

  /** « Tout effacer ». */
  const clearAll = useCallback(() => {
    setProfiles([]);
    void recentProfiles.clear();
  }, []);

  return { profiles, remember, forget, clearAll };
}
