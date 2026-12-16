import { Platform } from "react-native";

// « Partager » dans un menu (charte d'homogénéité du 16 décembre 2026, règles R2 et R4).
// Croquis 39 « Un seul Envoyer » (validé par le fondateur le 16 décembre 2026) : une envie (sa fiche, l'appui long sur
// la grille) et un résultat n'ont plus de menu des cibles du partage (« Envoyer à quelqu'un sur Spotto », « Envoyer
// dans une conversation », « Partager hors de Spotto ») : la feuille commune « Envoyer » (components/send-sheet.tsx)
// les remplace. Reste la règle du site : un menu n'y porte pas « Partager », car sa feuille de repli lance l'action une
// fois redescendue, hors du geste, et le navigateur refuserait alors le partage ou la copie du lien ; « Partager
// vers… » de la feuille « Envoyer » part, lui, dans le geste même.

/** Le menu peut-il porter « Partager » ? (Pas sur le site : voir plus haut.) */
export function shareOutsideInMenu(platform: string = Platform.OS): boolean {
  return platform !== "web";
}
