import type { TextStyle } from "react-native";

// Le petit titre gris d'un groupe ou d'un jour (« Meilleure proposition », « Aujourd'hui »). Version 6 : la taille des
// détails, 13 en 400, sans capitales espacées. Défini ici une seule fois ; la couleur est donnée par l'écran :
// `{ ...surtitre, color: color.acier }`.
export const surtitre: TextStyle = { fontSize: 13, lineHeight: 18, fontWeight: "400" };
