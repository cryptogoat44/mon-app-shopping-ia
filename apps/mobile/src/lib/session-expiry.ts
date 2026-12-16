// Session finie en cours de route (build 11, erreurs, approfondir/erreurs.md points 4 et 5). Avant : un 401 n'était
// traité qu'au chargement du profil au démarrage ; ailleurs, chaque action échouait avec « Jeton d'authentification
// invalide ou expiré. » jusqu'à la fin de l'heure du jeton, puis le membre tombait sur l'accueil sans un mot, et une
// feuille ouverte perdait ce qu'il avait écrit. Désormais :
// - un 401 de notre serveur (authorizedFetch) demande UNE fois à Supabase si la session est encore valable
//   (lib/session-check.ts : une coupure passagère ne déconnecte jamais, incident du 7 octobre) ; confirmé, la session
//   se ferme sur cet appareil (lib/auth-context.tsx, qui s'est inscrit ici) : tout l'espace connecté, feuilles
//   comprises, se ferme avec elle — rien ne reste ouvert sur une session morte ;
// - une session finie sans que le membre l'ait choisi (refusée, fermée ailleurs, mot de passe changé) ouvre la
//   connexion, et non l'accueil, avec une ligne « Votre session a pris fin. Reconnectez-vous. » et l'e-mail déjà
//   rempli (lib/remembered-email.ts, en mémoire seulement).
// Sans React Native : importé par lib/api.ts (tests/session-expiry.test.ts).
import { rememberEmail } from "./remembered-email";
import { sessionRejectedBySupabase } from "./session-check";

type Handler = () => Promise<void> | void;

let handler: Handler | null = null;
let checking: Promise<boolean> | null = null;
let reporting = false;
let endedNotice = false;
let ask: () => Promise<boolean> = sessionRejectedBySupabase;

/** La fermeture de la session, fournie par lib/auth-context.tsx ; la fonction rendue la retire. */
export function onSessionRejected(next: Handler): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

/** Supabase confirme-t-il le refus ? Une seule question à la fois, partagée par tous ceux qui la posent. */
export function confirmSessionRejected(): Promise<boolean> {
  checking ??= ask().finally(() => {
    checking = null;
  });
  return checking;
}

/** Un 401 de notre serveur : la question part (une fois), et la session se ferme si Supabase confirme. Rien sans
 * session à fermer (tests, démarrage avant l'inscription d'auth-context). */
export function reportUnauthorized(): void {
  if (!handler || reporting) return;
  reporting = true;
  void confirmSessionRejected()
    .then(async (rejected) => {
      if (rejected) await handler?.();
    })
    .catch(() => {})
    .finally(() => {
      reporting = false;
    });
}

/** La session vient de finir sans que le membre l'ait choisi : la connexion le dira, avec son e-mail. */
export function noteSessionEnded(email: string | null | undefined): void {
  endedNotice = true;
  if (email) rememberEmail(email);
}

/** Une fin de session à expliquer attend l'écran de connexion. */
export function sessionEndedNoticePending(): boolean {
  return endedNotice;
}

/** Lu une fois par l'écran de connexion : la ligne s'affiche, puis plus rien n'attend. */
export function takeSessionEndedNotice(): boolean {
  const pending = endedNotice;
  endedNotice = false;
  return pending;
}

/** Tests uniquement : la question posée à Supabase, et l'état remis à zéro. */
export function __setSessionCheck(next: (() => Promise<boolean>) | null): void {
  ask = next ?? sessionRejectedBySupabase;
  checking = null;
  reporting = false;
  endedNotice = false;
  handler = null;
}
