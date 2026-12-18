// Effacer l'historique de ses recherches (lot « effacer l'historique »,
// migration facultative 0059 côté serveur). Trois appels, chacun avec la
// session du membre (authorizedFetch), aucun appel payant :
//  - le statut (GET /api/searches/erase-status) : tant qu'il n'a pas dit
//    « disponible », AUCUN bouton d'effacement n'est montré (serveur sans
//    0059, serveur plus ancien qui répond 400, hors ligne : tout reste caché) ;
//  - une recherche (DELETE /api/searches/:id) ;
//  - tout l'historique (DELETE /api/searches, corps { scope: "all" }).
// Aucune file d'attente : hors ligne, l'effacement échoue et la case revient.
// Les recherches effacées pendant cette visite sont retenues en mémoire
// (jamais sur l'appareil) : une relecture de l'historique partie avant
// l'effacement ne peut pas les faire réapparaître.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { EraseAllSearchesRequest, HistoryEraseStatus } from "@monapp/shared-types";
import { ApiError, authorizedFetch } from "./api";
import { useAuth } from "./auth-context";
import { t } from "../i18n";

/** Lit la réponse du statut : seul un `true` explicite montre les boutons. */
export function readHistoryEraseStatus(body: unknown): HistoryEraseStatus {
  return { available: typeof body === "object" && body !== null && (body as { available?: unknown }).available === true };
}

/** GET /api/searches/erase-status. Serveur sans 0059 ou plus ancien (4xx) :
 * indisponible ; panne ou hors ligne : une erreur (redemandé plus tard). */
export async function fetchHistoryEraseStatus(): Promise<HistoryEraseStatus> {
  try {
    const response = await authorizedFetch("/api/searches/erase-status");
    return readHistoryEraseStatus(await response.json().catch(() => null));
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) return { available: false };
    throw error;
  }
}

// Statut lu une fois par compte et par session (comme les pages look).
let cached: { userId: string; available: boolean } | null = null;
let pending: { userId: string; promise: Promise<boolean> } | null = null;

function ensureStatus(userId: string): Promise<boolean> {
  if (cached?.userId === userId) return Promise.resolve(cached.available);
  if (pending?.userId === userId) return pending.promise;
  const promise = fetchHistoryEraseStatus().then(
    (status) => {
      cached = { userId, available: status.available };
      pending = null;
      return status.available;
    },
    (error: unknown) => {
      pending = null;
      throw error;
    }
  );
  pending = { userId, promise };
  return promise;
}

/** L'effacement est-il proposé au compte connecté ? false tant que ce n'est pas sûr. */
export function useHistoryEraseAvailable(): boolean {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [available, setAvailable] = useState(() => Boolean(userId && cached?.userId === userId && cached.available));
  useEffect(() => {
    if (!userId) {
      setAvailable(false);
      return;
    }
    let active = true;
    ensureStatus(userId).then(
      (value) => active && setAvailable(value),
      () => active && setAvailable(false)
    );
    return () => {
      active = false;
    };
  }, [userId]);
  return available;
}

/** Tests seulement : oublie le statut et les recherches effacées. */
export function resetHistoryEraseForTests(): void {
  cached = null;
  pending = null;
  erasedThisVisit.clear();
  erasedShown = new Set();
}

// ---- Les recherches effacées pendant cette visite (mémoire seulement) ----

const erasedThisVisit = new Set<string>();
// Lot 7 (fluidité, audit du 18 décembre 2026) : une copie, nouvelle à chaque effacement, que les écrans suivent
// (useErasedThisVisit). Le compilateur React garde la liste affichée tant que ses entrées ne changent pas : une recherche
// effacée ailleurs (« Supprimer cette recherche », sur le résultat) doit en faire partie pour qu'elle disparaisse.
let erasedShown: ReadonlySet<string> = new Set();
const erasedListeners = new Set<() => void>();

function erasedSnapshot(): ReadonlySet<string> {
  return erasedShown;
}

function subscribeErased(listener: () => void): () => void {
  erasedListeners.add(listener);
  return () => {
    erasedListeners.delete(listener);
  };
}

/** Les recherches effacées pendant cette visite, pour un écran : il se redessine à chaque nouvel effacement. */
export function useErasedThisVisit(): ReadonlySet<string> {
  return useSyncExternalStore(subscribeErased, erasedSnapshot, erasedSnapshot);
}

/** Effacée pendant cette visite (aucune relecture ne la remontre). */
export function erasedLocally(searchId: string): boolean {
  return erasedThisVisit.has(searchId);
}

/** Issue d'un effacement : `running` (409) : la recherche est en cours ; `failed` : rien n'est effacé (hors ligne, panne). */
export type EraseResult = "done" | "running" | "failed";

/** DELETE /api/searches/:id. 204 aussi pour une recherche déjà effacée ou inconnue. */
export async function deleteSearch(searchId: string): Promise<EraseResult> {
  try {
    await authorizedFetch(`/api/searches/${encodeURIComponent(searchId)}`, { method: "DELETE" });
  } catch (error) {
    return error instanceof ApiError && error.status === 409 ? "running" : "failed";
  }
  erasedThisVisit.add(searchId);
  erasedShown = new Set(erasedThisVisit);
  for (const listener of erasedListeners) listener();
  return "done";
}

/** DELETE /api/searches avec le corps obligatoire { scope: "all" }. */
export async function deleteAllSearches(): Promise<EraseResult> {
  const body: EraseAllSearchesRequest = { scope: "all" };
  try {
    await authorizedFetch("/api/searches", { method: "DELETE", body: JSON.stringify(body) });
  } catch {
    return "failed";
  }
  return "done";
}

// ---- L'historique affiché pendant un effacement (règles pures) ----

/** Les cases visibles : sans celles qu'on est en train d'effacer (ou déjà
 * effacées pendant cette visite) ; aucune pendant « tout effacer ». Si le
 * serveur échoue, il suffit de retirer l'identifiant de `hidden` (ou de
 * couper `clearing`) : la case revient à sa place, sans rien relire. */
export function visibleHistory<T extends { searchId: string }>(
  entries: readonly T[],
  hidden: ReadonlySet<string>,
  clearing: boolean,
  erased: ReadonlySet<string> = erasedThisVisit
): T[] {
  if (clearing) return [];
  return entries.filter((entry) => !hidden.has(entry.searchId) && !erased.has(entry.searchId));
}

// ---- Les textes de la feuille et du message (règles pures) ----

export type HistoryEraseScope = "one" | "all";

/** Le message montré après un effacement (toast, lu par VoiceOver). */
export function eraseMessage(scope: HistoryEraseScope, result: EraseResult): string {
  if (result === "done") return scope === "one" ? t.retrouverPieces.eraseDoneOne : t.retrouverPieces.eraseDoneAll;
  return result === "running" ? t.retrouverPieces.eraseRunning : t.retrouverPieces.eraseFailed;
}

/** Les deux phrases de la feuille (plus une, pendant une recherche dans l'historique, pour « tout »).
 * Build 7, lot « garder » : `keptMedia` (des vidéos ou photos sont gardées sur ce téléphone, « Mes
 * vidéos ») ajoute la phrase qui dit qu'elles partent aussi — jamais quand rien n'est gardé.
 * Build 9, lot « traces » (branché) : la phrase dit que « Mes vidéos » (liens et moments spottés) part. */
export function eraseSheetText(scope: HistoryEraseScope, searching: boolean, keptMedia = false): { title: string; body: string } {
  const kept = t.retrouverPieces.library.traces;
  if (scope === "one") return { title: t.retrouverPieces.eraseOneTitle, body: keptMedia ? `${t.retrouverPieces.eraseOneBody} ${kept.eraseOneKept}` : t.retrouverPieces.eraseOneBody };
  const body = searching ? `${t.retrouverPieces.eraseAllBody} ${t.retrouverPieces.eraseAllWhileSearching}` : t.retrouverPieces.eraseAllBody;
  return { title: t.retrouverPieces.eraseAllTitle, body: keptMedia ? `${body} ${kept.eraseAllKept}` : body };
}

/** L'alerte centrée de l'iPhone (build 11, troisième vague : croquis 18 « Supprimer, alerte au centre », validé par
 * le fondateur le 15 décembre 2026) : le titre de la feuille et UNE phrase courte, au lieu des deux de la feuille.
 * Charte d'homogénéité (R3, 16 décembre 2026) : la même alerte sur le site et Android (lib/confirm.ts) ; pour « tout »,
 * la phrase se réduit à ce qui reste (« Vos Envies et votre Vault restent. »), le titre disant déjà ce qui part.
 * S'ajoutent seulement, quand c'est vrai, ce qu'on ne doit pas découvrir après coup : « tout » pendant une recherche
 * dans l'historique efface tout, et ce qui part aussi de « Mes vidéos et photos » sur ce téléphone. Le bouton rouge
 * reprend le verbe du titre : « Supprimer » (une recherche), « Effacer » (tout). */
export function eraseAlertText(scope: HistoryEraseScope, searching: boolean, keptMedia = false): { title: string; message: string; confirm: string } {
  const kept = t.retrouverPieces.library.traces;
  if (scope === "one") {
    return {
      title: t.retrouverPieces.eraseOneTitle,
      message: keptMedia ? `${t.retrouverPieces.eraseOneAlertBody} ${kept.eraseOneKept}` : t.retrouverPieces.eraseOneAlertBody,
      confirm: t.retrouverPieces.eraseOneConfirm,
    };
  }
  const message = [t.retrouverPieces.eraseAllAlertBody, searching ? t.retrouverPieces.eraseAllWhileSearching : null, keptMedia ? kept.eraseAllKept : null].filter(Boolean).join(" ");
  return { title: t.retrouverPieces.eraseAllTitle, message, confirm: t.retrouverPieces.eraseConfirm };
}
