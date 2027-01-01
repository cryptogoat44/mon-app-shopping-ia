import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  IG_CARD_LOOKS_MAX,
  IG_CARD_LOOKS_MS,
  IG_DOUBT_LOOKS_MS,
  IG_NO_READINGS,
  IG_RIGHTS_CARD_LOOKS_MS,
  igCard,
  igNextLook,
  igRead,
  igRefused,
  type IgReading,
  type IgReadings,
} from "../src/lib/instagram-verdict";
import { standardInstagramEmbed } from "../src/lib/instagram-standard-embed";
import { IG_MUSIC_REASON_CONFIRMED } from "../src/lib/player-flags";
import { instagramHostPage } from "../src/lib/player-host-page";

// Retour du fondateur sur le build 16 (1er janvier 2027) : « je veux que tu comprennes pourquoi instagram nous bloque parfois.
// et c'est tout de suite donc […] que notre app réessaye toute seule automatiquement ne fonctionne pas comme je te l'avais
// demandé car dans de précédent test lorsque je faisais réessayer ça fonctionnait ».

const read = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");
const gate = read("components/official-gate.tsx");
const precheckGate = read("components/instagram-precheck-gate.tsx");

const YES: IgReading = { playable: true };
const RIGHTS: IgReading = { playable: false, reason: "copyright_blocked" };
const MUSIC: IgReading = { playable: false, reason: "music_locked" };
const NO_FILE: IgReading = { playable: false, reason: "no_video_url" };
const MISSING: IgReading = { playable: false, reason: "not_embeddable" };
const EMPTY: IgReading = { playable: "unknown", reason: "page_changed" };
const PASSING: IgReading[] = [
  { playable: "unknown", reason: "login_wall" },
  { playable: "unknown", reason: "timeout" },
  { playable: "unknown", reason: "unreachable" },
];
const after = (readings: IgReading[], from: IgReadings = IG_NO_READINGS) => readings.reduce(igRead, from);
const REFUSED = igRefused(IG_NO_READINGS);

describe("la carte « À voir dans Instagram » : jamais sur une seule lecture", () => {
  it("un seul « non », quel qu'il soit : rien n'est montré, la vidéo est encore demandée", () => {
    for (const reading of [RIGHTS, MUSIC, NO_FILE, MISSING, EMPTY, ...PASSING]) expect(igCard(after([reading])), JSON.stringify(reading)).toBeNull();
    expect(igCard(IG_NO_READINGS)).toBeNull();
  });

  it("les droits lus deux fois : la carte, avec la musique quand une lecture la nomme", () => {
    expect(igCard(after([RIGHTS, RIGHTS]))).toBe("app_only");
    expect(igCard(after([MUSIC, RIGHTS]))).toBe("music");
    expect(igCard(after([RIGHTS, MUSIC]))).toBe("music");
    // La raison « musique » a été mesurée sur de vraies vidéos (essai du build 16) : la constante reste allumée.
    expect(IG_MUSIC_REASON_CONFIRMED).toBe(true);
  });

  it("pas de fichier vidéo, page introuvable : trois lectures (cela peut passer)", () => {
    expect(igCard(after([NO_FILE, NO_FILE]))).toBeNull();
    expect(igCard(after([NO_FILE, MISSING, NO_FILE]))).toBe("app_only");
    expect(igCard(after([NO_FILE, RIGHTS, NO_FILE]))).toBe("app_only");
  });

  it("un seul « oui » efface tous les « non »", () => {
    expect(igCard(after([RIGHTS, YES, RIGHTS]))).toBeNull();
    expect(igCard(after([NO_FILE, NO_FILE, YES, NO_FILE, NO_FILE]))).toBeNull();
    expect(igCard(after([RIGHTS, RIGHTS, YES]))).toBeNull();
  });

  it("un mur de connexion, une lenteur, un réseau absent ne disent jamais rien, même répétés", () => {
    expect(igCard(after([...PASSING, ...PASSING, ...PASSING]))).toBeNull();
    expect(igCard(after([...PASSING, ...PASSING], REFUSED))).toBeNull();
    // Une page vide non plus, sans refus de Meta : c'est la réouverture et le guide (lib/player-patience.ts).
    expect(igCard(after([EMPTY, EMPTY, EMPTY, EMPTY]))).toBeNull();
  });
});

describe("Meta refuse le code d'intégration", () => {
  it("seul, il n'arrête plus rien ; la page d'Instagram le confirme, dans un sens ou dans l'autre, quel que soit l'ordre", () => {
    expect(igCard(REFUSED)).toBeNull();
    expect(igCard(after([EMPTY], REFUSED))).toBe("refused");
    expect(igCard(igRefused(after([EMPTY])))).toBe("refused");
    expect(igCard(after([MISSING], REFUSED))).toBe("refused");
    expect(igCard(after([MUSIC], REFUSED))).toBe("music");
    expect(igCard(after([YES], REFUSED))).toBeNull();
  });

  it("la publication a été vue lisible : une page vide ensuite n'est qu'une page vide", () => {
    expect(igCard(after([YES, EMPTY, EMPTY], REFUSED))).toBeNull();
    expect(igCard(after([EMPTY, YES, EMPTY], REFUSED))).toBeNull();
  });

  it("le code écrit par l'app : au caractère près celui du serveur, accepté par la page hôte ; rien d'autre qu'une adresse d'Instagram", () => {
    const server = readFileSync(join(__dirname, "..", "..", "backend", "src", "lib", "instagramEmbed.ts"), "utf8");
    const app = read("lib/instagram-standard-embed.ts");
    const body = (source: string) => source.slice(source.indexOf("    `<blockquote"), source.indexOf("</a></blockquote>`"));
    expect(body(app).length).toBeGreaterThan(200);
    expect(body(app)).toBe(body(server));
    const html = standardInstagramEmbed("https://www.instagram.com/reel/AbCdEfGhIjK/?igsh=abc");
    expect(html).toContain('data-instgrm-permalink="https://www.instagram.com/reel/AbCdEfGhIjK/?utm_source=ig_embed&amp;utm_campaign=loading"');
    expect(html).not.toContain("igsh");
    expect(instagramHostPage(html, "Vidéo Instagram")).toContain("AbCdEfGhIjK");
    for (const other of ["https://www.tiktok.com/@a/video/7412345678901234567", "https://exemple.fr/reel/AbCdEfGhIjK/", "", "https://www.instagram.com/compte/"]) expect(standardInstagramEmbed(other), other).toBeNull();
  });
});

describe("les relectures, sans que le membre le voie", () => {
  it("un « non » est relu après 1 s, puis 2,5 s ; plus rien dès qu'il n'y a plus de doute", () => {
    expect([...IG_DOUBT_LOOKS_MS]).toEqual([1_000, 2_500]);
    expect(igNextLook({ readings: after([NO_FILE]), looks: 1, cardLooks: 0 })).toBe(1_000);
    expect(igNextLook({ readings: after([NO_FILE, NO_FILE]), looks: 2, cardLooks: 0 })).toBe(2_500);
    expect(igNextLook({ readings: after([NO_FILE, YES]), looks: 2, cardLooks: 0 })).toBeNull();
    expect(igNextLook({ readings: after([YES]), looks: 1, cardLooks: 0 })).toBeNull();
    expect(igNextLook({ readings: after([EMPTY]), looks: 1, cardLooks: 0 })).toBeNull();
    // Meta a refusé et rien ne le confirme encore (réseau, lenteur) : relu aussi ; plus une fois la publication vue.
    expect(igNextLook({ readings: after([PASSING[1]!], REFUSED), looks: 1, cardLooks: 0 })).toBe(1_000);
    expect(igNextLook({ readings: after([YES], REFUSED), looks: 1, cardLooks: 0 })).toBeNull();
    // La première lecture n'est pas finie : une seule à la fois.
    expect(igNextLook({ readings: after([RIGHTS]), looks: 0, cardLooks: 0 })).toBeNull();
  });

  it("la carte montrée, le téléphone vérifie encore ; une seule fois pour les droits, jamais levés aux mesures", () => {
    const refused = after([EMPTY], REFUSED);
    expect(IG_CARD_LOOKS_MS.map((_, index) => igNextLook({ readings: refused, looks: 1, cardLooks: index }))).toEqual([5_000, 15_000, 40_000, 60_000]);
    expect(igNextLook({ readings: refused, looks: 1, cardLooks: IG_CARD_LOOKS_MS.length })).toBeNull();
    const rights = after([RIGHTS, RIGHTS]);
    expect(igNextLook({ readings: rights, looks: 2, cardLooks: 0 })).toBe(IG_RIGHTS_CARD_LOOKS_MS[0]);
    expect(igNextLook({ readings: rights, looks: 2, cardLooks: 1 })).toBeNull();
    expect(IG_CARD_LOOKS_MAX).toBeGreaterThanOrEqual(IG_CARD_LOOKS_MS.length);
  });

  it("branché : chaque lecture passe par la porte ; comptée à part des réouvertures ; aussi au retour dans l'app ; rien écran recouvert", () => {
    expect(precheckGate).toContain('const allowed = autoRetryBudget.waitMs("look", now) === 0;');
    expect(precheckGate).toContain('if (carded && next === "active") look();');
    expect(precheckGate).toContain("const watched = !paused && (wait !== null || (carded && cardLooks < IG_CARD_LOOKS_MAX));");
    expect(gate).toContain("paused={!focused} onRead={onRead}>");
    expect(gate).toContain("onSaid={onSaid}");
    // Une vidéo déjà à l'écran n'est jamais retirée par une lecture tardive.
    expect(gate).toContain("if (opened.current && reading.playable !== true) return;");
  });
});
