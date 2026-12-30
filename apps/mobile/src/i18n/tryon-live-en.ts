// English texts of the try-on « Video » and « Mirror » modes: same keys as tryon-live-fr.ts, checked by
// tests/tryon-live-catalog.test.ts. The consent texts share one version with the French ones.
import { APP_NAME_DISPLAY as BRAND } from "../constants/brand";
import type { TryonLiveCatalog } from "./tryon-live-fr";
import { tryonMirrorEn } from "./tryon-mirror-en";
import { tryonVideoEn } from "./tryon-video-en";

export const tryonLiveEn: TryonLiveCatalog = {
  modes: {
    label: "Way to try on",
    photo: "Photo",
    video: "Video",
    miroir: "Mirror",
  },
  intro: {
    video: {
      title: "Film yourself, the piece follows you",
      body: "5 seconds to get into place, then 10 seconds of filming. Turn any way you like.",
    },
    miroir: {
      title: "Your iPhone becomes a mirror",
      body: "Get up to 5 pieces ready, then switch from one to the next. Turn it off whenever you want.",
    },
    sentTo: `Your image is sent to Decart, in the United States, for the length of the try-on. ${BRAND} records nothing.`,
  },
  consent: {
    title: "Before you film yourself",
    body: "Your image is sent to Decart, in the United States, which places the piece on you for the length of the try-on: the video you film, or the camera image while the mirror is on.",
    promise: `${BRAND} keeps no image, and never takes any sound. The result gives an idea of the piece on you, not of the size to choose.`,
    choice: "Only film yourself: by accepting, you confirm that this person is you. You can withdraw your consent at any time in Settings.",
    sentTitle: "What is sent",
    sentVideo: "For the video: your 10-second clip and the image of the piece. Our server removes the location, date, device and sound from the clip, sends it to Decart, then erases it right away.",
    sentMirror: "For the mirror: the camera image goes straight from your iPhone to Decart, with the image of the piece. Decart then sees your IP address, like any service your iPhone connects to.",
    sentNever: "Neither your name nor your email address is sent.",
    keptTitle: "For how long",
    kept: `${BRAND} keeps neither what you film, nor the video created, nor the mirror image. The video you filmed is erased from your iPhone when you leave the result, or when you give up. Only what you save yourself goes to your Photos.`,
    usage: `For 12 months, ${BRAND} only keeps usage information, without any image: the date of each try-on, the piece tried on, its length and its outcome.`,
    withdraw: "You can withdraw your consent at any time in Settings, under “Virtual try-on”.",
    rulesTitle: "Rules of use",
    rules: [
      "Only film yourself: never another person, nor a minor.",
      "Swimwear and lingerie can't be tried on.",
      "Never present the result as a real video or a real photo.",
      "If these rules are broken, your account may be suspended, then closed.",
    ],
  },
  invite: {
    video: "Included in the Video plan.",
    miroir: "Included in the Mirror plan.",
    see: "See the plans",
  },
  none: {
    videosOn: (limit: number, day: string) => `Your ${limit} videos come back on ${day}.`,
    videos: "You've used all your videos.",
    timeOn: (limit: string, day: string) => `Your ${limit} of mirror time come back on ${day}.`,
    time: "You've used all your mirror time.",
  },
  left: {
    videos: (count: number) => `${count} left`,
    time: (time: string, _seconds: number) => `${time} left`,
    videosOf: (count: number, limit: number) => `${count} of ${limit} videos`,
    timeOf: (time: string, limit: string) => `${time} of ${limit}`,
    spoken: (minutes: number, seconds: number) =>
      [minutes > 0 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : "", seconds > 0 || !(minutes > 0) ? `${seconds} second${seconds === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and "),
  },
  save: {
    video: "Video saved to Photos",
    photo: "Photo saved to Photos",
    deniedTitle: "No access to Photos",
    deniedBody: `To save, allow ${BRAND} to add photos in the iPhone settings.`,
    openSettings: "Open settings",
    failed: "Saving didn't work. Check the free space on your iPhone, then try again.",
  },
  camera: {
    deniedTitle: "No access to the camera",
    deniedBody: `To film yourself, allow ${BRAND} to use the camera in the iPhone settings.`,
    openSettings: "Open settings",
  },
  errors: {
    tryon_not_found: "This try-on can't be found. Please start again.",
    tryon_not_included: "This try-on isn't included in your plan.",
    tryon_video_invalid: "This video couldn't be read. Please film yourself again.",
    tryon_video_duration: "This video is too short or too long. Film yourself again, 10 seconds at most.",
    tryon_video_failed: "The video couldn't be created. This try-on wasn't counted.",
    tryon_live_ended: "The mirror has turned off. Turn it back on to continue.",
    tryon_live_unreported: "The mirror failed to start several times in a row. Try again tomorrow.",
    tryon_moderation_blocked: "Swimwear and lingerie can't be tried on. Choose another piece.",
    tryon_provider_unavailable: "The try-on service isn't responding right now. Try again later: this try-on wasn't counted.",
  },
  videoErrors: {
    tooLarge: "This video is too large (25 MB maximum). Please film yourself again.",
    attest: "Confirm that this video is of you.",
    unreadable: "Your video or the image of the piece couldn't be used. Film yourself again, or choose another piece.",
    noAnswer: "The server didn't respond in time. This try-on may still be counted: check what you have left before starting again.",
    generic: "The video didn't work. Please try again.",
  },
  mirrorErrors: {
    attest: "Confirm that it's really you in front of the camera.",
    unreadable: "The image of this piece couldn't be read. Choose another one.",
    noAnswer: "The mirror isn't responding. Check your internet connection, then try again.",
    generic: "The mirror couldn't turn on. Please try again.",
  },
  failed: {
    video: "The video didn't work",
    miroir: "The mirror stopped",
    retry: "Try again",
    restart: "Start again",
  },
  settings: {
    title: "Video and mirror",
    detail: "Your image goes to Decart",
    switchLabel: "Video and mirror: send my image to Decart",
  },
  video: tryonVideoEn,
  mirror: tryonMirrorEn,
};
