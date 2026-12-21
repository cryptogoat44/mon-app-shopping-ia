import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { wallPosition } from "../src/lib/welcome-wall";

// Build 11 (décision du fondateur du 14 décembre 2026, « Oui c'est validé pour le reste ») : croquis 9 et 13
// « Connexion » (clavier ouvert, clavier fermé) et 16 « Premier écran ». Pas de rendu de composants ici
// (vitest.config.ts) : l'affichage se vérifie en lisant les fichiers.
const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");

const authForm = read("components/auth-form.tsx");
// Charte d'homogénéité (R8, R9, décision du 16 décembre 2026) : le champ des écrans de connexion est devenu LE champ de
// l'app (components/text-field.tsx ; `AuthField` en est l'autre nom), et leurs boutons LE bouton commun
// (components/button.tsx). Les règles des croquis 9 et 13 se lisent maintenant là.
const textField = read("components/text-field.tsx");
const button = read("components/button.tsx");
const tokens = read("theme/tokens.ts");
const signIn = read("app/sign-in.tsx");
const signUp = read("app/sign-up.tsx");
const forgot = read("app/mot-de-passe-oublie.tsx");
const reset = read("app/nouveau-mot-de-passe.tsx");
const welcome = read("app/bienvenue.tsx");
// Croquis 55 « Écran d'accueil », piste C (validée par le fondateur le 16 décembre 2026, version simple) : le mur de
// tuiles unies remplace les trois cartes illustrées (retour du build 11 n° 15, « très laides »).
const wall = read("components/welcome-wall.tsx");

const AUTH_SCREENS = { "sign-in": signIn, "sign-up": signUp, "mot-de-passe-oublie": forgot, "nouveau-mot-de-passe": reset };

describe("connexion : le contenu en haut dès la première image, rien ne bouge quand le clavier s'ouvre", () => {
  it("refusé : un écran centré dans un KeyboardAvoidingView (tout remontait) ; permis : la page commune, accrochée en haut", () => {
    for (const [name, source] of Object.entries(AUTH_SCREENS)) {
      expect(source, name).not.toContain("KeyboardAvoidingView");
      expect(source, name).not.toMatch(/justifyContent: "center"[^\n]*paddingHorizontal: space\.xl/);
      expect(source, name).toContain("<AuthScreen");
    }
    // La liste n'ajuste que sa marge basse au clavier (iPhone) ; un toucher sur un bouton passe, clavier ouvert.
    const scroll = authForm.slice(authForm.indexOf("<ScrollView"), authForm.indexOf("</ScrollView>"));
    expect(scroll).toContain("automaticallyAdjustKeyboardInsets");
    expect(scroll).toContain('keyboardShouldPersistTaps="handled"');
    // Charte d'homogénéité (R19, 16 décembre 2026) : 16 pt de marge, comme tous les écrans (le contenu s'aligne sur la
    // flèche de retour) ; glisser la page range le clavier (R24).
    expect(authForm).toMatch(/content: \{ paddingHorizontal: space\.md, paddingTop: space\.md,/);
    expect(scroll).toContain('keyboardDismissMode="on-drag"');
    expect(authForm).not.toMatch(/content: \{[^\n]*justifyContent: "center"/);
  });

  it("le pied est posé en bas, hors de la liste ; sous le clavier ouvert, VoiceOver ne s'y arrête plus", () => {
    expect(authForm.indexOf("{footer && !footerUnderForm ? (")).toBeGreaterThan(authForm.indexOf("</ScrollView>"));
    // Site, sur un ordinateur seulement (revue « site web » du 16 décembre 2026) : le pied suit le formulaire, dans la
    // liste ; sur le téléphone (et l'iPhone, toujours « phone »), il reste en bas.
    const scroll = authForm.slice(authForm.indexOf("<ScrollView"), authForm.indexOf("</ScrollView>"));
    expect(scroll).toContain("{footer && footerUnderForm ? <View style={styles.footerUnderForm}>{footer}</View> : null}");
    expect(authForm).toContain('const footerUnderForm = useSiteLayout() !== "phone";');
    expect(authForm).toContain("accessibilityElementsHidden={keyboardShown}");
    expect(authForm).toContain('importantForAccessibility={keyboardShown ? "no-hide-descendants" : "auto"}');
    expect(authForm).toContain('Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow"');
  });

  it("champ plein et arrondi : 52 pt, coins de 12, surface et filet fin ; touché, bord à l'encre", () => {
    // Les hauteurs et le rayon sont ceux de toute l'app (theme/tokens.ts) ; AuthField est le champ commun.
    expect(tokens).toMatch(/^\s+field: 52, \/\/ champ de saisie \(R8\)/m);
    expect(tokens).toMatch(/^\s+field: 12, \/\/ champ de saisie et de recherche/m);
    expect(authForm).toContain("export const AUTH_FIELD_HEIGHT = size.field;");
    expect(authForm).toContain('export { TextField as AuthField } from "@/components/text-field";');
    const field = textField.slice(textField.indexOf("  field: {"), textField.indexOf("  fieldFocused:"));
    // 52 pt au moins : le champ grandit avec « Texte plus grand » ; refusé : une hauteur fixe qui rogne le texte.
    expect(field).toContain("minHeight: size.field,");
    expect(textField).not.toMatch(/[{ ,]height: size\.field/);
    expect(field).toContain("borderRadius: radius.field,");
    expect(field).toContain("backgroundColor: color.surface,");
    expect(field).toContain("borderWidth: StyleSheet.hairlineWidth,");
    expect(field).toContain("borderColor: color.filet,");
    expect(textField).toContain("fieldFocused: { borderWidth: 1, borderColor: color.encre },");
    expect(textField).toContain("style={[styles.field, focused ? styles.fieldFocused : null, invalid ? styles.fieldInvalid : null, multiline ? styles.fieldMultiline : null]}");
  });

  it("le libellé écrit dans le champ vide, et toujours lu par VoiceOver ; refusé : un champ sans nom", () => {
    expect(textField).toContain("placeholder={label}");
    expect(textField).toContain("accessibilityLabel={label}");
    expect(textField).toContain("placeholderTextColor={color.acier}");
    // Le clavier suit le thème de l'app (croquis 9 : clavier sombre en thème sombre), comme celui des messages.
    expect(textField).toContain("keyboardAppearance={getActiveScheme()}");
    // L'écran ne peut pas les remplacer par autre chose.
    expect(textField).toMatch(/Omit<TextInputProps, "style" \| "placeholder" \| "placeholderTextColor" \| "accessibilityLabel" \| "secureTextEntry">/);
    for (const [name, source] of Object.entries(AUTH_SCREENS)) {
      expect(source, name).not.toMatch(/<TextInput\s/);
      expect(source, name).toMatch(/<AuthField\s+label=\{t\./);
    }
  });

  it("remplissage automatique gardé : identifiant et mot de passe (barre des mots de passe d'iOS), nouveau mot de passe, e-mail", () => {
    expect(signIn).toMatch(/textContentType="username"\s+autoComplete="username"/);
    expect(signIn).toMatch(/secure\s+inputRef=\{passwordRef\}\s+textContentType="password"\s+autoComplete="current-password"/);
    expect(signUp).toMatch(/textContentType="newPassword"\s+autoComplete="new-password"/);
    expect(reset.match(/textContentType="newPassword"/g)).toHaveLength(2);
    expect(forgot).toMatch(/textContentType="emailAddress"\s+autoComplete="email"/);
    for (const source of [signIn, signUp, forgot]) expect(source).toContain('keyboardType="email-address"');
  });

  it("« Suivant » du clavier de l'e-mail passe au mot de passe ; « Aller » se connecte, seulement quand le bouton le permet", () => {
    expect(signIn).toMatch(/returnKeyType="next"\s+submitBehavior="submit"\s+onSubmitEditing=\{\(\) => passwordRef\.current\?\.focus\(\)\}/);
    expect(signIn).toMatch(/returnKeyType="go"\s+onSubmitEditing=\{\(\) => \{\s+if \(!ctaDisabled\) void handleSignIn\(\);/);
  });

  it("« Mot de passe oublié ? » à droite, sous le mot de passe ; « Se connecter » sur toute la largeur, sous lui", () => {
    const password = signIn.indexOf("label={t.auth.password}");
    const forgotLink = signIn.indexOf('<Link href="/mot-de-passe-oublie" asChild>');
    const cta = signIn.indexOf("label={t.auth.signIn.cta}");
    expect(password).toBeGreaterThan(-1);
    expect(forgotLink).toBeGreaterThan(password);
    expect(cta).toBeGreaterThan(forgotLink);
    expect(signIn).toMatch(/forgot: \{ alignSelf: "flex-end",/);
    // Charte d'homogénéité (R9) : « Se connecter » est LE bouton commun, plein, sur toute la largeur ; occupé, la roue
    // dans le bouton (même largeur) et VoiceOver lit « Connexion… ».
    const ctaButton = signIn.slice(signIn.lastIndexOf("<Button", cta), signIn.indexOf("/>", cta));
    for (const part of ['variant="primary"', "fullWidth", "loading={submitting}", "disabled={missing}", "onPress={handleSignIn}", "accessibilityLabel={submitting ? t.auth.signIn.ctaLoading : undefined}"]) {
      expect(ctaButton, part).toContain(part);
    }
    expect(signIn).toContain("const missing = !email || !password || !robot.ready;");
    expect(signIn).not.toMatch(/cta: \{[^\n]*alignSelf/);
    // Le bouton plein commun : encre, rayon de 10, 50 pt au moins, 16 pt demi-gras.
    expect(button).toContain("primary: { backgroundColor: color.vert },");
    expect(button).toMatch(/base: \{[^\n]*borderRadius: radius\.md,/);
    expect(button).toContain("regular: { minHeight: size.button,");
    expect(button).toMatch(/label: \{ fontSize: font\.button, lineHeight: lineHeight\.button, fontWeight: weight\.semibold,/);
  });

  it("en bas : « Pas encore de compte ? » et le bouton encadré « Créer un compte » (vers l'inscription) ; l'inscription a l'inverse", () => {
    const footer = signIn.slice(signIn.indexOf("footer={"), signIn.indexOf("</AuthScreen>"));
    expect(footer).toContain("{t.auth.signIn.noAccount}");
    // Charte d'homogénéité (R9) : le bouton encadré commun, vers l'inscription.
    // Analyse « parcours » (16 décembre 2026) : l'un REMPLACE l'autre (la pile reste « Bienvenue → un écran ») ; refusé :
    // empiler inscription → connexion → inscription…
    expect(footer).toContain('<Button variant="secondary" fullWidth label={t.auth.signIn.createAccount} onPress={() => router.replace("/sign-up")} />');
    expect(signIn).not.toContain('router.push("/sign-up")');
    expect(button).toContain("secondary: { borderWidth: 1, borderColor: color.filet },");
    const signUpFooter = signUp.slice(signUp.indexOf("footer={"), signUp.indexOf("<Text style={styles.title}", signUp.indexOf("footer={")));
    expect(signUpFooter).toContain("{t.auth.signUp.hasAccount}");
    // Charte d'homogénéité (R9) : le même bouton encadré commun, vers la connexion.
    expect(signUpFooter).toContain('<Button variant="secondary" fullWidth label={t.auth.signIn.cta} onPress={() => router.replace("/sign-in")} />');
    expect(signUp).not.toContain('router.push("/sign-in")');
    // « Vérifiez votre boîte mail » : « ‹ » rouvre le formulaire (corriger l'adresse) ; « Retour à la connexion » remplace.
    expect(signUp).toContain("<AuthScreen onBack={() => setConfirmationSentAt(null)}>");
    expect(signUp).toContain('onPress={() => router.replace("/sign-in")} style={styles.link} />');
    // « Mot de passe oublié » envoyé : retour à la connexion déjà ouverte dessous, jamais un second exemplaire.
    expect(forgot).toContain('onPress={() => router.dismissTo("/sign-in")}');
    expect(forgot).not.toContain('<Button fullWidth label={t.auth.forgot.back} onPress={() => router.replace("/sign-in")}');
    // Le lien du nouveau mot de passe : une sortie dans tous les états sauf le formulaire (vérification comprise).
    expect(reset).toContain('const leave = phase === "ready" ? undefined : () => router.replace("/");');
    expect([fr.auth.signIn.noAccount, fr.auth.signIn.createAccount, fr.auth.signUp.hasAccount]).toEqual(["Pas encore de compte ?", "Créer un compte", "Déjà un compte ?"]);
    expect([en.auth.signIn.noAccount, en.auth.signIn.createAccount, en.auth.signUp.hasAccount]).toEqual(["No account yet?", "Create an account", "Already have an account?"]);
  });

  it("chaque champ de mot de passe a l'œil (connexion, inscription, nouveau mot de passe) ; jamais l'e-mail", () => {
    expect(signIn.match(/\n\s+secure\n/g)).toHaveLength(1);
    expect(signUp.match(/\n\s+secure\n/g)).toHaveLength(1);
    expect(reset.match(/\n\s+secure\n/g)).toHaveLength(2);
    expect(forgot).not.toMatch(/\n\s+secure\n/);
    expect(textField).toContain("{secure ? (");
  });
});

describe("premier écran : langue et « Aide » en haut, l'image et le nom, puis les deux entrées", () => {
  it("refusé : l'adresse de contact écrite sur l'écran ; permis : « Aide » ouvre « Aide et contact », sans compte", () => {
    expect(welcome).not.toMatch(/CONTACT_EMAIL|ContactEntry|contact-entry|mailto/);
    const help = welcome.slice(welcome.indexOf("<Pressable accessibilityRole=\"link\" accessibilityLabel={t.help.entry}"), welcome.indexOf("</Pressable>", welcome.indexOf("accessibilityLabel={t.help.entry}")));
    expect(help).toContain('onPress={() => router.push("/aide")}');
    expect(help).toContain("{t.welcome.help}");
    // Le nom lu contient le mot affiché (« Aide » dans « Aide et contact ») : la commande vocale le retrouve.
    expect(fr.help.entry.startsWith(fr.welcome.help)).toBe(true);
    expect(en.help.entry.startsWith(en.welcome.help)).toBe(true);
    // « Aide » est dans la barre du haut, avec la langue, avant le nom (croquis 55 : le mur est derrière tout l'écran).
    expect(welcome.indexOf("<SegmentedChoice")).toBeLessThan(welcome.indexOf("accessibilityLabel={t.help.entry}"));
    expect(welcome.indexOf("accessibilityLabel={t.help.entry}")).toBeLessThan(welcome.indexOf('<Wordmark size="large" heading />'));
  });

  it("la langue en pastilles compactes : 32 pt dessinés, 44 pt sous le doigt", () => {
    expect(welcome).toMatch(/<SegmentedChoice\s+compact\s/);
    const choice = read("components/segmented-choice.tsx");
    expect(choice).toContain("const COMPACT_HIT_SLOP = { top: 6, bottom: 6 };");
    expect(choice).toMatch(/pillCompact: \{ minHeight: 32,/);
    expect(choice).toContain("hitSlop={compact ? COMPACT_HIT_SLOP : undefined}");
  });

  it("le mur derrière, puis le mot-symbole et la phrase ; en bas « Créer un compte » pleine, « J'ai déjà un compte » encadrée, puis les documents", () => {
    const order = ["<WelcomeWall", "<SegmentedChoice", "<View style={styles.wallSpace} />", '<Wordmark size="large" heading />', "{t.welcome.explain}", "{t.welcome.cta}", "{t.welcome.login}", "{t.welcome.terms}", "{t.welcome.privacy}"].map((part) => welcome.indexOf(part));
    expect(order.every((index) => index > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Charte d'homogénéité (R9, 16 décembre 2026) : LE bouton commun, plein puis encadré, à la hauteur de ceux de la
    // connexion (refusé : des boutons à l'écran, de 52 pt).
    expect(welcome).toContain('<Button fullWidth label={t.welcome.cta} onPress={() => router.push("/sign-up")} />');
    expect(welcome).toContain('<Button variant="secondary" fullWidth label={t.welcome.login} onPress={() => router.push("/sign-in")} />');
    expect(welcome).not.toMatch(/\n  (cta|secondary): \{/);
    // Une seule petite ligne pour les documents : deux liens, l'aide est en haut.
    const legal = welcome.slice(welcome.indexOf("<View style={styles.legalRow}>"), welcome.indexOf("</View>", welcome.indexOf("<View style={styles.legalRow}>")));
    expect(legal.match(/accessibilityRole="link"/g)).toHaveLength(2);
    expect(legal).not.toContain("t.help.entry");
    expect([fr.welcome.cta, fr.welcome.login, fr.welcome.help]).toEqual(["Créer un compte", "J'ai déjà un compte", "Aide"]);
    expect([en.welcome.cta, en.welcome.login, en.welcome.help]).toEqual(["Create an account", "I already have an account", "Help"]);
  });

  it("croquis 55 : plus d'image illustrée ; le mur de tuiles unies, aux teintes du thème, sans image ni couleur écrite en dur, sauté par VoiceOver", () => {
    // Refusé : les trois cartes illustrées (components/welcome-visual.tsx, retirées) et toute image sur ce mur.
    expect(welcome).not.toMatch(/WelcomeVisual|welcome-visual|welcome-layout/);
    expect(wall).not.toMatch(/require\(|<Image\b|expo-image|\.png|\.jpe?g/);
    expect(wall).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
    expect(wall).toContain('pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden');
    // Des teintes de noir, gris et blanc, des jetons (les deux thèmes) ; des tuiles unies, aux coins des cartes.
    expect(wall).toContain('const TINTS: readonly (keyof Palette)[] = ["encre", "nuitFilet", "brume", "plinthe", "acierSurPlinthe", "filet"];');
    expect(wall).toContain("backgroundColor: color[TINTS[tint] ?? \"filet\"]");
    expect(wall).toMatch(/tile: \{ borderRadius: radius\.card,/);
    // Sous un voile de la couleur du fond (react-native-svg) : le texte ne se pose jamais sur une tuile visible.
    expect(wall).toContain('from "react-native-svg"');
    expect(wall).toContain("stopColor={color.porcelaine}");
  });

  it("croquis 55 : toujours en mouvement, lent et sans fin, au fil de l'affichage ; immobile avec « Réduire les animations »", () => {
    expect(wall).toContain('const useNativeDriver = Platform.OS !== "web";');
    expect(wall).toContain("Animated.loop(Animated.timing(progress, { toValue: 1, duration: durationMs, easing: linear, useNativeDriver }))");
    expect(wall).toContain("moving={focused && !reduceMotion}");
    // Arrêté (Réduire les animations, écran recouvert) : il ne bouge plus, et reprend où il en était.
    expect(wall).toContain("progress.stopAnimation();");
    // La colonne est écrite deux fois : la boucle ne se voit pas.
    expect(wall).toContain("{[...tiles, ...tiles].map((tint, index) => (");
  });

  it("retour du build 12 : changer la langue ne remet plus le mur à zéro ; il reprend où il se trouve à cet instant", () => {
    // Jamais vu : le début. Arrêté : sa place. En mouvement : sa place, plus le chemin fait depuis ; un tour fini recommence.
    expect(wallPosition(undefined, 5_000, 60_000)).toBe(0);
    expect(wallPosition({ from: 0.4, at: 1_000, moving: false }, 31_000, 60_000)).toBeCloseTo(0.4);
    expect(wallPosition({ from: 0.4, at: 1_000, moving: true }, 31_000, 60_000)).toBeCloseTo(0.9);
    expect(wallPosition({ from: 0.9, at: 1_000, moving: true }, 31_000, 60_000)).toBeCloseTo(0.4);
    // Une horloge reculée ou une durée nulle : sa place, jamais un nombre impossible.
    expect(wallPosition({ from: 0.4, at: 9_000, moving: true }, 1_000, 60_000)).toBeCloseTo(0.4);
    expect(wallPosition({ from: 0.4, at: 0, moving: true }, 1_000, 0)).toBeCloseTo(0.4);
    // La place, la taille du mur et les mesures de l'écran sont gardées hors de l'écran, et lues dès la première image.
    expect(wall).toContain("useState(() => new Animated.Value(wallPosition(columnMemory.get(columnIndex), Date.now(), durationMs)))");
    expect(wall).toContain("useState(() => lastBox)");
    expect(wall).not.toContain("new Animated.Value(0)");
    expect(welcome).toContain("useState(() => ({ topBottom: lastMeasures.topBottom, textTop: lastMeasures.textTop }))");
  });

  it("croquis 55, texte très grand : la page défile, le mur reste derrière et le voile s'épaissit", () => {
    expect(welcome).toContain("dense={scrolls}");
    expect(welcome).toContain("const scrolls = viewport > 0 && contentHeight > viewport + 1;");
    expect(welcome).toContain("showsVerticalScrollIndicator={false}");
    // Le mur est posé hors de la page qui défile : il ne bouge pas avec elle.
    expect(welcome.indexOf("<WelcomeWall")).toBeLessThan(welcome.indexOf("<ScrollView"));
  });
});
