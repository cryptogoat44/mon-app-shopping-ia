import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { ChevronIcon } from "@/components/icons";
import { affiliateMentionForm } from "@/lib/affiliate-link";
import { useLook } from "@/lib/on-night";
import { useAffiliateNow } from "@/lib/use-rewards";
import { themedStyles } from "@/theme/themed-styles";

// « Lien affilié », la mention VISIBLE (lot « mention Lien affilié ») : le
// seul composant qui l'écrit à l'écran, sous chaque lien vers une boutique.
// En anglais : « We may earn a commission if you buy » (droit américain, avocat, 30 décembre 2026).
// Il ne décide rien : `isAffiliate` vient toujours de la règle unique
// (lib/affiliate-link.ts dans l'app, ou `isAffiliate` calculé de la même
// façon par le serveur quand il ne renvoie que le lien à ouvrir).
// Tant que l'affiliation est éteinte : rien ne s'affiche nulle part.
//
// Trois formes :
// - seule (par défaut) : le texte, là où la place manque (carte d'une
//   proposition, vignette d'une envie) ;
// - `explain` : touchée, elle déplie « Comment Spotto se rémunère » et ce
//   que signifie « lien affilié » ;
// - `inline` : à la suite du nom de la boutique (« Maison Rivière, lien
//   affilié »), dans la ligne d'une pièce taguée.
export function AffiliateMention({
  isAffiliate: known,
  url,
  explain = false,
  centered = false,
  inline = false,
  tight = false,
  onTint = false,
}: {
  /** Absent d'une réponse d'un ancien serveur : pas de mention. */
  isAffiliate: boolean | undefined;
  /** Le lien de la boutique : la mention paraît aussi dès qu'il vient d'être ouvert après « Activer » (lib/rewards.ts). */
  url?: string | null;
  explain?: boolean;
  /** Sous un bouton pleine largeur (grande carte, fiche d'une envie ou d'une pièce). */
  centered?: boolean;
  inline?: boolean;
  /** Version 6 : au pas des lignes d'une légende (le mot juste sous le lien) ; la zone à toucher, 32 points, ne change
   * pas : elle dépasse sous le mot. */
  tight?: boolean;
  /** Posée sur un gris teinté (la barre d'un résultat, components/post-tryon.tsx) : un gris un peu plus foncé, pour s'y lire. */
  onTint?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { look, paint } = useLook(styles);
  const isAffiliate = useAffiliateNow(known, url);
  const form = affiliateMentionForm(isAffiliate, { explain, inline });
  if (form === "none") return null;

  if (form === "inline") return <Text style={look.inline}>{t.result.affiliateDisclosure.toLocaleLowerCase()}</Text>;

  if (form === "plain") {
    return (
      <Text style={[look.mention, centered ? look.centeredText : null, onTint ? look.onTint : null]} testID="mention-lien-affilie">
        {t.result.affiliateDisclosure}
      </Text>
    );
  }

  return (
    <>
      <Pressable
        onPress={() => setOpen((current) => !current)}
        // 32 points + 12 : la zone tactile minimale (44), sans mordre sur le lien juste au-dessus.
        hitSlop={{ top: 2, bottom: 10, left: 10, right: 10 }}
        style={centered ? [look.toggle, look.centered] : tight ? [look.toggle, look.tight] : look.toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint={t.result.affiliateHint}
        testID="mention-lien-affilie"
      >
        <Text style={[look.mention, look.beside]}>{t.result.affiliateDisclosure}</Text>
        <ChevronIcon size={12} direction={open ? "up" : "down"} tint={paint.acier} />
      </Pressable>
      {open ? (
        <View style={centered ? [look.explanation, look.explanationCentered] : look.explanation}>
          <Text style={centered ? [look.explanationTitle, look.centeredText] : look.explanationTitle}>{t.settings.howWeEarn}</Text>
          <Text style={centered ? [look.explanationText, look.centeredText] : look.explanationText}>{t.result.affiliateExplanation}</Text>
        </View>
      ) : null}
    </>
  );
}

const styles = themedStyles(() => ({
  // Charte (R21) : le jeton des petits libellés de 12 pt (croquis validés), plus une taille écrite à la main.
  mention: { fontSize: font.label, color: color.acier },
  onTint: { color: color.acierSurPlinthe },
  // À côté du chevron : la phrase anglaise passe à la ligne dans une case étroite.
  beside: { flexShrink: 1 },
  // À la suite de la boutique, dans la même taille ; jamais raccourcie.
  inline: { flexShrink: 0, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  toggle: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: space.xs, alignSelf: "flex-start" },
  centered: { alignSelf: "center" },
  tight: { alignItems: "flex-start", marginBottom: -14 },
  centeredText: { textAlign: "center" },
  explanation: { gap: 2, marginBottom: space.xs },
  explanationCentered: { paddingHorizontal: space.md },
  explanationTitle: { fontSize: font.caption, color: color.encre, fontWeight: "600" },
  explanationText: { fontSize: font.caption, color: color.acier, lineHeight: lineHeight.caption },
}));
