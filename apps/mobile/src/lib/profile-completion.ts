// « Compléter votre profil » (croquis 34 « Profil : onglets et premier jour », validé par le fondateur le 16 décembre
// 2026) : pour un nouveau membre, une ligne discrète au-dessus des onglets du profil — sa photo, puis sa bio,
// « 1 sur 2 » — que la croix range pour de bon, et qui part d'elle-même une fois le profil complet.
// Le choix « ne plus montrer » est gardé sur le téléphone seulement, par compte (AsyncStorage, passé en paramètre).
// Logique pure, testée : aucune importation de React Native. Imports relatifs : fichier lu par vitest.

/** Un compte de moins de 30 jours : la ligne est un accueil, pas un rappel pour les membres de longue date. */
export const NEW_MEMBER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ProfileCompletionStep = "photo" | "bio";

/** Les deux étapes, dans l'ordre du croquis : la photo d'abord, puis la bio. */
export const PROFILE_COMPLETION_STEPS: readonly ProfileCompletionStep[] = ["photo", "bio"];

export interface ProfileCompletion {
  /** L'étape proposée maintenant (la première qui manque). */
  next: ProfileCompletionStep;
  /** Son numéro (« 1 sur 2 ») : les étapes déjà faites, plus un. */
  step: number;
  total: number;
}

/** Ce que la ligne propose pour ce profil, ou null (pas un nouveau membre, ou rien ne manque). `now` : l'heure. */
export function profileCompletion(
  profile: { avatarUrl: string | null; bio: string | null; createdAt: string } | null | undefined,
  now: number
): ProfileCompletion | null {
  if (!profile) return null;
  const created = Date.parse(profile.createdAt);
  if (!Number.isFinite(created) || now - created > NEW_MEMBER_DAYS * DAY_MS) return null;
  const done: Record<ProfileCompletionStep, boolean> = { photo: Boolean(profile.avatarUrl), bio: Boolean(profile.bio?.trim()) };
  const next = PROFILE_COMPLETION_STEPS.find((step) => !done[step]);
  if (!next) return null;
  const finished = PROFILE_COMPLETION_STEPS.filter((step) => done[step]).length;
  return { next, step: finished + 1, total: PROFILE_COMPLETION_STEPS.length };
}

/** Ce qu'il faut du stockage (AsyncStorage dans l'app). */
export interface CompletionStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** La marque « ne plus montrer », par compte. */
export function profileCompletionKey(userId: string): string {
  return `spotto.profil-a-completer.${userId}`;
}

/** La ligne a-t-elle été rangée par ce compte ? Lecture impossible : oui (rien ne revient sans fin). */
export async function profileCompletionDismissed(store: CompletionStore, userId: string): Promise<boolean> {
  try {
    return (await store.getItem(profileCompletionKey(userId))) !== null;
  } catch {
    return true;
  }
}

/** La croix : la ligne ne revient plus pour ce compte, sur ce téléphone. Écriture impossible : rien de plus. */
export async function dismissProfileCompletion(store: CompletionStore, userId: string): Promise<void> {
  try {
    await store.setItem(profileCompletionKey(userId), "1");
  } catch {
    // La ligne est déjà partie de l'écran ; elle pourra revenir à la prochaine ouverture.
  }
}
