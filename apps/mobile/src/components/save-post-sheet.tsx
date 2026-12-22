import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import type { CollectionSummary } from "@monapp/shared-types";
import { fetchCollections } from "@/lib/api";
import { saveSheetOptions, type SaveSheetOption, type SaveState } from "@/lib/saved-posts";
import { ErrorMessage } from "@/components/error-message";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet, SheetRow, SheetRows } from "@/components/sheet";

// « Ajouter à une collection » (publications enregistrées, migration 0048) :
// ses collections, « Sans collection », et « Retirer des enregistrées » quand
// la publication l'est. Les choix se comportent comme des boutons radio (un
// seul coché). Ouverte par le signet d'une publication enregistrée, son appui
// long, ou le menu « ••• » de la publication. Vos collections sont relues à
// chaque ouverture ; illisibles, les deux derniers choix restent.
// Charte d'homogénéité (croquis 27 « La feuille type », validé par le fondateur le 16 décembre 2026, qui dessine
// justement cette feuille : « poignée, titre centré (17 pt), lignes de 56 pt séparées par un filet, au plus UN bouton
// principal en bas. Pas de bouton « Fermer » : on tire vers le bas ou on touche le fond. ») : le titre de la feuille,
// les lignes communes (la coche sur la collection choisie), « Retirer des enregistrées » en rouge ; toucher une ligne
// suffit (la feuille se ferme), donc aucun bouton en bas.

interface SavePostSheetProps {
  visible: boolean;
  state: SaveState;
  busy: boolean;
  onClose: () => void;
  /** Ranger dans cette collection (null : sans collection) ; enregistre aussi. */
  onChoose: (collectionId: string | null, collections: readonly CollectionSummary[] | null) => void;
  onRemove: () => void;
}

export function SavePostSheet({ visible, state, busy, onClose, onChoose, onRemove }: SavePostSheetProps) {
  const [collections, setCollections] = useState<CollectionSummary[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true);
    setFailed(false);
    fetchCollections()
      .then((list) => {
        if (active) setCollections(list);
      })
      .catch(() => {
        if (!active) return;
        setCollections(null);
        setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible]);

  const options = saveSheetOptions(collections, state);
  const filing = options.filter((option) => option.kind !== "remove");
  const remove = options.find((option) => option.kind === "remove");

  function choose(option: SaveSheetOption) {
    if (busy || option.selected) return;
    onChoose(option.collectionId, collections);
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={t.savedPosts.sheetTitle} style={styles.sheet}>
      <Text style={styles.note}>{t.savedPosts.privateNote}</Text>
      {loading ? <ActivityIndicator color={color.encre} style={styles.loader} /> : null}
      {failed ? <ErrorMessage style={styles.error}>{t.savedPosts.collectionsLoadError}</ErrorMessage> : null}
      <ScrollView style={styles.list} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
        {/* Un groupe de boutons radio : la coche sur le choix en cours (SheetRow, `checked`). */}
        <View accessibilityRole="radiogroup" accessibilityLabel={t.savedPosts.sheetTitle}>
          <SheetRows>
            {filing.map((option) => (
              <SheetRow
                key={option.key}
                label={option.label}
                onPress={() => choose(option)}
                checked={option.selected}
                disabled={busy}
                accessibilityRole="radio"
                testID={option.kind === "none" ? "ranger-sans-collection" : `ranger-${option.key}`}
              />
            ))}
            {remove ? (
              <SheetRow
                label={remove.label}
                destructive
                disabled={busy}
                onPress={() => {
                  if (!busy) onRemove();
                }}
                testID="retirer-des-enregistrees"
              />
            ) : null}
          </SheetRows>
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  sheet: { paddingBottom: space.md, maxHeight: "75%" },
  note: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, textAlign: "center", paddingHorizontal: space.page, paddingBottom: space.sm },
  loader: { paddingVertical: space.sm },
  error: { fontSize: font.secondary, lineHeight: lineHeight.secondary, textAlign: "center", paddingHorizontal: space.page, paddingBottom: space.sm },
  list: { flexGrow: 0 },
}));
