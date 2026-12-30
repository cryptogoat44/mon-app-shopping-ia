// La dernière formule lue du compte connecté (lib/known-membership.ts), rangée par AsyncStorage, sur ce téléphone seulement.
// À part pour que la session (auth-context.tsx) la lise et l'efface. Le site ne vend rien et n'a pas de compteur : rien n'y est gardé.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { createKnownMembershipStore } from "./known-membership";
import { onMembershipAnswer } from "./membership";

export const knownMembership = createKnownMembershipStore(AsyncStorage, Platform.OS !== "web");

onMembershipAnswer((owner, status) => void knownMembership.keep(owner, status).catch(() => {}));
