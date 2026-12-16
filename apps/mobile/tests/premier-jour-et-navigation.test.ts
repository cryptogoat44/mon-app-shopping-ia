import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { WELCOME_VISUAL_HEIGHT, WELCOME_VISUAL_MIN_HEIGHT, welcomeVisualHeight } from "../src/lib/welcome-layout";
import { NEW_MEMBER_DAYS, dismissProfileCompletion, profileCompletion, profileCompletionDismissed, profileCompletionKey, type CompletionStore } from "../src/lib/profile-completion";
import { onSpotterEntryFocus, requestSpotterEntryFocus, takeSpotterEntryFocus } from "../src/lib/spotter-entry-focus";
import { missingFieldsText, missingProfileFields } from "../src/lib/signup-help";

// « Premier jour et navigation » (16 décembre 2026) : analyses « premier lancement » et « parcours », croquis 34
// (« Profil : onglets et premier jour ») et 36 (« Spotter le premier jour ») validés par le fondateur, et sa décision
// du même jour sur le « + » de la barre du bas (un menu natif : Spotter une pièce · Publier une photo · Ajouter à Mes
// achats). Logique pure, et lecture du code des écrans (aucun rendu).

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("premier écran : il défile quand le texte est très grand", () => {
  it("l'image prend la place qui reste, entre la moitié et toute sa hauteur ; rien de mesuré : toute sa hauteur", () => {
    expect(WELCOME_VISUAL_HEIGHT).toBe(244);
    expect(WELCOME_VISUAL_MIN_HEIGHT).toBe(122);
    // Pas encore mesuré : le dessin entier (aucune image écrasée à la première image).
    expect(welcomeVisualHeight(0, 400)).toBe(244);
    // Tout tient (grand iPhone) : toute sa hauteur, jamais plus.
    expect(welcomeVisualHeight(750, 400)).toBe(244);
    // Petit écran ou texte agrandi : elle cède sa hauteur d'abord…
    expect(welcomeVisualHeight(600, 400)).toBe(200);
    // … jusqu'à la moitié ; au-delà, c'est la page qui défile.
    expect(welcomeVisualHeight(600, 560)).toBe(122);
  });

  it("une page qui défile, mesurée (le haut, le texte, le bas) ; rien ne défile pour rien tant que tout tient", () => {
    const welcome = code("app/bienvenue.tsx");
    expect(welcome).toContain("<ScrollView");
    expect(welcome).toContain("onLayout={(event) => setViewport(event.nativeEvent.layout.height)}");
    expect(welcome).toContain("alwaysBounceVertical={false}");
    for (const part of ['onLayout={measure("top")}', 'onLayout={measure("text")}', 'onLayout={measure("footer")}']) expect(welcome).toContain(part);
    expect(welcome).toContain("const visualHeight = welcomeVisualHeight(viewport, parts.top + parts.text + parts.footer + CENTER_PADDING * 2);");
    expect(welcome).toContain("<WelcomeVisual height={visualHeight} />");
    expect(welcome).toContain("pageContent: { flexGrow: 1 },");
    // Refusé : le milieu qui s'étirait sur un écran fixe (sans défilement, le grand texte était coupé).
    expect(welcome).not.toMatch(/center: \{ flex: 1,/);
  });
});

describe("« Dernière étape » : une sortie, la règle d'emblée, la raison d'un bouton grisé", () => {
  const screen = code("app/complete-profile.tsx");

  it("refusé : un écran sans sortie (R18) ; permis : « Aide » et « Se déconnecter » (après l'alerte au centre), en bas", () => {
    const footer = screen.slice(screen.indexOf("footer={"), screen.indexOf("<Text style={styles.title}"));
    expect(footer).toContain('<Button variant="tertiary" label={t.welcome.help} accessibilityLabel={t.help.entry} onPress={() => router.push("/aide")} />');
    expect(footer).toContain('<Button variant="tertiary" label={t.settings.signOut} onPress={askSignOut} loading={signingOut} />');
    expect(screen).toContain("confirmDestructive({");
    expect(screen).toContain("title: t.settings.signOutConfirm,");
  });

  it("la règle du nom d'utilisateur sous son champ dès le départ (« Visible par tous »), une erreur prend sa place", () => {
    expect(screen).toContain("accessibilityHint={t.completeProfile.usernameHint}");
    expect(screen).toContain("{usernameError ? null : (");
    expect(fr.completeProfile.usernameHint).toBe("3 à 20 caractères : lettres minuscules, chiffres et tiret bas (_). Visible par tous.");
    expect(en.completeProfile.usernameHint).toContain("Visible to everyone");
  });

  it("« Continuer » grisé dit ce qui manque, dessous et à VoiceOver", () => {
    expect(missingProfileFields({ username: "", displayName: "", needsConsents: false, ageChecked: false, consentChecked: false })).toEqual(["username", "displayName"]);
    expect(missingProfileFields({ username: "camille", displayName: "Camille", needsConsents: false, ageChecked: false, consentChecked: false })).toEqual([]);
    expect(missingProfileFields({ username: "camille", displayName: "  ", needsConsents: true, ageChecked: true, consentChecked: false })).toEqual(["displayName", "consent"]);
    setActiveLocale("fr");
    expect(missingFieldsText(["username", "displayName"])).toBe("Pour continuer, il reste à choisir un nom d'utilisateur et indiquer un nom affiché.");
    setActiveLocale("en");
    expect(missingFieldsText(["username"])).toBe("To continue, choose a username.");
    setActiveLocale("fr");
    expect(screen).toContain("accessibilityHint={missingText ?? undefined}");
    expect(screen).toContain("{missingText && !submitting ? (");
  });
});

describe("la pile des écrans de connexion ne grandit plus", () => {
  it("connexion ↔ inscription se remplacent ; « Mot de passe oublié » revient à la connexion déjà ouverte", () => {
    const signIn = code("app/sign-in.tsx");
    const signUp = code("app/sign-up.tsx");
    expect(signIn).toContain('router.replace("/sign-up")');
    expect(signIn).not.toContain('router.push("/sign-up")');
    expect(signUp).not.toContain('router.push("/sign-in")');
    expect(signUp).toContain('onSignIn={() => router.replace("/sign-in")}');
    expect(code("app/mot-de-passe-oublie.tsx")).toContain('router.dismissTo("/sign-in")');
  });
});

describe("croquis 34 : « Compléter votre profil » pour un nouveau membre", () => {
  const now = Date.parse("2026-12-16T10:00:00Z");
  const day = 24 * 60 * 60 * 1000;
  const fresh = { avatarUrl: null, bio: null, createdAt: new Date(now - day).toISOString() };

  it("la photo d'abord, puis la bio ; « 1 sur 2 », « 2 sur 2 » ; rien une fois complet", () => {
    expect(profileCompletion(fresh, now)).toEqual({ next: "photo", step: 1, total: 2 });
    expect(profileCompletion({ ...fresh, avatarUrl: "https://exemple.test/a.jpg" }, now)).toEqual({ next: "bio", step: 2, total: 2 });
    expect(profileCompletion({ ...fresh, bio: "Vintage" }, now)).toEqual({ next: "photo", step: 2, total: 2 });
    expect(profileCompletion({ ...fresh, avatarUrl: "https://exemple.test/a.jpg", bio: "Vintage" }, now)).toBeNull();
    // Une bio faite d'espaces ne compte pas.
    expect(profileCompletion({ ...fresh, avatarUrl: "x", bio: "   " }, now)?.next).toBe("bio");
  });

  it("refusé : un rappel pour un membre de longue date, ou sans profil ; permis : les 30 premiers jours", () => {
    expect(NEW_MEMBER_DAYS).toBe(30);
    expect(profileCompletion({ ...fresh, createdAt: new Date(now - 29 * day).toISOString() }, now)).not.toBeNull();
    expect(profileCompletion({ ...fresh, createdAt: new Date(now - 31 * day).toISOString() }, now)).toBeNull();
    expect(profileCompletion({ ...fresh, createdAt: "pas une date" }, now)).toBeNull();
    expect(profileCompletion(null, now)).toBeNull();
  });

  it("la croix la range pour ce compte, sur ce téléphone ; stockage illisible : elle ne revient pas sans fin", async () => {
    const values = new Map<string, string>();
    const store: CompletionStore = {
      getItem: vi.fn(async (key: string) => values.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => void values.set(key, value)),
    };
    expect(await profileCompletionDismissed(store, "u1")).toBe(false);
    await dismissProfileCompletion(store, "u1");
    expect(values.get(profileCompletionKey("u1"))).toBe("1");
    expect(await profileCompletionDismissed(store, "u1")).toBe(true);
    // Un autre compte sur le même téléphone : la sienne.
    expect(await profileCompletionDismissed(store, "u2")).toBe(false);
    expect(profileCompletionKey("u1")).toMatch(/^spotto\.[a-z-]+\.u1$/);
    const broken: CompletionStore = {
      getItem: async () => {
        throw new Error("stockage indisponible");
      },
      setItem: async () => {
        throw new Error("stockage plein");
      },
    };
    expect(await profileCompletionDismissed(broken, "u1")).toBe(true);
    await expect(dismissProfileCompletion(broken, "u1")).resolves.toBeUndefined();
  });

  it("la ligne : au-dessus des onglets, un bouton (ce qui manque), sa croix nommée, 44 pt ; les textes des deux langues", () => {
    const row = code("components/profile-completion-row.tsx");
    expect(row).toContain("onPress={completion.next === \"photo\" ? onAddPhoto : onAddBio}");
    expect(row).toContain("accessibilityLabel={`${t.profile.completeTitle}, ${detail}`}");
    expect(row).toContain("accessibilityLabel={t.profile.completeDismiss}");
    expect(row).toContain("close: { minWidth: size.touchTarget, minHeight: size.touchTarget,");
    expect(row).toContain("if (!userId || dismissed !== false || !completion) return null;");
    const profile = code("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toContain('<ProfileCompletionRow profile={profile} onAddPhoto={() => setPhotoOpen(true)} onAddBio={() => router.push("/edit-profile")} style={styles.completion} />');
    expect(profile.indexOf("<ProfileCompletionRow")).toBeLessThan(profile.indexOf("<ProfileTabs"));
    setActiveLocale("fr");
    expect(`${fr.profile.completeTitle} · ${fr.profile.completeStep(1, 2)} · ${fr.profile.completePhoto}`).toBe("Compléter votre profil · 1 sur 2 · Ajoutez une photo");
    expect(en.profile.completeStep(2, 2)).toBe("2 of 2");
  });
});

describe("croquis 34 : les onglets du profil, un trait qui glisse", () => {
  const tabs = code("components/profile-tabs.tsx");

  it("une rangée d'onglets pour VoiceOver (et le site), chaque onglet son état, 44 pt, toute la largeur", () => {
    expect(tabs).toContain('accessibilityRole="tablist" accessibilityLabel={label}');
    expect(tabs).toContain('accessibilityRole="tab"');
    expect(tabs).toContain("accessibilityState={{ selected }}");
    expect(tabs).toContain("aria-selected={selected}");
    expect(tabs).toContain("tab: { flex: 1, minHeight: size.touchTarget,");
  });

  it("le trait de 2 pt glisse avec le pilote natif ; « Réduire les animations » : il paraît en fondu, sans glisser", () => {
    expect(tabs).toContain("underline: { position: \"absolute\", bottom: 0, left: UNDERLINE_INSET, height: 2,");
    expect(tabs).toContain("const useNativeDriver = Platform.OS !== \"web\";");
    expect(tabs).toContain("animation = Animated.timing(x, { toValue: to, duration: duration.standard, easing: easing.standard, useNativeDriver });");
    expect(tabs).toContain("animation = Animated.timing(opacity, { toValue: 1, duration: REDUCED_FADE_MS, easing: easing.standard, useNativeDriver });");
    // Le Profil redessine sa rangée dans la liste de l'onglet choisi : la nouvelle rangée part de l'ancien onglet, et glisse.
    expect(tabs).toContain("const lastIndexOf = new Map<string, number>();");
    // Vague 6 : la place de chaque onglet (sa part de la largeur, ou sa place mesurée quand la rangée défile).
    expect(tabs).toContain("x.setValue(places[before] ?? to);");
    expect(tabs).toContain("scrolls ? (measured.key === fitKey ? measured.frames[at] : undefined) : tabWidth > 0 ? { x: at * tabWidth, width: tabWidth } : undefined");
    // Seules des propriétés que le pilote natif sait animer : la place (translateX) et l'opacité.
    expect(tabs).toContain("transform: [{ translateX: x }]");
    expect(tabs).not.toMatch(/Animated\.timing\(width|left: x/);
  });

  it("le petit toucher de la barre du bas (R17), jamais sur l'onglet déjà ouvert ; le Profil s'en sert, sans le refaire", () => {
    expect(tabs).toContain("if (selected) return;\n          if (Platform.OS === \"ios\") Haptics.selectionAsync().catch(() => {});");
    const profile = code("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toContain("<ProfileTabs");
    expect(profile).not.toContain("<SegmentedChoice");
    expect(profile).not.toContain("selectionAsync");
  });
});

describe("le « + » de la barre : un menu natif (décision du fondateur du 16 décembre 2026)", () => {
  const menu = code("components/plus-menu.tsx");

  it("trois lignes, dans l'ordre : Spotter une pièce, Publier une photo, Ajouter à Mes achats ; leurs écrans", () => {
    const order = ["t.tabs.plusMenu.spot", "t.tabs.plusMenu.publishPhoto", "t.tabs.plusMenu.addPurchase"].map((part) => menu.indexOf(part));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(menu).toContain('onPress: () => router.push("/post-item/new")');
    expect(menu).toContain('onPress: () => router.push("/vault-item/new")');
    expect(menu).toContain("requestSpotterEntryFocus();\n        onSpot();");
    expect([fr.tabs.plusMenu.spot, fr.tabs.plusMenu.publishPhoto, fr.tabs.plusMenu.addPurchase]).toEqual(["Spotter une pièce", "Publier une photo", "Ajouter à Mes achats"]);
    expect(en.tabs.plusMenu.addPurchase).toBe("Add to My purchases");
  });

  it("le menu commun (iPhone : celui d'iOS ; site : la feuille aux mêmes lignes), sur le disque du logo, nommé pour VoiceOver", () => {
    expect(menu).toContain("<ActionMenu label={t.tabs.plusMenu.label} actions={actions} testID={testID}>");
    expect(menu).toContain("<PublishDisk />");
    const actionMenu = code("components/action-menu.tsx");
    expect(actionMenu).toContain('if (Platform.OS === "ios") {');
    expect(actionMenu).toContain("<ActionSheet visible={open} onClose={() => setOpen(false)} title={title} actions={actions} />");
    expect(code("lib/native-menus.ts")).toContain('| "bag";');
  });

  it("le même « + » sur les onglets et sur les résultats ; « Spotter une pièce » : l'onglet Spotter (les résultats fermés d'abord)", () => {
    const layout = code("app/(app)/(tabs)/_layout.tsx");
    expect(layout).toContain('menuButtons={{ publish: <PlusMenuButton onSpot={() => router.navigate("/")} testID="menu-plus" /> }}');
    const resultBar = code("components/result-tab-bar.tsx");
    expect(resultBar).toContain('if (tab === "publish") return <PlusMenuButton key={tab} onSpot={() => closeSpotter(router)} testID="result-bar-publish" />;');
  });
});

describe("« Spotter une pièce » : le champ du lien prend la main", () => {
  beforeEach(() => {
    takeSpotterEntryFocus();
  });

  it("une demande attend Spotter, se prend une seule fois ; Spotter déjà à l'écran est prévenu", () => {
    expect(takeSpotterEntryFocus()).toBe(false);
    requestSpotterEntryFocus();
    expect(takeSpotterEntryFocus()).toBe(true);
    expect(takeSpotterEntryFocus()).toBe(false);
    const heard = vi.fn();
    const stop = onSpotterEntryFocus(heard);
    requestSpotterEntryFocus();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    requestSpotterEntryFocus();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("Spotter : en haut, la recherche refermée, le champ du lien touché ; à l'arrivée ou déjà là", () => {
    const screen = code("app/(app)/(tabs)/index.tsx");
    expect(screen).toContain("if (takeSpotterEntryFocus()) focusEntryRef.current();\n      return onSpotterEntryFocus(() => {");
    expect(screen).toContain("list.current?.scrollToOffset({ offset: 0, animated: false });\n    linkInput.current?.focus();");
    expect(screen).toContain("<LinkEntry onHelp={entries.showLinkHelp} inputRef={linkInput} />");
    expect(code("components/link-entry.tsx")).toContain("ref={inputRef}");
  });

  it("appareil photo refusé : « Ouvrir les Réglages de l'iPhone » sous le message (R29), jamais sur le site", () => {
    const screen = code("app/(app)/(tabs)/index.tsx");
    expect(screen).toContain('{entries.message === t.cameraCapture.denied && Platform.OS !== "web" ? (');
    expect(screen).toContain("onPress={() => void Linking.openSettings().catch(() => {})}");
  });
});
