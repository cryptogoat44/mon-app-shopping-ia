// Le dernier nombre d'achats lu du compte connecté (lib/known-vault-total.ts), rangé par AsyncStorage, sur ce téléphone seulement.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { createKnownVaultTotalStore } from "./known-vault-total";

export const knownVaultTotal = createKnownVaultTotalStore(AsyncStorage, Platform.OS !== "web");
