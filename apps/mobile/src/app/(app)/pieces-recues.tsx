import { Redirect } from "expo-router";
import { savedHubRoute } from "@/lib/saved-hub";

// Ancienne adresse des « Pièces reçues » (lot 5, 5.C), ouverte depuis l'Activité (« … vous a envoyé une pièce »).
// Croquis 40 « Un seul endroit pour ce qu'on garde » (validé par le fondateur le 16 décembre 2026) : elles sont la puce
// « Reçues » d'Enregistrements (app/(app)/enregistrements.tsx). L'adresse reste, et y mène : les liens, le site et les
// anciennes versions qui l'ouvrent continuent de marcher.
export default function ReceivedPiecesRedirect() {
  return <Redirect href={savedHubRoute("received")} />;
}
