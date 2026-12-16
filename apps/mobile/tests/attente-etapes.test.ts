import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { fadeMs, REDUCED_FADE_MS, rememberWaitingLook, takeWaitingLook, UPLOAD_FADE_MS } from "../src/lib/waiting-timeline";

// Build 8 (lot « attente », 1 bis, validé par le fondateur « avec le 1bis en plus ») : sous la ligne de durée de
// l'attente, une ligne discrète dit les étapes vraies de l'envoi — « Envoi de la photo… », puis « Photo envoyée ✓ ·
// Comparaison avec les sites en ligne… ». Rien quand aucune progression n'arrive. Les signaux viennent du téléphone
// (tests/envoi-photo.test.ts) ; ici, l'écran, ses textes et VoiceOver, lus dans le code.
const MOBILE = join(__dirname, "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");
const skeleton = read("src/components/results-skeleton.tsx");
const waiting = read("src/components/spot-waiting.tsx");
const fadeSwap = read("src/components/fade-swap.tsx");
const styleOf = (source: string, name: string) => source.match(new RegExp(`\\n  ${name}: \\{([^}]*)\\}`))?.[1] ?? null;
const uploadLine = skeleton.slice(skeleton.indexOf("function UploadLine("), skeleton.indexOf("function ThumbnailFadeIn("));

describe("les textes, FR et EN", () => {
  it("mot pour mot, sans pourcentage ni chiffre", () => {
    expect(fr.analysis.uploadSending).toBe("Envoi de la photo…");
    expect(fr.analysis.uploadSent).toBe("Photo envoyée");
    expect(fr.analysis.uploadComparing).toBe("Comparaison avec les sites en ligne…");
    expect(en.analysis.uploadSending).toBe("Sending the photo…");
    expect(en.analysis.uploadSent).toBe("Photo sent");
    expect(en.analysis.uploadComparing).toBe("Comparing with online stores…");
    for (const text of [fr.analysis.uploadSending, fr.analysis.uploadSent, fr.analysis.uploadComparing, en.analysis.uploadSending, en.analysis.uploadSent, en.analysis.uploadComparing]) {
      expect(text).not.toMatch(/%|\d/);
    }
  });

  it("ajoutés à la fin de leur section, sans déplacer les clés existantes", () => {
    // Croquis 45 (validé par le fondateur le 16 décembre 2026) : « Continuer à naviguer » et son indication, à la fin aussi.
    expect(Object.keys(fr.analysis)).toEqual(["title", "usual", "slow", "cancel", "uploadSending", "uploadSent", "uploadComparing", "leave", "leaveHint"]);
    expect(Object.keys(en.analysis)).toEqual(Object.keys(fr.analysis));
  });
});

describe("la ligne des étapes, sous la ligne de durée", () => {
  it("permis : « Envoi de la photo… », puis « Photo envoyée ✓ · Comparaison… » ; refusé : quoi que ce soit sans progression (« none »)", () => {
    expect(uploadLine).toContain("{t.analysis.uploadSending}");
    expect(uploadLine).toContain("{t.analysis.uploadSent}");
    expect(uploadLine).toContain("<Text style={styles.uploadCheck}>✓</Text>");
    expect(uploadLine).toContain("{` ·${NBSP}${t.analysis.uploadComparing}`}");
    expect(uploadLine).toMatch(/step === "sending" \? \([\s\S]*\) : step === "sent" \? \([\s\S]*\) : null\}/);
    // Aucune mesure de l'envoi n'arrive jusqu'à l'écran : ni pourcentage, ni barre, ni rond qui tourne.
    expect(uploadLine).not.toMatch(/loaded|total|percent|%|ActivityIndicator|width:/);
  });

  it("13/18 acier, la coche à l'encre, des jetons seulement ; la dernière ligne de la page (elle ne déplace rien)", () => {
    // Charte d'homogénéité (R21, 16 décembre 2026) : 18, par le jeton de la légende (lineHeight.caption).
    expect(styleOf(skeleton, "upload")).toBe(" fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier, marginTop: space.xs ");
    expect(styleOf(skeleton, "uploadCheck")).toBe(" color: color.encre ");
    // Croquis 45 : seul « Continuer à naviguer » vient après elle, et seulement une fois la photo envoyée (la ligne ne
    // change plus alors) : elle ne déplace toujours rien.
    expect(skeleton).toMatch(/<UploadLine step=\{upload\} \/>\s+\)\}\s+\{onLeave \? \(/);
    expect(skeleton.slice(skeleton.indexOf("{onLeave ? (")).match(/<\/ScrollView>/)).not.toBeNull();
  });

  // Relecture finale du build 8 : la ligne de durée change de texte au milieu de son fondu (« C'est plus long que
  // d'habitude… », à 20 s pour une photo, 45 s pour une vidéo) et peut prendre une ligne de plus ; la ligne des étapes,
  // dessous mais hors de ce fondu, sautait alors en pleine vue (même sous « Réduire les animations »).
  it("refusé : la ligne des étapes hors du fondu de la ligne de durée ; permis : dedans, juste dessous", () => {
    const fading = skeleton.slice(skeleton.indexOf("function FadingText("), skeleton.indexOf("function UploadLine("));
    // Refusé : la ligne de durée seule dans son fondu, la ligne des étapes à côté.
    expect(fading).not.toContain("<Animated.Text");
    expect(skeleton).not.toMatch(/<FadingText[^>]*\/>/);
    expect(skeleton).not.toMatch(/<\/FadingText>\s*\)?\s*(: null\})?\s*<UploadLine/);
    // Permis : le texte et ce qui est dessous partagent une seule opacité, et le texte ne change que quand elle est à 0.
    expect(fading).toMatch(/<Animated\.View style=\{\{ opacity \}\}>\s+<Text style=\{style\} accessibilityLiveRegion="polite">\s+\{shown\}\s+<\/Text>\s+\{children\}\s+<\/Animated\.View>/);
    // Grammaire commune du mouvement (theme/motion.ts) : la courbe commune, sur le fil de l'affichage (hors du site).
    expect(fading).toMatch(/Animated\.timing\(opacity, \{ toValue: 0, duration: half, easing: easing\.standard, useNativeDriver \}\);\s+fade\.start\(\(\) => \{\s+setShown\(text\);/);
    expect(skeleton).toMatch(/\{note \? \(\s+<FadingText text=\{note\} style=\{styles\.note\}>\s+<UploadLine step=\{upload\} \/>\s+<\/FadingText>\s+\) : \(\s+<UploadLine step=\{upload\} \/>\s+\)\}/);
  });

  it("la coche reste avec « envoyée » et la ligne ne se coupe qu'avant le « · » (320 points, grand texte)", () => {
    expect(uploadLine).toMatch(/\{t\.analysis\.uploadSent\}\s+\{NBSP\}\s+<Text style=\{styles\.uploadCheck\}>/);
    expect(skeleton).toContain('const NBSP = "\\u00a0";');
  });

  it("un fondu de 180 ms (le fondu commun sous « Réduire les animations ») ; jamais un mouvement", () => {
    expect(UPLOAD_FADE_MS).toBe(180);
    expect(fadeMs(UPLOAD_FADE_MS, false)).toBe(180);
    expect(fadeMs(UPLOAD_FADE_MS, true)).toBe(REDUCED_FADE_MS);
    expect(uploadLine).toContain("<FadeSwap swapKey={step} durationMs={fadeMs(UPLOAD_FADE_MS, reduceMotion)}>");
    expect(fadeSwap).not.toMatch(/translate|scale|LayoutAnimation|height:/);
    // La courbe commune (theme/motion.ts), sur le fil de l'affichage hors du site (FADE).
    expect(fadeSwap).toContain('const FADE = { easing: easing.standard, useNativeDriver: Platform.OS !== "web" } as const;');
    expect(fadeSwap).toContain("Animated.timing(opacity, { toValue: 0, duration: half, ...FADE })");
    expect(fadeSwap).toContain("Animated.timing(opacity, { toValue: 1, duration: half, ...FADE })");
  });

  it("VoiceOver lit la ligne sans la coche : « Photo envoyée. Comparaison avec les sites en ligne… »", () => {
    expect(uploadLine).toContain("accessibilityLabel={`${t.analysis.uploadSent}. ${t.analysis.uploadComparing}`}");
  });
});

describe("l'attente : ce qu'elle lit, ce qu'elle annonce, ce qu'elle passe au calque d'entrée", () => {
  const screen = waiting.slice(waiting.indexOf("export function SpotWaitingScreen("), waiting.indexOf("export function WaitingEntryOverlay("));

  // Relecture du lot : l'étape était remise à « none » par un effet, APRÈS le premier rendu ; la 2e attente d'une
  // ouverture montrait et annonçait donc « Photo envoyée » de la recherche d'avant (et jamais le sien).
  it("refusé : l'étape brute du téléphone (celle d'une recherche d'avant) lue au premier rendu, ou effacée après coup par un effet", () => {
    expect(screen).not.toContain("currentUploadStep");
    expect(screen).not.toContain("clearUploadSteps");
    expect(waiting).not.toContain("useLayoutEffect");
  });

  it("permis : dès son premier rendu, seulement l'étape d'un lancement commencé après elle ; écran, annonce et calque lisent cette valeur-là", () => {
    expect(screen).toContain("const [since] = useState(currentUploadRun);");
    expect(screen).toContain("const readUpload = () => uploadStepSince(since);");
    expect(screen).toContain("const upload = useSyncExternalStore(onUploadStepChange, readUpload, readUpload);");
    // Une seule valeur, `upload`, pour les trois : le squelette, l'annonce de VoiceOver, le calque d'entrée.
    expect(screen.match(/useSyncExternalStore\(/g)).toHaveLength(1);
    expect(screen).toContain("upload={upload} onLeave={leave ? onLeave : undefined} />");
    expect(screen).toContain("}, [upload, focused]);");
    // Croquis 45 : « Continuer à naviguer » se lit de la même valeur (la photo envoyée).
    expect(screen).toContain('const leave = onLeave !== undefined && upload === "sent";');
    expect(screen).toContain("rememberWaitingLook({ sentence: title, query: query.trim(), note, thumbnail, upload, leave }, focused);");
  });

  it("« Photo envoyée » annoncé une fois, en file d'attente, sans l'autre phrase ; seulement devant, seulement sur iPhone", () => {
    expect(screen).toContain('if (upload !== "sent" || !focused || sentAnnounced.current) return;');
    expect(screen).toContain('if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(t.analysis.uploadSent, { queue: true });');
    expect(screen).not.toContain("announceForAccessibilityWithOptions(t.analysis.uploadComparing");
    expect(skeleton).not.toMatch(/uploadComparing[^\n]*accessibilityLiveRegion|accessibilityLiveRegion[^\n]*attente-envoy/);
  });

  it("le calque d'entrée reprend l'étape telle qu'elle était montrée (fixe), pour un fondu enchaîné sans saut", () => {
    const look = { sentence: "Spotto parcourt les boutiques…", query: "", note: "10 à 20 s", thumbnail: "pending" as const, upload: "sent" as const };
    takeWaitingLook();
    rememberWaitingLook(look, true);
    expect(takeWaitingLook()).toEqual(look);
    expect(waiting.slice(waiting.indexOf("export function WaitingEntryOverlay("))).toContain("breathing={false} upload={look.upload} onLeave={look.leave ? noop : undefined} />");
  });
});
