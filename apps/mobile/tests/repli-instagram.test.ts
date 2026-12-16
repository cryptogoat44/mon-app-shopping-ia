import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEAVE_NOTICE_MS, cardRoomFor, embedHeight, freezeCardRoom, isInstagramPost, playerLayout } from "../src/lib/player-state";
import { INSTAGRAM_OUR_CONTROLS } from "../src/lib/player-flags";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// Build 7, lot 4, partie B : le repli de la voie B (la carte officielle
// d'Instagram) réparé. Captures 01-02 : l'avis « Ce lien s'ouvre dans
// Instagram » rétrécissait la carte et coupait ses points ; l'écran parlait de
// « vidéo » pour des photos.

const SCREEN = readFileSync(join(__dirname, "../src/app/(app)/spot/lecteur.tsx"), "utf8");
const playerBranch = () => {
  const start = SCREEN.indexOf("} else {", SCREEN.indexOf('} else if (stage.kind === "firstPlay") {'));
  return SCREEN.slice(start, SCREEN.indexOf("return (", start));
};

describe("l'avis ne change jamais la taille de la carte", () => {
  const SCREEN_KEY = "390x844";
  const EMBED = 640;

  it("la place de la carte est fixée une fois sa taille connue : un avis de plus sous la carte ne change ni frameHeight ni embedSize", () => {
    // Avant l'avis : zone d'actions mesurée (212 pt), la carte a dit sa taille.
    const before = playerLayout(390, 844 - 47 - 34, 212).height;
    const frozen = freezeCardRoom(null, { screen: SCREEN_KEY, available: before, reported: EMBED, measured: true });
    expect(frozen).toEqual({ room: before, screen: SCREEN_KEY });
    const frameBefore = embedHeight(EMBED, cardRoomFor(frozen, SCREEN_KEY, before)).height;
    // L'avis (ou toute ligne) ajoute 26 pt à la zone d'actions : la place disponible baisse…
    const after = playerLayout(390, 844 - 47 - 34, 212 + 26).height;
    expect(after).toBeLessThan(before);
    // … mais la place fixée ne bouge pas, ni la hauteur de la carte ; embedSize (EMBED) n'est pas touché.
    expect(freezeCardRoom(frozen, { screen: SCREEN_KEY, available: after, reported: EMBED, measured: true })).toBe(frozen);
    expect(embedHeight(EMBED, cardRoomFor(frozen, SCREEN_KEY, after)).height).toBe(frameBefore);
  });

  it("refusé : fixer avant que la carte ait dit sa taille ou avant la mesure ; permis : refaire pour un autre écran (rotation)", () => {
    expect(freezeCardRoom(null, { screen: SCREEN_KEY, available: 500, reported: null, measured: true })).toBeNull();
    expect(freezeCardRoom(null, { screen: SCREEN_KEY, available: 500, reported: EMBED, measured: false })).toBeNull();
    expect(cardRoomFor(null, SCREEN_KEY, 480)).toBe(480);
    const frozen = { room: 500, screen: SCREEN_KEY };
    expect(freezeCardRoom(frozen, { screen: "844x390", available: 200, reported: EMBED, measured: true })).toEqual({ room: 200, screen: "844x390" });
    expect(cardRoomFor(frozen, "844x390", 200)).toBe(200);
  });

  it("écran : sur Instagram, l'avis est posé sur le bas de la carte (LeaveNotice), jamais dans la zone d'actions mesurée", () => {
    const branch = playerBranch();
    expect(branch).toContain('const leaveOnCard = isEmbed && notice === "leave";');
    expect(branch).toContain('const noticeLine = isEmbed && shownNotice === "leave" ? null : noticeText(shownNotice);');
    // L'avis est dans la vue de la carte (avant la zone d'actions), pas dedans.
    const card = branch.indexOf("<EmbeddedPlayer");
    const leave = branch.indexOf("{leaveOnCard ? <LeaveNotice");
    const actions = branch.indexOf("<View style={styles.actions} onLayout=");
    expect(card).toBeGreaterThan(-1);
    expect(leave).toBeGreaterThan(card);
    expect(leave).toBeLessThan(actions);
    // La hauteur de la carte : sa place fixée (cardRoomFor), plus la place qui reste.
    expect(branch).toContain("const embedBox = embedHeight(embedSize, igCard ? cardRoomFor(cardRoom, screenKey, layout.height) : layout.height);");
    // L'avis n'écrit jamais la taille de la carte.
    expect(branch).toContain('onLeave={() => setNotice("leave")}');
    expect(SCREEN.match(/setEmbedSize\(/g)).toHaveLength(2);
  });

  it("l'avis s'efface seul, en fondu, sans toucher ni mouvement ; VoiceOver l'annonce toujours", () => {
    expect(LEAVE_NOTICE_MS).toBe(4_000);
    const component = SCREEN.slice(SCREEN.indexOf("function LeaveNotice("), SCREEN.indexOf("function TopBar("));
    expect(component).toContain('pointerEvents="none"');
    expect(component).toContain("LEAVE_NOTICE_MS");
    expect(component).toContain("opacity");
    expect(component).not.toMatch(/translate|scale/);
    // Le fondu court commun (theme/motion.ts), à l'aller et au retour.
    expect(component.match(/duration: duration\.quick, easing: easing\.standard/g)).toHaveLength(2);
    expect(SCREEN).toContain('if (kind === "leave") return t.player.leaveLink(name);');
    expect(SCREEN).toContain("if (announced) AccessibilityInfo.announceForAccessibility(announced);");
    // Couleurs par jetons seulement.
    expect(SCREEN).toContain("leavePill: { backgroundColor: color.voileImage,");
    expect(SCREEN).toContain("leaveText: { color: color.surImage,");
  });
});

describe("lien « /p/ » : des textes neutres (photo, carrousel ou vidéo)", () => {
  it("isInstagramPost : permis /p/ (avec ou sans pseudo, avec paramètres) ; refusé /reel/, /tv/, TikTok, vide", () => {
    expect(isInstagramPost("https://www.instagram.com/p/CodeExemple1/?img_index=2")).toBe(true);
    expect(isInstagramPost("https://instagram.com/compte.exemple/p/CodeExemple1/")).toBe(true);
    expect(isInstagramPost("https://www.instagram.com/reel/CodeExemple1/")).toBe(false);
    expect(isInstagramPost("https://www.instagram.com/tv/CodeExemple1/")).toBe(false);
    expect(isInstagramPost("https://www.tiktok.com/@exemple/photo/7554393000504266014")).toBe(false);
    expect(isInstagramPost(null)).toBe(false);
  });

  it("textes FR et EN, mot pour mot ; aucun ne dit « vidéo »", () => {
    expect(fr.player.postTitle("Instagram")).toBe("Publication Instagram");
    expect(fr.player.postBy("Instagram", "exemple")).toBe("Publication Instagram de @exemple");
    expect(fr.player.postHelp).toBe("Affichez la pièce, puis touchez « Spotter ce moment ».");
    expect(fr.player.postPrivacy("Instagram")).toBe("Publication affichée par Instagram, sans téléchargement. Seule l'image de l'écran est envoyée, puis effacée de votre iPhone.");
    expect(fr.player.postPlay("Instagram")).toBe("Afficher la publication Instagram");
    expect(en.player.postTitle("Instagram")).toBe("Instagram post");
    expect(en.player.postBy("Instagram", "exemple")).toBe("Instagram post by @exemple");
    expect(en.player.postHelp).toBe("Show the piece, then tap “Spot this moment”.");
    expect(en.player.postPlay("Instagram")).toBe("Show the Instagram post");
    expect(fr.player.postOpening).toBe("Ouverture de la publication…");
    expect(fr.player.postHint).toBe("La publication est alors chargée et votre choix est retenu.");
    expect(en.player.postOpening).toBe("Opening the post…");
    expect(en.player.postHint).toBe("The post then loads and your choice is remembered.");
    for (const text of [fr.player.postTitle("I"), fr.player.postBy("I", "x"), fr.player.postHelp, fr.player.postPrivacy("I"), fr.player.postPlay("I"), fr.player.postLineLead("I"), fr.player.postOpening, fr.player.postHint]) {
      expect(text.toLowerCase()).not.toContain("vidéo");
    }
    for (const text of [en.player.postTitle("I"), en.player.postBy("I", "x"), en.player.postHelp, en.player.postPrivacy("I"), en.player.postPlay("I"), en.player.postLineLead("I"), en.player.postOpening, en.player.postHint]) {
      expect(text.toLowerCase()).not.toContain("video");
    }
  });

  it("écran : « /p/ » → textes neutres ; « /reel/ » et « /tv/ » → ceux d'aujourd'hui (titre de la page hôte compris)", () => {
    expect(SCREEN).toContain('const post = platform === "instagram" && isInstagramPost(link?.canonicalUrl ?? url);');
    expect(SCREEN).toContain(
      'const title = video.platform === "instagram" && isInstagramPost(video.canonicalUrl) ? t.player.postTitle(t.spotter.platformName[video.platform]) : t.player.frameTitle(t.spotter.platformName[video.platform]);'
    );
    expect(SCREEN).toContain("const lineLead = post ? t.player.postLineLead(name) : t.player.firstPlay.lineLead(name);");
  });

  it("écran d'ouverture et indice VoiceOver : permis « /p/ » → neutres ; refusé : « vidéo » sans condition", () => {
    // Permis : « /p/ » prend les textes neutres, « /reel/ » et « /tv/ » gardent ceux d'aujourd'hui.
    // Retours du build 7 : la phrase d'ouverture suit `neutralOpening`, qui contient `post` (et le lien court TikTok).
    // Charte d'homogénéité (R25, 16 décembre 2026) : l'attente commune des médias, neutre pour une publication.
    expect(SCREEN).toContain('<MediaPreparing kind={neutralOpening ? "post" : "video"}');
    expect(SCREEN).toContain("const neutralOpening = post || ");
    expect(SCREEN).toContain("accessibilityHint={post ? t.player.postHint : t.player.firstPlay.hint}");
    // Refusé : le texte « vidéo » affiché ou lu sans tenir compte de « /p/ ».
    expect(SCREEN).not.toContain("{t.player.opening}");
    expect(SCREEN).not.toContain("accessibilityHint={t.player.firstPlay.hint}");
  });
});

describe("dans le repli, l'image à entourer est celle de l'écran", () => {
  it("la carte d'Instagram telle quelle (nos commandes ne déplaçaient pas l'image peinte)", () => {
    expect(INSTAGRAM_OUR_CONTROLS).toBe(false);
    expect(SCREEN).toContain("const IG_FRAME_SCRIPT = INSTAGRAM_OUR_CONTROLS ? instagramFrameScript(hostOrigin(BASE_URL)) : null;");
  });
});
