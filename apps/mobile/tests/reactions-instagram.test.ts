import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ChatMessage } from "@monapp/shared-types";
import { setActiveLocale } from "../src/i18n";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { canForward, copyableText, forwardedContent, hasReactionBadge, messageActionsFor } from "../src/lib/conversations";
import { REACTION_BADGE_OVERHANG, REACTION_GLYPH_ROOM, reactionPillWidth, menuPlacement, messageMenuDate, previewFitFor } from "../src/lib/message-thread";

// Croquis 59 « Réactions comme Instagram » (ReactionsInstagram.dc.html), validé par le fondateur le 18 décembre 2026
// (« Croquis 59 validé ») : le menu d'un message, comme sur Instagram.
// - En tête, la date du message, petite, grise, en capitales, qui ne se touche pas (« HIER, 23 h 27 »).
// - Répondre, Copier, Transférer, puis « Voir la publication » (VoiceOver), Supprimer (les vôtres, l'alerte au centre)
//   ou Signaler en rouge (les messages reçus). « Bloquer » quitte ce menu ; il reste dans le « ••• » de l'en-tête.
// - L'émoji survolé se pose sur un rond clair DANS la capsule (plus rien ne dépasse de son bord).
// - La capsule, la bulle soulevée (sa pastille de réactions comprise) et le menu ne se touchent jamais : 10 points.
// La logique sans écran, puis les fichiers lus comme du texte (pas de rendu de composants ici).

afterEach(() => setActiveLocale("fr"));

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
const sheet = read("components/message-actions-sheet.tsx");
const screen = read("app/(app)/conversation.tsx");
const icons = read("components/message-icons.tsx");
/** Une date à l'heure de l'appareil, en texte ISO comme celles du serveur. */
const at = (year: number, month: number, day: number, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute).toISOString();

const message = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m-1",
  mine: false,
  text: "Elle existe aussi en noir.",
  wish: null,
  createdAt: "2026-12-17T22:27:00.000Z",
  ...over,
});
const post = { available: true as const, id: "post-1", author: { id: "u", username: "lou", displayName: "Lou", avatarUrl: null }, thumbUrl: null, caption: null };
const piece = {
  title: "Veste",
  imageUrl: "https://example.test/a.jpg",
  imageThumbUrl: "https://example.test/a-thumb.jpg",
  merchantName: null,
  merchantUrl: null,
  isAffiliate: false,
  productMatchId: null,
  priceMin: null,
  currency: null,
};

describe("la date en tête du menu (lib/message-thread.ts, messageMenuDate)", () => {
  const now = new Date(2026, 11, 18, 10, 5);

  it("aujourd'hui, hier, le jour de la semaine jusqu'à six jours, puis la date ; l'heure comme partout dans l'app", () => {
    expect(messageMenuDate(at(2026, 12, 18, 10, 5), "fr", now)).toEqual({ day: "Aujourd'hui", time: "10\u00a0h\u00a005" });
    expect(messageMenuDate(at(2026, 12, 17, 23, 27), "fr", now)).toEqual({ day: "Hier", time: "23\u00a0h\u00a027" });
    expect(messageMenuDate(at(2026, 12, 15, 9, 5), "fr", now)).toEqual({ day: "mardi", time: "9\u00a0h\u00a005" });
    expect(messageMenuDate(at(2026, 11, 2, 14, 0), "fr", now)).toEqual({ day: "2 novembre", time: "14\u00a0h\u00a000" });
    expect(messageMenuDate(at(2025, 11, 2, 14, 0), "fr", now)).toEqual({ day: "2 novembre 2025", time: "14\u00a0h\u00a000" });
    // Une date un peu en avance (horloge de l'appareil) reste « aujourd'hui » ; une date illisible : pas de ligne.
    expect(messageMenuDate(at(2026, 12, 18, 10, 9), "fr", now)?.day).toBe("Aujourd'hui");
    expect(messageMenuDate("pas une date", "fr", now)).toBeNull();
  });

  it("en anglais aussi", () => {
    setActiveLocale("en");
    expect(messageMenuDate(at(2026, 12, 17, 23, 27), "en", now)).toEqual({ day: "Yesterday", time: "11:27\u00a0pm" });
    expect(messageMenuDate(at(2026, 12, 15, 9, 5), "en", now)).toEqual({ day: "Tuesday", time: "9:05\u00a0am" });
    expect(messageMenuDate(at(2026, 11, 2, 14, 0), "en", now)).toEqual({ day: "November 2", time: "2:00\u00a0pm" });
  });

  it("le menu l'écrit en tête, en petites capitales grises (le surtitre de l'app), le jour seul en capitales, sans bouton", () => {
    // Point 74 (retours du build 12) : le jour en cours de l'horloge commune (le menu reste monté passé minuit).
    expect(sheet).toContain("const dayStart = useDayStart();");
    expect(sheet).toContain("const when = date ? messageMenuDate(date, getActiveLocale(), new Date(dayStart)) : null;");
    // Plus grande taille du texte (retours du build 11, point 69) : « AUJOURD'HUI » ne grandit que tant qu'il tient entier.
    expect(sheet).toContain("const dateCap = when ? overlineMaxScale(`${when.day}, ${when.time}`, cardWidth - 2 * ITEM_SIDE) : undefined;");
    expect(sheet).toMatch(/<Text style=\{\[styles\.date, dateSize\]\} testID="date-message" allowFontScaling=\{false\}>\s*\{when\.day\}\s*<Text style=\{styles\.dateTime\} allowFontScaling=\{false\}>\{`, \$\{when\.time\}`\}<\/Text>\s*<\/Text>/);
    expect(sheet).toContain("date: { ...surtitre, color: color.acier, paddingHorizontal: ITEM_SIDE, paddingTop: DATE_TOP, paddingBottom: DATE_HEIGHT - SURTITRE_LINE - DATE_TOP },");
    expect(sheet).toContain('dateTime: { textTransform: "none" },');
    expect(sheet).toContain("const DATE_HEIGHT = 32;");
    // La hauteur attendue avant la mesure compte la date ; une autre date fait remesurer le menu.
    expect(sheet).toContain(": (when ? DATE_HEIGHT : CARD_END) + actions.length * ITEM_HEIGHT + CARD_END;");
    expect(sheet).toContain('const content = [when ? `${when.day}, ${when.time}` : "", ...actions, labelScale, dateScale].join(" ");');
    // L'écran lui donne la date du message touché.
    expect(screen).toContain("date={menuView?.message.createdAt ?? null}");
  });
});

describe("ce que propose le menu d'un message (lib/conversations.ts)", () => {
  const all = { actions: true, open: true, canWrite: true, reactions: true };

  it("dans l'ordre du croquis : Répondre, Copier, Transférer, (Voir la publication), puis Signaler ou Supprimer ; jamais « Bloquer »", () => {
    expect(messageActionsFor(message(), all)).toEqual(["reply", "copy", "forward", "report"]);
    expect(messageActionsFor(message({ mine: true }), all)).toEqual(["reply", "copy", "forward", "delete"]);
    expect(messageActionsFor(message({ post }), all)).toEqual(["reply", "copy", "forward", "openPost", "report"]);
    for (const list of [messageActionsFor(message(), all), messageActionsFor(message({ deleted: true, text: null }), all)]) expect(list).not.toContain("block");
  });

  it("sans les six réactions (pas de migration 0060) : « Aimer » reste en tête du menu, faute de capsule", () => {
    expect(messageActionsFor(message(), { ...all, reactions: false })).toEqual(["like", "reply", "copy", "forward", "report"]);
  });

  it("copier : le texte de la bulle, tel quel ; rien pour un message supprimé ou une carte seule", () => {
    expect(copyableText(message())).toBe("Elle existe aussi en noir.");
    expect(copyableText(message({ text: "  " }))).toBeNull();
    expect(copyableText(message({ text: null, post }))).toBeNull();
    expect(copyableText(message({ deleted: true, text: null }))).toBeNull();
  });

  it("transférer : le texte et la publication, par le chemin d'« Envoyer » ; jamais un message supprimé ni la carte d'une pièce", () => {
    expect(canForward(message(), { actions: false })).toBe(true);
    expect(canForward(message({ text: null, post }), { actions: true })).toBe(true);
    // Une publication ne se joint qu'avec les actions du serveur (0044), et seulement si elle est encore visible.
    expect(canForward(message({ text: null, post }), { actions: false })).toBe(false);
    expect(canForward(message({ post: { available: false } }), { actions: true })).toBe(false);
    // La carte d'une envie ou d'une proposition : le serveur ne joint que les vôtres ; pas de transfert à moitié.
    expect(canForward(message({ wish: piece }), { actions: true })).toBe(false);
    expect(canForward(message({ deleted: true, text: null }), { actions: true })).toBe(false);
    expect(messageActionsFor(message({ wish: piece }), all)).toEqual(["reply", "copy", "report"]);
    expect(forwardedContent(message({ post }))).toEqual({ text: "Elle existe aussi en noir.", postId: "post-1" });
    expect(forwardedContent(message({ text: null, post }))).toEqual({ text: null, postId: "post-1" });
    expect(forwardedContent(message())).toEqual({ text: "Elle existe aussi en noir.", postId: null });
  });

  it("la pastille des réactions pend sous la bulle dès qu'un des deux membres a réagi", () => {
    expect(hasReactionBadge(message())).toBe(false);
    expect(hasReactionBadge(message({ liked: { mine: false, theirs: true } }))).toBe(true);
    expect(hasReactionBadge(message({ reactions: { mine: "laugh", theirs: null } }))).toBe(true);
  });
});

describe("la capsule, la bulle soulevée et le menu ne se touchent jamais", () => {
  const base = { top: 55, bottom: 844 - 70 - 16, gap: 10, capsuleHeight: 52 };

  it("menu dessous : il commence 10 points sous la pastille des réactions qui pend sous la bulle", () => {
    const place = menuPlacement({ ...base, anchorTop: 380, anchorHeight: 60, menuHeight: 198, overhang: REACTION_BADGE_OVERHANG });
    expect(place).toEqual({ previewTop: 380, previewHeight: 60, menuTop: 380 + 60 + 16 + 10 });
    // Sans pastille : comme avant.
    expect(menuPlacement({ ...base, anchorTop: 380, anchorHeight: 60, menuHeight: 198 }).menuTop).toBe(380 + 60 + 10);
  });

  it("peu de place dessous : la bulle remonte d'autant (la pastille comptée), le menu reste au-dessus de la zone d'écriture", () => {
    const menuHeight = 198;
    const anchorTop = base.bottom - 10 - menuHeight - 60 + 8;
    const place = menuPlacement({ ...base, anchorTop, anchorHeight: 60, menuHeight, overhang: REACTION_BADGE_OVERHANG });
    expect(place.menuTop + menuHeight).toBeLessThanOrEqual(base.bottom);
    expect(place.menuTop - (place.previewTop + place.previewHeight + REACTION_BADGE_OVERHANG)).toBe(10);
  });

  it("le dernier message : il remonte, ses réactions au-dessus, sa pastille puis le menu dessous (1er janvier 2027)", () => {
    const place = menuPlacement({ ...base, anchorTop: base.bottom - 40, anchorHeight: 40, menuHeight: 198, overhang: REACTION_BADGE_OVERHANG });
    expect(place).toEqual({ previewTop: base.bottom - 198 - 10 - 16 - 40, previewHeight: 40, menuTop: base.bottom - 198 });
  });

  it("sa largeur est donnée, jamais mesurée dans la bulle : sur « ? », le smiley était coupé en deux", () => {
    // Autour des émojis : 2 de cerne et 4 de marge de chaque côté. Un émoji de 14 occupe 18 points sur iPhone.
    expect(REACTION_GLYPH_ROOM).toBeGreaterThanOrEqual(19);
    expect(reactionPillWidth(1)).toBe(32);
    expect(reactionPillWidth(2)).toBe(53);
    expect(reactionPillWidth(1, "heart")).toBe(28);
    expect(reactionPillWidth(2, "heart")).toBe(41);
    expect(reactionPillWidth(0)).toBe(32);
    const screen = readFileSync(new URL("../src/app/(app)/conversation.tsx", import.meta.url), "utf8");
    expect(screen).toContain("{ width: reactionPillWidth(reactionGlyphs(message).length), gap: 1 }");
    expect(screen).toContain('likedGlyph: { width: REACTION_GLYPH_ROOM, textAlign: "center"');
  });

  it("l'écran donne la pastille au menu ; la conversation lui garde la même place sous la bulle", () => {
    expect(REACTION_BADGE_OVERHANG).toBe(16);
    expect(sheet).toContain("overhang: previewOverhang,");
    // Version 6 : sur un partage, la pastille est posée DANS le coin de sa photo, elle ne pend plus : rien à compter.
    expect(screen).toContain("previewOverhang={menuView?.anchor && hasReactionBadge(menuView.message) && !sharesPhoto(menuView.message) ? REACTION_BADGE_OVERHANG : 0}");
    expect(screen).toContain('likedPhoto: { position: "absolute", justifyContent: "flex-end", padding: space.sm },');
    expect(screen).toContain("blockLiked: { marginBottom: REACTION_BADGE_OVERHANG },");
    expect(screen).toContain("bottom: -REACTION_BADGE_OVERHANG,");
  });

  it("recette du lot 6 (texte ×1,8) : un message plus haut que sa place y est réduit en entier, jamais tranché au milieu d'une ligne", () => {
    // La place que laisse le menu (un long message de 400 points, un menu de 290 au texte très agrandi) : 341 points.
    const place = menuPlacement({ ...base, anchorTop: 250, anchorHeight: 400, menuHeight: 290 });
    expect(place.previewHeight).toBe(341);
    const fit = previewFitFor(400, place.previewHeight, true)!;
    // Réduit pour tenir exactement dans sa place, tenu par son coin haut du côté de son auteur (à droite : le vôtre).
    expect(fit.scale * 400).toBeCloseTo(place.previewHeight, 6);
    expect(fit.origin).toBe("top right");
    expect(previewFitFor(330, 200, false)).toEqual({ scale: 200 / 330, origin: "top left" });
    // À sa taille quand il tient (rien ne change) ; aucune place : réduit à rien (le menu seul, comme avant).
    expect(previewFitFor(60, 60, false)).toBeNull();
    expect(previewFitFor(60, 80, true)).toBeNull();
    expect(previewFitFor(0, 0, true)).toBeNull();
    expect(previewFitFor(60, 0, true)).toEqual({ scale: 0, origin: "top right" });
    // Le menu l'applique à la copie soulevée : plus aucune découpe (« overflow: hidden ») de la bulle. Recette du lot 8
    // (point 77) : seulement quand le début du texte ne peut pas être montré à sa taille (previewLinesFor). Lot 11 : un message à texte suit copyFitFor ; previewFitFor reste pour une carte seule.
    expect(sheet).toContain('copy && copy.scale < 1 ? { scale: copy.scale, origin: mine ? "top right" : "top left" } : anchor && place ? previewFitFor(liftedHeight, place.previewHeight, mine) : null;');
    expect(sheet).toContain("transformOrigin: previewFit.origin, transform: [{ scale: motion.travel.interpolate({ inputRange: [0, 1], outputRange: [1, previewFit.scale] }) }]");
    expect(sheet).not.toContain('{ height: place.previewHeight, overflow: "hidden" }');
  });
});

describe("le menu (components/message-actions-sheet.tsx)", () => {
  it("une seule liste, sans filet (1er janvier 2027, comme Instagram), le pictogramme à gauche du libellé ; Signaler et Supprimer en rouge ; plus d'icône de blocage", () => {
    expect(sheet).toContain('const DESTRUCTIVE: readonly MessageAction[] = ["unsend", "delete", "report"];');
    expect(sheet).not.toContain("styles.line");
    expect(sheet.indexOf("<ActionIcon action={action} />")).toBeLessThan(sheet.lastIndexOf("{actionLabel(action)}\n"));
    expect(sheet).not.toMatch(/groupGap|GROUP_GAP|BlockIcon/);
    expect(icons).not.toContain("BlockIcon");
    // Les libellés lus par VoiceOver (actions de la bulle et boutons du menu) viennent d'ici.
    expect(sheet).toContain("copy: t.messageActions.copy,");
    expect(sheet).toContain("forward: t.messageActions.forward,");
    // Les icônes du croquis, de la famille (trait de 1,4 point À L'ÉCRAN pour une icône de 20, components/icons.tsx) : deux feuilles pour Copier, l'avion d'« Envoyer » pour Transférer.
    expect(sheet).toContain('if (action === "copy") return <CopyIcon />;');
    expect(sheet).toContain('if (action === "forward") return <SendIcon size={20} tint={color.encre} />;');
    expect(icons).toContain('export function CopyIcon({ size = 20, tint = color.encre, strokeWidth = iconStroke(size) }: IconProps) {');
    expect(read("components/icons.tsx")).toContain("const points = size >= 22 ? 1.5 : size >= 15 ? 1.4 : 1.25;\n  return (points * box) / size;");
    expect(icons).toContain('<Path d="M8 8h11v12H8zM5 16V4h11"');
  });

  // 1er janvier 2027 (essai du build 16) : « on ne voit pas assez bien sur quel émoji on clique quand on glisse […] en le mettant plus gros ».
  // Le croquis 59 le gardait dans la capsule, sous le doigt qui le cachait ; il monte maintenant au-dessus, deux fois plus gros.
  it("l'émoji touché : deux fois plus gros, au-dessus de la capsule, jamais coupé ni derrière l'encoche ; les autres s'effacent un peu", () => {
    const constant = (name: string) => Number(new RegExp(`const ${name} = (-?[0-9.]+);`).exec(sheet)?.[1]);
    expect(constant("GLYPH_TOUCHED")).toBeGreaterThanOrEqual(2 * constant("GLYPH"));
    expect(constant("GLYPH_BOX")).toBeGreaterThan(constant("GLYPH_TOUCHED"));
    expect(constant("GLYPH_ASIDE")).toBeLessThan(1);
    expect(sheet).toContain("CAPSULE_HEIGHT / 2 + GLYPH_CLEAR + GLYPH_TOUCHED / 2");
    expect(sheet).toContain("capsuleTop + CAPSULE_HEIGHT / 2 - insets.top - GLYPH_TOUCHED / 2");
    // Dessinés par-dessus le verre, qui coupe ce qu'il contient ; les boutons, eux, restent dans la capsule, seuls lus par VoiceOver.
    // Devant le menu aussi, quand il s'ouvre au-dessus de la capsule.
    expect(sheet.indexOf('testID="reactions-dessins"')).toBeGreaterThan(sheet.indexOf('testID="reactions-glisser"'));
    expect(sheet.indexOf('testID="reactions-dessins"')).toBeGreaterThan(sheet.indexOf("{actions.map((action, index) => ("));
    expect(sheet).toMatch(/pointerEvents="none"\s+accessibilityElementsHidden\s+importantForAccessibility="no-hide-descendants"\s+style=[^\n]*\s+testID="reactions-dessins"/);
    // Dès que le doigt se pose ; un glissé garde la main quand le bouton se relâche.
    expect(sheet).toContain("onPressIn: (event: GestureResponderEvent) => show(aimed(spot, event)),");
    expect(sheet).toContain("if (!sliding.current) show(null);");
    // Le rond clair reste à sa place, dans la capsule.
    expect(constant("HOVER_SIZE")).toBeLessThanOrEqual(constant("REACTION_SIZE"));
    expect(sheet).toContain("backgroundColor: color.filet,");
    expect(sheet).toContain('style={[styles.reactionHover, { opacity: lift.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: "clamp" }) }]}');
  });

  // 1er janvier 2027 (essai du build 16) : « le temps qu'on passe à appuyer sur le message n'est pas assez rapide ».
  it("l'appui long d'un message : 0,22 s partout (une demi-seconde avant), plus long qu'un double appui lent du doigt", () => {
    expect(read("theme/motion.ts")).toContain("export const MESSAGE_HOLD_MS = 220;");
    for (const file of ["app/(app)/conversation.tsx", "components/message-post-card.tsx", "components/tried-piece-line.tsx", "components/tryon-message-image.tsx"]) expect(read(file), file).toContain("delayLongPress={MESSAGE_HOLD_MS}");
  });
});

describe("l'écran : Copier, Transférer, et « Bloquer » dans l'en-tête", () => {
  it("Copier : le texte part dans le presse-papiers dans le geste même, puis le message court commun", () => {
    const copy = screen.slice(screen.indexOf("function copyMessage("), screen.indexOf("function handleBubbleAction("));
    expect(screen).toContain('import * as Clipboard from "expo-clipboard";');
    expect(copy).toContain("const copying = Clipboard.setStringAsync(text).catch(() => false);");
    expect(copy).toContain("showToast(copied ? t.messageActions.copied : t.messageActions.copyError)");
    expect(copy).toContain("if (later) afterSheet.schedule(tell);");
    expect(screen).toContain('} else if (action === "copy") copyMessage(message, true);');
  });

  it("Transférer : la feuille « Envoyer » commune, titrée « Transférer », plusieurs personnes, une fois le menu replié", () => {
    expect(screen).toContain('else if (action === "forward") afterSheet.schedule(() => setForwardOf(message));');
    const mount = screen.slice(screen.indexOf("<SendSheet"), screen.indexOf("{pushOffer.sheet}"));
    expect(mount).toContain('card={forwardShown ? { kind: "forward", ...forwardedContent(forwardShown) } : null}');
    expect(mount).toContain("title={t.messageActions.forward}");
    expect(mount).toContain("multiple");
    expect(mount).toContain("actions={{}}");
    expect(mount).toContain('testID="feuille-transferer"');
  });

  it("« Bloquer » reste atteignable : le « ••• » de l'en-tête (avec « Signaler »), et le menu existant pour un message qui n'a que « Signaler »", () => {
    expect(screen).toContain('<ActionMenu label={t.messages.more} actions={profileActions} testID="conversation-options">');
    expect(screen).toContain('if (!reacting && list.every((action) => action === "report")) {');
    expect(read("components/report-block-menu.tsx")).toContain('key: "block",');
  });
});

describe("textes FR / EN", () => {
  it("les mêmes clés dans le même ordre, « vous », messages courts sans point, espace insécable avant « : »", () => {
    expect(Object.keys(en.messageActions)).toEqual(Object.keys(fr.messageActions));
    expect(Object.keys(en.sendSheet)).toEqual(Object.keys(fr.sendSheet));
    expect(fr.messageActions.copy).toBe("Copier");
    expect(fr.messageActions.forward).toBe("Transférer");
    expect(en.messageActions.forward).toBe("Forward");
    expect(fr.messageActions.copied).toBe("Message copié");
    expect(fr.messageActions.copyError).toBe("Le message n'a pas pu être copié. Réessayez.");
    expect(fr.sendSheet.forwardedInvitation("Lou")).toBe("Invitation envoyée à Lou, avec le message");
    expect(fr.sendSheet.failedFor("Lou", "x")).toContain("Lou\u00a0: ");
    for (const text of [fr.messageActions.copyError, fr.sendSheet.forwardPeopleEmpty, fr.messages.messageOptionsHint]) expect(text).not.toMatch(/\b(tu|toi|ton|ta|tes)\b/i);
  });
});
