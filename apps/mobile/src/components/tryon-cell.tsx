import { ACTION_ROW_ICON_SIZE, ActionCell } from "@/components/action-row";
import { HangerIcon } from "@/components/icons";
import { tryonText } from "@/i18n/tryon";

/** « Essayer », dans la rangée d'actions d'une pièce (croquis « fiche » de l'essayage, validé par le fondateur le 30 décembre
 * 2026). L'écran ne la pose que si l'essayage est ouvert et la pièce s'y prête (lib/use-tryon-entry.ts). */
export function TryonCell({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <ActionCell
      icon={(tint) => <HangerIcon size={ACTION_ROW_ICON_SIZE} tint={tint} strokeWidth={1.5} />}
      label={tryonText.entry.button}
      accessibilityLabel={tryonText.entry.buttonLabel(title)}
      onPress={onPress}
      testID="essayer-la-piece"
    />
  );
}
