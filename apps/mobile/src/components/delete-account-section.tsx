import { useState } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { ACCOUNT_DELETION_WORDS, isAccountDeletionWord } from "@monapp/shared-types";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { getActiveLocale, t } from "@/i18n";
import { formulesText } from "@/i18n/formules";
import { ApiError, deleteMyAccount } from "@/lib/api";
import { Button } from "@/components/button";
import { SettingsDestructiveRow, SettingsGroup } from "@/components/settings-rows";
import { TextField } from "@/components/text-field";
import { hasSubscription } from "@/lib/formulas";
import { manageSubscription } from "@/lib/store-purchase";
import { blockWidth, buttonLabelMaxScale } from "@/lib/text-fit";
import { useMembership } from "@/lib/use-membership";
import { themedStyles } from "@/theme/themed-styles";

/** « Supprimer mon compte » (Réglages) : l'avertissement, puis le mot de
 * confirmation à taper dans la langue de l'app (lot 5). Le bouton ne s'active
 * qu'avec le bon mot ; le serveur le revérifie, et refuse un compte
 * administrateur avec un message clair, affiché ici.
 * Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
 * que tu rates aucun endroit ») :
 * - l'entrée est une ligne rouge seule dans sa carte, comme « Se déconnecter » juste au-dessus (croquis 28) ;
 * - le mot tapé reste l'étape de sûreté (décision du 16 décembre : pas d'alerte en plus) ; ouverte, la carte montre
 *   l'avertissement, le champ commun (R8 : plein, arrondi, son libellé lu par VoiceOver ; ni
 *   remplissage automatique, ni correction), l'erreur sous le champ (R28), puis les boutons communs (R9) : « Supprimer
 *   définitivement » en rouge, grisé tant que le mot n'est pas le bon, occupé pendant la suppression ; « Annuler ».
 * Un abonné (30 décembre 2026) : Apple continuerait de le faire payer. C'est dit, avec « Gérer ou résilier ». Une formule
 * offerte n'est prélevée nulle part : rien n'en est dit. */
export function DeleteAccountSection({ onDeleted }: { onDeleted: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const locale = getActiveLocale();
  const word = ACCOUNT_DELETION_WORDS[locale];
  const ready = isAccountDeletionWord(typed, locale) && !deleting;
  const member = useMembership();
  const pays = member !== null && hasSubscription(member) && member.willRenew !== false;

  async function handleDelete() {
    if (!ready) return;
    setError(null);
    setDeleting(true);
    try {
      await deleteMyAccount(typed);
      await onDeleted();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.settings.deleteError);
      setDeleting(false);
    }
  }

  function cancel() {
    setConfirming(false);
    setTyped("");
    setError(null);
  }

  if (!confirming) return <SettingsDestructiveRow close title={t.settings.deleteAccount} onPress={() => setConfirming(true)} testID="supprimer-mon-compte" />;
  return (
    <SettingsGroup close>
      <View style={styles.confirm}>
        <Text style={styles.title} accessibilityRole="header">
          {t.settings.deleteAccount}
        </Text>
        <Text style={styles.body}>{t.settings.deleteConfirm}</Text>
        {pays ? (
          <>
            <Text style={styles.body}>{formulesText.mine.deletion}</Text>
            <Button
              variant="secondary"
              fullWidth
              label={formulesText.mine.manage}
              accessibilityHint={formulesText.mine.manageHint}
              onPress={() => void manageSubscription()}
              disabled={deleting}
              testID="resilier-avant-de-supprimer"
            />
          </>
        ) : null}
        {/* « ci-dessous » ne se coupe jamais à son trait d'union. */}
        <Text style={styles.body}>{t.settings.deleteTypeWord(word).replace("-", "\u2011")}</Text>
        <TextField
          ground="block"
          // La consigne est écrite juste au-dessus : le libellé du champ n'est plus que pour VoiceOver.
          label={t.settings.deleteWordLabel(word)}
          labelHidden
          value={typed}
          onChangeText={(value) => {
            setTyped(value);
            setError(null);
          }}
          editable={!deleting}
          autoCapitalize="characters"
          autoCorrect={false}
          // Un mot de sûreté : l'iPhone n'y propose rien (ni trousseau, ni suggestion).
          textContentType="none"
          autoComplete="off"
          spellCheck={false}
          returnKeyType="done"
          onSubmitEditing={() => void handleDelete()}
          error={error}
          containerStyle={styles.field}
        />
        <Button
          variant="destructive"
          fullWidth
          label={t.settings.confirmDelete}
          accessibilityLabel={deleting ? t.settings.deleting : undefined}
          loading={deleting}
          disabled={!ready}
          maxFontSizeMultiplier={buttonLabelMaxScale(t.settings.confirmDelete, blockWidth(width), "text")}
          onPress={handleDelete}
        />
        <Button variant="tertiary" fullWidth label={t.common.cancel} onPress={cancel} disabled={deleting} />
      </View>
    </SettingsGroup>
  );
}

const styles = themedStyles(() => ({
  // Dans le bloc : la marge des lignes.
  confirm: { paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm, gap: space.sm },
  title: { fontSize: font.button, lineHeight: lineHeight.button, fontWeight: weight.semibold, color: color.danger },
  body: { fontSize: font.secondary, lineHeight: lineHeight.secondary, color: color.acier },
  field: { marginVertical: space.xs },
}));
