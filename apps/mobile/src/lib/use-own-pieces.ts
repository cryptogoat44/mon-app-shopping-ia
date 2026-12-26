// Retour du fondateur sur le build 13 (26 décembre 2026 : « c'est des photos où j'ai spotté des pièces et je ne [les]
// trouve pas ») : ses propres pièces, sous le lecteur de la publication où il les a spottées. La mémoire des vidéos
// (serveur) ne montre une pièce qu'une fois trouvée par deux membres différents (ou, serveur allumé pour cela, dès le
// premier, mais aux AUTRES seulement) : une recherche seule n'est jamais rendue à son auteur. Le téléphone, lui, garde déjà la trace de chaque recherche faite dans
// un lecteur (lib/media-library.ts : 30 jours, ce téléphone, ce compte) : elle suffit, sans rien envoyer ni demander.
// Relu quand une trace s'ajoute ou part (subscribeLibrary) : la pièce spottée à l'instant est là au retour des résultats.
import { useEffect, useState } from "react";
import { useAuth } from "./auth-context";
import { ownPieces, subscribeLibrary } from "./media-library";
import type { OwnPiece } from "./media-library-rules";

const NONE: readonly OwnPiece[] = [];

/** `url` : le lien résolu du lecteur (un lien court ne se reconnaît qu'une fois résolu : rien d'ici là). */
export function useOwnPieces(url: string): readonly OwnPiece[] {
  const userId = useAuth().session?.user.id ?? null;
  const key = `${userId ?? ""}|${url}`;
  const [found, setFound] = useState<{ key: string; pieces: readonly OwnPiece[] } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const read = () => void ownPieces(userId, url).then((pieces) => live && setFound({ key, pieces }));
    read();
    const stop = subscribeLibrary(read);
    return () => {
      live = false;
      stop();
    };
  }, [userId, url, key]);
  // Un autre lien, un autre compte : jamais les pièces d'avant.
  return found?.key === key ? found.pieces : NONE;
}
