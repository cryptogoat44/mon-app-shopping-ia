import { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { t } from "@/i18n";
import { color } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { CollectionsGrid } from "@/components/collections-grid";
import { LockIcon, SearchIcon } from "@/components/icons";
import { HeaderButton, HeaderHairline, PushedHeader, useScrolledUnder, type HeaderScrollProps } from "@/components/screen-header";
import { TextTabs } from "@/components/text-tabs";
import { WishlistPanel, type WishlistControls } from "@/components/wishlist-panel";
import { SavedPostsGrid } from "@/components/saved-posts-grid";
import { ReceivedPieces, useReceivedPieces } from "@/components/received-pieces";
import { AppRefreshControl } from "@/components/refresh-control";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";
import { useBackGesture } from "@/lib/use-back-gesture";
import { availableSections, openedCollection, parseSavedHubParams, savedSectionLabel, shownSection, type SavedSection } from "@/lib/saved-hub";

// Enregistrements (croquis 40 « Un seul endroit pour ce qu'on garde », validé par le fondateur le 16 décembre 2026) :
// un écran poussé, ouvert depuis Profil › Envies ; le titre au milieu, les onglets dessous (une rangée, qui défile de côté
// en très grand texte) :
// - Pièces : les Envies (components/wishlist-panel.tsx) ; la loupe et « Qui voit vos Envies » (cadenas) dans la barre ;
// - Publications : les publications enregistrées (components/saved-posts-grid.tsx), quand le serveur les connaît (0048) ;
// - Collections : les couvertures de toutes les collections (components/collections-grid.tsx), avec les collections (0033) ;
// - Reçues : les pièces envoyées par d'autres membres (components/received-pieces.tsx).
// Le filet sous les onglets paraît quand la liste passe dessous (R32) ; la recherche monte en haut de l'écran et range la
// barre et les onglets (R5). Les anciennes adresses (/enregistrees, /pieces-recues) mènent ici.
// « ?section=collections&id=… » (croquis 57 : une couverture) : l'écran de cette collection, avec son nom en titre.
// « ?collection=… » (son menu « ••• ») : l'écran de ses seules publications.
export default function SavedHubScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string; collection?: string; id?: string }>();
  const target = parseSavedHubParams(params);
  const openCollection = openedCollection(params);
  const collectionsShown = availableSections(useCollectionsStatus()).includes("collections");
  if (!target) return <Redirect href="/profile" />;
  const onBack = () => (router.canGoBack() ? router.back() : router.replace("/profile"));
  if (target.collectionId) return <CollectionPosts key={target.collectionId} collectionId={target.collectionId} onBack={onBack} />;
  if (openCollection && collectionsShown) return <OpenedCollection key={openCollection} collectionId={openCollection} onBack={onBack} />;
  return <SavedHub requested={target.section} onBack={onBack} />;
}

function SavedHub({ requested, onBack }: { requested: SavedSection; onBack: () => void }) {
  const status = useCollectionsStatus();
  const sections = availableSections(status);
  // L'onglet choisi ; une nouvelle adresse (une notification, un lien) l'emporte sur l'ancien choix.
  const [chosen, setChosen] = useState<{ for: SavedSection; section: SavedSection }>({ for: requested, section: requested });
  const section = shownSection(chosen.for === requested ? chosen.section : requested, sections);
  // Les nouveautés des Envies : la même copie que le Profil et la barre du bas (le bandeau des Pièces).
  const news = useWishAlertNews();
  // R32 : le filet sous les onglets, seulement quand la liste affichée passe dessous (remis à zéro en changeant d'onglet).
  const { scrolled, scrollProps, reset: hideHairline } = useScrolledUnder();
  // La recherche des Pièces ouverte (R5) : la barre et les onglets s'effacent, le champ monte en haut.
  const [searching, setSearching] = useState(false);
  // Lot 6 (point 66 : « jamais pendant une recherche en cours ») : pendant la recherche, revenir passe par « Annuler »
  // (R6), comme « Envoyer à… » ; sinon, le geste de l'écran (n'importe où à partir d'iOS 26, lib/back-gesture.ts).
  useBackGesture(!searching);
  // La loupe et le cadenas de la barre agissent dans le panneau des Pièces ; la loupe, seulement s'il y a des envies.
  const wishlist = useRef<WishlistControls>(null);
  const [searchable, setSearchable] = useState(true);

  function choose(next: SavedSection) {
    hideHairline();
    setSearching(false);
    setChosen({ for: requested, section: next });
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {searching ? null : (
        <>
          <PushedHeader
            onBack={onBack}
            title={t.savedHub.title}
            right={
              section === "pieces" ? (
                <>
                  <HeaderButton label={t.wishlist.privacyTitle} icon={<LockIcon tint={color.encre} />} onPress={() => wishlist.current?.openPrivacy()} testID="qui-voit-vos-envies" />
                  {searchable ? <HeaderButton label={t.wishlist.searchLabel} icon={<SearchIcon tint={color.encre} />} edge="search" onPress={() => wishlist.current?.openSearch()} testID="ouvrir-recherche-envies" /> : null}
                </>
              ) : undefined
            }
          />
          <View style={styles.tabsBar}>
            {/* Une seule rangée d'onglets, qui défile sur le côté quand elle ne tient pas (très grand texte). */}
            <TextTabs
              testID="enregistrements-onglets"
              label={t.savedHub.chipsLabel}
              options={sections.map((value) => ({ value, label: savedSectionLabel(value) }))}
              value={section}
              onChange={choose}
            />
            <HeaderHairline scrolled={scrolled} />
          </View>
        </>
      )}
      <View style={styles.body}>
        {section === "pieces" ? (
          <WishlistPanel
            place="pieces"
            news={news}
            onSearchChange={setSearching}
            scrollProps={scrollProps}
            onSeeAllCollections={() => choose("collections")}
            controls={wishlist}
            onSearchable={setSearchable}
          />
        ) : section === "collections" ? (
          <CollectionsGrid scrollProps={scrollProps} />
        ) : section === "posts" ? (
          <SavedPostsGrid collectionId={null} scrollProps={scrollProps} />
        ) : (
          <ReceivedSection scrollProps={scrollProps} />
        )}
      </View>
    </SafeAreaView>
  );
}

/** Une collection ouverte : ses envies, son nom et « ⌄ » dans la barre (dessinée par le panneau, qui la connaît). */
function OpenedCollection({ collectionId, onBack }: { collectionId: string; onBack: () => void }) {
  const news = useWishAlertNews();
  const { scrolled, scrollProps } = useScrolledUnder();
  const [searching, setSearching] = useState(false);
  useBackGesture(!searching);
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <WishlistPanel place="collection" initialCollectionId={collectionId} news={news} onBack={onBack} onSearchChange={setSearching} scrollProps={scrollProps} scrolled={scrolled} />
    </SafeAreaView>
  );
}

/** Reçues : les pièces reçues, lues seulement quand l'onglet est ouvert ; « tirer pour rafraîchir » (R24). */
function ReceivedSection({ scrollProps }: { scrollProps: HeaderScrollProps }) {
  const received = useReceivedPieces();
  return (
    <ScrollView {...scrollProps} contentContainerStyle={styles.grow} refreshControl={<AppRefreshControl refreshing={received.refreshing} onRefresh={() => void received.refresh()} />} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
      <ReceivedPieces list={received} />
    </ScrollView>
  );
}

/** Les publications enregistrées ajoutées à une de vos collections (son menu « ••• » : « Publications rangées ici »). */
function CollectionPosts({ collectionId, onBack }: { collectionId: string; onBack: () => void }) {
  const { scrolled, scrollProps } = useScrolledUnder();
  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      <PushedHeader onBack={onBack} title={t.savedPosts.listTitle} scrolled={scrolled} />
      <SavedPostsGrid collectionId={collectionId} scrollProps={scrollProps} />
    </SafeAreaView>
  );
}

const styles = themedStyles(() => ({
  screen: { flex: 1, backgroundColor: color.porcelaine },
  body: { flex: 1 },
  // Un écran vide se pose au milieu.
  grow: { flexGrow: 1 },
  // Croquis 40 : les onglets sous le titre ; la place du filet toujours là (rien ne saute, R32).
  tabsBar: { backgroundColor: color.porcelaine, paddingBottom: StyleSheet.hairlineWidth },
}));
