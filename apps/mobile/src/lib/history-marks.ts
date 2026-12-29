// « Gardée » d'une case de « Récemment spottées » (components/recent-search-actions.tsx) : l'écran se souvient des pièces
// gardées ou retirées depuis une case, pour le montrer tout de suite, avant que l'historique relu ne le dise. Ménage d'avant
// le build 16 : cette mémoire n'était jamais oubliée, et la case mentait quand la pièce changeait ensuite sur un autre écran.
// Ici, quand l'oublier : à la relecture d'une page qui montre la pièce, partie APRÈS la fin du geste (« Garder » répondu ;
// retrait envoyé, annulé ou refusé). Partie avant, elle peut dire l'état d'avant : la mémoire reste.
// Logique pure, testée (tests/historique-gardee-relue.test.ts).

let moment = 0;

/** Un numéro qui ne recule jamais, commun aux gestes et aux relectures : lequel est parti avant l'autre. */
export function nextMoment(): number {
  moment += 1;
  return moment;
}

/** Une première page de l'historique, lue : le moment où sa demande est partie, et les pièces qu'elle montre. */
export interface HistoryRead {
  startedAt: number;
  pieceIds: readonly string[];
}

export interface PieceChanges {
  /** Un geste commence pour cette pièce (« Garder », ou retirée avec « Annuler ») ; plusieurs peuvent se croiser. */
  begin: (pieceId: string) => void;
  /** Il est fini (réponse du serveur, refus ou « Annuler »). */
  end: (pieceId: string) => void;
  /** Les pièces de cette page que la mémoire de l'écran peut oublier : rien en cours, rien de fini depuis son départ. */
  settledIn: (read: HistoryRead) => ReadonlySet<string>;
}

export function createPieceChanges(): PieceChanges {
  const byPiece = new Map<string, { running: number; endedAt: number }>();
  return {
    begin(pieceId) {
      const change = byPiece.get(pieceId);
      byPiece.set(pieceId, { running: (change?.running ?? 0) + 1, endedAt: change?.endedAt ?? 0 });
    },
    end(pieceId) {
      const change = byPiece.get(pieceId);
      if (change) byPiece.set(pieceId, { running: change.running - 1, endedAt: nextMoment() });
    },
    settledIn({ startedAt, pieceIds }) {
      return new Set(
        pieceIds.filter((pieceId) => {
          const change = byPiece.get(pieceId);
          return change !== undefined && change.running === 0 && startedAt > change.endedAt;
        })
      );
    },
  };
}

/** La liste sans ces pièces ; la même liste si aucune n'y est (rien ne se redessine). */
export function withoutPieces(list: ReadonlySet<string>, pieceIds: ReadonlySet<string>): ReadonlySet<string> {
  const next = [...list].filter((pieceId) => !pieceIds.has(pieceId));
  return next.length === list.size ? list : new Set(next);
}
