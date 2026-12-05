// Voie B (build 7) : Spotto montre lui-même la vidéo ou les photos d'une
// publication TikTok ou Instagram. Ce fichier ne contient que les MOTS COMMUNS
// aux lots « obtention », « garder 30 jours » et « lecteur » : des types et
// trois constantes, aucune logique.
import type { VideoPlatform } from "@monapp/shared-types";

/** La publication d'où vient le média. Jamais d'image : son lien seul. */
export interface SpotMediaContext {
  url: string;
  platform: VideoPlatform;
  creatorHandle: string | null;
}

/** Un élément tel que la plateforme (ou notre serveur) le sert : une adresse à
 * télécharger tout de suite. Elle expire : elle n'est JAMAIS gardée, ni écrite
 * dans un journal ou une statistique. `headers` : seulement pour notre propre
 * serveur (l'en-tête d'autorisation du membre). */
export type RemoteMediaItem =
  | { kind: "photo"; url: string; width: number | null; height: number | null; headers?: Record<string, string> }
  | {
      kind: "video";
      url: string;
      width: number | null;
      height: number | null;
      durationSeconds: number | null;
      headers?: Record<string, string>;
    };

/** Ce qu'une obtention rend : les éléments dans l'ordre de la publication. */
export interface RemoteMedia {
  context: SpotMediaContext;
  items: RemoteMediaItem[];
  /** D'où viennent les adresses : lues par le téléphone, ou servies par notre serveur. */
  origin: "phone" | "server";
}

/** Un élément une fois sur le téléphone : un fichier local, complet. */
export type LocalMediaItem =
  | { kind: "photo"; uri: string; width: number | null; height: number | null; bytes: number }
  | { kind: "video"; uri: string; width: number | null; height: number | null; durationSeconds: number | null; bytes: number };

/** Ce que le lecteur de Spotto affiche : toujours des fichiers du téléphone. */
export interface LocalMedia {
  context: SpotMediaContext;
  items: LocalMediaItem[];
  /** `kept` : rouvert depuis « Mes vidéos », sans réseau. */
  origin: "phone" | "server" | "kept";
  /** L'entrée de « Mes vidéos », ou null si le média n'a pas pu être gardé (il sert pour la séance). */
  entryId: string | null;
}

/** Pourquoi une obtention ou un téléchargement n'a rien donné. Chaque cas mène
 * au lecteur officiel (repli), jamais à une impasse. */
export type MediaFailure = "no_media" | "unreachable" | "too_large" | "unreadable" | "timeout" | "cancelled";

/** Une publication a au plus tant d'éléments (Instagram : 20). */
export const MEDIA_MAX_ITEMS = 20;
/** Au-delà, un élément n'est pas téléchargé : le lecteur officiel prend le relais. */
export const MEDIA_ITEM_MAX_BYTES = 80 * 1024 * 1024;
/** Sans média prêt après ce délai, le lecteur officiel prend le relais. */
export const MEDIA_READY_TIMEOUT_MS = 12_000;
