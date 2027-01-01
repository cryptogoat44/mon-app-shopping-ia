import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCEPTED_CONSENT_VERSIONS, CONSENT_VERSIONS, LEGAL_DOCUMENT_VERSIONS, VIDEO_LINK_CONSENT_VERSIONS } from "@monapp/shared-types";
import { consentFor, memberSections, memberText, parseLegalVersion, pendingConsents, splitPlaceholders } from "../src/lib/legal";
import { termsOfUse } from "../src/legal/conditions";
import { termsOfUseEn } from "../src/legal/conditions.en";
import { buildPrivacyPolicy, privacyPolicy } from "../src/legal/confidentialite";
import { buildPrivacyPolicyEn, privacyPolicyEn } from "../src/legal/confidentialite.en";
import { PLACEHOLDER_PATTERN, type LegalDocument, type PrivacyExtra } from "../src/legal/types";
import { NO_PRIVACY_EXTRA, privacyExtraEn, privacyExtraFr } from "../src/legal-extra/confidentialite-extra";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";
import { BRAND_EMAILS } from "../src/constants/brand";
import { PUBLISHER, readPublisher } from "../src/legal/publisher";

describe("documents juridiques", () => {
  it("lit la version d'un projet", () => {
    expect(parseLegalVersion("projet-2026-09-25")).toEqual({ isDraft: true, day: "2026-09-25" });
    expect(parseLegalVersion("2027-01-10")).toEqual({ isDraft: false, day: "2027-01-10" });
  });

  it("isole les champs à compléter, à décider ou à vérifier", () => {
    expect(splitPlaceholders("Édité par [À compléter : nom]. Âge : [À décider : 15 ans].")).toEqual([
      { text: "Édité par ", placeholder: false },
      { text: "[À compléter : nom]", placeholder: true },
      { text: ". Âge : ", placeholder: false },
      { text: "[À décider : 15 ans]", placeholder: true },
      { text: ".", placeholder: false },
    ]);
    expect(splitPlaceholders("Aucun champ.")).toEqual([{ text: "Aucun champ.", placeholder: false }]);
  });

  it("retrouve le statut d'un document", () => {
    const statuses = [{ type: "terms" as const, grantedAt: "2026-09-25T10:00:00Z", decidedAt: "2026-09-25T10:00:00Z", version: "v", isCurrent: false }];
    expect(consentFor(statuses, "terms")?.version).toBe("v");
    expect(consentFor(statuses, "privacy_policy")).toBeNull();
  });

  it("les conditions se confirment avec la déclaration d'âge", () => {
    const status = (type: "terms" | "privacy_policy" | "age_declaration", isCurrent: boolean) => ({
      type,
      grantedAt: "2026-09-25T10:00:00Z",
      decidedAt: "2026-09-25T10:00:00Z",
      version: "v",
      isCurrent,
    });
    expect(pendingConsents([], "terms")).toEqual(["terms", "age_declaration"]);
    expect(pendingConsents([status("terms", true)], "terms")).toEqual(["age_declaration"]);
    expect(pendingConsents([status("terms", true), status("age_declaration", true)], "terms")).toEqual([]);
    expect(pendingConsents([status("terms", false), status("age_declaration", true)], "terms")).toEqual(["terms"]);
    // La politique de confidentialité ne demande pas l'âge.
    expect(pendingConsents([], "privacy_policy")).toEqual(["privacy_policy"]);
  });

  it("les deux documents sont des projets, datés, et correspondent aux versions en vigueur", () => {
    for (const doc of [termsOfUse, privacyPolicy]) {
      const version = parseLegalVersion(LEGAL_DOCUMENT_VERSIONS[doc.type]);
      expect(version.isDraft).toBe(true);
      expect(version.day).not.toBeNull();
      expect(doc.sections.length).toBeGreaterThan(5);
    }
  });

  it("identité de l'éditeur : « À compléter » si une variable manque ou est vide, jamais d'erreur", () => {
    expect(readPublisher({})).toEqual({
      name: "[À compléter : nom de l'éditeur]",
      status: "[À compléter : statut de l'éditeur]",
      address: "[À compléter : adresse postale]",
      email: "[À compléter : adresse e-mail de contact]",
      phone: "[À compléter : numéro de téléphone]",
    });
    const filled = readPublisher({ name: " Nom Exemple ", address: "   ", email: "contact@example.com" });
    expect(filled.name).toBe("Nom Exemple");
    expect(filled.address).toBe("[À compléter : adresse postale]");
    expect(filled.email).toBe("contact@example.com");
    expect(splitPlaceholders(`Adresse : ${readPublisher({}).address}.`)[1]).toEqual({ text: "[À compléter : adresse postale]", placeholder: true });
  });

  it("un membre ne lit jamais un crochet ni un « à compléter », quoi qu'il reste à remplir (30 décembre 2026)", () => {
    for (const doc of [termsOfUse, termsOfUseEn, privacyPolicy, privacyPolicyEn]) {
      const read = memberSections(doc.sections).flatMap((section) => section.blocks.flat());
      expect(read.length).toBeGreaterThan(30);
      for (const text of read) expect(text).not.toMatch(/\[|\uFFFC|compléter :|To be completed|^\s|\s$| {2}/);
    }
    // L'écran passe par là, et n'a aucun autre chemin vers les textes.
    const view = readFileSync(join(__dirname, "../src/components/legal-document-view.tsx"), "utf8");
    expect(view).toContain("const sections = memberSections(document.sections);");
    expect(view.match(/document\.sections/g)).toHaveLength(1);
  });

  it("la note s'en va seule, ou avec la phrase qui ne tenait que par elle ; le reste ne bouge pas", () => {
    const who = (values: Parameters<typeof readPublisher>[0]) => {
      const { name, status, address, email, phone } = readPublisher(values);
      return [`App est éditée par ${name}, ${status}, ${address}.`, `Directeur de la publication : ${name}.`, `Contact : ${email} — téléphone : ${phone}.`].map(memberText);
    };
    expect(who({})).toEqual(["", "", ""]);
    expect(who({ name: "Société Exemple", email: "contact@example.com" })).toEqual(["App est éditée par Société Exemple.", "Directeur de la publication : Société Exemple.", "Contact : contact@example.com."]);
    expect(who({ name: "Société Exemple", status: "SASU au capital de 1 000 €", address: "1 rue Exemple, Paris", email: "contact@example.com", phone: "+33 1 00 00 00 00" })).toEqual([
      "App est éditée par Société Exemple, SASU au capital de 1 000 €, 1 rue Exemple, Paris.",
      "Directeur de la publication : Société Exemple.",
      "Contact : contact@example.com — téléphone : +33 1 00 00 00 00.",
    ]);
    expect(memberText("Une règle. [À vérifier : base légale. Deux phrases.]")).toBe("Une règle.");
    expect(memberText("Une règle. [À vérifier : base] Une suite.")).toBe("Une règle. Une suite.");
    expect(memberText("Gardé 7 jours. Chez l'hébergeur : [À vérifier : durée].")).toBe("Gardé 7 jours.");
    const untouched = "« Que cherchez-vous ? » : rien n'est gardé.";
    expect(memberText(untouched)).toBe(untouched);
    expect(memberSections([{ title: "Vide", blocks: ["[À vérifier : tout]", ["[À compléter : rien]"]] }])).toEqual([]);
  });

  it("aucune coordonnée personnelle dans le code des documents (dépôt public)", () => {
    const dir = join(__dirname, "../src/legal");
    for (const file of readdirSync(dir)) {
      const source = readFileSync(join(dir, file), "utf8");
      expect(source, file).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
      expect(source, file).not.toMatch(/\b0[1-9](?:[ .]?\d{2}){4}\b/);
    }
  });

  it("reprend l'identité de l'éditeur d'une seule source, et vouvoie partout", () => {
    for (const doc of [termsOfUse, privacyPolicy]) {
      const text = doc.sections.flatMap((s) => [s.title, ...s.blocks.flat()]).join("\n");
      expect(text).toContain(PUBLISHER.name);
      // 31 décembre 2026 : une adresse par sujet ; chaque document donne la sienne (constants/brand.ts).
      expect(text).toContain(doc === privacyPolicy ? BRAND_EMAILS.privacy : PUBLISHER.email);
      expect(text).toContain(PUBLISHER.address);
      expect(text).not.toMatch(/SIRET\s*:?\s*\d/);
      // Limites de mot tenant compte des lettres accentuées (« incomplètes »).
      expect(text).not.toMatch(/(?<!\p{L})(tu|ton|ta|tes|toi|te)(?!\p{L})/iu);
    }
  });
});

// Lot politique exacte (2026-11-05) : la politique décrit la voie C
// interrupteurs allumés, avec les textes « Proposé » du document pour l'avocat
// (variante B pour SerpApi). Elle reste un projet, avec ses « [À vérifier] ».
describe("politique de confidentialité exacte pour la voie C", () => {
  const all = (doc: typeof privacyPolicy) => doc.sections.flatMap((s) => [s.title, ...s.blocks.flat()]).join("\n");
  // Par titre (lot politique du 2026-11-15) : de nouvelles sections ont décalé les rangs.
  const section = (doc: typeof privacyPolicy, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const frText = all(privacyPolicy);
  const enText = all(privacyPolicyEn);

  it("reste un projet daté, avec ses mentions à vérifier, en français comme en anglais", () => {
    expect(parseLegalVersion(LEGAL_DOCUMENT_VERSIONS.privacy_policy)).toEqual({ isDraft: true, day: "2026-11-05" });
    expect(frText.match(/\[À vérifier/g)!.length).toBeGreaterThanOrEqual(10);
    expect(enText.match(/\[To be verified/g)!.length).toBe(frText.match(/\[À vérifier/g)!.length);
    expect(frText).toContain("[À vérifier : exécution du contrat ou intérêt légitime.]");
    expect(enText).toContain("[To be verified: performance of the contract or legitimate interest.]");
    // Réglées le 31 décembre 2026, d'après les pages officielles : ce que garde chaque société, et ce qui encadre les transferts.
    for (const [text, expected] of [
      [frText, ["SerpApi les efface 31 jours après la recherche", "Les journaux techniques du serveur : 30 jours au plus chez notre hébergeur, Render.", "90 jours au plus chez Sentry. Les statistiques d'usage : un an au plus chez PostHog.", "Render, Sentry, PostHog et Expo participent au « Data Privacy Framework »", "Réseaux d'affiliation en service : aucun pour l'instant."]],
      [enText, ["SerpApi deletes them 31 days after the search", "The server's technical logs: 30 days at most at our hosting provider, Render.", "90 days at most at Sentry. Usage statistics: one year at most at PostHog.", "Render, Sentry, PostHog and Expo take part in the EU–US Data Privacy Framework", "Affiliate networks in use: none for now."]],
    ] as const) {
      for (const sentence of expected) expect(text).toContain(sentence);
    }
    // La quarantaine (migration 0069) garde une image retirée 30 jours : la politique doit le dire avant.
    expect(frText).toContain("Une image retirée par la modération, ou à la demande d'une personne : gardée 30 jours au plus");
    expect(enText).toContain("An image removed by moderation, or at someone's request: kept for 30 days at most");
  });

  it("les trois promesses devenues fausses ont disparu", () => {
    expect(frText).not.toContain("ne sont envoyés ni à SerpApi ni à Google");
    expect(enText).not.toContain("are sent neither to SerpApi nor to Google");
    expect(frText).not.toContain("Aucun texte, ni aucune autre donnée vous concernant");
    expect(enText).not.toContain("No text, nor any other data about you");
    expect(frText).not.toContain("uniquement si vous acceptez l'analyse automatique des vidéos");
    expect(enText).not.toContain("only if you accept automatic video analysis");
  });

  it("SerpApi : textes de recherche, pays et langue, cache ; aucun identifiant du compte (variante B)", () => {
    for (const [text, expected] of [
      [frText, ["la courte recherche écrite par l'IA (voir Anthropic ci-dessous)", "la précision écrite sous une photo, à la place de la courte recherche de l'IA ; il les transmet à Google Shopping", "la région de votre appareil (à défaut, les États-Unis)", "a déjà été analysée dans les 24 heures", "Aucun identifiant de votre compte ne leur est transmis."]],
      [enText, ["the short search written by the AI (see Anthropic below)", "the words naming the piece under a photo, instead of the AI's short search; it passes them to Google Shopping", "your device's region (or, failing that, the United States)", "already been analyzed within the last 24 hours", "No identifier of your account is passed to them."]],
    ] as const) {
      for (const sentence of expected) expect(text).toContain(sentence);
    }
    // La variante A (identifiant dans le lien de l'image) n'est pas retenue.
    expect(frText).not.toContain("Le lien temporaire de l'image contient");
    expect(enText).not.toContain("The image's temporary link contains");
  });

  it("Anthropic : trois usages depuis le lot 7B ; pour les boutiques, les titres sans consentement, jamais d'image, de prix ni de mots", () => {
    expect(frText).toContain("Anthropic (Anthropic, PBC, États-Unis) : son IA (Claude) sert à trois choses.");
    expect(enText).toContain("Anthropic (Anthropic, PBC, United States): its AI (Claude) is used for three things.");
    expect(frText).toContain("les titres et les noms de sites des 15 premiers résultats");
    expect(enText).toContain("the titles and site names of the first 15 results");
    expect(frText).toContain("Pour cette recherche dans d'autres boutiques, elle ne reçoit ni image, ni prix, ni vos mots, et cet envoi ne dépend ni de votre choix sur l'analyse des vidéos, ni de celui sur la précision de la pièce");
    expect(enText).toContain("For this search at other retailers, it receives no image, no price and none of your words, and this sending depends neither on your choice about video analysis nor on your choice about naming the piece");
    // Refusé : « ni image… ni vos mots » sans limite, faux depuis la précision de la pièce avec l'IA.
    expect(frText).not.toContain("Pour cela, elle ne reçoit ni image");
    expect(enText).not.toContain("For this, it receives no image");
  });

  it("bases, transferts, durées : la voie C figure dans chaque section concernée", () => {
    const [why, whyEn] = ["Pourquoi, et sur quelle base", "Why, and on what basis"] as const;
    const [transfers, transfersEn] = ["Transferts hors de l'Union européenne", "Transfers outside the European Union"] as const;
    const [howLong, howLongEn] = ["Combien de temps", "How long"] as const;
    expect(section(privacyPolicy, why)).toContain("Chercher avec vos mots, quand vous lancez « Que cherchez-vous ? »");
    expect(section(privacyPolicyEn, whyEn)).toContain("Searching with your words, when you start “What are you looking for?”");
    expect(section(privacyPolicy, transfers)).toContain("les titres et les noms de sites des premiers résultats, avec le pays et la langue de la recherche : envoyés à Anthropic");
    expect(section(privacyPolicyEn, transfersEn)).toContain("the titles and site names of the first results, with the country and language of the search: sent to Anthropic");
    expect(section(privacyPolicy, howLong)).toContain("Les réponses déjà obtenues (cache)");
    expect(section(privacyPolicyEn, howLongEn)).toContain("Answers already obtained (cache)");
    expect(section(privacyPolicy, howLong)).toContain("Les réponses du cache, qui ne sont reliées à aucun compte, ne sont pas concernées");
    expect(section(privacyPolicyEn, howLongEn)).toContain("Cached answers, which are linked to no account, are not affected");
    // Statistiques d'usage : jamais les mots tapés.
    expect(frText).toContain("Jamais votre nom, votre e-mail, les mots que vous tapez,");
    expect(enText).toContain("Never your name, email address, the words you type,");
  });

  it("textes de l'app : mots d'une photo (4.1), « Que cherchez-vous ? » (4.2, option A), recherche écrite par une IA (4.3)", () => {
    expect(fr.launch.photoWordsNote).toBe(
      "Vos mots servent seulement à trier les propositions : ils ne partent pas avec l'image vers la recherche. Ils ne sont envoyés à un moteur de recherche que si vous lancez vous-même une recherche avec vos mots."
    );
    expect(en.launch.photoWordsNote).toBe(
      "Your words are only used to sort the suggestions: they aren't sent with the image to the search. They only go to a search engine if you start a search with your words yourself."
    );
    expect(fr.result.textSearchNote).toBe(
      "Vos mots seront envoyés à Google Shopping par notre prestataire SerpApi, sans votre nom ni votre e-mail. Spotto ne les garde pas ; il garde les pièces trouvées avec votre recherche."
    );
    expect(en.result.textSearchNote).toBe(
      "Your words will be sent to Google Shopping through our provider SerpApi, without your name or email address. Spotto doesn't keep them; it keeps the pieces found with your search."
    );
    // Guillemets français dans le texte français (glossaire, 16 décembre 2026).
    expect(fr.result.complementQuery("baskets X-200")).toBe("Recherche écrite par une IA\u00a0: «\u00a0baskets X-200\u00a0»");
    expect(en.result.complementQuery("X-200 trainers")).toBe("Search written by an AI: “X-200 trainers”");
  });
});

// Lot politique du 2026-11-15 (branche lot-politique-confidentialite) :
// vidéos (mémoire collective, lien court, lecteurs, recherche d'image de
// l'iPhone, analyse automatique d'un lien par le service vidéo) et fonctions
// propres au site (src/legal-extra, version .web). Le texte change SANS
// nouvelle version (consigne du fondateur) : la version et les acceptations
// restent celles du 2026-11-05.
describe("politique de confidentialité : vidéos, lien analysé, fonctions du site (lot du 2026-11-15)", () => {
  const all = (doc: LegalDocument) => doc.sections.flatMap((s) => [s.title, ...s.blocks.flat()]).join("\n");
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const frText = all(privacyPolicy);
  const enText = all(privacyPolicyEn);
  const VIDEOS = "Vidéos de votre téléphone, de TikTok et d'Instagram";
  const VIDEOS_EN = "Videos from your phone, TikTok and Instagram";
  /** Mots de l'essayage : seulement dans ses ajouts (src/legal-extra), jamais dans le reste du texte. */
  const SITE_ONLY = /essayage|fashn|try-on|tryon/i;
  const FRENCH_MARKS = /[àâçéèêëîïôûùœ«»]|\b(vous|votre|le|la|les|des|une|pour|avec)\b/i;
  // 30 décembre 2026 : l'essayage est dans l'app iPhone aussi ; un seul texte, avec ses ajouts, pour l'app et le site.
  const baseFr = buildPrivacyPolicy(NO_PRIVACY_EXTRA);
  const baseEn = buildPrivacyPolicyEn(NO_PRIVACY_EXTRA);

  it("ni nouvelle version ni nouvelle acceptation : la politique reste le projet du 2026-11-05", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
    expect(ACCEPTED_CONSENT_VERSIONS.privacy_policy.at(-1)).toBe("projet-2026-11-05");
  });

  // Conception finale (revue du lot « vidéo auto ») : le consentement
  // « analyse_video_ia » est passé à une version qui couvre aussi les liens.
  // Build 9 : l'analyse d'un lien est retirée de l'app ; le texte d'accord et
  // sa version ne changent pas (un seul texte commun), la politique le dit.
  it("analyse d'un lien retirée (build 9) : le consentement garde sa version, la politique dit que l'app ne propose plus l'analyse d'un lien", () => {
    expect(ACCEPTED_CONSENT_VERSIONS.analyse_video_ia).toContain(CONSENT_VERSIONS.analyse_video_ia);
    // Refusé : la description de l'analyse d'un lien et de sa version du consentement.
    for (const gone of ["C'est le même consentement que pour une vidéo de votre téléphone, dans une nouvelle version de son texte", "pour un lien, l'app vous demande votre accord sur la nouvelle version avant la première analyse", "(le même consentement que pour une vidéo de votre téléphone)"]) expect(frText).not.toContain(gone);
    for (const gone of ["It is the same consent as for a video from your phone, in a new version of its text", "for a link, the app asks for your consent to the new version before the first analysis", "(the same consent as for a video from your phone)"]) expect(enText).not.toContain(gone);
    // Permis : le texte d'accord parle encore des liens ; la politique le dit, sans promettre l'analyse.
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).toContain("Le texte de cet accord parle aussi du lien d'une vidéo TikTok ou Instagram : l'app ne propose plus l'analyse d'un lien.");
    expect(section(privacyPolicyEn, "Why, and on what basis")).toContain("The text of this consent also mentions the link to a TikTok or Instagram video: the app no longer offers the analysis of a link.");
    expect(fr.videoAuto.consentBody.join(" ")).toContain("Lien TikTok ou Instagram");
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).toContain("votre consentement, demandé à la première utilisation et de nouveau quand son texte change, que vous pouvez retirer à tout moment (Réglages → Vos données)");
    expect(section(privacyPolicyEn, "Why, and on what basis")).toContain("your consent, asked the first time you use it and again when its text changes, which you can withdraw at any time (Settings → Your data)");
    // Chaque choix est enregistré avec la version du texte présenté (POST /api/consents).
    // 30 décembre 2026 : les liens affiliés (« affiliate_links ») et les pièces qui plaisent (« piece_trends ») s'y ajoutent.
    expect(section(privacyPolicy, "Les données que nous utilisons")).toContain("pour les statistiques d'usage, les pièces qui plaisent, l'analyse automatique des vidéos, la précision de la pièce avec l'IA et les liens affiliés, chacun avec sa date et la version du texte qui vous a été présenté.");
    expect(section(privacyPolicyEn, "The data we use")).toContain("for usage statistics, pieces people like, automatic video analysis, naming the piece with the AI and affiliate links, each with its date and the version of the text shown to you.");
    // Le code : l'app n'appelle plus l'analyse d'un lien.
    expect(readFileSync(join(__dirname, "../src/lib/api.ts"), "utf8").replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/video-links\/analyze/);
  });

  it("les phrases devenues fausses ont disparu : aperçu demandé à TikTok ou Meta, Pinterest, vidéo « qui reste sur l'appareil » sans nuance, vidéo d'un lien récupérée (build 9)", () => {
    for (const gone of ["l'aperçu public de la vidéo", "Pinterest", "Si vous importez une vidéo, elle reste sur votre appareil", "notre service vidéo récupère la vidéo le temps d'en extraire quelques images"]) expect(frText).not.toContain(gone);
    for (const gone of ["public preview of the video", "Pinterest", "If you import a video, it stays on your device", "our video service fetches the video just long enough to extract a few frames"]) expect(enText).not.toContain(gone);
    // La vidéo du téléphone reste sur l'appareil (inchangé) ; le lien s'ouvre dans le lecteur officiel, rien n'est téléchargé.
    expect(frText).toContain("Si vous importez une vidéo de votre téléphone, elle reste sur votre appareil");
    expect(frText).toContain("ni l'app ni nos serveurs ne téléchargent la vidéo ou les photos");
    expect(enText).toContain("If you import a video from your phone, it stays on your device");
    expect(enText).toContain("neither the app nor our servers download the video or photos");
  });

  it("une section « Vidéos » : téléphone, lien, lecteur officiel, limites de l'IA, recherche d'image, pièces déjà trouvées (build 9)", () => {
    const fr = section(privacyPolicy, VIDEOS);
    for (const sentence of [
      "la vidéo n'est jamais envoyée à nos serveurs ni conservée",
      "Pour un lien court TikTok, notre serveur demande seulement à TikTok vers quelle adresse il mène",
      "Le lien est gardé 10 minutes sur votre appareil",
      "TikTok (TikTok Technology Limited) ou par Meta (Meta Platforms Ireland Limited)",
      "l'app vous demande votre accord avant d'afficher un lecteur pour la première fois",
      "le garde 24 heures : Meta reçoit l'adresse de la publication, jamais votre identité",
      "Ni l'app ni nos serveurs ne téléchargent la vidéo ou les photos de la publication.",
      "cette note est effacée après 2 jours",
      "exclue des sauvegardes",
      // Mémoire collective (0038, 0039) et pièces déjà trouvées (build 9).
      "ne sont montrées qu'une fois trouvées par au moins deux membres différents",
      "jamais qui les a trouvées : votre identité n'est ni affichée ni communiquée",
      "Aucune image de la vidéo n'est gardée",
      "« C'est bien cette pièce »",
      "l'équipe de modération peut retirer une pièce de la liste d'une vidéo",
      "supprimé avec cette recherche (quand vous l'effacez, ou au bout de 12 mois) ou avec votre compte",
      "ne contient rien sur vous et n'a pas de durée limitée",
    ]) {
      expect(fr).toContain(sentence);
    }
    const en = section(privacyPolicyEn, VIDEOS_EN);
    for (const sentence of [
      "the video is never sent to our servers nor kept",
      "For a short TikTok link, our server only asks TikTok which address it leads to",
      "The link is kept on your device for 10 minutes",
      "the app asks for your agreement before showing a player for the first time",
      "Neither the app nor our servers download the post's video or photos.",
      "this note is deleted after 2 days",
      "are shown only once at least two different members have found them",
      "never who found them: your identity is neither displayed nor disclosed",
      "“That's the piece”",
      "contains nothing about you and has no time limit",
    ]) {
      expect(en).toContain(sentence);
    }
    // Refusé (build 9) : l'analyse d'un lien, le service vidéo, et « une recherche isolée n'est jamais visible des autres ».
    for (const gone of ["Notre service vidéo, un service distinct de notre serveur", "16 au plus, 512 pixels de côté", "une recherche isolée n'est jamais visible des autres", "Ni la vidéo, ni ces images, ni ce que vous avez écrit ne sont conservés"]) expect(fr).not.toContain(gone);
    for (const gone of ["Our video service, a service separate from our server", "16 at most, 512 pixels on a side", "a single search is never visible to others", "Neither the video, nor these frames, nor what you wrote are kept"]) expect(en).not.toContain(gone);
  });

  it("le reste de la politique suit : base de l'analyse des vidéos, lecteur, mémoire, Anthropic, Render, TikTok et Meta, transferts, durées, appareil, droits (build 9)", () => {
    const why = section(privacyPolicy, "Pourquoi, et sur quelle base");
    expect(why).toContain("Analyser automatiquement une vidéo de votre téléphone (quelques images réduites");
    expect(why).toContain("Sans lui, aucune image ne part : vous choisissez l'image vous-même.");
    expect(why).not.toContain("ou le lien d'une vidéo TikTok ou Instagram (quelques images");
    expect(why).not.toContain("aucune vidéo n'est récupérée");
    expect(why).toContain("Afficher dans l'app iPhone le lecteur officiel de TikTok ou d'Instagram : votre accord");
    expect(why).toContain("Montrer aux membres qui ouvrent la même vidéo les pièces déjà trouvées depuis cette vidéo (tout de suite pour une recherche partie du lecteur de l'app, sinon une fois trouvées par au moins deux membres ou confirmées par la personne qui les a trouvées)");
    expect(why).not.toContain("les pièces déjà repérées par au moins deux membres");
    expect(section(privacyPolicy, "Qui peut voir quoi dans Spotto")).toContain("Les pièces trouvées à partir d'une vidéo TikTok ou Instagram : les membres qui ouvrent la même vidéo, tout de suite si votre recherche est partie du lecteur de l'app");
    const providers = section(privacyPolicy, "Nos prestataires et les services tiers");
    expect(providers).toContain("Render (Render Services, Inc., États-Unis) : hébergement de notre serveur, situé dans l'Union européenne (Francfort, Allemagne), et du site.");
    expect(providers).not.toContain("service vidéo");
    expect(providers).toContain("des images réduites d'une vidéo de votre téléphone (au plus 12)");
    expect(providers).not.toContain("16 pour le lien d'une vidéo TikTok ou Instagram");
    expect(providers).toContain("Ni notre serveur ni l'app ne leur demandent la vidéo ou les photos d'une publication pour les télécharger.");
    expect(providers).not.toContain("pour l'analyse automatique d'un lien, notre service vidéo leur demande la vidéo publique");
    const transfers = section(privacyPolicy, "Transferts hors de l'Union européenne");
    expect(transfers).toContain("les données qui passent par notre serveur (chaque requête de l'app, avec votre adresse IP, et les données que vous consultez ou envoyez) : ce serveur est situé dans l'Union européenne (Francfort)");
    expect(transfers).not.toContain("notre service vidéo");
    expect(transfers).toContain("et par TikTok ou Meta si vous acceptez leur lecteur officiel");
    const howLong = section(privacyPolicy, "Combien de temps");
    expect(howLong).toContain("Les images réduites d'une vidéo de votre téléphone envoyées pour l'analyse automatique : jamais enregistrées par Spotto");
    expect(howLong).not.toContain("et la vidéo d'un lien récupérée par notre service vidéo");
    expect(howLong).toContain("liens entre vos recherches et les vidéos, « C'est bien cette pièce »");
    expect(section(privacyPolicy, "Sur votre téléphone ou dans votre navigateur")).toContain("Les lecteurs officiels de TikTok et d'Instagram, si vous acceptez de les afficher, peuvent déposer leurs propres traceurs");
    expect(section(privacyPolicy, "Vos droits")).toContain("Retirer votre accord pour le lecteur officiel de TikTok ou d'Instagram (app iPhone) : Réglages → Vos données.");
    const providersEn = section(privacyPolicyEn, "Our providers and third-party services");
    expect(providersEn).toContain("Render (Render Services, Inc., United States): hosting of our server, located in the European Union (Frankfurt, Germany), and of the website.");
    expect(providersEn).not.toContain("video service");
    expect(providersEn).toContain("reduced frames from a video from your phone (up to 12)");
    expect(providersEn).toContain("Neither our server nor the app asks them for a post's video or photos in order to download them.");
    expect(section(privacyPolicyEn, "Your rights")).toContain("Withdraw your agreement to TikTok's or Instagram's official player (iPhone app): Settings → Your data.");
  });

  it("app et site : la même politique, l'essayage écrit seulement dans ses ajouts, même plan en français et en anglais", () => {
    expect(Object.values(NO_PRIVACY_EXTRA).every((list) => list.length === 0)).toBe(true);
    expect(privacyPolicy).toEqual(buildPrivacyPolicy(privacyExtraFr));
    expect(privacyPolicyEn).toEqual(buildPrivacyPolicyEn(privacyExtraEn));
    expect(all(baseFr)).not.toMatch(SITE_ONLY);
    expect(all(baseEn)).not.toMatch(SITE_ONLY);
    expect(baseFr.sections.map((s) => s.title)).toEqual([
      "En bref",
      "Qui est responsable de vos données",
      "Les données que nous utilisons",
      "Pourquoi, et sur quelle base",
      "Qui peut voir quoi dans Spotto",
      VIDEOS,
      "Alertes prix et stock",
      "Nos prestataires et les services tiers",
      "Transferts hors de l'Union européenne",
      "Combien de temps",
      "Sur votre téléphone ou dans votre navigateur",
      "Vos droits",
      "Âge minimum",
      "Sécurité",
      "Modifications",
    ]);
  });

  it("l'essayage virtuel photo a sa section, juste après les alertes, et chaque section concernée le mentionne", () => {
    const titles = privacyPolicy.sections.map((s) => s.title);
    // Deux sections depuis le 30 décembre 2026 : la photo, puis la vidéo et le miroir (un autre prestataire).
    expect(titles.length).toBe(baseFr.sections.length + 2);
    expect(titles.indexOf("Essayage virtuel photo")).toBe(titles.indexOf("Alertes prix et stock") + 1);
    expect(privacyPolicyEn.sections.map((s) => s.title).indexOf("Virtual photo try-on")).toBe(titles.indexOf("Essayage virtuel photo"));
    const tryon = section(privacyPolicy, "Essayage virtuel photo");
    for (const sentence of [
      "Si vous avez 18 ans ou plus",
      "elle ne démarre qu'avec votre consentement",
      // Adapté le 30 décembre 2026 (avocat) : nous disons ce que nous n'autorisons pas, sans promettre à la place de FASHN.
      "Nous n'autorisons pas FASHN à se servir de votre photo ni de l'image produite pour entraîner une IA",
      "Sur quelle base : votre consentement",
      "le retrait vaut pour l'avenir",
      "1 296 pixels au plus sur le grand côté",
      "Votre date de naissance sert seulement au calcul : elle n'est jamais conservée",
      "FASHN, au Royaume-Uni",
      "Ni votre nom, ni votre adresse e-mail, ni aucun identifiant de votre compte ne lui sont transmis",
      "Les sous-traitants de FASHN, dont certains sont situés aux États-Unis et en Asie",
      "en mémoire seulement",
      "aucune conservation sur nos serveurs",
      "Les informations d'usage et vos signalements : 12 mois",
      "sans lien avec aucun membre, des compteurs mensuels",
      "au plus tard sous un jour",
      "pendant 60 minutes",
      "tant que Spotto n'en demande pas la suppression",
      "« Image générée par IA »",
      "DigitalSourceType = trainedAlgorithmicMedia",
      "Aucune donnée de l'essayage n'est envoyée aux statistiques d'usage",
    ]) {
      expect(tryon).toContain(sentence);
    }
    const tryonEn = section(privacyPolicyEn, "Virtual photo try-on");
    for (const sentence of ["If you are 18 or over", "FASHN, in the United Kingdom", "no retention on our servers", "for 60 minutes", "within one day at the latest", "DigitalSourceType = trainedAlgorithmicMedia", "Neither your name, nor your email address, nor any identifier of your account is sent to it"]) {
      expect(tryonEn).toContain(sentence);
    }
    // Chaque liste reçoit son ajout, au bon endroit.
    expect(section(privacyPolicy, "En bref")).toContain("votre photo est envoyée à notre prestataire FASHN pour créer l'image");
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).toContain("Créer un essayage virtuel photo : votre consentement");
    expect(section(privacyPolicy, "Nos prestataires et les services tiers")).toContain("FASHN (Royaume-Uni) : création de l'essayage virtuel photo");
    expect(section(privacyPolicy, "Transferts hors de l'Union européenne")).toContain("si vous utilisez l'essayage virtuel photo : votre photo et l'image de la pièce, envoyées à FASHN, au Royaume-Uni");
    expect(section(privacyPolicy, "Combien de temps")).toContain("Les données de l'essayage virtuel photo : voir « Essayage virtuel photo »");
    expect(section(privacyPolicy, "Vos droits")).toContain("Retirer votre consentement à l'essayage virtuel photo : Réglages, à « Essayage virtuel ».");
    expect(section(privacyPolicy, "Âge minimum")).toContain("réservé aux personnes de 18 ans et plus");
    // Le reste du texte ne change pas, mot pour mot.
    const withoutExtra = (doc: LegalDocument, extra: PrivacyExtra) => {
      const added = new Set([...extra.summary, ...extra.bases, ...extra.providers, ...extra.transfers, ...extra.retention, ...extra.rights, ...extra.age]);
      const extraTitles = new Set(extra.sections.map((s) => s.title));
      return doc.sections
        .filter((s) => !extraTitles.has(s.title))
        .map((s) => ({ ...s, blocks: s.blocks.filter((b) => typeof b !== "string" || !added.has(b)).map((b) => (typeof b === "string" ? b : b.filter((item) => !added.has(item)))) }));
    };
    expect(withoutExtra(privacyPolicy, privacyExtraFr)).toEqual(baseFr.sections);
    expect(withoutExtra(privacyPolicyEn, privacyExtraEn)).toEqual(baseEn.sections);
  });

  it("la vidéo et le miroir ont leur section, juste après la photo : Decart et le pays nommés, ce qui part, ce qui n'est pas gardé, l'accord à part", () => {
    const titles = privacyPolicy.sections.map((s) => s.title);
    const at = titles.indexOf("Essayage en vidéo et miroir");
    expect(at).toBe(titles.indexOf("Essayage virtuel photo") + 1);
    expect(privacyPolicyEn.sections.map((s) => s.title).indexOf("Video try-on and mirror")).toBe(at);
    const live = section(privacyPolicy, "Essayage en vidéo et miroir");
    for (const sentence of [
      "notre prestataire Decart, aux États-Unis",
      "un consentement à part",
      "sans aucun son",
      "puis l'efface aussitôt de sa mémoire",
      "elle va directement de votre iPhone à Decart",
      "Decart voit alors l'adresse IP de votre connexion",
      "aucune conservation sur nos serveurs",
      "12 mois, puis suppression automatique",
      "que si vous touchez « Enregistrer »",
      "L'app n'utilise pas votre micro",
      "Ni votre nom, ni votre adresse e-mail, ni aucun identifiant de votre compte ne lui sont transmis",
    ])
      expect(live).toContain(sentence);
    // Adapté le 30 décembre 2026 (avocat) : ce que Decart peut faire des images est établi, donc dit ; jamais le contraire.
    for (const sentence of [
      "Decart, de son côté, peut les garder et s'en servir pour entraîner son intelligence artificielle, sans limite de durée",
      "il n'efface pas ce que Decart a déjà reçu",
      "Combien de temps, chez Decart : sans limite de durée",
      "réservés aux personnes de 18 ans et plus et ouverts en France seulement",
      "accepter pour la vidéo ne vaut ni pour le miroir, ni pour l'essayage photo",
    ])
      expect(live).toContain(sentence);
    expect(live).not.toMatch(/Decart (ne |n'|efface|supprime)|n'entraîn|le temps de l'essai/);
    expect(section(privacyPolicyEn, "Video try-on and mirror")).toMatch(/may keep them and use them to train its artificial intelligence, with no time limit/);
    expect(section(privacyPolicyEn, "Video try-on and mirror")).not.toMatch(/Decart (does not|doesn't|erases|deletes)|not train/);
    expect(section(privacyPolicy, "En bref")).toContain("votre image est envoyée à notre prestataire Decart, aux États-Unis");
    expect(section(privacyPolicy, "Nos prestataires et les services tiers")).toContain("Decart (États-Unis) : création de la vidéo et de l'image du miroir");
    expect(section(privacyPolicy, "Transferts hors de l'Union européenne")).toContain("envoyées à Decart, aux États-Unis");
    expect(section(privacyPolicy, "Vos droits")).toContain("Retirer votre consentement à l'essayage en vidéo et au miroir : Réglages, à « Essayage virtuel ».");
    expect(section(privacyPolicyEn, "Our providers and third-party services")).toContain("Decart (United States)");
  });

  it("même plan en français et en anglais, anglais sans mot français, aucun champ à compléter ni note pour l'avocat", () => {
    expect(privacyPolicyEn.sections.length).toBe(privacyPolicy.sections.length);
    privacyPolicyEn.sections.forEach((s, index) => {
      expect(s.blocks.length, s.title).toBe(privacyPolicy.sections[index]!.blocks.length);
      s.blocks.forEach((block, b) => {
        const french = privacyPolicy.sections[index]!.blocks[b]!;
        expect(typeof block, `${s.title} ${b}`).toBe(typeof french);
        if (typeof block !== "string") expect(block.length, `${s.title} ${b}`).toBe((french as readonly string[]).length);
      });
    });
    const englishLines = privacyPolicyEn.sections.flatMap((s) => [s.title, ...s.blocks.flat()]).map((line) => line.replace(/\[To be[^\]]*\]/g, ""));
    expect(englishLines.filter((line) => FRENCH_MARKS.test(line))).toEqual([]);
    // Les ajouts de l'essayage, sans aucun crochet : ni « [À vérifier] », ni les notes des brouillons (« [à confirmer] »…).
    // (31 décembre 2026 : l'adresse des données personnelles, privacy@, n'est jamais un « [À compléter] ».)
    for (const extra of [privacyExtraFr, privacyExtraEn]) {
      const texts = [...extra.summary, ...extra.bases, ...extra.providers, ...extra.transfers, ...extra.retention, ...extra.rights, ...extra.age, ...extra.sections.flatMap((s) => [s.title, ...s.blocks.flat()])];
      expect(texts.length).toBeGreaterThan(10);
      expect(texts.filter((text) => PLACEHOLDER_PATTERN.test(text) || /\[/.test(text))).toEqual([]);
    }
    // Autant de mentions « à vérifier » dans les deux langues, avec ou sans les ajouts.
    expect(all(privacyPolicyEn).match(/\[To be verified/g)!.length).toBe(all(privacyPolicy).match(/\[À vérifier/g)!.length);
    expect(all(privacyPolicy).match(/\[À vérifier/g)!.length).toBe(all(baseFr).match(/\[À vérifier/g)!.length);
  });

  it("l'essayage sur l'iPhone : la photo gardée dans le dossier temporaire de l'app, hors sauvegarde, et comment elle s'efface", () => {
    const tryon = section(privacyPolicy, "Essayage virtuel photo");
    for (const sentence of ["Dans l'app iPhone, cette photo reste aussi sur votre iPhone, dans le dossier temporaire de l'app", "hors de toute sauvegarde", "quand vous vous déconnectez ou supprimez votre compte", "Nos serveurs ne la conservent jamais"]) expect(tryon).toContain(sentence);
    expect(section(privacyPolicyEn, "Virtual photo try-on")).toContain("In the iPhone app, this photo also stays on your iPhone, in the app's temporary folder");
    // Un seul fichier d'ajouts, importé sans suffixe de plateforme.
    for (const file of ["confidentialite.ts", "confidentialite.en.ts"]) expect(readFileSync(join(__dirname, "../src/legal", file), "utf8"), file).toContain('from "../legal-extra/confidentialite-extra";');
  });
});

// Lot prix vidéo (2026-11-17, branche lot-prix-video ; décision du fondateur
// « Automatique (Recommandé) ») : pour une recherche lancée depuis le lien
// d'une vidéo, quand aucun résultat n'affiche de prix, la description écrite
// pour l'analyse part automatiquement à SerpApi puis Google Shopping. Chaque
// section concernée le dit, en français comme en anglais, avec les mêmes faits ;
// la version de la politique et les acceptations ne changent pas.
describe("politique de confidentialité : description d'un lien vidéo envoyée sans prix (lot du 2026-11-17)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const VIDEOS = "Vidéos de votre téléphone, de TikTok et d'Instagram";
  const VIDEOS_EN = "Videos from your phone, TikTok and Instagram";

  it("ni nouvelle version ni nouvelle acceptation", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
    expect(ACCEPTED_CONSENT_VERSIONS.privacy_policy.at(-1)).toBe("projet-2026-11-05");
  });

  // Build 9 : l'analyse d'un lien est retirée de l'app, et avec elle la seule source d'une description de lien
  // (video-link-run.ts) ; plus aucune section ne dit cette recherche automatique.
  it("refusé (build 9) : plus aucune section ne dit la recherche automatique avec la description d'un lien ; permis : le code ne la déclenche plus", () => {
    const gone: [string, string, string, string][] = [
      [
        "En bref",
        "In short",
        "Si les résultats de la recherche qui suit n'affichent aucun prix, ce que vous avez écrit",
        "If the results of the search that follows show no price, what you wrote",
      ],
      [
        "En bref",
        "In short",
        "Pour une recherche lancée depuis le lien d'une vidéo, quand aucun résultat n'affiche de prix",
        "For a search started from a video link, when no result shows a price",
      ],
      ["Les données que nous utilisons", "The data we use", "${BRAND} lance cette recherche de lui-même, une seule fois", "${BRAND} starts this search by itself, once"],
      ["Pourquoi, et sur quelle base", "Why, and on what basis", "Chercher avec la description écrite pour le lien d'une vidéo", "Searching with the description written for a video link"],
      [VIDEOS, VIDEOS_EN, "notre serveur l'envoie automatiquement, une seule fois, à SerpApi", "our server sends it automatically, once, to SerpApi"],
      ["Nos prestataires et les services tiers", "Our providers and third-party services", "(pour une recherche lancée depuis le lien d'une vidéo dont aucun résultat n'affiche de prix", "(for a search started from a video link where no result shows a price"],
      ["Transferts hors de l'Union européenne", "Transfers outside the European Union", "pour une recherche lancée depuis le lien d'une vidéo dont aucun résultat n'affiche de prix", "for a search started from a video link where no result shows a price"],
      ["Combien de temps", "How long", "y compris la description d'un lien vidéo", "including the description of a video link"],
    ];
    for (const [titleFr, titleEn, sentenceFr, sentenceEn] of gone) {
      expect(section(privacyPolicy, titleFr)).not.toContain(sentenceFr.replace("${BRAND}", "Spotto"));
      expect(section(privacyPolicyEn, titleEn)).not.toContain(sentenceEn.replace("${BRAND}", "Spotto"));
    }
    // Permis : « Que cherchez-vous ? » reste une recherche que vous lancez vous-même, décrite partout où elle l'était.
    expect(section(privacyPolicy, "Combien de temps")).toContain("Les mots de « Que cherchez-vous ? » et la précision écrite sous une photo : jamais enregistrés par Spotto");
    expect(section(privacyPolicyEn, "How long")).toContain("The words of “What are you looking for?” and the words naming the piece under a photo: never saved by Spotto");
    // Le code : plus rien ne marque un brouillon pour la recherche automatique (la seule source, video-link-run.ts, est retirée).
    const sources = ["src/lib/video-context.ts", "src/lib/spot-draft.ts", "src/components/official-spot.tsx", "src/components/official-gate.tsx"].map((path) => readFileSync(join(__dirname, "..", path), "utf8"));
    for (const source of sources) expect(source).not.toMatch(/textSearchIfNoPrice:\s*true/);
    expect(existsSync(join(__dirname, "../src/lib/video-link-run.ts"))).toBe(false);
  });

  it("les promesses qui restent vraies sont gardées : la vidéo du téléphone et sa description jamais enregistrées ; les mots d'une photo trient seulement (build 9 : le lien analysé est retiré)", () => {
    const fr = section(privacyPolicy, VIDEOS);
    const en = section(privacyPolicyEn, VIDEOS_EN);
    expect(fr).toContain("Ces images et votre description ne sont jamais enregistrées par Spotto : notre serveur les efface dès la réponse.");
    expect(en).toContain("These frames and your description are never saved by Spotto: our server deletes them as soon as the answer arrives.");
    // Refusé : les phrases du lien analysé, retiré avec l'analyse d'un lien.
    expect(fr).not.toContain("Ni la vidéo, ni ces images, ni ce que vous avez écrit ne sont conservés par Spotto");
    expect(en).not.toContain("Neither the video, nor these frames, nor what you wrote are kept by Spotto");
    expect(fr).not.toContain("Là non plus, Spotto ne l'enregistre pas.");
    expect(en).not.toContain("There too, Spotto does not save it.");
    expect(section(privacyPolicy, "Les données que nous utilisons")).toContain(
      "Sous une photo, les mots que vous tapez pour préciser la pièce servent à trier les propositions : notre serveur ne les envoie pas avec l'image à la recherche visuelle, et ne les enregistre pas."
    );
    expect(section(privacyPolicyEn, "The data we use")).toContain(
      "Under a photo, the words you type to name the piece are used to sort the suggestions: our server does not send them with the image to the visual search, and does not save them."
    );
  });

  it("précision écrite sous une photo (lot 7A, WORDS_SHOP_SEARCH_ENABLED) : vers les boutiques seulement annoncée et sans proposition qui nomme la pièce, vraie interrupteur éteint comme allumé", () => {
    const fr = section(privacyPolicy, "Les données que nous utilisons");
    const en = section(privacyPolicyEn, "The data we use");
    // Refusé : « seulement à trier » (faux interrupteur allumé), et un envoi sans condition.
    expect(fr).not.toContain("Sous une photo, les mots que vous tapez servent seulement à trier les propositions : notre serveur ne les envoie pas avec l'image à la recherche visuelle, et ne les enregistre pas.");
    expect(en).not.toContain("Under a photo, the words you type are only used to sort the suggestions: our server does not send them with the image to the visual search, and does not save them.");
    expect(fr).not.toContain("notre serveur les envoie à SerpApi");
    expect(en).not.toContain("our server sends them to SerpApi");
    // Permis : les deux états, conditions exactes.
    expect(fr).toContain("Si la note sous le champ annonce qu'ils peuvent être envoyés aux boutiques, et qu'aucune proposition de la recherche visuelle ne nomme la pièce, notre serveur peut aussi les envoyer, une seule fois, à SerpApi puis à Google Shopping, à la place de la courte recherche écrite par l'IA");
    expect(fr).toContain("Sinon, ils ne sont envoyés à un moteur de recherche que si vous lancez vous-même une recherche avec vos mots.");
    expect(en).toContain("If the note under the field says they may be sent to shops, and no suggestion from the visual search names the piece, our server may also send them, once, to SerpApi and then to Google Shopping, instead of the short search written by the AI");
    expect(en).toContain("Otherwise, they only go to a search engine if you start a search with your words yourself.");
    for (const [doc, title, words] of [
      [privacyPolicy, "Nos prestataires et les services tiers", "la précision écrite sous une photo, à la place de la courte recherche de l'IA"],
      [privacyPolicy, "Transferts hors de l'Union européenne", "la précision écrite sous une photo)"],
      [privacyPolicy, "Combien de temps", "et la précision écrite sous une photo : jamais enregistrés"],
      [privacyPolicyEn, "Our providers and third-party services", "the words naming the piece under a photo, instead of the AI's short search"],
      [privacyPolicyEn, "Transfers outside the European Union", "the words naming the piece under a photo)"],
      [privacyPolicyEn, "How long", "and the words naming the piece under a photo: never saved"],
    ] as const) {
      expect(section(doc, title)).toContain(words);
    }
  });
});

// Lot propositions (Parcours 2, 2026-11-21, branche lot-propositions-pieces ;
// décisions du fondateur, ARRÊT 1 A, 2 A, 3 A) : pour le lien d'une vidéo,
// l'IA peut proposer, sans rien d'écrit, le nom de 3 pièces visibles au plus ;
// ce que vous écrivez devient facultatif, et le nom de la pièce choisie suit
// le chemin de la description. Chaque passage le dit, en français et en
// anglais ; ni nouvelle version de la politique, ni nouvelle version du
// consentement « analyse_video_ia ».
describe("politique de confidentialité : propositions de l'IA (lot du 2026-11-21)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const VIDEOS = "Vidéos de votre téléphone, de TikTok et d'Instagram";
  const VIDEOS_EN = "Videos from your phone, TikTok and Instagram";
  const CHOSEN = "ou le nom de la pièce choisie parmi les propositions de l'IA";
  const CHOSEN_EN = "or the name of the piece you chose among the AI's suggestions";

  it("ni nouvelle version de la politique ni nouveau texte d'accord ; l'en-tête des deux fichiers dit le lot", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
    expect(ACCEPTED_CONSENT_VERSIONS.privacy_policy.at(-1)).toBe("projet-2026-11-05");
    expect(CONSENT_VERSIONS.analyse_video_ia).toBe("analyse-video-ia-2026-11-15");
    const read = (path: string) => readFileSync(join(__dirname, "../src/legal", path), "utf8");
    expect(read("confidentialite.ts")).toContain("// Lot propositions (2026-11-21, branche lot-propositions-pieces), toujours\n// SANS changer LEGAL_DOCUMENT_VERSIONS");
    expect(read("confidentialite.en.ts")).toContain("// Suggestions lot (2026-11-21, branch lot-propositions-pieces), still WITHOUT\n// changing LEGAL_DOCUMENT_VERSIONS");
  });

  // Build 9 : les propositions de l'IA n'existaient qu'avec l'analyse d'un lien, retirée de l'app.
  it("refusé (build 9) : plus aucun passage sur les propositions de l'IA, retirées avec l'analyse d'un lien ; permis : l'app ne les demande plus", () => {
    for (const doc of [privacyPolicy, privacyPolicyEn]) expect(JSON.stringify(doc)).not.toMatch(/propositions de l'IA|AI's suggestions|Le manteau camel|The camel coat/);
    expect(section(privacyPolicy, VIDEOS)).not.toContain("Vous pouvez aussi, sans rien écrire, demander à l'IA de vous proposer les pièces qu'elle voit");
    expect(section(privacyPolicyEn, VIDEOS_EN)).not.toContain("You can also, without writing anything, ask the AI to suggest the pieces it sees");
    // Le code : l'app n'a plus le client de l'analyse d'un lien (ni ses propositions).
    expect(existsSync(join(__dirname, "../src/lib/video-link-analysis.ts"))).toBe(false);
    expect(existsSync(join(__dirname, "../src/components/video-link-analysis.tsx"))).toBe(false);
  });

  it("ce que vous écrivez reste facultatif pour l'analyse d'une vidéo du téléphone ; pour Anthropic, plus jamais la langue de l'app ni le nom de pièces visibles (build 9)", () => {
    const expected: [string, string, string, string][] = [
      ["Pourquoi, et sur quelle base", "Why, and on what basis", "(quelques images réduites et, le cas échéant, votre description, envoyées à Anthropic)", "(a few reduced frames and, where applicable, your description, sent to Anthropic)"],
      [
        "Nos prestataires et les services tiers",
        "Our providers and third-party services",
        "elle reçoit de notre serveur des images réduites d'une vidéo de votre téléphone (au plus 12) et, le cas échéant, votre description, et indique les meilleurs moments et l'emplacement de la pièce.",
        "it receives from our server reduced frames from a video from your phone (up to 12) and, where applicable, your description, and indicates the best moments and where the piece is.",
      ],
      [
        "Transferts hors de l'Union européenne",
        "Transfers outside the European Union",
        "si vous acceptez l'analyse automatique des vidéos : les images réduites d'une vidéo de votre téléphone et, le cas échéant, votre description, envoyées à Anthropic",
        "if you accept automatic video analysis: the reduced frames from a video from your phone and, where applicable, your description, sent to Anthropic",
      ],
    ];
    for (const [titleFr, titleEn, fr, en] of expected) {
      expect(section(privacyPolicy, titleFr), titleFr).toContain(fr);
      expect(section(privacyPolicyEn, titleEn), titleEn).toContain(en);
    }
    // Plus aucune phrase qui rendrait la description obligatoire pour Anthropic.
    expect(JSON.stringify(privacyPolicy)).not.toContain("avec ce que vous avez écrit, à Anthropic");
    expect(JSON.stringify(privacyPolicyEn)).not.toContain("with what you wrote, to Anthropic");
    // Refusé : la langue de l'app et le nom de pièces visibles, qui n'existaient qu'avec les propositions de l'IA (lien analysé).
    expect(JSON.stringify(privacyPolicy)).not.toContain("la langue de l'app, pour écrire les noms");
    expect(JSON.stringify(privacyPolicyEn)).not.toContain("the app's language, to write the names");
    expect(JSON.stringify(privacyPolicy)).not.toContain("le nom et l'emplacement de quelques pièces visibles");
    expect(JSON.stringify(privacyPolicyEn)).not.toContain("the name and location of a few visible pieces");
    expect(JSON.stringify(privacyPolicy)).not.toContain("TikTok ou Instagram) et, le cas échéant, votre description, envoyées à Anthropic");
    expect(JSON.stringify(privacyPolicyEn)).not.toContain("TikTok or Instagram link) and, where applicable, your description, sent to Anthropic");
  });

  it("refusé (build 9) : le nom de la pièce choisie parmi les propositions de l'IA n'apparaît plus nulle part (propositions retirées avec l'analyse d'un lien)", () => {
    const EN_CHOSEN = /or the name of the piece (you chose|chosen) among the AI's suggestions/g;
    const sections: [string, string][] = [
      ["En bref", "In short"],
      ["Les données que nous utilisons", "The data we use"],
      ["Pourquoi, et sur quelle base", "Why, and on what basis"],
      [VIDEOS, VIDEOS_EN],
      ["Nos prestataires et les services tiers", "Our providers and third-party services"],
      ["Transferts hors de l'Union européenne", "Transfers outside the European Union"],
      ["Combien de temps", "How long"],
    ];
    for (const [titleFr, titleEn] of sections) {
      expect(section(privacyPolicy, titleFr).split(CHOSEN).length - 1, titleFr).toBe(0);
      expect(section(privacyPolicyEn, titleEn).match(EN_CHOSEN)?.length ?? 0, titleEn).toBe(0);
    }
    expect(JSON.stringify(privacyPolicy)).not.toContain(CHOSEN);
    expect(JSON.stringify(privacyPolicyEn)).not.toContain(CHOSEN_EN);
  });

  it("refusé : l'écran d'accord ne change pas (même texte, même version) — ce qui part reste les images, et même moins (aucun texte) en mode « pièces »", () => {
    expect(fr.videoAuto.consentBody).toHaveLength(5);
    expect(fr.videoAuto.consentBody[0]).toBe(
      "Pour trouver la pièce à votre place, Spotto envoie quelques images réduites de la vidéo et votre description à un prestataire d'intelligence artificielle, Anthropic, situé aux États-Unis."
    );
    expect(fr.videoAuto.consentBody[3]).toContain("Ces images servent uniquement à repérer la pièce.");
    expect(en.videoAuto.consentBody).toHaveLength(5);
    expect(VIDEO_LINK_CONSENT_VERSIONS).toEqual([CONSENT_VERSIONS.analyse_video_ia]);
  });
});

// Retours du build 3 (2026-11-26, branche lot-textes-juridiques) : lecteur
// (le bouton Lecture vaut accord), image du moment par notre service vidéo
// (VIDEO_LINK_FRAME_ENABLED), grandes images des résultats
// (MERCHANT_IMAGE_RESULTS_ENABLED), couleur des bords (EDGE_COLOR_ENABLED),
// dernière vidéo de la galerie, ce que l'app garde sur l'appareil. Toujours
// sans nouvelle version ; une fonction derrière un interrupteur éteint est
// une possibilité (« peut » / "may").
describe("politique de confidentialité : retours du build 3 (lot du 2026-11-26)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const all = (doc: LegalDocument) => doc.sections.flatMap((s) => [s.title, ...s.blocks.flat()]).join("\n");
  const frText = all(privacyPolicy);
  const enText = all(privacyPolicyEn);
  const VIDEOS = "Vidéos de votre téléphone, de TikTok et d'Instagram";
  const VIDEOS_EN = "Videos from your phone, TikTok and Instagram";
  const PROVIDERS = "Nos prestataires et les services tiers";
  const PROVIDERS_EN = "Our providers and third-party services";
  const serverEnv = readFileSync(join(__dirname, "../../backend/src/env.ts"), "utf8");

  it("ni nouvelle version ni nouvelle acceptation ; l'en-tête des deux fichiers dit le lot", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
    expect(ACCEPTED_CONSENT_VERSIONS.privacy_policy.at(-1)).toBe("projet-2026-11-05");
    const read = (path: string) => readFileSync(join(__dirname, "../src/legal", path), "utf8");
    expect(read("confidentialite.ts")).toContain("// Retours du build 3 (2026-11-26, branche lot-textes-juridiques), toujours\n// SANS changer LEGAL_DOCUMENT_VERSIONS");
    expect(read("confidentialite.en.ts")).toContain("// Build 3 feedback (2026-11-26, branch lot-textes-juridiques), still WITHOUT\n// changing LEGAL_DOCUMENT_VERSIONS");
  });

  it("refusé : « l'image recadrée est envoyée » (l'app envoie l'image entière et le rectangle, le serveur recadre) ; permis : l'image entière et le rectangle", () => {
    expect(frText).not.toContain("l'image recadrée est envoyée");
    expect(enText).not.toContain("the cropped image is sent");
    expect(section(privacyPolicy, VIDEOS)).toContain("cette image entière part pour la recherche, comme une photo, avec, le cas échéant, le rectangle autour de la zone choisie, que notre serveur recadre");
    expect(section(privacyPolicyEn, VIDEOS_EN)).toContain("whole image is sent for the search, like a photo, with, where applicable, the rectangle around the chosen area, which our server crops");
    // Le code : l'image et le rectangle partent séparément ; le serveur recadre.
    const api = readFileSync(join(__dirname, "../src/lib/api.ts"), "utf8");
    expect(api).toContain('formData.append("crop", JSON.stringify(params.crop))');
    expect(readFileSync(join(__dirname, "../../backend/src/lib/imageProcessing.ts"), "utf8")).toContain("export async function prepareImageForAnalysis(input: Buffer, crop: CropRect | null)");
    // Le cache, lui, est bien rangé sous l'empreinte de l'image recadrée (côté serveur) : gardé.
    expect(section(privacyPolicy, "Combien de temps")).toContain("une empreinte de l'image recadrée");
  });

  it("lecteur : le premier appui sur le bouton de lecture vaut accord, rien n'est chargé avant ; vrai avec les deux écrans (PLAYER_CONSENT_BY_PLAY_BUTTON)", () => {
    expect(section(privacyPolicy, VIDEOS)).toContain("Tant que vous ne l'avez pas donné pour une plateforme, votre téléphone ne charge rien chez elle (ni image de la vidéo, ni lecteur, ni fichier de la publication) et, pour Instagram, notre serveur ne demande pas non plus le code d'affichage : l'app vous présente un bouton de lecture, avec une phrase qui dit ce qu'il implique, et votre premier appui sur ce bouton vaut accord.");
    expect(section(privacyPolicyEn, VIDEOS_EN)).toContain("Until you have given it for a platform, your phone loads nothing from it (neither an image of the video, nor a player, nor a file of the post) and, for Instagram, our server does not ask for the embed code either: the app shows you a play button, with a sentence saying what it implies, and your first press on that button counts as agreement.");
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).toContain("(votre premier appui sur le bouton de lecture que l'app vous présente vaut accord)");
    expect(section(privacyPolicyEn, "Why, and on what basis")).toContain("(your first press on the play button the app shows you counts as agreement)");
    // Les deux écrans présentent un bouton de lecture et une phrase : le nouveau (firstPlay) et l'ancien (gate).
    expect(fr.player.firstPlay.play("TikTok")).toMatch(/^Lire/);
    expect(fr.player.gate.play).toMatch(/^Lire/);
    expect(en.player.firstPlay.play("TikTok")).toMatch(/^Play/);
    expect(en.player.gate.play).toMatch(/^Play/);
    // Refusé : un détail propre à un seul des deux écrans (le fond sobre, « Non merci »).
    for (const onlyOne of ["fond sobre", "Non merci", "plain background", "No thanks"]) expect(frText + enText).not.toContain(onlyOne);
  });

  // Build 9 : l'image du moment préparée par le service vidéo est retirée de l'app (le serveur garde la route,
  // éteinte, pour les apps installées) ; l'image cherchée est prise sur le téléphone, et ses contrôles restent.
  it("image du moment (build 9) — refusé : plus aucun passage sur l'image préparée par notre service vidéo ; permis : les contrôles de l'image prise sur le téléphone", () => {
    expect(serverEnv).toMatch(/VIDEO_LINK_FRAME_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value === "true"\)/);
    const fr = section(privacyPolicy, VIDEOS);
    const en = section(privacyPolicyEn, VIDEOS_EN);
    for (const gone of ["notre serveur peut aussi préparer lui-même l'image de ce moment", "à la milliseconde près", "Chaque membre peut demander au plus 30 de ces images par heure.", "Spotter ce moment"]) expect(frText).not.toContain(gone);
    for (const gone of ["our server may also prepare the image of this moment itself", "to the millisecond", "Each member can request at most 30 of these images per hour.", "Spot this moment"]) expect(enText).not.toContain(gone);
    // Le refus pour flou ne vaut que pour TikTok (blurCheckApplies) : écrit une fois, à sa place.
    const playerState = readFileSync(join(__dirname, "../src/lib/player-state.ts"), "utf8");
    expect(playerState).toMatch(/export function blurCheckApplies\(platform: PlayerPlatform\): boolean \{\s*return platform === "tiktok";\s*\}/);
    expect(fr).toContain("Une image que l'app juge noire ou blanche (ou, pour une vidéo TikTok, floue) est effacée sans être envoyée.");
    expect(en).toContain("An image that the app judges black or white (or, for a TikTok video, blurred) is deleted without being sent.");
    expect(frText).not.toContain("juge noire, blanche ou floue");
    expect(enText).not.toContain("judges it black, white or blurred");
    const buildDoc = readFileSync(join(__dirname, "../BUILD-IPHONE.md"), "utf8").replace(/\s+/g, " ");
    expect(buildDoc).toContain("une image que l'app juge noire ou blanche est effacée et refusée, et pour TikTok seulement une image floue aussi");
    expect(buildDoc).not.toContain("juge noire, blanche ou floue");
    // Refusé : la promesse absolue d'une image « nette ».
    expect(frText).not.toContain("seulement si elle est nette");
    // Le reste de la politique suit : Render, TikTok et Meta, base, transferts, durées ne parlent plus du service vidéo.
    expect(section(privacyPolicy, PROVIDERS)).not.toContain("le service vidéo ne reçoit, de notre serveur");
    expect(section(privacyPolicyEn, PROVIDERS_EN)).not.toContain("the video service only receives, from our server");
    expect(section(privacyPolicy, PROVIDERS)).not.toContain("Il peut aussi leur demander la vidéo publique dont vous demandez l'image d'un moment");
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).not.toContain("Préparer, pour une vidéo TikTok ou Instagram, l'image du moment");
    expect(section(privacyPolicy, "Transferts hors de l'Union européenne")).not.toContain("et les vidéos analysées ou dont des images sont extraites)");
    expect(section(privacyPolicyEn, "Transfers outside the European Union")).not.toContain("and the videos analyzed or from which images are extracted)");
    expect(section(privacyPolicy, "Combien de temps")).not.toContain("L'image d'un moment d'une vidéo TikTok ou Instagram préparée par notre service vidéo");
    expect(section(privacyPolicyEn, "How long")).not.toContain("The image of a moment of a TikTok or Instagram video prepared by our video service");
    // Le code : l'app ne demande plus l'image du moment.
    expect(readFileSync(join(__dirname, "../src/lib/api.ts"), "utf8").replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/video-links\/frame|fetchVideoLinkFrame/);
  });

  it("build 9 : ouverture en pause des deux lecteurs, image inutilisable, analyse d'un lien retirée — permis et refusé", () => {
    const fr = section(privacyPolicy, VIDEOS);
    const en = section(privacyPolicyEn, VIDEOS_EN);
    expect(fr).toContain("la vidéo s'ouvre arrêtée, le son coupé : l'app la lance un court instant sans le son pour la préparer, puis la met en pause");
    expect(en).toContain("the video opens stopped, with the sound off: the app starts it for a brief moment without sound to get it ready, then pauses it");
    expect(fr).toContain("si aucune méthode ne donne une image utilisable, l'app vous propose de faire une capture d'écran");
    expect(en).toContain("if no method gives a usable image, the app suggests taking a screenshot");
    // Refusé : l'ouverture « sur sa première image » (le lecteur rouvre aussi au moment gardé) et l'analyse d'un lien.
    expect(fr).not.toContain("la vidéo TikTok peut s'ouvrir arrêtée sur sa première image");
    expect(en).not.toContain("the TikTok video may open stopped on its first frame");
    expect(frText).not.toContain("L'analyse automatique d'un lien");
    expect(enText).not.toContain("Automatic analysis of a link");
    expect(JSON.stringify(privacyPolicy)).not.toContain("\"Si vous donnez le lien d'une vidéo TikTok ou Instagram publique");
    expect(JSON.stringify(privacyPolicyEn)).not.toContain("\"If you give the link to a public TikTok or Instagram video");
  });

  it("grandes images : étendues aux résultats (8 au plus par liste, jamais une page de Google), une possibilité tant que MERCHANT_IMAGE_RESULTS_ENABLED n'est allumé que par \"true\"", () => {
    for (const name of ["MERCHANT_IMAGE_UPGRADE_ENABLED", "MERCHANT_IMAGE_RESULTS_ENABLED"]) {
      expect(serverEnv, name).toMatch(new RegExp(`${name}: z\\s*\\.string\\(\\)\\s*\\.optional\\(\\)\\s*\\.transform\\(\\(value\\) => value === "true"\\)`));
    }
    const fr = section(privacyPolicy, PROVIDERS);
    const en = section(privacyPolicyEn, PROVIDERS_EN);
    expect(fr).toContain("Pour une pièce proposée dans vos résultats parmi celles trouvées dans d'autres boutiques ou avec vos mots, ou que vous gardez dans vos Envies ou ajoutez à « Mes achats », et qui n'a qu'une petite image, notre serveur peut consulter la page publique de la boutique");
    expect(en).toContain("For a piece suggested in your results among those found at other retailers or with your words, or that you keep in your Wishlist or add to “My purchases”, and that only has a small image, our server may visit the shop's public page");
    expect(fr).toContain("pour 8 pièces au plus de chacune de ces deux listes (12, selon un réglage de notre serveur), les premières dans l'ordre où notre serveur les envoie à l'app, et jamais pour une page de Google");
    expect(en).toContain("for at most 8 pieces of each of these two lists (12, depending on a setting of our server), the first ones in the order our server sends them to the app, and never for a Google page");
    // Refusé (build 6) : « l'ordre où l'app les montre » — l'app peut mettre en tête une pièce chez sa marque que notre serveur n'a pas lue.
    expect(fr).not.toContain("dans l'ordre où l'app les montre par défaut");
    expect(en).not.toContain("in the order the app shows them by default");
    // Refusé : l'ancienne phrase, limitée aux pièces gardées.
    expect(frText).not.toContain("Pour une pièce que vous gardez dans vos Envies ou ajoutez à votre Vault et qui n'a qu'une petite image");
    expect(enText).not.toContain("For a piece you keep in your Wishlist or add to your Vault that only has a small image");
  });

  it("couleur des bords : une possibilité tant que EDGE_COLOR_ENABLED n'est allumé que par \"true\" ; une empreinte et la couleur, en mémoire, 7 jours au plus", () => {
    expect(serverEnv).toMatch(/EDGE_COLOR_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value === "true"\)/);
    const fr = section(privacyPolicy, PROVIDERS);
    const en = section(privacyPolicyEn, PROVIDERS_EN);
    expect(fr).toContain("Notre serveur peut aussi télécharger, de la même façon, la petite image d'une pièce proposée, chez Google ou chez la boutique, pour mesurer la couleur de ses bords");
    expect(en).toContain("Our server may also download, in the same way, the small image of a suggested piece, from Google or from the shop, to measure the color of its edges");
    expect(fr).toContain("qu'une empreinte de l'adresse de cette petite image avec la couleur mesurée (ou la mention « non mesurable »), 7 jours au plus (1 jour pour « non mesurable »)");
    expect(fr).toContain("Une petite image hébergée par un réseau social, ou qui y renvoie, n'est jamais téléchargée.");
    expect(en).toContain("A small image hosted by a social network, or redirecting to one, is never downloaded.");
    // Refusé : « ne garde que la couleur » (une empreinte de l'adresse est gardée avec elle).
    expect(frText).not.toContain("ne garde que la couleur");
    expect(enText).not.toMatch(/keeps only the colou?r/);
  });

  it("galerie et appareil : « Proposer ma dernière vidéo » lue sur l'appareil ; carte repliée et aide du zoom gardées sur l'appareil", () => {
    expect(section(privacyPolicy, VIDEOS)).toContain("si vous acceptez « Proposer ma dernière vidéo », l'app repère sur votre appareil la vidéo la plus récente de votre galerie, avec l'accès complet à vos photos que vous demande iOS");
    expect(section(privacyPolicyEn, VIDEOS_EN)).toContain("if you accept “Suggest my latest video”, the app finds on your device the most recent video in your gallery, with the full access to your photos that iOS asks you for");
    expect(fr.settings.latestVideoTitle).toBe("Proposer ma dernière vidéo");
    expect(en.settings.latestVideoTitle).toBe("Suggest my latest video");
    const device = section(privacyPolicy, "Sur votre téléphone ou dans votre navigateur");
    // Relecture du lot « fidélité aux maquettes » : l'app garde « 1 » (repliée) OU « 0 » (dépliée), FR et EN.
    expect(device).toContain("le fait que vous avez replié ou déplié la carte « Votre dernière vidéo »");
    expect(section(privacyPolicyEn, "On your phone or in your browser")).toContain("the fact that you collapsed or expanded the “Your latest video” card");
    expect(readFileSync(join(__dirname, "../src/lib/latest-video.ts"), "utf8")).toContain('reduced ? "1" : "0"');
    // Refusé : la phrase qui ne parlait que de la carte repliée.
    expect(frText).not.toContain("le fait que vous avez replié la carte");
    expect(enText).not.toContain("the fact that you collapsed the “Your latest video” card");
    expect(device).toContain("le fait que l'aide « Pincez pour zoomer » vous a déjà été montrée");
    expect(fr.common.zoomHint).toBe("Pincez pour zoomer");
    expect(en.common.zoomHint).toBe("Pinch to zoom");
    // Refusé : plus aucune politique muette sur la galerie.
    expect(frText).toMatch(/galerie/);
    expect(enText).toMatch(/gallery/);
  });

  it("phrases d'écran du lecteur relues : gardées mot pour mot, vraies avec la politique", () => {
    // Glossaire (16 décembre 2026) : « iPhone » dans les phrases du lecteur de l'app iPhone ; le sens ne change pas.
    expect(fr.player.privacy("TikTok")).toBe("Vidéo lue par TikTok, sans téléchargement. Seule l'image de ce moment est envoyée, puis effacée de votre iPhone.");
    expect(fr.player.privacyFrame("TikTok")).toBe("Vidéo lue par TikTok. Pour l'image de ce moment, notre serveur demande la vidéo publique à TikTok, sans votre identité, et ne la garde pas. À défaut, seule l'image prise sur votre iPhone est envoyée, puis effacée de votre iPhone.");
    expect(en.player.privacyFrame("TikTok")).toBe("Video played by TikTok. For the image of this moment, our server requests the public video from TikTok, without your identity, and doesn't keep it. Failing that, only the frame taken on your iPhone is sent, then deleted from your iPhone.");
    expect(fr.player.firstPlay.lineLead("TikTok")).toBe("En touchant Lecture, la vidéo est chargée chez TikTok, qui reçoit votre adresse IP et peut utiliser ses propres traceurs. Modifiable dans ");
  });
});

// Build 5, galerie d'une pièce (MERCHANT_GALLERY_ENABLED, serveur ; PIECE_GALLERY, app) : texte vrai
// interrupteur éteint (« peut ») comme allumé ; la phrase des grandes images reste telle quelle.
describe("politique : galerie de photos d'une pièce (build 5)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const frProviders = section(privacyPolicy, "Nos prestataires et les services tiers");
  const enProviders = section(privacyPolicyEn, "Our providers and third-party services");

  it("permis : lecture à la demande, mémoire de 24 heures sans lien au compte, photos chargées par le téléphone chez la boutique", () => {
    expect(frProviders).toContain("Quand vous regardez en grand une pièce de vos résultats, quelle que soit la liste où elle est proposée, notre serveur peut aussi, à ce moment-là, consulter de la même façon la page publique de sa boutique (jamais une page de Google)");
    expect(frProviders).toContain("Notre serveur garde les adresses relevées (12 au plus par page) en mémoire, jamais dans notre base de données, 24 heures au plus, sans lien avec votre compte ni vos recherches");
    expect(frProviders).toContain("Il ne télécharge pas ces photos, sauf, selon un réglage de notre serveur, quelques images pour choisir l'image principale de la pièce (voir ci-dessous). Il renvoie à votre téléphone 6 adresses au plus");
    expect(frProviders).toContain("seulement quand elle est affichée ou qu'elle est la suivante");
    expect(enProviders).toContain("When you look at a piece of your results in large view, whatever the list it is suggested in, our server may also, at that moment, visit in the same way the public page of its shop (never a Google page)");
    expect(enProviders).toContain("Our server keeps the addresses noted (12 at most per page) in memory, never in our database, for 24 hours at most, with no link to your account or your searches");
    expect(enProviders).toContain("It does not download these photos, except, depending on a setting of our server, a few images to choose the piece's main image (see below). It returns at most 6 addresses to your phone");
    expect(enProviders).toContain("only when it is shown or is the next one");
    expect(section(privacyPolicy, "Combien de temps")).toContain("Les adresses des autres photos d'une pièce, relevées sur la page de sa boutique, et, selon un réglage de notre serveur, le prix, la devise et la disponibilité qui y sont lus, avec l'heure de lecture et l'image principale vérifiée, et le résultat de la vérification des liens : en mémoire de notre serveur, jamais dans notre base de données (sauf l'adresse de l'image principale");
    expect(section(privacyPolicyEn, "How long")).toContain("The addresses of a piece's other photos, noted on its shop's page, and, depending on a setting of our server, the price, currency and availability read there, with the time of reading and the verified main image, and the result of the link checks: in our server's memory, never in our database (except the address of the main image");
  });

  it("refusé : une promesse qui dirait la galerie toujours active, ou que le serveur ne garde que les photos du site de la boutique", () => {
    expect(frProviders).not.toContain("notre serveur consulte aussi, à ce moment-là");
    expect(enProviders).not.toContain("our server also visits, at that moment");
    expect(frProviders).not.toContain("ne garde que celles du site de la boutique");
    expect(enProviders).not.toContain("only keeps those on the shop's site");
  });
});

// Build 5, « effacer l'historique » (migration facultative 0059) et lecteur Instagram (lot 4c,
// INSTAGRAM_OUR_CONTROLS) : textes vrais avant comme après (« quand l'app le propose », « peut »).
describe("politique : effacer l'historique et lecteur Instagram (build 5)", () => {
  const all = (doc: LegalDocument) => doc.sections.map((s) => s.blocks.flat().join("\n")).join("\n");
  const frText = all(privacyPolicy);
  const enText = all(privacyPolicyEn);

  it("effacer — permis : à la demande, ce qui part, ce qui reste, la ligne sans contenu jusqu'au mois suivant", () => {
    expect(frText).toContain("Effacer vos recherches : quand l'app le propose, vous pouvez effacer une recherche");
    expect(frText).toContain("Restent intactes les pièces que vous en avez gardées : vos Envies et vos achats (avec leurs alertes de prix)");
    expect(frText).toContain("une ligne sans contenu est gardée");
    expect(frText).toContain("Cette ligne est supprimée à votre première recherche, ou à votre premier effacement, fait un mois civil plus tard (heure de Paris)");
    expect(frText).toContain("y compris les recherches que vous avez effacées pendant le mois en cours");
    expect(frText).toContain("quand vous effacez la recherche dont elle vient");
    expect(enText).toContain("Erasing your searches: when the app offers it, you can erase a search");
    expect(enText).toContain("The pieces you kept from it stay intact: your Wishlist and your purchases (with their price alerts)");
    expect(enText).toContain("a line with no content is kept");
    expect(enText).toContain("This line is deleted at your first search, or your first erasure, made a calendar month later (Paris time)");
    expect(enText).toContain("including the searches you erased during the current month");
    expect(enText).toContain("when you erase the search it comes from");
  });

  it("effacer — refusé : une promesse sans condition (la fonction n'existe qu'avec 0059), ou « effacer rend des recherches »", () => {
    expect(frText).not.toContain("Vous pouvez effacer une recherche");
    expect(enText).not.toContain("You can erase a search");
    expect(frText).toContain("effacer ne rend pas de recherches");
    expect(enText).toContain("erasing does not give searches back");
    expect(frText).not.toContain("il est conservé 12 mois (");
    expect(enText).not.toContain("it is kept for 12 months (");
  });

  it("Instagram — permis : nos commandes par un script de l'app, rien de plus à Meta, le nom du compte reste sur l'appareil, repli sur la publication", () => {
    expect(frText).toContain("ce ne sont pas des commandes officielles d'Instagram, elles agissent sur la vidéo par un script de l'app placé dans la page d'Instagram");
    expect(frText).toContain("Ce script ne parle qu'à l'app et ne transmet rien de plus à Meta");
    expect(frText).toContain("le nom du compte affiché dans la page, qui reste sur votre appareil");
    expect(frText).toContain("l'app montre à la place la publication telle qu'Instagram l'affiche");
    expect(enText).toContain("these are not official Instagram controls; they act on the video through a script of the app placed in Instagram's page");
    expect(enText).toContain("This script only talks to the app and sends nothing more to Meta");
    expect(enText).toContain("the account name shown in the page, which stays on your device");
    expect(enText).toContain("the app shows the post as Instagram displays it instead");
  });

  it("Instagram — refusé : les dire « officielles », ou toujours actives", () => {
    expect(frText).not.toContain("Pour Instagram, l'app affiche ses propres commandes");
    expect(enText).not.toContain("For Instagram, the app shows its own controls");
    expect(frText).not.toContain("passent par les commandes officielles d'Instagram");
    expect(enText).not.toContain("go through Instagram's official commands");
  });
});

// Lot 7B (précision écrite avec l'IA ; NAMED_PIECE_AI_ENABLED et ANTHROPIC_PHOTO_ENABLED, éteints par défaut ;
// accord à part, version provisoire NAMED_PIECE_CONSENT_VERSION) : vrai éteint comme allumé.
describe("politique : préciser la pièce avec l'IA (lot 7B)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };

  it("permis : avec l'accord seulement, la zone réduite et les mots à Anthropic, rien de gardé, un retrait dans les Réglages", () => {
    const fr = section(privacyPolicy, "Les données que nous utilisons");
    const en = section(privacyPolicyEn, "The data we use");
    expect(fr).toContain("notre serveur peut aussi envoyer à Anthropic, avant la recherche visuelle, la zone que vous avez entourée, recadrée et réduite (512 pixels de côté au plus, jamais l'image entière)");
    // Build 11 (décision du fondateur du 15 décembre 2026, « talons ») : l'IA aussi pour un mot inconnu du vocabulaire ;
    // jamais pour une couleur, une matière ou une taille seules. L'ancienne promesse (« ne nomment aucune pièce ») est fausse.
    expect(fr).toContain("Jamais sans cet accord, jamais quand vos mots ne donnent qu'une couleur, une matière ou une taille connues de notre serveur (par exemple « rose » ou « en cuir »), jamais pour un résultat rouvert depuis votre historique, et seulement un nombre limité de fois par jour ; si l'IA échoue ou tarde, la recherche part sur votre zone, sans elle.");
    expect(fr).not.toContain("jamais quand vos mots ne nomment aucune pièce");
    expect(fr).toContain("Si vous avez entouré une personne entière, cette zone peut contenir son visage.");
    expect(en).toContain("our server may also send Anthropic, before the visual search, the area you circled, cropped and reduced (512 pixels on a side at most, never the whole image)");
    expect(en).toContain("Never without this agreement, never when your words only give a color, a material or a size known to our server (for example “pink” or “leather”), never for a result reopened from your history, and only a limited number of times a day; if the AI fails or is slow, the search goes ahead on your area, without it.");
    expect(en).not.toContain("never when your words name no piece");
    expect(en).toContain("If you circled a whole person, this area may contain their face.");
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).toContain("votre consentement, demandé dans l'app avant le premier envoi, distinct de celui de l'analyse des vidéos, que vous pouvez retirer à tout moment (Réglages → Vos données)");
    expect(section(privacyPolicyEn, "Why, and on what basis")).toContain("your consent, asked in the app before the first sending, separate from the one for video analysis, which you can withdraw at any time (Settings → Your data)");
    expect(section(privacyPolicy, "Transferts hors de l'Union européenne")).toContain("si vous acceptez de préciser la pièce avec l'IA : la zone entourée, réduite, et vos mots, envoyés à Anthropic");
    expect(section(privacyPolicyEn, "Transfers outside the European Union")).toContain("if you accept naming the piece with the AI: the circled area, reduced, and your words, sent to Anthropic");
    expect(section(privacyPolicy, "Combien de temps")).toContain("La zone entourée et vos mots envoyés à Anthropic pour préciser la pièce, et l'emplacement rendu par l'IA : jamais enregistrés par Spotto");
    expect(section(privacyPolicyEn, "How long")).toContain("The circled area and your words sent to Anthropic to name the piece, and the location returned by the AI: never saved by Spotto");
    expect(section(privacyPolicy, "Vos droits")).toContain("Retirer votre accord pour préciser la pièce avec l'IA : Réglages → Vos données");
    expect(section(privacyPolicyEn, "Your rights")).toContain("Withdraw your agreement to name the piece with the AI: Settings → Your data");
  });

  it("refusé : un envoi sans condition, un nombre de fois promis (plafond tenu en mémoire), ou l'accord couplé aux vidéos", () => {
    const fr = JSON.stringify(privacyPolicy);
    const en = JSON.stringify(privacyPolicyEn);
    expect(fr).not.toContain("notre serveur envoie à Anthropic la zone");
    expect(en).not.toContain("our server sends Anthropic the area");
    expect(fr).not.toMatch(/10 fois par jour|au plus 10 /);
    expect(en).not.toMatch(/10 times a day|at most 10 /);
    expect(fr).not.toContain("vaut aussi pour l'analyse des vidéos");
    expect(en).not.toContain("also applies to video analysis");
  });
});

// Build 6 (retours du build 5) : pages des boutiques (MERCHANT_PAGE_FACTS_ENABLED) et pellicule d'une vidéo Instagram
// (VIDEO_LINK_FILMSTRIP_ENABLED), deux interrupteurs du serveur ÉTEINTS par défaut : le texte est vrai éteints
// (« selon un réglage de notre serveur », « peut ») comme allumés.
describe("politique : pages des boutiques et pellicule (build 6)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const serverEnv = readFileSync(join(__dirname, "../../backend/src/env.ts"), "utf8");
  const frProviders = section(privacyPolicy, "Nos prestataires et les services tiers");
  const enProviders = section(privacyPolicyEn, "Our providers and third-party services");
  const frVideos = section(privacyPolicy, "Vidéos de votre téléphone, de TikTok et d'Instagram");
  const enVideos = section(privacyPolicyEn, "Videos from your phone, TikTok and Instagram");

  it("les deux interrupteurs ne s'allument qu'avec la valeur exacte \"true\"", () => {
    for (const name of ["MERCHANT_PAGE_FACTS_ENABLED", "VIDEO_LINK_FILMSTRIP_ENABLED"]) {
      expect(serverEnv, name).toMatch(new RegExp(`${name}: z\\s*\\.string\\(\\)\\s*\\.optional\\(\\)\\s*\\.transform\\(\\(value\\) => value === "true"\\)`));
    }
  });

  it("pages des boutiques — permis : prix, devise, disponibilité, cartes sans prix, Shopify, image principale, mémoire de 24 h, limites", () => {
    expect(frProviders).toContain("Selon un réglage de notre serveur, chaque fois qu'il lit ainsi la page publique d'une boutique, il peut aussi y relever le prix de la pièce, sa devise et sa disponibilité");
    expect(frProviders).toContain("(24 au plus par écran de résultats, une fois chacune)");
    expect(frProviders).toContain("Quand vous regardez une pièce en grand, il peut aussi télécharger jusqu'à 3 images annoncées par la page pour en mesurer la taille et retenir une image principale assez grande, et, pour une boutique Shopify, lire une seconde adresse publique de la même boutique, qui décrit le produit, pour ses photos seulement.");
    expect(frProviders).toContain("L'adresse de l'image principale est rangée avec le résultat de la recherche, comme sa grande image, s'il n'en avait pas");
    expect(frProviders).toContain("votre téléphone peut la télécharger directement chez son hébergeur, qui reçoit alors votre adresse IP");
    expect(frProviders).toContain("24 heures au plus, en commun pour tous les membres, sans lien avec votre compte ni vos recherches");
    expect(frProviders).toContain("avec la mention « Prix lu sur le site » ; il n'est pas enregistré dans vos Envies");
    expect(frProviders).toContain("au plus 240 demandes de prix par heure");
    expect(frProviders).toContain("ne demande plus rien pendant 6 heures à une boutique qui refuse ou limite ces lectures");
    expect(enProviders).toContain("Depending on a setting of our server, each time it reads a shop's public page in this way, it may also note the piece's price, its currency and its availability");
    expect(enProviders).toContain("(at most 24 per results screen, once each)");
    expect(enProviders).toContain("When you look at a piece in large view, it may also download up to 3 images announced by the page to measure their size and keep a large enough main image, and, for a Shopify shop, read a second public address of the same shop, which describes the product, for its photos only.");
    expect(enProviders).toContain("The main image's address is stored with the search result, as its large image, if it had none");
    expect(enProviders).toContain("your phone may download it directly from its host, which then receives your IP address");
    expect(enProviders).toContain("for 24 hours at most, shared by all members, with no link to your account or your searches");
    expect(enProviders).toContain("with the label “Price read on the site”; it is not saved in your Wishlist");
    expect(enProviders).toContain("at most 240 price requests per hour");
    expect(enProviders).toContain("asks nothing more for 6 hours from a shop that refuses or limits these readings");
    // Le code qui rend ces phrases vraies (nombres épinglés : si l'un change, la phrase doit changer).
    const facts = readFileSync(join(__dirname, "../../backend/src/lib/shopFacts.ts"), "utf8");
    expect(facts).toContain("for (const candidate of candidates.slice(0, 3))");
    expect(readFileSync(join(__dirname, "../../backend/src/lib/rateLimits.ts"), "utf8")).toContain("productMatchOffer: { max: 240, windowMs: HOUR }");
    expect(readFileSync(join(__dirname, "../../backend/src/lib/merchantImage.ts"), "utf8")).toContain("export const HOST_PAUSE_MS = 6 * 60 * 60 * 1000;");
    expect(readFileSync(join(__dirname, "../src/lib/shop-offer.ts"), "utf8")).toContain("export const OFFER_MAX_PER_SCREEN = 24;");
    expect(fr.result.shopPrice.label).toBe("Prix lu sur le site");
    expect(en.result.shopPrice.label).toBe("Price read on the site");
  });

  // Contrôle des liens, allumé par défaut (décision du fondateur, 31 décembre 2026) : la politique le décrit, en nombres vrais.
  it("pages des boutiques — le lien des premières pièces, vérifié avant de montrer les résultats", () => {
    expect(frProviders).toContain("Juste après une recherche, par image ou avec vos mots, et avant de vous montrer les résultats, notre serveur peut aussi ouvrir, de la même façon, la page publique des premières pièces de chaque liste (8 au plus par liste, jamais une page de Google), pour vérifier leur lien");
    expect(frProviders).toContain("il télécharge la petite image de la pièce et jusqu'à 4 photos de la page, pour les comparer, sans les garder");
    expect(frProviders).toContain("Il lit d'abord le fichier «\u00a0robots.txt\u00a0» de la boutique, qui dit ce qu'un robot peut ouvrir, et le respecte.");
    expect(frProviders).toContain("dans la devise écrite par la page, avec la mention « Prix lu sur le site »");
    expect(enProviders).toContain("the public page of the first pieces of each list (at most 8 per list, never a Google page), to check their link");
    expect(enProviders).toContain("it downloads the piece's small image and up to 4 photos of the page, to compare them, without keeping them");
    expect(enProviders).toContain("It first reads the shop's “robots.txt” file, which says what a robot may open, and respects it.");
    expect(enProviders).toContain("in the currency written by the page, with the label “Price read on the site”");
    const links = readFileSync(join(__dirname, "../../backend/src/lib/resultLinks.ts"), "utf8");
    expect(links).toContain("export const LINK_CHECK_FIRST = 8;");
    expect(links).toContain("export const LINK_PHOTOS_COMPARED = 4;");
    expect(readFileSync(join(__dirname, "../../backend/src/lib/merchantImage.ts"), "utf8")).toMatch(/export const GALLERY_MEMORY_MS = 24 \* 60 \* 60 \* 1000;/);
  });

  it("pages des boutiques — refusé : l'indicatif qui dirait la lecture des prix toujours active, ou « ne télécharge pas » sans exception", () => {
    expect(frProviders).not.toContain("Il ne télécharge pas ces photos. ");
    expect(enProviders).not.toContain("It does not download these photos. ");
    expect(frProviders).not.toContain("il relève aussi le prix");
    expect(enProviders).not.toContain("it also notes the price");
    // Le prix lu n'est jamais dit enregistré dans notre base de données.
    expect(frProviders).not.toMatch(/prix[^.]*rangé avec le résultat/);
    // L'image principale est choisie pour toutes les boutiques (shopFacts.ts : verifyMainImage hors de la condition Shopify) :
    // seule la seconde adresse est dite propre à Shopify.
    expect(frProviders).not.toContain("pour une boutique Shopify, lire une seconde adresse publique de la même boutique, qui décrit le produit, pour ses photos seulement, et télécharger");
    expect(enProviders).not.toContain("for a Shopify shop, read a second public address of the same shop, which describes the product, for its photos only, and download");
  });

  // Build 9 : la pellicule est retirée de l'app (la route du serveur reste, éteinte par défaut, pour les apps installées).
  it("pellicule (build 9) — refusé : plus aucun passage sur la pellicule ; permis : l'app ne la demande plus, la route reste éteinte par défaut", () => {
    for (const gone of ["Pour une vidéo Instagram que le lecteur de l'app ne peut pas lire", "quelques images fixes de toute la vidéo", "Chaque membre peut demander au plus 20 de ces séries d'images par heure."]) expect(frVideos).not.toContain(gone);
    for (const gone of ["For an Instagram video that the app's player cannot play", "a few still images from the whole video", "Each member can request at most 20 of these sets of images per hour."]) expect(enVideos).not.toContain(gone);
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).not.toContain("quelques images fixes de la vidéo");
    expect(frProviders).not.toContain("celle dont l'app demande quelques images fixes");
    expect(enProviders).not.toContain("the one for which the app requests a few still images");
    const route = readFileSync(join(__dirname, "../../backend/src/routes/videoLinkFilmstrip.ts"), "utf8");
    expect(route).toContain("export const FILMSTRIP_MAX_FRAMES = 16;");
    // L'app ne demande plus jamais la pellicule (retirée de l'app, la route du serveur reste éteinte par défaut).
    expect(readFileSync(join(__dirname, "../src/lib/api.ts"), "utf8").replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/video-links\/filmstrip/);
    expect(readFileSync(join(__dirname, "../src/lib/filmstrip.ts"), "utf8")).not.toContain("afterUnplayable");
  });

  it("pellicule — refusé : l'indicatif (toujours active) ou une promesse de la lancer seulement au toucher de « Spotter ce moment »", () => {
    expect(frVideos).not.toContain("notre serveur prépare aussi quelques images fixes");
    expect(enVideos).not.toContain("our server also prepares a few still images");
    expect(frVideos).not.toMatch(/images fixes[^.]*quand vous touchez « Spotter ce moment »/);
  });
});

describe("fiche App Store — l'ordre des propositions", () => {
  const fiche = readFileSync(join(__dirname, "../app-store/FICHE.md"), "utf8");
  // Décision du fondateur du 30 décembre 2026 : du plus proche au moins proche, prix et stock sans effet.
  it("permis : du plus proche au moins proche", () => {
    expect(fiche).toContain("Elles vont de la plus proche à la moins proche.");
    expect(fiche).toContain("They go from the closest to the least close.");
  });
  it("refusé : l'ancienne règle, les propositions avec un prix en premier", () => {
    expect(fiche).not.toMatch(/avec un prix passent[^.]*en premier|with a price (usually )?come first/);
  });
});

// Build 7, voie B (lot « textes juridiques du build 7 ») : le lecteur de l'app (Instagram par le téléphone après
// l'accord du lecteur ; TikTok et certains reels par le relais du serveur, interrupteurs ÉTEINTS par défaut, écrit
// « peut », « selon un réglage ») ; « Mes vidéos et photos » jusqu'à 30 jours sur le téléphone ; l'image cherchée prise sur le
// téléphone. Sans nouvelle version : aucune donnée ni aucun destinataire nouveau chez nous.
describe("politique et conditions : le lecteur de l'app et « Mes vidéos et photos » (build 7)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
  const frVideos = section(privacyPolicy, "Vidéos de votre téléphone, de TikTok et d'Instagram");
  const enVideos = section(privacyPolicyEn, "Videos from your phone, TikTok and Instagram");
  const frAll = JSON.stringify(privacyPolicy);
  const enAll = JSON.stringify(privacyPolicyEn);

  it("ni nouvelle version ni nouvelle acceptation ; l'en-tête des fichiers dit le lot", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
    expect(ACCEPTED_CONSENT_VERSIONS.privacy_policy.at(-1)).toBe("projet-2026-11-05");
    expect(CONSENT_VERSIONS.analyse_video_ia).toBe("analyse-video-ia-2026-11-15");
    expect(code("src/legal/confidentialite.ts")).toContain("// Build 7, voie B (2026-12-05, lot « textes juridiques du build 7 »), toujours\n// SANS changer LEGAL_DOCUMENT_VERSIONS");
    expect(code("src/legal/confidentialite.en.ts")).toContain("// Build 7, path B (2026-12-05, \"legal texts of build 7\" lot), still WITHOUT\n// changing LEGAL_DOCUMENT_VERSIONS");
    expect(code("src/legal/conditions.ts")).toContain("// Build 7 (2026-12-05, lot « textes juridiques du build 7 »), SANS changer");
    expect(code("src/legal/conditions.en.ts")).toContain("// Build 7 (2026-12-05, \"legal texts of build 7\" lot), WITHOUT changing");
  });

  // Build 9 (lot « textes juridiques du build 9 ») : la seule lecture de la page d'Instagram par le téléphone est la
  // pré-lecture des oui/non ; aucun fichier n'est téléchargé.
  it("Instagram par le téléphone (build 9) — permis : la pré-lecture des oui/non, sans cookie ni compte, Meta reçoit l'adresse IP, seulement après l'accord ; refusé : les fichiers téléchargés", () => {
    // 1er janvier 2027 : la page est relue quand la publication ne s'affiche pas (lib/instagram-verdict.ts) ; « une fois » ne l'était plus.
    expect(frVideos).toContain("votre téléphone lit la page publique d'intégration de la publication sur le site d'Instagram, et peut la relire quelques fois tant que la publication ne s'affiche pas, sans cookie ni compte et sans afficher de page ; Meta reçoit donc votre adresse IP");
    expect(frVideos).toContain("Votre téléphone ne le fait qu'une fois votre accord donné pour Instagram (le même accord que pour son lecteur officiel) ; tant que vous ne l'avez pas donné, il ne demande rien à Instagram.");
    expect(frVideos).toContain("Aucune adresse de fichier n'est lue ni gardée, rien n'est téléchargé");
    expect(enVideos).toContain("your phone reads the post's public embed page on Instagram's website, and may read it again a few times while the post does not show, without cookies or an account and without showing a page; Meta therefore receives your IP address");
    expect(enVideos).toContain("Your phone only does this once you have given your agreement for Instagram (the same agreement as for its official player); until you have given it, it requests nothing from Instagram.");
    expect(enVideos).toContain("No file address is read or kept, nothing is downloaded");
    expect(frAll).not.toContain("puis télécharge ses fichiers chez l'hébergeur de médias de Meta");
    expect(enAll).not.toContain("then downloads its files from Meta's media host");
    expect(section(privacyPolicy, "Pourquoi, et sur quelle base")).toContain("le même accord que pour le lecteur officiel d'Instagram, donné et retiré de la même façon. Sans lui, votre téléphone ne demande rien à Instagram.");
    expect(section(privacyPolicyEn, "Why, and on what basis")).toContain("the same agreement as for Instagram's official player, given and withdrawn in the same way. Without it, your phone requests nothing from Instagram.");
    expect(section(privacyPolicy, "Transferts hors de l'Union européenne")).toContain("(et par Meta quand votre téléphone lit la page d'intégration d'une publication Instagram)");
    expect(section(privacyPolicyEn, "Transfers outside the European Union")).toContain("(and by Meta when your phone reads the embed page of an Instagram post)");
    expect(frAll).not.toContain("demande à Instagram une publication pour le lecteur de l'app");
    // Le code : la seule lecture de la page d'Instagram par le téléphone est la pré-lecture des oui/non (aucun fichier
    // téléchargé) — aucun cookie, l'agent de Safari seulement, rien hors de l'iPhone.
    const precheck = code("src/lib/instagram-precheck.ts");
    expect(precheck).toContain('credentials: "omit",');
    expect(precheck).toContain('headers: { Accept: "text/html", "User-Agent": INSTAGRAM_EMBED_USER_AGENT },');
    expect(precheck).toContain('if (Platform.OS !== "ios") return IG_UNREACHABLE;');
    expect(code("src/lib/instagram-fetch.ts").replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/fetchInstagramMedia|downloadFileAsync/);
  });

  // Build 9 : le relais est retiré de l'app (les routes du serveur restent, éteintes par défaut, pour les apps installées).
  it("relais du serveur (build 9) — refusé : plus aucun passage sur le relais ; permis : l'app ne l'appelle plus, ses interrupteurs ne s'allument que par \"true\"", () => {
    for (const gone of ["aller chercher lui-même la vidéo ou les photos publiques", "2 minutes au plus", "Chaque membre peut ouvrir ainsi au plus 30 publications par heure."]) expect(frAll).not.toContain(gone);
    for (const gone of ["fetch the public video or photos itself", "for 2 minutes at most", "Each member can open at most 30 posts per hour in this way."]) expect(enAll).not.toContain(gone);
    expect(section(privacyPolicy, "Combien de temps")).not.toContain("en mémoire de notre service vidéo");
    expect(section(privacyPolicyEn, "How long")).not.toContain("in our video service's memory");
    const serverEnv = readFileSync(join(__dirname, "../../backend/src/env.ts"), "utf8");
    for (const name of ["VIDEO_LINK_MEDIA_ENABLED", "VIDEO_LINK_MEDIA_INSTAGRAM_ENABLED"]) {
      expect(serverEnv, name).toMatch(new RegExp(`${name}: z\\s*\\.string\\(\\)\\s*\\.optional\\(\\)\\s*\\.transform\\(\\(value\\) => value === "true"\\)`));
    }
    expect(code("src/lib/api.ts").replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/video-links\/media|requestVideoLinkMedia/);
  });

  it("relais du serveur — refusé : l'indicatif (toujours actif) ou une conservation", () => {
    expect(frAll).not.toContain("notre serveur va chercher lui-même la vidéo");
    expect(enAll).not.toContain("our server fetches the public video or photos itself");
    expect(frVideos).not.toMatch(/relais[^.]*garde/);
  });

  it("« Mes vidéos et photos » (build 9) — permis : la trace et la copie du moment spotté, jusqu'à 30 jours, cache hors iCloud, propre au compte, retraits et plafonds du code", () => {
    expect(frVideos).toContain("l'adresse publique de la publication (sans paramètre de suivi), sa plateforme, le nom du compte qui l'a publiée s'il est connu, le moment de la vidéo (au dixième de seconde) ou le numéro de la photo, l'identifiant et la date de la recherche, l'adresse de la photo de boutique de la première pièce trouvée, et une copie de l'image sur laquelle vous avez entouré la pièce (la « copie du moment spotté »), faite par l'app sur votre téléphone.");
    expect(frVideos).toContain("L'app ne garde jamais la vidéo ni les photos de la publication, ni l'adresse de leurs fichiers.");
    expect(frVideos).toContain("dans un dossier de cache de l'app, propre à votre compte et exclu des sauvegardes iCloud ; rien n'en est envoyé à nos serveurs ni montré aux autres membres.");
    expect(frVideos).toContain("quand vous touchez « Retirer de “Mes vidéos et photos” » (appui long sur la publication) ou « Effacer “Mes vidéos et photos” » (Réglages → Vos données), quand vous effacez tout l'historique de vos recherches, quand vous effacez une recherche (son moment, et la publication si c'était la seule recherche qui restait liée), quand vous supprimez votre compte, et quand un autre compte se connecte sur ce téléphone. Quand vous vous déconnectez, elles restent sur ce téléphone, invisibles, et réapparaissent quand vous vous reconnectez avec le même compte.");
    expect(frVideos).toContain("L'app garde au plus 40 publications et 50 moments par publication ; elle ne garde pas une copie de plus de 20 Mo, ni aucune copie quand la place libre du téléphone descendrait sous 200 Mo, et au-delà de 200 Mo de copies, celles des moments les plus anciens partent d'abord (le moment reste, sans image).");
    expect(enVideos).toContain("and a copy of the image on which you circled the piece (the “copy of the spotted moment”), made by the app on your phone.");
    expect(enVideos).toContain("The app never keeps the post's video or photos, nor the address of their files.");
    expect(enVideos).toContain("in a cache folder of the app, specific to your account and excluded from iCloud backups; nothing from it is sent to our servers or shown to other members.");
    expect(enVideos).toContain("when you tap “Remove from ‘My videos and photos’” (long press on the post) or “Clear ‘My videos and photos’” (Settings → Your data), when you erase your whole search history, when you erase a search (its moment, and the post if it was the only search still linked to it), when you delete your account, and when another account signs in on this phone. When you sign out, they stay on this phone, hidden, and reappear when you sign back in with the same account.");
    expect(enVideos).toContain("The app keeps at most 40 posts and 50 moments per post; it does not keep a copy of more than 20 MB, nor any copy when the phone's free space would fall below 200 MB, and beyond 200 MB of copies, those of the oldest moments go first (the moment stays, without an image).");
    expect(section(privacyPolicy, "Vos droits")).toContain("Retirer une publication de « Mes vidéos et photos », avec ses moments et leurs copies (app iPhone) : appui long sur elle, puis « Retirer de “Mes vidéos et photos” » ; toutes à la fois : Réglages → Vos données (« Effacer “Mes vidéos et photos” »).");
    expect(section(privacyPolicyEn, "Your rights")).toContain("Remove a post from “My videos and photos”, with its moments and their copies (iPhone app): long press on it, then “Remove from ‘My videos and photos’”; all at once: Settings → Your data (“Clear ‘My videos and photos’”).");
    // Refusé : les plafonds et le libellé des vidéos gardées des builds 7-8.
    for (const gone of ["Retirer toutes les vidéos gardées", "publication de plus de 100 Mo", "sous 2 Go", "400 Mo"]) expect(frAll).not.toContain(gone);
    for (const gone of ["Remove all kept videos", "post of more than 100 MB", "below 2 GB", "400 MB"]) expect(enAll).not.toContain(gone);
    // Les libellés cités sont ceux de l'app (build 9 : les traces).
    expect(fr.retrouverPieces.library.title).toBe("Mes vidéos et photos");
    expect(fr.retrouverPieces.library.removeAction).toBe("Retirer de « Mes vidéos et photos »");
    expect(fr.retrouverPieces.library.traces.settingsEntry).toBe("Effacer « Mes vidéos et photos »");
    expect(en.retrouverPieces.library.title).toBe("My videos and photos");
    expect(en.retrouverPieces.library.removeAction).toBe("Remove from “My videos and photos”");
    expect(en.retrouverPieces.library.traces.settingsEntry).toBe("Clear “My videos and photos”");
    // Les nombres du code.
    const rules = code("src/lib/media-library-rules.ts");
    expect(rules).toContain("export const TRACE_TTL_MS = 30 * DAY_MS;");
    expect(rules).toContain("export const TRACE_MAX_ENTRIES = 40;");
    expect(rules).toContain("export const TRACE_MAX_MOMENTS = 50;");
    expect(rules).toContain("export const MOMENT_IMAGE_MAX_BYTES = 20 * MB;");
    expect(rules).toContain("export const MOMENT_IMAGES_MAX_BYTES = 200 * MB;");
    expect(rules).toContain("export const MOMENT_MIN_FREE_BYTES = 200 * MB;");
    expect(rules).not.toMatch(/LIBRARY_MAX_BYTES|ENTRY_MAX_BYTES|export const MIN_FREE_BYTES/);
    // Build 11 (décision B du fondateur du 15 décembre 2026) : la suppression du compte retire tout ; la simple
    // déconnexion garde « Mes vidéos et photos » sur le téléphone, jusqu'au retour du même compte.
    expect(code("src/lib/auth-context.tsx")).toContain("if (erasePhone) await keepOnlyOwner(null).catch(() => {});");
    expect(code("src/app/(app)/settings.tsx")).toContain("<DeleteAccountSection onDeleted={signOutAfterDeletion} />");
  });

  it("« Mes vidéos et photos » — refusé : une durée fixe promise, ou une copie sur nos serveurs ou dans iCloud", () => {
    expect(frAll).not.toContain("gardées 30 jours sur votre téléphone");
    expect(enAll).not.toContain("kept for 30 days on your phone");
    expect(frVideos).not.toContain("sauvegardée dans iCloud");
    expect(frAll).not.toContain("copie temporaire de la vidéo, effacée dès que vous quittez la recherche");
    expect(enAll).not.toContain("temporary copy of the video, deleted as soon as you leave the search");
  });

  it("l'image cherchée (build 9) — permis : prise sur le téléphone dans le lecteur officiel (redessin, à défaut le script, à défaut la capture), aucune image demandée ; refusé : le fichier téléchargé, le lecteur de Spotto", () => {
    expect(frVideos).toContain("l'app prend sur votre téléphone une image de ce que le lecteur affiche, et la pose à sa place pour que vous puissiez entourer la pièce directement dessus.");
    expect(frVideos).toContain("l'iPhone redessine lui-même la page du lecteur (une fonction d'iOS) ; si cela ne suffit pas, un petit script de l'app, présent dans la page du lecteur de TikTok ou d'Instagram, recopie un court instant l'image arrêtée de la vidéo par-dessus la vidéo, le temps que l'app en prenne une photo, puis la retire, sans relire cette image ni rien envoyer ; si aucune méthode ne donne une image utilisable, l'app vous propose de faire une capture d'écran.");
    expect(frVideos).toContain("Aucune image n'est demandée à TikTok, à Meta ou à notre serveur pour cela, et aucune n'est prise quand l'app n'est pas au premier plan.");
    expect(enVideos).toContain("the app takes on your phone an image of what the player shows, and places it in the player's spot so that you can circle the piece directly on it.");
    expect(enVideos).toContain("No image is requested from TikTok, Meta or our server for this, and none is taken when the app is not in the foreground.");
    expect(frAll).not.toContain("dans le fichier gardé sur votre téléphone");
    expect(enAll).not.toContain("from the file kept on your phone");
    expect(frAll).not.toContain("quand le lecteur de Spotto ne peut pas afficher la publication");
    expect(enAll).not.toContain("when Spotto's player cannot show the post");
    // Le code : redessin, puis canevas, puis capture ; jamais une relecture des pixels par le script.
    expect(code("src/lib/player-capture-rules.ts")).toContain("| { error: \"needs_screenshot\" | \"inactive\" | \"cancelled\" };");
    expect(code("src/lib/player-canvas.ts").replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/getImageData|toDataURL|toBlob/);
  });

  it("conditions (build 9) : les publications vues dans le lecteur officiel et la copie du moment restent à leurs auteurs, à usage privé, jamais téléchargées ; refusé : une permission de les partager", () => {
    const frTerms = section(termsOfUse, "Propriété intellectuelle");
    const enTerms = section(termsOfUseEn, "Intellectual property");
    expect(frTerms).toContain("que l'app iPhone affiche dans le lecteur officiel de la plateforme, et la copie du moment spotté que l'app garde jusqu'à 30 jours sur votre téléphone (« Mes vidéos et photos »), appartiennent à leurs auteurs. Elles ne servent qu'à vous laisser chercher une pièce, pour vous seul : Spotto ne les télécharge pas");
    expect(enTerms).toContain("that the iPhone app shows in the platform's official player, and the copy of the spotted moment that the app keeps on your phone for up to 30 days (“My videos and photos”), belong to their authors. They only serve to let you look for a piece, for you alone: Spotto does not download them");
    expect(frTerms).not.toContain("affiche dans son lecteur et garde jusqu'à 30 jours");
    expect(enTerms).not.toContain("shows in its player and keeps on your phone");
    expect(frTerms).not.toMatch(/vous pouvez (les )?partager/);
    expect(enTerms).not.toMatch(/you (can|may) share them/);
  });

  // Corrections après relecture (lot 9) : effacement réel au 30e jour, image
  // prise dans le lecteur de l'app, « la seule recherche qui restait liée »,
  // nom du compte « quand il est connu ».
  it("« Mes vidéos et photos », après 30 jours — permis : plus montrées, effacées au lancement suivant ; refusé : un effacement promis au 30e jour", () => {
    expect(frVideos).toContain("30 jours après la recherche, ces informations ne sont plus montrées ni utilisées, et elles sont effacées du téléphone au lancement suivant de l'app, quand l'accueil s'affiche ; iOS peut aussi vider ce dossier plus tôt quand la place manque.");
    expect(enVideos).toContain("30 days after the search, this information is no longer shown or used, and it is deleted from the phone the next time the app is launched, when the home screen appears; iOS may also empty this folder earlier when space runs short.");
    expect(section(privacyPolicy, "Combien de temps")).toContain("Le lien, le moment et la copie du moment spotté gardés dans « Mes vidéos et photos » : sur votre téléphone seulement ; plus montrés ni utilisés 30 jours après la recherche, effacés au lancement suivant de l'app (voir");
    expect(section(privacyPolicyEn, "How long")).toContain("The link, the moment and the copy of the spotted moment kept in “My videos and photos”: on your phone only; no longer shown or used 30 days after the search, deleted the next time the app is launched (see");
    expect(frAll).not.toContain("retirées au plus tard 30 jours");
    expect(frAll).not.toContain("sur votre téléphone seulement, 30 jours au plus");
    expect(frAll).not.toContain("le temps de votre visite");
    expect(enAll).not.toContain("removed at the latest 30 days");
    expect(enAll).not.toContain("on your phone only, for 30 days at most");
    expect(enAll).not.toContain("used for your visit");
    // Le code : l'expiration ne fait que cacher ; l'effacement vient du ménage des traces, une fois par lancement, depuis l'accueil.
    expect(code("src/lib/media-library.ts")).toContain("if (!enabled || !owner || tracesSweptFor === owner) return;");
    expect(code("src/components/my-videos-row.tsx")).toContain("const timer = setTimeout(() => void sweep(userId), SWEEP_DELAY_MS);");
  });

  it("effacer une recherche — permis : son moment, et la publication si c'était « la seule recherche qui lui restait liée » ; refusé : « la dernière recherche faite »", () => {
    expect(section(privacyPolicy, "Combien de temps")).toContain("et effacer une recherche retire son moment, et la publication si c'était la seule recherche qui lui restait liée.");
    expect(section(privacyPolicyEn, "How long")).toContain("and erasing a search removes its moment, and the post if it was the only search still linked to it.");
    expect(frAll).not.toContain("la dernière recherche faite sur l'une d'elles");
    expect(enAll).not.toContain("the last search made on one of them");
    // Build 9 : la même règle pour les traces — la publication part avec la seule recherche qui lui restait liée.
    expect(code("src/lib/media-library-rules.ts")).toContain("if (moments.length > 0) entries.push({ ...entry, moments });");
  });

  it("l'image prise dans le lecteur officiel (build 9) — permis : une seule image posée à la fois, ses moments d'effacement réels, lancement suivant compris ; refusé : « jusqu'à ce qu'iOS le vide »", () => {
    expect(frVideos).toContain("Une seule image non cherchée existe à la fois : elle est effacée à la prise suivante, quand la lecture reprend, quand vous changez de moment ou de photo et quand vous quittez l'écran.");
    expect(frVideos).toContain("L'image cherchée reste ensuite sur votre téléphone, dans le cache de l'app, pour que vous puissiez entourer une autre pièce sur la même image, et elle en est effacée quand vous fermez les résultats ou commencez une autre recherche, ou, si l'app est fermée entre-temps, à son lancement suivant.");
    expect(enVideos).toContain("Only one image that has not been searched exists at a time: it is deleted at the next capture, when playback resumes, when you change moment or photo and when you leave the screen.");
    expect(enVideos).toContain("The searched image then stays on your phone, in the app's cache, so that you can circle another piece on the same image, and it is deleted from it when you close the results or start another search, or, if the app is closed in the meantime, when it is next opened.");
    expect(frAll).not.toContain("effacée comme celle prise dans le lecteur officiel");
    expect(enAll).not.toContain("deleted from it like the one taken in the official player");
    expect(frAll).not.toContain("jusqu'à ce qu'iOS le vide");
    expect(enAll).not.toContain("until iOS empties it");
    // Vrai du code (build 9) : l'image du lecteur officiel est écrite par le module natif dans le dossier que le
    // lancement vide ; l'image posée non cherchée part à la reprise, à un saut, à la sortie de l'écran ; la cherchée à « Fermer ».
    expect(code("src/lib/player-snapshot-files.ts")).toContain('export const PLAYER_SNAPSHOT_FOLDER = "lecteur-instantane";');
    expect(code("src/app/_layout.tsx")).toContain("useEffect(clearPlayerSnapshots, [])");
    expect(code("src/components/official-spot.tsx")).toContain("capturer.clear();");
  });

  it("conditions et notes Apple — permis : le nom du compte « quand il est connu » ; refusé : affiché sans réserve", () => {
    const frTerms = section(termsOfUse, "Propriété intellectuelle");
    const enTerms = section(termsOfUseEn, "Intellectual property");
    // Relecture finale : « pendant que vous regardez la publication » — une fois la pièce entourée, le lien « Ouvrir dans… »
    // laisse la place à la recherche (components/native-spot.tsx) ; refusé : affiché sans réserve de moment.
    expect(frTerms).toContain("et le nom du compte qui les a publiées, quand il est connu, ainsi qu'un lien pour les ouvrir sur la plateforme restent affichés pendant que vous regardez la publication.");
    expect(enTerms).toContain("and the name of the account that published them, when known, and a link to open them on the platform stay displayed while you watch the post.");
    expect(frTerms).not.toContain("sur la plateforme restent affichés.");
    expect(enTerms).not.toContain("on the platform stay displayed.");
    expect(frTerms).not.toContain("le nom du compte qui les a publiées ainsi qu'un lien");
    expect(enTerms).not.toContain("the name of the account that published them and a link");
    const notes = code("app-store/NOTES-VALIDATION.md");
    expect(notes).toContain("the creator's name when known and a link to the original stay visible while the post is viewed.");
    expect(notes).toContain("le nom du compte (quand il est connu) et « Open in Instagram / TikTok » restent affichés pendant que l'on regarde la publication");
    expect(notes).not.toContain("a link to the original stay visible.");
    // Vrai du code (build 9, lecteur officiel) : le lien « Ouvrir dans… » est sur la ligne du compte, avant d'entourer.
    expect(code("src/components/official-spot.tsx")).toContain("{t.player.openIn(platformName)}");
    expect(notes).not.toContain("the creator's name and a link to the original stay visible");
  });

  it("Réglages du lecteur : la règle dite est celle du téléphone (le relais du serveur peut charger une vidéo TikTok sans Lecture)", () => {
    expect(fr.player.settings.none).toBe("Votre téléphone ne charge aucune vidéo chez TikTok ou Instagram tant que vous n'avez pas touché Lecture.");
    expect(en.player.settings.none).toBe("Your phone loads no video from TikTok or Instagram until you tap Play.");
    expect(fr.player.settings.withdrawnPlay).toBe("Accord retiré : votre téléphone ne chargera la prochaine vidéo chez TikTok ou Instagram que si vous touchez Lecture.");
    expect(en.player.settings.withdrawnPlay).toBe("Consent withdrawn: your phone will only load the next video from TikTok or Instagram if you tap Play.");
    expect(fr.player.settings.on).not.toContain("dans leur lecteur officiel");
    expect(en.player.settings.on).not.toContain("in their official player");
  });
});

// Build 9 (lot « textes juridiques du build 9 », 2026-12-09) : les lecteurs officiels de TikTok et d'Instagram, plus
// aucun téléchargement (règle Apple 5.2.3) ; le script de la carte d'Instagram (toucher simulé du carrousel compris) ;
// la pré-lecture des oui/non ; l'image prise sur le téléphone ; la copie du moment spotté ; les pièces déjà trouvées
// (lien certain, lien probable) ; la catégorie tirée des mots d'iOS (une possibilité) ; les traceurs des lecteurs.
// Toujours sans nouvelle version ni nouvelle acceptation (consigne du fondateur).
describe("politique et conditions : les lecteurs officiels, sans aucun téléchargement (build 9)", () => {
  const section = (doc: LegalDocument, title: string) => {
    const found = doc.sections.find((s) => s.title === title);
    expect(found, title).toBeDefined();
    return found!.blocks.flat().join("\n");
  };
  const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
  const noComments = (source: string) => source.replace(/^\s*\/\/.*$/gm, "");
  const VIDEOS = "Vidéos de votre téléphone, de TikTok et d'Instagram";
  const VIDEOS_EN = "Videos from your phone, TikTok and Instagram";
  const frVideos = section(privacyPolicy, VIDEOS);
  const enVideos = section(privacyPolicyEn, VIDEOS_EN);
  const frAll = JSON.stringify(privacyPolicy);
  const enAll = JSON.stringify(privacyPolicyEn);

  it("ni nouvelle version ni nouvelle acceptation ; l'en-tête des quatre fichiers dit le lot", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
    expect(ACCEPTED_CONSENT_VERSIONS.privacy_policy.at(-1)).toBe("projet-2026-11-05");
    expect(LEGAL_DOCUMENT_VERSIONS.terms).toBe("projet-2026-09-25");
    expect(code("src/legal/confidentialite.ts")).toContain("// Build 9, lecteurs officiels (2026-12-09, lot « textes juridiques du build 9 »),\n// toujours SANS changer LEGAL_DOCUMENT_VERSIONS");
    expect(code("src/legal/confidentialite.en.ts")).toContain("// Build 9, official players (2026-12-09, \"legal texts of build 9\" lot), still WITHOUT\n// changing LEGAL_DOCUMENT_VERSIONS");
    expect(code("src/legal/conditions.ts")).toContain("// Build 9 (2026-12-09, lot « textes juridiques du build 9 »), SANS changer");
    expect(code("src/legal/conditions.en.ts")).toContain("// Build 9 (2026-12-09, \"legal texts of build 9\" lot), WITHOUT changing");
  });

  it("lecteur officiel — permis : chargé par TikTok ou Meta eux-mêmes, rien de téléchargé par l'app ni par nos serveurs ; refusé : le lecteur de Spotto qui téléchargeait", () => {
    expect(frVideos).toContain("c'est lui qui charge la vidéo ou les photos, directement chez TikTok ou chez Meta");
    expect(frVideos).toContain("Ni l'app ni nos serveurs ne téléchargent la vidéo ou les photos de la publication.");
    expect(enVideos).toContain("it is the player that loads the video or photos, directly from TikTok or Meta");
    expect(section(privacyPolicy, "En bref")).toContain("ni l'app ni nos serveurs ne téléchargent la vidéo ou les photos.");
    expect(section(privacyPolicyEn, "In short")).toContain("neither the app nor our servers download the video or photos.");
    for (const gone of ["l'app peut aller chercher la vidéo ou les photos de la publication", "Le lecteur de Spotto", "Gardées sur votre téléphone, jusqu'à 30 jours : la vidéo ou les photos", "hébergeur de médias de Meta"]) expect(frAll).not.toContain(gone);
    for (const gone of ["the app may fetch the post's video or photos", "Spotto's player", "Kept on your phone, for up to 30 days: the video or photos", "Meta's media host"]) expect(enAll).not.toContain(gone);
    // Le code : l'iPhone ouvre le lecteur officiel ; plus aucun téléchargement de média dans l'app.
    expect(code("src/app/(app)/spot/lecteur.tsx")).toContain("<OfficialGate key={url} url={url} platform={platform} search={search} />");
    for (const path of ["src/lib/api.ts", "src/lib/media-library.ts", "src/components/official-gate.tsx", "src/components/official-spot.tsx"]) expect(noComments(code(path)), path).not.toMatch(/downloadFileAsync|requestVideoLinkMedia|videoLinkMediaFile/);
  });

  it("Instagram — permis : le script décrit franchement (lecture, pause, saut, plein cadre du build 10 avec l'en-tête d'Instagram caché, logo et compte dessinés par l'app, flèches touchées par le script), coupé par un réglage du serveur", () => {
    expect(frVideos).toContain("Ce script lance, arrête et déplace la vidéo ; il montre la vidéo ou la photo sur tout le cadre du lecteur et cache le reste de la carte d'Instagram (son en-tête, son bas et son icône de lecture) ; l'app affiche à la place ses commandes et, sur le cadre, le logo d'Instagram et le nom du compte, avec le bouton « Ouvrir dans Instagram » sous le lecteur ; pour une publication de plusieurs photos ou vidéos, il touche lui-même les flèches d'Instagram pour passer de l'une à l'autre.");
    expect(enVideos).toContain("This script starts, stops and moves the video; it shows the video or photo over the whole frame of the player and hides the rest of Instagram's card (its header, its bottom and its play icon); in their place the app shows its controls and, on the frame, Instagram's logo and the account name, with the “Open in Instagram” button below the player; for a post with several photos or videos, it taps Instagram's arrows itself to go from one to the next.");
    // Relecture du build 10 : plus jamais « en-tête gardé » (le code le cache : fullFrame), et le code dessine bien le logo et le compte.
    // La pause d'une vidéo TikTok, dans l'app iPhone, est faite par le téléphone sous une image figée (module natif).
    expect(frVideos).toContain("dans l'app iPhone, seule la pause d'une vidéo est faite par le téléphone lui-même, qui arrête la vidéo et pose par-dessus une image figée du lecteur, cachant les vidéos suggérées de TikTok jusqu'à la reprise ;");
    expect(enVideos).toContain("in the iPhone app, only pausing a video is done by the phone itself, which stops the video and lays a still image of the player over it, hiding TikTok's suggested videos until playback resumes;");
    expect(code("modules/spotto-player-snapshot/ios/SpottoPlayerSnapshotModule.swift")).toContain("webView.pauseAllMediaPlayback(completionHandler: nil)");
    expect(frAll).not.toContain("garde visible l'en-tête d'Instagram");
    expect(enAll).not.toContain("keeps Instagram's header visible");
    expect(code("src/lib/instagram-frame-script.ts")).toContain("  fullFrame: true,");
    expect(code("src/components/official-stage.tsx")).toContain("<InstagramGlyph />");
    expect(code("src/i18n/fr.ts")).toContain("openIn: (platform: string) => `Ouvrir dans ${platform}`,");
    expect(frVideos).toContain("jamais l'adresse d'un fichier, la légende, les « j'aime » ni les commentaires");
    expect(frVideos).toContain("Si ces commandes ne peuvent pas fonctionner, ou selon un réglage de notre serveur, l'app montre à la place la publication telle qu'Instagram l'affiche, avec un bouton pour figer l'image et y entourer la pièce.");
    expect(frAll).not.toContain("l'en-tête, la légende et les liens d'Instagram sont alors cachés");
    expect(enAll).not.toContain("Instagram's header, caption and links are then hidden");
    // Le code : le clic programmé sur la flèche, et le coupe-circuit du serveur qui ne peut que couper.
    expect(code("src/lib/instagram-frame-script.ts")).toContain("try { button.click(); } catch (error) {}");
    expect(code("../backend/src/env.ts")).toMatch(/INSTAGRAM_CONTROLS_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value !== "false"\)/);
  });

  it("pièces déjà trouvées — permis : tout de suite depuis le lecteur (depuis la mise en ligne de ce texte), sinon deux membres ou une confirmation ; la conséquence pour un lien peu partagé ; jamais les résultats des mots ; refusé : la règle des deux membres seule", () => {
    expect(frVideos).toContain("Une pièce trouvée par une recherche lancée depuis le lecteur officiel de l'app, depuis la mise en ligne de cette version de la politique, peut être montrée tout de suite, dès la première personne qui l'a trouvée.");
    expect(frVideos).toContain("ou quand la personne qui les a trouvées a touché « C'est bien cette pièce » sur ses résultats.");
    expect(frVideos).toContain("Conséquence : pour une vidéo dont peu de personnes ont le lien, par exemple une vidéo envoyée à un proche, quelqu'un qui l'ouvre peut deviner, en voyant une pièce apparaître, qu'une autre personne qui a ce lien l'a cherchée, sans jamais savoir qui.");
    expect(frVideos).toContain("Les résultats trouvés avec vos mots ne sont jamais montrés aux autres membres.");
    expect(enVideos).toContain("A piece found by a search started from the app's official player, since this version of the policy went online, may be shown at once, from the first person who found it.");
    expect(enVideos).toContain("As a result: for a video whose link few people have, for example a video sent to someone close to you, someone who opens it may guess, on seeing a piece appear, that another person who has this link searched for it, without ever knowing who.");
    expect(enVideos).toContain("Results found with your words are never shown to other members.");
    expect(section(privacyPolicy, "En bref")).toContain("tout de suite quand la recherche est partie du lecteur de l'app, sinon une fois trouvées par au moins deux membres ou confirmées par la personne qui les a trouvées.");
    expect(frAll).not.toContain("une fois trouvées par au moins deux membres, et jamais avec le nom");
    expect(frAll).not.toContain("une recherche isolée n'est jamais visible des autres");
    expect(enAll).not.toContain("a single search is never visible to others");
    // Le code : « tout de suite » n'existe qu'à partir d'une date postérieure à la mise en ligne de ce texte (dans le code
    // depuis le 9 décembre 2026, en ligne avec certitude depuis le 22) et à la décision du fondateur (26 décembre 2026) ;
    // la date ne fait rien sans le réglage du serveur, éteint par défaut, ni tant que les builds 6 à 8 (qui affichent
    // l'ancienne promesse) sont encore admis.
    const found = code("../backend/src/lib/videoFoundPieces.ts");
    expect(found).toContain('export const CERTAIN_SOURCES = ["tiktok_player", "instagram_player"] as const;');
    expect(found).toContain('export const CERTAIN_RULE: { since: string | null } = { since: "2026-12-27T00:00:00.000Z" };');
    expect(found).toContain("export const FIRST_MEMBER_MIN_BUILD = 9;");
    expect(found).toContain("if (day === null || CERTAIN_RULE.since === null || (env.APP_MIN_IOS_BUILD ?? 0) < FIRST_MEMBER_MIN_BUILD) return null;");
    expect(found).toContain("return Date.parse(day) > Date.parse(CERTAIN_RULE.since) ? day : CERTAIN_RULE.since;");
  });

  it("catégorie tirée des mots d'iOS — permis : une possibilité, une seule catégorie d'une liste fermée, toute l'image d'iOS et rien d'écrit, les mots restent sur le téléphone ; refusé : l'indicatif sans condition", () => {
    expect(frVideos).toContain("L'app peut alors déduire des mots d'iOS une catégorie de vêtement ou d'accessoire, prise dans une liste fermée (par exemple « sac » ou « robe »). Quand cette fonction est active, seule cette catégorie est envoyée avec l'image, et seulement quand la recherche porte sur toute l'image remise par iOS et que vous n'avez rien écrit pour préciser la pièce ;");
    expect(frVideos).toContain("Les mots d'iOS eux-mêmes restent sur votre téléphone.");
    expect(enVideos).toContain("The app may then infer from the iOS words a clothing or accessory category, taken from a closed list (for example “bag” or “dress”). When this feature is active, only this category is sent with the image, and only when the search covers the whole image handed over by iOS and you have written nothing to name the piece;");
    expect(enVideos).toContain("The iOS words themselves stay on your phone.");
    expect(section(privacyPolicy, "Nos prestataires et les services tiers")).toContain("et, le cas échéant, la catégorie de pièce déduite des mots d'iOS (un seul mot d'une liste fermée)");
    expect(frAll).not.toContain("L'app déduit des mots d'iOS");
    expect(enAll).not.toContain("The app infers from the iOS words");
    // Le code : éteint dans ce build (une possibilité), et jamais quand la personne a écrit la pièce.
    expect(code("src/lib/spot-flags.ts")).toContain("export const CAPTURE_CATEGORY_SENT = false;");
    expect(code("src/lib/capture-category.ts")).toContain('if ((draft.words?.trim() ?? "") !== "") return null;');
    expect(code("../backend/src/env.ts")).toMatch(/LENS_CATEGORY_ENABLED: z\s*\.string\(\)\s*\.optional\(\)\s*\.transform\(\(value\) => value === "true"\)/);
  });

  it("traceurs des lecteurs — permis : un espace de navigation privé, rien d'écrit sur le téléphone ; statistiques du lecteur sans publication ni image", () => {
    const device = section(privacyPolicy, "Sur votre téléphone ou dans votre navigateur");
    expect(device).toContain("L'app les ouvre dans un espace de navigation privé, propre à l'app : ce qu'ils déposent reste en mémoire, n'est pas écrit sur votre téléphone, n'est partagé ni avec Safari ni avec les apps TikTok ou Instagram, et n'est pas gardé une fois le lecteur fermé. Spotto ne lit pas ces traceurs.");
    expect(section(privacyPolicyEn, "On your phone or in your browser")).toContain("The app opens them in a private browsing space of its own: what they set stays in memory, is not written to your phone, is shared neither with Safari nor with the TikTok or Instagram apps, and is not kept once the player is closed. Spotto does not read these trackers.");
    const player = code("src/components/embedded-player.tsx");
    expect(player).toContain("        incognito\n        sharedCookiesEnabled={false}");
    // Statistiques : ce que comptent les événements du build 9, jamais la publication, le compte, l'instant ni l'image.
    const data = section(privacyPolicy, "Les données que nous utilisons");
    expect(data).toContain("Jamais l'adresse ou le contenu de la publication, le nom du compte, le moment de la vidéo, l'image, les mots d'iOS ni la catégorie elle-même.");
    expect(section(privacyPolicyEn, "The data we use")).toContain("Never the address or content of the post, the account name, the moment in the video, the image, the iOS words or the category itself.");
    const events = code("src/lib/analytics-events.ts");
    for (const name of ["player_capture:", "player_error:", "player_zoom:", "ig_playability:", "ig_not_playable_action:", "visual_capture_opened:"]) expect(events).toContain(name);
  });

  it("la copie du moment spotté — permis : une copie faite sur le téléphone, jamais envoyée ; le code copie, ne télécharge rien", () => {
    const library = noComments(code("src/lib/media-library.ts"));
    expect(library).toContain("source.copySync(new File(folder, name));");
    expect(library).not.toMatch(/fetch\(|downloadFileAsync|uploadAsync/);
    expect(frVideos).toContain("pour cela, l'app pose sur le lecteur une copie temporaire de cette image, effacée comme l'image prise dans le lecteur.");
    expect(enVideos).toContain("to do so, the app places a temporary copy of this image on the player, deleted like the image taken in the player.");
  });
});

// Build 11, lot réactions (migration 0060 ; croquis 12 « Réactions », validé par le fondateur le 14 décembre 2026) :
// seule la phrase « aimer un message » de « Qui peut voir quoi » change, sans nouvelle version (relecture de l'avocat
// à la publication, comme les lots précédents).
describe("politique : réactions aux messages (build 11)", () => {
  const code = (path: string) => readFileSync(join(__dirname, "..", path), "utf8");
  const frAll = JSON.stringify(privacyPolicy);
  const enAll = JSON.stringify(privacyPolicyEn);

  it("ni nouvelle version ni nouvelle acceptation ; l'en-tête des deux fichiers dit le lot et la relecture de l'avocat", () => {
    expect(LEGAL_DOCUMENT_VERSIONS.privacy_policy).toBe("projet-2026-11-05");
    expect(ACCEPTED_CONSENT_VERSIONS.privacy_policy.at(-1)).toBe("projet-2026-11-05");
    expect(LEGAL_DOCUMENT_VERSIONS.terms).toBe("projet-2026-09-25");
    expect(code("src/legal/confidentialite.ts")).toContain(
      "// Build 11 (2026-12-14), toujours SANS changer LEGAL_DOCUMENT_VERSIONS (consigne du fondateur ; la date affichée\n// changera avec la version, à la publication, après relecture de l'avocat) : les réactions aux messages"
    );
    expect(code("src/legal/confidentialite.en.ts")).toContain(
      "// Build 11 (2026-12-14), still WITHOUT changing LEGAL_DOCUMENT_VERSIONS (founder's instruction; the date shown will\n// change with the version, on publication, after the lawyer's review): reactions to messages"
    );
  });

  it("permis : réagir à un message (cœur ou autre réaction) ; refusé : « aimer un message », seul, qui ne dit plus tout", () => {
    expect(frAll).toContain("Dans une conversation, vous pouvez réagir à un message (cœur ou autre réaction), y répondre, envoyer une publication et supprimer vos propres messages.");
    expect(enAll).toContain("In a conversation you can react to a message (a heart or another reaction), reply to it, send a post and delete your own messages.");
    expect(frAll).not.toContain("vous pouvez aimer un message");
    expect(enAll).not.toContain("you can like a message");
  });
});

// Point 4 de l'avocat (30 décembre 2026) : les conditions disent ce que l'app fait déjà d'un signalement, d'un retrait et d'une suspension.
describe("conditions d'utilisation : signaler, motif, contester", () => {
  const read = (path: string) => readFileSync(join(__dirname, "../..", path), "utf8");
  const section = (doc: LegalDocument, title: string) => doc.sections.find((part) => part.title === title)!.blocks.flat().join("\n");

  it("français et anglais : tout ce qui se signale, le motif donné, où contester ; plus de passage à compléter sur ce point", () => {
    const fr = section(termsOfUse, "Signaler, bloquer, modérer");
    for (const part of ["une publication, un commentaire, un compte, une pièce reçue, un message ou une collection", "L'app vous confirme l'envoi", "prévenue dans l'app, avec le motif", "Pour contester une décision, écrivez-nous"]) expect(fr, part).toContain(part);
    const en = section(termsOfUseEn, "Reporting, blocking, moderation");
    for (const part of ["a post, a comment, an account, a piece you received, a message or a collection", "The app confirms that your report was sent", "told in the app, with the reason", "To contest a decision, write to us"]) expect(en, part).toContain(part);
    expect(section(termsOfUse, "Suspension de votre compte")).toMatch(/annoncée dans l'app, avec son motif\..*Pour la contester/);
    expect(section(termsOfUseEn, "Suspension of your account")).toMatch(/in the app, with its reason\..*To contest it/);
    expect(section(termsOfUse, "Suspension de votre compte") + section(termsOfUseEn, "Suspension of your account")).not.toMatch(/procédure|procedure/);
  });

  it("le code : un motif est obligatoire pour masquer, retirer un élément du profil ou suspendre, et la personne le lit", () => {
    const routes = read("backend/src/routes/moderation.ts");
    expect(routes).toContain('.refine((d) => d.action === "dismiss" || d.reason !== undefined');
    expect(fr.notifications.moderationReason("Spam")).toContain("Spam");
    for (const type of ["user", "post", "comment", "piece", "message", "collection"]) expect(read("../packages/shared-types/src/index.ts")).toMatch(new RegExp(`REPORT_TARGET_TYPES = \\[[^\\]]*"${type}"`));
  });
});
