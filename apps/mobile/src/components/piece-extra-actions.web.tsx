// Site : « Essayer » (essayage virtuel photo) sur une fiche de pièce,
// seulement quand le serveur dit la fonction ouverte (GET /api/tryon/status,
// enabled: true) et que la pièce s'y prête (une proposition du Spotter, une
// image, un lien d'achat, une pièce qui se porte sur le corps). L'essayage s'ouvre dans une fenêtre par-dessus la
// fiche (components/tryon-sheet.web.tsx). Version iPhone : rien
// (piece-extra-actions.tsx), règle 2.5.19 d'Apple.
// Charte d'homogénéité (R9, décision du fondateur du 16 décembre 2026) : « Essayer » est le bouton secondaire commun.
import { useState } from "react";
import { View } from "react-native";
import { Button } from "@/components/button";
import { tryonText } from "@/i18n/tryon.web";
import { entryItemId } from "@/lib/tryon-flow.web";
import { useTryonStatus } from "@/lib/use-tryon-status.web";
import type { PieceExtraActionsProps } from "./piece-extra-actions";
import { TryonSheet } from "./tryon-sheet.web";

export function PieceExtraActions({ matchId, imageUrls, buyUrl, title, category, style }: PieceExtraActionsProps) {
  const status = useTryonStatus();
  // La pièce de la fenêtre ouverte : elle reste ouverte même si le statut
  // change entre-temps (elle dit alors elle-même « indisponible »).
  const [openFor, setOpenFor] = useState<string | null>(null);
  const itemId = entryItemId(status, { matchId, imageUrls, buyUrl, title, category });
  if (!itemId && !openFor) return null;
  return (
    <>
      {itemId ? (
        <View style={style}>
          <Button variant="secondary" label={tryonText.entry.button} onPress={() => setOpenFor(itemId)} accessibilityLabel={tryonText.entry.buttonLabel(title)} fullWidth testID="essayer-la-piece" />
        </View>
      ) : null}
      {openFor ? <TryonSheet itemId={openFor} title={title} onClose={() => setOpenFor(null)} /> : null}
    </>
  );
}
