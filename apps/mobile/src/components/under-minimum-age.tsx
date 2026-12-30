import { Text } from "react-native";
import { t } from "@/i18n";
import { ContactEntry } from "@/components/contact-entry";
import { ConnectingScreen, PageMessage } from "@/components/connecting";
import { CONTACT_EMAIL } from "@/lib/contact";
import { useCountryRules } from "@/lib/use-app-country";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// Lot « États-Unis » (30 décembre 2026) : le compte Apple indique un âge sous l'âge minimum du pays. L'explication remplace
// toute l'app, sans compte créé et sans autre issue que de nous écrire. Même écran que « Mettez à jour » (update-required.tsx).
export function UnderMinimumAgeScreen() {
  const { minimumAge } = useCountryRules();
  return (
    <ConnectingScreen actions={CONTACT_EMAIL ? <ContactEntry asLine email={CONTACT_EMAIL} textStyle={styles.body} /> : undefined}>
      <PageMessage title={t.underAge.title(String(minimumAge))} body={t.underAge.body}>
        <Text style={styles.body}>{t.underAge.wrongAge}</Text>
        <Text style={styles.body}>{t.underAge.account}</Text>
      </PageMessage>
    </ConnectingScreen>
  );
}

const styles = themedStyles(() => ({
  body: { fontSize: font.secondary, color: color.acier, marginTop: space.sm, lineHeight: lineHeight.secondary },
}));
