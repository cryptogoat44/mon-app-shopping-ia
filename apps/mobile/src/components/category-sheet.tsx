import { useRef } from "react";
import { Platform } from "react-native";
import type { VaultCategory } from "@monapp/shared-types";
import { t } from "@/i18n";
import { VAULT_CATEGORIES } from "@/lib/vault-labels";
import { Sheet, SheetRow, SheetRows, SheetScroll, type SheetHandle } from "@/components/sheet";
import { size } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

// « Je l'ai achetée » : « Dans quelle catégorie ? » (retours du fondateur sur le build 11, 16 décembre 2026, point 5 et
// capture 05 : le sous-menu des catégories s'ouvrait PAR-DESSUS le premier menu, encore visible dessous, « moche, à
// refaire »). Plus de menu imbriqué : l'action « Je l'ai achetée » referme son menu, puis cette feuille commune monte
// (croquis 27 « La feuille type », validé le 16 décembre 2026 : titre centré, lignes de 56 pt séparées par un filet,
// pas de bouton « Fermer » : on tire vers le bas ou on touche le fond). La même feuille partout où l'on range une pièce
// dans Mes achats depuis un menu ou une case : les résultats (« Plus », appui long sur une carte) et la fiche d'une
// envie (sa case « Je l'ai achetée »). La question « Vous l'avez achetée ? » au retour de la boutique garde ses lignes
// à elle (components/purchase-question-sheet.tsx, une étape de sa propre feuille).

/** Menu d'iOS : la feuille monte une fois le menu replié (son mouvement dure environ 0,3 s ; le même délai que
 * components/avatar-photo-flow.tsx). Sur iPhone, une fenêtre demandée pendant qu'un menu se referme n'est pas montrée. */
export const NATIVE_MENU_CLOSE_MS = 400;

/** Ouvrir une feuille depuis l'action d'un menu : sur iPhone, après le repli du menu d'iOS ; ailleurs (la feuille de
 * repli de components/action-menu.tsx a déjà fini de descendre quand l'action part), tout de suite. */
export function afterMenuCloses(run: () => void): void {
  if (Platform.OS === "ios") setTimeout(run, NATIVE_MENU_CLOSE_MS);
  else run();
}

/** La feuille des catégories de Mes achats. Une ligne touchée : la feuille redescend, puis `onChoose` part (jamais
 * pendant qu'elle bouge encore) ; fermée sans choix : `onClose` seul. */
export function CategorySheet({ visible, onClose, onChoose }: { visible: boolean; onClose: () => void; onChoose: (category: VaultCategory) => void }) {
  const sheet = useRef<SheetHandle>(null);
  function choose(category: VaultCategory) {
    sheet.current?.close(() => {
      onClose();
      onChoose(category);
    });
  }
  return (
    <Sheet ref={sheet} visible={visible} onClose={onClose} title={t.result.categoryTitle} style={styles.sheet} testID="feuille-categories">
      <SheetScroll>
        <SheetRows>
          {VAULT_CATEGORIES.map((category) => (
            <SheetRow key={category} label={t.vaultLabels.categories[category]} onPress={() => choose(category)} testID={`categorie-${category}`} />
          ))}
        </SheetRows>
      </SheetScroll>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  // Sur un grand écran (site), la feuille garde la largeur du contenu (comme components/action-menu.tsx).
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
}));
