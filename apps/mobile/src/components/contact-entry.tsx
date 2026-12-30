import { useState } from "react";
import { Platform, Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { getActiveLocale, t } from "@/i18n";
import { currentAppBuild } from "@/lib/app-update";
import { CONTACT_SUBJECT, contactMailto } from "@/lib/contact";
import { contactBody } from "@/lib/contact-details";
import { lastShownError, recentScreens } from "@/lib/contact-trail";
import { deviceLabel } from "@/lib/device-label";
import { ActionLine, ActionLines } from "@/components/action-line";
import { ErrorMessage } from "@/components/error-message";

/** Le bas de l'e-mail, que le membre lit et peut effacer. Jamais une raison de ne pas ouvrir la messagerie. */
function currentBody(): string {
  try {
    return contactBody(
      {
        version: Constants.expoConfig?.version ?? null,
        build: currentAppBuild(),
        device: deviceLabel(),
        web: Platform.OS === "web",
        screens: recentScreens(),
        error: lastShownError(),
      },
      getActiveLocale()
    );
  } catch {
    return "";
  }
}

/** « Nous contacter » (Réglages, page « Aide et contact »). Le lien ouvre la
 * messagerie : sur iPhone, l'app de messagerie ; sur le site, comme un lien
 * « mailto: » ordinaire, dans le même onglet. Aucun événement de
 * statistiques. Les écrans ne l'affichent qu'avec une adresse réelle
 * (CONTACT_EMAIL, lib/contact.ts) ; styles fournis par l'écran, dans son
 * thème. Retour du fondateur du 15 décembre 2026 : l'adresse n'est plus
 * écrite sous « Nous contacter », une seule ligne reste. Elle sert seulement
 * au lien (Apple demande un moyen simple de nous joindre : le lien reste, rien
 * d'autre ne change). */
export function ContactEntry({
  email,
  style,
  rowStyle,
  linkStyle,
  textStyle,
  asLine = false,
}: {
  email: string;
  style?: StyleProp<ViewStyle>;
  /** La ligne touchable (Réglages : la hauteur des autres lignes de la carte). */
  rowStyle?: StyleProp<ViewStyle>;
  linkStyle?: StyleProp<TextStyle>;
  /** Le message si la messagerie ne s'ouvre pas. */
  textStyle: StyleProp<TextStyle>;
  /** Version 6, page « Aide et contact » : la ligne d'action commune, avec le signe « quitte l'app ». */
  asLine?: boolean;
}) {
  // La messagerie ne s'est pas ouverte : l'adresse copiée (« copied ») ou non (« failed ») ; null : rien à dire.
  const [openFailed, setOpenFailed] = useState<"copied" | "failed" | null>(null);

  async function openMail() {
    setOpenFailed(null);
    try {
      await Linking.openURL(contactMailto(email, CONTACT_SUBJECT, currentBody()));
    } catch {
      // iPhone : aucune app ne sait ouvrir le lien. Le site, lui, n'en sait
      // rien : le navigateur ne dit pas si la messagerie s'est ouverte.
      // L'adresse n'est plus écrite à l'écran (15 décembre 2026) : elle est
      // copiée, à coller dans l'app de messagerie de votre choix.
      const copied = await Clipboard.setStringAsync(email).catch(() => false);
      setOpenFailed(copied ? "copied" : "failed");
    }
  }

  if (asLine) {
    return (
      <View style={style}>
        <ActionLines>
          <ActionLine label={t.contact.link} accessibilityHint={t.contact.linkHint} sign="leave" onPress={() => void openMail()} />
        </ActionLines>
        {openFailed ? <ErrorMessage style={textStyle}>{openFailed === "copied" ? t.contact.openFailedCopied : t.contact.openFailed}</ErrorMessage> : null}
      </View>
    );
  }
  return (
    <View style={style}>
      {/* Lu « Nous contacter, lien » : jamais l'adresse (ni dans le libellé, ni dans l'indication). Dans une ligne de
          Réglages, pas de zone de toucher agrandie : elle déborderait sur la ligne voisine. */}
      <Pressable
        style={rowStyle}
        accessibilityRole="link"
        accessibilityLabel={t.contact.link}
        accessibilityHint={t.contact.linkHint}
        onPress={() => void openMail()}
        hitSlop={rowStyle ? undefined : 12}
      >
        <Text style={linkStyle}>{t.contact.link}</Text>
      </Pressable>
      {openFailed ? <ErrorMessage style={textStyle}>{openFailed === "copied" ? t.contact.openFailedCopied : t.contact.openFailed}</ErrorMessage> : null}
    </View>
  );
}
