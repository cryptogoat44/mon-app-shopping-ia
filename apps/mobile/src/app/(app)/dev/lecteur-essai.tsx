// Route d'essai du lecteur de Spotto (build 7, lot « lecteur ») — DÉVELOPPEMENT SEULEMENT. Elle ne rend rien dans un
// build publié (première ligne : `__DEV__` faux → retour à l'accueil) et aucun lien n'y mène. Elle sert aux essais du
// Mac (simulateur) : une vidéo « mire » copiée dans le dossier « Documents » de l'app, ouverte dans NativeSpot.
//   xcrun simctl openurl booted "<schéma>://dev/lecteur-essai?fichier=mire.mp4&t=3.2"
// Paramètres : `fichier` (défaut mire.mp4), `t` (instant d'ouverture, en secondes), `plateforme` (instagram | tiktok).
// Repli (fichier absent, illisible, 12 s) : écrit dans le journal de développement, puis retour.
import { useMemo } from "react";
import { Platform } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import type { LocalMedia } from "@/lib/spot-media";
import { documentVideo } from "@/lib/frame-capture";
import { NativeSpot } from "@/components/native-spot";

export default function LecteurEssai() {
  if (!__DEV__) return <Redirect href="/" />;
  if (Platform.OS !== "ios") return <Redirect href="/" />;
  return <Essai />;
}

function Essai() {
  const router = useRouter();
  const params = useLocalSearchParams<{ fichier?: string; t?: string; plateforme?: string }>();
  const name = typeof params.fichier === "string" && /^[\w.-]+$/.test(params.fichier) ? params.fichier : "mire.mp4";
  const seconds = Number(params.t ?? 0);
  const platform = params.plateforme === "tiktok" ? "tiktok" : "instagram";
  const media = useMemo<LocalMedia>(
    () => ({
      context: { url: platform === "tiktok" ? "https://www.tiktok.com/@essai/video/1" : "https://www.instagram.com/reel/ESSAI/", platform, creatorHandle: null },
      items: [{ kind: "video", uri: documentVideo(name) ?? "", width: null, height: null, durationSeconds: null, bytes: 0 }],
      origin: "kept",
      entryId: null,
    }),
    [name, platform]
  );
  return (
    <NativeSpot
      media={media}
      startAt={{ seconds: Number.isFinite(seconds) ? seconds : 0 }}
      onFailure={(reason) => {
        console.info("[lecteur-essai] repli", reason);
        router.back();
      }}
      onReady={(ms) => console.info("[lecteur-essai] prête en", ms, "ms")}
      onFrame={(result) => console.info("[lecteur-essai] image", result)}
    />
  );
}
