// Terms of use — English version (lot 3). A TRANSLATION of the French draft
// (conditions.ts), itself a draft: both must be reviewed by a legal
// professional. Same publisher variables, same version number
// (LEGAL_DOCUMENT_VERSIONS): any change to one text must be made to the other.
// Build 7 (2026-12-05, "legal texts of build 7" lot), WITHOUT changing
// LEGAL_DOCUMENT_VERSIONS: TikTok or Instagram videos and photos shown and
// kept on the phone ("My videos and photos") belong to their authors and only serve to
// look for a piece ("Intellectual property").
// Build 9 (2026-12-09, "legal texts of build 9" lot), WITHOUT changing
// LEGAL_DOCUMENT_VERSIONS: posts are shown in the platform's official player, nothing is
// downloaded any more; only the copy of the spotted moment stays on the phone for up to
// 30 days ("Intellectual property").
// Build 10 (2026-12-14), still WITHOUT changing LEGAL_DOCUMENT_VERSIONS: "My videos" becomes "My videos and
// photos" (founder's agreement of 14 December); only the name changes.
// 30 December 2026 ("plans" lot), still WITHOUT changing LEGAL_DOCUMENT_VERSIONS: search limits without a number (they are set on
// the server, and the app tells them), each account's own month, and "Paid plans" (written "may": true while none is on sale).
// 30 December 2026 (legal review, "results" lot), still WITHOUT changing LEGAL_DOCUMENT_VERSIONS: "How results are ranked"
// (closest first, price and stock make no difference), the same rule as "How we rank results" in the app.
// 30 December 2026, lawyer's opinion (points 4 and 27), still WITHOUT changing LEGAL_DOCUMENT_VERSIONS: same facts as the
// French text (reports, removals, suspensions, and where a plan's searches stop).
// 1 January 2027 (founder's request), still WITHOUT changing LEGAL_DOCUMENT_VERSIONS: "What you allow", same facts as the French text,
// and the age confirmed by creating the account, with no box to tick.
import { APP_NAME_DISPLAY as BRAND, BRAND_EMAILS } from "../constants/brand";
import { HOSTS_EN, PUBLISHER_EN } from "./publisher";
import type { LegalDocument } from "./types";

export const termsOfUseEn: LegalDocument = {
  type: "terms",
  title: "Terms of use",
  sections: [
    {
      title: `Who publishes ${BRAND}`,
      blocks: [
        `${BRAND} is published by ${PUBLISHER_EN.name}, ${PUBLISHER_EN.status}, ${PUBLISHER_EN.address}.`,
        `Publication director: ${PUBLISHER_EN.name}.`,
        `Contact: ${PUBLISHER_EN.email} — telephone: ${PUBLISHER_EN.phone}.`,
        `To write to us: a question, ${BRAND_EMAILS.contact}; a problem in the app, an account or a subscription, ${BRAND_EMAILS.support}; your data, ${BRAND_EMAILS.privacy}; reporting content or asking for a removal, ${BRAND_EMAILS.report}; copyright and authorities, ${BRAND_EMAILS.legal}.`,
        `Server and website hosting: ${HOSTS_EN.render}.`,
        `Data and photo hosting: ${HOSTS_EN.supabase}; data stored in Ireland.`,
      ],
    },
    {
      title: "Purpose",
      blocks: [
        `These terms govern your use of ${BRAND}, in the app and on the website. By creating your account, you accept them, together with the privacy policy.`,
      ],
    },
    {
      title: "Your account",
      blocks: [
        [
          "You must be at least 15 years old to create an account. In the United States, you must be at least 18. You confirm this by creating your account. In US states where the law requires it, the iPhone app also takes into account the age range shared by your Apple Account.",
          "The information you provide must be accurate. Your password is personal: keep it confidential.",
          "You can delete your account at any time: Settings → Delete my account. Deletion is immediate and permanent.",
          "An account with no sign-in for 3 years is deleted, after a warning email.",
        ],
      ],
    },
    {
      title: "What you allow",
      blocks: [
        "By creating your account, you allow the following, once and for all:",
        [
          "Your search images: to find a piece, the image you submit, or the part you circle, is passed on to our search provider, SerpApi, then to Google.",
          "Your words and the titles found: the words you add to a search may be passed on to the same providers. The titles and site names of the first results may be read by Anthropic's AI, to look for the same piece at other shops; no image is sent to it for this.",
          "TikTok and Instagram links: the post is shown in the platform's official player, which loads it itself from TikTok or from Meta. Your first tap on the play button counts as your consent.",
          "Your search photos: you confirm that you have the right to use them to look for a piece.",
        ],
        "A few choices are asked separately, when they are needed, because the law or Apple requires it: usage statistics, opening an affiliate link with a reference tied to your account, and access on your iPhone (photos, camera, notifications). You can refuse each of them, and change your mind in Settings.",
        "The details of what is passed on, to whom and why, are in the privacy policy.",
      ],
    },
    {
      title: `What ${BRAND} does`,
      blocks: [
        `From an image or a link you submit, ${BRAND} suggests fashion pieces that resemble it. These suggestions come from an automated visual search: they may be inaccurate or incomplete, and a suggested piece is not necessarily the one in the image.`,
        "Prices, availability and details shown come from retailers and may have changed: only the information on the retailer's website is authoritative.",
        `How results are ranked: by default (“Relevance”), suggestions go from the closest to the least close to your search, in the order given by Google's visual search for your image. Their price and stock do not change this order. Beyond the first thirty, only offers with a price may be added, at the end. If you wrote words, the suggestions that match them come first. A page ${BRAND} has recognized as a list, or as a link that does not lead to the piece, comes after the others. ${BRAND} leaves out pages where you cannot buy, and wholesale or trade-only sites; its list is not complete. You can also choose a price sort or filters, for the search on screen only. A commission changes neither the pieces suggested nor their order.`,
        `To limit dubious shops, ${BRAND} may not show some offers, and labels official brand stores, well-known shops and unusually low prices; in “This piece at other shops”, offers whose title names the same brand and model come first; when equally close, the official store of the piece's brand comes first only when ${BRAND} could confirm it is the store of this piece's brand, which is not always the case, even when it carries the label; other official brand stores and well-known shops move up a little, and offers with an unusually low price or a dubious address come last. In the “Relevance” order, when ${BRAND} could confirm that an offer comes from the official store of the piece's brand and that its title names the same brand and model, it may also be shown first, in large view or, otherwise, at the top of its list, whether it comes from the visual search or from “This piece at other shops”: the same rule applies to every brand, and no brand or shop pays ${BRAND} for it. This is not always possible: the brand is read automatically from the titles of the results, the list of official stores kept by ${BRAND} is not complete, and ${BRAND} does not look for the brand's store when it is not in the results. A suggestion that matches the words you wrote comes before it, an offer listed as sold out is not shown in large view for this reason, and if you have already tapped a suggestion or a button of the large card, the large card no longer changes by itself. In the price sorts, it is ranked like the other offers. This is not a guarantee: always check the shop before you pay.`,
        `At the top of the results, a sentence may say whether the same piece seems to have been found at several shops (“Piece identified”), probably found (“Piece probably found”), or whether the suggestions are only pieces that look alike. It is indicative only: it is based solely on the titles of the offers in “This piece at other shops” (for “Piece identified”, at least two different well-known shops or official brand stores, excluding marketplaces and resale sites, naming the same brand and the same model), guarantees neither that the piece is the right one, nor that it is an original, nor its condition, and does not change the order of the suggestions.`,
        `${BRAND} does not sell any piece. If you buy a piece, you do so directly from the retailer, under its own terms; ${BRAND} is not a party to that purchase.`,
        "The number of identifications may be limited over time, to keep the service available to everyone.",
        "Search limits: a free account can run a limited number of searches per month and per day. These numbers may change. Unused searches are not carried over. A search is a photo, a video frame or a link you send, however many retailers are queried afterwards; a search served from our memory of recent searches, or one that fails for a technical reason, is not counted. When the whole service is under heavy demand, searches may also be paused for a while. When you have only a few left, the app tells you before you search; when they are used up, it tells you when they come back.",
        "The “For you” feed shows public posts from the last 14 days from accounts you do not follow, ranked by date and by number of likes and comments. The ranking is the same for all members and uses no profile of your interests. Accounts to discover are first accounts followed by the people you follow, then the most active public accounts. The “Following” feed stays sorted by date. You can refuse to have your account and your posts suggested (setting “Suggest my account to other members”).",
      ],
    },
    {
      title: "Paid plans",
      blocks: [
        "The iPhone app may offer paid plans. What each one includes and its price, set in the App Store, are shown before you buy. You never have to take one: without it, your account stays free. Plans are for people aged 18 and over, in every country: your date of birth is requested before the first purchase.",
        `A plan is a one-month subscription, taken out with Apple and paid with your Apple account. It renews every month, unless you cancel it at least 24 hours before it ends, in your App Store account settings. Once cancelled, it stays open until the end of the paid month. Deleting the app or your ${BRAND} account does not cancel it. In France, Apple Distribution International Ltd. takes the payment, and the price shown includes VAT. In the European Union, for a first subscription, you can also ask Apple to cancel within 14 days of your receipt: “Withdraw from the contract (14 days)”, in the app, opens Apple's page. [To be verified: reminder before each renewal.]`,
        "What a plan includes starts again at each renewal; what is not used is not carried over. A plan includes a number of searches per month, shown in the app before you buy. If you turn on rewards, a purchase reported by a partner shop adds the number announced in the app, valid until the renewal. Once these searches are used, searching stops until the renewal. Hourly or daily limits, and caps shared by all members, can stop it sooner.",
        "Refunds are requested from Apple. A refunded subscription no longer opens its plan. [To be verified: legal guarantees of conformity for a digital service.]",
      ],
    },
    {
      title: "Links to retailers",
      blocks: [
        `Links marked “We may earn a commission if you buy” (affiliate links), and the one that opens when you tap “Accept and open”, may earn ${BRAND} a commission when you make a purchase, at no extra cost to you. Any other link earns ${BRAND} nothing. A commission changes neither the pieces suggested nor their order.`,
        `For a piece that seems to come from a luxury house, ${BRAND} may offer “Pre-owned luxury”: links that open, in your browser, the search page of resale sites, already filled in with words taken from the title of an offer found. The list of these sites is ${BRAND}'s choice; they are listed in alphabetical order and, as of this version, none of them pays ${BRAND}. ${BRAND} doesn't see the pieces offered on these sites, their prices or their condition: the resale site presents them and answers for them, under its own terms.`,
        "A look page shows prices and stock seen in the shops on the day of the search; they may have changed. Look pages can be reported and stopped by the moderation team.",
      ],
    },
    {
      title: "Your content",
      blocks: [
        `You remain the owner of the photos, texts and comments you publish. So that ${BRAND} can host them and show them to the people you have chosen, you grant the publisher, free of charge and worldwide, the right to store, reproduce (including in reduced size) and display them within ${BRAND}, according to the visibility you have chosen. This right ends when you delete the content or your account.`,
        "You guarantee that you hold the necessary rights to what you publish, in particular the consent of any recognizable person in your photos.",
      ],
    },
    {
      title: "Rules of conduct",
      blocks: [
        "You may not publish or send:",
        [
          "illegal, hateful, violent, discriminatory or sexual content;",
          "harassment, threats or insults;",
          "photos of a person without their consent, or personal information about others;",
          "content that infringes the rights of others (copyright, trademarks, image rights);",
          "spam, scams or unsolicited advertising.",
        ],
        "These rules also apply to the link you display on your profile, as they do to your bio.",
        `You may also not use ${BRAND} in an automated way (bots, mass data collection) or attempt to circumvent its protections.`,
      ],
    },
    {
      title: "Reporting, blocking, moderation",
      blocks: [
        "You can report a post, a comment, an account, a piece you received, a message or a collection shown by a friend, from its menu, and a look page by email. The app confirms that your report was sent, then tells you when it has been handled.",
        "You can also block an account: it no longer sees your posts or your profile, and you no longer see theirs.",
        "The publisher reviews reports and may remove content that breaches these terms or the law, and suspend or delete the account concerned. Content reported by several people may be hidden automatically, pending this review. [To be completed: processing times.]",
        `When a post, a comment, a message, a piece you sent, a collection, an image, a bio or a profile photo is hidden or removed, or an account is suspended, the person concerned is told in the app, with the reason, never with the name of whoever reported it. To contest a decision, write to us: ${BRAND_EMAILS.report}.`,
      ],
    },
    {
      title: "Intellectual property",
      blocks: [
        `The ${BRAND} name, the app, its design and its texts belong to the publisher. Images and names of suggested pieces belong to their owners (brands, retailers); they are displayed from their own websites.`,
        `The TikTok or Instagram videos and photos that the iPhone app shows in the platform's official player, and the copy of the spotted moment that the app keeps on your phone for up to 30 days (“My videos and photos”), belong to their authors. They only serve to let you look for a piece, for you alone: ${BRAND} does not download them and offers no way to save them to your photos, send them or publish them, and the name of the account that published them, when known, and a link to open them on the platform stay displayed while you watch the post.`,
      ],
    },
    {
      title: "Availability and liability",
      blocks: [
        `The publisher strives to keep ${BRAND} available and reliable, but the service may be interrupted, in particular for maintenance, and may change. [To be verified: liability clauses, to be reviewed by a legal professional.]`,
        "The publisher is not responsible for retailers' websites or for the purchases you make there.",
      ],
    },
    {
      title: "Suspension of your account",
      blocks: [
        `In the event of a serious or repeated breach of these terms, the publisher may suspend or delete your account. You are told of a suspension in the app, with its reason. You can still download your data and delete your account. To contest it, write to us: ${BRAND_EMAILS.report}.`,
      ],
    },
    {
      title: "Changes",
      blocks: [
        "These terms may change. Each version is dated; the app records the version you accepted and tells you, in Settings, when a new version is in force.",
      ],
    },
    {
      title: "Governing law and disputes",
      blocks: [
        `These terms are governed by French law. In the event of a dispute, please contact us first: ${PUBLISHER_EN.email}. If you are a consumer, you can go to the court of the place where you lived when you accepted these terms, or when the problem arose, or to another court designated by law. [To be completed: consumer mediator.]`,
      ],
    },
  ],
};
