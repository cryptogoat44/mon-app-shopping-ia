// Site : un navigateur n'a pas accès à la galerie du téléphone — une capture se choisit avec « Photo » (ou se glisse
// sur la page), et la question n'est jamais posée. Version app iPhone : latest-screenshots.ts.
import type { GalleryAccess } from "./latest-video-state";
import type { LatestScreenshotsState, ScreenshotsChoice } from "./latest-screenshots-state";

export type { LatestScreenshot } from "./latest-screenshots-state";

export async function latestScreenshotsSettings(): Promise<{ choice: ScreenshotsChoice | null; access: GalleryAccess }> {
  return { choice: null, access: "denied" };
}

export async function loadLatestScreenshots(): Promise<LatestScreenshotsState> {
  return { kind: "off" };
}

export function saveScreenshotsChoice(): Promise<void> {
  return Promise.reject(new Error("latest_screenshots_unavailable"));
}

export function hideScreenshot(): Promise<void> {
  return Promise.reject(new Error("latest_screenshots_unavailable"));
}

export function showHiddenScreenshots(): Promise<void> {
  return Promise.reject(new Error("latest_screenshots_unavailable"));
}

export function screenshotFileUri(): Promise<string> {
  return Promise.reject(new Error("latest_screenshots_unavailable"));
}
