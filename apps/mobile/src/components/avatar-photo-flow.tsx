import { useCallback, useEffect, useReducer, useRef, type ReactNode } from "react";
import { Alert, Linking, Modal, Platform, Pressable } from "react-native";
import * as Haptics from "expo-haptics";
import { color, font, lineHeight, size, space } from "@/theme/tokens";
import { pressedStyle } from "@/theme/pressed";
import { t } from "@/i18n";
import { themedStyles } from "@/theme/themed-styles";
import { useAuth } from "@/lib/auth-context";
import { useWindowOpen } from "@/lib/open-windows";
import { useReduceMotion } from "@/lib/use-reduce-motion";
import { useToast } from "@/lib/toast-context";
import { confirmDestructive } from "@/lib/confirm";
import { ApiError, deleteAvatar, uploadAvatar } from "@/lib/api";
import { imageFileFromUri } from "@/lib/image-file";
import { CLOSED, avatarFlow, isUploadTooLarge, refusalMessage, uploadTooLargeMessage, type AvatarPick } from "@/lib/avatar-photo";
import { CAN_TAKE_PHOTO, pickAvatarFromLibrary, releasePickedImage, takeAvatarPhoto } from "@/lib/avatar-source";
import { renderAvatarCrop } from "@/lib/avatar-image";
import type { PixelCrop } from "@/lib/avatar-crop";
import type { MenuAction } from "@/lib/native-menus";
import { useSystemMenus } from "@/lib/use-system-menus";
import { ErrorMessage } from "@/components/error-message";
import { AvatarCrop } from "@/components/avatar-crop";
import { ActionMenu } from "@/components/action-menu";
import { Sheet, SheetRow, SheetRows, SheetScroll } from "@/components/sheet";

// Photo de profil (lot « profil et icône des réglages ») : menu (galerie,
// appareil photo sur iPhone, fichier sur le site, « Supprimer ma photo »),
// puis cadrage en carré avec aperçu, puis envoi. Les étapes sont dans
// lib/avatar-photo.ts. Ouvert depuis l'onglet Profil (appui sur la photo) et
// depuis « Modifier le profil ».
// Charte d'homogénéité (16 décembre 2026 ; décision du fondateur : « une application homogène, élégante… Je ne veux
// que tu rates aucun endroit ») :
// - R2 : posé autour de ce que l'écran dessine (`children` : la photo et « Changer la photo »), l'iPhone ouvre le menu
//   d'iOS accroché à lui (« Supprimer ma photo » en rouge) ; le site garde la feuille, qui ouvre le choix du fichier
//   dans le geste même de la personne (sinon le navigateur le refuse). Sans `children` (ouvert par `open`), la feuille
//   commune (croquis 27 : titre centré, lignes de 56 pt, plus de « Annuler » : on tire vers le bas ou on touche à côté) ;
// - R3 : « Supprimer ma photo » pose l'alerte au centre (lib/confirm.ts), « Annuler » et « Supprimer » en rouge, une
//   fois le menu refermé ; plus de phrase et de ligne rouge dans la feuille ;
// - R17 : le petit toucher de réussite quand la photo est supprimée, comme quand elle est enregistrée ;
// - sans feuille ouverte (menu d'iOS), un refus (format, taille) se dit par un message court ; l'appareil photo refusé
//   (R29) : l'alerte au centre, la phrase et « Ouvrir les Réglages de l'iPhone », pour aller plus loin.

/** Délai de secours avant d'ouvrir la galerie, si iOS n'a pas signalé la fermeture de la feuille. */
const SHEET_CLOSE_FALLBACK_MS = 700;
/** Menu d'iOS : la galerie (ou l'alerte) s'ouvre une fois le menu replié (son mouvement dure environ 0,3 s). */
const NATIVE_MENU_CLOSE_MS = 400;

export function AvatarPhotoFlow({
  open = false,
  onClose,
  label,
  children,
}: {
  /** Ouvre la feuille (sans `children`) : l'écran tient l'état. */
  open?: boolean;
  /** Le parcours est terminé (feuille fermée, photo envoyée ou supprimée). */
  onClose?: () => void;
  /** Le nom du déclencheur pour VoiceOver (« Changer la photo de profil »), avec `children`. */
  label?: string;
  /** Ce qui ouvre le menu (la photo, « Changer la photo ») : le menu d'iOS s'y accroche. */
  children?: ReactNode;
}) {
  const { profile, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const [flow, dispatch] = useReducer(avatarFlow, CLOSED);
  // Le cadrage monte du bas comme un écran entier d'iOS ; sous « Réduire les animations », il apparaît en fondu (R13).
  const reduceMotion = useReduceMotion();
  useWindowOpen(flow.step === "crop" || flow.step === "sending");
  // Le menu d'iOS accroché à l'écran (pas de feuille) : iPhone, avec un déclencheur dessiné par l'écran. Point 72 des
  // retours du build 12 : pas sur iOS 18 aux tailles d'accessibilité du texte (le menu d'iOS y perd le déclencheur) ;
  // la feuille, comme sur le site (lib/native-menus.ts, systemMenusUsable).
  const nativeMenu = useSystemMenus() && children !== undefined;
  // Ce qui part une fois la feuille fermée (iPhone : la galerie ou l'alerte ne s'ouvrent pas par-dessus une feuille
  // qui se ferme).
  const pendingPick = useRef<(() => Promise<AvatarPick>) | null>(null);
  const pendingConfirm = useRef<(() => void) | null>(null);
  const pickedUri = useRef<string | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) dispatch({ type: "open" });
  }, [open]);

  // Parcours terminé : l'image choisie est libérée et l'écran prévenu.
  useEffect(() => {
    if (flow.step !== "closed") {
      wasOpen.current = true;
      if (flow.step === "crop") pickedUri.current = flow.image.uri;
      return;
    }
    if (pickedUri.current) releasePickedImage(pickedUri.current);
    pickedUri.current = null;
    if (wasOpen.current) {
      wasOpen.current = false;
      onClose?.();
    }
  }, [flow, onClose]);

  // Menu d'iOS : pas de feuille pour montrer un refus (format, taille) ou un échec de la suppression ; le message court
  // le dit, et le parcours se referme.
  useEffect(() => {
    if (!nativeMenu || flow.step !== "menu") return;
    if (flow.error === refusalMessage("camera_denied")) {
      Alert.alert(flow.error, undefined, [
        { text: t.common.cancel, style: "cancel" },
        { text: t.push.openSettings, onPress: () => void Linking.openSettings().catch(() => {}) },
      ]);
    } else if (flow.error) showToast(flow.error);
    dispatch({ type: "close" });
  }, [nativeMenu, flow, showToast]);

  const runPick = useCallback(async (pick: () => Promise<AvatarPick>) => {
    dispatch({ type: "picked", result: await pick() });
  }, []);

  /** La feuille est partie (ou le menu replié) : le choix de l'image, ou l'alerte, part. */
  const launchPending = useCallback(() => {
    const pick = pendingPick.current;
    const confirm = pendingConfirm.current;
    pendingPick.current = null;
    pendingConfirm.current = null;
    if (pick) void runPick(pick);
    confirm?.();
  }, [runPick]);

  // Secours (feuille) et attente du menu replié (iPhone) : la galerie s'ouvre quand même.
  useEffect(() => {
    if (flow.step !== "picking" || Platform.OS === "web") return;
    const timer = setTimeout(launchPending, nativeMenu ? NATIVE_MENU_CLOSE_MS : SHEET_CLOSE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [flow.step, launchPending, nativeMenu]);

  function choose(pick: () => Promise<AvatarPick>) {
    // Le menu d'iOS ne passe pas par l'étape « menu » de la feuille.
    if (nativeMenu) dispatch({ type: "open" });
    dispatch({ type: "pick" });
    // Site : le choix du fichier s'ouvre tout de suite, dans le geste de la personne.
    if (Platform.OS === "web") void runPick(pick);
    else pendingPick.current = pick;
  }

  /** « Supprimer ma photo » : l'alerte au centre ; seul « Supprimer » supprime. */
  function askRemove() {
    confirmDestructive({ title: t.avatarPhoto.removeTitle, message: t.avatarPhoto.removeConfirm, confirmLabel: t.avatarPhoto.removeConfirmCta, onConfirm: () => void remove() });
  }

  async function validate(crop: PixelCrop) {
    if (flow.step !== "crop") return;
    const image = flow.image;
    dispatch({ type: "validate" });
    const uri = await renderAvatarCrop(image, crop);
    if (!uri) {
      dispatch({ type: "failed", message: refusalMessage("unreadable") });
      return;
    }
    try {
      const file = await imageFileFromUri(uri);
      if (isUploadTooLarge(file.size)) {
        dispatch({ type: "failed", message: uploadTooLargeMessage() });
        return;
      }
      await uploadAvatar(uri);
      await refreshProfile();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.profile.avatarUpdated);
      dispatch({ type: "succeeded" });
    } catch (e) {
      dispatch({ type: "failed", message: e instanceof ApiError ? e.message : t.avatarPhoto.sendError });
    } finally {
      releasePickedImage(uri);
    }
  }

  async function remove() {
    // Confirmé par l'alerte : le parcours passe à « suppression » (menu, confirmation, suppression : lib/avatar-photo.ts).
    dispatch({ type: "open" });
    dispatch({ type: "askDelete" });
    dispatch({ type: "confirmDelete" });
    try {
      await deleteAvatar();
      await refreshProfile();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(t.avatarPhoto.removed);
      dispatch({ type: "succeeded" });
    } catch (e) {
      dispatch({ type: "failed", message: e instanceof ApiError ? e.message : t.avatarPhoto.removeError });
    }
  }

  const libraryLabel = Platform.OS === "web" ? t.avatarPhoto.chooseFile : t.avatarPhoto.chooseFromLibrary;
  // Les actions du menu d'iOS : la galerie, l'appareil photo, puis « Supprimer ma photo » en rouge, en dernier.
  const actions: MenuAction[] = [
    { key: "library", label: libraryLabel, systemImage: "photo.on.rectangle", onPress: () => choose(pickAvatarFromLibrary) },
    ...(CAN_TAKE_PHOTO ? [{ key: "camera", label: t.avatarPhoto.takePhoto, systemImage: "camera" as const, onPress: () => choose(takeAvatarPhoto) }] : []),
    ...(profile?.avatarUrl
      ? [{ key: "remove", label: t.avatarPhoto.remove, systemImage: "trash" as const, destructive: true, onPress: () => setTimeout(askRemove, NATIVE_MENU_CLOSE_MS) }]
      : []),
  ];

  // La feuille : seulement le choix (la suppression se fait sans elle, après l'alerte).
  const sheetVisible = !nativeMenu && flow.step === "menu";
  const close = () => dispatch({ type: "close" });

  return (
    <>
      {children !== undefined ? (
        nativeMenu ? (
          <ActionMenu label={label ?? t.avatarPhoto.menuTitle} title={t.avatarPhoto.menuTitle} actions={actions} style={styles.trigger}>
            {children}
          </ActionMenu>
        ) : (
          <Pressable
            onPress={() => dispatch({ type: "open" })}
            accessibilityRole="button"
            accessibilityLabel={label ?? t.avatarPhoto.menuTitle}
            style={({ pressed }) => [styles.trigger, pressed ? pressedStyle : null]}
          >
            {children}
          </Pressable>
        )
      ) : null}

      {/* Build 11 (troisième vague, 15 décembre 2026) : la feuille partagée (components/sheet.tsx) : le voile en fondu, la
          feuille qui monte, glisser vers le bas pour fermer. La galerie s'ouvre toujours une fois la feuille partie
          (onDismiss). Le cadrage reste un écran entier. */}
      <Sheet visible={sheetVisible} onClose={close} onDismiss={launchPending} closeLabel={t.avatarPhoto.cancel} title={t.avatarPhoto.menuTitle} style={styles.sheet}>
        {flow.step === "menu" && flow.error ? <ErrorMessage style={styles.error}>{flow.error}</ErrorMessage> : null}
        <SheetScroll>
          <SheetRows>
            <SheetRow label={libraryLabel} onPress={() => choose(pickAvatarFromLibrary)} />
            {CAN_TAKE_PHOTO ? <SheetRow label={t.avatarPhoto.takePhoto} onPress={() => choose(takeAvatarPhoto)} /> : null}
            {profile?.avatarUrl ? (
              <SheetRow
                label={t.avatarPhoto.remove}
                destructive
                onPress={() => {
                  // L'alerte une fois la feuille partie (onDismiss).
                  pendingConfirm.current = askRemove;
                  close();
                }}
              />
            ) : null}
          </SheetRows>
        </SheetScroll>
      </Sheet>

      <Modal visible={flow.step === "crop" || flow.step === "sending"} animationType={reduceMotion ? "fade" : "slide"} onRequestClose={close}>
        {flow.step === "crop" || flow.step === "sending" ? (
          <AvatarCrop
            image={flow.image}
            busy={flow.step === "sending"}
            error={flow.step === "crop" ? flow.error : null}
            onCancel={close}
            onValidate={validate}
          />
        ) : null}
      </Modal>
    </>
  );
}

const styles = themedStyles(() => ({
  // Le déclencheur garde la place que lui donne l'écran (la ligne de la photo) ; il n'impose rien d'autre.
  trigger: { alignItems: "stretch", justifyContent: "center" },
  // Sur un grand écran (site), la feuille garde la largeur du contenu.
  sheet: { width: "100%", maxWidth: size.contentMaxWidth, alignSelf: "center" },
  error: { fontSize: font.caption, lineHeight: lineHeight.caption, color: color.erreur, textAlign: "center", paddingHorizontal: space.lg, paddingBottom: space.sm },
}));
