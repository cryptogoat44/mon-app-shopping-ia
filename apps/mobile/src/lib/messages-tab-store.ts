// L'onglet Messages (croquis 53, variante A, validée par le fondateur le 16 décembre 2026) : montré ou caché d'après
// la dernière réponse claire du serveur, gardée sur ce téléphone par AsyncStorage (logique dans lib/messages-tab.ts).
// Branché dès le chargement de la barre des onglets : ce qui est gardé est relu avant qu'elle ne s'affiche, elle ne
// saute pas au lancement. Le site garde aussi la réponse (dans le navigateur) : même barre d'une visite à l'autre.
import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { messagesTab } from "./messages-tab";

void messagesTab.attach(AsyncStorage);

/** L'onglet Messages est-il montré (barre des onglets, barre des résultats) ? Suit les réponses du serveur. */
export function useMessagesTabShown(): boolean {
  const [shown, setShown] = useState(messagesTab.shown);
  useEffect(() => {
    setShown(messagesTab.shown());
    return messagesTab.subscribe(setShown);
  }, []);
  return shown;
}
