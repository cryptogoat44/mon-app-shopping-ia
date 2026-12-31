import Constants from "expo-constants";
import { currentAppBuild } from "@/lib/app-update";
import { lastShownError, recentScreens } from "@/lib/contact-trail";
import { deviceLabel } from "@/lib/device-label";
import type { SupportContext } from "@/lib/support";

/** Ce qui aide à comprendre un message, par e-mail (components/contact-entry.tsx) ou dans l'app (« Nous écrire ») : montré
 * au membre, qui peut le retirer. */
export function contactContext(): SupportContext {
  return { version: Constants.expoConfig?.version ?? null, build: currentAppBuild(), device: deviceLabel(), screens: recentScreens(), error: lastShownError() };
}
