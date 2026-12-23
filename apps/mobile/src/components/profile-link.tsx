import { useState } from "react";
import { Pressable, Text } from "react-native";
import { linkDisplay } from "@/lib/bio-link";
import { ExternalLinkSheet } from "@/components/external-link-sheet";
import { LinkIcon } from "@/components/icons";
import { color, font, size, space, weight } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";

// Le lien en bio d'un profil (lot « vie sociale », migration 0049) : sous la
// bio, une icône et l'adresse en clair (version 6 : entière quand elle tient sur
// la ligne, « … » à la fin sinon ; le nom du site est toujours devant). Le toucher n'ouvre rien : il montre d'abord
// « Vous allez quitter Spotto » avec l'adresse complète. Pas de lien (ou un
// lien que la règle refuserait) : rien n'est affiché.

interface ProfileLinkProps {
  url: string | null | undefined;
  /** À gauche, sous la bio (version 6 : le même haut de profil partout), ou centré. */
  align?: "center" | "start";
}

export function ProfileLink({ url, align = "start" }: ProfileLinkProps) {
  const [open, setOpen] = useState(false);
  const shown = linkDisplay(url);
  if (!shown) return null;
  return (
    <>
      <Pressable
        style={({ pressed }) => [styles.row, align === "start" ? styles.start : null, pressed ? pressedStyle : null]}
        onPress={() => setOpen(true)}
        accessibilityRole="link"
        accessibilityLabel={t.profilePins.linkA11y(shown.host)}
        testID="lien-profil"
      >
        <LinkIcon size={14} tint={color.vert} />
        <Text style={styles.label} numberOfLines={1}>
          {shown.href.replace(/^https:\/\//, "").replace(/\/$/, "")}
        </Text>
      </Pressable>
      <ExternalLinkSheet url={open ? shown.href : null} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = themedStyles(() => ({
  // Charte d'homogénéité (R13) : 44 pt sous le doigt par la hauteur de la ligne elle-même (le site ignore `hitSlop`) ;
  // les marges négatives gardent le lien à 8 sous la bio, et ce qui suit à sa vraie distance du texte.
  row: { flexDirection: "row", alignItems: "center", alignSelf: "center", gap: space.xs, minHeight: size.touchTarget, marginTop: -space.xs, marginBottom: -space.cell, maxWidth: "100%" },
  start: { alignSelf: "flex-start" },
  label: { ...lienSouligne, fontSize: font.secondary, color: color.vert, fontWeight: weight.semibold, flexShrink: 1 },
}));
