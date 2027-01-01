import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  IG_CARD_LOOKS_MAX,
  IG_CARD_LOOKS_MS,
  IG_DOUBT_LOOKS_MS,
  IG_BLANK_PAGES,
  IG_NO_READINGS,
  IG_RIGHTS_CARD_LOOKS_MS,
  igCard,
  igDisputed,
  igNextLook,
  igRead,
  igRefused,
  type IgReading,
  type IgReadings,
} from "../src/lib/instagram-verdict";
import { standardInstagramEmbed } from "../src/lib/instagram-standard-embed";
import { IG_MUSIC_REASON_CONFIRMED } from "../src/lib/player-flags";
import { instagramHostPage } from "../src/lib/player-host-page";
import { igInitialState } from "../src/lib/instagram-official";
import { LOST_REOPENINGS } from "../src/lib/player-patience";

// Retour du fondateur sur le build 16 (1er janvier 2027) : « je veux que tu comprennes pourquoi instagram nous bloque parfois.
// et c'est tout de suite donc […] que notre app réessaye toute seule automatiquement ne fonctionne pas comme je te l'avais
// demandé car dans de précédent test lorsque je faisais réessayer ça fonctionnait ».

const read = (path: string) => readFileSync(join(__dirname, "..", "src", path), "utf8");
const gate = read("components/official-gate.tsx");
const precheckGate = read("components/instagram-precheck-gate.tsx");
const spot = read("components/official-spot.tsx");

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
/** Le téléphone lit ; le lecteur, dans sa propre page. */
const after = (readings: IgReading[], from: IgReadings = IG_NO_READINGS) => readings.reduce((all, one) => igRead(all, one, "phone"), from);
const player = (readings: IgReading[], from: IgReadings = IG_NO_READINGS) => readings.reduce((all, one) => igRead(all, one, "player"), from);
/** Une page du lecteur muette jusqu'au bout : il a eu sa chance. */
const SILENT: IgReading = { playable: "unknown", reason: "timeout" };
const HEARD = player([SILENT]);
const REFUSED = igRefused(IG_NO_READINGS, true);

describe("la carte « À voir dans Instagram » : jamais sur une seule lecture", () => {
  it("un seul « non », quel qu'il soit : rien n'est montré, la vidéo est encore demandée", () => {
    for (const reading of [RIGHTS, MUSIC, NO_FILE, MISSING, EMPTY, ...PASSING]) {
      expect(igCard(after([reading])), JSON.stringify(reading)).toBeNull();
      expect(igCard(player([reading])), JSON.stringify(reading)).toBeNull();
    }
    expect(igCard(IG_NO_READINGS)).toBeNull();
  });

  it("les droits lus deux fois : la carte, avec la musique quand une lecture la nomme", () => {
    expect(igCard(player([RIGHTS], after([RIGHTS])))).toBe("app_only");
    expect(igCard(player([RIGHTS], after([MUSIC])))).toBe("music");
    expect(igCard(after([MUSIC], player([RIGHTS])))).toBe("music");
    expect(igCard(after([RIGHTS, RIGHTS], HEARD))).toBe("app_only");
    // La raison « musique » a été mesurée sur de vraies vidéos (essai du build 16) : la constante reste allumée.
    expect(IG_MUSIC_REASON_CONFIRMED).toBe(true);
  });

  it("pas de fichier vidéo, page introuvable : trois lectures (cela peut passer)", () => {
    expect(igCard(after([NO_FILE, NO_FILE], HEARD))).toBeNull();
    expect(igCard(after([NO_FILE, MISSING, NO_FILE], HEARD))).toBe("app_only");
    expect(igCard(after([NO_FILE, RIGHTS, NO_FILE], HEARD))).toBe("app_only");
    // Introuvable à chaque lecture : « compte privé, publication retirée… », même sans refus de Meta (notre serveur garde
    // son code 24 h).
    expect(igCard(after([MISSING, MISSING, MISSING], HEARD))).toBe("refused");
  });

  it("jamais avant que la page du lecteur ait eu sa chance de parler ; les droits, eux, lus trois fois, suffisent", () => {
    expect(igCard(after([RIGHTS, RIGHTS]))).toBeNull();
    expect(igCard(after([RIGHTS, RIGHTS, RIGHTS]))).toBe("app_only");
    expect(igCard(after([NO_FILE, NO_FILE, NO_FILE, MISSING]))).toBeNull();
    expect(igCard(player([SILENT], after([NO_FILE, NO_FILE, NO_FILE])))).toBe("app_only");
    expect(igCard(player([EMPTY], after([NO_FILE, NO_FILE, NO_FILE])))).toBe("app_only");
  });

  it("un « oui » du lecteur efface tout ; celui du téléphone, seulement les « non » du téléphone", () => {
    expect(igCard(after([RIGHTS, YES, RIGHTS], HEARD))).toBeNull();
    expect(igCard(after([NO_FILE, NO_FILE, YES, NO_FILE, NO_FILE], HEARD))).toBeNull();
    expect(igCard(player([RIGHTS, YES], after([RIGHTS, RIGHTS])))).toBeNull();
    expect(igCard(player([RIGHTS], after([YES], player([RIGHTS]))))).toBe("app_only");
    expect(igCard(player([NO_FILE, NO_FILE], after([YES], player([NO_FILE]))))).toBe("app_only");
  });

  // Relecture du 1er janvier 2027 : le téléphone lisait « oui », le lecteur « non » ; la carte venait et repartait, quinze
  // pages d'Instagram en deux minutes.
  it("un « oui » du téléphone retire la carte une fois ; démentie par le lecteur, elle reste", () => {
    const card = player([NO_FILE], after([NO_FILE, NO_FILE]));
    expect(igCard(card)).toBe("app_only");
    const lifted = after([YES], card);
    expect(igCard(lifted)).toBeNull();
    expect(igCard(player([NO_FILE], lifted))).toBeNull();
    const back = player([NO_FILE, NO_FILE], lifted);
    expect(igCard(back)).toBe("app_only");
    expect(igDisputed(back)).toBe(true);
    expect(igCard(after([YES, YES, YES], back))).toBe("app_only");
    expect(igNextLook({ readings: back, looks: 3, cardLooks: 1 })).toBeNull();
    // Ses droits : une fois suffit. Et s'il la lit enfin, elle s'ouvre.
    expect(igCard(player([MUSIC], lifted))).toBe("music");
    expect(igCard(player([YES], back))).toBeNull();
  });

  it("un mur de connexion, une lenteur, un réseau absent ne disent jamais rien, même répétés", () => {
    expect(igCard(after([...PASSING, ...PASSING, ...PASSING]))).toBeNull();
    expect(igCard(after([...PASSING, ...PASSING], REFUSED))).toBeNull();
    expect(igCard(player([SILENT, SILENT, SILENT, SILENT], REFUSED))).toBeNull();
    // Une page vide non plus, sans refus de Meta : c'est la réouverture et le guide (lib/player-patience.ts).
    expect(igCard(after([EMPTY, EMPTY, EMPTY, EMPTY]))).toBeNull();
    expect(igCard(player([EMPTY, EMPTY, EMPTY, EMPTY]))).toBeNull();
  });
});

describe("Meta refuse le code d'intégration", () => {
  it("seul, il n'arrête plus rien ; la page d'Instagram le confirme, dans un sens ou dans l'autre, quel que soit l'ordre", () => {
    expect(igCard(REFUSED)).toBeNull();
    expect(igCard(after([EMPTY], REFUSED))).toBe("refused");
    expect(igCard(igRefused(after([EMPTY]), true))).toBe("refused");
    expect(igCard(after([MISSING], REFUSED))).toBe("refused");
    expect(igCard(after([MUSIC], REFUSED))).toBe("music");
    expect(igCard(after([YES], REFUSED))).toBeNull();
  });

  it("le téléphone ne lit rien (page de connexion) : deux pages du lecteur arrivées vides confirment le refus", () => {
    expect(IG_BLANK_PAGES).toBe(2);
    expect(igCard(player([EMPTY], after([PASSING[0]!], REFUSED)))).toBeNull();
    expect(igCard(player([EMPTY, EMPTY], after([PASSING[0]!], REFUSED)))).toBe("refused");
    expect(igCard(player([YES, EMPTY, EMPTY], REFUSED))).toBeNull();
  });

  it("script coupé par le serveur : la page du lecteur ne dira jamais rien, le refus vaut réponse", () => {
    expect(igCard(igRefused(IG_NO_READINGS, false))).toBe("refused");
    expect(igCard(igRefused(after([YES]), false))).toBeNull();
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
    const rights = player([RIGHTS], after([RIGHTS]));
    expect(igNextLook({ readings: rights, looks: 2, cardLooks: 0 })).toBe(IG_RIGHTS_CARD_LOOKS_MS[0]);
    expect(igNextLook({ readings: rights, looks: 2, cardLooks: 1 })).toBeNull();
    expect(IG_CARD_LOOKS_MAX).toBeGreaterThanOrEqual(IG_CARD_LOOKS_MS.length);
  });

  it("branché : chaque lecture passe par la porte ; comptée à part des réouvertures ; aussi au retour dans l'app ; rien écran recouvert", () => {
    expect(precheckGate).toContain('const allowed = autoRetryBudget.waitMs("look", now) === 0;');
    expect(precheckGate).toContain('if (carded && next === "active") look();');
    expect(precheckGate).toContain("const watched = !paused && !held && (wait !== null || (carded && cardLooks < IG_CARD_LOOKS_MAX && !igDisputed(readings)));");
    expect(gate).toContain("paused={!focused} held={occupied} onRead={onRead}>");
    expect(gate).toContain("onSaid={onSaid}");
    // Une vidéo déjà à l'écran n'est jamais retirée par une lecture tardive.
    expect(gate).toContain("if (opened.current && reading.playable !== true) return;");
  });
});

// Relecture du 1er janvier 2027, sur le vrai écran avec un faux Instagram : les cas que la première version manquait.
describe("le lecteur rouvert ne fait rien perdre", () => {
  it("une pièce entourée, des mots, une recherche partie ou ses résultats : rien ne recharge ni ne recouvre le lecteur", () => {
    expect(spot).toContain('const occupied = tracing || circled || searchUnderway(question.flow) || floors.floor === "pieces";');
    expect(spot).toContain("if (lost) return busy || !inFront || starting ? undefined : resume(shown.current);");
    expect(gate).toContain("usePlayerPatience({ paused: !focused || elsewhere !== null || occupied, onAttempt })");
    expect(gate).toContain('const cardReason = stage.kind === "instagram" && !occupied ? igCard(stage.readings) : null;');
    expect(gate).toContain("const guide = answered || occupied ? null : patience.guide;");
    expect(precheckGate).toContain("const cardReason = held ? null : igCard(readings);");
  });

  it("rouvert au même élément et au même instant ; il joue s'il jouait, s'il n'avait pas encore joué, ou si le membre le demande", () => {
    expect(spot).toContain("show({ item: photoIndex, seconds: itemPlays ? currentTime : 0, play: playing || !played.current, silenced: soundOff });");
    expect(spot).toContain("if (!value && playWanted) show({ ...shown.current, play: true });");
    // Demandée depuis les résultats, plus rien d'entouré (« Une autre pièce de cette vidéo ») : la demande n'atteignait pas le
    // lecteur suivant, qui s'ouvrait en pause.
    expect(spot).toContain("const onPlayWanted = useCallback(() => show({ ...shown.current, play: true }), [show]);");
    expect(gate).toContain('startAt={resume ? { key: opening?.startAt.key ?? "", photoIndex: resume.item, seconds: resume.seconds } : opening?.startAt}');
    expect(gate).toContain("playWhenReady={stage.playNow && (resume === null || resume.play)}");
  });

  // Dernière relecture du 1er janvier 2027 : ce que le membre a en main ne dépend plus du lecteur qui s'arrête.
  it("arrêté avant le moment demandé, il se rouvre à ce moment ; une autre recherche choisie entre-temps l'emporte", () => {
    expect(spot).toContain("if (!revealed || !(arrived.current || playing || there)) return show({ ...shown.current, silenced: soundOff });");
    expect(gate).toContain("const resume = stage.resume !== null && stage.resume.opening === opening ? stage.resume.at : null;");
    // Une page muette ou vide rend aussi ce que le membre voyait, pas seulement une vidéo perdue.
    expect(gate).toContain("const resume = at ? { at, opening: lastStart.current } : null;");
    // Le moment de cette autre recherche se lit encore : rouvert avant, le lecteur montrait son image à l'ancien moment.
    expect(gate).toContain("starting={start.pending}");
  });

  it("le son coupé reste coupé, les mots restent écrits, « ‹ » mène toujours aux résultats quittés", () => {
    expect(igInitialState({ scripted: true, silenced: true })).toMatchObject({ silenced: true, unmuteOnPlay: false });
    expect(igInitialState({ scripted: true })).toMatchObject({ silenced: false, unmuteOnPlay: true });
    expect(gate).toContain("silenced={resume?.silenced}");
    expect(spot).toContain("useState(() => ({ query: keptRef.current.words }))");
    expect(spot).toContain("useState<string | null>(keptRef.current.resultBehind)");
    expect(spot).toContain("if (!back && reopenedBehind.current) setResultBehind(reopenedBehind.current);");
  });

  it("assez rouverte, la carte d'Instagram attend que le membre ait fini avec sa pièce entourée", () => {
    expect(spot).toContain('const lost = (driver.card && driver.cardReason === "lost" && !bare.current && (onLost !== undefined || busy)) || crashed;');
    // Déjà montrée, elle le reste : l'image figée se perdait dès que le doigt s'y posait, et la recherche partait avec l'instant
    // de l'ancien lecteur.
    expect(spot).toContain('if (driver.card && driver.cardReason === "lost" && onLost === undefined && !busy) bare.current = true;');
    expect(spot).toMatch(/if \(!shot \|\| !alive\.current\) return;\s*setMomentHint\(false\);\s*setFrozen\(true\);/);
  });

  it("la vidéo ne s'amorce pas (économie d'énergie) pendant qu'une pièce est entourée sur la copie : elle reste à l'écran", () => {
    expect(spot).toContain("layersShown={layersShown || (posed !== null && (tracing || circled))}");
  });

  it("le guide ne couvre pas l'écran à l'instant où le membre finit ce qu'il faisait : son attente repart de là", () => {
    expect(gate).toContain("if (alive.current && wasOccupied.current && !now && overdue.current) begin();");
  });

  it("la copie du moment reste entourable d'un lecteur au suivant ; effacée, elle n'est jamais reposée ni cherchée", () => {
    // Le lecteur remplacé n'efface plus que ses propres images ; la porte efface la copie au départ, ou à la recherche suivante.
    expect(spot).toContain("useEffect(() => () => capturer.clear(), [capturer]);");
    expect(gate).toContain("if (copy !== null) return () => forgetMomentCopy(copy, keptRef.current);");
    expect(gate).toContain("useEffect(() => () => leaveOfficialSpot(keptRef.current), []);");
    expect(spot).toContain("const initialPosed: Posed | null = momentImage && !erasedCopies.has(momentImage.uri)");
    // Cherchée, elle est au brouillon : une capture choisie dans le guide le remplace, et il l'efface lui-même.
    expect(spot).toContain("&& (!keptRef.current.searched.has(momentImage.uri) || getDraft()?.localImageUri === momentImage.uri)");
    expect(spot).toContain("if (erasedCopies.has(uri)) return;\n  erasedCopies.add(uri);\n  if (!kept.searched.has(uri)) discardLocalFile(uri);");
    expect(spot).toContain("const image = momentRef.current && !erasedCopies.has(momentRef.current.uri) ? momentRef.current : null;");
  });

  it("l'attente repart de zéro à chaque réouverture et quand la carte est retirée : la capture est proposée à l'heure", () => {
    const body = gate.slice(gate.indexOf("const resumePlayer = useCallback("), gate.indexOf("// ---- 1. Les lectures"));
    expect(body).toContain("begin();");
    expect(body).toContain("opened.current = false;");
    expect(gate).toContain("if (wasCarded.current && !carded) begin();");
  });

  it("la carte d'Instagram telle quelle n'est pas une vidéo ouverte ; une vidéo ouverte n'est plus relue", () => {
    expect(gate).toContain("if (!raw) opened.current = true;");
    expect(gate).toContain('note(raw ? { playable: "unknown", reason: "timeout" } : { playable: true }, "player");');
    expect(igNextLook({ readings: player([YES], after([NO_FILE])), looks: 1, cardLooks: 0 })).toBeNull();
  });

  // Seconde enquête du 1er janvier 2027 : après les réouvertures, l'écran restait pour toujours sur « La vidéo ne démarre pas ? ».
  it("aucune page sans vidéo n'est montrée telle quelle : voile, essais qui s'espacent, capture proposée ; une page qui dit la vidéo lisible est rouverte sans attendre", () => {
    expect(spot).toContain('const EMPTY_PAGE: readonly (IgCardReason | null)[] = ["no_video", "no_answer", "not_found", "not_playable"];');
    expect(spot).toContain("const veiled = reopening || lost || (driver.card && EMPTY_PAGE.includes(driver.cardReason));");
    expect(spot).toContain('driver.cardReason === "no_video" && flags?.playable !== true ? REOPEN_AFTER_NO_VIDEO_MS : 0');
    expect(spot).toContain("reel: !!rest.url && !isInstagramPost(rest.url)");
  });

  it("une vidéo perdue en route est rouverte trois fois au plus, puis la carte d'Instagram la lit", () => {
    expect(gate).toContain("onLost={stage.mount < LOST_REOPENINGS ? resumePlayer : undefined}");
    expect(LOST_REOPENINGS).toBe(3);
  });

  it("une relecture du téléphone donne aussi la sorte et le format, avant le lecteur", () => {
    const look = precheckGate.slice(precheckGate.indexOf("const look = () => {"));
    expect(look.indexOf("setKnownAspect(precheck.aspect);")).toBeGreaterThan(0);
    expect(look.indexOf("setKnownAspect(precheck.aspect);")).toBeLessThan(look.indexOf("onRead(precheck);"));
  });
});
