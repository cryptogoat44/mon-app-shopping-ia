import { useEffect, useState } from "react";
import { Pressable, Text, type StyleProp, type ViewStyle } from "react-native";
import { useNavigation, useRouter } from "expo-router";
import { color, font, lineHeight, size } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth-context";
import { anotherPieceFor, subscribeLibrary } from "@/lib/media-library";
import { samePlayerBelow, type LibraryKind, type PlayerBelowParams } from "@/lib/media-library-rules";
import { returnToVideo, videoStepBelow } from "@/lib/spot-navigation";
import type { VideoStep } from "@/lib/spot-return";
import type { VideoPlatform } from "@monapp/shared-types";
import { NextSign } from "@/components/text-signs";
import { themedStyles } from "@/theme/themed-styles";

// « Une autre pièce de cette vidéo › » (build 7, lot « garder », croquis du
// circuit 4, écran 1) : le lien des résultats d'une recherche faite sur une
// publication gardée dans « Mes vidéos ». Composant prêt à poser : le lot
// « branchement » le place sous « Votre pièce » (result.tsx n'est pas touché
// ici). Il ne s'affiche QUE si la bibliothèque du téléphone retrouve la
// publication de cette recherche, avec tous ses fichiers (sinon : rien, comme
// au build 6 — expirée, retirée, autre téléphone, site). Le toucher rouvre la
// publication par la route du lecteur, avec son lien et la recherche
// (`search`) : le lecteur y retrouve le moment (mediaForSearch) et s'ouvre en
// pause, prêt à entourer. Aucune donnée ne part au serveur.
//
// Build 9 (lot « traces », branché) : sans aucun fichier. Le lien apparaît dès qu'une TRACE existe pour la
// recherche (lien, instant au dixième, élément, copie du moment : lib/media-library.ts, traceForSearch) — aussi depuis
// l'historique, sur le même téléphone. Le toucher rouvre le lecteur officiel en pause à l'instant gardé, zone effacée ;
// le lecteur montre aussitôt la copie du moment (entourable tout de suite) pendant que la vidéo se charge. Jamais deux
// vues web empilées : si le lecteur du même lien est juste dessous dans la pile, on y revient (router.dismissTo, avec la
// recherche en paramètre) au lieu d'en ouvrir un second. Le lecteur est reconnu par le lien résolu qu'il a posé dans
// ses paramètres (`lien`, lib/use-moment-trace.ts), aussi ouvert par un lien court TikTok ou un lien /share/ d'Instagram ;
// dismissTo remplace tous ses paramètres : `url` et `lien` lui sont repassés tels quels (l'écran n'est pas remonté).

export interface AnotherPieceTarget {
  url: string;
  searchId: string;
  kind: LibraryKind;
  platform: VideoPlatform;
  /** Build 9 (traces) : les paramètres `url` et `lien` du lecteur du même lien juste dessous dans la pile (on y revient),
   * sinon null. */
  playerBelow?: PlayerBelowParams | null;
  /** Retours du fondateur sur le build 11 (points 17 et 20) : ce lecteur dans la pile, et combien d'écrans retirer pour y
   * revenir tel quel (sans changer ses paramètres) ; absent : l'ancien chemin. */
  backTo?: { step: VideoStep; count: number } | null;
}

/** La publication gardée d'une recherche, relue à chaque changement de la bibliothèque ; `pending` tant que la
 * première lecture n'a pas répondu (lot « branchement » : la ligne sous « Votre pièce » garde sa place jusque-là).
 * `enabled` faux : aucune lecture, rien (site, Android, lecteur de Spotto éteint). */
export function useAnotherPieceLookup(searchId: string | null | undefined, enabled = true): { target: AnotherPieceTarget | null; pending: boolean } {
  const { session } = useAuth();
  const navigation = useNavigation();
  const userId = session?.user.id ?? null;
  const active = enabled && Boolean(userId) && Boolean(searchId);
  const [found, setFound] = useState<{ key: string; target: AnotherPieceTarget | null } | null>(null);
  const key = `${userId ?? ""}|${searchId ?? ""}`;
  useEffect(() => {
    if (!active || !userId || !searchId) return;
    let live = true;
    const read = () =>
      void anotherPieceFor(userId, searchId).then((found) => {
        if (!live) return;
        setFound({ key, target: found ? { url: found.url, searchId, kind: found.kind, platform: found.platform } : null });
      });
    read();
    const unsubscribe = subscribeLibrary(read);
    return () => {
      live = false;
      unsubscribe();
    };
  }, [active, userId, searchId, key]);
  if (!active) return { target: null, pending: false };
  if (!found || found.key !== key) return { target: null, pending: true };
  // La pile ne change pas tant que les résultats sont affichés : lue ici, au dessin.
  if (found.target) {
    const state = navigation.getState();
    const playerBelow = samePlayerBelow(state, found.target.url);
    const step = playerBelow ? videoStepBelow(state) : null;
    return { target: { ...found.target, playerBelow, backTo: step?.step === "spot/lecteur" ? step : null }, pending: false };
  }
  return { target: found.target, pending: false };
}

export function useAnotherPieceTarget(searchId: string | null | undefined): AnotherPieceTarget | null {
  return useAnotherPieceLookup(searchId).target;
}

/** Le toucher, le même partout (ce lien, la ligne sous « Votre pièce ») : les statistiques, puis le lecteur rouvert
 * sur la publication gardée, au moment de la recherche. */
export function openAnotherPiece(router: ReturnType<typeof useRouter>, target: AnotherPieceTarget): void {
  track("library_reopened", { from: "result", kind: target.kind });
  track("journey_started", { entry: "link_kept", link_platform: target.platform });
  // Retours du fondateur sur le build 11 (16 décembre 2026, points 17 et 20 : « revenir à la vidéo pour choisir un autre
  // moment », « Reprendre la vidéo : on retombe sur une image, pas sur la vidéo ») : le lecteur du même lien est dans la
  // pile, juste sous les résultats : on y REVIENT tel quel (rien n'est rouvert, ni rechargé, ni reposé en image figée) ;
  // il efface la zone et reprend la vidéo au même moment (lib/spot-return.ts). Recette du build 12 (point 48) : la
  // recherche de cette page part avec la demande ; « ‹ » de la vidéo la rouvre (l'étape d'avant), plus Spotter.
  if (target.playerBelow && target.backTo) return returnToVideo(router, target.backTo, target.searchId);
  // Build 9 (traces) : le lecteur du même lien est juste dessous — on y revient, sans monter une seconde vue web.
  if (target.playerBelow) return router.dismissTo({ pathname: "/spot/lecteur", params: { ...target.playerBelow, search: target.searchId } });
  router.push({ pathname: "/spot/lecteur", params: { url: target.url, search: target.searchId } });
}

/** Le bouton seul (texte et toucher), pour une recherche dont la publication est gardée. Retours du build 7 : posé
 * seul dans la rangée de « Votre pièce » quand la vignette n'existe plus (résultat rouvert depuis l'historique : l'image
 * cherchée a été effacée après la recherche), pour que « Une autre pièce de cette vidéo › » reste là.
 * Retours du fondateur sur le build 11 (points 17 et 20) : le même lien revient aussi au choix du moment d'une vidéo de
 * la galerie (app/(app)/spot/result.tsx) : il ne connaît plus que la sorte (`kind`), le toucher est celui de l'écran. */
export function AnotherPieceButton({ kind, onPress, style }: { kind: LibraryKind; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  // Passé sur deux lignes (petit écran, grand texte, à côté de « Ce n'est pas la bonne pièce ? »), le trait suit chaque ligne.
  const [twoLines, setTwoLines] = useState(false);
  return (
    <Pressable onPress={onPress} style={[styles.link, style]} accessibilityRole="button" accessibilityLabel={t.retrouverPieces.library.anotherLabel(kind)} testID="une-autre-piece">
      <Text style={twoLines ? styles.labelWrapped : styles.label} onTextLayout={(event) => setTwoLines(event.nativeEvent.lines.length > 1)}>
        {t.retrouverPieces.library.another(kind)}
      </Text>
      <NextSign />
    </Pressable>
  );
}

export function AnotherPieceLink({ searchId, style, onOpen }: { searchId: string | null | undefined; style?: StyleProp<ViewStyle>; onOpen?: (target: AnotherPieceTarget) => void }) {
  const router = useRouter();
  const target = useAnotherPieceTarget(searchId);
  if (!target) return null;

  function open(current: AnotherPieceTarget) {
    if (!onOpen) return openAnotherPiece(router, current);
    track("library_reopened", { from: "result", kind: current.kind });
    onOpen(current);
  }

  return <AnotherPieceButton kind={target.kind} onPress={() => open(target)} style={style} />;
}

const styles = themedStyles(() => ({
  // Mêmes mesures que « Ce n'est pas la bonne pièce ? » (components/spot-corrections.tsx), qu'il remplace pour ces recherches.
  link: { minHeight: 44, flexDirection: "row", alignItems: "flex-end", paddingVertical: (size.touchTarget - lineHeight.caption) / 2, flexShrink: 1 },
  label: { ...lienSouligne, flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert },
  labelWrapped: { ...lienDansUnePhrase, flexShrink: 1, fontSize: font.caption, lineHeight: lineHeight.caption, color: color.vert },
}));
