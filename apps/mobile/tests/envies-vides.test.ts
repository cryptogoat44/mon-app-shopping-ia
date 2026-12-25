import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { APP_NAME_DISPLAY } from "../src/constants/brand";

// Croquis 51 « Envies vides : donner envie de garder » (validé par le fondateur le 16 décembre 2026 ; analyse
// « expérience », n° 21 « un écran vide qui montre ce qu'on y gagne ») : les Envies vides montrent une envie fantôme et
// sa pastille « −20 % », le titre « Gardez une pièce, on surveille son prix », une phrase, et UNE action « Spotter une
// pièce ». La même idée, dans le modèle de l'écran vide commun (croquis 26 : une illustration muette, un titre, une
// phrase, UNE action), pour Activité (ce qui arrivera, puis les comptes à découvrir), Messages (« Nouveau message », du
// croquis 43), les Collections et Mes achats. Les écrans sont lus comme du texte (aucun rendu dans vitest).

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const NBSP = " ";

describe("Envies vides (croquis 51)", () => {
  const panel = read("components/wishlist-panel.tsx");
  const ghost = read("components/wish-ghost-card.tsx");

  it("l'écran vide commun, son illustration est l'envie fantôme ; UNE action, « Spotter une pièce », vers l'onglet Spotter", () => {
    expect(panel).toContain('import { WishGhostCard } from "@/components/wish-ghost-card";');
    expect(panel).toMatch(
      /<EmptyState\s+icon=\{<WishGhostCard \/>\}\s+title=\{t\.wishlist\.emptyTitle\}\s+message=\{t\.wishlist\.empty\}\s+action=\{\{ label: t\.wishlist\.emptyCta, onPress: \(\) => router\.push\("\/"\) \}\}\s+testID="envies-vides"\s+\/>/,
    );
    // L'illustration de l'écran vide reste muette pour VoiceOver : le titre et la phrase disent tout.
    expect(read("components/empty-state.tsx")).toContain('<View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">');
  });

  it("l'envie fantôme : la case 4:5 commune, le signet d'une pièce gardée, le mot de la baisse à côté du prix, deux traits", () => {
    expect(ghost).toContain("export const GHOST_DROP_PERCENT = 20;");
    expect(ghost).toContain("{t.retrouverPieces.tileDrop(GHOST_DROP_PERCENT)}");
    expect(ghost).toContain("tile: { aspectRatio: 4 / 5, backgroundColor: color.plinthe, borderRadius: radius.tile, ");
    // Version 6 : plus de pointillés ni de pastille posée sur la case : le signet plein, en bronze, de ce qu'on garde.
    expect(ghost).not.toContain("dashed");
    expect(ghost).toContain("<BookmarkIcon size={28} tint={color.signeMot} filled />");
    // Le mot de la baisse, à l'encre, sur la ligne du prix (après son trait).
    expect(ghost).toMatch(/<View style=\{styles\.priceRow\}>\s*<View style=\{\[styles\.line, styles\.linePrice\]\} \/>\s*<Text style=\{styles\.drop\} maxFontSizeMultiplier=\{DROP_MAX_SCALE\}>/);
    expect(ghost).toContain("drop: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.encre },");
    // Les traits : la couleur des squelettes.
    expect(ghost).toContain("line: { height: 8, borderRadius: radius.full, backgroundColor: color.plinthe },");
    // Les jetons seulement : aucune couleur écrite, aucune taille de texte à la main.
    expect(ghost).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(ghost).not.toMatch(/fontSize:\s*\d/);
    // Jamais touchable : un dessin, pas une envie.
    expect(ghost).not.toMatch(/<Pressable\b|onPress/);
  });

  it("les textes du croquis, en français et en anglais (« Garder » / « Save », le verbe des résultats)", () => {
    expect(fr.wishlist.emptyTitle).toBe("Gardez une pièce, on surveille son prix");
    expect(fr.wishlist.empty).toBe(`Touchez «${NBSP}Garder${NBSP}» sous un résultat${NBSP}: si son prix baisse, ${APP_NAME_DISPLAY} vous prévient.`);
    expect(fr.wishlist.emptyCta).toBe("Spotter une pièce");
    expect(en.wishlist.emptyTitle).toBe("Save a piece, we'll watch its price");
    expect(en.wishlist.empty).toBe(`Tap “Save” under a result: if its price drops, ${APP_NAME_DISPLAY} lets you know.`);
    expect(en.wishlist.emptyCta).toBe("Spot a piece");
    expect(fr.result.keep).toBe("Garder");
    expect(en.result.keep).toBe("Save");
    // La pastille s'écrit comme partout : « −20 % » (insécable) ; « −20% » en anglais.
    expect(fr.retrouverPieces.tileDrop(20)).toBe(`−20${NBSP}%`);
    expect(en.retrouverPieces.tileDrop(20)).toBe("−20%");
  });
});

describe("la même idée ailleurs, dans le modèle du croquis 26", () => {
  it("Activité : la phrase dit tout ce qui arrivera (baisses de prix comprises) ; dessous, les comptes à découvrir", () => {
    const activity = read("app/(app)/(tabs)/activite.tsx");
    const empty = activity.slice(activity.indexOf("ListEmptyComponent={"), activity.indexOf("ListFooterComponent={"));
    // Jamais sous des baisses de prix (croquis 30) : inchangé.
    expect(empty).toContain("drops.length > 0 ? null : (");
    expect(empty).toMatch(
      /<View style=\{styles\.empty\} testID="activite-vide">\s*<EmptyState[\s\S]*?message=\{t\.notifications\.emptyBody\}\s*action=\{\{ label: t\.feed\.emptyFind, onPress: \(\) => router\.push\("\/people-search"\) \}\}\s*\/>\s*<AccountSuggestions \/>\s*<\/View>/,
    );
    expect(activity).toContain('import { AccountSuggestions } from "@/components/account-suggestions";');
    expect(fr.notifications.emptyTitle).toBe("Rien de nouveau");
    expect(fr.notifications.emptyBody).toBe("Les j'aime, les abonnements, les commentaires et les baisses de prix de vos Envies apparaîtront ici.");
    expect(en.notifications.emptyBody).toBe("Likes, follows, comments and price drops on your Wishlist will show up here.");
  });

  it("Messages : UNE action, « Nouveau message » (croquis 43), le même choix de la personne que le crayon", () => {
    const messages = read("app/(app)/(tabs)/messages.tsx");
    const empty = messages.slice(messages.indexOf(") : isEmpty ? ("), messages.indexOf(") : (", messages.indexOf(") : isEmpty ? (")));
    expect(empty).toContain('action={{ label: t.messages.newMessage, onPress: () => router.push("/choisir-conversation"), testID: "messages-vide-nouveau" }}');
    // Plus besoin de passer par un profil : ni la recherche de profils, ni la phrase d'avant.
    expect(empty).not.toContain("/people-search");
    // Version 6 : plus court ; ce qu'on peut faire est dit, l'écran montre déjà que c'est vide.
    expect(fr.messages.emptyTitle).toBe("Aucune conversation");
    expect(fr.messages.emptyBody).toBe("Écrivez à un membre ou envoyez-lui une pièce.");
    expect(en.messages.emptyBody).toBe("Write to a member or send them a piece.");
    // « Nouveau message » reste la dernière clé de la section (tests/messages-plus-simples.test.ts).
    expect(Object.keys(fr.messages).at(-1)).toBe("newMessage");
  });

  it("Collections et Mes achats : la phrase montre ce qu'on y gagne ; leur action ne change pas", () => {
    const panel = read("components/wishlist-panel.tsx");
    expect(panel).toMatch(/title=\{t\.savedHub\.collectionsEmptyTitle\}\s+message=\{t\.savedHub\.collectionsEmpty\}\s+action=\{\{ label: t\.collections\.newCollection, onPress: \(\) => setCreating\(true\) \}\}/);
    expect(fr.savedHub.collectionsEmpty).toBe(`Un voyage, un mariage, une saison${NBSP}: réunissez vos envies par projet, et montrez-les à vos amis si vous le souhaitez.`);
    expect(en.savedHub.collectionsEmpty).toBe("A trip, a wedding, a season: group your wishes by project, and show them to your friends if you like.");
    const profile = read("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toMatch(/title=\{t\.profile\.emptyVaultTitle\}\s+message=\{t\.profile\.emptyVault\}\s+action=\{\{ label: t\.profile\.addPiece, onPress: openAddPiece \}\}/);
    expect(fr.profile.emptyVaultTitle).toBe("Aucun achat pour l'instant");
    expect(fr.profile.emptyVault).toBe("Vos pièces achetées, réunies ici avec leur photo, prêtes à montrer à vos amis ou à publier.");
    expect(en.profile.emptyVault).toBe("Your purchased pieces, all here with their photos, ready to show your friends or post.");
  });

  it("français : une insécable avant « : » dans chaque phrase changée ; « vous » partout", () => {
    const changed = [fr.wishlist.emptyTitle, fr.wishlist.empty, fr.notifications.emptyBody, fr.messages.emptyBody, fr.savedHub.collectionsEmpty, fr.profile.emptyVault];
    for (const text of changed) {
      expect(text, text).not.toMatch(/ [:;?!]/);
      // Les lettres accentuées comptent comme des lettres (« prêtes » ne contient pas « tes »).
      expect(text, text).not.toMatch(/(?<!\p{L})(?:tu|ton|ta|tes|toi)(?!\p{L})/iu);
    }
  });
});
