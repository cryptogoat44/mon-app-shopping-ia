import { useState } from "react";
import { Linking, Text } from "react-native";
import { t } from "@/i18n";
import { ConnectingScreen } from "@/components/connecting";
import { Button } from "@/components/button";
import { LARGE_TITLE_MAX_SCALE } from "@/components/screen-header";
import { color, font, lineHeight, serifDisplayLetterSpacing, serifFont, serifLineHeight, space } from "@/theme/tokens";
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
    <ConnectingScreen
      actions={storeUrl ? <Button fullWidth label={t.appUpdate.openStore} onPress={() => Linking.openURL(storeUrl).catch(() => setOpenFailed(true))} /> : undefined}
    >
      <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={LARGE_TITLE_MAX_SCALE}>
        {t.appUpdate.title}
      </Text>
      <Text style={styles.body}>{t.appUpdate.body}</Text>
      {!storeUrl || openFailed ? (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {t.appUpdate.searchStore}
        </Text>
      ) : null}
    </ConnectingScreen>
  );
}

const styles = themedStyles(() => ({
  title: { fontFamily: serifFont, fontWeight: "500", fontSize: font.display, lineHeight: serifLineHeight.display, letterSpacing: serifDisplayLetterSpacing, color: color.encre },
  body: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.secondary },
}));
