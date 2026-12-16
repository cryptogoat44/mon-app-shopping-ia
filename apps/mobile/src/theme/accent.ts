import { Platform, type SwitchProps, type TextStyle } from "react-native";
import { color } from "./tokens";

// Lot « couleurs et logo » (« Noir et ivoire », 25 novembre 2026) : l'accent
// a maintenant la couleur du texte. Deux conséquences, réglées ici une fois
// pour toute l'app.

// Lot « soulignés nets et continus » (retours du build 4, capture 02) : sur
// iPhone, le trait d'iOS s'interrompait à chaque lettre qui descend sous la
// ligne (y, p, ç, ?) et ne se règle pas. Un lien SEUL sur sa ligne reçoit donc
// un trait à nous : la bordure basse de son texte, continue, d'un point, de la
// couleur du lien, un peu sous les lettres. Sur le site, le trait du
// navigateur, rendu continu (`textDecorationSkipInk: "none"`).

/** Écart entre le bas des lettres et le trait, en points (iPhone). LE chiffre
 * à changer pour rapprocher (1) ou éloigner (3) le trait du texte. */
const ECART_DU_TRAIT = 2;
/** Épaisseur du trait, en points (iPhone). */
const EPAISSEUR_DU_TRAIT = 1;
/** Le trait et son écart ajoutent cette hauteur au texte d'un lien ; une marge
 * basse négative égale la rend aussitôt : le trait se pose dans la marge qui
 * existe déjà et aucun voisin ne bouge. 0 sur le site (pas de bordure). Un
 * style de lien qui a sa propre marge basse l'écrit `marge + RETRAIT_DU_TRAIT`. */
export const RETRAIT_DU_TRAIT = Platform.OS === "web" ? 0 : -(ECART_DU_TRAIT + EPAISSEUR_DU_TRAIT);

/** Le trait du navigateur (site) : d'un pixel, à 3 pixels sous le texte,
 * continu sous les lettres qui descendent. Propriétés CSS transmises telles
 * quelles par react-native-web ; inconnues de React Native. */
const traitDuSite = {
  textDecorationLine: "underline",
  textUnderlineOffset: 3,
  textDecorationThickness: 1,
  textDecorationSkipInk: "none",
} as TextStyle;

/** Un texte qui est un lien (texte seul, cliquable, sans fond ni bordure de
 * bouton) ne se distingue plus par sa couleur : il est souligné, d'un trait
 * fin. À ajouter (`...lienSouligne`) au style de chaque lien SEUL sur sa ligne ;
 * jamais au libellé d'un bouton plein ou encadré, ni à une action posée dans
 * la barre de titre d'un écran ou l'en-tête d'une feuille (« Publier »,
 * « Fermer ») : reconnue à sa place, comme partout sur iPhone, elle reste en
 * demi-gras, sans trait (tests/couleurs-et-logo.test.ts, ACTIONS_DE_BARRE).
 *
 * Sur iPhone, le trait est la bordure basse du texte : il a donc la largeur
 * de la BOÎTE du texte. Un texte de lien doit avoir la largeur de ses mots
 * (jamais étiré sur toute la largeur : `alignSelf` sur le texte, le Pressable
 * autour garde sa zone de toucher). Sa couleur est celle de l'accent, lue à
 * chaque construction d'une feuille de styles (`themedStyles`, une fois par
 * thème) : jamais figée au chargement. Un lien d'une autre couleur
 * (`color.acier`) écrit aussi `borderBottomColor: color.acier` juste après. */
export const lienSouligne: TextStyle =
  Platform.OS === "web"
    ? traitDuSite
    : {
        borderBottomWidth: EPAISSEUR_DU_TRAIT,
        paddingBottom: ECART_DU_TRAIT,
        marginBottom: RETRAIT_DU_TRAIT,
        get borderBottomColor() {
          return color.vert;
        },
      };

/** Un lien AU MILIEU d'une phrase (texte imbriqué dans un autre texte : la
 * mention d'un membre dans un commentaire ou un message). Un morceau de texte
 * imbriqué n'est pas une vue et ne dessine pas de bordure : sur iPhone, il
 * garde le trait d'iOS (de la couleur du texte) ; sur le site, le trait
 * continu. Jamais pour un lien seul sur sa ligne. */
export const lienDansUnePhrase: TextStyle = Platform.OS === "web" ? traitDuSite : { textDecorationLine: "underline" };

/** Couleurs d'un interrupteur.
 *
 * Build 11 (point 4 des retours du build 10, décision du fondateur du 14
 * décembre 2026 : allumé et éteint impossibles à confondre, dans les deux
 * thèmes). En sombre, un interrupteur allumé paraissait parfois tout blanc :
 * la piste allumée était l'ivoire de l'accent et le curseur changeait avec la
 * valeur (brun allumé, blanc éteint). Or iOS bascule l'interrupteur dès le
 * geste, avant que l'app n'ait rendu la nouvelle valeur (plus longtemps quand
 * le réglage attend le serveur), et iOS 26 peint pendant le geste son propre
 * curseur, de verre clair : dans les deux cas, du blanc sur l'ivoire (1,1:1).
 *
 * Le curseur est donc blanc partout (`surImage`, blanc dans les deux thèmes,
 * comme celui d'iOS) et ne dépend plus de la valeur : quoi que peigne iOS, il
 * se voit. Allumé, la piste prend `interrupteur` : l'accent (encre) en clair ;
 * en sombre une pierre moyenne, où le curseur blanc se détache (3,3:1) et
 * nettement plus claire que la piste éteinte (au moins 3,2:1 ;
 * tests/contrast.test.ts). Éteint, la piste grise d'iOS, du thème de l'app
 * (lib/preferences-context.tsx) ; `filet` sur le site. `allume` reste demandé
 * (chaque interrupteur passe sa valeur : tests/couleurs-et-logo.test.ts), mais
 * les couleurs n'en dépendent plus. Sur le site, react-native-web peint le
 * curseur allumé avec `activeThumbColor` (un vert d'eau par défaut) : il
 * reçoit le même blanc. */
export function couleursInterrupteur(_allume: boolean): Pick<SwitchProps, "trackColor" | "thumbColor"> {
  return {
    trackColor: { true: color.interrupteur, false: color.filet },
    thumbColor: color.surImage,
    ...(Platform.OS === "web" ? ({ activeThumbColor: color.surImage } as Pick<SwitchProps, "thumbColor">) : null),
  };
}
