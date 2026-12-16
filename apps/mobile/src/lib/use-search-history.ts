import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import { t } from "@/i18n";
import { getHistoryPage, HistorySearchUnavailableError } from "@/api/client";
import type { Piece } from "@/api/types";
import { HISTORY_SEARCH_DELAY_MS, historyCursor, mergeHistoryPage, normalizeHistoryQuery } from "@/lib/recent-searches";
import { deleteAllSearches, deleteSearch, erasedLocally, visibleHistory, type EraseResult } from "@/lib/history-erase";
import { useResumeRefresh } from "@/lib/use-resume-refresh";

/** Une ligne de l'historique : la recherche, sa date et la pièce montrée. Croquis 44 (16 décembre 2026) : `kept` et
 * `bought`, seulement quand un serveur récent dit que CETTE pièce est dans vos Envies ou dans Mes achats. */
export interface HistoryEntry {
  searchId: string;
  createdAt: string;
  piece: Piece;
  kept?: true;
  bought?: true;
}

/** `loading` : première page en cours ; `more` : la suite ; `failed` :
 * première page en échec ; `moreFailed` : la suite en échec ; `unavailable` :
 * le serveur ne sait pas encore chercher dans l'historique. */
export type HistoryStatus = "idle" | "loading" | "more" | "failed" | "moreFailed" | "unavailable";

/** « Récemment spottées » sur l'accueil de Spotter (retours du build 2, lot
 * « historique ») : tout l'historique, par pages de 20 en descendant, et une
 * recherche dans l'historique (2 caractères au moins, 350 ms après la
 * dernière frappe ; seule la réponse de la dernière demande est gardée).
 * `empty` : l'historique complet est vide (connu seulement une fois sa
 * première page lue) — le champ de recherche reste alors caché. Les mots
 * tapés ne sont gardés nulle part : ni sur le téléphone, ni dans les statistiques. */
export function useSearchHistory() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [status, setStatus] = useState<HistoryStatus>("idle");
  const [ended, setEnded] = useState(false);
  // La fin VUE : une page vide. Une page faite seulement de lignes déjà là (un
  // serveur plus ancien ignore `before`) arrête la suite sans rien dire.
  const [endConfirmed, setEndConfirmed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [empty, setEmpty] = useState<boolean | null>(null);
  // Chaque demande porte un numéro : une réponse arrivée après une autre demande est ignorée.
  const requestRef = useRef(0);
  const busyRef = useRef(false);
  const stateRef = useRef({ entries, ended, status, query });
  stateRef.current = { entries, ended, status, query };
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    []
  );

  /** Première page du mode en cours (tout l'historique, ou la recherche). */
  const load = useCallback(async (q: string | null = stateRef.current.query) => {
    const request = ++requestRef.current;
    busyRef.current = true;
    // Les lignes déjà là restent pendant une relecture du même mode (retour sur Spotter, tirer pour actualiser).
    setStatus("loading");
    try {
      const page = await getHistoryPage({ q });
      if (request !== requestRef.current) return;
      const previous = stateRef.current;
      if (previous.query === q && previous.entries.length > 0 && page.length > 0) {
        // Relecture du même mode (retour sur Spotter après avoir rouvert une pièce, tirer pour
        // actualiser) : les nouvelles recherches en tête, la suite déjà chargée gardée — la
        // personne ne perd pas sa place dans la liste.
        const fresh = new Set(page.map((entry) => entry.searchId));
        setEntries([...page, ...previous.entries.filter((entry) => !fresh.has(entry.searchId))]);
      } else {
        setEntries(page);
        setEnded(false);
        setEndConfirmed(false);
      }
      setStatus("idle");
      if (q === null) {
        setLoaded(true);
        setEmpty(page.length === 0);
      } else if (previous.query !== q || previous.entries.length === 0) {
        // VoiceOver : la liste change sans rien dire sinon.
        if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(page.length === 0 ? t.retrouverPieces.historyNoMatch(q) : t.retrouverPieces.historyResultsShown);
      }
    } catch (error) {
      if (request !== requestRef.current) return;
      if (error instanceof HistorySearchUnavailableError) {
        setEntries([]);
        setStatus("unavailable");
        return;
      }
      // Relecture en échec avec des lignes déjà affichées : on les garde, sans message (comme avant).
      setStatus(stateRef.current.entries.length > 0 && stateRef.current.query === q ? "idle" : "failed");
    } finally {
      if (request === requestRef.current) busyRef.current = false;
    }
  }, []);

  /** La page suivante (bas de la liste). Une seule demande à la fois ; rien
   * après la fin, après un échec (« Réessayer ») ni sans curseur. */
  const loadMore = useCallback(async () => {
    const current = stateRef.current;
    const before = historyCursor(current.entries);
    if (busyRef.current || current.ended || current.status !== "idle" || before === null) return;
    const request = ++requestRef.current;
    busyRef.current = true;
    setStatus("more");
    try {
      const page = await getHistoryPage({ before, q: current.query });
      if (request !== requestRef.current) return;
      const merged = mergeHistoryPage(stateRef.current.entries, page);
      setEntries(merged.entries);
      // Page vide : la fin de l'historique. Rien de nouveau sans page vide : un
      // serveur plus ancien ignore `before` — la suite s'arrête, sans « Fin ».
      if (page.length === 0) {
        setEnded(true);
        setEndConfirmed(true);
      } else if (merged.added === 0) setEnded(true);
      setStatus("idle");
    } catch (error) {
      if (request !== requestRef.current) return;
      setStatus(error instanceof HistorySearchUnavailableError ? "unavailable" : "moreFailed");
    } finally {
      if (request === requestRef.current) busyRef.current = false;
    }
  }, []);

  /** « Réessayer » : la première page si elle a échoué, sinon la suite. */
  const retry = useCallback(() => {
    if (stateRef.current.status === "moreFailed") {
      setStatus("idle");
      stateRef.current = { ...stateRef.current, status: "idle" };
      void loadMore();
    } else void load();
  }, [load, loadMore]);

  /** Le champ de recherche : la liste change 350 ms après la dernière frappe,
   * dès 2 caractères ; effacé, tout l'historique revient. */
  const search = useCallback(
    (next: string | null) => {
      if (next === stateRef.current.query) return;
      setQuery(next);
      setEntries([]);
      setEnded(false);
      setEndConfirmed(false);
      setStatus("loading");
      stateRef.current = { ...stateRef.current, query: next, entries: [], ended: false, status: "loading" };
      void load(next);
    },
    [load]
  );

  const onChangeText = useCallback(
    (value: string) => {
      setText(value);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      const next = normalizeHistoryQuery(value);
      debounceRef.current = setTimeout(() => search(next), HISTORY_SEARCH_DELAY_MS);
    },
    [search]
  );

  /** La croix du champ : tout l'historique revient tout de suite. */
  const clear = useCallback(() => {
    setText("");
    if (debounceRef.current) clearTimeout(debounceRef.current);
    search(null);
  }, [search]);

  // Stables : l'accueil relit l'historique à chaque retour sur Spotter (useFocusEffect), une seule fois.
  const reload = useCallback(() => load(), [load]);
  // Build 11 (erreurs, point 14) : retour dans l'app après un long moment, ou connexion revenue : relu sans bruit (une
  // relecture ratée garde les lignes affichées).
  useResumeRefresh(() => void load());
  const more = useCallback(() => void loadMore(), [loadMore]);

  // Effacer l'historique (lot « effacer l'historique ») : la case disparaît
  // tout de suite (`hidden`, ou tout pendant `clearing`) et revient à sa place
  // si le serveur échoue ; rien n'est retiré pour de bon avant sa réponse.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [clearing, setClearing] = useState(false);

  /** Une recherche (après la feuille de confirmation). */
  const remove = useCallback(
    async (searchId: string): Promise<EraseResult> => {
      setHidden((previous) => new Set(previous).add(searchId));
      const result = await deleteSearch(searchId);
      setHidden((previous) => {
        const next = new Set(previous);
        next.delete(searchId);
        return next;
      });
      if (result !== "done") return result;
      const remaining = stateRef.current.entries.filter((entry) => entry.searchId !== searchId && !erasedLocally(entry.searchId));
      setEntries(remaining);
      stateRef.current = { ...stateRef.current, entries: remaining };
      // Plus aucune case affichée : relue (gratuit), pour l'accueil vide ou la suite de l'historique.
      if (remaining.length === 0) void load();
      return result;
    },
    [load]
  );

  /** Tout l'historique, même pendant une recherche dans l'historique (après la feuille de confirmation). */
  const clearAll = useCallback(async (): Promise<EraseResult> => {
    // Une relecture partie avant l'effacement ne remettra pas les cases.
    requestRef.current += 1;
    busyRef.current = false;
    setClearing(true);
    const result = await deleteAllSearches();
    if (result !== "done") {
      setClearing(false);
      void load();
      return result;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setText("");
    setQuery(null);
    // La fin vue est oubliée par la relecture ci-dessous (liste vide : nouveau départ).
    setEntries([]);
    setEmpty(true);
    stateRef.current = { ...stateRef.current, query: null, entries: [] };
    setClearing(false);
    void load(null);
    return result;
  }, [load]);

  return {
    text,
    onChangeText,
    clear,
    query,
    entries: visibleHistory(entries, hidden, clearing),
    status,
    ended,
    endConfirmed,
    loaded,
    empty: empty === true,
    reload,
    loadMore: more,
    retry,
    remove,
    clearAll,
  };
}
