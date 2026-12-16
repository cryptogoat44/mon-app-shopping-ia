import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { t } from "@/i18n";
import { confirmDestructive } from "@/lib/confirm";
import { ConnectingNotice, ConnectingScreen } from "@/components/connecting";
import { Button } from "@/components/button";
import { space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Affiché quand la personne est connectée mais que son profil n'a pas pu
// être chargé (serveur qui se réveille, réseau coupé...). Remplace l'ancien
// comportement qui l'envoyait à tort vers "Dernière étape" (audit Lot Q,
// ROB-01). Tant que les relances automatiques tournent, on patiente : le
// premier essai a échoué ou n'a pas répondu, le serveur se réveille
// probablement ; une fois épuisées, on propose de réessayer ou de se
// déconnecter.
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… ») :
// « Réessayer » est le bouton plein commun, « Se déconnecter » le texte seul (R9) ; se déconnecter pose d'abord
// l'alerte au centre, la même que dans Réglages (R3).
export default function ConnexionScreen() {
  const { profileStatus, retryProfile, signOut } = useAuth();
  const failed = profileStatus === "failed";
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
    <ConnectingScreen>
      <ConnectingNotice state={failed ? "failed" : "waking"} />

      {failed ? <Button fullWidth label={t.connection.retry} onPress={retryProfile} style={styles.retry} /> : null}

      <Button variant="tertiary" label={t.connection.signOut} onPress={askSignOut} loading={signingOut} style={styles.signOut} />
    </ConnectingScreen>
  );
}

const styles = themedStyles(() => ({
  retry: { marginTop: space.xl },
  signOut: { alignSelf: "center", marginTop: space.md },
}));
