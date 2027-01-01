import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Platform, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { useIsFocused } from "expo-router";
import { VideoView } from "expo-video";
import { filmAlive, filmResumed, freeFrame, joinFilm, leaveFilm, openingFilm, takeFilm } from "@/lib/welcome-film";
import { duration, easing } from "@/theme/motion";
import { getActiveScheme } from "@/theme/tokens";

// Le film de l'accueil sur l'iPhone (le site montre l'image fixe : welcome-film.web.tsx). Une vidéo, et non une image
// animée comme les autres eaux du logo (components/refresh-band.tsx) : elle couvre tout l'écran, et la puce vidéo de l'iPhone
// la lit à 60 images par seconde sans effort.
// - L'ouverture (`fromStart`) : la première image est la page nue, celle de l'écran de démarrage ; le film ne part que
//   lorsqu'on la voit.
// - Sinon (retour à l'accueil, langue changée) : l'image fixe, ou celle où le film s'est arrêté, couvre le film jusqu'à ce
//   que ses vagues bougent, puis s'efface. Rien ne clignote.
// - Écran recouvert (connexion ouverte par-dessus) ou app quittée : le film s'arrête ; il reprend où il en était.
// `WaterFilm` : le même film pour l'ouverture d'un membre connecté (components/opening.tsx), posée au-dessus de la navigation.

const FILMS = {
  light: require("../../assets/marque/eau/accueil-jour.mp4") as number,
  dark: require("../../assets/marque/eau/accueil-nuit.mp4") as number,
} as const;
/** Les vagues ont-elles repris ? Regardé tant que l'image fixe les couvre seulement (secondes). */
const WATCH_S = 0.1;
const useNativeDriver = Platform.OS !== "web";

interface FilmProps {
  still: number;
  fromStart: boolean;
  onStarted: () => void;
  onFailed: () => void;
}

export function WelcomeFilm(props: FilmProps) {
  return <WaterFilm {...props} focused={useIsFocused()} />;
}

/** `still` : null, l'ouverture ; rien ne couvre le film (illisible, il laisse la page nue). */
export function WaterFilm({ still, fromStart, focused, onStarted, onFailed }: Omit<FilmProps, "still"> & { still: number | null; focused: boolean }) {
  const [film] = useState(() => (still === null ? openingFilm(FILMS[getActiveScheme()]) : takeFilm(FILMS[getActiveScheme()], fromStart)));
  const [ready, setReady] = useState(false);
  const [covered, setCovered] = useState(!fromStart);
  const [cover] = useState(() => new Animated.Value(1));
  const calls = useRef({ onStarted, onFailed });
  useEffect(() => {
    calls.current = { onStarted, onFailed };
  });

  useEffect(() => {
    joinFilm(film);
    return () => leaveFilm(film);
  }, [film]);

  useEffect(() => {
    const { player } = film;
    const fail = () => {
      cover.setValue(1);
      setCovered(true);
      calls.current.onFailed();
    };
    const listeners = [
      player.addListener("playingChange", ({ isPlaying }) => isPlaying && calls.current.onStarted()),
      player.addListener("statusChange", ({ status }) => status === "error" && fail()),
    ];
    if (player.status === "error") fail();
    return () => listeners.forEach((listener) => listener.remove());
  }, [film, cover]);

  useEffect(() => {
    if (!ready || !focused) return;
    const { player } = film;
    // Deux images d'écran après la première du film : elle est vraiment à l'écran quand il part.
    let next = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => void (filmAlive(film) && player.play()));
    });
    const foreground = AppState.addEventListener("change", (state) => state === "active" && filmAlive(film) && player.play());
    return () => {
      cancelAnimationFrame(next);
      foreground.remove();
      if (filmAlive(film)) player.pause();
    };
  }, [film, ready, focused]);

  useEffect(() => {
    if (!covered || !ready) return;
    const { player } = film;
    player.timeUpdateEventInterval = WATCH_S;
    const moving = player.addListener("timeUpdate", ({ currentTime }) => {
      if (!player.playing || !filmResumed(film, currentTime)) return;
      moving.remove();
      Animated.timing(cover, { toValue: 0, duration: duration.standard, easing: easing.standard, useNativeDriver }).start(({ finished }) => finished && setCovered(false));
    });
    return () => {
      moving.remove();
      if (filmAlive(film)) player.timeUpdateEventInterval = 0;
    };
  }, [film, covered, ready, cover]);

  useEffect(() => {
    if (!covered) freeFrame(film);
  }, [film, covered]);

  return (
    <>
      <VideoView
        player={film.player}
        style={StyleSheet.absoluteFill}
        contentFit="fill"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
        allowsVideoFrameAnalysis={false}
        onFirstFrameRender={() => setReady(true)}
      />
      {covered && (film.frame ?? still) !== null ? (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: cover }]}>
          <Image source={film.frame ?? still} style={StyleSheet.absoluteFill} contentFit="fill" transition={0} cachePolicy="memory" allowDownscaling={false} accessible={false} />
        </Animated.View>
      ) : null}
    </>
  );
}
