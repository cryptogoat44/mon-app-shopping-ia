import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { setActiveLocale } from "../src/i18n";
import { NEW_MEMBER_DAYS, dismissProfileCompletion, profileCompletion, profileCompletionDismissed, profileCompletionKey, type CompletionStore } from "../src/lib/profile-completion";
import { onSpotterEntryFocus, requestSpotterEntryFocus, takeSpotterEntryFocus } from "../src/lib/spotter-entry-focus";
import { missingFieldsText, missingProfileFields } from "../src/lib/signup-help";

// « Premier jour et navigation » (16 décembre 2026) : analyses « premier lancement » et « parcours », croquis 34
// (« Profil : onglets et premier jour ») et 36 (« Spotter le premier jour ») validés par le fondateur, et sa décision
// du même jour sur le « + » de la barre du bas (un menu natif : Spotter une pièce · Publier une photo · Ajouter à Mes
// achats), remplacée le même jour par les croquis 53 et 54 (Messages au milieu de la barre, publier depuis le Fil).
// Logique pure, et lecture du code des écrans (aucun rendu).

const SRC = join(__dirname, "../src");
/** Code sans ses commentaires. */
const code = (path: string) =>
  readFileSync(join(SRC, path), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

describe("premier écran : la page qui défile quand le texte est très grand (l'eau : tests/accueil-eau.test.ts)", () => {
  it("une page qui défile, mesurée (le nom) ; rien ne défile pour rien tant que tout tient", () => {
    const welcome = code("app/bienvenue.tsx");
    expect(welcome).toContain("<ScrollView");
    expect(welcome).toContain("onLayout={(event) => setViewport(event.nativeEvent.layout.height)}");
    expect(welcome).toContain("alwaysBounceVertical={false}");
    expect(welcome).toContain("<View style={styles.textBlock} onLayout={measureText}>");
    // L'eau se pose entre la barre du haut et le nom, tous deux mesurés ; elle s'efface si la page défile.
    expect(welcome).toContain("<Animated.View style={[styles.top, top]} onLayout={measureTop}>");
    expect(welcome).toContain("measured && !scrolls ? waterPlace(");
    expect(welcome).toContain("const scrolls = viewport > 0 && contentHeight > viewport + 1;");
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
    // Version 6 : en rouge, comme dans les Réglages ; le libellé ne grandit que tant qu'il tient sur la ligne.
    expect(footer).toContain('<Button variant="destructive" label={t.settings.signOut} onPress={askSignOut} loading={signingOut} maxFontSizeMultiplier={buttonLabelMaxScale(t.settings.signOut, contentWidth(width), "text")} style={styles.footerAction} />');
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
    // Version 6 : le nombre d'étapes après le titre, ce qui manque dessous ; VoiceOver lit les trois.
    expect(row).toContain("accessibilityLabel={`${t.profile.completeTitle}, ${step}, ${next}`}");
    expect(row).toContain('const next = completion.next === "photo" ? t.profile.completePhoto : t.profile.completeBio;');
    expect(row).toContain("<Text style={styles.detail}>{step}</Text>");
    expect(row).toContain("<Text style={styles.detail}>{next}</Text>");
    expect(row).toContain("main: { flex: 1, minHeight: size.touchTarget,");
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
  // Version 6 : les onglets du Profil sont devenus ceux de toute l'app.
  const tabs = code("components/text-tabs.tsx");

  it("une rangée d'onglets pour VoiceOver (et le site), chaque onglet son état, 44 pt ; serrés à gauche, jamais un mot coupé", () => {
    expect(code("components/profile-tabs.tsx")).toContain('export { TextTabs as ProfileTabs } from "@/components/text-tabs";');
    expect(tabs).toMatch(/accessibilityRole="tablist"\s+accessibilityLabel=\{label\}/);
    // Le titre ouvert du Fil est le titre de l'écran ; partout ailleurs, chaque mot est un onglet.
    expect(tabs).toContain('const titles = variant === "titles";');
    expect(tabs).toContain("const heading = titles && selected;");
    expect(tabs).toContain('accessibilityRole={heading ? "header" : TAB_ROLE}');
    expect(tabs).toContain("accessibilityState={{ selected }}");
    expect(tabs).toContain("aria-selected={heading ? undefined : selected}");
    expect(tabs).toContain("tab: { minHeight: size.touchTarget, minWidth: size.touchTarget,");
    // La rangée défile sur le côté quand elle ne tient pas ; un mot ne grandit que tant qu'il tient sur l'écran.
    expect(tabs).toMatch(/<ScrollView\s+ref=\{scroller\}\s+horizontal/);
    expect(tabs).toContain("wordSafeMaxScale(asOneWord(option.label), font.secondary, windowWidth - 2 * space.page)");
  });

  it("le trait de 1,5 pt glisse avec le pilote natif ; « Réduire les animations » : il paraît en fondu, sans glisser", () => {
    expect(tabs).toContain('const UNDERLINE_HEIGHT = Platform.OS === "web" ? 2 : PixelRatio.roundToNearestPixel(1.5);');
    expect(tabs).toContain('underline: { position: "absolute", left: 0, bottom: 4, width: UNDERLINE_BASE, height: UNDERLINE_HEIGHT,');
    expect(tabs).toContain("const useNativeDriver = Platform.OS !== \"web\";");
    expect(tabs).toContain("const slide = { duration: TAB_SLIDE_MS, easing: easing.standard, useNativeDriver };");
    expect(tabs).toContain("Animated.parallel([Animated.timing(x, { toValue: lineX, ...slide }), Animated.timing(scale, { toValue: toScale, ...slide })]).start();");
    // « Réduire les animations » : posé d'un coup sous le nouveau mot, puis le fondu, et l'effet s'arrête là.
    const reduced = tabs.slice(tabs.indexOf("if (!moved || reduceMotion) {"), tabs.indexOf("const slide = {"));
    expect(reduced).toContain("x.setValue(lineX);");
    expect(reduced).toMatch(/Animated\.timing\(opacity, \{ toValue: 1, duration: REDUCED_FADE_MS, easing: easing\.standard, useNativeDriver \}\)\.start\(\);\s*return;/);
    // Le Profil redessine sa rangée dans la liste de l'onglet choisi : la nouvelle rangée part de l'ancien onglet, et glisse.
    expect(tabs).toContain("const remembered = new Map<string, { widths: Record<string, number>; line: Line }>();");
    expect(tabs).toContain("x.setValue(before.x);");
    expect(code("app/(app)/(tabs)/profile/index.tsx")).toContain('memory="onglets-profil"');
    // La place de chaque onglet : la largeur mesurée de ceux d'avant.
    expect(tabs).toContain("Math.max(size.touchTarget, (widths[option.value] ?? 0) + 2 * half), start)");
    // Seules des propriétés que le pilote natif sait animer : la place (translateX), la largeur (scaleX) et l'opacité.
    expect(tabs).toContain("transform: [{ translateX: x }, { scaleX: scale }]");
    expect(tabs).not.toMatch(/Animated\.timing\(width|left: x/);
  });

  it("le petit toucher de la barre du bas (R17), jamais sur l'onglet déjà ouvert ; le Profil s'en sert, sans le refaire", () => {
    expect(tabs).toMatch(/if \(selected\) return;\s*if \(Platform\.OS === "ios"\) Haptics\.selectionAsync\(\)\.catch\(\(\) => \{\}\);\s*onChange\(option\.value\);/);
    const profile = code("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toContain("<ProfileTabs");
    expect(profile).not.toContain("<SegmentedChoice");
    expect(profile).not.toContain("selectionAsync");
  });
});

// Croquis 53 et 54 (validés par le fondateur le 16 décembre 2026), qui remplacent le menu du « + » de la barre décidé le
// même jour : Messages prend la place du milieu de la barre, et l'on publie depuis le Fil (le « + » en haut à droite
// ouvre directement « Nouvelle publication », sans menu). « Ajouter à Mes achats » n'a jamais sa place dans le Fil
// (« ça ne veut rien dire ») : il reste dans le Profil (Mes achats › « Ajouter une pièce ») et après « Je l'ai achetée ».
describe("plus de menu du « + » : publier depuis le Fil, ajouter à Mes achats depuis le Profil (croquis 53 et 54)", () => {
  it("refusé : le menu du « + » (son composant, ses textes) ; les catalogues n'en gardent rien", () => {
    expect(() => readFileSync(join(SRC, "components/plus-menu.tsx"), "utf8")).toThrow();
    expect("plusMenu" in fr.tabs).toBe(false);
    expect("plusMenu" in en.tabs).toBe(false);
    for (const file of ["app/(app)/(tabs)/_layout.tsx", "components/result-tab-bar.tsx", "components/tab-bar.tsx"]) {
      expect(code(file), file).not.toMatch(/PlusMenuButton|plusMenu|PublishDisk/);
    }
  });

  it("le « + » du Fil ouvre directement « Nouvelle publication » ; « Ajouter à Mes achats » reste au Profil et après « Je l'ai achetée »", () => {
    const feed = code("app/(app)/(tabs)/feed/index.tsx");
    // Version 6 : l'icône de barre commune (components/screen-header.tsx).
    expect(feed).toMatch(
      /<HeaderButton\s+label=\{t\.publish\.title\}\s+icon=\{<NewPostIcon size=\{HEADER_ICON_SIZE\} tint=\{color\.encre\} \/>\}\s+edge="newPost"\s+onPress=\{\(\) => router\.push\("\/post-item\/new"\)\}\s+testID="fil-nouvelle-publication"\s+\/>/
    );
    expect(feed).not.toContain('"/vault-item/new"');
    // Mes achats › « Ajouter une pièce » (l'écran vide du Profil), inchangé.
    const profile = code("app/(app)/(tabs)/profile/index.tsx");
    expect(profile).toMatch(/action=\{\{ label: t\.profile\.addPiece, onPress: openAddPiece \}\}/);
    expect(profile).toContain('"/vault-item/new"');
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
    expect(screen).toContain("list.current?.scrollToOffset({ offset: 0, animated: false });\n      linkInput.current?.focus();");
    expect(screen).toContain("<LinkEntry onHelp={entries.showLinkHelp} inputRef={linkInput} />");
    expect(code("components/link-entry.tsx")).toContain("ref={inputRef}");
  });

  it("appareil photo refusé : « Ouvrir les Réglages de l'iPhone » sous le message (R29), jamais sur le site", () => {
    const screen = code("app/(app)/(tabs)/index.tsx");
    expect(screen).toContain('{entries.message === t.cameraCapture.denied && Platform.OS !== "web" ? (');
    expect(screen).toContain("onPress={() => void Linking.openSettings().catch(() => {})}");
  });
});
