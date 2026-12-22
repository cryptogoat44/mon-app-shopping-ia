import { Platform, type SwitchProps, type TextStyle } from "react-native";
import { color, weight } from "./tokens";

// Lot « couleurs et logo » (« Noir et ivoire », 25 novembre 2026) : l'accent
// a maintenant la couleur du texte. Deux conséquences, réglées ici une fois
// pour toute l'app.

// Lot « soulignés nets et continus » (retours du build 4, capture 02) : un
// lien seul sur sa ligne avait un trait à nous (la bordure basse de son
// texte), un lien dans une phrase le trait d'iOS, le site celui du navigateur.
//
// Retours du build 11 (16 décembre 2026 au soir, décision du fondateur : « les
// barres soulignées, je trouve vraiment pas ça beau », capture des Envies,
// « Voir chez … › ») : plus AUCUN lien souligné, nulle part, ni sur iPhone ni
// sur le site. Un lien reste reconnaissable par son poids (demi-gras, posé
// ici une fois pour tous), sa place (seul sur sa ligne, une zone de toucher de
// 44 points) et le « › » qui suit déjà ceux qui mènent ailleurs. Les noms des
// deux styles restent (une centaine d'écrans les utilisent) : ce sont LES
// styles d'un lien, sans trait.

/** Hauteur que le trait ajoutait au texte d'un lien, rendue par une marge
 * basse négative. Plus de trait : 0 partout. Un style de lien qui a sa propre
 * marge basse l'écrit encore `marge + RETRAIT_DU_TRAIT` (sans effet). */
export const RETRAIT_DU_TRAIT = 0;

/** Un texte qui est un lien (texte seul, cliquable, sans fond ni bordure de
 * bouton) : en demi-gras, SANS trait (décision du fondateur du 16 décembre
 * 2026). À ajouter (`...lienSouligne`) au style de chaque lien SEUL sur sa
 * ligne ; jamais au libellé d'un bouton plein ou encadré, ni à une action
 * posée dans la barre de titre d'un écran ou l'en-tête d'une feuille
 * (« Publier », « Fermer ») : reconnue à sa place, comme partout sur iPhone
 * (tests/couleurs-et-logo.test.ts, ACTIONS_DE_BARRE). Un style de lien ne
 * remet pas un poids normal par-dessus (tests/soulignes.test.ts) : ce serait
 * un texte comme les autres. */
export const lienSouligne: TextStyle = { fontWeight: weight.semibold };

/** Un lien AU MILIEU d'une phrase (texte imbriqué dans un autre texte : la
 * mention d'un membre dans un commentaire ou un message, « Réglages » dans la
 * phrase sous le lecteur). Comme un lien seul : en demi-gras, sans trait.
 * Jamais pour un lien seul sur sa ligne. */
export const lienDansUnePhrase: TextStyle = { fontWeight: weight.semibold };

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
 * tests/contrast.test.ts). Éteint (version 6 : plus foncée, le filet se perdait
 * sur la carte), la piste est `pisteEteinte` : peinte telle quelle sur le site ;
 * sur iPhone, `ios_backgroundColor` passe sous le gris translucide d'iOS et le
 * total donne la même teinte. `allume` reste demandé
 * (chaque interrupteur passe sa valeur : tests/couleurs-et-logo.test.ts), mais
 * les couleurs n'en dépendent plus. Sur le site, react-native-web peint le
 * curseur allumé avec `activeThumbColor` (un vert d'eau par défaut) : il
 * reçoit le même blanc. */
export function couleursInterrupteur(_allume: boolean): Pick<SwitchProps, "trackColor" | "thumbColor" | "ios_backgroundColor"> {
  return {
    trackColor: { true: color.interrupteur, false: color.pisteEteinte },
    ios_backgroundColor: color.pisteEteinteIos,
    thumbColor: color.surImage,
    ...(Platform.OS === "web" ? ({ activeThumbColor: color.surImage } as Pick<SwitchProps, "thumbColor">) : null),
  };
}
