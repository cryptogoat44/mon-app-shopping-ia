// Route d'essai du lecteur officiel de TikTok piloté (build 9, lot « TikTok officiel ») — DÉVELOPPEMENT SEULEMENT. Elle
// ne rend rien dans un build publié (première ligne : `__DEV__` faux → retour à l'accueil) et aucun lien n'y mène. Elle
// sert au prototype sur le Mac et l'iPhone (lot 0) : elle ouvre l'écran directement sur un identifiant TikTok.
//   xcrun simctl openurl booted "<schéma>://dev/officiel-essai?id=<identifiant TikTok>&t=3.2"
//   xcrun simctl openurl booted "<schéma>://dev/officiel-essai?id=<identifiant TikTok>&photo=2"
// Paramètres : `id` (des chiffres seulement), `t` (instant d'ouverture d'une vidéo, en secondes), `photo` (présent : une
// publication de photos, ouverte sur cette photo, à partir de 0). Repli : écrit dans le journal de développement, puis
// retour.
import { Platform } from "react-native";
import { useRef } from "react";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { OfficialSpot, officialKept } from "@/components/official-spot";

export default function OfficielEssai() {
  if (!__DEV__) return <Redirect href="/" />;
  if (Platform.OS !== "ios") return <Redirect href="/" />;
  return <Essai />;
}

function Essai() {
  const router = useRouter();
  const keptRef = useRef(officialKept());
  const params = useLocalSearchParams<{ id?: string; t?: string; photo?: string }>();
  const id = typeof params.id === "string" && /^\d{6,25}$/.test(params.id) ? params.id : null;
  if (id === null) return <Redirect href="/" />;
  const photos = typeof params.photo === "string";
  const seconds = Number(params.t ?? 0);
  const photo = Number(params.photo ?? 0);
  return (
    <OfficialSpot
      videoId={id}
      url={`https://www.tiktok.com/@/${photos ? "photo" : "video"}/${id}`}
      kind={photos ? "photos" : "video"}
      creatorHandle={null}
      keptRef={keptRef}
      startAt={{ seconds: Number.isFinite(seconds) ? seconds : 0, photoIndex: Number.isInteger(photo) && photo >= 0 ? photo : 0 }}
      onFallback={() => {
        console.info("[officiel-essai] repli");
        router.back();
      }}
    />
  );
}
