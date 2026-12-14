import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setActiveLocale } from "../src/i18n";
import { darkPalette, lightPalette } from "../src/theme/tokens";
import {
  GROUP_GAP_MS,
  SEPARATOR_GAP_MS,
  bubbleCorners,
  clockTime,
  conversationTime,
  joinedAbove,
  menuBottom,
  menuPlacement,
  separatorLabel,
  threadLayout,
} from "../src/lib/message-thread";

// Build 11 : la messagerie plus belle, et le menu en verre « sur les messages
// seulement » (croquis « Conversations », « Conversation », « En écrivant »,
// « Menu en verre » et « Transparence et mouvements réduits », validés par le
// fondateur le 14 décembre 2026). La mise en page sans écran
// (lib/message-thread.ts), puis les écrans lus comme du texte.

afterEach(() => setActiveLocale("fr"));

const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
/** Une date à l'heure de l'appareil, en texte ISO comme celles du serveur. */
const at = (year: number, month: number, day: number, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute).toISOString();
// Lundi 14 décembre 2026, 15 h.
const NOW = new Date(2026, 11, 14, 15, 0);
const msg = (createdAt: string, mine: boolean) => ({ createdAt, mine });

describe("l'heure, dite comme ailleurs dans l'app", () => {
  it("« 14 h 28 », « 9 h 05 » ; « 2:28 pm », « 9:05 am », « 12:00 pm »", () => {
    expect(clockTime(new Date(2026, 11, 14, 14, 28), "fr")).toBe("14 h 28");
    expect(clockTime(new Date(2026, 11, 14, 9, 5), "fr")).toBe("9 h 05");
    expect(clockTime(new Date(2026, 11, 14, 14, 28), "en")).toBe("2:28 pm");
    expect(clockTime(new Date(2026, 11, 14, 9, 5), "en")).toBe("9:05 am");
    expect(clockTime(new Date(2026, 11, 14, 12, 0), "en")).toBe("12:00 pm");
    expect(clockTime(new Date(2026, 11, 14, 0, 7), "en")).toBe("12:07 am");
  });

  it("la ligne entre deux moments : « Aujourd'hui · 14 h 28 », « Hier · 21 h 10 », puis le jour en toutes lettres, avec sa majuscule", () => {
    expect(separatorLabel(at(2026, 12, 14, 14, 28), "fr", NOW)).toBe("Aujourd'hui · 14 h 28");
    expect(separatorLabel(at(2026, 12, 13, 21, 10), "fr", NOW)).toBe("Hier · 21 h 10");
    expect(separatorLabel(at(2026, 12, 9, 9, 5), "fr", NOW)).toBe("Mercredi 9 décembre · 9 h 05");
    setActiveLocale("en");
    expect(separatorLabel(at(2026, 12, 14, 14, 28), "en", NOW)).toBe("Today · 2:28 pm");
    expect(separatorLabel(at(2026, 12, 13, 21, 10), "en", NOW)).toBe("Yesterday · 9:10 pm");
  });

  it("la liste des conversations : l'heure aujourd'hui, « Hier », le jour de la semaine, puis la date courte", () => {
    expect(conversationTime(at(2026, 12, 14, 14, 32), "fr", NOW)).toBe("14 h 32");
    expect(conversationTime(at(2026, 12, 13, 8), "fr", NOW)).toBe("Hier");
    expect(conversationTime(at(2026, 12, 9), "fr", NOW)).toBe("mer.");
    expect(conversationTime(at(2026, 11, 2), "fr", NOW)).toBe("2 nov.");
    expect(conversationTime(at(2025, 11, 2), "fr", NOW)).toBe("2 nov. 2025");
    // Une date un peu en avance (horloge de l'appareil) reste « aujourd'hui » ; illisible : rien.
    expect(conversationTime(at(2026, 12, 15, 1), "fr", NOW)).toBe("1 h 00");
    expect(conversationTime("pas une date", "fr", NOW)).toBe("");
    setActiveLocale("en");
    expect(conversationTime(at(2026, 12, 14, 14, 32), "en", NOW)).toBe("2:32 pm");
    expect(conversationTime(at(2026, 12, 13), "en", NOW)).toBe("Yesterday");
    expect(conversationTime(at(2026, 12, 9), "en", NOW)).toBe("Wed");
    expect(conversationTime(at(2026, 11, 2), "en", NOW)).toBe("Nov 2");
  });
});

describe("les bulles d'un même membre se groupent ; une ligne de date quand le jour change ou après un long silence", () => {
  it("le premier message affiché a toujours sa ligne ; puis seulement au changement de jour ou après une heure de silence", () => {
    expect(SEPARATOR_GAP_MS).toBe(60 * 60_000);
    const slots = threadLayout(
      [
        msg(at(2026, 12, 13, 21, 10), false),
        msg(at(2026, 12, 13, 21, 12), false),
        msg(at(2026, 12, 14, 14, 28), true),
        msg(at(2026, 12, 14, 14, 29), true),
        msg(at(2026, 12, 14, 14, 30), true),
        msg(at(2026, 12, 14, 14, 40), false),
        msg(at(2026, 12, 14, 15, 41), false),
      ],
      "fr",
      NOW
    );
    expect(slots.map((slot) => slot.separator)).toEqual(["Hier · 21 h 10", null, "Aujourd'hui · 14 h 28", null, null, null, "Aujourd'hui · 15 h 41"]);
    // Le croquis : seule, première, milieu, dernière.
    expect(slots.map((slot) => slot.position)).toEqual(["first", "last", "first", "middle", "last", "alone", "alone"]);
  });

  it("un nouveau groupe après dix minutes de silence, même sans changement de membre ; jamais à travers une ligne de date", () => {
    expect(GROUP_GAP_MS).toBe(10 * 60_000);
    const slots = threadLayout([msg(at(2026, 12, 14, 10, 0), true), msg(at(2026, 12, 14, 10, 10), true), msg(at(2026, 12, 14, 10, 21), true)], "fr", NOW);
    expect(slots.map((slot) => slot.position)).toEqual(["first", "last", "alone"]);
    expect(slots.map((slot) => slot.separator)).toEqual(["Aujourd'hui · 10 h 00", null, null]);
    expect(threadLayout([], "fr", NOW)).toEqual([]);
  });

  it("les coins plus petits du côté de l'auteur : en bas pour une bulle seule ou la première, en haut et en bas au milieu, en haut pour la dernière", () => {
    expect(bubbleCorners("alone")).toEqual({ smallTop: false, smallBottom: true });
    expect(bubbleCorners("first")).toEqual({ smallTop: false, smallBottom: true });
    expect(bubbleCorners("middle")).toEqual({ smallTop: true, smallBottom: true });
    expect(bubbleCorners("last")).toEqual({ smallTop: true, smallBottom: false });
    expect(["alone", "first", "middle", "last"].map((position) => joinedAbove(position as "alone"))).toEqual([false, false, true, true]);
  });
});

describe("le menu en verre se pose sous le message touché", () => {
  const screen = { top: 59, bottom: 844 - 34 - 16, gap: 10 };

  it("le message reste à sa place quand le menu tient dessous", () => {
    expect(menuPlacement({ ...screen, anchorTop: 200, anchorHeight: 40, menuHeight: 200 })).toEqual({ previewTop: 200, previewHeight: 40, menuTop: 250 });
  });

  it("près du bas : le message remonte juste assez pour que le menu tienne", () => {
    const place = menuPlacement({ ...screen, anchorTop: 700, anchorHeight: 40, menuHeight: 200 });
    expect(place.menuTop + 200).toBe(screen.bottom);
    expect(place.previewTop).toBe(screen.bottom - 200 - 10 - 40);
  });

  // Après la revue : appui long en écrivant. Sur l'iPhone, le clavier reste au-dessus du menu (une fenêtre) : posé
  // dessous, le menu était caché. Le bas utilisable est donc celui du clavier quand il est ouvert.
  it("clavier ouvert : le menu se pose au-dessus du clavier, le message remonte juste assez", () => {
    expect(menuBottom({ windowHeight: 844, insetBottom: 34, keyboardHeight: 0, margin: 16 })).toBe(screen.bottom);
    const bottom = menuBottom({ windowHeight: 844, insetBottom: 34, keyboardHeight: 336, margin: 16 });
    expect(bottom).toBe(844 - 336 - 16);
    // Le dernier message reçu, juste au-dessus de la zone d'écriture (elle-même au-dessus du clavier).
    const place = menuPlacement({ top: screen.top, bottom, gap: 10, anchorTop: 430, anchorHeight: 40, menuHeight: 250 });
    expect(place.menuTop + 250).toBe(bottom);
    expect(place.menuTop + 250).toBeLessThanOrEqual(844 - 336);
    expect(place.previewTop).toBe(bottom - 250 - 10 - 40);
    // Sans le clavier, le même appui long laisse le message à sa place.
    expect(menuPlacement({ ...screen, anchorTop: 430, anchorHeight: 40, menuHeight: 250 }).previewTop).toBe(430);
  });

  it("un très long message est coupé, jamais poussé sous le haut de l'écran", () => {
    const place = menuPlacement({ ...screen, anchorTop: 40, anchorHeight: 2000, menuHeight: 200 });
    expect(place.previewTop).toBe(screen.top);
    expect(place.previewHeight).toBe(screen.bottom - screen.top - 200 - 10);
    expect(place.menuTop + 200).toBe(screen.bottom);
  });
});

describe("les écrans, lus comme du texte", () => {
  const conversation = read("app/(app)/conversation.tsx");
  const glass = read("components/message-glass.tsx");
  const sheet = read("components/message-actions-sheet.tsx");
  const list = read("app/(app)/messages.tsx");
  const row = read("components/conversation-row.tsx");

  it("le verre : seulement sur l'iPhone qui l'a, jamais avec « Réduire la transparence », au thème de l'app (pas du téléphone)", () => {
    expect(glass).toContain('return Platform.OS === "ios" && !reduceTransparency && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();');
    expect(glass).toContain("const reduceTransparency = useReduceTransparency();");
    expect(glass).toContain('<GlassView {...rest} glassEffectStyle="regular" colorScheme={getActiveScheme()}');
    // Sans verre : la même surface, pleine (un jeton du thème).
    expect(glass).toContain("<View {...rest} style={[style, solid]}>");
    // Refusé : une nouvelle dépendance pour le flou.
    for (const source of [glass, sheet, conversation]) expect(source).not.toMatch(/expo-blur|@react-native-community\/blur|react-native-reanimated|react-native-gesture-handler/);
  });

  it("l'en-tête et la zone d'écriture en verre, la conversation défile dessous ; pleins (porcelaine) sans verre", () => {
    expect(conversation).toContain("const glass = useMessageGlass();");
    expect(conversation.match(/solid=\{styles\.barSolid\}/g)).toHaveLength(2);
    expect(conversation).toMatch(/<GlassSurface\s+glass=\{glass\}\s+solid=\{styles\.barSolid\}\s+style=\{\[styles\.footer,/);
    expect(conversation).toContain("barSolid: { backgroundColor: color.porcelaine },");
    // La conversation commence sous l'en-tête et finit au-dessus de la zone d'écriture.
    expect(conversation).toContain("contentContainerStyle={[styles.thread, { paddingTop: headerHeight + space.sm, paddingBottom: footerHeight + space.md }]}");
    expect(conversation).toContain("onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}");
    expect(conversation).toContain('headerFloating: { position: "absolute", top: 0, left: 0, right: 0 },');
    expect(conversation).toContain('footer: { position: "absolute", left: 0, right: 0, bottom: 0,');
    // Le clavier qui s'ouvre garde la fin de la conversation en vue ; le défilement suit toujours `stickToEnd`.
    expect(conversation).toContain("onLayout={scrollToEndIfStuck}");
    expect(conversation).toContain("if (stickToEnd.current) scrollRef.current?.scrollToEnd({ animated: false });");
    // Retour : un chevron, « Retour » pour VoiceOver.
    expect(conversation).toMatch(/accessibilityLabel=\{t\.messages\.back\}>\s*<ChevronIcon direction="left"/);
  });

  it("la zone d'écriture : un « + » rond, la capsule et, dedans, le rond d'envoi (pâle tant qu'il n'y a rien à envoyer), lu « Envoyer »", () => {
    const composer = conversation.slice(conversation.indexOf("<View style={styles.composer}>"), conversation.indexOf("{draft.length >= MESSAGE_COUNTER_FROM ? ("));
    expect(composer.indexOf('testID="joindre-envie"')).toBeLessThan(composer.indexOf("<View style={styles.capsule}>"));
    expect(composer.indexOf("<View style={styles.capsule}>")).toBeLessThan(composer.indexOf("<TextInput"));
    expect(composer.indexOf("<TextInput")).toBeLessThan(composer.indexOf("<SendArrowIcon"));
    // Le champ : plusieurs lignes, 1 000 caractères au plus, le clavier au thème de l'app.
    for (const prop of ["multiline", "maxLength={MESSAGE_MAX_LENGTH}", "keyboardAppearance={getActiveScheme()}", "accessibilityLabel={t.messages.placeholder}"]) expect(composer).toContain(prop);
    // Le rond d'envoi : son nom, désactivé et occupé pendant l'envoi, pâle quand il n'y a rien à envoyer, 44 points à toucher.
    for (const prop of [
      "accessibilityLabel={t.messages.send}",
      "accessibilityState={{ disabled: !sendable, busy: sending }}",
      "disabled={!sendable}",
      "style={[styles.send, ready ? null : styles.sendDisabled]}",
      "hitSlop={7}",
    ]) {
      expect(composer).toContain(prop);
    }
    expect(conversation).toContain("send: { width: 30, height: 30,");
    expect(conversation).toContain("sendDisabled: { backgroundColor: color.inactif },");
    expect(composer).toContain("{sending ? <ActivityIndicator size=\"small\" color={color.blanc} /> : <SendArrowIcon tint={ready ? color.blanc : color.surInactif} />}");
  });

  it("les bulles : la vôtre à l'accent, la reçue en surface avec un filet (plus de plinthe, qui ne porte jamais de texte) ; plus d'heure dans chaque bulle", () => {
    expect(conversation).toContain("bubbleMine: { backgroundColor: color.vert },");
    expect(conversation).toContain("bubbleTheirs: { backgroundColor: color.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: color.filet },");
    expect(conversation).not.toContain("timeAgo");
    expect(conversation).toContain("const layout = threadLayout(messages, getActiveLocale());");
    expect(conversation).toMatch(/\{separator && !lifted \? \(\s*<Text style=\{styles\.separator\} accessibilityRole="header">/);
    // Le cœur d'un message aimé : une pastille au coin de la bulle, lue par VoiceOver.
    expect(conversation).toMatch(/<View style=\{\[styles\.liked, message\.mine \? styles\.likedMine : styles\.likedTheirs\]\} accessible accessibilityLabel=\{liked\}/);
  });

  it("le menu en verre : sur le voile, le message soulevé, un menu plein avec « Réduire la transparence », un fondu", () => {
    expect(sheet).toContain('<Modal visible={visible} animationType="fade" transparent onRequestClose={onClose} onDismiss={onDismissed}>');
    expect(sheet).toContain("const glass = useMessageGlass();");
    // Derrière : le voile des feuilles, jamais un second verre plein écran (un verre sur un verre ne le dépolit pas).
    // Build 11 (croquis 12 « Réactions ») : deux verres côte à côte, jamais l'un sur l'autre : la capsule des réactions
    // et le menu.
    expect(sheet).toContain('<View style={[StyleSheet.absoluteFill, styles.voile]} pointerEvents="none" />');
    expect(sheet.match(/<GlassSurface /g)).toHaveLength(2);
    expect(sheet).toContain("<GlassSurface glass={glass} solid={styles.cardSolid} style={styles.card}>");
    expect(sheet).toContain("<GlassSurface glass={glass} solid={styles.capsuleSolid} style={[styles.capsule, capsuleSide, { top: capsuleTop, width: capsuleWidth }]}");
    expect(sheet).not.toMatch(/<GlassSurface[^>]*absoluteFill/);
    expect(sheet).toContain("cardSolid: {\n    backgroundColor: color.surface,");
    // Le bas utilisable tient compte du clavier (menuBottom), message soulevé ou non.
    expect(sheet).toContain("const keyboardHeight = useKeyboardHeight();");
    expect(sheet).toContain("const bottom = menuBottom({ windowHeight: screenHeight, insetBottom: insets.bottom, keyboardHeight, margin: space.md });");
    // Le haut utilisable : sous la zone de l'heure et, avec les réactions (build 11, croquis 12), sous leur capsule.
    expect(sheet).toContain("const usableTop = insets.top + space.sm + (reactions ? CAPSULE_HEIGHT + ANCHOR_GAP : 0);");
    expect(sheet).toMatch(/top: usableTop,\s*bottom,\s*gap: ANCHOR_GAP,/);
    expect(sheet).toContain("Math.min((screenHeight - height) / 2, bottom - height)");
    // Toucher à côté ferme ; VoiceOver : « Annuler », ou le geste d'échappement.
    expect(sheet).toContain('<Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t.moderation.cancel} />');
    expect(sheet).toContain("onAccessibilityEscape={onClose}");
    // Le message soulevé : sa copie, que VoiceOver et le doigt ignorent.
    expect(sheet).toMatch(/pointerEvents="none"\s+accessibilityElementsHidden\s+importantForAccessibility="no-hide-descendants"/);
    // Les réactions (croquis 12, build 11) : leur capsule avant le menu (au-dessus de lui à l'écran, lue avant par VoiceOver).
    expect(sheet.indexOf("solid={styles.capsuleSolid}")).toBeLessThan(sheet.indexOf("<GlassSurface glass={glass} solid={styles.cardSolid}"));
    // Les autres feuilles ne changent pas : le verre est sur les messages seulement.
    expect(read("components/report-block-menu.tsx")).not.toContain("GlassSurface");
    expect(read("components/push-offer-sheet.tsx")).not.toContain("GlassSurface");
  });

  // Après la revue : l'ombre du menu plein et du message soulevé était à l'encre, ivoire en sombre (un halo clair).
  it("les ombres du menu et du message soulevé : une couleur d'ombre dans les deux thèmes, jamais l'encre (ivoire en sombre)", () => {
    expect(sheet).toContain("shadowColor: color.ombre,");
    expect(conversation).toContain("bubbleLifted: { shadowColor: color.ombre,");
    for (const source of [sheet, conversation]) expect(source).not.toContain("shadowColor: color.encre");
    // Clair : l'encre, comme avant ; sombre : du noir, plus sombre que le fond (une ombre, pas un halo).
    expect(lightPalette.ombre).toBe(lightPalette.encre);
    expect(darkPalette.ombre).toBe("#000000");
    expect(darkPalette.ombre).not.toBe(darkPalette.encre);
  });

  it("la liste : grand titre en Bodoni, surtitres des sections, photo de 52 points, filet après la photo et jamais sous la dernière ligne", () => {
    expect(list).toContain("letterSpacing: serifDisplayLetterSpacing");
    expect(list).toContain("sectionTitle: { ...surtitre, color: color.acier,");
    expect(list).toMatch(/accessibilityLabel=\{t\.messages\.back\}\s*>\s*<ChevronIcon direction="left"/);
    expect(list).toContain("separator={index < conversations.length - 1}");
    expect(list).toContain("separator={index < page.invitations.length - 1}");
    expect(row).toContain("const AVATAR_SIZE = 52;");
    expect(row).toContain("left: AVATAR_SIZE + AVATAR_GAP, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.filet");
    expect(row).toContain("{conversationTime(summary.lastMessageAt, getActiveLocale())}");
    // Non lu : le nom en gras et la pastille (que VoiceOver ne lit pas : le libellé dit déjà « non lu »).
    expect(row).toContain("nameUnread: { fontWeight: \"700\" },");
    expect(row).toContain('{summary.unread ? <View style={styles.dot} accessibilityElementsHidden importantForAccessibility="no" /> : null}');
  });
});
