// Réglages (lot « lecteur intégré », app iPhone) : l'accord donné avant de
// lire une vidéo dans le lecteur officiel de TikTok ou d'Instagram, qui peut
// déposer ses propres traceurs, se retire ici (contre-expertise n° 5). Rien ne
// s'affiche sur le site, ni tant que le lecteur est coupé. Sans accord : rien
// non plus avec l'écran d'accord d'avant ; avec le bouton Lecture qui vaut
// accord (retours du build 3), le titre et la règle, sans bouton.
// Version 6 : une ligne ; à droite l'état de l'accord, et « Retirer mon accord » dans son menu tant qu'il est donné. La
// règle complète est dans « En savoir plus » du bloc ; juste après un retrait, elle s'écrit aussi sous la ligne.
import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { t } from "@/i18n";
import { isPlayerAvailable, readPlayerConsent, withdrawPlayerConsent } from "@/lib/player-access";
import { PLAYER_CONSENT_BY_PLAY_BUTTON, PLAYER_CONSENT_GATE } from "@/lib/spot-flags";
import { SettingsRow } from "@/components/settings-rows";

export function PlayerConsentSetting() {
  // « loading » : rien tant que l'accord n'est pas lu (pas de phrase « sans accord » qui clignote).
  const [state, setState] = useState<"loading" | "none" | "given" | "withdrawn">("loading");
  useFocusEffect(
    useCallback(() => {
      if (!isPlayerAvailable()) return;
      void readPlayerConsent().then((consent) => setState((current) => (consent.tiktok || consent.instagram ? "given" : current === "withdrawn" ? current : "none")));
    }, [])
  );

  async function withdraw() {
    await withdrawPlayerConsent();
    setState("withdrawn");
  }

  // Le bouton Lecture vaut accord : la phrase sous le lecteur renvoie ici (« Modifiable dans Réglages »),
  // la section s'affiche donc aussi sans accord, avec la règle seulement.
  const playIsConsent = PLAYER_CONSENT_GATE && PLAYER_CONSENT_BY_PLAY_BUTTON;
  if (!isPlayerAvailable() || state === "loading" || (state === "none" && !playIsConsent)) return null;
  const body =
    state === "given" ? t.player.settings.on : state === "none" ? t.player.settings.none : PLAYER_CONSENT_BY_PLAY_BUTTON ? t.player.settings.withdrawnPlay : t.player.settings.withdrawn;
  if (state === "given") {
    return (
      <SettingsRow
        title={t.player.settings.title}
        detail={body}
        value={t.player.settings.given}
        menu={{ label: t.player.settings.title, title: t.player.settings.title, actions: [{ key: "withdraw", label: t.player.settings.withdraw, destructive: true, onPress: () => void withdraw() }] }}
      />
    );
  }
  const gone = state === "withdrawn";
  return <SettingsRow title={t.player.settings.title} detail={body} value={gone ? t.player.settings.gone : t.player.settings.notYet} footnote={gone ? body : undefined} />;
}
