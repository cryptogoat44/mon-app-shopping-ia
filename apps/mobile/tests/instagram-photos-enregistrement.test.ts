import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IG_PILOT_SETTINGS, instagramPilotScript } from "../src/lib/instagram-frame-script";

// Build 10, enregistrement d'écran du fondateur du 13 décembre 2026 (publication de photos Instagram, iPhone) :
// - « des blancs » : le cadre devenait tout blanc pendant les changements de photo, et des bandes blanches entouraient
//   la photo juste après. Cause : la carte d'Instagram pose `background-color: white` sur son cadre, et sur l'iPhone la
//   page cachée ne peint pas son propre fond sombre ;
// - « on ne voit clairement que c'est Instagram, il n'y a pas le logo en haut à gauche comme TikTok ».

const MOBILE = join(__dirname, "..");
const read = (...parts: string[]) => readFileSync(join(MOBILE, ...parts), "utf8");
const SCREEN = read("src", "components", "official-spot.tsx");
const STAGE = read("src", "components", "official-stage.tsx");

describe("photos Instagram : plus jamais de blanc dans le cadre", () => {
  it("le script pose un fond sombre VISIBLE sur tout le cadre, sous la photo et sous la copie d'un changement", () => {
    const script = instagramPilotScript("https://hote.example") ?? "";
    expect(script).toContain('backdrop = doc.createElement("div");');
    expect(script).toContain('put(backdrop, { visibility: "visible", position: "fixed", top: "0", left: "0", right: "0", bottom: "0", margin: "0", padding: "0", border: "0", background: S.background, "pointer-events": "none", "z-index": "2147483642" }, "shield");');
    // Sous la copie de la photo d'avant (2147483643), la copie de la photo demandée (2147483645) et la photo
    // (2147483646) ; le bouclier reste au-dessus de tout (2147483647).
    expect(script).toContain('ghost = copyOf(target, "2147483643");');
    expect(script).toContain('preview = copyOf(element, "2147483645");');
    expect(script).toContain('"z-index": "2147483646"');
    expect(script).toContain('"z-index": "2147483647"');
    // Retiré par la page : remis ; jamais pris pour l'en-tête d'Instagram.
    expect(script).toContain("if (backdrop && backdrop.isConnected === false) (doc.body || doc.documentElement).appendChild(backdrop);");
    expect(script).toContain("if (child === shield || child === backdrop || child === target) continue;");
    expect(IG_PILOT_SETTINGS.background).toBe("#1E1C1A");
  });

  it("pendant un changement de photo, l'image de la photo d'avant reste à l'écran (le pont) jusqu'à celle de la nouvelle", () => {
    expect(SCREEN).toContain('if (platform === "instagram") bridgePosed();');
    expect(SCREEN).toContain("posed={posed ?? bridge}");
    // Le pont n'est qu'affiché : ni entourable, ni agrandi, ni cherché (seule l'image posée l'est).
    expect(SCREEN).toContain("traceAllowed={hook.frameConfirmed || posed !== null}");
    expect(SCREEN).toContain("const zoomEnabled = paused && revealed && layersShown && posed !== null && !scrubbing;");
    // Son fichier n'est pas effacé : le preneur l'efface quand la nouvelle image est écrite (ou à la sortie).
    const bridged = SCREEN.slice(SCREEN.indexOf("const bridgePosed = useCallback(() => {"), SCREEN.indexOf("}, [dropPosed]);"));
    expect(bridged).not.toContain("capturer.clear()");
    expect(bridged).toContain("if (kept?.early || (!kept && !bridgeRef.current)) return dropPosed();");
    // Il part dès que la nouvelle photo est à l'écran (quelques images peintes : 48 ms), et aussi avec la nouvelle
    // image, un échec de prise, et tout ce qui jette l'image posée.
    expect(SCREEN).toMatch(/setPosed\(next\);\s*setBridge\(null\);/);
    expect(SCREEN).toMatch(/setCaptureFailed\(true\);\s*setBridge\(null\);/);
    expect(SCREEN).toMatch(/setPosed\(null\);\s*\}\s*setBridge\(null\);\s*setCaptureFailed\(false\);\s*\}, \[capturer, forgetEarly\]\);/);
    expect(SCREEN).toContain("const BRIDGE_AFTER_MS = 48;");
    expect(SCREEN).toContain("const timer = setTimeout(() => setBridge(null), BRIDGE_AFTER_MS);");
    expect(SCREEN).toContain("if (!bridge || !hook.frameConfirmed || tk.pendingPhoto !== null) return;");
    // TikTok : inchangé (on y voit la photo glisser).
    expect(SCREEN).toContain("else dropPosed();");
  });
});

describe("photos et vidéos Instagram : le logo d'Instagram en haut à gauche, devant le compte", () => {
  it("le glyphe (carré arrondi, objectif, point), en blanc, puis le compte ; plus le mot « Instagram » à droite, sous le bouton des réglages", () => {
    expect(STAGE).toContain("<InstagramGlyph />");
    expect(STAGE).toContain('<Rect x={2.25} y={2.25} width={19.5} height={19.5} rx={5.5} fill="none" stroke={color.surNuit} strokeWidth={2} />');
    expect(STAGE).toContain('<Circle cx={12} cy={12} r={4.4} fill="none" stroke={color.surNuit} strokeWidth={2} />');
    expect(STAGE).toContain("<Circle cx={17.45} cy={6.55} r={1.25} fill={color.surNuit} />");
    expect(STAGE).not.toContain("p.badge.platform");
    expect(STAGE).toContain('badge: { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 14, paddingRight: 58, paddingTop: 12 },');
    expect(SCREEN).toContain('badge={platform === "instagram" && !hook.card ? { account: shownHandle } : null}');
    // Décoratif : VoiceOver lit le compte et « Instagram » sous le cadre.
    expect(STAGE).toMatch(/style=\{styles\.badge\} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">\s*<InstagramGlyph \/>/);
  });
});
