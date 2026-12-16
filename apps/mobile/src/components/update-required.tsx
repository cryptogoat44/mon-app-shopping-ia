import { useState } from "react";
import { Linking, Text } from "react-native";
import { t } from "@/i18n";
import { ConnectingScreen } from "@/components/connecting";
import { Button } from "@/components/button";
import { color, font, lineHeight, serifFont, serifLineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Lot « app iPhone prête » (chantier 4, point 11) : ce build est sous le
// minimum réglé sur le serveur. L'écran remplace toute l'app : rien d'autre
// n'est possible avant la mise à jour. Le bouton ouvre la fiche de Spotto sur
// l'App Store quand le serveur en donne l'adresse ; sinon, la marche à suivre.
// Charte d'homogénéité (R9, 16 décembre 2026) : le bouton plein commun. Si l'App Store ne s'ouvre pas, la marche à
// suivre s'affiche aussi (avant, rien ne se passait).
export function UpdateRequiredScreen({ storeUrl }: { storeUrl: string | null }) {
  const [openFailed, setOpenFailed] = useState(false);
  return (
    <ConnectingScreen>
      <Text style={styles.title} accessibilityRole="header">
        {t.appUpdate.title}
      </Text>
      <Text style={styles.body}>{t.appUpdate.body}</Text>
      {storeUrl ? <Button fullWidth label={t.appUpdate.openStore} onPress={() => Linking.openURL(storeUrl).catch(() => setOpenFailed(true))} style={styles.cta} /> : null}
      {!storeUrl || openFailed ? (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t.appUpdate.searchStore}
        </Text>
      ) : null}
    </ConnectingScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.title, color: color.encre, lineHeight: serifLineHeight.title },
  body: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.secondary },
  cta: { marginTop: space.xl },
}));
