import Svg, { Circle, Path, Rect } from "react-native-svg";
import { color } from "@/theme/tokens";

interface IconProps {
  size?: number;
  tint?: string;
  strokeWidth?: number;
}

// Version 6 : un trait régulier. L'épaisseur À L'ÉCRAN ne dépend que de la taille (24 : 1,5 pt ; 20 : 1,4 ; 12 : 1,25),
// au lieu de fondre ou de grossir avec le dessin. `strokeWidth` (dans la boîte du dessin) reste possible ; à éviter.
/** L'épaisseur du trait pour une icône de `size` points, dans la boîte du dessin (`box`). */
export function iconStroke(size: number, box = 24): number {
  const points = size >= 22 ? 1.5 : size >= 15 ? 1.4 : 1.25;
  return (points * box) / size;
}

// Une icône nue s'aligne par son DESSIN, pas par sa boîte : entre les deux, il y a de 2 à 6 pt de vide selon l'icône, et
// une marge de 16 tombait à 21. Ici, une fois pour toutes, le bord du tracé dans la boîte du dessin (`box`), à gauche et à
// droite, sans son trait (`stroke` : faux pour « ••• », des ronds pleins).
const ICON_EDGE = {
  more: { box: 24, left: 3.3, right: 3.3, stroke: false },
  bookmark: { box: 24, left: 5.75, right: 5.75, stroke: true },
  heart: { box: 18, left: 2.34, right: 2.34, stroke: true },
  settings: { box: 24, left: 3.87, right: 3.87, stroke: true },
  compose: { box: 24, left: 4, right: 5, stroke: true },
  newPost: { box: 24, left: 3.5, right: 3.5, stroke: true },
  search: { box: 24, left: 4, right: 3.75, stroke: true },
  close: { box: 24, left: 6, right: 6, stroke: true },
  plus: { box: 24, left: 5, right: 5, stroke: true },
  bell: { box: 24, left: 4.5, right: 4.5, stroke: true },
  // Les signes au bout d'une ligne : « › », « ⌄ », le carré fléché, la coche.
  next: { box: 24, left: 9, right: 9, stroke: true },
  down: { box: 24, left: 6, right: 6, stroke: true },
  leave: { box: 24, left: 4.5, right: 4, stroke: true },
  check: { box: 24, left: 5, right: 4, stroke: true },
} as const;
export type EdgedIcon = keyof typeof ICON_EDGE;

/** Le vide, en points, entre le bord de la boîte d'une icône de `size` points et son dessin (trait compris) : à retirer
 * de la marge pour que le dessin tombe au bord du contenu. */
export function iconEdge(icon: EdgedIcon, size: number, side: "left" | "right" = "right"): number {
  const edge = ICON_EDGE[icon];
  return (edge[side] * size) / edge.box - (edge.stroke ? iconStroke(size, size) / 2 : 0);
}

// L'onglet choisi de la barre du bas (analyse VoiceOver du 16 décembre 2026, R22 : jamais la couleur seule ; comme
// Instagram et les apps d'Apple) : `filled` dessine l'icône pleine (Fil, Activité, Profil), au même gabarit que son
// trait, ou, pour la loupe, qui n'a pas de forme pleine dans iOS, d'un trait plus appuyé.
/** La loupe en trait appuyé : l'onglet Spotter choisi. */
const SEARCH_FILLED_STROKE = 2.3;

export function SearchIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size), filled = false }: IconProps & { filled?: boolean }) {
  const stroke = filled ? SEARCH_FILLED_STROKE : strokeWidth;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={10.75} cy={10.75} r={6.75} stroke={tint} strokeWidth={stroke} />
      <Path d="M20.25 20.25l-4.7-4.7" stroke={tint} strokeWidth={stroke} strokeLinecap="round" />
    </Svg>
  );
}

/** Le Fil : une pile de cartes, celle de devant et les deux qui la suivent. `filled` : la carte de devant pleine, les deux
 * autres gardent leur trait (l'onglet Fil choisi). */
export function FeedIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size), filled = false }: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M8.5 3.75h7M6.25 6.75h11.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Rect x={4} y={9.75} width={16} height={10.5} rx={3} stroke={tint} strokeWidth={strokeWidth} fill={filled ? tint : "none"} />
    </Svg>
  );
}

/** `filled` : signet plein (publication enregistrée, migration 0048). */
export function BookmarkIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size), filled = false }: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7 4h10a1.25 1.25 0 0 1 1.25 1.25V20L12 15.75 5.75 20V5.25A1.25 1.25 0 0 1 7 4z"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        fill={filled ? tint : "none"}
      />
    </Svg>
  );
}

/** `filled` : la tête et le buste pleins (l'onglet Profil choisi). */
export function PersonIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size), filled = false }: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={7.9} r={3.6} stroke={tint} strokeWidth={strokeWidth} fill={filled ? tint : "none"} />
      <Path
        d={filled ? "M5.4 20c-.4 0-.6-.3-.5-.7.9-3.3 3.6-5 7.1-5s6.2 1.7 7.1 5c.1.4-.1.7-.5.7z" : "M4.9 20c.8-3.7 3.6-5.7 7.1-5.7s6.3 2 7.1 5.7"}
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={filled ? tint : "none"}
      />
    </Svg>
  );
}

/** `disc` : sur un rond plein de cette couleur, sans trait autour (components/verified-mark.tsx). */
export function VerifiedIcon({ size = 16, tint = color.vert, strokeWidth = iconStroke(size, 16), disc }: IconProps & { disc?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16" fill="none">
      {disc ? <Circle cx={8} cy={8} r={8} fill={disc} /> : <Circle cx={8} cy={8} r={7} stroke={tint} strokeWidth={strokeWidth} />}
      <Path d="M5 8.2l2 2 4-4.4" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Le maillon de chaîne (lot « finitions de l'œil ») : deux anneaux qui se tiennent en diagonale, tracé de la
 * maquette « Écrin » 1 (l'ancien tracé se lisait comme un « S »). `strokeWidth` reste exprimé pour une boîte de 18. */
export function LinkIcon({ size = 18, tint = color.blanc, strokeWidth = iconStroke(size, 18) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.8M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3"
        stroke={tint}
        strokeWidth={(strokeWidth * 24) / 18}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// Les trois entrées de Spotter partagent un seul cadre (17,5 sur 14,5, coins de 3,25) : photo, vidéo, appareil photo.
/** « Importer une photo » : le cadre, un soleil et la ligne des montagnes. */
export function CameraIcon({ size = 18, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.25} y={4.75} width={17.5} height={14.5} rx={3.25} stroke={tint} strokeWidth={strokeWidth} />
      <Circle cx={8.5} cy={9.75} r={1.5} stroke={tint} strokeWidth={strokeWidth} />
      <Path
        d="M3.6 17.4l4-3.6a1.6 1.6 0 0 1 2.1 0l1.8 1.6 3.4-3.2a1.6 1.6 0 0 1 2.2 0l3.4 3.2"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Lot 4 : « Importer une vidéo » (le même cadre, avec le triangle de lecture). */
export function VideoIcon({ size = 18, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.25} y={4.75} width={17.5} height={14.5} rx={3.25} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M10.25 9.1v5.8l4.75-2.9z" stroke={tint} strokeWidth={strokeWidth} strokeLinejoin="round" />
    </Svg>
  );
}

/** Lot « app iPhone prête » : « Prendre une photo » (le même cadre, avec le viseur et l'objectif d'un appareil). */
export function TakePhotoIcon({ size = 18, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3.25 10.25A3.25 3.25 0 0 1 6.5 7h.95a1.6 1.6 0 0 0 1.36-.75l.46-.75a1.6 1.6 0 0 1 1.36-.75h2.74a1.6 1.6 0 0 1 1.36.75l.46.75a1.6 1.6 0 0 0 1.36.75h.95a3.25 3.25 0 0 1 3.25 3.25V16a3.25 3.25 0 0 1-3.25 3.25h-11A3.25 3.25 0 0 1 3.25 16z"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={13} r={3.25} stroke={tint} strokeWidth={strokeWidth} />
    </Svg>
  );
}

export function ClockIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={7.5} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M12 8v4l3 1.6" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Le cœur. `strokeWidth` (pour sa boîte de 18) : réglable comme les autres icônes (charte d'homogénéité, R31 : la
 * rangée d'actions d'une publication garde un seul trait, croquis 24) ; 1,2 par défaut, comme avant. */
export function HeartIcon({ size = 19, tint = color.acier, filled = false, strokeWidth = iconStroke(size, 18) }: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <Path
        d="M9 15.3S2.5 11.4 2.5 6.9A3.4 3.4 0 019 4.8a3.4 3.4 0 016.5 2.1c0 4.5-6.5 8.4-6.5 8.4z"
        stroke={tint}
        strokeWidth={strokeWidth}
        fill={filled ? tint : "none"}
      />
    </Svg>
  );
}

/** Réglages (lot « profil et icône des réglages ») : une roue dentée à six
 * dents, au trait, à la place de l'ancien soleil (un rond et huit rayons, lu
 * comme « luminosité »). Même grille (24), même taille et même épaisseur de
 * trait que les icônes de la barre d'onglets (Profil, Activité, Fil). */
export function SettingsIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M10.13 5.88L10.36 3.56A8.6 8.6 0 0 1 13.64 3.56L13.87 5.88A6.4 6.4 0 0 1 16.36 7.32L18.49 6.36A8.6 8.6 0 0 1 20.13 9.2L18.24 10.56A6.4 6.4 0 0 1 18.24 13.44L20.13 14.8A8.6 8.6 0 0 1 18.49 17.64L16.36 16.68A6.4 6.4 0 0 1 13.87 18.12L13.64 20.44A8.6 8.6 0 0 1 10.36 20.44L10.13 18.12A6.4 6.4 0 0 1 7.64 16.68L5.51 17.64A8.6 8.6 0 0 1 3.87 14.8L5.76 13.44A6.4 6.4 0 0 1 5.76 10.56L3.87 9.2A8.6 8.6 0 0 1 5.51 6.36L7.64 7.32A6.4 6.4 0 0 1 10.13 5.88Z"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={12} r={2.8} stroke={tint} strokeWidth={strokeWidth} />
    </Svg>
  );
}

export function PlusIcon({ size = 24, tint = color.blanc, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5v14M5 12h14" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Croquis 54 « Publier depuis le Fil » (validé par le fondateur le 16 décembre 2026) : le « + » dans un carré arrondi,
 * en haut à droite du Fil, après la loupe ; il ouvre « Nouvelle publication » (le tracé et le trait du croquis, 1,5). */
export function NewPostIcon({ size = 26, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.5} y={3.5} width={17} height={17} rx={5} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M12 8v8M8 12h8" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** « Modifier » dans la rangée d'actions d'une pièce (version 6) : un crayon. */
export function EditIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M16 4.6a1.9 1.9 0 0 1 2.7 0l.7.7a1.9 1.9 0 0 1 0 2.7L8.6 18.8l-4.4 1 1-4.4L16 4.6z" stroke={tint} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <Path d="M13.8 6.8l3.4 3.4" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** « Dézoomer » du recadrage de la photo de profil (pendant de PlusIcon). */
export function MinusIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12h14" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Chevron (retours du build 3, point 3) : vers le haut, « réduire » la carte
 * « Votre dernière vidéo » ; vers le bas, la rouvrir (et la pastille de tri du
 * Résultat, lot « fidélité aux maquettes ») ; vers la gauche, un retour ; vers la droite (build 11), une ligne qui s'ouvre. */
export function ChevronIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size), direction }: IconProps & { direction: "up" | "down" | "left" | "right" }) {
  const d = direction === "up" ? "M6 15l6-6 6 6" : direction === "left" ? "M15 6l-6 6 6 6" : direction === "right" ? "M9 6l6 6-6 6" : "M6 9l6 6 6-6";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={d} stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** « Remonter » : une flèche qui va jusqu'en haut (components/found-floor.tsx). */
export function ArrowUpIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 19.5V5M5.5 11.5 12 5l6.5 6.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Croix (build 11, croquis des recherches validés le 14 décembre 2026) : retirer un profil des « Récents » ;
 * `filled` : dans un rond plein (`tint`), la croix de la couleur `cross`, pour effacer un champ de recherche. */
export function CloseIcon({ size = 14, tint = color.acier, strokeWidth = iconStroke(size), filled = false, cross }: IconProps & { filled?: boolean; cross?: string }) {
  if (filled) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx={12} cy={12} r={9} fill={tint} />
        <Path d="M9 9l6 6M15 9l-6 6" stroke={cross ?? color.porcelaine} strokeWidth={strokeWidth} strokeLinecap="round" />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 6l12 12M18 6L6 18" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** `filled` : cloche pleine (alerte allumée sur une envie, lot alertes prix). */
/** `slashed` : la cloche barrée d'une alerte coupée (croquis 56 « Le petit message », validé par le fondateur le
 * 16 décembre 2026 : l'icône change, sans message). */
export function BellIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size), filled = false, slashed = false, part }: IconProps & { filled?: boolean; slashed?: boolean; part?: "dome" | "clapper" }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {part === "clapper" ? null : (
        <Path
          d="M12 3.6a5.9 5.9 0 0 0-5.9 5.9v3.2c0 .6-.15 1.15-.45 1.65l-1.1 1.8c-.25.4.05.95.55.95h13.8c.5 0 .8-.55.55-.95l-1.1-1.8c-.3-.5-.45-1.05-.45-1.65V9.5A5.9 5.9 0 0 0 12 3.6z"
          stroke={tint}
          fill={filled ? tint : "none"}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
        />
      )}
      {/* Le battant : une demi-lune, pleine avec la cloche pleine. */}
      {part === "dome" ? null : (
        <Path
          d={filled ? "M9.9 19.7h4.2a2.1 2.1 0 0 1-4.2 0z" : "M9.7 19.6a2.4 2.4 0 0 0 4.6 0"}
          stroke={tint}
          fill={filled ? tint : "none"}
          strokeWidth={filled ? strokeWidth / 2 : strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {slashed ? <Path d="M4 4l16 16" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" /> : null}
    </Svg>
  );
}

export function MoreIcon({ size = 20, tint = color.acier }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={5} cy={12} r={1.7} fill={tint} />
      <Circle cx={12} cy={12} r={1.7} fill={tint} />
      <Circle cx={19} cy={12} r={1.7} fill={tint} />
    </Svg>
  );
}

export function TagIcon({ size = 16, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 4.5h5a1.5 1.5 0 011.5 1.5v5a1.5 1.5 0 01-.44 1.06l-7 7a1.5 1.5 0 01-2.12 0l-5-5a1.5 1.5 0 010-2.12l7-7c.28-.28.66-.44 1.06-.44z"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Circle cx={15} cy={9} r={1.3} fill={tint} />
    </Svg>
  );
}

/** Image retirée (lot 5, partie B) : un cadre d'image barré. */
export function ImageOffIcon({ size = 24, tint = color.acier, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3.5} y={5} width={17} height={14} rx={2} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M3.5 15.75l3.75-3.75 3.25 3.25" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={15.75} cy={9.25} r={1.4} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M4 3.5l16 17" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

export function ClipboardIcon({ size = 16, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={7.5} y={3.5} width={9} height={4} rx={1} stroke={tint} strokeWidth={strokeWidth} />
      <Path
        d="M7.5 5.5H6a1 1 0 00-1 1v13a1 1 0 001 1h12a1 1 0 001-1v-13a1 1 0 00-1-1h-1.5"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function CheckIcon({ size = 12, tint = color.blanc, strokeWidth = iconStroke(size) * 1.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12l5 5L20 7" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Commenter : une bulle carrée, coins doux (celle de Messages est ronde). */
export function CommentIcon({ size = 19, tint = color.acier, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 5h12a2.5 2.5 0 0 1 2.5 2.5V14a2.5 2.5 0 0 1-2.5 2.5h-7.75L6.25 19.75V16.5H6A2.5 2.5 0 0 1 3.5 14V7.5A2.5 2.5 0 0 1 6 5z"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ShareIcon({ size = 19, tint = color.acier, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3.5v11" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Path d="M8 7.5l4-4 4 4" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M6.5 11H5.5a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V12a1 1 0 0 0-1-1h-1" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Envoyer dans un message (lot « messages, plus de confort ») : un avion en papier. */
export function SendIcon({ size = 19, tint = color.acier, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M20.5 3.5L3.5 10.5l6.5 3 3 6.5 7.5-16.5z" stroke={tint} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <Path d="M10 13.5l10.5-10" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** « Essayer » (croquis de l'essayage, validé par le fondateur le 30 décembre 2026) : un cintre. */
export function HangerIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9.6 7.1A2.4 2.4 0 1 1 12 9.5v1.7M12 11.2l8.3 5.5a1.05 1.05 0 0 1-.6 1.9H4.3a1.05 1.05 0 0 1-.6-1.9z"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** « Enregistrer » une image (mêmes croquis) : une flèche qui descend sur son trait. */
export function DownloadIcon({ size = 24, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 4v10.5M8 10.8l4 4 4-4M5 19.5h14" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Cadenas : compte privé (lot « vie sociale »). */
export function LockIcon({ size = 24, tint = color.acier, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={5} y={10.5} width={14} height={9.5} rx={2.5} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Deux cadres superposés : une publication de plusieurs photos (migration 0047). */
export function PhotosIcon({ size = 16, tint = color.surImage, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={7.5} y={3.5} width={13} height={13} rx={2} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M16.5 20.5h-11a2 2 0 0 1-2-2v-11" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Deux silhouettes : les personnes identifiées sur une publication (migration 0047). Jamais à la place d'une photo de profil. */
export function TaggedPeopleIcon({ size = 16, tint = color.surImage, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={9} cy={8.5} r={3} stroke={tint} strokeWidth={strokeWidth} />
      <Path d="M3.5 19c1-3.2 3.1-4.7 5.5-4.7s4.5 1.5 5.5 4.7" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Path d="M15.5 5.8a3 3 0 0 1 0 5.4M17.5 14.6c1.4.6 2.4 2 3 4.4" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Une punaise : une publication épinglée en haut d'un profil (migration 0049). */
export function PinIcon({ size = 16, tint = color.surImage, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 3.5h6l-1 5.5 3.5 3.5v1.5h-11V12.5L10 9 9 3.5z" stroke={tint} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <Path d="M12 14v6.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}

/** Le carré fléché (lot « fidélité aux maquettes » ; version 6 : un seul sens, « on quitte l'app pour la boutique »).
 * Tracé fait pour rester lisible à 12 pt, à côté d'un texte de 13. */
export function ExternalLinkIcon({ size = 18, tint = color.blanc, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M9.5 5H6.75A2.25 2.25 0 0 0 4.5 7.25v10a2.25 2.25 0 0 0 2.25 2.25h10A2.25 2.25 0 0 0 19 17.25V14.5"
        stroke={tint}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M14 4h6v6M19.75 4.25L11.5 12.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** « Je l'ai achetée » (lot « fidélité aux maquettes ») : un sac et une coche. */
export function BagCheckIcon({ size = 18, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5.5 8.5h13l-1 11h-11z" stroke={tint} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <Path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Path d="M9.5 14l2 2 3.5-3.5" stroke={tint} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
