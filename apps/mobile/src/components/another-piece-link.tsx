import { useEffect, useState } from "react";
import { Pressable, Text, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { color, font } from "@/theme/tokens";
import { lienSouligne } from "@/theme/accent";
import { t } from "@/i18n";
import { track } from "@/lib/analytics";
import { useAuth } from "@/lib/auth-context";
import { mediaForSearch, subscribeLibrary } from "@/lib/media-library";
import { libraryKind, type LibraryKind } from "@/lib/media-library-rules";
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
}

/** La publication gardée d'une recherche, relue à chaque changement de la bibliothèque. */
export function useAnotherPieceTarget(searchId: string | null | undefined): AnotherPieceTarget | null {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [target, setTarget] = useState<AnotherPieceTarget | null>(null);
  useEffect(() => {
    if (!userId || !searchId) {
      setTarget(null);
      return;
    }
    let active = true;
    const read = () =>
      void mediaForSearch(userId, searchId).then((found) => {
        if (!active) return;
        setTarget(found ? { url: found.media.context.url, searchId, kind: libraryKind(found.media.items) } : null);
      });
    read();
    const unsubscribe = subscribeLibrary(read);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId, searchId]);
  return target;
}

export function AnotherPieceLink({ searchId, style, onOpen }: { searchId: string | null | undefined; style?: StyleProp<ViewStyle>; onOpen?: (target: AnotherPieceTarget) => void }) {
  const router = useRouter();
  const target = useAnotherPieceTarget(searchId);
  if (!target) return null;

  function open(current: AnotherPieceTarget) {
    track("library_reopened", { from: "result", kind: current.kind });
    if (onOpen) return onOpen(current);
    router.push({ pathname: "/spot/lecteur", params: { url: current.url, search: current.searchId } });
  }

  return (
    <Pressable onPress={() => open(target)} style={[styles.link, style]} accessibilityRole="button" accessibilityLabel={t.retrouverPieces.library.anotherLabel(target.kind)} testID="une-autre-piece">
      <Text style={styles.label}>{t.retrouverPieces.library.another(target.kind)}</Text>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  // Mêmes mesures que « Ce n'est pas la bonne pièce ? » (components/spot-corrections.tsx), qu'il remplace pour ces recherches.
  link: { minHeight: 44, alignItems: "flex-start", justifyContent: "center", flexShrink: 1 },
  label: { ...lienSouligne, fontSize: font.caption, lineHeight: 18, color: color.vert, fontWeight: "400" },
}));
