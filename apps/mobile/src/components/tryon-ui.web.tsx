// Essayage virtuel photo (site) : petits éléments communs aux étapes du
// parcours (titres, paragraphes, listes, boutons), dans le style des écrans
// de l'app (fiches, feuilles). Fichier .web : le site ; l'app a sa cabine (components/tryon-cabin.tsx).
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») : les boutons sont LE bouton commun (components/button.tsx, R9) : plein, toute la
// largeur, pour l'action de l'étape ; encadré pour une autre action ; le texte seul pour la plus discrète. Les boutons
// d'une étape s'empilent, l'action principale en premier (ButtonRow). Les titres des étapes, dans une feuille, sont
// dans la police du système (R21 : la police éditoriale reste aux grands titres).
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { Button } from "@/components/button";
import { color, font, lineHeight, space, weight } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";

export function StepTitle({ children }: { children: string }) {
  return (
    <Text style={styles.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function SubTitle({ children }: { children: string }) {
  return (
    <Text style={styles.subtitle} accessibilityRole="header">
      {children}
    </Text>
  );
}

/** Texte courant ; `strong` : le texte principal de l'étape (encre, plus grand). */
export function Paragraph({ children, strong = false }: { children: string; strong?: boolean }) {
  return <Text style={[styles.paragraph, strong ? styles.strong : null]}>{children}</Text>;
}

export function BulletList({ items }: { items: readonly string[] }) {
  return (
    <View role="list" style={styles.list}>
      {items.map((item) => (
        <View key={item} role="listitem" style={styles.item}>
          <Text style={styles.bullet} aria-hidden>
            ·
          </Text>
          <Text style={styles.itemText}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

/** Les boutons d'une étape, empilés sur toute la largeur : l'action principale d'abord. */
export function ButtonRow({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Action en cours : le bouton ne répond plus et le dit aux lecteurs d'écran. */
  busy?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

/** L'action de l'étape : le bouton plein commun, toute la largeur. Occupé : la roue à la place du libellé. */
export function PrimaryButton({ label, onPress, disabled = false, busy = false, accessibilityLabel, testID }: ButtonProps) {
  return <Button fullWidth label={label} onPress={onPress} disabled={disabled} loading={busy} accessibilityLabel={accessibilityLabel} testID={testID} style={styles.button} />;
}

/** Une autre action : le bouton encadré commun, toute la largeur. */
export function SecondaryButton({ label, onPress, disabled = false, busy = false, accessibilityLabel, testID }: ButtonProps) {
  return (
    <Button variant="secondary" fullWidth label={label} onPress={onPress} disabled={disabled} loading={busy} accessibilityLabel={accessibilityLabel} testID={testID} style={styles.button} />
  );
}

/** L'action discrète (« En savoir plus », « Annuler ») : le texte seul ; `expanded` : il ouvre un bloc. */
export function TextButton({ label, onPress, expanded, disabled = false }: { label: string; onPress: () => void; expanded?: boolean; disabled?: boolean }) {
  return <Button variant="tertiary" label={label} onPress={onPress} expanded={expanded} disabled={disabled} style={styles.textButton} />;
}

const styles = themedStyles(() => ({
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, marginBottom: space.sm },
  subtitle: { fontSize: font.secondary, lineHeight: lineHeight.secondary, fontWeight: weight.semibold, color: color.encre, marginTop: space.md, marginBottom: space.xs },
  paragraph: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, marginBottom: space.sm },
  strong: { fontSize: font.body, color: color.encre, lineHeight: lineHeight.body },
  list: { marginBottom: space.sm, gap: space.xs },
  item: { flexDirection: "row", gap: space.sm },
  bullet: { fontSize: font.secondary, color: color.acier, lineHeight: lineHeight.secondary, fontWeight: weight.semibold },
  itemText: { flex: 1, fontSize: font.secondary, color: color.encre, lineHeight: lineHeight.secondary },
  // Empilés : l'action principale, puis les autres, 4 pt plus bas chacune (elles portent déjà leur marge).
  row: { gap: space.xs, marginTop: space.md },
  button: { marginTop: space.sm },
  // Le texte seul s'aligne sur le texte de l'étape (sa marge intérieure rattrapée).
  textButton: { alignSelf: "flex-start", marginLeft: -space.sm },
}));
