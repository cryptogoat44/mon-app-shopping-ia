import { useRouter } from "expo-router";
import { t } from "@/i18n";
import { APP_NAME_DISPLAY } from "@/constants/brand";
import { Button } from "@/components/button";
import { ConnectingScreen, PageMessage } from "@/components/connecting";
import { SiteHeader } from "@/components/site-header";
import { WebTitle } from "@/components/web-title";

// La page introuvable (revue « site web » du 16 décembre 2026 ; croquis 38 « Page introuvable », validé par le
// fondateur le 16 décembre 2026 : « Aujourd'hui : une page de développeur noire, en anglais. Demain : le modèle d'écran
// vide (croquis 26), clair ou sombre, en français. »). Une adresse mal recopiée ou expirée, sur le site comme dans
// l'app (un lien qui ne mène nulle part) : le mot-symbole en haut. Version 6 : la forme de tous les messages pleine page
// (components/connecting.tsx) : le titre, une phrase, UNE action en bas, vers l'accueil. Le titre de l'onglet le dit aussi.
// Sert aussi pour /_sitemap (app/_sitemap.tsx) : la liste de tous les écrans de l'app (dont ceux de développement et
// de modération) n'est plus publique.
export function NotFoundScreen() {
  const router = useRouter();
  return (
    <ConnectingScreen
      header={
        <>
          <WebTitle title={`${t.site.notFoundTab} — ${APP_NAME_DISPLAY}`} />
          <SiteHeader />
        </>
      }
      actions={<Button fullWidth label={t.site.notFoundHome} onPress={() => router.replace("/")} />}
    >
      <PageMessage title={t.site.notFoundTitle} body={t.site.notFoundBody} />
    </ConnectingScreen>
  );
}
