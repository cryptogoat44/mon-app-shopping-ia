// Un texte dont le plafond de taille (`maxFontSizeMultiplier`) dépend de ce qui l'entoure : son voisin, la date à côté.
// Le même mot peut alors avoir deux tailles à l'écran, et React Native confond les deux : sa mémoire des textes mesurés
// (ReactCommon, TextMeasureCache.h, areTextAttributesEquivalentLayoutWise) ne regarde pas le plafond. Le second mot reçoit
// la place du premier et se fait couper net, sans « … » (recette au simulateur du 24 décembre 2026, AX3 : « Camille (te » dans
// le Fil, au-dessus d'une autre publication de la même personne). Ici, la taille est écrite en clair : à poser dans le
// style, avec `allowFontScaling={false}`. Le texte grandit toujours avec l'iPhone, jusqu'au même plafond.
// Logique pure ; fichier lu par vitest.

export interface CappedType {
  fontSize: number;
  lineHeight: number;
}

/** `cap` : le plafond (lib/text-fit.ts), sur la taille du texte de l'iPhone (`fontScale`). */
export function cappedType(fontSize: number, lineHeight: number, fontScale: number, cap: number): CappedType {
  const scale = Math.min(fontScale > 0 ? fontScale : 1, cap);
  return { fontSize: fontSize * scale, lineHeight: lineHeight * scale };
}
