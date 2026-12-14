import Svg, { Circle, Path } from "react-native-svg";
import { color } from "@/theme/tokens";

// Build 11 (croquis « Conversation » et « Menu en verre » validés par le
// fondateur le 14 décembre 2026) : les icônes propres à la messagerie, au
// trait comme celles de components/icons.tsx (grille de 24, trait de 1,4) :
// la flèche d'envoi dans la capsule du champ, et celles du menu des actions
// d'un message (répondre, supprimer, signaler, bloquer).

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

export function ReplyIcon({ size = 20, tint = color.encre, strokeWidth = 1.4 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M10 8L5 12.5l5 4.5M5.5 12.5H14a5 5 0 0 1 5 5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function TrashIcon({ size = 20, tint = color.danger, strokeWidth = 1.4 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10.5 10.5v5M13.5 10.5v5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function FlagIcon({ size = 20, tint = color.danger, strokeWidth = 1.4 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 20V5m0 0h10l-2 3.5L16 12H6" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function BlockIcon({ size = 20, tint = color.danger, strokeWidth = 1.4 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={7} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M7 17L17 7" stroke={tint} strokeWidth={strokeWidth} />
    </Svg>
  );
}
