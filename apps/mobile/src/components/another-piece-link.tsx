import { useEffect, useState } from "react";
import { Pressable, Text, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { color, font } from "@/theme/tokens";
import { lienDansUnePhrase, lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth-context";
import { mediaForSearch, subscribeLibrary } from "@/lib/media-library";
import { libraryKind, type LibraryKind } from "@/lib/media-library-rules";
import type { VideoPlatform } from "@monapp/shared-types";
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

export interface AnotherPieceTarget {
  url: string;
  searchId: string;
  kind: LibraryKind;
  platform: VideoPlatform;
}

/** La publication gardée d'une recherche, relue à chaque changement de la bibliothèque ; `pending` tant que la
 * première lecture n'a pas répondu (lot « branchement » : la ligne sous « Votre pièce » garde sa place jusque-là).
 * `enabled` faux : aucune lecture, rien (site, Android, lecteur de Spotto éteint). */
export function useAnotherPieceLookup(searchId: string | null | undefined, enabled = true): { target: AnotherPieceTarget | null; pending: boolean } {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const active = enabled && Boolean(userId) && Boolean(searchId);
  const [found, setFound] = useState<{ key: string; target: AnotherPieceTarget | null } | null>(null);
  const key = `${userId ?? ""}|${searchId ?? ""}`;
  useEffect(() => {
    if (!active || !userId || !searchId) return;
    let live = true;
    const read = () =>
      void mediaForSearch(userId, searchId).then((media) => {
        if (!live) return;
        setFound({ key, target: media ? { url: media.media.context.url, searchId, kind: libraryKind(media.media.items), platform: media.media.context.platform } : null });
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
  router.push({ pathname: "/spot/lecteur", params: { url: target.url, search: target.searchId } });
}

/** Le bouton seul (texte et toucher), pour une recherche dont la publication est gardée. Retours du build 7 : posé
 * seul dans la rangée de « Votre pièce » quand la vignette n'existe plus (résultat rouvert depuis l'historique : l'image
 * cherchée a été effacée après la recherche), pour que « Une autre pièce de cette vidéo › » reste là. */
export function AnotherPieceButton({ target, onPress, style }: { target: AnotherPieceTarget; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  // Passé sur deux lignes (petit écran, grand texte, à côté de « Ce n'est pas la bonne pièce ? »), le trait suit chaque ligne.
  const [twoLines, setTwoLines] = useState(false);
  return (
    <Pressable onPress={onPress} style={[styles.link, style]} accessibilityRole="button" accessibilityLabel={t.retrouverPieces.library.anotherLabel(target.kind)} testID="une-autre-piece">
      <Text style={twoLines ? styles.labelWrapped : styles.label} onTextLayout={(event) => setTwoLines(event.nativeEvent.lines.length > 1)}>
        {t.retrouverPieces.library.another(target.kind)}
      </Text>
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

  return <AnotherPieceButton target={target} onPress={() => open(target)} style={style} />;
}

const styles = themedStyles(() => ({
  // Mêmes mesures que « Ce n'est pas la bonne pièce ? » (components/spot-corrections.tsx), qu'il remplace pour ces recherches.
  link: { minHeight: 44, alignItems: "flex-start", justifyContent: "center", flexShrink: 1 },
  label: { ...lienSouligne, fontSize: font.caption, lineHeight: 18, color: color.vert, fontWeight: "400" },
  labelWrapped: { ...lienDansUnePhrase, fontSize: font.caption, lineHeight: 18, color: color.vert, fontWeight: "400" },
}));
