import { useContext, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import type { Piece } from "@/api/types";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { wordSafeMaxScale } from "@/lib/text-fit";
import { t } from "@/i18n";
import { Button } from "@/components/button";
import { AboutResultsContext } from "@/components/about-results";
import { CheckIcon } from "@/components/icons";
import { Sheet, SheetScroll, type SheetHandle } from "@/components/sheet";
import { withPressed } from "@/theme/pressed";
import { themedStyles } from "@/theme/themed-styles";

// Boutiques douteuses (lot « recherche confiance ») : la mention d'une offre,
// décidée par le serveur (apps/backend/src/lib/shopTrust.ts) — « Boutique
// officielle de la marque », « Boutique connue », ou « Prix inhabituellement bas », un constat, jamais une
// accusation. Discrète, sous la proposition ; touchée, une feuille d'une
// phrase dit ce que fait Spotto. Zone à part, jamais dans celle qui met la
// carte en grand (VoiceOver la lit juste après la carte). Sans mention
// (ancien serveur, offre ordinaire) : rien.

// Croquis 47 « Une seule explication » (validé par le fondateur le 16 décembre 2026) : sur l'écran Résultat
// (AboutResultsContext), la mention reste écrite, courte, sans « ⓘ » ni feuille à elle : son explication (et la règle
// de la boutique de la marque en premier, quand une pièce chez sa marque est là) est dans « À propos »
// (components/about-results.tsx). Ailleurs (page look, pièce d'une vidéo), la feuille d'une phrase reste.
// Version 6 : partout la même forme que les faits du Résultat, 13 à l'encre, une coche simple devant une boutique que Spotto
// connaît ; la coche cerclée ne dit que « Achat vérifié ».
/** `maxWidth` : la largeur où la mention est posée, quand l'écran la connaît. Recette à la plus grande taille du texte
 * (point 69 : « Boutique officielle de la marque » débordait) : la mention ne grandit que tant que chacun de ses mots y
 * tient, à côté de la coche (lib/text-fit.ts ; aucun effet à la taille normale). `detail` : la suite de la phrase
 * (« Boutique connue, en stock »). `spoken` : ce que lit VoiceOver à la place. */
export function OfferLine({ piece, maxWidth, detail = "", spoken }: { piece: Pick<Piece, "offerMark">; maxWidth?: number; detail?: string; spoken?: string }) {
  const [open, setOpen] = useState(false);
  const { fontScale } = useWindowDimensions();
  const plain = useContext(AboutResultsContext);
  const mark = piece.offerMark;
  if (!mark) return null;
  const label = t.result.offerMark[mark];
  const known = mark === "known_shop" || mark === "official_shop";
  const text = `${[label, detail].filter(Boolean).join(", ")}${plain ? "" : "\u00a0ⓘ"}`;
  const cap = maxWidth === undefined ? undefined : wordSafeMaxScale(text, font.caption, maxWidth - (known ? 13 + space.xs : 0));
  const line = (
    <>
      {known ? (
        <View style={{ height: lineHeight.caption * Math.min(fontScale, cap ?? fontScale), justifyContent: "center" }}>
          <CheckIcon size={13} tint={color.encre} />
        </View>
      ) : null}
      <Text style={styles.text} maxFontSizeMultiplier={cap}>
        {text}
      </Text>
    </>
  );
  if (plain) {
    return (
      <View style={styles.note} accessible accessibilityLabel={spoken ?? label} testID="mention-offre">
        {line}
      </View>
    );
  }
  return (
    <>
      {/* Une ligne de 18 : 44 points sous le doigt, surtout dessous, sans mordre sur le lien de la boutique. */}
      <Pressable onPress={() => setOpen(true)} hitSlop={{ top: 8, bottom: 18, left: 8, right: 8 }} style={withPressed(styles.note)} accessibilityRole="button" accessibilityLabel={spoken ?? label} accessibilityHint={t.result.offerMark.hint} testID="mention-offre">
        {line}
      </Pressable>
      {open ? <OfferMarkSheet title={label} body={t.result.offerMark.explanation} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

// Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) ; montée seulement
// ouverte, elle se ferme par sa référence pour garder son mouvement.
// Charte d'homogénéité (croquis 27 « La feuille type », R9 ; décision du fondateur du 16 décembre 2026) : le titre
// centré de la feuille commune, la phrase, et UN bouton principal commun en bas (« OK », glossaire R30).
/** La feuille d'une phrase : la mention touchée, ce que fait Spotto, « OK ». */
function OfferMarkSheet({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  const sheet = useRef<SheetHandle>(null);
  return (
    <Sheet ref={sheet} visible onClose={onClose} style={styles.sheet} title={title} footer={<Button label={t.result.offerMark.close} onPress={() => sheet.current?.close()} fullWidth testID="mention-offre-fermer" />}>
      <SheetScroll>
        <Text style={styles.body}>{body}</Text>
      </SheetScroll>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  // Recette du build 12 (« Boutique officielle de la marque » débordait de sa colonne, sur « Épuisée » de la voisine et
  // hors de l'écran) : jamais plus large que sa carte ; trop longue, la mention passe à la ligne (R20).
  note: { flexDirection: "row", alignItems: "flex-start", gap: space.xs, alignSelf: "flex-start", flexShrink: 1, maxWidth: "100%" },
  text: { flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },
  // Sur un grand écran (site), la feuille garde la largeur du contenu ; 16 pt de marge (croquis 27).
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier, paddingHorizontal: space.page, textAlign: "center" },
}));
