import { useEffect, useState } from "react";
import { AppState, StyleSheet } from "react-native";
import { useIsFocused } from "expo-router";
import { VideoView, useVideoPlayer } from "expo-video";
import { quietFilm } from "@/lib/welcome-film";
import { getActiveScheme } from "@/theme/tokens";

// Le film du petit « S » sur l'iPhone : la boucle seule, écrite dans le fichier comme celle de l'accueil
// (lib/welcome-film.ts), donc sans à-coup. Il ne se montre qu'à sa première image, la même que l'image fixe dessous, et ne
// part qu'ensuite. Écran recouvert (« Mot de passe oublié ? ») ou app quittée : il s'arrête, puis reprend où il en était. En
// échec, l'image fixe reste.

const FILMS = {
  light: require("../../assets/marque/eau/petit-jour.mp4") as number,
  dark: require("../../assets/marque/eau/petit-nuit.mp4") as number,
} as const;

export function SmallWaterFilm() {
  const focused = useIsFocused();
  const [ready, setReady] = useState(false);
  const player = useVideoPlayer(FILMS[getActiveScheme()], (film) => {
    quietFilm(film);
    film.loop = true;
  });

  useEffect(() => {
    if (!ready) return;
    // Jamais au démontage : le lecteur y est déjà rendu.
    if (!focused) {
      player.pause();
      return;
    }
    // Une image d'écran plus tard : la première du film est vraiment affichée quand il part.
    const start = requestAnimationFrame(() => player.play());
    const foreground = AppState.addEventListener("change", (state) => state === "active" && player.play());
    return () => {
      cancelAnimationFrame(start);
      foreground.remove();
    };
  }, [player, ready, focused]);

  return (
    <VideoView
      player={player}
      style={[StyleSheet.absoluteFill, { opacity: ready ? 1 : 0 }]}
      contentFit="fill"
      nativeControls={false}
      fullscreenOptions={{ enable: false }}
      allowsPictureInPicture={false}
      allowsVideoFrameAnalysis={false}
      onFirstFrameRender={() => setReady(true)}
    />
  );
}
