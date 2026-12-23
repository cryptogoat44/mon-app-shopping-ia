import { ScrollViewStyleReset } from "expo-router/html";
import { type PropsWithChildren } from "react";
import { APP_NAME_DISPLAY, PUBLIC_WEB_URL } from "@/constants/brand";
import { fr } from "@/i18n/fr";
import { darkPalette, lightPalette } from "@/theme/tokens";

// Anneau de focus du clavier (lot « couleurs et logo ») : avec « Noir et
// ivoire », l'anneau par défaut de Chrome et d'Edge (presque noir en clair,
// presque blanc en sombre) se confondait avec les boutons pleins et les puces
// choisies. Un trait de 2 px décalé de 2 px, en CanvasText, et sous lui une
// bande de 2 px en Canvas (box-shadow) qui comble l'écart : l'anneau a deux
// tons, comme celui de Chrome. Sur le fond de la page, le trait se voit ; dans
// un conteneur plein (la bulle de mes messages, remplie à l'accent : encre en
// clair, ivoire en sombre), c'est la bande qui se voit, autour d'une
// publication partagée par exemple. CanvasText et Canvas suivent le thème posé
// sur <html> par preferences-context (style.colorScheme) : noir sur blanc en
// clair, blanc sur presque noir en sombre, même quand le membre a choisi un
// thème différent de celui de son appareil. Ce ne sont pas des couleurs en
// dur, ce sont les couleurs de texte et de fond du navigateur pour ce thème.
const ANNEAU_DE_FOCUS = ":focus-visible{outline:2px solid CanvasText;outline-offset:2px;box-shadow:0 0 0 2px Canvas}";

// Revue « site web » du 16 décembre 2026 : dans un champ de saisie (components/text-field.tsx), la bande de l'anneau
// se posait sur la zone de texte, à l'intérieur du champ, et cachait trois côtés du bord à l'encre que le champ prend
// quand on y écrit (R8) : il n'en restait que deux crochets. Le champ montre déjà où l'on écrit ; la bande, de la
// couleur du fond, n'y ajoutait rien. Les boutons et les liens gardent l'anneau entier.
// Version 8 (retour du fondateur sur la version 7 : « la barre de recherche est horrible avec ce deuxième cadre quand on
// clique dessus ») : dans un champ de saisie, l'anneau du navigateur ne se dessine plus du tout. Chaque champ montre
// lui-même qu'on y écrit (son bord à l'encre, ou le curseur dans un champ de recherche) : jamais deux cadres.
const CHAMP_SANS_BANDE = "input:focus-visible,textarea:focus-visible{outline:none!important;box-shadow:none}";

// Avant que l'app ne s'affiche (le code du site se charge), la page était blanche, même en thème sombre, puis la page
// sombre apparaissait d'un coup. Le fond de l'app, celui du thème de l'appareil, est posé dès la première image ; les
// couleurs viennent des deux palettes (theme/tokens.ts), jamais écrites ici (R12).
const FOND_AVANT_APP = `body{background-color:${lightPalette.porcelaine}}@media (prefers-color-scheme: dark){body{background-color:${darkPalette.porcelaine}}}`;

// L'aperçu d'un lien partagé (Messages, WhatsApp, messages privés d'Instagram, Slack) : leurs robots ne lancent pas le
// code du site, ils ne lisent que cette page. Les mêmes balises pour toutes les pages (la page look ne montre jamais
// rien du membre, ici non plus) : le nom, la phrase de l'accueil, et l'icône de l'app, une image de la marque déjà
// validée (public/apercu.png, 600 × 600, tirée de assets/images/icon.png ; une image 1200 × 630 dessinée exprès
// attend un croquis). Adresse complète, comme les robots l'exigent : celle du site (constants/brand.ts).
const SITE = PUBLIC_WEB_URL.replace(/\/+$/, "");
const APERCU = { url: `${SITE}/apercu.png`, side: "600" };

// Page HTML racine du site web (exécutée uniquement à la compilation, jamais
// dans le navigateur). Déclare le site en français : sans ça, les lecteurs
// d'écran lisaient le texte avec une prononciation anglaise (audit Lot Q,
// A11Y-04). Le titre de l'onglet est posé dans le layout racine (<WebTitle>),
// seul endroit que le gestionnaire de titres d'Expo Router respecte.
// Revue « site web » du 16 décembre 2026 : la description et l'aperçu d'un lien partagé, l'icône de l'écran d'accueil
// d'un iPhone (« Sur l'écran d'accueil » de Safari), les couleurs de la page avant l'app (clair et sombre), et une
// ligne pour un navigateur sans JavaScript. Les textes sont ceux du catalogue français (la langue déclarée du site).
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="fr">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="description" content={fr.welcome.explain} />
        <meta name="color-scheme" content="light dark" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content={lightPalette.porcelaine} />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content={darkPalette.porcelaine} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={APP_NAME_DISPLAY} />
        <meta property="og:title" content={APP_NAME_DISPLAY} />
        <meta property="og:description" content={fr.welcome.explain} />
        <meta property="og:locale" content="fr_FR" />
        <meta property="og:image" content={APERCU.url} />
        <meta property="og:image:width" content={APERCU.side} />
        <meta property="og:image:height" content={APERCU.side} />
        <meta property="og:image:alt" content={APP_NAME_DISPLAY} />
        {/* Image carrée : la petite carte (« summary ») ; la grande attend une image 1200 × 630. */}
        <meta name="twitter:card" content="summary" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <ScrollViewStyleReset />
        <style>{ANNEAU_DE_FOCUS}</style>
        <style>{CHAMP_SANS_BANDE + FOND_AVANT_APP}</style>
      </head>
      <body>
        <noscript>{fr.site.noscript}</noscript>
        {children}
      </body>
    </html>
  );
}
