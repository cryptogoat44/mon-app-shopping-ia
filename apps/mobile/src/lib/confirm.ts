import { Alert, Platform } from "react-native";
import { t } from "../i18n";

// Confirmer une action qui détruit ou qu'on ne peut pas défaire (charte d'homogénéité, règle R3 ; croquis 18
// « Supprimer, alerte au centre », validé par le fondateur le 15 décembre 2026 : « des menus natifs d'iOS et des
// alertes au centre » ; décision du 16 décembre : « une application homogène, élégante… »). Supprimer, retirer,
// bloquer, se déconnecter, effacer l'historique, quitter : TOUJOURS cette question, jamais une feuille.
// - iPhone et Android : l'alerte centrée du téléphone (Alert.alert) : la question courte en titre, au plus une ligne,
//   « Annuler » (en gras sur iPhone) et le verbe de l'action, en rouge. Seul ce bouton agit.
// - Site (Alert.alert n'y fait rien) : la même question dans une petite boîte au centre de la page
//   (components/confirm-dialog.tsx, posée une fois à la racine de l'app) ; sans elle (cas qui ne devrait pas arriver),
//   la boîte du navigateur.
// Les mots (glossaire, R30) : titre « Verbe objet ? », bouton rouge = ce verbe (Supprimer, Retirer, Bloquer, Effacer,
// Se déconnecter), jamais « Confirmer ». Imports relatifs : fichier lu par vitest.

export interface DestructiveConfirm {
  /** La question, courte : « Supprimer cette collection ? ». */
  title: string;
  /** Au plus une ligne courte (ce qui part, ce qui reste). */
  message?: string;
  /** Le verbe de l'action (« Supprimer »), le bouton rouge. */
  confirmLabel: string;
  onConfirm: () => void;
  /** « Annuler », ou l'alerte fermée sans choix (Android, Échap sur le site). */
  onCancel?: () => void;
}

type WebConfirmListener = (request: DestructiveConfirm) => void;
let webListener: WebConfirmListener | null = null;

/** La boîte du site s'inscrit ici (components/confirm-dialog.tsx). Rend la fonction qui la désinscrit. */
export function setWebConfirmListener(listener: WebConfirmListener): () => void {
  webListener = listener;
  return () => {
    if (webListener === listener) webListener = null;
  };
}

/** Pose la question. Rien n'est détruit avant que la personne ne touche le bouton rouge (`onConfirm`). */
export function confirmDestructive(request: DestructiveConfirm): void {
  if (Platform.OS !== "web") {
    Alert.alert(
      request.title,
      request.message,
      [
        { text: t.common.cancel, style: "cancel", onPress: request.onCancel },
        { text: request.confirmLabel, style: "destructive", onPress: request.onConfirm },
      ],
      // Android : toucher à côté ferme l'alerte, comme « Annuler ».
      { cancelable: true, onDismiss: request.onCancel },
    );
    return;
  }
  if (webListener) {
    webListener(request);
    return;
  }
  const question = request.message ? `${request.title}\n\n${request.message}` : request.title;
  const confirmed = typeof globalThis.confirm === "function" && globalThis.confirm(question);
  if (confirmed) request.onConfirm();
  else request.onCancel?.();
}
