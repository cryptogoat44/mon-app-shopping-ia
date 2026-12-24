import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { connectivity } from "@/lib/connectivity";
import { useForegroundReturn } from "@/lib/use-foreground-return";
import { useWindowDimensions } from "react-native";
import { buttonLabelMaxScale, contentWidth } from "@/lib/text-fit";
import { t } from "@/i18n";
import { confirmDestructive } from "@/lib/confirm";
import { ConnectingNotice, ConnectingScreen } from "@/components/connecting";
import { Button } from "@/components/button";

// Affiché quand la personne est connectée mais que son profil n'a pas pu
// être chargé (serveur qui se réveille, réseau coupé...). Remplace l'ancien
// comportement qui l'envoyait à tort vers "Dernière étape" (audit Lot Q,
// ROB-01). Tant que les relances automatiques tournent, on patiente : le
// premier essai a échoué ou n'a pas répondu, le serveur se réveille
// probablement ; une fois épuisées, on propose de réessayer ou de se
// déconnecter.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// « Réessayer » est le bouton plein commun, « Se déconnecter » le texte seul, en rouge (R9 ; version 6) ; se déconnecter pose d'abord
// l'alerte au centre, la même que dans Réglages (R3).
// Build 11 (erreurs, point 12 ; croquis 35) : en mode avion au lancement, « Pas de connexion internet » et
// « Réessayer » tout de suite (plus une minute de « Spotto se réveille… ») ; l'écran réessaie seul quand le réseau
// revient (lib/connectivity.ts) et au retour dans l'app.
export default function ConnexionScreen() {
  const { width } = useWindowDimensions();
  const { profileStatus, profileOffline, retryProfile, signOut } = useAuth();
  const failed = profileStatus === "failed";
  const offline = profileOffline;
  useEffect(() => connectivity.onRecovered(retryProfile), [retryProfile]);
  useForegroundReturn(() => {
    if (failed) retryProfile();
  });
  // Se déconnecter peut prendre quelques secondes (l'appareil est oublié pour les notifications) : un seul départ.
  const [signingOut, setSigningOut] = useState(false);

  function askSignOut() {
    confirmDestructive({
      title: t.settings.signOutConfirm,
      confirmLabel: t.connection.signOut,
      onConfirm: () => {
        setSigningOut(true);
        void signOut().finally(() => setSigningOut(false));
      },
    });
  }

  return (
    <ConnectingScreen
      actions={
        <>
          {failed || offline ? <Button fullWidth label={t.connection.retry} onPress={retryProfile} /> : null}
          <Button fullWidth variant="destructive" label={t.connection.signOut} onPress={askSignOut} loading={signingOut} maxFontSizeMultiplier={buttonLabelMaxScale(t.connection.signOut, contentWidth(width), "text")} />
        </>
      }
    >
      <ConnectingNotice state={offline ? "offline" : failed ? "failed" : "waking"} />
    </ConnectingScreen>
  );
}
