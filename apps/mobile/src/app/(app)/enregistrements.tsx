import { useState } from "react";
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { t } from "@/i18n";
import { color, space } from "@/theme/tokens";
import { themedStyles } from "@/theme/themed-styles";
import { PushedHeader, useScrolledUnder } from "@/components/screen-header";
import { SegmentedChoice } from "@/components/segmented-choice";
import { WishlistPanel } from "@/components/wishlist-panel";
import { SavedPostsGrid } from "@/components/saved-posts-grid";
import { ReceivedPieces, useReceivedPieces } from "@/components/received-pieces";
import { AppRefreshControl } from "@/components/refresh-control";
import { useCollectionsStatus } from "@/lib/use-collections-status";
import { useWishAlertNews } from "@/lib/use-wish-alert-news";
import { useBackGesture } from "@/lib/use-back-gesture";
import { availableSections, openedCollection, parseSavedHubParams, savedSectionLabel, shownSection, type SavedSection } from "@/lib/saved-hub";

// Enregistrements (croquis 40 « Un seul endroit pour ce qu'on garde », validé par le fondateur le 16 décembre 2026 ;
// analyse « expérience », point 19 : huit endroits pour ce qu'on garde, et un signet qui voulait dire deux choses).
// Comme les « Enregistrements » d'Instagram : ouvert depuis Profil › Envies (l'entrée sous le signet), un écran poussé
// (« ‹ » et le geste de retour, R6 et R11 : n'importe où à partir d'iOS 26, lot 6 ; le titre à gauche, comme sur le
// croquis), puis une
// rangée de puces (le choix compact commun, R14 ; une seule rangée, qui défile sur le côté en très grand texte) :
// - Pièces : les Envies, ce que « Garder » met de côté (le panneau des Envies du Profil, components/wishlist-panel.tsx :
//   recherche, tri, total, cloches, nouveautés, appui long) ;
// - Publications : les publications enregistrées par leur signet (components/saved-posts-grid.tsx) ; seulement quand
//   le serveur les connaît (migration 0048) ;
// - Collections : une collection à la fois (ses envies, ses puces, « Nouvelle collection », son menu « ••• » : qui la
//   voit, ses publications, « Gérer ») ; seulement avec les collections sur le serveur (migration 0033) ;
// - Reçues : les pièces envoyées par d'autres membres (components/received-pieces.tsx).
// Rien ne change dans les données : ce sont les écrans d'avant, réunis. Les anciennes adresses (/enregistrees,
// /pieces-recues) mènent ici. Le filet sous la rangée de puces paraît quand la liste passe dessous (R32) ; la recherche
// des Pièces monte en haut de l'écran et range la barre et les puces (R5), comme sur le Profil.
// « ?collection=… » (le menu d'une collection : ses publications) : l'écran de ces seules publications, sans puces,
// comme avant (titre « Publications enregistrées », le nom de la collection en tête de la grille).
// Croquis 57 « Les Collections dans Envies » (validé par le fondateur le 16 décembre 2026) : « ?section=collections&id=… »
// (une carte de la rangée « Mes collections » des Envies) ouvre la puce Collections sur cette collection.
export default function SavedHubScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ section?: string; collection?: string; id?: string }>();
  const target = parseSavedHubParams(params);
  const openCollection = openedCollection(params);
  if (!target) return <Redirect href="/profile" />;
  const onBack = () => (router.canGoBack() ? router.back() : router.replace("/profile"));
  if (target.collectionId) return <CollectionPosts key={target.collectionId} collectionId={target.collectionId} onBack={onBack} />;
  return <SavedHub requested={target.section} openCollection={openCollection} onBack={onBack} />;
}

type ScrollProps = { onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number };

function SavedHub({ requested, openCollection, onBack }: { requested: SavedSection; openCollection: string | null; onBack: () => void }) {
  const status = useCollectionsStatus();
  const sections = availableSections(status);
  // La puce choisie ; une nouvelle adresse (une notification, un lien) l'emporte sur l'ancien choix.
  const [chosen, setChosen] = useState<{ for: SavedSection; section: SavedSection }>({ for: requested, section: requested });
  const section = shownSection(chosen.for === requested ? chosen.section : requested, sections);
  // Les nouveautés des Envies : la même copie que le Profil et la barre du bas (le bandeau des Pièces).
  const news = useWishAlertNews();
  // R32 : le filet sous les puces, seulement quand la liste affichée passe dessous (remis à zéro en changeant de puce).
  const [scrolled, setScrolled] = useState(false);
  const scrollProps: ScrollProps = { onScroll: (event) => setScrolled(event.nativeEvent.contentOffset.y > 0), scrollEventThrottle: 16 };
  // La recherche des Pièces ouverte (R5) : la barre et les puces s'effacent, le champ monte en haut.
  const [searching, setSearching] = useState(false);
  // Lot 6 (point 66 : « jamais pendant une recherche en cours ») : pendant la recherche, revenir passe par « Annuler »
  // (R6), comme « Envoyer à… » ; sinon, le geste de l'écran (n'importe où à partir d'iOS 26, lib/back-gesture.ts).
  useBackGesture(!searching);
  // Croquis 57 : la collection montrée d'abord dans la puce Collections : celle de l'adresse, ou la carte touchée dans
  // la rangée « Mes collections » de la puce Pièces (qui passe sur place à la puce Collections).
  const [picked, setPicked] = useState<{ for: string | null; id: string | null } | null>(null);
  const collectionToOpen = picked && picked.for === openCollection ? picked.id : openCollection;

  function choose(next: SavedSection) {
    setScrolled(false);
    setSearching(false);
    setChosen({ for: requested, section: next });
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "left", "right"]}>
      {searching ? null : (
        <>
          <PushedHeader onBack={onBack} title={t.savedHub.title} align="leading" />
          <View style={[styles.chipsBar, scrolled ? styles.chipsBarScrolled : null]}>
            {/* Une seule rangée de puces, qui défile sur le côté quand elle ne tient pas (très grand texte) ; le petit
                toucher (R17) vient du choix commun. */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} alwaysBounceHorizontal={false} scrollsToTop={false} contentContainerStyle={styles.chips} testID="puces-enregistrements" showsVerticalScrollIndicator={false}>
              <SegmentedChoice
                compact
                label={t.savedHub.chipsLabel}
                options={sections.map((value) => ({ value, label: savedSectionLabel(value) }))}
                value={section}
                onChange={choose}
              />
            </ScrollView>
          </View>
        </>
      )}
      <View style={styles.body}>
        {/* Une liste par puce (`key` : Pièces et Collections, le même panneau, repartent chacune de zéro). */}
        {section === "pieces" ? (
          <WishlistPanel
            key="pieces"
            place="pieces"
            news={news}
            onSearchChange={setSearching}
            scrollProps={scrollProps}
            onOpenCollection={(id) => {
              setPicked({ for: openCollection, id });
              choose("collections");
            }}
          />
        ) : section === "collections" ? (
          <WishlistPanel key={`collections-${collectionToOpen ?? ""}`} place="collections" initialCollectionId={collectionToOpen} news={news} onSearchChange={setSearching} scrollProps={scrollProps} />
        ) : section === "posts" ? (
          <SavedPostsGrid collectionId={null} scrollProps={scrollProps} />
        ) : (
          <ReceivedSection scrollProps={scrollProps} />
        )}
      </View>
    </SafeAreaView>
  );
}

/** Reçues : les pièces reçues, lues seulement quand la puce est ouverte ; « tirer pour rafraîchir » (R24). */
function ReceivedSection({ scrollProps }: { scrollProps: ScrollProps }) {
  const received = useReceivedPieces();
  return (
    <ScrollView {...scrollProps} refreshControl={<AppRefreshControl refreshing={received.refreshing} onRefresh={() => void received.refresh()} />} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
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
  // Croquis 40 : les puces sous le titre, 16 pt de marge (R19) ; la place du filet toujours là (rien ne saute, R32).
  chipsBar: { backgroundColor: color.porcelaine, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.porcelaine },
  chipsBarScrolled: { borderBottomColor: color.filet },
  chips: { paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.sm },
}));
