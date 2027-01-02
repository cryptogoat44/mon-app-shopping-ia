import Svg, { Path } from "react-native-svg";
import { iconStroke } from "@/components/icons";
import { color } from "@/theme/tokens";

// Build 11 (croquis « Conversation » et « Menu en verre » validés par le
// fondateur le 14 décembre 2026) : les icônes propres à la messagerie, au
// trait comme celles de components/icons.tsx (grille de 24, même trait) :
// la flèche d'envoi dans la capsule du champ, et celles du menu des actions
// d'un message (répondre, copier, supprimer, signaler).

interface IconProps {
  size?: number;
  tint?: string;
  strokeWidth?: number;
}

/** Envoyer : une flèche vers le haut, dans le rond de la capsule. */
export function SendArrowIcon({ size = 16, tint = color.blanc, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 19V6M6.5 11.5L12 6l5.5 5.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ReplyIcon({ size = 20, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M10 8L5 12.5l5 4.5M5.5 12.5H14a5 5 0 0 1 5 5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function TrashIcon({ size = 20, tint = color.danger, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.5 10.5v5M13.5 10.5v5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** « Retirer » (1er janvier 2027) : la flèche qui revient sur ses pas. */
export function UnsendIcon({ size = 20, tint = color.danger, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M8.5 5L4.5 9l4 4M5 9h9.5a5 5 0 0 1 0 10H9" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function FlagIcon({ size = 20, tint = color.danger, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 20V5m0 0h10l-2 3.5L16 12H6" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Croquis 59 « Réactions comme Instagram » (validé par le fondateur le 18 décembre 2026) : « Copier », deux feuilles
 * l'une sur l'autre (le tracé du croquis). « Bloquer » a quitté le menu d'un message (il reste dans le « ••• » de la
 * conversation) : son icône est partie avec lui. */
export function CopyIcon({ size = 20, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M8 8h11v12H8zM5 16V4h11" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Croquis 43 « Messages plus simples » (validé par le fondateur le 16 décembre 2026) : le crayon de « Nouveau
 * message », en haut à droite de la liste des conversations (le tracé et le trait du croquis, 1,5). */
export function ComposeIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** La bulle ronde des messages (croquis 21, validé par le fondateur le 15 décembre 2026 ; le trait du croquis, 1,6).
 * Différente de la bulle carrée des commentaires (CommentIcon) : on ne confond pas les deux. Croquis 53 (validé le
 * 16 décembre 2026) : c'est l'icône de l'onglet Messages, au milieu de la barre du bas ; `filled` : la bulle pleine,
 * l'onglet choisi (comme Fil, Activité et Profil : jamais la couleur seule, R22). */
export function MessagesIcon({ size = 25, tint = color.encre, strokeWidth = iconStroke(size), filled = false }: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 4c-4.8 0-8.5 3.25-8.5 7.4 0 2.15.95 4 2.5 5.35-.05 1-.35 1.95-.9 2.75-.2.3.05.65.4.6 1.45-.2 2.7-.7 3.75-1.4.9.2 1.8.3 2.75.3 4.8 0 8.5-3.35 8.5-7.6S16.8 4 12 4z"
        stroke={tint}
        // Pleine : la moitié du trait, sans quoi la bulle grossit et sa pointe s'arrondit.
        strokeWidth={filled ? strokeWidth / 2 : strokeWidth}
        strokeLinejoin={filled ? "miter" : "round"}
        fill={filled ? tint : "none"}
      />
    </Svg>
  );
}
