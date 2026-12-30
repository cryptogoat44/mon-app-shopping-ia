import { Children, Fragment, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Animated, Keyboard, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type AccessibilityRole, type KeyboardEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { t } from "@/i18n";
import { InSheet } from "@/lib/in-sheet";
import { GESTURES_STAY_INSIDE } from "@/lib/gestures-stay-inside";
import { SHEET_TITLE_MAX_SCALE } from "@/lib/text-fit";
import { useWindowOpen } from "@/lib/open-windows";
import { WindowBelow, useHoldBelow, useWindowsAbove } from "@/lib/windows-above";
import { SHEET_DRAG, SHEET_SPRING, SHEET_TIMING, listKeepsTouch, sheetBackdropForOffset, sheetCloseDuration, sheetDragCloses, sheetDragOffset, sheetKeyboardSpace, startsSheetDrag, type TouchedView } from "@/lib/sheet-motion";
import { CheckIcon } from "@/components/icons";
import { listRowPress, pressedStyle } from "@/theme/pressed";
import { color, font, getActiveScheme, lineHeight, radius, size, space, weight } from "@/theme/tokens";
import { easing } from "@/theme/motion";
import { reduceMotionNow } from "@/lib/use-reduce-motion";
import { moveAccessibilityFocus } from "@/lib/accessibility";
import { themedStyles } from "@/theme/themed-styles";

// La feuille partagée de toute l'app (build 11, troisième vague ; retours du fondateur du 15 décembre 2026 :
// « barre sombre… très moche… je veux quelque chose de très fluide, moderne », « inspire-toi d'Instagram »).
// Avant, chaque feuille était une `Modal transparent animationType="slide"` avec le voile DEDANS : le fond sombre
// montait du bas avec la feuille, comme une barre. Désormais (mesures et règles dans lib/sheet-motion.ts) :
// - la fenêtre s'ouvre sans animation (« none ») ; le voile (jeton `voile`) apparaît en fondu, sur place, et seule la
//   feuille monte, avec un ressort (Animated, sur le fil natif) ; à la fermeture, elle redescend et le voile s'efface,
//   puis la fenêtre part (`onDismiss` arrive alors, comme avant) ;
// - toucher le voile, glisser la feuille vers le bas (poignée ou feuille), le retour d'Android, Échap sur le site et le
//   geste d'échappement de VoiceOver la ferment avec ce même mouvement, puis appellent `onClose` ;
// - les boutons de la feuille ferment comme avant (`onClose`, la fenêtre suit `visible`) ; une feuille montée
//   seulement quand elle est ouverte (`{open ? <… /> : null}`) passe par `ref.close()` pour garder le mouvement ;
//   une feuille où fermer vaut une réponse enregistrée d'abord (`closeViaVisible`) attend que l'écran la ferme, et
//   `dismissible` à faux (un envoi en cours) laisse ses seuls boutons la fermer ;
// - ouverte sur une donnée (`visible={x !== null}`), elle la garde affichée en redescendant (useSheetContent) ;
// - coins hauts arrondis, poignée, place de la barre d'accueil de l'iPhone en bas, jamais sous l'heure, clavier évité
//   si l'appelant le demande (`avoidKeyboard`) ;
// - « Réduire les animations » : ni montée ni descente, un fondu de la feuille et du voile ;
// - VoiceOver reste dans la feuille (accessibilityViewIsModal) ; sa poignée est un bouton « Fermer » pour lui.
// Seulement Animated et PanResponder de React Native (ni reanimated, ni gesture-handler) ; même rendu sur le site.
// Charte d'homogénéité (croquis 27 « La feuille type », validé par le fondateur le 16 décembre 2026 : « Toutes les
// feuilles : poignée, titre centré (17 pt), lignes de 56 pt séparées par un filet, au plus UN bouton principal en bas.
// Pas de bouton « Fermer » : on tire vers le bas ou on touche le fond. ») : `title` (le titre centré, sous la
// poignée), `footer` (le bouton principal, en bas, au-dessus de la barre d'accueil) et les lignes communes
// (SheetRows, SheetRow, plus bas). Aucun bouton « Fermer » : le glissé, le voile, le retour et Échap suffisent.

const useNativeDriver = Platform.OS !== "web";

// « Réduire les animations » (iPhone, ou réglage du navigateur), suivi en direct pour toute l'app. Lu au moment de
// chaque mouvement, et pas par un crochet : une feuille montée à l'instant où elle s'ouvre (`{open ? … : null}`)
// connaîtrait le réglage trop tard, après sa montée. Le réglage commun de l'app (lib/use-reduce-motion.ts : une seule
// lecture, un seul écouteur ; analyse « mouvement » du 16 décembre 2026), et non plus une copie propre à la feuille.

/** Une feuille fermée par la personne, que l'écran a gardée ouverte (il ne l'a pas permis, ex. un envoi en cours) :
 * elle remonte après ce délai, au lieu de rester invisible devant l'écran. */
const REOPEN_AFTER_MS = 300;
/** La feuille n'a jamais été mesurée (cas rare) : elle monte quand même après ce délai. */
const LAYOUT_FALLBACK_MS = 150;

export interface SheetHandle {
  /** Ferme la feuille avec son mouvement, puis appelle `after` (ou `onClose` sans `after`). */
  close(after?: () => void): void;
}

export interface SheetProps {
  /** La feuille est-elle ouverte ? Passée à faux, elle redescend, puis la fenêtre part. */
  visible: boolean;
  /** La personne a fermé la feuille (voile, glissé, retour, Échap, VoiceOver) : appelé une fois la feuille descendue. */
  onClose: () => void;
  /** La fenêtre est partie (après la descente) : pour ouvrir la suite (lib/after-sheet-close.ts). */
  onDismiss?: () => void;
  /** La fenêtre est bien à l'écran : l'iPhone refuse, sans le dire, une fenêtre demandée pendant qu'une autre se ferme. */
  onShow?: () => void;
  children: ReactNode;
  /** Le style de la feuille de l'appelant (marges, largeur, hauteur maximale…) ; le fond et les coins sont donnés. */
  style?: StyleProp<ViewStyle>;
  /** Le libellé du voile et de la poignée pour VoiceOver (« Fermer » par défaut). */
  closeLabel?: string;
  /** Faux : ni le voile, ni le glissé, ni le retour ne ferment (ex. un envoi en cours). */
  dismissible?: boolean;
  /** La feuille porte un champ : elle monte au-dessus du clavier. */
  avoidKeyboard?: boolean;
  /** Vrai : fermer (voile, glissé, retour) appelle `onClose` tout de suite et la feuille attend que `visible` passe à
   * faux pour descendre. Pour une feuille où fermer vaut une réponse qui s'enregistre d'abord (la feuille reste
   * ouverte pendant l'envoi, comme avant). */
  closeViaVisible?: boolean;
  testID?: string;
  ref?: Ref<SheetHandle>;
  /** Une autre feuille ouverte par-dessus celle-ci (ex. « Nouvelle collection ») : rendue dans la même fenêtre, comme
   * avant (sur iPhone, une fenêtre ne s'ouvre que depuis celle du dessus). */
  nested?: ReactNode;
  /** Le titre de la feuille (croquis 27) : centré, 17 pt demi-gras, sous la poignée ; un en-tête pour VoiceOver. */
  title?: string;
  /** Le bas de la feuille (croquis 27) : au plus UN bouton principal (components/button.tsx), au-dessus de la barre
   * d'accueil, hors de ce qui défile. */
  footer?: ReactNode;
}

type Phase = "closed" | "opening" | "open" | "closing";

export function Sheet({ visible, onClose, onDismiss, onShow, children, style: given, closeLabel, dismissible = true, avoidKeyboard = false, closeViaVisible = false, testID, ref, nested, title, footer }: SheetProps) {
  const style = [styles.panelNight, given];
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  // La fenêtre (Modal) elle-même : elle reste là pendant la descente, et part ensuite.
  const [shown, setShown] = useState(visible);
  // Une fenêtre ouverte par-dessus celle-ci la retient, et celle-ci retient celle qui la porte (lib/windows-above.ts).
  const { hold, held, above } = useWindowsAbove();
  const windowGone = useHoldBelow(visible || shown || held);
  useWindowOpen(visible || shown || held);
  const keyboardSpace = useKeyboardSpace(avoidKeyboard && shown, windowHeight);
  const [backdrop] = useState(() => new Animated.Value(0));
  const [offset] = useState(() => new Animated.Value(windowHeight));
  const [fade] = useState(() => new Animated.Value(1));
  const [handedBack, setHandedBack] = useState(0);
  const phase = useRef<Phase>("closed");
  const panelHeight = useRef(0);
  const laidOut = useRef(false);
  const waitingForLayout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragged = useRef(0);
  // Le doigt s'est posé sur une liste défilée (ou d'une feuille où l'on écrit) : ce geste est à elle (lib/sheet-motion.ts).
  const listHasTouch = useRef(false);
  // On est entré dans un champ de cette feuille : vrai jusqu'à sa prochaine ouverture. Dit par le champ lui-même (le
  // panneau, plus bas), et non lu sur le clavier quand la feuille est touchée (relecture du build 15) : « OK », au-dessus du
  // pavé des prix, ferme le clavier sans la toucher ; et le clavier d'une page derrière n'est pas le sien.
  const typed = useRef(false);
  const panelRef = useRef<View>(null);
  const titleRef = useRef<Text>(null);
  // Les gestes sont créés une fois ; ils lisent les valeurs à jour ici.
  const latest = useRef({ visible, onClose, dismissible, closeViaVisible, windowHeight });
  useLayoutEffect(() => {
    latest.current = { visible, onClose, dismissible, closeViaVisible, windowHeight };
  });

  function stopWaiting() {
    if (waitingForLayout.current !== null) clearTimeout(waitingForLayout.current);
    waitingForLayout.current = null;
  }

  /** La feuille, mesurée, monte à sa place (ou apparaît en fondu). */
  function rise() {
    stopWaiting();
    const done = ({ finished }: { finished: boolean }) => {
      if (!finished || phase.current !== "opening") return;
      phase.current = "open";
      // VoiceOver commence par le titre de la feuille, comme les feuilles d'iOS, et non par la poignée « Fermer »
      // (analyse VoiceOver du 16 décembre 2026) ; la poignée reste juste avant lui.
      if (titleRef.current) moveAccessibilityFocus(titleRef, 0);
    };
    if (reduceMotionNow()) {
      offset.setValue(0);
      Animated.timing(fade, { toValue: 1, duration: SHEET_TIMING.fade, easing: easing.standard, useNativeDriver }).start(done);
    } else {
      fade.setValue(1);
      Animated.spring(offset, { toValue: 0, ...SHEET_SPRING, useNativeDriver }).start(done);
    }
  }

  function open() {
    setHandedBack(0);
    // Rouverte avant d'être partie, son clavier encore là : ce qu'on y écrivait est toujours à l'écran.
    typed.current = keyboardSpace > 0;
    phase.current = "opening";
    setShown(true);
    Animated.timing(backdrop, { toValue: 1, duration: SHEET_TIMING.backdropIn, easing: easing.standard, useNativeDriver }).start();
    if (laidOut.current) {
      rise();
      return;
    }
    // Pas encore mesurée : cachée sous l'écran le temps de la mesure (onPanelLayout), puis elle monte de sa hauteur.
    offset.setValue(latest.current.windowHeight);
    fade.setValue(reduceMotionNow() ? 0 : 1);
    stopWaiting();
    waitingForLayout.current = setTimeout(rise, LAYOUT_FALLBACK_MS);
  }

  function hideWindow() {
    stopWaiting();
    laidOut.current = false;
    setShown(false);
  }

  /** La feuille descend (ou s'efface) et le voile avec elle ; `after` part une fois tout fini. */
  function sink(velocity: number, after?: () => void) {
    phase.current = "closing";
    stopWaiting();
    const from = dragged.current;
    dragged.current = 0;
    const height = panelHeight.current || latest.current.windowHeight;
    const moves = [Animated.timing(backdrop, { toValue: 0, duration: SHEET_TIMING.backdropOut, easing: easing.standard, useNativeDriver })];
    if (reduceMotionNow()) moves.push(Animated.timing(fade, { toValue: 0, duration: SHEET_TIMING.fade, easing: easing.standard, useNativeDriver }));
    else moves.push(Animated.timing(offset, { toValue: height, duration: sheetCloseDuration(height - from, velocity), easing: easing.standard, useNativeDriver }));
    Animated.parallel(moves).start(({ finished }) => {
      if (!finished || phase.current !== "closing") return;
      phase.current = "closed";
      after?.();
      if (!latest.current.visible) hideWindow();
    });
  }

  /** Fermée par la personne (ou par l'appelant, `ref.close`) : le mouvement d'abord, `onClose` (ou `after`) ensuite. */
  function requestClose(after?: () => void, velocity = 0) {
    if (phase.current === "closing" || phase.current === "closed") return;
    sink(velocity, () => {
      setHandedBack((count) => count + 1);
      (after ?? latest.current.onClose)();
    });
  }

  function dismissByMember() {
    if (!latest.current.dismissible) return;
    if (above()) return;
    if (latest.current.closeViaVisible) latest.current.onClose();
    else requestClose();
  }

  useImperativeHandle(ref, () => ({ close: (after?: () => void) => requestClose(after) }));

  // `visible` décide : vraie, la feuille monte ; fausse, elle redescend (une fermeture déjà finie : la fenêtre part).
  useLayoutEffect(() => {
    if (visible) {
      if (phase.current === "closed" || phase.current === "closing") open();
    } else if (phase.current === "closed") hideWindow();
    else if (phase.current !== "closing") sink(0);
    // La fermeture en cours (« closing ») finit seule et fait partir la fenêtre (sink).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Fermée par la personne mais gardée ouverte par l'écran : elle remonte (jamais de fenêtre invisible qui bloque tout).
  useEffect(() => {
    if (handedBack === 0 || !visible) return;
    const timer = setTimeout(() => {
      if (phase.current === "closed") open();
    }, REOPEN_AFTER_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handedBack, visible]);

  useEffect(() => stopWaiting, []);

  // Glisser vers le bas : la feuille suit le doigt (jamais plus haut que sa place), le voile s'éclaircit ; lâchée assez
  // bas ou d'un geste vif, elle se ferme, sinon elle revient. Un défilement ou un toucher dans la feuille restent à elle :
  // une liste défilée se remonte sans jamais tirer la feuille (listKeepsTouch, lu quand le doigt se pose).
  const drag = useMemo(
    () =>
      PanResponder.create({
        // Seulement regarder, jamais prendre : la feuille qui tiendrait le doigt d'avance empêcherait ses listes de défiler.
        // (`panelRef`, et non `event.currentTarget` : React Native ne le remplit pas pour cette question.)
        onStartShouldSetPanResponderCapture: (event) => {
          if (event.nativeEvent.touches.length === 1) listHasTouch.current = listKeepsTouch(event.target as TouchedView, panelRef.current as TouchedView | null, typed.current);
          return false;
        },
        onMoveShouldSetPanResponder: (_event, gesture) =>
          !listHasTouch.current && latest.current.dismissible && !above() && (phase.current === "open" || phase.current === "opening") && startsSheetDrag(gesture.dx, gesture.dy),
        onPanResponderGrant: () => {
          offset.stopAnimation();
          backdrop.stopAnimation();
          phase.current = "open";
        },
        onPanResponderMove: (_event, gesture) => {
          const y = sheetDragOffset(gesture.dy - SHEET_DRAG.start);
          dragged.current = y;
          offset.setValue(y);
          backdrop.setValue(sheetBackdropForOffset(y, panelHeight.current));
        },
        onPanResponderRelease: (_event, gesture) => settle(gesture.vy),
        onPanResponderTerminationRequest: () => false,
        // Le défilement d'une liste de la feuille a pris le doigt : la feuille revient en place.
        onPanResponderTerminate: () => settle(0, true),
      }),
    // Créés une fois : tout ce qui change est lu dans `latest` et les références.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  function settle(velocity: number, interrupted = false) {
    if (phase.current !== "open") return;
    const closes = !interrupted && !above() && sheetDragCloses(dragged.current, velocity, panelHeight.current);
    if (closes && !latest.current.closeViaVisible) {
      requestClose(undefined, velocity);
      return;
    }
    // L'écran décide (closeViaVisible) : la feuille revient, et redescend aussitôt s'il la ferme.
    if (closes) latest.current.onClose();
    dragged.current = 0;
    const back = reduceMotionNow()
      ? Animated.timing(offset, { toValue: 0, duration: SHEET_TIMING.snapBack, easing: easing.standard, useNativeDriver })
      : Animated.spring(offset, { toValue: 0, ...SHEET_SPRING, useNativeDriver });
    Animated.parallel([back, Animated.timing(backdrop, { toValue: 1, duration: SHEET_TIMING.snapBack, easing: easing.standard, useNativeDriver })]).start();
  }

  function onPanelLayout(event: LayoutChangeEvent) {
    panelHeight.current = event.nativeEvent.layout.height;
    if (laidOut.current) return;
    laidOut.current = true;
    if (waitingForLayout.current === null) return;
    // Cachée juste sous l'écran, de sa propre hauteur : le mouvement commence dès la première image.
    if (!reduceMotionNow()) offset.setValue(panelHeight.current || latest.current.windowHeight);
    rise();
  }

  // Un champ de la feuille le dit à ceux qui le portent (« focus » remonte). Pas dans la version web, où un bouton touché le
  // dit aussi : une liste défilée y garde déjà le geste.
  const fieldEntered =
    Platform.OS === "web"
      ? undefined
      : () => {
          typed.current = true;
        };

  const label = closeLabel ?? t.common.close;
  const bottomSpace = keyboardSpace > 0 ? 0 : insets.bottom;
  const panel = (
    <View
      style={[styles.panel, style]}
      ref={panelRef}
      onFocus={fieldEntered}
      onLayout={onPanelLayout}
      accessibilityViewIsModal
      testID={testID}
      {...drag.panHandlers}
    >
      {/* La poignée : on la tire vers le bas ; pour VoiceOver, un bouton « Fermer » (double-toucher). Analyse VoiceOver
          du 16 décembre 2026 (« must ») : Contrôle de sélection (« Toucher ») et Commande vocale (« Toucher Fermer »)
          envoient un vrai toucher, pas l'action de VoiceOver ; sans bouton « Fermer » (croquis 27), une feuille sans
          bouton en bas les laissait bloqués. La poignée est donc un vrai bouton partout (`onPress`, aussi sur le site :
          clic ou Entrée), haut de 44 pt, sans rien changer à son dessin ni à la place du titre (grabberZone). */}
      <Pressable
        style={styles.grabberZone}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityActions={[{ name: "activate" }]}
        onAccessibilityAction={dismissByMember}
        onPress={dismissByMember}
        testID="feuille-poignee"
      >
        <View style={styles.grabber} />
      </Pressable>
      {title ? (
        <Text ref={titleRef} style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={SHEET_TITLE_MAX_SCALE}>
          {title}
        </Text>
      ) : null}
      <InSheet.Provider value>
        {children}
        {/* Le bouton principal (croquis 27) : 16 pt de marge, 8 au-dessus de la barre d'accueil (16 sans elle). */}
        {footer ? <View style={[styles.footer, bottomSpace > 0 ? styles.footerAboveHome : null]}>{footer}</View> : null}
      </InSheet.Provider>
      {/* La barre d'accueil de l'iPhone (rien au-dessus du clavier, qui la couvre). */}
      {bottomSpace > 0 ? <View style={{ height: bottomSpace }} /> : null}
    </View>
  );

  return (
    <Modal
      visible={shown || held}
      transparent
      animationType="none"
      onRequestClose={dismissByMember}
      onShow={onShow}
      onDismiss={() => {
        windowGone();
        onDismiss?.();
      }}
    >
      <WindowBelow.Provider value={hold}>
        {/* Les gestes s'arrêtent ici : ni la fenêtre ni la page qui porte la feuille ne prennent le doigt (on tire la feuille
            par son titre, et la page ne ferme plus le clavier). */}
        <View style={styles.root} onAccessibilityEscape={dismissByMember} {...GESTURES_STAY_INSIDE}>
          {/* Le voile, à part de la feuille : il apparaît et s'efface en fondu, sur place (jamais il ne monte avec elle). */}
          <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdrop }]}>
            <Pressable style={styles.fill} onPress={dismissByMember} accessible={false} testID="feuille-voile" />
          </Animated.View>
          {/* Ce qui monte et descend, c'est ce cadre, grand comme la fenêtre, et jamais la feuille elle-même (retour du
              fondateur du 26 décembre 2026 : le clavier de « Nouvelle collection » couvrait la feuille, invisible). Sur
              l'iPhone, une vue animée dont la TAILLE change pendant son mouvement est remise par React Native à sa position
              d'avant : ici, sous l'écran. Or la feuille change de hauteur dès que le clavier vient (la place de la barre
              d'accueil s'en va). Le cadre, lui, garde toujours la même taille. */}
          <Animated.View style={[styles.mover, { opacity: fade, transform: [{ translateY: offset }] }]} pointerEvents="box-none">
            {/* Jamais sous l'heure : la feuille s'arrête sous la barre d'état (le voile, lui, la couvre). Au-dessus du
                clavier quand elle porte un champ (`avoidKeyboard`). */}
            <View style={[styles.dock, { paddingTop: insets.top, paddingBottom: keyboardSpace }]} pointerEvents="box-none">
              {panel}
            </View>
          </Animated.View>
          {nested}
        </View>
      </WindowBelow.Provider>
    </Modal>
  );
}

/** Ce que montre une feuille ouverte sur une donnée (`visible={x !== null}`) : la donnée, ou la dernière non nulle
 * pendant que la feuille redescend (elle ne se vide plus en partant). `value` doit rester la même d'un rendu à
 * l'autre (un état, une chaîne), jamais un objet recréé à chaque rendu. */
export function useSheetContent<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}

/** Les lignes d'une feuille (croquis 27) : séparées par un filet qui part du texte. Les enfants vides
 * (`cond ? <SheetRow …/> : null`) ne laissent ni ligne ni filet. */
export function SheetRows({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <View>
      {rows.map((row, index) => (
        <Fragment key={index}>
          {index > 0 ? <View style={styles.rowDivider} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/** Ce qui peut dépasser l'écran au texte très agrandi : il défile, et le titre de la feuille reste entier (essai dans le
 * simulateur du 29 décembre 2026 : « Dans quelle catégorie ? » sortait par le haut d'un petit iPhone). Tant que tout
 * tient, rien ne bouge. */
export function SheetScroll({ children, contentStyle }: { children: ReactNode; contentStyle?: StyleProp<ViewStyle> }) {
  return (
    <ScrollView style={styles.scroll} contentContainerStyle={contentStyle} alwaysBounceVertical={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
      {children}
    </ScrollView>
  );
}

/** Une ligne de feuille (croquis 27) : 56 pt au moins, 16 pt de marge, une vignette ou une icône facultative devant,
 * le libellé en 16 pt (rouge si l'action détruit), la coche à droite pour le choix en cours (`checked`). */
export function SheetRow({
  label,
  detail,
  detailMaxScale,
  onPress,
  leading,
  trailing,
  trailingBelow = false,
  destructive = false,
  checked,
  disabled = false,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole,
  testID,
}: {
  label: string;
  /** Croquis 42 : une précision sous le libellé (13 pt, acier ; « 12 autres propositions »), lue avec lui par VoiceOver. */
  detail?: string;
  /** Le plafond de taille de la précision, quand elle a un nombre lié à son mot (lib/text-fit.ts, wordSafeMaxScale). */
  detailMaxScale?: number;
  onPress: () => void;
  /** Devant le libellé : vignette (40 pt, radius.vignette) ou icône (24 pt). Muette pour VoiceOver. */
  leading?: ReactNode;
  /** Après le libellé (une valeur, un « › ») ; muet pour VoiceOver. La coche de `checked` passe avant. */
  trailing?: ReactNode;
  /** Très grand texte : `trailing` passe sous le libellé, quand un mot serait coupé à côté de lui. */
  trailingBelow?: boolean;
  destructive?: boolean;
  /** Un choix parmi plusieurs : coché (la coche) ou non. Absent : une action ordinaire. */
  checked?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: AccessibilityRole;
  testID?: string;
}) {
  const choice = checked !== undefined;
  const after = trailing ? (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {trailing}
    </View>
  ) : null;
  return (
    <Pressable
      {...listRowPress}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={accessibilityRole ?? (choice ? "radio" : "button")}
      accessibilityLabel={accessibilityLabel ?? (detail ? `${label}, ${detail}` : label)}
      accessibilityHint={accessibilityHint}
      accessibilityState={choice ? { checked, disabled } : { disabled }}
      // Le site ne lit pas accessibilityState (react-native-web) : l'état coché passe par aria-checked.
      aria-checked={choice ? checked : undefined}
      testID={testID}
      style={({ pressed }) => [styles.row, pressed ? pressedStyle : null]}
    >
      {leading ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {leading}
        </View>
      ) : null}
      {detail || (trailingBelow && after) ? (
        <View style={styles.rowText}>
          <Text style={[styles.rowLabel, destructive ? styles.rowLabelDestructive : null, disabled ? styles.rowLabelDisabled : null]}>{label}</Text>
          {detail ? <Text style={styles.rowDetail} maxFontSizeMultiplier={detailMaxScale}>{detail}</Text> : null}
          {trailingBelow ? after : null}
        </View>
      ) : (
        <Text style={[styles.rowLabel, destructive ? styles.rowLabelDestructive : null, disabled ? styles.rowLabelDisabled : null]}>{label}</Text>
      )}
      {checked ? <CheckIcon size={18} tint={color.encre} /> : null}
      {trailingBelow ? null : after}
    </Pressable>
  );
}

/** La place que prend le clavier de l'iPhone en bas de la fenêtre, tant que la feuille est ouverte (0 : pas de clavier).
 * La feuille la suit dans le même mouvement que lui. Relue quand le clavier est arrivé (`keyboardDidShow`) : si son
 * annonce s'est perdue pendant l'ouverture de la fenêtre, la feuille monte quand même. Fermée, elle n'écoute rien. */
function useKeyboardSpace(listening: boolean, windowHeight: number): number {
  const [space, setSpace] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    if (!listening || Platform.OS !== "ios") return;
    const follow = (next: number, event?: KeyboardEvent) => {
      if (next === current.current) return;
      current.current = next;
      if (event) Keyboard.scheduleLayoutAnimation(event);
      setSpace(next);
    };
    const place = (event: KeyboardEvent) => follow(sheetKeyboardSpace(windowHeight, event.endCoordinates), event);
    const subscriptions = [
      Keyboard.addListener("keyboardWillShow", place),
      Keyboard.addListener("keyboardDidShow", place),
      Keyboard.addListener("keyboardWillHide", (event) => follow(0, event)),
      // Une feuille ouverte pendant qu'un clavier descend : son départ a déjà été annoncé, seule son arrivée en bas reste.
      Keyboard.addListener("keyboardDidHide", () => follow(0)),
    ];
    // Déjà là quand la feuille s'ouvre.
    follow(sheetKeyboardSpace(windowHeight, Keyboard.metrics()));
    return () => {
      for (const subscription of subscriptions) subscription.remove();
      follow(0);
    };
  }, [listening, windowHeight]);
  return listening ? space : 0;
}

const styles = themedStyles(() => ({
  root: { flex: 1, overflow: "hidden" },
  backdrop: { backgroundColor: color.voile },
  fill: { flex: 1 },
  mover: { flex: 1 },
  dock: { flex: 1, justifyContent: "flex-end" },
  // Version 6 : la nuit, un cran au-dessus de la page (`surface`), un filet sur le bord du haut et une poignée qui s'y
  // voit : sur la page voilée, le bord et les coins disparaissaient. Le jour, la couleur de la page.
  panelNight: getActiveScheme() === "dark" ? { backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.filet } : {},
  panel: {
    // Jamais plus haute que l'écran : ce qui défile dedans rend la place.
    flexShrink: 1,
    backgroundColor: color.porcelaine,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderCurve: "continuous",
  },
  // 44 × 44 pour le doigt, Contrôle de sélection et Commande vocale ; la poignée elle-même, 36 × 5, en haut, à 8 pt du
  // bord comme le croquis 27. La marge négative rend les 23 pt ajoutés sous la poignée : le titre et les lignes restent
  // à leur place (8 + 5 + 8 = 21 pt, comme avant), posés par-dessus le bas de la zone.
  grabberZone: {
    alignSelf: "center",
    minWidth: size.touchTarget,
    minHeight: size.touchTarget,
    alignItems: "center",
    paddingTop: space.sm,
    marginBottom: space.sm * 2 + size.sheetHandle.height - size.touchTarget,
  },
  grabber: { width: size.sheetHandle.width, height: size.sheetHandle.height, borderRadius: size.sheetHandle.height / 2, backgroundColor: getActiveScheme() === "dark" ? color.pisteEteinte : color.filet },
  // Croquis 27 : le titre centré, 17 pt demi-gras, puis les lignes.
  title: { fontSize: font.body, lineHeight: lineHeight.body, fontWeight: weight.semibold, color: color.encre, textAlign: "center", paddingHorizontal: space.page, paddingTop: space.xs, paddingBottom: space.cell },
  footer: { paddingHorizontal: space.page, paddingTop: space.md, paddingBottom: space.md },
  footerAboveHome: { paddingBottom: space.sm },
  scroll: { flexGrow: 0, flexShrink: 1 },
  row: { minHeight: size.sheetRow, paddingHorizontal: space.page, paddingVertical: space.sm, flexDirection: "row", alignItems: "center", gap: space.cell },
  rowLabel: { flex: 1, fontSize: font.button, lineHeight: lineHeight.button, color: color.encre },
  rowLabelDestructive: { color: color.danger },
  rowLabelDisabled: { color: color.acier },
  // Croquis 42 : le libellé et sa précision, l'un sous l'autre (la ligne grandit avec le texte agrandi, R20).
  rowText: { flex: 1, gap: space.xs / 2 },
  rowDetail: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.acier },
  // Du texte jusqu'au bord droit (version 6).
  rowDivider: { height: StyleSheet.hairlineWidth, marginLeft: space.page, backgroundColor: color.filet },
}));
