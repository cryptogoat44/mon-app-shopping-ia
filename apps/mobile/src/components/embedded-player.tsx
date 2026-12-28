// Lecteur officiel TikTok ou Instagram dans une vue web (mission « liens
// vidéo », app iPhone). La page hôte est écrite par l'app
// (lib/player-host-page.ts) ; ce composant ne pose rien sur le lecteur
// (l'écran peut poser par-dessus trois vues de l'app, sous condition : lot 4b,
// décision 12, spot/lecteur.tsx). Instagram (lot 4b) : l'écran passe
// `scrollable` à faux, sa carte ne défile plus. Lot 4c : `frameScript`
// (Instagram seulement) est injecté par la vue web dans tous ses cadres, dont
// celui d'Instagram, où il montre la vidéo seule et la pilote ; il ne fait
// rien ailleurs (instagramFrameScript). Sans lui, aucun script n'est injecté,
// sauf `startScript` (TikTok seulement, build 15 : lib/tiktok-sound-script.ts). Le pont vers l'app reste réservé au cadre
// principal (react-native-webview) et filtré ici (sameDocument).
// Réglages vérifiés dans react-native-webview 13.16.1. Seul fichier
// de l'app qui importe la vue web ; version site : embedded-player.web.tsx
// (rien : jamais de lecteur sur le site).
import type { RefObject } from "react";
import { View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import type { ShouldStartLoadRequest } from "react-native-webview/lib/WebViewTypes";
import { color, radius } from "@/theme/tokens";
import { isAllowedNavigation, sameDocument } from "@/lib/player-link";
import { parseHostMessage, type HostMessage } from "@/lib/player-state";
import { themedStyles } from "@/theme/themed-styles";

// Retours du build 3 : coins arrondis de la vidéo (« arrêter les coins carrés »), courbe continue sur iPhone.
// Le module de l'instantané ne photographie que la vue web : l'arrondi n'y entre pas (voulu).

export interface EmbeddedPlayerProps {
  /** Page hôte complète (lib/player-host-page.ts). */
  html: string;
  /** Origine de la page hôte (lib/player-link.ts, playerBaseUrl). */
  baseUrl: string;
  width: number;
  height: number;
  /** Code d'intégration plus haut que la place : on le laisse défiler. */
  scrollable: boolean;
  webRef: RefObject<WebView | null>;
  /** Conteneur natif de la vue web : son numéro sert à l'instantané (lib/player-snapshot.ts). */
  frameRef: RefObject<View | null>;
  onMessage: (message: HostMessage) => void;
  /** Un lien du lecteur voulait quitter la page : rien ne s'ouvre, l'écran propose d'ouvrir l'app. */
  onLeave: () => void;
  /** La page hôte n'a pas pu se charger (la page d'erreur anglaise de la vue web n'est jamais montrée). */
  onLoadFailure: () => void;
  onCrash: () => void;
  /** Lot 4c, Instagram seulement : script injecté dans tous les cadres (lib/player-host-page.ts, instagramFrameScript).
   * Build 9, lot 2 : peut porter aussi le script du canevas (lib/player-canvas.ts, joinFrameScripts). */
  frameScript?: string;
  /** Build 9 (components/official-stage.tsx) : nos couches couvrent le lecteur ; VoiceOver ne doit atteindre aucun
   * bouton de la plateforme (il les activerait sans passer par notre écran). Absent : le rendu d'avant. */
  hiddenFromAccessibility?: boolean;
  /** Build 9, lot 2 : canal du canevas (lib/player-canvas.ts) ; reçoit d'abord chaque message de la page hôte et
   * garde les siens (réponses du canevas). Absent : rendu et messages d'aujourd'hui. */
  captureChannel?: { receive(raw: string): boolean };
  /** Build 9 (lot « ig-pilotage ») : le script est injecté dès le début de chaque page (avant son contenu) au lieu
   * de la fin, pour lire les oui/non de la carte d'Instagram dès qu'ils sont là (lib/instagram-frame-script.ts).
   * Absent : l'injection d'aujourd'hui. */
  frameScriptAtStart?: boolean;
  /** Build 15, TikTok seulement (lib/tiktok-sound-script.ts) : script injecté au tout début de chaque page, à part de
   * `frameScript`, qui garde son moment. Jamais avec `frameScriptAtStart` (Instagram). */
  startScript?: string;
}

export function EmbeddedPlayer(p: EmbeddedPlayerProps) {
  function handleMessage(event: WebViewMessageEvent) {
    // Seule la page hôte parle à l'app : le pont n'existe que dans le cadre
    // principal ; un cadre tiers qui appellerait window.webkit.messageHandlers
    // est écarté par son adresse (nativeEvent.url = cadre émetteur).
    if (!sameDocument(event.nativeEvent.url, p.baseUrl)) return;
    if (p.captureChannel?.receive(event.nativeEvent.data)) return;
    const message = parseHostMessage(event.nativeEvent.data);
    if (message) p.onMessage(message);
  }

  function handleRequest(request: ShouldStartLoadRequest): boolean {
    const allowed = isAllowedNavigation(request, [p.baseUrl]);
    if (!allowed && request.isTopFrame && request.navigationType === "click") p.onLeave();
    if (!allowed && __DEV__) console.info("[player] navigation refused", request.url);
    return allowed;
  }

  return (
    <View
      ref={p.frameRef}
      collapsable={false}
      style={[styles.frame, { width: p.width, height: p.height }]}
      {...(p.hiddenFromAccessibility ? { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" as const } : null)}
    >
      <WebView
        ref={p.webRef}
        source={{ html: p.html, baseUrl: p.baseUrl }}
        style={styles.web}
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={handleRequest}
        onOpenWindow={p.onLeave}
        javaScriptCanOpenWindowsAutomatically={false}
        onMessage={handleMessage}
        onError={(event) => {
          // Sans preventDefault, la vue web remplace la page par « Error loading page ».
          event.preventDefault();
          p.onLoadFailure();
        }}
        onContentProcessDidTerminate={p.onCrash}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsPictureInPictureMediaPlayback={false}
        allowsAirPlayForMediaPlayback={false}
        allowsLinkPreview={false}
        allowsBackForwardNavigationGestures={false}
        incognito
        sharedCookiesEnabled={false}
        scrollEnabled={p.scrollable}
        bounces={false}
        contentInsetAdjustmentBehavior="never"
        automaticallyAdjustContentInsets={false}
        dataDetectorTypes="none"
        textInteractionEnabled={false}
        webviewDebuggingEnabled={__DEV__}
        {...(p.frameScript
          ? p.frameScriptAtStart
            ? { injectedJavaScriptBeforeContentLoaded: p.frameScript, injectedJavaScriptBeforeContentLoadedForMainFrameOnly: false }
            : { injectedJavaScript: p.frameScript, injectedJavaScriptForMainFrameOnly: false }
          : null)}
        {...(p.startScript && !p.frameScriptAtStart
          ? { injectedJavaScriptBeforeContentLoaded: p.startScript, injectedJavaScriptBeforeContentLoadedForMainFrameOnly: false }
          : null)}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
      />
    </View>
  );
}

const styles = themedStyles(() => ({
  frame: { backgroundColor: color.nuit, overflow: "hidden", borderRadius: radius.piece, borderCurve: "continuous" },
  web: { flex: 1, backgroundColor: color.nuit },
}));
