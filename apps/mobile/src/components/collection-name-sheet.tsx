import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { COLLECTION_NAME_MAX_LENGTH, type CollectionSummary } from "@monapp/shared-types";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, createCollection } from "@/lib/api";
import { canSaveName, cleanCollectionName, collectionNameLength } from "@/lib/collections";
import { Button } from "@/components/button";
import { TextField } from "@/components/text-field";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet } from "@/components/sheet";

/** Le compteur paraît quand la limite (40) approche. */
const COUNTER_FROM = 30;

/** Champ du nom d'une collection, avec son compteur (création, renommage). Son libellé est au-dessus
 * d'un nom déjà écrit ; dans le champ vide d'une nouvelle collection (`labelAbove` à faux).
 * Charte d'homogénéité (R8, R28 ; décision du fondateur du 16 décembre 2026 : « une application homogène, élégante… ») :
 * le champ commun (components/text-field.tsx), plein et arrondi, son libellé dans le champ vide et pour VoiceOver ;
 * jamais la bulle « Remplir » d'iOS (un nom de collection ne se remplit pas) ; l'erreur sous le champ. */
export function CollectionNameField({ value, onChange, onSubmit, error, labelAbove = true }: { value: string; onChange: (value: string) => void; onSubmit?: () => void; error?: string | null; labelAbove?: boolean }) {
  const length = collectionNameLength(value);
  return (
    <View style={styles.field}>
      <TextField
        label={t.collections.nameLabel}
        labelAbove={labelAbove}
        value={value}
        onChangeText={onChange}
        // Un peu plus que la limite : les espaces en trop sont retirés à l'enregistrement.
        maxLength={COLLECTION_NAME_MAX_LENGTH + 10}
        autoFocus
        autoCapitalize="sentences"
        textContentType="none"
        autoComplete="off"
        returnKeyType="done"
        onSubmitEditing={onSubmit}
        error={error}
      />
      {length >= COUNTER_FROM ? (
        <Text style={[styles.counter, length > COLLECTION_NAME_MAX_LENGTH ? styles.counterOver : null]} accessibilityLiveRegion="polite">
          {t.collections.nameCounter(length, COLLECTION_NAME_MAX_LENGTH)}
        </Text>
      ) : null}
    </View>
  );
}

// « Nouvelle collection » (lot collections) : un nom, et c'est tout — une
// nouvelle collection est toujours privée.
// Charte d'homogénéité (croquis 27 « La feuille type », validé par le fondateur le 16 décembre 2026 : « poignée, titre
// centré (17 pt)… au plus UN bouton principal en bas. Pas de bouton « Fermer » : on tire vers le bas ou on touche le
// fond. ») : le titre de la feuille, le champ commun, et « Créer », le bouton principal commun, en bas (il tourne sur
// place pendant l'envoi et ne part jamais deux fois). « Annuler » disparaît : glisser la feuille ou toucher le fond.
export function CollectionNameSheet({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: (collection: CollectionSummary) => void }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName("");
    setError(null);
  }, [visible]);

  async function handleCreate() {
    if (saving || !canSaveName(name)) return;
    setSaving(true);
    setError(null);
    try {
      onCreated(await createCollection(cleanCollectionName(name)));
    } catch (e) {
      // Le nom tapé reste (R28) ; la phrase est sous le champ.
      setError(e instanceof ApiError ? e.message : t.collections.saveError);
    } finally {
      setSaving(false);
    }
  }

  function changeName(value: string) {
    setName(value);
    setError(null);
  }

  // Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
  // feuille qui monte, glisser vers le bas pour fermer. Retours du build 2 : au-dessus du clavier de l'iPhone (le
  // champ s'ouvre avec lui), comme wish-alert-sheet.tsx (avoidKeyboard). Pendant l'envoi, elle reste ouverte.
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      closeLabel={t.collections.close}
      dismissible={!saving}
      avoidKeyboard
      title={t.collections.newCollection}
      footer={<Button label={t.collections.create} onPress={handleCreate} loading={saving} disabled={!canSaveName(name)} fullWidth testID="creer-collection" />}
    >
      <View style={styles.body}>
        <CollectionNameField value={name} onChange={changeName} onSubmit={() => void handleCreate()} error={error} labelAbove={false} />
      </View>
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  // Croquis 27 : 16 pt de marge, comme le titre et le bouton du bas de la feuille.
  body: { paddingHorizontal: space.page },
  field: { gap: space.xs },
  counter: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, alignSelf: "flex-end", paddingHorizontal: space.page },
  counterOver: { color: color.erreur },
}));
