import type { ReactNode } from "react";
import { View, useWindowDimensions } from "react-native";
import { PIECE_GRID, pieceCellWidth, pieceRows, pieceSmallCellWidth, pieceSmallGap } from "@/lib/piece-grid";
import { themedStyles } from "@/theme/themed-styles";

// Version 6 : la grille des pièces, la même partout. Deux colonnes, 16 entre elles, 28 entre deux rangées ; ou trois
// colonnes sans légende, 6 d'écart. Les largeurs sont calculées (lib/piece-grid.ts), jamais mesurées.
// - PieceRow : une rangée, pour une liste virtualisée (FlatList) dont chaque ligne est une rangée.
// - PieceGrid : toute la grille d'un coup, pour une liste courte dans une page.
// La marge des pages (`space.page`) est celle de l'écran qui la pose.

/** Une rangée de deux cases. `right` absent : la case de gauche garde sa largeur. `last` : pas d'écart dessous. */
export function PieceRow({ left, right, width, last = false }: { left: ReactNode; right?: ReactNode; width: number; last?: boolean }) {
  return (
    <View style={[styles.row, last ? null : styles.rowGap]}>
      <View style={{ width }}>{left}</View>
      {right ? <View style={{ width }}>{right}</View> : null}
    </View>
  );
}

/** Une grille entière. `renderCell` reçoit la pièce, la largeur de sa case et sa voisine de rangée (à donner à
 * pieceCaptionLayout : les prix voisins à la même hauteur). `columns` : 2 (légendes) ou 3 (photos seules). */
export function PieceGrid<T>({
  items,
  keyOf,
  renderCell,
  columns = 2,
  maxWidth,
}: {
  items: readonly T[];
  keyOf: (item: T) => string;
  renderCell: (item: T, cell: { width: number; neighbour: T | null }) => ReactNode;
  columns?: 2 | 3;
  /** La largeur maximale du contenu, marges comprises (480 par défaut). */
  maxWidth?: number;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const rows = pieceRows(items, columns);
  if (columns === 3) {
    const width = pieceSmallCellWidth(windowWidth, maxWidth);
    // Le même écart dans les deux sens (l'arrondi des cases en ajoute parfois un peu).
    const gap = pieceSmallGap(windowWidth, maxWidth);
    return (
      <View style={{ rowGap: gap }}>
        {rows.map((row) => (
          <View key={keyOf(row[0]!)} style={[styles.smallRow, { columnGap: gap }]}>
            {row.map((item) => (
              <View key={keyOf(item)} style={{ width }}>
                {renderCell(item, { width, neighbour: null })}
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  }
  const width = pieceCellWidth(windowWidth, maxWidth);
  return (
    <View>
      {rows.map(([left, right], index) => (
        <PieceRow
          key={keyOf(left!)}
          width={width}
          last={index === rows.length - 1}
          left={renderCell(left!, { width, neighbour: right ?? null })}
          right={right === undefined ? undefined : renderCell(right, { width, neighbour: left! })}
        />
      ))}
    </View>
  );
}

const styles = themedStyles(() => ({
  // L'écart naît des largeurs (deux cases et 16 points) : la case de droite finit au ras de la marge.
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  rowGap: { marginBottom: PIECE_GRID.rowGap },
  smallRow: { flexDirection: "row" },
}));
