// Plans and subscription: same rules as formules-fr.ts, which remains the reference (TypeScript refuses a missing or extra key).
// No number and no price here: the server gives the numbers, the App Store the prices.
import { APP_NAME_DISPLAY as BRAND } from "../constants/brand";
import type { FormulesCatalog } from "./formules-fr";

const count = (n: number) => n.toLocaleString("en-US");
const times = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;
const searches = (n: number) => times(n, "search", "searches");
const photos = (n: number) => times(n, "photo try-on", "photo try-ons");
const videos = (n: number) => times(n, "video", "videos");

const nextPlan = (now: string, day: string, next: string) => `Your ${now} plan runs until ${day}, then the ${next} plan starts.`;

export const formulesEn: FormulesCatalog = {
  names: { video: "Video", miroir: "Mirror" },
  fullNames: { gratuit: "Free plan", video: "Video plan", miroir: "Mirror plan" },
  offers: {
    title: "Try it on before you buy",
    close: "Close",
    restore: "Restore",
    restoreLabel: "Restore my purchases",
    choice: "Choose a plan",
    perMonth: "/ month",
    priceSpoken: (price: string) => `${price} per month`,
    videosOfYou: (n: number) => `${videos(n)} of you with the piece`,
    photos,
    live: (n: number) => `${times(n, "minute", "minutes")} of live mirror`,
    videosAndPhotos: (videoCount: number, photoCount: number) => `${videos(videoCount)}, ${photos(photoCount)}`,
    searches: (n: number) => `${searches(n)} per month`,
    searchesStop: (n: number) => `At ${searches(n)}, searching stops until your plan renews. Hourly or daily limits, and caps shared by all members, can stop it sooner.`,
    searchesMore: (n: number) => `If you turn on rewards, a purchase reported by a partner shop adds ${count(n)} more, valid until your plan renews.`,
    mirrorSession: (time: string) => `Mirror: a session lasts ${time} at most.`,
    mirrorCount: "Mirror time is counted by the second, even if the session stops because of a failure. If the end of a session isn't reported to us, from the fourth time in the month, it is counted as if it had run to the end.",
    current: "Your plan",
    freeNow: (searchCount: number, photoCount: number, day: string) => `Your free plan: ${searches(searchCount)} and ${photos(photoCount)}, until ${day}.`,
    subscribe: (price: string) => `Subscribe · ${price}`,
    subscribeSpoken: (name: string, price: string) => `Subscribe to the ${name} plan, ${price} per month`,
    terms: (price: string) => `${price} per month, charged to your Apple account. The subscription renews every month unless you cancel at least 24 hours before it ends, in your App Store account settings.`,
    conditions: "Terms",
    privacy: "Privacy",
    pricesFailed: "The App Store prices couldn't be loaded.",
    retry: "Try again",
    unavailable: "Plans aren't available right now.",
  },
  age: {
    body: (age: number) => `Subscriptions are for people aged ${age} and over.`,
    note: "Your date isn't kept.",
    submit: "Continue",
  },
  outcome: {
    active: (name: string) => `Your ${name} plan is open.`,
    later: (now: string, day: string, next: string) => `Got it. ${nextPlan(now, day, next)}`,
    ended: "This subscription has ended.",
    approval: "Request sent. Your plan will open once the purchase is approved.",
    kept: "Your purchase went through, but it isn't recorded yet. Your plan will open by itself, with nothing more to pay.",
    otherMember: `This subscription is already linked to another ${BRAND} account. Sign in with that account.`,
    otherApple: "You already have a subscription, paid with another Apple account. To avoid paying twice, change plans with that account.",
    unverified: "Your purchase went through, but we couldn't verify it. Apple keeps it on record. Tap “Restore my purchases” later, or write to us.",
    nothing: "No subscription to restore with this Apple account.",
    blocked: "Purchases are blocked on this iPhone. Check Screen Time in its settings.",
    failed: "The purchase didn't go through. Try again.",
    restoreFailed: "Your purchases couldn't be found. Try again.",
  },
  mine: {
    free: "My plan",
    subscribed: "My subscription",
    resets: (day: string) => `The counters start again on ${day}.`,
    renews: (day: string) => `Renews on ${day}. The counters start again that day.`,
    ends: (day: string) => `It ends on ${day}. You'll then be back on the free plan.`,
    nextPlan,
    drops: (day: string, list: string) => `From ${day}, your plan will include each month: ${list}. Nothing changes before then, and you can cancel until that day.`,
    instead: {
      searches: (to: number, from: number) => `${searches(to)} instead of ${count(from)}`,
      photos: (to: number, from: number) => `${photos(to)} instead of ${count(from)}`,
      videos: (to: number, from: number) => `${videos(to)} instead of ${count(from)}`,
      live: (to: number, from: number) => `${times(to, "minute", "minutes")} of mirror instead of ${count(from)}`,
    },
    left: "What you have left",
    searches: "Searches",
    photos: "Photo try-ons",
    videos: "Videos",
    live: "Mirror",
    monthly: (n: string) => `${n} per month`,
    of: (left: string, limit: string) => `${left} of ${limit}`,
    liveSpoken: (minutes: number, seconds: number) => [minutes > 0 ? times(minutes, "minute", "minutes") : null, seconds > 0 || minutes === 0 ? times(seconds, "second", "seconds") : null].filter(Boolean).join(" "),
    bonus: (searchCount: number, photoCount: number) =>
      `Each purchase reported by a partner shop adds ${[searchCount > 0 ? searches(searchCount) : null, photoCount > 0 ? photos(photoCount) : null].filter(Boolean).join(" and ")}.`,
    see: "See the plans",
    change: "Change plan",
    manage: "Manage or cancel",
    manageHint: "Opens your Apple account subscriptions",
    cancelContract: "Cancel your contract",
    withdraw: "Withdraw from the contract (14 days)",
    withdrawHint: "Opens Apple's page to request a refund",
    withdrawNote: "For a first subscription, you can also ask Apple to cancel it within 14 days of your receipt.",
    kept: "A purchase is waiting to be recorded. Your plan will open by itself, with nothing more to pay.",
    unread: "Couldn't load your plan.",
    deletion: "A subscription taken with Apple keeps running after your account is deleted. Cancel it first.",
  },
};
