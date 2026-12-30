import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { openLiveEngine, type LiveWebRTC } from "@/lib/tryon-live-engine";

// Une image en direct (la caméra, ou l'image modifiée) : la vue du moteur du miroir, prise une fois qu'il est chargé
// (lib/tryon-live-engine.ts). Montrée comme dans un miroir ; les photos, elles, sont à l'endroit (modules/mirror-picture).

export function LiveView({ feed, onPicture }: { feed: string; /** La première image est là. */ onPicture?: () => void }) {
  const [View, setView] = useState<LiveWebRTC["RTCView"] | null>(null);
  useEffect(() => {
    let live = true;
    openLiveEngine().then(
      ({ webrtc }) => {
        if (live) setView(() => webrtc.RTCView);
      },
      () => {}
    );
    return () => {
      live = false;
    };
  }, []);
  return View ? <View streamURL={feed} mirror objectFit="cover" style={StyleSheet.absoluteFill} onDimensionsChange={onPicture} /> : null;
}
