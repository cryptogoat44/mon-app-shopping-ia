import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { setActiveLocale } from "../src/i18n";
import { darkPalette, lightPalette, size } from "../src/theme/tokens";
import {
  GROUP_GAP_MS,
  SEPARATOR_GAP_MS,
  bubbleCorners,
  clockTime,
  conversationTime,
  conversationTimeSpoken,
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

  it("la ligne entre deux moments : « Aujourd'hui, 14 h 28 », « Hier, 21 h 10 », puis le jour en toutes lettres, avec sa majuscule", () => {
    expect(separatorLabel(at(2026, 12, 14, 14, 28), "fr", NOW)).toBe("Aujourd'hui, 14 h 28");
    expect(separatorLabel(at(2026, 12, 13, 21, 10), "fr", NOW)).toBe("Hier, 21 h 10");
    expect(separatorLabel(at(2026, 12, 9, 9, 5), "fr", NOW)).toBe("Mercredi 9 décembre, 9 h 05");
    setActiveLocale("en");
    expect(separatorLabel(at(2026, 12, 14, 14, 28), "en", NOW)).toBe("Today, 2:28 pm");
    expect(separatorLabel(at(2026, 12, 13, 21, 10), "en", NOW)).toBe("Yesterday, 9:10 pm");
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
    // Analyse VoiceOver du 16 décembre 2026 : lue par VoiceOver, la même heure en mots entiers, jamais « mer. ».
    expect(conversationTimeSpoken(at(2026, 12, 9), "en", NOW)).toBe("Wednesday");
    setActiveLocale("fr");
    expect(conversationTimeSpoken(at(2026, 12, 14, 14, 32), "fr", NOW)).toBe("14 h 32");
    expect(conversationTimeSpoken(at(2026, 12, 9), "fr", NOW)).toBe("mercredi");
    expect(conversationTimeSpoken(at(2026, 11, 2), "fr", NOW)).toBe("2 novembre");
    expect(conversationTimeSpoken("pas une date", "fr", NOW)).toBe("");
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
    expect(slots.map((slot) => slot.separator)).toEqual(["Hier, 21 h 10", null, "Aujourd'hui, 14 h 28", null, null, null, "Aujourd'hui, 15 h 41"]);
    // Le croquis : seule, première, milieu, dernière.
    expect(slots.map((slot) => slot.position)).toEqual(["first", "last", "first", "middle", "last", "alone", "alone"]);
  });

  it("un nouveau groupe après dix minutes de silence, même sans changement de membre ; jamais à travers une ligne de date", () => {
    expect(GROUP_GAP_MS).toBe(10 * 60_000);
    const slots = threadLayout([msg(at(2026, 12, 14, 10, 0), true), msg(at(2026, 12, 14, 10, 10), true), msg(at(2026, 12, 14, 10, 21), true)], "fr", NOW);
    expect(slots.map((slot) => slot.position)).toEqual(["first", "last", "alone"]);
    expect(slots.map((slot) => slot.separator)).toEqual(["Aujourd'hui, 10 h 00", null, null]);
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

// 1er janvier 2027, demande du fondateur : « les smileys doivent être au dessus ». Jusque-là (croquis 19, 15 décembre 2026), sans
// la place sous le message, le menu s'ouvrait au-dessus des réactions, qui se retrouvaient au milieu.
describe("les réactions, le message, le menu : toujours dans cet ordre, de haut en bas", () => {
  const screen = { top: 59, bottom: 844 - 34 - 16, gap: 10 };

  it("le message reste à sa place quand le menu tient dessous", () => {
    expect(menuPlacement({ ...screen, anchorTop: 200, anchorHeight: 40, menuHeight: 200 })).toEqual({ previewTop: 200, previewHeight: 40, menuTop: 250 });
  });

  it("près du bas : le message remonte juste assez, son menu dessous, posé au ras de la place permise", () => {
    const place = menuPlacement({ ...screen, anchorTop: 700, anchorHeight: 40, menuHeight: 200 });
    expect(place).toEqual({ previewTop: screen.bottom - 200 - 10 - 40, previewHeight: 40, menuTop: screen.bottom - 200 });
  });

  // 1er janvier 2027 (le fondateur, Instagram filmé : « Fais exactement comme Instagram […] au niveau des animations et du placement ») :
  // la capsule de 66 points, 12 points entre elle, le message et le menu, et le menu jusqu'à 12 points du bord sûr. L'en-tête et la
  // zone d'écriture sont floutés avec le reste : ils ne repoussent plus ni le message ni le menu (retour du 15 décembre 2026 : le
  // menu s'arrêtait au-dessus de la zone d'écriture, qui restait nette à côté de lui).
  describe("une conversation de 844 points (bord sûr 47 en haut, 34 en bas)", () => {
    const top = 47 + 8;
    const capsuleHeight = 66;
    const gap = 12;
    const bottom = menuBottom({ windowHeight: 844, insetBottom: 34, keyboardHeight: 0, margin: gap });
    const base = { top, bottom, gap, capsuleHeight };

    it("le bas utilisable : au-dessus du bord sûr, ou du clavier", () => {
      expect(bottom).toBe(844 - 34 - 12);
      expect(menuBottom({ windowHeight: 844, insetBottom: 34, keyboardHeight: 336, margin: gap })).toBe(844 - 336 - 12);
    });

    it("où que soit le message : la capsule à 12 points au-dessus de lui, le menu à 12 points dessous, rien hors de la place permise", () => {
      for (const keyboardHeight of [0, 336])
        for (const menuHeight of [150, 260])
          for (let anchorTop = 40; anchorTop <= 800; anchorTop += 20) {
            const zone = { ...base, bottom: menuBottom({ windowHeight: 844, insetBottom: 34, keyboardHeight, margin: gap }) };
            const place = menuPlacement({ ...zone, anchorTop, anchorHeight: 40, menuHeight });
            expect(place.previewHeight).toBe(40);
            expect(place.previewTop - gap - capsuleHeight).toBeGreaterThanOrEqual(top);
            expect(place.menuTop).toBe(place.previewTop + 40 + gap);
            expect(place.menuTop + menuHeight).toBeLessThanOrEqual(zone.bottom);
          }
    });

    it("message tout en bas (le dernier, juste au-dessus de la zone d'écriture) : il remonte juste assez, le menu sous lui", () => {
      const place = menuPlacement({ ...base, anchorTop: 844 - 70 - 16 - 40, anchorHeight: 40, menuHeight: 260 });
      expect(place).toEqual({ previewTop: bottom - 260 - gap - 40, previewHeight: 40, menuTop: bottom - 260 });
    });

    it("sans réactions (serveur sans 0060) : le message, puis son menu", () => {
      const place = menuPlacement({ ...base, capsuleHeight: 0, anchorTop: 680, anchorHeight: 60, menuHeight: 150 });
      expect(place).toEqual({ previewTop: bottom - 150 - gap - 60, previewHeight: 60, menuTop: bottom - 150 });
    });

    it("message près du haut : il descend juste assez pour sa capsule", () => {
      const place = menuPlacement({ ...base, anchorTop: 80, anchorHeight: 40, menuHeight: 260 });
      expect(place.previewTop).toBe(top + capsuleHeight + gap);
      expect(place.menuTop).toBe(place.previewTop + 40 + gap);
      // Sans capsule : il ne descend que sous la zone de l'heure.
      expect(menuPlacement({ ...base, capsuleHeight: 0, anchorTop: 30, anchorHeight: 40, menuHeight: 260 }).previewTop).toBe(top);
    });

    it("message au milieu : il reste à sa hauteur", () => {
      expect(menuPlacement({ ...base, anchorTop: 380, anchorHeight: 60, menuHeight: 260 })).toEqual({ previewTop: 380, previewHeight: 60, menuTop: 452 });
    });

    // Après la revue du build 11 : appui long en écrivant. Sur l'iPhone, le clavier reste au-dessus du menu (une fenêtre) : posé
    // dessous, le menu était caché.
    it("clavier ouvert : tout tient entre la zone de l'heure et le clavier, dans le même ordre", () => {
      const keys = menuBottom({ windowHeight: 844, insetBottom: 34, keyboardHeight: 336, margin: gap });
      const place = menuPlacement({ ...base, bottom: keys, anchorTop: 440, anchorHeight: 40, menuHeight: 260 });
      expect(place).toEqual({ previewTop: keys - 260 - gap - 40, previewHeight: 40, menuTop: keys - 260 });
      expect(place.previewTop).toBeGreaterThanOrEqual(top + capsuleHeight + gap);
    });

    it("peu de place (texte très agrandi, clavier ouvert) : le message est réduit ; le menu reste à l'écran", () => {
      const keys = menuBottom({ windowHeight: 844, insetBottom: 34, keyboardHeight: 336, margin: gap });
      const tall = menuPlacement({ ...base, bottom: keys, anchorTop: 170, anchorHeight: 40, menuHeight: 322 });
      expect(tall).toEqual({ previewTop: top + capsuleHeight + gap, previewHeight: 29, menuTop: keys - 322 });
      // Un menu plus haut que la place : jamais sous le clavier, rien du message.
      const none = menuPlacement({ ...base, bottom: keys, anchorTop: 300, anchorHeight: 40, menuHeight: 430 });
      expect(none.menuTop + 430).toBe(keys);
      expect(none.previewHeight).toBe(0);
    });
  });

  it("un très long message est réduit, jamais poussé sous le haut de l'écran", () => {
    const place = menuPlacement({ ...screen, anchorTop: 40, anchorHeight: 2000, menuHeight: 200 });
    expect(place).toEqual({ previewTop: screen.top, previewHeight: screen.bottom - screen.top - 200 - 10, menuTop: screen.bottom - 200 });
    // Très long et en bas : de même, sous sa capsule.
    const low = menuPlacement({ ...screen, anchorTop: 300, anchorHeight: 2000, menuHeight: 200, capsuleHeight: 52 });
    expect(low).toEqual({ previewTop: screen.top + 52 + 10, previewHeight: screen.bottom - screen.top - 200 - 10 - 52 - 10, menuTop: screen.bottom - 200 });
  });
});

describe("les écrans, lus comme du texte", () => {
  const conversation = read("app/(app)/conversation.tsx");
  const glass = read("components/message-glass.tsx");
  const sheet = read("components/message-actions-sheet.tsx");
  const list = read("app/(app)/(tabs)/messages.tsx");
  const card = read("components/writing-card.tsx");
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
    // 1er janvier 2027 (retour du fondateur, Spotto filmé à côté d'Instagram) : la zone d'écriture n'est plus une bande, mais une seule pièce qui flotte
    // (components/writing-card.tsx) : en verre, ou sur la surface.
    expect(conversation.match(/solid=\{styles\.barSolid\}/g)).toHaveLength(1);
    expect(conversation).toMatch(/<DockedBar dock=\{dock\} pointerEvents="box-none" style=\{\[styles\.footer, [^\n]*>\s*<WritingFade \/>\s*<View style=\{styles\.footerInner\}[^>]*>\s*<WritingCard glass=\{glass\}>/);
    expect(card).toContain("{glass ? <GlassSurface glass solid={null} pointerEvents=\"none\" style={styles.glass} /> : null}");
    expect(card).toContain("backgroundColor: color.surface,");
    expect(conversation).not.toMatch(/KeyboardAvoidingView/);
    expect(conversation).toContain("barSolid: { backgroundColor: color.porcelaine },");
    // La conversation commence sous l'en-tête et finit au-dessus de la zone d'écriture.
    // Essai du build 16 (30 décembre 2026) : hors ligne, plus la place de la capsule « Pas de connexion » (0 sinon).
    expect(conversation).toContain("contentContainerStyle={[styles.thread, { paddingTop: headerHeight + space.sm + capsule, paddingBottom: footerHeight + space.md + dock.room }]}");
    expect(conversation).toContain("onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}");
    expect(conversation).toContain('headerFloating: { position: "absolute", top: 0, left: 0, right: 0 },');
    expect(read("components/typing-dock.tsx")).toContain('[style, { position: "absolute", left: 0, right: 0, bottom: dock.settled } as const]');
    // Le clavier qui s'ouvre garde la fin de la conversation en vue ; le défilement suit toujours `stickToEnd`.
    // 29 décembre 2026 : à la hauteur qu'elle aura une fois le clavier monté, pas à celle du moment (threadEndOffset).
    expect(conversation).toMatch(/onLayout=\{\(event\) => \{\s*threadSize\.current\.view = event\.nativeEvent\.layout\.height;\s*scrollToEndIfStuck\(\);/);
    // Essai du build 16 (30 décembre 2026) : la place de la capsule « Pas de connexion » d'abord, si elle vient de changer.
    expect(conversation).toMatch(/onContentSizeChange=\{\(_width, height\) => \{[\s\S]{0,200}threadSize\.current\.content = height;[\s\S]{0,700}else scrollToEndIfStuck\(\);/);
    expect(conversation).toContain("scrollToOverflowEnabled");
    expect(conversation).toContain("else scrollRef.current?.scrollTo({ y: end, animated });");
    expect(conversation).toContain("if (!stickToEnd.current) return;");
    // Analyse « mouvement » du 16 décembre 2026 : la conversation GLISSE jusqu'à la fin (clavier, nouveau message) au
    // lieu de sauter ; d'un coup juste après le chargement et sous « Réduire les animations ».
    expect(conversation).toContain("const animated = Date.now() - loadedAt.current > OPENING_SETTLE_MS && !reduceMotionNow();");
    expect(conversation).toContain("scrollRef.current?.scrollToEnd({ animated });");
    expect(conversation).toMatch(/stickToEnd\.current = true;\s+loadedAt\.current = Date\.now\(\);/);
    // Retour : un chevron, « Retour » pour VoiceOver.
    expect(conversation).toMatch(/accessibilityLabel=\{t\.messages\.back\}>\s*<ChevronIcon direction="left"/);
  });

  it("la zone d'écriture : dans une seule capsule, un « + » rond, les mots et l'envoi, qui paraît quand il y a quelque chose à envoyer, lu « Envoyer »", () => {
    const composer = conversation.slice(conversation.indexOf("<View style={styles.composer}>"), conversation.indexOf("{draft.length >= MESSAGE_COUNTER_FROM ? ("));
    expect(composer.indexOf('testID="joindre-envie"')).toBeGreaterThan(-1);
    expect(composer.indexOf('testID="joindre-envie"')).toBeLessThan(composer.indexOf("<TextInput"));
    expect(composer.indexOf("<TextInput")).toBeLessThan(composer.indexOf("<SendArrowIcon"));
    // Le champ : plusieurs lignes, 1 000 caractères au plus, le clavier au thème de l'app.
    for (const prop of ["multiline", "maxLength={MESSAGE_MAX_LENGTH}", "keyboardAppearance={getActiveScheme()}", "accessibilityLabel={t.messages.placeholder}"]) expect(composer).toContain(prop);
    // Le rond d'envoi : son nom, désactivé et occupé pendant l'envoi, 44 points à toucher.
    for (const prop of [
      "accessibilityLabel={t.messages.send}",
      "accessibilityState={{ disabled: !sendable, busy: sending }}",
      "disabled={!sendable}",
      "style={({ pressed }) => [styles.send, pressed ? pressedStyle : null]}",
      "hitSlop={SEND_SLOP}",
    ]) {
      expect(composer).toContain(prop);
    }
    // 1er janvier 2027 (retour du fondateur, Spotto filmé à côté d'Instagram) : une pastille pleine, comme la sienne.
    expect(conversation).toContain("const SEND_SLOP = (size.touchTarget - SEND_HEIGHT) / 2;");
    expect(conversation).toContain("const SEND_WIDTH = 46;");
    expect(conversation).toContain("send: { width: SEND_WIDTH, height: SEND_HEIGHT, borderRadius: radius.full, backgroundColor: color.action,");
    expect(composer).toContain("{sending ? <ActivityIndicator size=\"small\" color={color.surAction} /> : <SendArrowIcon size={20} tint={color.surAction} />}");
    // Version 6 : rien à envoyer, pas de rond (avant, un rond pâle) : ni vu, ni touché, ni lu par VoiceOver ; il paraît avec
    // le premier caractère ou la première carte jointe, et reste là pendant l'envoi. « Réduire les animations » : un fondu.
    expect(composer).toContain("<SendRise shown={ready || sending}>");
    const rise = conversation.slice(conversation.indexOf("function SendRise("), conversation.indexOf("interface MenuView"));
    expect(rise).toContain("opacity: rise, transform: reduceMotion ? [] : [{ scale }]");
    expect(rise).toContain('pointerEvents={shown ? "auto" : "none"}');
    expect(rise).toContain("accessibilityElementsHidden={!shown}");
    expect(rise).toContain('importantForAccessibility={shown ? "auto" : "no-hide-descendants"}');
  });

  it("les bulles : la vôtre à l'accent, la reçue en gris (plinthe), sans filet ; plus d'heure dans chaque bulle", () => {
    expect(conversation).toContain("bubbleMine: { backgroundColor: color.vert },");
    // (le texte sur la plinthe garde son contraste : tests/contrast.test.ts)
    expect(conversation).toContain("bubbleTheirs: { backgroundColor: color.plinthe },");
    expect(conversation).toContain("bubbleText: { fontSize: font.body, color: color.encre,");
    expect(conversation).not.toContain("timeAgo");
    // Lot 7 (fluidité, 18 décembre 2026) : le jour de l'affichage (« Aujourd'hui », « Hier ») ; point 74 (retours du
    // build 12) : celui de l'horloge commune, qui prévient l'écran à minuit et au retour (lib/use-clock.ts).
    expect(conversation).toContain('import { useDayStart } from "@/lib/use-clock";');
    expect(conversation).toContain("const dayStart = useDayStart();");
    // Fluidité (30 décembre 2026) : calculée quand les messages ou le jour changent, plus à chaque lettre tapée.
    // 1er janvier 2027 (essai du build 16) : les messages qui partent y sont aussi, à leur place.
    expect(conversation).toContain("const layout = useMemo(() => threadLayout(shown, getActiveLocale(), new Date(dayStart)), [shown, dayStart]);");
    expect(conversation).toMatch(/\{separator && !lifted \? \(\s*<Text style=\{styles\.separator\} accessibilityRole="header">/);
    // Le cœur d'un message aimé : une pastille au coin de la bulle, lue par VoiceOver.
    // (29 décembre 2026 : sa largeur est donnée, un smiley était coupé en deux sous « ? » ; l'étiquette lue n'a pas changé.)
    expect(conversation).toMatch(/styles\.liked,\n[^\n]*reactionPillWidth[^\n]*\n\s*message\.mine \? styles\.likedMine : styles\.likedTheirs,\n\s*\]\}\n\s*accessible\n\s*accessibilityLabel=\{liked\}/);
  });

  // 1er janvier 2027 (le fondateur : « Fais exactement comme Instagram, pas les couleurs et autres mais au niveau des animations et du
  // placement ») : tout l'écran se floute, et le menu est plein ; un verre posé sur un flou ne le dépolit pas.
  it("le menu : le message soulevé sur l'écran flouté, une capsule et un menu pleins, à 10 points du bord, 12 points entre eux", () => {
    // 29 décembre 2026 : une fenêtre reste ouverte tant qu'une autre est par-dessus (lib/windows-above.ts) ; et le temps que tout reparte.
    expect(sheet).toContain('<Modal visible={visible || leaving || held} animationType="none" transparent onShow={onShown} onRequestClose={dismiss} onDismiss={onDismissed}>');
    expect(sheet).toContain("<ScreenBlur shown={blurred} />");
    expect(sheet.match(/<ScreenBlur /g)).toHaveLength(1);
    expect(sheet).not.toMatch(/GlassSurface|useMessageGlass|color\.voile/);
    for (const constant of ["const EDGE = 10;", "const ANCHOR_GAP = 12;", "const MENU_WIDTH = 232;", "const ITEM_HEIGHT = size.sheetRow;", "const CAPSULE_HEIGHT = 66;"]) expect(sheet).toContain(constant);
    expect(size.sheetRow).toBe(56);
    expect(sheet).toMatch(/capsuleSolid: \{\n\s+backgroundColor: color\.surface,/);
    // Le bas utilisable tient compte du clavier (menuBottom), message soulevé ou non.
    expect(sheet).toContain("const keyboardHeight = useKeyboardHeight();");
    expect(sheet).toContain("const bottom = menuBottom({ windowHeight: screenHeight, insetBottom: insets.bottom, keyboardHeight, margin: ANCHOR_GAP });");
    // Le haut utilisable : sous la zone de l'heure ; la capsule des réactions (build 11, croquis 12) a sa place au-dessus
    // du message, le menu dessous.
    expect(sheet).toContain("const usableTop = insets.top + space.sm;");
    expect(sheet).toMatch(/top: usableTop,\s*bottom,\s*gap: ANCHOR_GAP,\s*capsuleHeight: reactions \? CAPSULE_HEIGHT : 0,/);
    expect(sheet).toContain("Math.max(usableTop + capsuleRoom, Math.min((screenHeight - height) / 2, bottom - height))");
    expect(conversation).not.toMatch(/headerHeight=\{|composerHeight=\{/);
    // La hauteur mesurée d'un autre menu (message précédent, avant « Supprimer ? ») ne sert pas.
    // Lot 10 : jamais plus haut que sa place (iPhone SE, très grand texte ; tests/recette-lot10.test.ts).
    expect(sheet).toContain("const height = Math.min(measured?.content === content ? measured.height : expected, menuMax);");
    expect(sheet).toContain("onLayout={(event) => setMeasured({ content, height: event.nativeEvent.layout.height })}");
    // Charte d'homogénéité (R3, 16 décembre 2026) : plus de « Supprimer ? » dans le menu (l'alerte au centre, posée par
    // l'écran une fois le menu fermé) : le menu ne change plus de taille ni de côté.
    expect(sheet).not.toContain("confirmDelete");
    // Toucher à côté ferme ; VoiceOver : « Annuler », ou le geste d'échappement.
    expect(sheet).toContain('<Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityRole="button" accessibilityLabel={t.moderation.cancel} />');
    expect(sheet).toContain("onAccessibilityEscape={dismiss}");
    // Le message soulevé : sa copie, que VoiceOver et le doigt ignorent.
    expect(sheet).toMatch(/pointerEvents="none"\s+accessibilityElementsHidden\s+importantForAccessibility="no-hide-descendants"/);
    // Les réactions (croquis 12, build 11) : leur capsule avant le menu, lue avant lui par VoiceOver.
    expect(sheet.indexOf('testID="reactions-message"')).toBeLessThan(sheet.indexOf('testID="actions-message"'));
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

  it("la liste : grand titre en Bodoni, titres de parties communs, photo de 56 points, des lignes sans filet que le vide sépare", () => {
    // Charte d'homogénéité (R11, 16 décembre 2026) : le grand titre commun (police éditoriale, resserré). Croquis 53
    // (validé par le fondateur le 16 décembre 2026) : la liste est la racine de l'onglet Messages, la barre commune des
    // racines d'onglet (le grand titre à gauche, components/screen-header.tsx), plus de « ‹ ».
    expect(list).toMatch(/<TabRootHeader\s+title=\{t\.messages\.title\}\s+scrolled=\{scrolled\}\s+right=\{/);
    expect(list).not.toMatch(/<PushedHeader\b|<ScreenTitle\b|t\.messages\.back/);
    expect(read("components/screen-header.tsx")).toContain("letterSpacing: serifDisplayLetterSpacing");
    expect(list).toContain("<SectionTitle title={t.messages.invitations} first style={styles.sectionTitle} />");
    expect(list).toContain("<SectionTitle title={t.messages.conversations} first style={styles.sectionTitle} />");
    // Croquis 43 (validé par le fondateur le 16 décembre 2026) : le crayon « Nouveau message » à droite de la barre
    // (tests/messages-plus-simples.test.ts). Croquis 53 : les lignes montrées sont celles qui répondent au champ
    // « Rechercher » (toutes quand il est vide). Version 6 : plus aucun filet entre deux lignes, 8 points d'air au-dessus et
    // au-dessous de chaque photo.
    expect(list).toContain("const conversationRows = shownConversations.map((summary) => (");
    expect(list).toContain("const invitationRows = invitations.map((summary) => (");
    expect(row).toContain("export const CONVERSATION_AVATAR = 56;");
    expect(row).toContain("export const CONVERSATION_ROW_PADDING = space.sm;");
    expect(row).toContain("paddingVertical: CONVERSATION_ROW_PADDING, minHeight: CONVERSATION_AVATAR + 2 * CONVERSATION_ROW_PADDING,");
    for (const source of [list, row]) expect(source).not.toMatch(/separator|hairlineWidth|color\.filet/);
    // Point 74 (retours du build 12, au vrai passage de minuit : « 23 h 55 » au lieu de « Hier ») : la ligne reçoit le
    // jour en cours de l'horloge commune, qui la prévient (lib/use-clock.ts) ; refusé : l'heure sans le jour.
    expect(row).toContain("const today = new Date(useDayStart());");
    expect(row).toContain("{conversationTime(summary.lastMessageAt, getActiveLocale(), today)}");
    expect(row).not.toContain("conversationTime(summary.lastMessageAt, getActiveLocale())}");
    // Non lu : le nom en gras et la pastille (que VoiceOver ne lit pas : le libellé dit déjà « non lu »).
    // Non lu : le demi-gras commun (theme/tokens.ts : plus de 700 dans l'app) et la pastille (jamais la couleur seule).
    expect(row).toContain("nameUnread: { fontWeight: weight.semibold },");
    expect(row).toContain("const unread = summary.unread && !choice;");
    expect(row).toContain("previewUnread: { fontWeight: weight.semibold, color: color.encre },");
    expect(row).toContain("{unread ? <NoticeDot /> : null}");
    expect(read("components/notice-fill.tsx")).toMatch(/export function NoticeDot[\s\S]*?accessibilityElementsHidden importantForAccessibility="no-hide-descendants">/);
  });
});
