import { Redirect, useLocalSearchParams } from "expo-router";
import { parseSavedListParams, savedListRoute } from "@/lib/saved-posts";

// Ancienne adresse des « Publications enregistrées » (lot « vie sociale », migration 0048). Croquis 40 « Un seul
// endroit pour ce qu'on garde » (validé par le fondateur le 16 décembre 2026) : elles sont la puce « Publications »
// d'Enregistrements (app/(app)/enregistrements.tsx, la grille : components/saved-posts-grid.tsx). L'adresse reste, et
// y mène (« ?collection=… » compris) : les liens, le site et les anciennes versions de l'app qui l'ouvrent continuent de
// marcher. Un identifiant de collection qui n'en est pas un : le Profil, sans rien demander au serveur.
export default function SavedPostsRedirect() {
  const params = useLocalSearchParams<{ collection?: string }>();
  const target = parseSavedListParams(params);
  if (!target) return <Redirect href="/profile" />;
  return <Redirect href={savedListRoute(target.collectionId)} />;
}
