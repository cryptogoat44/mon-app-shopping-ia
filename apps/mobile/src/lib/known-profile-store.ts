// Le dernier profil chargé du compte connecté (lib/known-profile.ts), rangé par AsyncStorage, sur ce téléphone
// seulement. À part pour que la session (auth-context.tsx) le lise et l'efface sans rien charger d'autre.
// iPhone (et Android) seulement : le site garde son écran d'attente au démarrage (il n'a pas d'écran de démarrage
// figé) ; ce qui serait resté y est quand même effacé à la déconnexion.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { createKnownProfileStore } from "./known-profile";

export const knownProfile = createKnownProfileStore(AsyncStorage, Platform.OS !== "web");
