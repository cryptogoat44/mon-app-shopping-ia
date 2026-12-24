import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Expérience B (décisions du fondateur du 16 décembre 2026 ; croquis 31 « Inscription sans quitter l'app » et 32
// « Vos dernières captures », validés ; « Sign in with Apple » préparé avant la version 1, rien d'allumé sans sa
// phrase). Logique pure et lecture de la galerie testées ; les écrans se vérifient en lisant le code (pas de rendu
// de composants ici, vitest.config.ts).

const { platform, store, media } = vi.hoisted(() => {
  const exeForMetadata = vi.fn();
  const created = vi.fn();
  const subtypes = new Map<string, string[]>();
  class Query {
    constructor() {
      created();
    }
    eq() {
      return this;
    }
    orderBy() {
      return this;
    }
    limit() {
      return this;
    }
    exeForMetadata() {
      return exeForMetadata();
    }
  }
  class Asset {
    constructor(public id: string) {}
    async getMediaSubtypes() {
      if (this.id === "ph://illisible") throw new Error("asset_gone");
      return subtypes.get(this.id) ?? [];
    }
  }
  return {
    platform: { OS: "ios" },
    store: new Map<string, string>(),
    media: { getPermissionsAsync: vi.fn(), requestPermissionsAsync: vi.fn(), exeForMetadata, created, subtypes, Query, Asset },
  };
});
vi.mock("react-native", () => ({ Platform: platform }));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async (key: string) => store.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => void store.set(key, value)),
    removeItem: vi.fn(async (key: string) => void store.delete(key)),
  },
}));
vi.mock("expo-media-library", () => ({
  getPermissionsAsync: media.getPermissionsAsync,
  requestPermissionsAsync: media.requestPermissionsAsync,
  Query: media.Query,
  Asset: media.Asset,
  AssetField: { MEDIA_TYPE: "mediaType", CREATION_TIME: "creationTime" },
  MediaType: { IMAGE: "image", VIDEO: "video" },
}));

import { SIGNUP_CODE_LENGTH, codeComplete, codeDigits, formatCodeWait, isCodeRejected } from "../src/lib/signup-code";
import { USERNAME_RULE, suggestUsername } from "../src/lib/username-suggestion";
import {
  SCREENSHOTS_HIDDEN_MAX,
  SCREENSHOTS_LATER_MS,
  SCREENSHOTS_SHOWN,
  formatScreenshotsChoice,
  parseHiddenScreenshots,
  parseScreenshotsChoice,
  pickScreenshots,
  screenshotJustNow,
  screenshotsAskDue,
  screenshotsChoiceKey,
  screenshotsHiddenKey,
  withHiddenScreenshot,
  withoutHiddenScreenshots,
} from "../src/lib/latest-screenshots-state";
import { hideScreenshot, latestScreenshotsSettings, loadLatestScreenshots, saveScreenshotsChoice, showHiddenScreenshots } from "../src/lib/latest-screenshots";
import * as web from "../src/lib/latest-screenshots.web";
import { parseConfirmationUrl } from "../src/lib/email-confirmation";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { privacyPolicy } from "../src/legal/confidentialite";
import { privacyPolicyEn } from "../src/legal/confidentialite.en";

const read = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
const src = (path: string) => read(`src/${path}`);

const UNDETERMINED = { status: "undetermined", granted: false, canAskAgain: true, accessPrivileges: "none" } as const;
const FULL = { status: "granted", granted: true, canAskAgain: true, accessPrivileges: "all" } as const;
const LIMITED = { status: "granted", granted: true, canAskAgain: true, accessPrivileges: "limited" } as const;

const NOW = Date.parse("2026-12-16T12:00:00Z");

function neverTouchedGallery() {
  expect(media.getPermissionsAsync).not.toHaveBeenCalled();
  expect(media.requestPermissionsAsync).not.toHaveBeenCalled();
  expect(media.created).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  media.subtypes.clear();
  platform.OS = "ios";
});

describe("croquis 31 : le code à 6 chiffres (logique)", () => {
  it("le champ garde les chiffres seuls, six au plus (tapés, collés « 482 913 », proposés par l'iPhone)", () => {
    expect(SIGNUP_CODE_LENGTH).toBe(6);
    expect(codeDigits("482 913")).toBe("482913");
    expect(codeDigits("482-913-77")).toBe("482913");
    expect(codeDigits("Code : 4829")).toBe("4829");
    expect(codeDigits("")).toBe("");
  });

  it("il part tout seul au sixième chiffre, jamais avant", () => {
    expect(codeComplete("48291")).toBe(false);
    expect(codeComplete("482913")).toBe(true);
    expect(codeComplete("48291a")).toBe(false);
  });

  it("le décompte du croquis : « 0:42 », « 1:00 », jamais négatif", () => {
    expect(formatCodeWait(42)).toBe("0:42");
    expect(formatCodeWait(41.2)).toBe("0:42");
    expect(formatCodeWait(60)).toBe("1:00");
    expect(formatCodeWait(5)).toBe("0:05");
    expect(formatCodeWait(-3)).toBe("0:00");
  });

  it("un code refusé par Supabase (faux, expiré, déjà caduc) se reconnaît ; le réseau ou le débit, non", () => {
    expect(isCodeRejected({ message: "Token has expired or is invalid", code: "otp_expired" })).toBe(true);
    expect(isCodeRejected({ message: "Token has expired or is invalid" })).toBe(true);
    expect(isCodeRejected({ message: "whatever", code: "otp_expired" })).toBe(true);
    expect(isCodeRejected({ message: "Failed to fetch" })).toBe(false);
    expect(isCodeRejected({ message: "Request rate limit reached", code: "over_request_rate_limit" })).toBe(false);
  });
});

describe("croquis 31 : le nom d'utilisateur proposé à partir de l'e-mail", () => {
  it("« camille.dupont+mode@… » → « camille_dupont » : accents retirés, signes en tiret bas, la règle du serveur", () => {
    expect(suggestUsername("camille.dupont+mode@exemple.fr")).toBe("camille_dupont");
    expect(suggestUsername("Camille.D@exemple.fr")).toBe("camille_d");
    expect(suggestUsername("élodie-marie@exemple.fr")).toBe("elodie_marie");
    expect(suggestUsername("..jean__paul..@exemple.fr")).toBe("jean_paul");
    expect(suggestUsername("un.nom.vraiment.tres.long.pour.un.compte@exemple.fr")).toBe("un_nom_vraiment_tres");
    for (const email of ["camille.dupont+mode@exemple.fr", "élodie-marie@exemple.fr", "un.nom.vraiment.tres.long.pour.un.compte@exemple.fr"]) {
      expect(suggestUsername(email)).toMatch(USERNAME_RULE);
    }
  });

  it("rien quand l'e-mail ne donne pas un nom valable, ni pour une adresse masquée d'Apple", () => {
    expect(suggestUsername("ab@exemple.fr")).toBeNull();
    expect(suggestUsername("..@exemple.fr")).toBeNull();
    expect(suggestUsername("sansarobase")).toBeNull();
    expect(suggestUsername(null)).toBeNull();
    expect(suggestUsername("x7k2m9q4ab@privaterelay.appleid.com")).toBeNull();
  });

  it("la même règle que la « Dernière étape » et le serveur", () => {
    expect(USERNAME_RULE.source).toBe("^[a-z0-9_]{3,20}$");
    expect(src("app/complete-profile.tsx")).toContain("const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;");
    expect(read("../backend/src/routes/me.ts")).toContain("const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;");
  });
});

describe("croquis 31 : l'écran du code, derrière son option ; le lien de l'e-mail marche toujours", () => {
  const signUp = src("app/sign-up.tsx");
  const screen = src("components/signup-code.tsx");

  it("option éteinte (le défaut) : « Vérifiez votre boîte mail » et « Renvoyer l'e-mail », comme avant", () => {
    expect(signUp).toContain("if (confirmationSentAt !== null && optInFeatures.signupCode) {");
    expect(signUp).toContain("{t.auth.signUp.confirmTitle}");
    expect(signUp).toContain("<ResendEmailButton email={email} sentAt={confirmationSentAt} robot={robot} style={styles.resend} />");
    // L'écran du code vient AVANT l'écran du lien, et seulement avec l'option.
    expect(signUp.indexOf("<SignupCodeScreen")).toBeLessThan(signUp.indexOf("{t.auth.signUp.confirmTitle}"));
    expect(signUp.match(/<SignupCodeScreen/g)).toHaveLength(1);
  });

  it("le champ : code proposé par l'iPhone, pavé numérique, clavier aux couleurs de l'app, un nom pour VoiceOver", () => {
    const input = screen.slice(screen.indexOf("<TextInput"), screen.indexOf("/>", screen.indexOf("<TextInput")));
    for (const part of ['textContentType="oneTimeCode"', 'autoComplete="one-time-code"', 'keyboardType="number-pad"', 'inputMode="numeric"', "maxLength={SIGNUP_CODE_LENGTH}", "keyboardAppearance={getActiveScheme()}", "accessibilityLabel={t.auth.signUpCode.field}", "autoFocus"]) {
      expect(input, part).toContain(part);
    }
    // Les six cases sont cachées à VoiceOver : seul le champ est lu.
    expect(screen).toContain('<View style={styles.boxes} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">');
  });

  it("vérification par Supabase (auth-js 2.114 : verifyOtp { email, token, type « email » }), renvoi par le même e-mail", () => {
    expect(screen).toContain('await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" })');
    expect(screen).toContain("if (codeComplete(digits)) void verify(digits);");
    expect(screen).toContain("const resend = useResendConfirmation(email, sentAt, robot);");
    expect(screen).toContain("{robot.widget}");
    // Le décompte dans le libellé, le nom lu stable.
    expect(screen).toContain("label={waitLabel ?? t.auth.signUpCode.resend}");
    expect(screen).toContain("accessibilityLabel={t.auth.signUpCode.resend}");
    // Un code caduc (lien déjà touché) : on le dit, avec « Retour à la connexion ».
    expect(screen).toContain("{t.auth.signUpCode.linkUsed}");
    expect(screen).toContain('<Button variant="tertiary" label={t.auth.signUp.backToSignIn} onPress={onSignIn}');
  });

  it("« Dernière étape » : le nom proposé pré-rempli, et la phrase du croquis", () => {
    const profile = src("app/complete-profile.tsx");
    expect(profile).toContain("const [suggested] = useState(() => suggestUsername(session?.user.email));");
    expect(profile).toContain('const [username, setUsername] = useState(suggested ?? "");');
    expect(profile).toContain("{suggested ? t.completeProfile.suggested : t.completeProfile.subtitle}");
    expect(fr.completeProfile.suggested).toBe("On vous propose un nom d'utilisateur ; vous pouvez le changer.");
    expect(en.completeProfile.suggested).toBe("We suggest a username; you can change it.");
  });

  it("textes : « vous », espaces insécables, le décompte du croquis", () => {
    expect(fr.auth.signUpCode.title).toBe("Entrez le code");
    expect(fr.auth.signUpCode.resendIn(formatCodeWait(42))).toBe("Renvoyer le code dans 0:42");
    expect(en.auth.signUpCode.resendIn(formatCodeWait(42))).toBe("Resend the code in 0:42");
    expect(fr.auth.signUpCode.linkUsed).toContain("e-mail ?");
    expect(fr.auth.signUpCode.body("camille@exemple.fr")).toBe("Nous l'avons envoyé à camille@exemple.fr.");
  });
});

describe("croquis 32 : « Vos dernières captures » (logique)", () => {
  it("réponse gardée par compte : « yes », « no », « later:<heure> » ; le reste ne vaut rien", () => {
    expect(screenshotsChoiceKey("compte-1")).toBe("spotto.latest-screenshots-choice.compte-1");
    expect(parseScreenshotsChoice("yes")).toEqual({ kind: "yes" });
    expect(parseScreenshotsChoice("no")).toEqual({ kind: "no" });
    expect(parseScreenshotsChoice(`later:${NOW}`)).toEqual({ kind: "later", at: NOW });
    for (const value of [null, "", "oui", "later:", "later:abc", "LATER:1"]) expect(parseScreenshotsChoice(value), String(value)).toBeNull();
    expect(formatScreenshotsChoice({ kind: "later", at: NOW })).toBe(`later:${NOW}`);
  });

  it("« Plus tard » : la question revient une semaine après ; « Afficher » ou « Non » : jamais", () => {
    expect(screenshotsAskDue(null, NOW)).toBe(true);
    expect(screenshotsAskDue({ kind: "later", at: NOW - SCREENSHOTS_LATER_MS + 1000 }, NOW)).toBe(false);
    expect(screenshotsAskDue({ kind: "later", at: NOW - SCREENSHOTS_LATER_MS }, NOW)).toBe(true);
    // Une heure à venir (horloge changée) : la question, plutôt qu'une attente sans fin.
    expect(screenshotsAskDue({ kind: "later", at: NOW + 60_000 }, NOW)).toBe(true);
    expect(screenshotsAskDue({ kind: "yes" }, NOW)).toBe(false);
    expect(screenshotsAskDue({ kind: "no" }, NOW)).toBe(false);
  });

  it("seules les images qu'iOS dit « capture d'écran », dans l'ordre (la plus récente d'abord), 10 au plus", () => {
    const images = Array.from({ length: 14 }, (_, index) => `image-${index}`);
    const subtypes = images.map((_, index) => (index === 2 ? ["hdr"] : ["screenshot"]));
    expect(SCREENSHOTS_SHOWN).toBe(10);
    expect(pickScreenshots(images, subtypes)).toEqual(["image-0", "image-1", "image-3", "image-4", "image-5", "image-6", "image-7", "image-8", "image-9", "image-10"]);
    expect(pickScreenshots(["a", "b"], [["livePhoto"], []])).toEqual([]);
  });

  it("« À l'instant » : une capture de moins de 5 minutes", () => {
    expect(screenshotJustNow({ createdAt: NOW - 4 * 60_000 }, NOW)).toBe(true);
    expect(screenshotJustNow({ createdAt: NOW - 5 * 60_000 }, NOW)).toBe(false);
    expect(screenshotJustNow({ createdAt: null }, NOW)).toBe(false);
    expect(screenshotJustNow({ createdAt: NOW + 60_000 }, NOW)).toBe(false);
  });
});

describe("retours du build 11 (point 1) : masquer une capture (logique)", () => {
  it("la liste gardée : des identifiants ; absente ou illisible, aucune", () => {
    expect(screenshotsHiddenKey("compte-1")).toBe("spotto.latest-screenshots-hidden.compte-1");
    expect(parseHiddenScreenshots(null)).toEqual([]);
    expect(parseHiddenScreenshots("pas du JSON")).toEqual([]);
    expect(parseHiddenScreenshots('{"a":1}')).toEqual([]);
    expect(parseHiddenScreenshots('["ph://a", 3, "", "ph://b"]')).toEqual(["ph://a", "ph://b"]);
  });

  it("masquer : une fois chacune, la dernière à la fin, la liste bornée", () => {
    expect(withHiddenScreenshot(["a", "b"], "a")).toEqual(["b", "a"]);
    const many = Array.from({ length: SCREENSHOTS_HIDDEN_MAX }, (_, index) => `id-${index}`);
    const next = withHiddenScreenshot(many, "nouvelle");
    expect(next).toHaveLength(SCREENSHOTS_HIDDEN_MAX);
    expect(next[0]).toBe("id-1");
    expect(next.at(-1)).toBe("nouvelle");
  });

  it("les images relues, sans les masquées, et combien l'étaient", () => {
    const images = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(withoutHiddenScreenshots(images, ["b", "absente"])).toEqual({ visible: [{ id: "a" }, { id: "c" }], hiddenCount: 1 });
    expect(withoutHiddenScreenshots(images, [])).toEqual({ visible: images, hiddenCount: 0 });
  });
});

describe("croquis 32 : la galerie n'est lue qu'après « Afficher », sur l'iPhone, avec l'accès complet", () => {
  it("sans réponse : la question, et AUCUNE demande d'accès aux photos", async () => {
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({ kind: "ask" });
    neverTouchedGallery();
  });

  it("« Plus tard » : rien pendant une semaine (ni accès demandé, ni galerie lue), puis la question", async () => {
    await saveScreenshotsChoice("compte-1", { kind: "later", at: NOW });
    expect(await loadLatestScreenshots("compte-1", NOW + 60_000)).toEqual({ kind: "off" });
    expect(await loadLatestScreenshots("compte-1", NOW + SCREENSHOTS_LATER_MS)).toEqual({ kind: "ask" });
    neverTouchedGallery();
  });

  it("« Non » (Réglages) : rien, ensuite non plus", async () => {
    await saveScreenshotsChoice("compte-1", { kind: "no" });
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({ kind: "off" });
    neverTouchedGallery();
  });

  it("« Afficher » : iOS demande l'accès une fois ; accès complet → les captures seules, la plus récente d'abord", async () => {
    await saveScreenshotsChoice("compte-1", { kind: "yes" });
    media.getPermissionsAsync.mockResolvedValueOnce(UNDETERMINED);
    media.requestPermissionsAsync.mockResolvedValueOnce(FULL);
    media.exeForMetadata.mockResolvedValueOnce([
      { id: "ph://capture-1", width: 1179, height: 2556, creationTime: NOW - 30_000 },
      { id: "ph://photo", width: 4032, height: 3024, creationTime: NOW - 60_000 },
      { id: "ph://illisible", width: 1, height: 1, creationTime: NOW - 90_000 },
      { id: "ph://capture-2", width: 1179, height: 2556, creationTime: null },
    ]);
    media.subtypes.set("ph://capture-1", ["screenshot"]);
    media.subtypes.set("ph://photo", ["hdr"]);
    media.subtypes.set("ph://capture-2", ["screenshot"]);
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({
      kind: "ready",
      shots: [
        { id: "ph://capture-1", width: 1179, height: 2556, createdAt: NOW - 30_000 },
        { id: "ph://capture-2", width: 1179, height: 2556, createdAt: null },
      ],
      hiddenCount: 0,
    });
    expect(media.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it("retours du build 11 (point 1) : une capture masquée quitte la rangée (sur cet appareil, pour ce compte), la suivante prend sa place ; rien n'est supprimé", async () => {
    await saveScreenshotsChoice("compte-1", { kind: "yes" });
    await hideScreenshot("compte-1", "ph://capture-1");
    // Gardé sur l'appareil, pour ce compte seulement (jamais envoyé).
    expect(store.get(screenshotsHiddenKey("compte-1"))).toBe(JSON.stringify(["ph://capture-1"]));
    expect(store.has(screenshotsHiddenKey("compte-2"))).toBe(false);
    media.getPermissionsAsync.mockResolvedValue(FULL);
    const images = [
      { id: "ph://capture-1", width: 1179, height: 2556, creationTime: NOW - 30_000 },
      { id: "ph://capture-2", width: 1179, height: 2556, creationTime: NOW - 60_000 },
    ];
    media.exeForMetadata.mockResolvedValue(images);
    media.subtypes.set("ph://capture-1", ["screenshot"]);
    media.subtypes.set("ph://capture-2", ["screenshot"]);
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({
      kind: "ready",
      shots: [{ id: "ph://capture-2", width: 1179, height: 2556, createdAt: NOW - 60_000 }],
      hiddenCount: 1,
    });
    // Un autre compte sur le même appareil voit toujours la capture.
    await saveScreenshotsChoice("compte-2", { kind: "yes" });
    expect(await loadLatestScreenshots("compte-2", NOW)).toMatchObject({ kind: "ready", hiddenCount: 0 });
    // Toutes masquées : plus de rangée (« none »).
    await hideScreenshot("compte-1", "ph://capture-2");
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({ kind: "none" });
    // « Réafficher les captures masquées » : la liste est vidée, la rangée revient entière.
    await showHiddenScreenshots("compte-1");
    expect(store.has(screenshotsHiddenKey("compte-1"))).toBe(false);
    expect(await loadLatestScreenshots("compte-1", NOW)).toMatchObject({ kind: "ready", hiddenCount: 0 });
    // La photothèque n'est jamais modifiée : seules les métadonnées sont lues (aucune suppression ni écriture ici).
    expect(src("lib/latest-screenshots.ts")).not.toMatch(/deleteAssets|removeAssets|saveToLibrary|createAsset/);
    media.getPermissionsAsync.mockReset();
    media.exeForMetadata.mockReset();
  });

  it("accès limité : on le dit (rien n'est lu) ; aucune capture : « none »", async () => {
    await saveScreenshotsChoice("compte-1", { kind: "yes" });
    media.getPermissionsAsync.mockResolvedValueOnce(LIMITED);
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({ kind: "no_access", access: "limited" });
    expect(media.created).not.toHaveBeenCalled();
    media.getPermissionsAsync.mockResolvedValueOnce(FULL);
    media.exeForMetadata.mockResolvedValueOnce([{ id: "ph://photo", width: 10, height: 10, creationTime: NOW }]);
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({ kind: "none" });
  });

  it("Réglages : la réponse et l'accès, sans rien demander ; sans compte ou hors iPhone : rien", async () => {
    media.getPermissionsAsync.mockResolvedValueOnce(LIMITED);
    expect(await latestScreenshotsSettings("compte-1")).toEqual({ choice: null, access: "limited" });
    expect(media.requestPermissionsAsync).not.toHaveBeenCalled();
    vi.clearAllMocks();
    expect(await loadLatestScreenshots(null, NOW)).toEqual({ kind: "off" });
    platform.OS = "android";
    await saveScreenshotsChoice("compte-1", { kind: "yes" });
    expect(await loadLatestScreenshots("compte-1", NOW)).toEqual({ kind: "off" });
    neverTouchedGallery();
  });

  it("site : jamais la question, jamais la galerie", async () => {
    expect(await web.loadLatestScreenshots()).toEqual({ kind: "off" });
    await expect(web.saveScreenshotsChoice()).rejects.toThrow();
    await expect(web.screenshotFileUri()).rejects.toThrow();
    await expect(web.hideScreenshot()).rejects.toThrow();
    await expect(web.showHiddenScreenshots()).rejects.toThrow();
  });
});

describe("croquis 32 : Spotter, Réglages, textes et confidentialité", () => {
  const spotter = src("app/(app)/(tabs)/index.tsx");

  it("la rangée seulement quand elle est prête ; un toucher : le chemin d'une photo choisie (« Entourez la pièce »)", () => {
    expect(spotter).toMatch(/\{screenshots\.state\.kind === "ready" \? \(\s*<LatestScreenshotsStrip\s+shots=\{screenshots\.state\.shots\}\s+now=\{screenshots\.loadedAt\}\s+hiddenCount=\{screenshots\.state\.hiddenCount\}\s+onOpen=\{entries\.openScreenshot\}/);
    expect(spotter).toContain("picked = await prepareSharedPhoto(await screenshotFileUri(shot.id), shot.width, shot.height);");
    expect(spotter).toContain('await openPhoto(picked, t.spotter.screenshotUnavailable, "app", { entry: "photo_library" });');
    // Relue à chaque retour sur Spotter, et au tirer-pour-actualiser.
    // Lot 7 (fluidité, 18 décembre 2026) : la fonction elle-même (stable), relue au retour sur Spotter.
    expect(spotter).toContain("const refreshScreenshots = screenshots.refresh;");
    expect(spotter).toContain("void refreshScreenshots();");
    expect(spotter).toContain("screenshots.refresh(), limits.refresh()");
    // Et au retour dans l'app (la capture faite dans Instagram arrive en premier), seulement une rangée déjà permise :
    // jamais une demande d'accès aux photos au retour dans l'app.
    const strip = src("components/latest-screenshots.tsx");
    expect(strip).toContain('allowedRef.current = state.kind === "ready" || state.kind === "none";');
    expect(strip).toContain('if (next === "active" && allowedRef.current) void load();');
  });

  it("une aide par visite : la question sur les captures prend la place de celle sur la dernière vidéo, jamais les deux", () => {
    expect(spotter).toContain('{helps.includes("latestVideoQuestion") && screenshots.state.kind === "ask" ? (');
    expect(spotter).toContain('helps.includes("latestVideoQuestion") && !screenshots.answeredThisVisit && latestVideo.state.kind === "ask" ? (');
  });

  it("« Afficher » (plein) et « Plus tard » (texte) : les boutons communs ; une vignette = un bouton nommé", () => {
    const strip = src("components/latest-screenshots.tsx");
    // Recette du lot 8 (point 75) : côte à côte à parts égales, ou l'un sous l'autre quand un mot ne tient plus.
    expect(strip).toContain('<Button label={t.spotter.screenshotsShow} onPress={() => onAnswer("yes")} loading={saving} style={stacked ? null : styles.answer} maxFontSizeMultiplier={buttonLabelMaxScale(t.spotter.screenshotsShow, answerWidth)} />');
    expect(strip).toContain('variant="tertiary"\n          label={t.spotter.screenshotsLater}\n          onPress={() => onAnswer("later")}\n          disabled={saving}\n          style={stacked ? null : styles.answer}');
    expect(strip).toContain("accessibilityLabel={t.spotter.screenshotLabel(index + 1, shots.length, recent)}");
    expect(fr.spotter.screenshotLabel(1, 10, true)).toBe("Capture d'écran 1 sur 10, à l'instant");
    expect(en.spotter.screenshotLabel(2, 10, false)).toBe("Screenshot 2 of 10");
    // Sans l'accès : le chemin vers les Réglages de l'iPhone (charte R29).
    expect(strip).toContain("<Button variant=\"tertiary\" label={t.push.openSettings} onPress={() => void Linking.openSettings().catch(() => {})}");
  });

  it("retours du build 11 (point 1) : appui long « Masquer cette capture », « ••• » de la rangée « Ne plus afficher » ; VoiceOver a les deux", () => {
    const strip = src("components/latest-screenshots.tsx");
    // Spotter branche les trois gestes du crochet (useLatestScreenshots).
    expect(spotter).toContain("onHide={screenshots.hide}");
    expect(spotter).toContain("onShowHidden={screenshots.showHidden}");
    expect(spotter).toContain("onHideRow={screenshots.hideRow}");
    // L'appui long (R4) : le menu d'iOS de la vignette, une seule liste pour le menu et pour VoiceOver, et la ligne grise
    // qui dit que rien n'est supprimé de la photothèque.
    expect(strip).toContain('const actions: MenuAction[] = [{ key: "hide", label: t.spotter.screenshotHide, systemImage: "eye.slash", onPress: () => onHide(shot) }];');
    // Point 41 (retours du build 12, 17 décembre 2026) : la largeur fixe de la vignette, donnée au menu d'iOS.
    expect(strip).toContain("<ActionContextMenu actions={actions} title={t.spotter.screenshotHideNote} width={SHOT_WIDTH}>");
    expect(strip).toMatch(/<View key=\{shot\.id\} style=\{styles\.shotCell\}>\s*<ActionContextMenu/);
    expect(strip).toContain("{...menu}");
    // Le « ••• » discret de la rangée (R2), nommé pour VoiceOver ; « Réafficher » seulement s'il y a des captures masquées.
    expect(strip).toContain('<ActionMenu label={t.spotter.screenshotsOptions} title={t.spotter.screenshotsMenuNote} actions={rowActions} style={styles.more} testID="captures-options">');
    expect(strip).toContain('if (hiddenCount > 0) rowActions.push({ key: "show-hidden", label: t.spotter.screenshotsShowHidden, systemImage: "eye", onPress: onShowHidden });');
    expect(strip).toContain('rowActions.push({ key: "hide-row", label: t.spotter.screenshotsHideRow, systemImage: "eye.slash", onPress: onHideRow });');
    // « Ne plus afficher » : la même réponse que l'interrupteur de Réglages (qui la rend) ; jamais une suppression.
    expect(strip).toContain('await saveScreenshotsChoice(userId, { kind: "no" });');
    expect(strip).toContain("await hideScreenshot(userId, shot.id);");
    expect(strip).not.toMatch(/deleteAssets|removeAssets/);
    // Les textes, FR et EN, dans les deux catalogues (même rang).
    expect(fr.spotter.screenshotHide).toBe("Masquer cette capture");
    expect(fr.spotter.screenshotsHideRow).toBe("Ne plus afficher");
    expect(fr.spotter.screenshotHideNote).toBe("Masquée sur cet iPhone seulement\u00a0: elle reste dans vos photos.");
    expect(fr.spotter.screenshotsMenuNote).toContain("Rien n'est supprimé de vos photos.");
    // Nouveau look (version 6) : l'interrupteur est dans « Votre galerie » ; un chemin s'écrit « Réglages, puis … ».
    expect(fr.spotter.screenshotsMenuNote).toContain(`Réglages, puis ${fr.settings.galleryTitle}.`);
    expect(fr.settings.galleryTitle).toBe("Votre galerie");
    expect(en.spotter.screenshotHide).toBe("Hide this screenshot");
    expect(en.spotter.screenshotsMenuNote).toContain(`Settings, then ${en.settings.galleryTitle}.`);
    expect(en.settings.galleryTitle).toBe("Your gallery");
    expect(Object.keys(fr.spotter).indexOf("screenshotHideNote")).toBe(Object.keys(en.spotter).indexOf("screenshotHideNote"));
  });

  it("Réglages → Votre galerie : « Afficher mes dernières captures », sous « Proposer ma dernière vidéo »", () => {
    const settings = src("app/(app)/settings.tsx");
    expect(settings).toMatch(/<SettingsGroup optional label=\{t\.settings\.galleryTitle\}[^>]*>\s*<LatestVideoSetting \/>\s*<LatestScreenshotsSetting \/>/);
    expect(fr.settings.screenshotsTitle).toBe("Afficher mes dernières captures");
    expect(en.settings.screenshotsTitle).toBe("Show my latest screenshots");
  });

  it("le texte de l'autorisation d'iOS parle aussi des captures (FR et EN), et rien ne part avant le choix", () => {
    const frText = JSON.parse(read("locales/fr.json")).NSPhotoLibraryUsageDescription as string;
    const enText = JSON.parse(read("locales/en.json")).NSPhotoLibraryUsageDescription as string;
    expect(frText).toContain("vos dernières captures d'écran");
    expect(frText).toContain("rien n'en part tant que vous n'avez pas choisi une capture");
    expect(enText).toContain("your latest screenshots");
    expect(enText).toContain("nothing leaves your iPhone until you choose a screenshot");
  });

  it("politique de confidentialité : une phrase honnête, FR et EN (relecture de l'avocat)", () => {
    const frText = privacyPolicy.sections.flatMap((section) => section.blocks.flat()).join("\n");
    const enText = privacyPolicyEn.sections.flatMap((section) => section.blocks.flat()).join("\n");
    expect(frText).toContain("l'app repère de la même façon, sur votre appareil, vos 10 dernières captures d'écran et vous en montre les aperçus sur l'accueil ; rien n'est envoyé à nos serveurs tant que vous n'en choisissez pas une");
    expect(enText).toContain("the app finds your 10 latest screenshots on your device in the same way and shows you their previews on the home screen; nothing is sent to our servers until you choose one");
  });
});

describe("« Continuer avec Apple » : prêt, éteint, sans nouvelle dépendance", () => {
  const lib = src("lib/apple-sign-in.ts");
  const button = src("components/apple-sign-in-button.tsx");

  it("rien d'installé en plus : le fournisseur « apple » de Supabase dans la fenêtre de connexion d'iOS", () => {
    const pkg = JSON.parse(read("package.json")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies["expo-apple-authentication"]).toBeUndefined();
    expect(pkg.dependencies["expo-web-browser"]).toBeDefined();
    expect(lib).toContain('supabase.auth.signInWithOAuth({ provider: "apple", options: { redirectTo: returnUrl, skipBrowserRedirect: true } })');
    expect(lib).toContain("await afterForeignScreen(WebBrowser.openAuthSessionAsync(data.url, returnUrl))");
    expect(lib).toContain("await supabase.auth.exchangeCodeForSession(link.code)");
  });

  it("le retour d'Apple se lit comme le lien des e-mails (?code=…, ou ?error=…)", () => {
    expect(parseConfirmationUrl("spotto://connexion-apple?code=0b6c8f2e-9a1d-4c3b-8e2f-123456789abc")).toEqual({ kind: "code", code: "0b6c8f2e-9a1d-4c3b-8e2f-123456789abc" });
    expect(parseConfirmationUrl("spotto://connexion-apple?error=access_denied")).toEqual({ kind: "error" });
    expect(parseConfirmationUrl("spotto://connexion-apple")).toEqual({ kind: "none" });
  });

  it("affiché seulement sur l'iPhone ET option allumée ; sous « Se connecter » et « Créer mon compte »", () => {
    expect(button).toContain('export const APPLE_SIGN_IN_SHOWN = optInFeatures.appleSignIn && Platform.OS === "ios";');
    expect(button).toContain("if (!APPLE_SIGN_IN_SHOWN) return null;");
    // Le bouton commun encadré, avec le logo d'Apple ; le nom lu est le libellé.
    expect(button).toContain('variant="secondary"');
    expect(button).toContain('<SymbolView name="apple.logo"');
    for (const screen of ["app/sign-in.tsx", "app/sign-up.tsx"]) expect(src(screen), screen).toContain("<AppleSignInButton style={styles.apple} />");
    expect(fr.auth.continueWithApple).toBe("Continuer avec Apple");
    expect(en.auth.continueWithApple).toBe("Continue with Apple");
  });
});
