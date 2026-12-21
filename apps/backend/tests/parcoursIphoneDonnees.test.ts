import https from "node:https";
import type { FastifyBaseLogger } from "fastify";
import { createClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

// Jeu de données riche du parcours iPhone (commande « preparer-complet » de
// scripts/parcours-iphone, recette du build 12 au simulateur) : les fonctions
// PURES qui le décrivent, vérifiées SANS réseau ni base (nombres, ordre des
// dates, ponctuation, « Le moins cher », galerie), et la galerie simulée du
// serveur local, branchée sur le vrai code de la galerie
// (productMatchGallery) avec une résolution de nom simulée. La création sur
// spotto-dev-2 elle-même ne tourne que sur le Mac du fondateur.
vi.mock("../src/env.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/env.js")>();
  return {
    env: new Proxy(original.env, {
      get: (target, key) =>
        key === "MERCHANT_GALLERY_ENABLED" ? true : key === "MERCHANT_PAGE_FACTS_ENABLED" ? false : target[key as keyof typeof target],
    }),
  };
});

import { MESSAGE_MAX_LENGTH, POST_PHOTOS_MAX } from "@monapp/shared-types";
import { productMatchGallery } from "../src/lib/merchantGallery.js";
import { keptMatchRows } from "../src/lib/searchRows.js";
import { reviewOffers } from "../src/lib/shopTrust.js";
import {
  BOUTIQUES,
  CATALOGUE,
  COLLECTION_AMIE,
  ENVIES_CAMILLE,
  MESSAGE_LONG,
  MOINS_CHER_GALERIE,
  PHOTOS_GALERIE,
  PIECES_ENVOYEES,
  PUBLICATION_CARROUSEL,
  QUESTION_CITEE,
  RECHERCHES_HISTORIQUE,
  adresseBoutique,
  adressePublique,
  agesActivite,
  cheminGalerie,
  datesAujourdhui,
  debutDuJour,
  fichierPhotoGalerie,
  historiqueRecherches,
  jourAvant,
  messagesConversation,
  pageBoutique,
  photosGalerie,
  publicationsFil,
  type PropositionPrevue,
} from "../scripts/parcours-iphone/donnees-completes.js";
import { estBoutiqueSimulee, installerGalerieSimulee } from "../scripts/parcours-iphone/galerie-simulee.js";
import { BUCKETS_DES_COMPTES, viderDossiersDuCompte } from "../scripts/lib/suppression-compte-test.js";
import { USER_STORAGE_BUCKETS } from "../src/lib/storage.js";

const MAINTENANT = new Date(2026, 11, 18, 14, 30, 0);
const APRES_MINUIT = new Date(2026, 11, 18, 0, 1, 0);
const LOUISE = "a0000000-0000-4000-8000-000000000001";
const SUPABASE = "https://abcdefghijklmnop.supabase.co";
const JOUR_MS = 24 * 60 * 60 * 1000;

/** Jours entre minuit du jour de `date` et minuit d'aujourd'hui (0 : aujourd'hui). */
function joursAvant(date: Date, maintenant = MAINTENANT): number {
  return Math.round((debutDuJour(maintenant).getTime() - debutDuJour(date).getTime()) / JOUR_MS);
}

function croissantes(dates: readonly Date[]): boolean {
  return dates.every((date, i) => i === 0 || date.getTime() > dates[i - 1]!.getTime());
}

/** « Le moins cher » tel que l'app le décide (apps/mobile/src/lib/result-sort.ts,
 * cheapestIndex) : dans la devise qui compte le plus d'offres (l'euro en France
 * à égalité), sans les offres « Prix inhabituellement bas » (mention rendue par
 * le serveur, lib/shopTrust.ts), au moins deux offres, la moins chère (la
 * première à prix égal). */
function moinsCher(propositions: readonly PropositionPrevue[]): number | null {
  const marques = reviewOffers(propositions.map((p) => ({ merchantUrl: p.lien, priceValue: p.prix, currency: p.devise })));
  const groupes = new Map<string, number[]>();
  propositions.forEach((p, index) => {
    if (p.prix === null || p.prix <= 0 || p.devise === null || marques[index]!.mark === "unusual_price") return;
    groupes.set(p.devise, [...(groupes.get(p.devise) ?? []), index]);
  });
  const [devise] = [...groupes].sort(([a, x], [b, y]) => y.length - x.length || Number(b === "EUR") - Number(a === "EUR"));
  if (!devise || devise[1].length < 2) return null;
  return devise[1].reduce((meilleur, index) => (propositions[index]!.prix! < propositions[meilleur]!.prix! ? index : meilleur));
}

describe("dates du jeu de données", () => {
  it("aujourd'hui : croissantes, jamais dans le futur, même juste après minuit", () => {
    for (const maintenant of [MAINTENANT, APRES_MINUIT]) {
      const dates = datesAujourdhui(maintenant, 15, 3);
      expect(dates).toHaveLength(15);
      expect(croissantes(dates)).toBe(true);
      for (const date of dates) {
        expect(date.getTime()).toBeLessThanOrEqual(maintenant.getTime());
        expect(joursAvant(date, maintenant)).toBe(0);
      }
    }
  });

  it("jourAvant : minuit, n jours avant", () => {
    const hier = jourAvant(MAINTENANT, 1);
    expect([hier.getHours(), hier.getMinutes()]).toEqual([0, 0]);
    expect(joursAvant(hier)).toBe(1);
  });
});

describe("conversation Louise ↔ Camille", () => {
  const messages = messagesConversation(MAINTENANT);

  it("au moins 120 messages, du plus ancien au plus récent, jamais dans le futur", () => {
    expect(messages.length).toBeGreaterThanOrEqual(120);
    expect(croissantes(messages.map((m) => m.date))).toBe(true);
    expect(messages.at(-1)!.date.getTime()).toBeLessThanOrEqual(MAINTENANT.getTime());
  });

  it("sur plusieurs jours : aujourd'hui, hier, des jours de la semaine et des dates plus anciennes", () => {
    const jours = new Set(messages.map((m) => joursAvant(m.date)));
    expect(jours.has(0)).toBe(true);
    expect(jours.has(1)).toBe(true);
    expect([...jours].filter((j) => j >= 2 && j <= 6).length).toBeGreaterThanOrEqual(3);
    expect([...jours].some((j) => j >= 7)).toBe(true);
    // Un matin et un soir le même jour : une heure dans la journée.
    const hier = messages.filter((m) => joursAvant(m.date) === 1).map((m) => m.date.getHours());
    expect(Math.max(...hier) - Math.min(...hier)).toBeGreaterThanOrEqual(3);
  });

  it("espaces ORDINAIRES avant « ? », « ! », « : » et « € » (l'app pose l'insécable à l'affichage)", () => {
    const textes = messages.map((m) => m.texte).filter((t): t is string => t !== null);
    for (const signe of [" ?", " !", " :", " €"]) expect(textes.some((t) => t.includes(signe))).toBe(true);
    expect(textes).toContain(QUESTION_CITEE);
    expect(textes.some((t) => t.includes("129 €"))).toBe(true);
    for (const t of textes) expect(t).not.toMatch(/[\u00a0\u202f]/);
  });

  it("textes valides pour la base, dont un très long message", () => {
    for (const m of messages) {
      if (m.texte === null) continue;
      expect(m.texte.trim().length).toBeGreaterThan(0);
      expect(m.texte.length).toBeLessThanOrEqual(MESSAGE_MAX_LENGTH);
    }
    expect(MESSAGE_LONG.length).toBeGreaterThan(700);
    expect(messages.filter((m) => m.texte === MESSAGE_LONG)).toHaveLength(1);
  });

  it("une réponse à un message antérieur, la carte d'une publication, et le dernier message de Camille", () => {
    const reponses = messages.map((m, i) => ({ m, i })).filter(({ m }) => m.repondA !== null);
    expect(reponses).toHaveLength(1);
    const { m: reponse, i } = reponses[0]!;
    expect(reponse.repondA!).toBeLessThan(i);
    expect(messages[reponse.repondA!]!.texte).toBe(QUESTION_CITEE);
    expect(messages[reponse.repondA!]!.auteur).not.toBe(reponse.auteur);
    const cartes = messages.filter((m) => m.publication);
    expect(cartes).toHaveLength(1);
    expect(cartes[0]!.auteur).toBe("camille");
    expect(messages.filter((m) => m.texte === null && !m.publication)).toHaveLength(0);
    // Non lu pour Louise ; son dernier message plus haut, le même jour.
    expect(messages.at(-1)!.auteur).toBe("camille");
    expect(messages.some((m) => m.auteur === "louise" && joursAvant(m.date) === 0)).toBe(true);
    // Bulles groupées : deux messages de suite de la même personne.
    expect(messages.some((m, j) => j > 0 && messages[j - 1]!.auteur === m.auteur)).toBe(true);
  });

  it("juste après minuit, toujours dans l'ordre et jamais dans le futur", () => {
    const nuit = messagesConversation(APRES_MINUIT);
    expect(croissantes(nuit.map((m) => m.date))).toBe(true);
    expect(nuit.at(-1)!.date.getTime()).toBeLessThanOrEqual(APRES_MINUIT.getTime());
  });
});

describe("Fil de Camille", () => {
  const fil = publicationsFil(MAINTENANT);

  it("au moins 20 publications, de la plus récente à la plus ancienne, sur deux mois", () => {
    expect(fil.length).toBeGreaterThanOrEqual(20);
    expect(croissantes([...fil].reverse().map((p) => p.date))).toBe(true);
    expect(fil[0]!.date.getTime()).toBeLessThanOrEqual(MAINTENANT.getTime());
    expect(joursAvant(fil[0]!.date)).toBe(0);
    expect(fil.some((p) => joursAvant(p.date) === 1)).toBe(true);
    expect(joursAvant(fil.at(-1)!.date)).toBeGreaterThanOrEqual(30);
  });

  it("une seule publication à quatre photos (le carrousel), les autres à une photo", () => {
    expect(fil.filter((p) => p.photos.length === 4)).toHaveLength(1);
    expect(fil[PUBLICATION_CARROUSEL]!.photos).toHaveLength(4);
    for (const p of fil) {
      expect(p.photos.length).toBeGreaterThanOrEqual(1);
      expect(p.photos.length).toBeLessThanOrEqual(POST_PHOTOS_MAX);
      if (p.legende !== null) expect(p.legende.length).toBeLessThanOrEqual(280);
    }
  });

  it("des commentaires et des réponses, après la publication, jamais dans le futur", () => {
    const tous = fil.flatMap((p) => p.commentaires);
    expect(tous.length).toBeGreaterThanOrEqual(10);
    expect(new Set(tous.map((c) => c.auteur))).toEqual(new Set(["louise", "ines", "camille"]));
    expect(tous.some((c) => c.repondA !== null)).toBe(true);
    for (const p of fil) {
      expect(croissantes(p.commentaires.map((c) => c.date))).toBe(true);
      p.commentaires.forEach((c, i) => {
        expect(c.date.getTime()).toBeGreaterThan(p.date.getTime());
        expect(c.date.getTime()).toBeLessThanOrEqual(MAINTENANT.getTime());
        if (c.repondA !== null) expect(c.repondA).toBeLessThan(i);
      });
    }
    expect(fil[PUBLICATION_CARROUSEL]!.commentaires.length).toBeGreaterThanOrEqual(3);
  });

  it("juste après minuit, les publications et commentaires du jour restent dans le passé", () => {
    const nuit = publicationsFil(APRES_MINUIT);
    for (const p of nuit) {
      expect(p.date.getTime()).toBeLessThanOrEqual(APRES_MINUIT.getTime());
      for (const c of p.commentaires) expect(c.date.getTime()).toBeLessThanOrEqual(APRES_MINUIT.getTime());
    }
    expect(croissantes([...nuit].reverse().map((p) => p.date))).toBe(true);
  });
});

describe("historique des recherches de Louise", () => {
  const historique = historiqueRecherches(MAINTENANT, LOUISE);

  it("au moins 60 recherches, de la plus récente à la plus ancienne, en moins de 12 mois", () => {
    expect(historique.length).toBe(RECHERCHES_HISTORIQUE);
    expect(historique.length).toBeGreaterThanOrEqual(60);
    expect(croissantes([...historique].reverse().map((r) => r.date))).toBe(true);
    expect(historique.filter((r) => joursAvant(r.date) === 0)).toHaveLength(3);
    expect(historique.filter((r) => joursAvant(r.date) === 1)).toHaveLength(3);
    expect(historique[0]!.date.getTime()).toBeLessThanOrEqual(MAINTENANT.getTime());
    expect(MAINTENANT.getTime() - historique.at(-1)!.date.getTime()).toBeLessThan(300 * JOUR_MS);
  });

  it("propositions valides : de 3 à 6, liens d'example.com, images du catalogue, aucune retirée ni « prix inhabituel »", () => {
    for (const recherche of historique) {
      expect(recherche.propositions.length).toBeGreaterThanOrEqual(3);
      expect(recherche.propositions.length).toBeLessThanOrEqual(6);
      const lignes = recherche.propositions.map((p) => ({ merchant_url: p.lien, price_min: p.prix, currency: p.devise }));
      expect(keptMatchRows(lignes)).toHaveLength(lignes.length);
      for (const revue of reviewOffers(recherche.propositions.map((p) => ({ merchantUrl: p.lien, priceValue: p.prix, currency: p.devise })))) {
        expect(revue.mark).not.toBe("unusual_price");
      }
      for (const p of recherche.propositions) {
        expect(new URL(p.lien).protocol).toBe("https:");
        expect(new URL(p.lien).hostname).toBe("example.com");
        expect(p.image === -1 || (p.image >= 0 && p.image < CATALOGUE.length)).toBe(true);
        expect((p.prix === null) === (p.devise === null)).toBe(true);
      }
    }
    // Des mots longs et un titre très long (titres coupés aux tailles d'accessibilité).
    expect(historique.some((r) => r.propositions[0]!.nom.length > 60)).toBe(true);
    expect(historique.some((r) => r.propositions[0]!.nom.startsWith("Escarpins"))).toBe(true);
  });

  it("la plus récente : galerie sur la grande carte, « Le moins cher » sur une case au nom de boutique long", () => {
    const galerie = historique[0]!;
    expect(galerie.galerie).toBe(true);
    expect(historique.filter((r) => r.galerie)).toHaveLength(1);
    expect(galerie.propositions[0]!.lien).toBe(adresseBoutique(cheminGalerie(LOUISE)));
    expect(galerie.propositions[0]!.image).toBe(-1);
    expect(moinsCher(galerie.propositions)).toBe(MOINS_CHER_GALERIE);
    expect(MOINS_CHER_GALERIE).not.toBe(0);
    expect(galerie.propositions[MOINS_CHER_GALERIE]!.boutique).toBe(BOUTIQUES.riviereLong);
    // Une offre dans une autre devise et une sans prix, jamais comptées.
    expect(galerie.propositions.some((p) => p.devise === "USD")).toBe(true);
    expect(galerie.propositions.some((p) => p.prix === null)).toBe(true);
    // « En stock » et « Épuisée » (retour 67 : la rangée des pastilles).
    expect(galerie.propositions.some((p) => p.enStock === true)).toBe(true);
    expect(galerie.propositions.some((p) => p.enStock === false)).toBe(true);
  });

  it("la deuxième : la grande carte est la moins chère, sous un nom de boutique long", () => {
    const enGrand = historique[1]!;
    expect(moinsCher(enGrand.propositions)).toBe(0);
    expect(enGrand.propositions[0]!.boutique.length).toBeGreaterThan(40);
  });
});

describe("envies de Camille et activité de Louise", () => {
  it("collection montrée aux amis et pièces envoyées : des envies qui existent", () => {
    for (const index of [...COLLECTION_AMIE.envies, ...PIECES_ENVOYEES]) expect(ENVIES_CAMILLE[index]).toBeDefined();
    expect(COLLECTION_AMIE.envies.length).toBeGreaterThanOrEqual(2);
  });

  it("notifications : les deux plus récentes gardent leur date, les suivantes reculent", () => {
    const ages = agesActivite(12);
    expect(ages.slice(0, 2)).toEqual([null, null]);
    const reculs = ages.slice(2) as number[];
    expect(reculs.every((age) => typeof age === "number")).toBe(true);
    expect(reculs.every((age, i) => i === 0 || age > reculs[i - 1]!)).toBe(true);
  });
});

describe("galerie simulée (page d'une boutique d'example.com)", () => {
  let desinstaller: (() => void) | null = null;
  afterEach(() => {
    desinstaller?.();
    desinstaller = null;
  });

  it("adresses des photos : la même forme que getPublicUrl de supabase-js, dans le dossier du compte", () => {
    const client = createClient(SUPABASE, "faux-cle-anon", { auth: { persistSession: false } });
    for (let n = 1; n <= PHOTOS_GALERIE; n += 1) {
      const fichier = fichierPhotoGalerie(LOUISE, n);
      expect(fichier.startsWith(`${LOUISE}/`)).toBe(true);
      expect(adressePublique(SUPABASE, fichier)).toBe(client.storage.from("post-media").getPublicUrl(fichier).data.publicUrl);
      expect(adressePublique(`${SUPABASE}/`, fichier)).toBe(adressePublique(SUPABASE, fichier));
    }
  });

  it("la page de la galerie liste les photos du compte ; toute autre page n'en a aucune", () => {
    const page = pageBoutique(new URL(adresseBoutique(cheminGalerie(LOUISE))), SUPABASE);
    for (const photo of photosGalerie(SUPABASE, LOUISE)) expect(page).toContain(photo);
    for (const autre of [
      pageBoutique(new URL(adresseBoutique("/maison-riviere/trench")), SUPABASE),
      pageBoutique(new URL(adresseBoutique(cheminGalerie(LOUISE))), undefined),
      pageBoutique(new URL(adresseBoutique("/galerie/pas-un-compte/escarpins-vernis-bride")), SUPABASE),
    ]) {
      expect(autre).not.toContain("supabase.co");
      expect(autre).not.toContain("ld+json");
    }
  });

  it("n'intercepte qu'example.com, et rien tant qu'elle n'est pas installée", () => {
    expect(estBoutiqueSimulee(new URL("https://example.com/a"))).toBe(true);
    expect(estBoutiqueSimulee(new URL("https://www.example.com/a"))).toBe(true);
    expect(estBoutiqueSimulee(new URL("https://example.com.evil.test/a"))).toBe(false);
    expect(estBoutiqueSimulee(new URL("https://abcdefghijklmnop.supabase.co/a"))).toBe(false);
    const reelle = https.request;
    const espion = vi.fn(() => ({ on: () => undefined, end: () => undefined }));
    (https as unknown as { request: unknown }).request = espion;
    try {
      desinstaller = installerGalerieSimulee(() => SUPABASE);
      expect(https.request).not.toBe(espion);
      https.request(new URL("https://autre.test/page"), {}, () => {});
      expect(espion).toHaveBeenCalledTimes(1);
      desinstaller();
      desinstaller = null;
      expect(https.request).toBe(espion);
    } finally {
      (https as unknown as { request: unknown }).request = reelle;
    }
  });

  it("le vrai code de la galerie rend les quatre photos de la meilleure proposition, sans réseau", async () => {
    desinstaller = installerGalerieSimulee(() => SUPABASE);
    const resolution = async () => [{ address: "93.184.215.14", family: 4 as const }];
    const journal = { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as unknown as FastifyBaseLogger;
    const [premiere] = photosGalerie(SUPABASE, LOUISE);
    const galerie = await productMatchGallery(
      { merchantUrl: adresseBoutique(cheminGalerie(LOUISE)), imageUrl: premiere!, imageHdUrl: premiere!, priceMin: 245 },
      journal,
      "FR",
      resolution
    );
    expect(galerie.photos).toEqual(photosGalerie(SUPABASE, LOUISE));
    // Une autre page d'example.com : aucune photo, aucune erreur.
    const autre = await productMatchGallery(
      { merchantUrl: adresseBoutique("/maison-riviere/trench-beige-ceinture"), imageUrl: premiere!, imageHdUrl: premiere!, priceMin: 289 },
      journal,
      "FR",
      resolution
    );
    expect(autre.photos).toEqual([]);
  });
});

// Relecture finale du lot 8 : si la suppression par l'app échoue (serveur local injoignable), l'outil efface lui-même
// les fichiers du compte, que l'administration laisse.
describe("nettoyage de secours des fichiers d'un compte de test", () => {
  it("les mêmes buckets que le serveur (aucun oublié)", () => {
    expect([...BUCKETS_DES_COMPTES]).toEqual([...USER_STORAGE_BUCKETS]);
  });

  /** Un faux stockage : `dossiers[bucket]` liste les noms (null : sous-dossier) ; `refus` : buckets illisibles. */
  function fauxAdmin(dossiers: Record<string, (string | null)[]>, refus: string[] = []) {
    const effaces: string[] = [];
    const admin = {
      storage: {
        from: (bucket: string) => ({
          list: async (dossier: string, options: { limit: number }) =>
            refus.includes(bucket)
              ? { data: null, error: new Error("illisible") }
              : {
                  data: (dossiers[bucket] ?? [])
                    .filter((nom) => nom === null || !effaces.includes(`${bucket}/${dossier}/${nom}`))
                    .slice(0, options.limit)
                    .map((nom, i) => ({ name: nom ?? `sous-dossier-${i}`, id: nom === null ? null : `id-${i}` })),
                  error: null,
                },
          remove: async (chemins: string[]) => {
            effaces.push(...chemins.map((chemin) => `${bucket}/${chemin}`));
            return { error: null };
          },
        }),
      },
    };
    return { admin: admin as unknown as Parameters<typeof viderDossiersDuCompte>[0], effaces };
  }

  it("efface tout le dossier du compte, par lots, dans chaque bucket", async () => {
    const photos = Array.from({ length: 230 }, (_, i) => `photo-${String(i).padStart(3, "0")}.jpg`);
    const { admin, effaces } = fauxAdmin({ "post-media": photos, avatars: ["avatar.jpg"] });
    expect(await viderDossiersDuCompte(admin, LOUISE)).toBe(0);
    expect(effaces).toHaveLength(231);
    expect(effaces).toContain(`post-media/${LOUISE}/photo-229.jpg`);
    expect(effaces).toContain(`avatars/${LOUISE}/avatar.jpg`);
    expect(effaces.every((chemin) => chemin.split("/")[1] === LOUISE)).toBe(true);
  });

  it("compte ce qui reste : un sous-dossier, un bucket illisible", async () => {
    const { admin } = fauxAdmin({ "vault-media": ["piece.jpg", null] }, ["screenshots"]);
    expect(await viderDossiersDuCompte(admin, LOUISE)).toBe(2);
  });
});
