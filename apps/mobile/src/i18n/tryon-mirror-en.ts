// English texts of the « Mirror » mode: same keys as tryon-mirror-fr.ts.
import type { Widen } from "./types";
import type { tryonMirrorFr } from "./tryon-mirror-fr";

export const tryonMirrorEn: Widen<typeof tryonMirrorFr> = {
  acceptAndTurnOn: "Accept and turn on",
  turnOn: "Turn on the mirror",
  turnOnAgain: "Turn on again",
  turnOnAgainLabel: "Turn the mirror on again",
  modified: "AI-modified image",
  tray: {
    count: (count, max) => `${count} item${count > 1 ? "s" : ""} of ${max}`,
    label: "Items in your fitting room",
    add: "Add an item",
    title: "In your fitting room",
    body: (max) => `Tap an item to add or remove it. ${max} at most.`,
    results: "From this search",
    wishes: "From your Wishlist",
    empty: "Save items to your Wishlist: you can then try them on here, one after the other.",
    failed: "Your Wishlist could not be loaded.",
    full: (max) => `${max} items at most. Remove one first.`,
    last: "Your fitting room needs at least one item.",
    done: "Ready",
  },
  countdown: {
    advice: "Set your iPhone down and step back",
    spoken: "The mirror turns on in 5 seconds. Set your iPhone down and step back.",
  },
  live: {
    lighting: "Turning the mirror on…",
    on: "The mirror is on.",
    turnOff: "Turn off",
    soon: (time) => `The mirror turns off in ${time}`,
    you: "You, in the mirror",
    wear: "Try this item on",
    changing: "Changing the item…",
    takePicture: "Take a photo",
    kept: "Photo kept",
    full: (max) => `You already have ${max} photos. Turn the mirror off to choose.`,
    failed: "The photo could not be taken. Try again.",
  },
  ended: {
    title: "The mirror turned off",
    time: (time) => `It stayed on for ${time}. You can turn it on again.`,
    away: "It turns off as soon as you leave the app. You can turn it on again.",
    lost: "The connection dropped. Check your network, then turn it on again.",
  },
  dark: {
    title: "The mirror did not turn on",
    link: "The connection failed. Check your network, then try again.",
    camera: "The camera is not responding. Close the other apps using it, then try again.",
  },
  done: {
    which: "Which one are you keeping?",
    modified: "AI-modified images",
    used: (time) => `${time} used`,
    see: "See my photos",
    picture: (name, index, count) => `Photo ${index} of ${count}. ${name}. AI-modified image.`,
    choose: "Choose this photo",
    removeTitle: "Delete this photo?",
  },
  leave: {
    title: "Leave your photos?",
    body: "They are not saved anywhere: save the ones you want first.",
    confirm: "Leave",
  },
};
