import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicProfile } from "@monapp/shared-types";
import { ApiError, searchUsers } from "@/lib/api";
import { profileSearchQuery } from "@/lib/people-search-query";
import { t } from "@/i18n";

/** Délai après la dernière frappe avant de chercher. */
const PEOPLE_SEARCH_DELAY_MS = 350;

/** La recherche de profils, par nom ou @pseudo : l'écran « Rechercher un
 * profil » (people-search.tsx) et, build 11 (croquis « Rechercher un profil,
 * sur place », validé le 14 décembre 2026), le champ du Fil ouvert sur place.
 * La requête part 350 ms après la dernière frappe ; seule la réponse de la
 * dernière demande est gardée. Les mots tapés ne sont gardés nulle part. */
export function usePeopleSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicProfile[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const onChangeText = useCallback((text: string) => {
    setQuery(text);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    // « @marie » cherche « marie » : un pseudo ne contient pas d'@.
    const q = profileSearchQuery(text);

    if (!q) {
      // Le champ est vide (ou ne contient qu'un « @ ») : on oublie la recherche en cours.
      requestIdRef.current++;
      setResults(null);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    debounceRef.current = setTimeout(async () => {
      const thisRequestId = ++requestIdRef.current;
      try {
        const data = await searchUsers(q);
        // Ignore les réponses obsolètes si l'utilisateur a retapé entre-temps.
        if (thisRequestId === requestIdRef.current) {
          setResults(data);
        }
      } catch (e) {
        if (thisRequestId === requestIdRef.current) {
          setError(e instanceof ApiError ? e.message : t.peopleSearch.error);
        }
      } finally {
        if (thisRequestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    }, PEOPLE_SEARCH_DELAY_MS);
  }, []);

  /** Un compte bloqué depuis la recherche quitte les résultats. */
  const dropResult = useCallback((id: string) => {
    setResults((prev) => (prev ? prev.filter((p) => p.id !== id) : prev));
  }, []);

  return { query, results, loading, error, onChangeText, clear: useCallback(() => onChangeText(""), [onChangeText]), dropResult };
}
