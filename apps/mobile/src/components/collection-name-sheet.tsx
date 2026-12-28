import { useState } from "react";
import { Text, View } from "react-native";
import { COLLECTION_NAME_MAX_LENGTH, type CollectionSummary } from "@monapp/shared-types";
import { color, font, lineHeight, space } from "@/theme/tokens";
import { t } from "@/i18n";
import { ApiError, createCollection } from "@/lib/api";
import { canSaveName, cleanCollectionName, collectionNameLength } from "@/lib/collections";
import { ErrorMessage } from "@/components/error-message";
import { TextField } from "@/components/text-field";
import { themedStyles } from "@/theme/themed-styles";
import { Sheet } from "@/components/sheet";
import { WriteBar } from "@/components/write-bar";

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

/** « Nouvelle collection » (lot collections) : un nom, et c'est tout — une nouvelle collection est toujours privée.
 * Retour du fondateur sur le build 15 (point 9 ; croquis validé le 28 décembre 2026) : écrire et créer sur une seule barre
 * (components/write-bar.tsx), au lieu du champ et du grand bouton « Créer » l'un sur l'autre. `onSaving` : l'envoi en
 * cours, la feuille qui la porte ne se ferme pas. */
export function CollectionWriteBar({ onCreated, onSaving }: { onCreated: (collection: CollectionSummary) => void; onSaving: (saving: boolean) => void }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    if (saving || !canSaveName(name)) return;
    setSaving(true);
    onSaving(true);
    setError(null);
    try {
      onCreated(await createCollection(cleanCollectionName(name)));
    } catch (e) {
      // Le nom tapé reste (R28) ; la phrase est sous la barre.
      setError(e instanceof ApiError ? e.message : t.collections.saveError);
    } finally {
      setSaving(false);
      onSaving(false);
    }
  }

  const length = collectionNameLength(name);
  return (
    <View style={styles.write}>
      <WriteBar
        label={t.collections.nameLabel}
        value={name}
        onChangeText={(value) => {
          setName(value);
          setError(null);
        }}
        onSend={() => void handleCreate()}
        sendLabel={t.collections.create}
        ready={canSaveName(name)}
        sending={saving}
        maxLength={COLLECTION_NAME_MAX_LENGTH + 10}
        autoFocus
        autoCapitalize="sentences"
        textContentType="none"
        autoComplete="off"
        returnKeyType="done"
        testID="creer-collection"
      />
      {length >= COUNTER_FROM ? (
        <Text style={[styles.counter, length > COLLECTION_NAME_MAX_LENGTH ? styles.counterOver : null]} accessibilityLiveRegion="polite">
          {t.collections.nameCounter(length, COLLECTION_NAME_MAX_LENGTH)}
        </Text>
      ) : null}
      {error ? <ErrorMessage style={styles.error}>{error}</ErrorMessage> : null}
    </View>
  );
}

/** La feuille « Nouvelle collection » : son titre, la barre, et le clavier. Glisser la feuille ou toucher le fond la ferme,
 * sauf pendant l'envoi. Rouverte, la barre est vide. */
export function CollectionNameSheet({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: (collection: CollectionSummary) => void }) {
  const [saving, setSaving] = useState(false);
  return (
    <Sheet visible={visible} onClose={onClose} closeLabel={t.collections.close} dismissible={!saving} avoidKeyboard title={t.collections.newCollection}>
      <CollectionWriteBar onCreated={onCreated} onSaving={setSaving} />
    </Sheet>
  );
}

const styles = themedStyles(() => ({
  field: { gap: space.xs },
  counter: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, alignSelf: "flex-end", paddingHorizontal: space.page },
  // 16 pt de marge, comme le titre de la feuille ; 12 au-dessus du clavier.
  write: { paddingHorizontal: space.page, paddingBottom: space.cell, gap: space.xs },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption, paddingHorizontal: space.page },
  counterOver: { color: color.erreur },
}));
