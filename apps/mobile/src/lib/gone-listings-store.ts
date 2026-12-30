import AsyncStorage from "@react-native-async-storage/async-storage";
import { createGoneListings } from "./gone-listings";

/** Les annonces qui ne sont plus en ligne, vues sur ce téléphone (lib/gone-listings.ts), partagées par toute l'app. */
export const goneListings = createGoneListings(AsyncStorage);
