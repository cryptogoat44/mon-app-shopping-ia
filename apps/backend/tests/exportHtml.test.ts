import { describe, expect, it, vi } from "vitest";
import { MESSAGE_REACTION_KINDS, MODERATION_ACTION_TYPES, SEARCH_FAILURE_MESSAGES } from "@monapp/shared-types";
import type { ExportDataKey } from "../src/lib/exportData.js";
import { formatPrice, localDay, resolveTimeZone, summarizeUserAgent } from "../src/lib/exportFormat.js";
import { EXPORT_APPENDIX_ID, escapeHtml, renderExportHtml, type ExportHtmlOptions } from "../src/lib/exportHtml.js";
import { EXPORT_COLUMNS, EXPORT_SECTIONS, EXPORT_TEXT, MESSAGE_REACTION_LABELS, MODERATION_ACTION_LABELS, REPORT_HANDLED_LABELS, USAGE_CATEGORY_LABELS, type Bilingual } from "../src/lib/exportText.js";
import { verdictTier } from "../src/lib/lightSort.js";
import { chunks, readAll, type PagedQuery, type PageResult } from "../src/lib/pagedReads.js";
import { USAGE_CATEGORIES } from "../src/lib/usageStats/pieceFacts.js";
import { BLOCKED, BLOCKER, FRIEND, GOOGLE_THUMB, SELF, STORAGE, decodeHtml, fixture, lookups, own, sectionHtml, visibleText } from "./exportFixture.js";

// Fichier lisible de l'export RGPD, sur des données en mémoire (aucune base,
// aucun réseau) : dates dans le fuseau de la personne, prix tels que la base
// les enregistre (devise complétée par des espaces, symboles), images de notre
// seul stockage, comptes en relation de blocage jamais nommés (sauf dans
// « Comptes bloqués »), décision de modération jamais montrée à l'auteur d'un
// signalement, tout échappé.

const options = (overrides: Partial<ExportHtmlOptions> = {}): ExportHtmlOptions => ({
  locale: "fr",
  timeZone: "Europe/Paris",
  storageOrigin: STORAGE,
  ...overrides,
});

/** Espaces insécables (Intl) ramenées à des espaces simples. */
const spaces = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");
const decode = decodeHtml;

const render = (overrides: Partial<ExportHtmlOptions> = {}, data = fixture()) => renderExportHtml(data, lookups(), options(overrides));

describe("export lisible : dates et fuseau horaire", () => {
  it("écrit les dates dans le fuseau de la personne, et le nomme", () => {
    const paris = visibleText(render());
    expect(paris).toContain("13 octobre 2026 à 01:19");
    expect(paris).toContain("Europe/Paris");
    expect(paris).toContain("Compte créé le 1er septembre 2026 à 10:00");
    const utc = visibleText(render({ locale: "en", timeZone: "UTC" }));
    expect(utc).toContain("October 12, 2026 at 11:19 PM");
    expect(utc).toContain("time zone: UTC");
  });

  it("refuse un fuseau inconnu ou mal formé : Europe/Paris en français, UTC en anglais", () => {
    expect(resolveTimeZone("America/New_York", "fr")).toBe("America/New_York");
    expect(resolveTimeZone("Mars/Olympus", "fr")).toBe("Europe/Paris");
    expect(resolveTimeZone("Mars/Olympus", "en")).toBe("UTC");
    expect(resolveTimeZone("Europe/Paris<script>", "en")).toBe("UTC");
    expect(resolveTimeZone(`Europe/${"x".repeat(70)}`, "fr")).toBe("Europe/Paris");
    expect(resolveTimeZone(undefined, "fr")).toBe("Europe/Paris");
    expect(resolveTimeZone(["Asia/Tokyo", "UTC"], "fr")).toBe("Asia/Tokyo");
  });

  it("date du nom de fichier dans le fuseau de la personne", () => {
    const late = new Date("2026-10-12T23:19:27.659Z");
    expect(localDay(late, "Europe/Paris")).toBe("2026-10-13");
    expect(localDay(late, "UTC")).toBe("2026-10-12");
  });
});

describe("export lisible : prix et indice de confiance", () => {
  it("garde la devise d'origine, sans les espaces du char(3), Intl seulement pour un code ISO", () => {
    expect(spaces(formatPrice(49.99, "EUR", "fr"))).toBe("49,99 €");
    expect(spaces(formatPrice(49.99, "EUR", "en"))).toBe("€49.99");
    expect(formatPrice(60, "$  ", "fr")).toBe("60 $");
    expect(formatPrice(25, "€  ", "en")).toBe("25 €");
    expect(formatPrice(30, "$US", "fr")).toBe("30 $US");
    expect(formatPrice(12.5, null, "fr")).toBe("12,50");
  });

  it("affiche les fourchettes et n'écrit l'indice de confiance que s'il existe", () => {
    const fr = visibleText(render());
    expect(fr).toContain("49,99 € à 79,99 €");
    expect(fr).toContain("60 $");
    expect(fr).toContain("25 €");
    expect(fr).toContain("30 $US");
    expect(fr.match(/Indice de confiance/g)).toHaveLength(1);
    expect(fr).toContain("Indice de confiance 87 %");
    expect(visibleText(render({ locale: "en" }))).toContain("€49.99 to €79.99");
  });
});

describe("export lisible : recherches", () => {
  it("une pièce signalée « Résultat incohérent » porte la mention, le motif et la date ; la mesure reste dans le JSON", () => {
    const fr = spaces(visibleText(render()));
    expect(fr).toContain("Signalée comme incohérente");
    expect(fr).toMatch(/Prix faux ou absent, le 15 octobre 2026/);
    expect(fr.match(/Signalée comme incohérente/g)).toHaveLength(1);
    const en = spaces(visibleText(render({ locale: "en" })));
    expect(en).toContain("Reported as inconsistent");
    expect(en).toMatch(/Wrong or missing price, on October 15, 2026/);
    // Les nombres de la mesure ne sont jamais dans le texte lisible.
    expect(fr).not.toContain("mesure de qualité");
  });

  it("explique une recherche jamais lancée et la suppression de l'image analysée", () => {
    const fr = visibleText(render());
    expect(fr).toContain(EXPORT_TEXT.pendingExplained.fr);
    expect(fr).toContain(EXPORT_TEXT.analysedImageDeleted.fr);
    expect(fr).toContain("Aucune pièce identifiée sur cette image.");
    expect(fr).toContain("Pièces proposées (5)");
    const en = visibleText(render({ locale: "en" }));
    expect(en).toContain("No piece was identified in this image.");
    expect(en).not.toContain(SEARCH_FAILURE_MESSAGES.noMatch);
  });

  it("montre une colonne inconnue sous son nom brut, et la journalise sans sa valeur", () => {
    const data = fixture();
    data.profile!.nouvelle_colonne = "valeur-nouvelle";
    data.productSearches[0]!.status = "archived";
    const onUnknownColumn = vi.fn();
    const page = render({ onUnknownColumn }, data);
    const text = visibleText(page);
    expect(text).toContain("Autres informations");
    expect(text).toContain("nouvelle_colonne valeur-nouvelle");
    expect(text).toContain("État archived");
    expect(onUnknownColumn).toHaveBeenCalledTimes(1);
    expect(onUnknownColumn).toHaveBeenCalledWith("profile", "nouvelle_colonne");
    expect(JSON.stringify(onUnknownColumn.mock.calls)).not.toContain("valeur-nouvelle");
  });
});

describe("export lisible : images et liens", () => {
  it("n'affiche que les images de notre stockage public ; les autres restent des liens courts", () => {
    const page = render();
    const sources = [...page.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => decode(m[1]!));
    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) expect(src).toMatch(new RegExp(`^${STORAGE}/storage/v1/object/public/(post-media|avatars|vault-media)/`));
    expect(sources).toContain(own("post-media", "photo-mini.jpg"));
    expect(sources).toContain(own("vault-media", "montre.jpg"));
    for (const img of page.match(/<img [^>]*>/g) ?? []) {
      expect(img).toContain('loading="lazy"');
      expect(img).toContain('referrerpolicy="no-referrer"');
    }
    expect(page).toContain(`<a href="${escapeHtml(new URL(GOOGLE_THUMB).href)}" rel="noopener noreferrer">Voir l&#39;image (gstatic.com)</a>`);
    const text = visibleText(page);
    expect(text).not.toContain("x-signature");
    expect(text).not.toContain("is_from_webapp");
    expect(text).not.toContain("utm_source");
    expect(text).toContain("Ouvrir la vidéo TikTok");
    expect(text).toContain("lien temporaire");
    expect(text).toContain("Voir la pièce chez Boutique");
  });

  it("une image d'un autre site ou d'un bucket non public n'est jamais intégrée", () => {
    const data = fixture();
    data.profile!.avatar_url = `https://ailleurs.example/storage/v1/object/public/avatars/${SELF}/a.jpg`;
    data.vaultItems[0]!.image_url = `${STORAGE}/storage/v1/object/public/screenshots/${SELF}/capture.jpg`;
    const page = render({}, data);
    expect(page).not.toContain('src="https://ailleurs.example');
    expect(page).not.toContain(`src="${STORAGE}/storage/v1/object/public/screenshots`);
    // Sans origine de stockage connue : aucune image du tout.
    expect(render({ storageOrigin: null })).not.toContain("<img");
  });

  it("CSP stricte, aucun script, liens en http(s) seulement", () => {
    const page = render();
    expect(page).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${STORAGE}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`
    );
    expect(page).toContain('<meta name="referrer" content="no-referrer">');
    expect(page).toContain('<html lang="fr">');
    expect(page.toLowerCase()).not.toContain("<script");
    // Aucune balise avec un attribut on… (le texte échappé peut en contenir).
    expect(page).not.toMatch(/<[a-z][^>]*\son\w+\s*=/i);
    for (const href of page.matchAll(/href="([^"]+)"/g)) expect(href[1]).toMatch(/^(https?:\/\/|#)/);
    expect(visibleText(page)).toContain("adresse qui n'est pas un lien web : javascript:alert(1)");
  });
});

describe("export lisible : autres comptes et modération", () => {
  it("un compte qui a bloqué la personne n'est jamais nommé ; les comptes qu'elle a bloqués le sont", () => {
    const fr = visibleText(render());
    expect(fr).not.toContain("bloqueur");
    expect(fr).not.toContain("Nom Secret");
    expect(fr).toContain("Un compte Spotto vous a envoyé une pièce.");
    expect(fr).toContain("une publication d'un compte Spotto");
    expect(fr).toContain("une publication de @alexis (Alexis Martin)");
    expect(fr).toContain("@alexis (Alexis Martin) a commencé à vous suivre.");
    expect(fr).toContain("@importun");
    const en = visibleText(render({ locale: "en" }));
    expect(en).toContain("A Spotto account sent you a piece.");
    expect(en).not.toContain("bloqueur");
  });

  it("un compte que la personne a bloqué n'est nommé que dans « Comptes bloqués »", () => {
    const data = fixture();
    // Pièce reçue de ce compte avant le blocage, puis signalement du compte.
    data.piecesReceived[0]!.sender_id = BLOCKED;
    data.reportsSubmitted.push({
      ...data.reportsSubmitted[0]!,
      id: "re000000-0000-4000-8000-000000000002",
      target_type: "user",
      target_id: BLOCKED,
      note: null,
      handled_at: null,
      moderation_action_id: null,
    });
    data.following.push({ followee_id: BLOCKED, created_at: "2026-09-02T11:00:00+00:00" });
    const base = lookups();
    // Même si son nom arrivait jusqu'ici, le fichier ne l'écrit pas ailleurs.
    const withName = { ...base, people: new Map([...base.people, [BLOCKED, { username: "importun", displayName: "Importun" }]]) };
    for (const locale of ["fr", "en"] as const) {
      const page = renderExportHtml(data, withName, options({ locale }));
      expect(visibleText(sectionHtml(page, "blocked"))).toContain("@importun (Importun)");
      expect(visibleText(page.replace(sectionHtml(page, "blocked"), "")).toLowerCase()).not.toContain("importun");
      expect(visibleText(sectionHtml(page, "piecesReceived"))).toContain(`${EXPORT_COLUMNS.piecesReceived.sender_id.label[locale]} ${EXPORT_TEXT.someone[locale]}`);
      expect(visibleText(sectionHtml(page, "reports"))).toContain(`${EXPORT_COLUMNS.reportsSubmitted.target_id.label[locale]} ${EXPORT_TEXT.someone[locale]}`);
    }
  });

  it("une pièce reçue masquée après son signalement : ni son état, ni la note, ni son image (la décision reste secrète)", () => {
    const data = fixture();
    const hiddenAt = "2026-10-02T08:00:00+00:00";
    // La personne signale la pièce reçue ; la modération la masque, avec sa
    // notification (moderation_set_hidden), au moment où le signalement est traité.
    data.piecesReceived[0]!.hidden_at = hiddenAt;
    data.notifications[2]!.hidden_at = hiddenAt;
    data.reportsSubmitted[0] = { ...data.reportsSubmitted[0]!, target_type: "piece", target_id: data.piecesReceived[0]!.id, handled_at: hiddenAt };
    for (const locale of ["fr", "en"] as const) {
      const page = render({ locale }, data);
      const text = visibleText(page);
      expect(text).toContain("Pièce reçue");
      expect(text).toContain(REPORT_HANDLED_LABELS.piece[locale]);
      expect(text).not.toContain(EXPORT_COLUMNS.piecesSent.hidden_at.label[locale]);
      expect(text).not.toContain(EXPORT_COLUMNS.notifications.hidden_at.label[locale]);
      expect(text).not.toContain(EXPORT_TEXT.hiddenWithContent[locale]);
      for (const id of ["piecesReceived", "notifications"]) expect(visibleText(sectionHtml(page, id)), id).not.toMatch(/masqu|hidden/i);
      // Image d'une pièce reçue (copie rangée chez l'expéditeur) : un lien,
      // pour toutes les pièces reçues, masquées ou non.
      expect(sectionHtml(page, "piecesReceived")).not.toContain("<img");
    }
    expect(sectionHtml(render({}, data), "piecesReceived")).toContain("Voir l&#39;image (supabase.co)");
    expect(sectionHtml(render(), "piecesReceived")).not.toContain("<img");
  });

  it("une pièce envoyée masquée : la personne qui l'a envoyée lit la décision, image comprise", () => {
    const data = fixture();
    data.piecesSent.push({
      ...data.piecesReceived[0]!,
      id: "4e000000-0000-4000-8000-000000000002",
      sender_id: SELF,
      recipient_id: FRIEND,
      title: "Pièce envoyée",
      image_url: own("post-media", "envoi.jpg"),
      image_thumb_url: own("post-media", "envoi-mini.jpg"),
      hidden_at: "2026-10-02T08:00:00+00:00",
    });
    const sent = sectionHtml(render({}, data), "piecesSent");
    expect(visibleText(sent)).toContain("Masquée par la modération le 2 octobre 2026 à 10:00");
    expect(visibleText(sent)).toContain("Envoyée à @alexis (Alexis Martin)");
    expect(sent).toContain(`src="${own("post-media", "envoi-mini.jpg")}"`);
  });

  it("notification masquée : écrite seulement avec une publication masquée de la personne, jamais pour le commentaire d'un autre", () => {
    const data = fixture();
    const ownPost = data.posts[0]!;
    // Commentaire d'un autre compte sur la publication de la personne, masqué
    // après un signalement : sa notification aussi.
    data.notifications.push({
      ...data.notifications[1]!,
      id: "n4000000-0000-4000-8000-000000000001",
      type: "comment",
      actor_id: FRIEND,
      post_id: ownPost.id,
      comment_id: "c0000000-0000-4000-8000-000000000009",
      hidden_at: "2026-10-03T08:00:00+00:00",
    });
    const commentOnly = visibleText(sectionHtml(render({}, data), "notifications"));
    expect(commentOnly).toContain("@alexis (Alexis Martin) a commenté votre publication.");
    expect(commentOnly).not.toMatch(/masqu/i);

    // La publication elle-même est masquée plus tôt : la notification le dit,
    // avec la date de cette décision (jamais celle du commentaire).
    ownPost.hidden_at = "2026-10-02T08:00:00+00:00";
    const page = render({}, data);
    const withPost = visibleText(sectionHtml(page, "notifications"));
    expect(withPost).toContain(`${EXPORT_COLUMNS.notifications.hidden_at.label.fr} 2 octobre 2026 à 10:00`);
    expect(withPost).toContain(EXPORT_TEXT.hiddenWithContent.fr);
    expect(withPost).not.toContain("3 octobre 2026");
    expect(visibleText(sectionHtml(page, "posts"))).toContain("Masquée par la modération le 2 octobre 2026 à 10:00");
    expect(visibleText(sectionHtml(render({ locale: "en" }, data), "notifications"))).toContain(EXPORT_TEXT.hiddenWithContent.en);
  });

  it("l'auteur d'un signalement apprend qu'il a été traité, jamais la décision", () => {
    const fr = visibleText(render());
    expect(fr).toContain("Votre signalement d'une publication a été traité.");
    expect(fr).toContain("Traité le 21 septembre 2026");
    for (const action of MODERATION_ACTION_TYPES) expect(fr).not.toContain(MODERATION_ACTION_LABELS[action].fr);
    expect(visibleText(render({ locale: "en" }))).toContain("Your report about a post was handled.");
  });

  it("clics : la pièce, l'endroit de l'app, le navigateur en clair (en-tête complet dans le JSON seulement)", () => {
    const page = render();
    const fr = visibleText(page);
    expect(fr).toContain("Sac cabas chez Boutique");
    expect(fr).toContain("Résultat d'une recherche");
    expect(fr).toContain("Chrome · Mac");
    expect(fr).not.toContain("AppleWebKit");
    expect(page).toContain("AppleWebKit");
    expect(summarizeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toMatchObject({
      browser: "Safari",
      device: "iPhone",
    });
    expect(summarizeUserAgent("Spotto/1 CFNetwork/3826.500.131 Darwin/24.5.0")).toEqual({ browser: null, device: "iOS", app: true });
  });

  it("sections vides et exports précédents", () => {
    const fr = visibleText(render());
    expect(fr).toContain("Vos abonnés Les comptes qui suivent vos publications. Aucune donnée.");
    expect(fr).toContain(EXPORT_TEXT.currentExportNote.fr);
    expect(visibleText(render({ locale: "en" }))).toContain("Your followers The accounts that follow your posts. No data.");
  });
});

describe("export lisible : statistiques sur les pièces (migration 0066)", () => {
  it("le jour, l'action, la pièce, la catégorie traduite, qui a signalé l'achat ; sans aucune ligne, rien n'est dit", () => {
    const fr = visibleText(render());
    expect(fr).toContain("Statistiques sur les pièces (2) Notées parce que vous l'avez accepté");
    expect(fr).toMatch(/Boutique ouverte Jour 30 décembre 2026 Pièce Robe portefeuille en lin Marque Sézane Catégorie Robes Prix 140\s€ Pays FR/);
    expect(fr).toMatch(/Achetée Jour 29 décembre 2026 .*Achat signalé par La boutique/);
    expect(visibleText(render({ locale: "en" }))).toMatch(/Shop opened Day .*Category Dresses/);
    const { usageEvents: _absent, ...before } = fixture();
    for (const data of [before, { ...before, usageEvents: [] }]) expect(visibleText(render({}, data))).not.toContain("Statistiques sur les pièces");
    expect(Object.keys(USAGE_CATEGORY_LABELS)).toEqual(Object.keys(USAGE_CATEGORIES));
  });
});

describe("export lisible : échappement et version technique", () => {
  it("échappe tout ce qui vient des personnes, et joint le JSON complet, échappé", () => {
    const data = fixture();
    const page = render({}, data);
    expect(page).not.toMatch(/<img src=x/i);
    expect(page).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    const appendix = page.slice(page.indexOf(`<section id="${EXPORT_APPENDIX_ID}"`));
    expect(appendix).toContain("<details>");
    expect(appendix).not.toContain("<details open");
    expect(appendix).toContain("Version technique complète (JSON)");
    const pre = appendix.slice(appendix.indexOf("<pre>") + 5, appendix.indexOf("</pre>"));
    expect(JSON.parse(decode(pre))).toEqual(data);
  });

  it("aucun identifiant interne dans le texte visible", () => {
    const text = visibleText(render());
    expect(text).not.toContain(SELF);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  });
});

/** Toutes les feuilles { fr, en } d'un catalogue. */
function bilinguals(value: unknown, path = ""): [string, Bilingual][] {
  if (typeof value !== "object" || value === null) return [];
  if ("fr" in value && "en" in value && typeof value.fr === "string" && typeof value.en === "string") return [[path, value as Bilingual]];
  return Object.entries(value).flatMap(([key, child]) => bilinguals(child, path ? `${path}.${key}` : key));
}

describe("export lisible : textes", () => {
  const all = bilinguals(EXPORT_TEXT).concat(bilinguals(EXPORT_SECTIONS), bilinguals(EXPORT_COLUMNS));

  it("chaque section de l'export est présentée dans une seule section du fichier", () => {
    const keys = Object.keys(fixture()).filter((key) => key !== "exportedAt");
    const shown = Object.values(EXPORT_SECTIONS).flatMap((section) => [...section.keys]);
    expect([...shown].sort()).toEqual([...keys].sort());
    for (const key of keys) expect(Object.keys(EXPORT_COLUMNS), key).toContain(key as ExportDataKey);
  });

  it("chaque libellé a son français et son anglais", () => {
    for (const [path, label] of all) {
      expect(label.fr.trim(), path).not.toBe("");
      expect(label.en.trim(), path).not.toBe("");
    }
  });

  it("anglais sans accents français, français sans anglais oublié et au vouvoiement", () => {
    for (const [path, label] of all) {
      expect(label.en, path).not.toMatch(/[àâäçéèêëîïôöùûüÿœæ«»]/i);
      expect(label.fr, path).not.toMatch(/\b(the|your|you|and|with|data|search|post|posts|likes?|followers|settings|unknown|yes|of)\b/i);
      expect(label.fr, path).not.toMatch(/\b(tu|toi|ton|ta|tes|t')\b/i);
    }
    for (const [path, label] of bilinguals(EXPORT_TEXT).concat(bilinguals(EXPORT_SECTIONS))) {
      if (!["noData", "otherInfo"].includes(path) && label.fr.length > 12) expect(label.fr, path).not.toBe(label.en);
    }
  });

  it("le fichier français n'a pas de mot anglais, l'anglais pas d'accent (hors données de la personne)", () => {
    const fr = visibleText(render());
    expect(fr).not.toMatch(/\b(the|your|you|and|with|No data|Searches|Posts|Likes|Followers|Settings|Unknown|Yes)\b/);
    const data = fixture();
    // Données de la personne sans accent, pour ne vérifier que les textes du fichier.
    data.piecesReceived[0]!.title = "Received piece";
    data.wishlistItems[0]!.title = "Wish";
    data.collectionItems[0]!.wishlist_item_title = "Wish";
    data.profile!.bio = "Fashion";
    data.usageEvents![0]!.brand = "Sezane";
    const en = visibleText(renderExportHtml(data, lookups(), options({ locale: "en", timeZone: "UTC" })));
    expect(en).not.toMatch(/[àâäçéèêëîïôöùûüÿœæ«»]/i);
    expect(en).toContain("Your Spotto data");
  });
});

/** Fausse requête : la base renvoie au plus `maxRows` lignes par requête,
 * avec le total demandé (count: "exact"). */
function fakeTable(rows: string[], { maxRows, count = rows.length, failAt }: { maxRows: number; count?: number | ((call: number) => number); failAt?: number }) {
  const ranges: [number, number][] = [];
  const orders: string[] = [];
  let calls = 0;
  const makeQuery = (): PagedQuery => {
    const query: PagedQuery = {
      order(column) {
        orders.push(column);
        return query;
      },
      range(from, to): PromiseLike<PageResult> {
        calls += 1;
        ranges.push([from, to]);
        if (failAt === calls) return Promise.resolve({ data: null, error: { message: "panne" }, count: null });
        const total = typeof count === "function" ? count(calls) : count;
        const end = Math.min(to + 1, from + maxRows);
        return Promise.resolve({ data: rows.slice(from, end).map((id) => ({ id })), error: null, count: total });
      },
    };
    return query;
  };
  return { makeQuery, ranges, orders };
}

describe("lectures complètes (pagination)", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g"];

  it("« Max rows » (2) plus petit que la page (3) : toutes les lignes, dans l'ordre", async () => {
    const table = fakeTable(ids, { maxRows: 2 });
    const rows = await readAll<{ id: string }>("test", table.makeQuery, ["created_at", "id"], 3);
    expect(rows.map((row) => row.id)).toEqual(ids);
    expect(table.ranges).toEqual([
      [0, 2],
      [2, 4],
      [4, 6],
      [6, 8],
    ]);
    expect(table.orders.slice(0, 2)).toEqual(["created_at", "id"]);
  });

  it("total annoncé jamais atteint, total modifié, panne ou total inconnu : erreur, jamais une liste tronquée", async () => {
    await expect(readAll("test", fakeTable(ids, { maxRows: 2, count: 8 }).makeQuery, ["id"], 3)).rejects.toThrow("7 lignes lues sur 8");
    await expect(readAll("test", fakeTable(ids, { maxRows: 2, count: (call) => (call === 1 ? 7 : 8) }).makeQuery, ["id"], 3)).rejects.toThrow("modifiées");
    await expect(readAll("test", fakeTable(ids, { maxRows: 2, failAt: 2 }).makeQuery, ["id"], 3)).rejects.toThrow("lecture impossible");
    const unknownTotal: PagedQuery = { order: () => unknownTotal, range: () => Promise.resolve({ data: [], error: null, count: null }) };
    await expect(readAll("test", () => unknownTotal, ["id"])).rejects.toThrow("inconnu");
  });

  it("table vide : une seule requête", async () => {
    const table = fakeTable([], { maxRows: 2 });
    expect(await readAll("test", table.makeQuery, ["id"], 3)).toEqual([]);
    expect(table.ranges).toHaveLength(1);
  });

  it("découpe les listes d'identifiants en paquets de 100", () => {
    const list = Array.from({ length: 250 }, (_, i) => i);
    expect(chunks(list).map((part) => part.length)).toEqual([100, 100, 50]);
    expect(chunks([])).toEqual([]);
  });
});

describe("colonnes de la migration 0027, décrites d'avance", () => {
  // La base migrée renvoie ces colonnes même au serveur d'avant (mise en ligne) :
  // chacune doit déjà avoir son libellé, sinon l'export ne serait plus complet.
  it("recherches et propositions : chaque nouvelle colonne a son libellé en français et en anglais", () => {
    const attendues: [keyof typeof EXPORT_COLUMNS, string][] = [
      ["productSearches", "provider"],
      ["productSearches", "provider_status_code"],
      ["productSearches", "run_started_at"],
      ["productMatches", "provider_page_token"],
      ["productMatches", "provider_product_id"],
      ["productMatches", "stores"],
      ["productMatches", "stores_requested_at"],
    ];
    for (const [section, colonne] of attendues) {
      const libelle = (EXPORT_COLUMNS[section] as Record<string, { label: Bilingual }>)[colonne]?.label;
      expect(libelle?.fr.trim(), `${section}.${colonne}`).toBeTruthy();
      expect(libelle?.en.trim(), `${section}.${colonne}`).toBeTruthy();
    }
  });
});

describe("colonnes de la migration 0028, décrites d'avance", () => {
  // Même règle que pour 0027 : la base migrée renvoie ces colonnes même au
  // serveur d'avant (mise en ligne). Chacune doit déjà avoir son libellé, et
  // leurs valeurs par défaut ne changent rien à la page lisible.
  const COLONNES_0028: [keyof typeof EXPORT_COLUMNS, string][] = [
    ["productSearches", "complement_status"],
    ["productSearches", "shopping_calls"],
    ["productSearches", "lens_from_cache"],
    ["productSearches", "served_from_cache"],
    ["productSearches", "text_suggested"],
    ["productSearches", "text_requested_at"],
    ["productSearches", "text_status"],
    ["productSearches", "total_seconds"],
    ["productMatches", "origin"],
  ];

  it("recherches et propositions : chaque nouvelle colonne a son libellé en français et en anglais", () => {
    for (const [section, colonne] of COLONNES_0028) {
      const libelle = (EXPORT_COLUMNS[section] as Record<string, { label: Bilingual }>)[colonne]?.label;
      expect(libelle?.fr.trim(), `${section}.${colonne}`).toBeTruthy();
      expect(libelle?.en.trim(), `${section}.${colonne}`).toBeTruthy();
    }
  });

  it("valeurs par défaut de 0028 sur chaque recherche et chaque pièce (voie C jamais lancée) : page lisible inchangée, aucune colonne inconnue", () => {
    const migrated = fixture();
    for (const row of migrated.productSearches) {
      Object.assign(row, { complement_status: null, shopping_calls: 0, lens_from_cache: false, served_from_cache: false, text_suggested: false, text_requested_at: null, text_status: null, total_seconds: null });
    }
    for (const row of migrated.productMatches) row.origin = "lens";
    for (const locale of ["fr", "en"] as const) {
      const onUnknownColumn = vi.fn();
      expect(visibleText(render({ locale, onUnknownColumn }, migrated))).toBe(visibleText(render({ locale })));
      expect(onUnknownColumn).not.toHaveBeenCalled();
    }
  });
});

describe("colonnes de la migration 0031 (boutiques ensuite), décrites d'avance", () => {
  // Même règle que pour 0028 : la base migrée renvoie ces colonnes à tout
  // serveur. Chacune a déjà son libellé, et leurs valeurs (par défaut, ou
  // celles d'une recherche dont les boutiques sont arrivées après
  // l'affichage) ne changent rien à la page lisible.
  const COLONNES_0031: [keyof typeof EXPORT_COLUMNS, string][] = [
    ["productSearches", "complement_deferred"],
    ["productSearches", "complement_deferred_at"],
    ["productMatches", "lens_rank"],
  ];

  it("chaque nouvelle colonne a son libellé en français et en anglais, dans la version JSON seulement", () => {
    for (const [section, colonne] of COLONNES_0031) {
      const entry = (EXPORT_COLUMNS[section] as Record<string, { label: Bilingual; technical?: boolean }>)[colonne];
      expect(entry?.label.fr.trim(), `${section}.${colonne}`).toBeTruthy();
      expect(entry?.label.en.trim(), `${section}.${colonne}`).toBeTruthy();
      expect(entry?.technical, `${section}.${colonne}`).toBe(true);
    }
  });

  it("valeurs par défaut, puis étape faite : page lisible inchangée, aucune colonne inconnue", () => {
    for (const values of [
      { complement_deferred: null, complement_deferred_at: null, lens_rank: null },
      { complement_deferred: "done", complement_deferred_at: "2026-11-08T10:00:03Z", lens_rank: 2 },
    ]) {
      const migrated = fixture();
      for (const row of migrated.productSearches) Object.assign(row, { complement_deferred: values.complement_deferred, complement_deferred_at: values.complement_deferred_at });
      for (const row of migrated.productMatches) Object.assign(row, { lens_rank: values.lens_rank });
      for (const locale of ["fr", "en"] as const) {
        const onUnknownColumn = vi.fn();
        expect(visibleText(render({ locale, onUnknownColumn }, migrated))).toBe(visibleText(render({ locale })));
        expect(onUnknownColumn).not.toHaveBeenCalled();
      }
    }
  });
});

describe("colonne de la migration 0054 (ordre des boutiques), décrite d'avance", () => {
  it("permis : un libellé en français et en anglais, dans la version JSON seulement", () => {
    expect(EXPORT_COLUMNS.productMatches.brand_shop).toMatchObject({
      label: { fr: "Boutique officielle de la marque de la pièce", en: "Official store of the piece's brand" },
      technical: true,
    });
  });

  it("refusé : jamais dans la page lisible ni comme colonne inconnue, vide (lignes d'avant) comme notée", () => {
    for (const value of [null, true]) {
      const migrated = fixture();
      for (const row of migrated.productMatches) Object.assign(row, { brand_shop: value });
      for (const locale of ["fr", "en"] as const) {
        const onUnknownColumn = vi.fn();
        expect(visibleText(render({ locale, onUnknownColumn }, migrated))).toBe(visibleText(render({ locale })));
        expect(onUnknownColumn).not.toHaveBeenCalled();
      }
    }
  });
});

describe("colonne de la migration 0056 (stock affiché), décrite d'avance", () => {
  it("permis : un libellé en français et en anglais qui dit d'où et de quand vient le stock, dans la version JSON seulement", () => {
    expect(EXPORT_COLUMNS.productMatches.in_stock).toMatchObject({
      label: { fr: "En stock d'après Google, au moment de la recherche", en: "In stock according to Google, at the time of the search" },
      technical: true,
    });
  });

  it("refusé : jamais dans la page lisible ni comme colonne inconnue, vide (inconnu, lignes d'avant), oui ou non", () => {
    for (const value of [null, true, false]) {
      const migrated = fixture();
      for (const row of migrated.productMatches) Object.assign(row, { in_stock: value });
      for (const locale of ["fr", "en"] as const) {
        const onUnknownColumn = vi.fn();
        expect(visibleText(render({ locale, onUnknownColumn }, migrated))).toBe(visibleText(render({ locale })));
        expect(onUnknownColumn).not.toHaveBeenCalled();
      }
    }
  });
});

describe("colonne de la migration 0055 (verdict), décrite d'avance", () => {
  it("permis : un libellé en français et en anglais qui dit ce que veut dire chaque palier, dans la version JSON seulement", () => {
    expect(EXPORT_COLUMNS.productMatches.title_tier).toMatchObject({
      label: {
        fr: "Le titre de l'offre nomme la marque et le modèle de la pièce (0), la marque sans le modèle (1), sinon (2) : marque absente du titre, non donnée ou trop courte pour être reconnue (« Cette pièce dans d'autres boutiques »)",
        en: "The offer's title names the piece's brand and model (0), the brand without the model (1), otherwise (2): brand not in the title, not given or too short to be recognised (“This piece at other shops”)",
      },
      technical: true,
    });
  });

  it("refusé : le palier 2 n'est jamais dit « aucun » / \"neither\" — un titre qui nomme le modèle sans la marque est aussi au palier 2", () => {
    expect(verdictTier("Air Max 90 baskets blanches", { brand: "Nike", model: "Air Max 90" })).toBe(2);
    const label = EXPORT_COLUMNS.productMatches.title_tier!.label;
    expect(label.fr).not.toMatch(/aucun|ni l'un|rien|seule/);
    expect(label.en).not.toMatch(/neither|nothing|none|only/);
  });

  it("refusé : le palier 2 n'est jamais dit « pas la marque » / \"not the brand\" — une marque faite de petits mots (« On ») ou vide donne aussi 2, même nommée dans le titre", () => {
    expect(verdictTier("On Cloud 5 chaussures", { brand: "On", model: "Cloud 5" })).toBe(2);
    expect(verdictTier("On Cloud 5 chaussures", { brand: "", model: "Cloud 5" })).toBe(2);
    const label = EXPORT_COLUMNS.productMatches.title_tier!.label;
    expect(label.fr).not.toContain("pas la marque");
    expect(label.en).not.toContain("not the brand");
    expect(label.fr).toContain("trop courte pour être reconnue");
    expect(label.en).toContain("too short to be recognised");
  });

  it("refusé : jamais dans la page lisible ni comme colonne inconnue, vide (lignes d'avant, autres sections) comme noté", () => {
    for (const value of [null, 0, 1, 2]) {
      const migrated = fixture();
      for (const row of migrated.productMatches) Object.assign(row, { title_tier: value });
      for (const locale of ["fr", "en"] as const) {
        const onUnknownColumn = vi.fn();
        expect(visibleText(render({ locale, onUnknownColumn }, migrated))).toBe(visibleText(render({ locale })));
        expect(onUnknownColumn).not.toHaveBeenCalled();
      }
    }
  });
});

describe("colonne de la migration 0028 (voie C) : origine des pièces proposées", () => {
  /** Le jeu de données, avec une origine par pièce (dans l'ordre des rangs). */
  const withOrigins = (origins: readonly string[]) => {
    const data = fixture();
    data.productMatches.forEach((row, index) => (row.origin = origins[index]));
    return data;
  };

  it("recherche visuelle (valeur par défaut de toute pièce une fois 0028 appliquée) : rien n'est ajouté, la page lisible reste celle d'avant", () => {
    for (const locale of ["fr", "en"] as const) {
      const before = render({ locale });
      const after = render({ locale }, withOrigins(["lens", "lens", "lens", "lens", "lens"]));
      expect(sectionHtml(after, "searches")).toBe(sectionHtml(before, "searches"));
      expect(visibleText(after)).toBe(visibleText(before));
    }
  });

  it("boutiques et vos mots : l'origine en clair, en français et en anglais ; jamais la valeur brute", () => {
    const data = withOrigins(["lens", "shopping", "words", "shopping", "lens"]);
    const fr = visibleText(render({}, data));
    expect(fr.match(/Origine Boutiques/g)).toHaveLength(2);
    expect(fr.match(/Origine Vos mots/g)).toHaveLength(1);
    expect(fr).not.toMatch(/Origine (Recherche visuelle|lens|shopping|words)/);
    const en = visibleText(render({ locale: "en" }, data));
    expect(en.match(/Origin Retailers/g)).toHaveLength(2);
    expect(en.match(/Origin Your words/g)).toHaveLength(1);
    expect(en).not.toMatch(/Origin (Visual search|lens|shopping|words)/);
  });
});

describe("messages privés (lot messages, migration 0032)", () => {
  it("chaque conversation avec l'autre membre, puis ses messages dans l'ordre, l'envie jointe comprise", () => {
    const page = render();
    const messages = spaces(decode(sectionHtml(page, "messages")));
    expect(messages).toContain("Vos messages");
    expect(messages).toContain("Conversation avec @alexis (Alexis Martin)");
    expect(messages).toContain("Messages échangés (2)");
    expect(messages.indexOf("Regarde ce sac")).toBeLessThan(messages.indexOf("Reponse masquee"));
    expect(messages).toContain("Sac cabas");
    expect(messages).toContain("89 €");
    expect(messages).toContain("Voir la pièce chez Boutique");
    // Image d'un message envoyé : la copie de notre stockage, affichée.
    expect(messages).toContain(`<img src="${own("post-media", "message-mini.jpg")}"`);
    expect(messages).toContain("Aucune : conversation ouverte");
  });

  it("un compte qui a bloqué la personne n'est jamais nommé ; un message reçu masqué n'est jamais présenté comme tel", () => {
    const messages = spaces(decode(sectionHtml(render(), "messages")));
    expect(messages).toContain("Conversation avec un compte Spotto");
    expect(messages).not.toContain("bloqueur");
    expect(messages).not.toContain("Nom Secret");
    expect(messages).toContain("Reçue, refusée par vous");
    // Le texte du message reçu reste (c'est une donnée de la personne), jamais la décision.
    expect(messages).toContain("Reponse masquee");
    expect(messages).not.toContain("Masqué par la modération");
  });

  it("en anglais", () => {
    const data = fixture();
    const messages = spaces(decode(sectionHtml(renderExportHtml(data, lookups(), options({ locale: "en", timeZone: "UTC" })), "messages")));
    expect(messages).toContain("Your messages");
    expect(messages).toContain("Conversation with @alexis (Alexis Martin)");
    expect(messages).toContain("Messages exchanged (2)");
    expect(messages).toContain("None: open conversation");
  });

  // Messages, plus de confort (migration 0044).
  it("un message supprimé : celui de l'autre membre arrive sans contenu ; le vôtre, conservé pour la modération, le dit ; une publication envoyée n'est jamais décrite", () => {
    const data = fixture();
    const [own, received] = data.messages as Record<string, unknown>[];
    Object.assign(own!, { deleted_at: "2026-10-23T10:00:00+00:00", updated_at: "2026-10-23T10:00:00+00:00", shared_post: false, post_id: null, reply_to_id: null });
    Object.assign(received!, { body: null, deleted_at: "2026-10-24T11:00:00+00:00", updated_at: "2026-10-24T11:00:00+00:00", shared_post: false, post_id: null, reply_to_id: null });
    data.messages.push({ ...own, id: "d0400000-0000-4000-8000-000000000001", body: null, wish_title: null, wish_image_url: null, wish_image_thumb_url: null, deleted_at: null, shared_post: true, post_id: "p9000000-0000-4000-8000-000000000009", reply_to_id: "d0200000-0000-4000-8000-000000000001", created_at: "2026-10-25T08:00:00+00:00" });
    const page = renderExportHtml(data, lookups(), options());
    const messages = spaces(visibleText(sectionHtml(page, "messages")));
    // Le vôtre : son contenu est resté (signalé avant d'être supprimé), la mention le dit.
    expect(messages).toContain("Regarde ce sac");
    expect(messages).toContain("Supprimé le 23 octobre 2026");
    expect(messages).toContain("Supprimé par vous, conservé pour la modération");
    // Celui de l'autre membre : la date, « Message supprimé », rien d'autre.
    expect(messages).toContain("Supprimé le 24 octobre 2026");
    expect(messages).toContain("Message supprimé");
    expect(messages).not.toContain("Reponse masquee");
    // Publication envoyée et réponse : dites, jamais décrites (aucun identifiant dans la partie lisible).
    expect(messages).toContain("Publication envoyée dans ce message Oui");
    expect(messages).toContain("En réponse à un autre message Oui");
    expect(visibleText(sectionHtml(page, "messages"))).not.toContain("p9000000");
    expect(EXPORT_COLUMNS.messages.post_id).toMatchObject({ technical: true });
    expect(EXPORT_COLUMNS.messages.updated_at).toMatchObject({ technical: true });
    expect(page).not.toContain("Autres informations");
  });

  // Lot réactions (migration 0060, décision du fondateur du 14 décembre
  // 2026) : la réaction choisie, en mots (jamais l'émoji, que l'app dessine).
  it("vos réactions aux messages : la conversation, la réaction et la date ; un compte en blocage n'est jamais nommé", () => {
    const data = fixture();
    data.messageReactions.push({ message_id: "d0300000-0000-4000-8000-000000000001", conversation_id: data.conversations[1]!.conversation_id, other_user_id: data.conversations[1]!.other_user_id, kind: "heart", created_at: "2026-10-21T09:30:00+00:00" });
    const page = renderExportHtml(data, lookups(), options());
    const messages = spaces(visibleText(sectionHtml(page, "messages")));
    expect(messages).toContain("Vos réactions aux messages (2)");
    expect(messages).toContain("Dans votre conversation avec @alexis (Alexis Martin)");
    expect(messages).toContain("Réaction Rire");
    expect(messages).toContain("Réagi le 20 octobre 2026");
    expect(messages).toContain("Dans votre conversation avec Un compte Spotto");
    expect(messages).toContain("Réaction J'aime (cœur)");
    expect(messages).not.toContain("bloqueur");
    expect(messages).not.toContain("laugh");
    expect(page).not.toContain("Autres informations");
    const english = spaces(visibleText(sectionHtml(renderExportHtml(fixture(), lookups(), options({ locale: "en", timeZone: "UTC" })), "messages")));
    expect(english).toContain("Your reactions to messages (1)");
    expect(english).toContain("In your conversation with @alexis (Alexis Martin)");
    expect(english).toContain("Reaction Laugh");
    expect(english).toContain("Reacted on");
    // Chacune des six a son libellé, en français et en anglais (une clé inconnue s'afficherait telle quelle).
    for (const kind of MESSAGE_REACTION_KINDS) {
      expect(MESSAGE_REACTION_LABELS[kind].fr, kind).not.toBe("");
      expect(MESSAGE_REACTION_LABELS[kind].en, kind).not.toBe("");
    }
    expect(EXPORT_COLUMNS.messageReactions.kind.label).toEqual({ fr: "Réaction", en: "Reaction" });
    // Aucune réaction : pas de sous-titre.
    const none = fixture();
    none.messageReactions = [];
    expect(spaces(decode(sectionHtml(renderExportHtml(none, lookups(), options()), "messages")))).not.toContain("Vos réactions aux messages");
  });

  it("le réglage « Qui peut vous écrire » est dans le profil", () => {
    const account = spaces(decode(sectionHtml(render(), "account")));
    expect(account).toContain("Qui peut vous écrire");
    expect(account).toContain("Tout le monde (sous forme d'invitation)");
  });

  // Lot « messages vus » (migration 0043) : le réglage, et la date de la
  // dernière lecture de chaque conversation (gardée depuis 0032).
  it("le réglage « Confirmations de lecture » est dans le profil, en français et en anglais ; absent tant que la colonne n'existe pas", () => {
    const base = fixture();
    expect(spaces(visibleText(sectionHtml(render(), "account")))).not.toContain("Confirmations de lecture");
    const withSetting = (value: boolean) => ({ ...base, profile: { ...base.profile!, read_receipts: value } });
    expect(spaces(visibleText(sectionHtml(render({}, withSetting(true)), "account")))).toContain("Confirmations de lecture Oui");
    expect(spaces(visibleText(sectionHtml(render({}, withSetting(false)), "account")))).toContain("Confirmations de lecture Non");
    const en = spaces(visibleText(sectionHtml(renderExportHtml(withSetting(false), lookups(), options({ locale: "en", timeZone: "UTC" })), "account")));
    expect(en).toContain("Read receipts No");
    expect(EXPORT_COLUMNS.profile.read_receipts.label).toEqual({ fr: "Confirmations de lecture", en: "Read receipts" });
    // Depuis quand vos lectures peuvent être montrées : une date du membre, comme les autres dates de son profil.
    const withSince = (value: boolean) => ({ ...base, profile: { ...base.profile!, read_receipts: value, read_receipts_since: "2026-11-18T09:30:00.000+00:00" } });
    expect(spaces(visibleText(sectionHtml(render(), "account")))).not.toContain("activées pour la dernière fois");
    for (const value of [true, false]) {
      const account = spaces(visibleText(sectionHtml(render({}, withSince(value)), "account")));
      expect(account).toContain("Confirmations de lecture activées pour la dernière fois le 18 novembre 2026");
      // Sous son libellé, jamais sous le nom de la colonne.
      expect(account).not.toContain("read_receipts_since");
    }
    expect(spaces(visibleText(sectionHtml(renderExportHtml(withSince(true), lookups(), options({ locale: "en", timeZone: "UTC" })), "account")))).toContain("Read receipts last turned on");
    expect(EXPORT_COLUMNS.profile.read_receipts_since.label).toEqual({ fr: "Confirmations de lecture activées pour la dernière fois le", en: "Read receipts last turned on" });
    // La date de votre dernière lecture de chaque conversation y figure aussi.
    expect(spaces(visibleText(sectionHtml(render(), "messages")))).toContain("Lue pour la dernière fois le 20 octobre 2026");
    expect(EXPORT_COLUMNS.conversations.last_read_at.label).toEqual({ fr: "Lue pour la dernière fois le", en: "Last read on" });
  });
});

describe("collections d'envies (lot collections, migration 0033)", () => {
  it("chaque collection, qui la voit, puis ses envies avec l'image montrée aux amis (copie Spotto)", () => {
    const collections = spaces(decode(sectionHtml(render(), "collections")));
    expect(collections).toContain("Vos collections");
    expect(collections).toContain("Cadeaux pour Noel");
    expect(collections).toContain("Qui la voit");
    expect(collections).toContain("Vos amis");
    expect(collections).toContain("Plus tard");
    expect(collections).toContain("Vous seul (privée)");
    expect(collections).toContain("Envies rangées (1)");
    expect(collections).toContain("Envie dangereuse");
    expect(collections).toContain(`<img src="${own("post-media", "collection-mini.jpg")}"`);
    // Le sommaire compte les collections.
    expect(visibleText(render())).toContain("Vos collections (2)");
  });

  it("en anglais, et l'intro des Envies dit l'exception des collections montrées aux amis", () => {
    const en = spaces(decode(sectionHtml(renderExportHtml(fixture(), lookups(), options({ locale: "en", timeZone: "UTC" })), "collections")));
    expect(en).toContain("Your collections");
    expect(en).toContain("Who can see it");
    expect(en).toContain("Your friends");
    expect(en).toContain("You alone (private)");
    expect(en).toContain("Saved wishes (1)");
    expect(visibleText(render())).toContain("Vos Envies sont privées, sauf celles que vous rangez dans une collection montrée à vos amis.");
  });
});

describe("export lisible : vidéos spottées (revue de sécurité, migrations 0038 et 0039)", () => {
  it("spots et confirmations, en français : la vidéo en lien, d'où venait l'image, le moment, la date ; jamais l'identifiant de la recherche", () => {
    const page = render();
    const section = spaces(visibleText(sectionHtml(page, "videos")));
    expect(section).toContain(EXPORT_SECTIONS.videos.title.fr);
    expect(section).toContain("sans votre nom");
    expect(section).toContain("Vidéos spottées (1)");
    expect(section).toContain("Vidéo Instagram");
    expect(section).toContain("D'où venait l'image Image du lecteur Instagram");
    expect(section).toContain("Moment de la vidéo à 1 min 15 s");
    expect(section).toContain("Associée le 10 octobre 2026");
    expect(section).toContain("Pièces confirmées (1)");
    expect(section).toContain("Veste <b>reperee</b>");
    expect(section).toContain("Ouvrir la vidéo (tiktok.com)");
    expect(section).not.toContain("5e000000");
    expect(sectionHtml(page, "videos")).not.toContain("<b>reperee</b>");
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.videos.title.fr} (1)`);
  });

  it("en anglais", () => {
    const section = spaces(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "videos")));
    expect(section).toContain("Your spotted videos");
    expect(section).toContain("Instagram video");
    expect(section).toContain("Image from the Instagram player");
    expect(section).toContain("at 1 min 15 s");
    expect(section).toContain("Confirmed pieces (1)");
  });

  it("sans spot ni confirmation : la section dit « Aucune donnée »", () => {
    const data = { ...fixture(), videoSpots: [], videoConfirmations: [] };
    expect(visibleText(sectionHtml(render({}, data), "videos"))).toContain(EXPORT_TEXT.noData.fr);
  });
});

describe("export lisible : alertes prix et stock (lot 2, migration 0036)", () => {
  it("cloches, suivi, alertes et signalements, en français : au jour près, jamais l'empreinte de la pièce", () => {
    const page = render();
    const section = spaces(visibleText(sectionHtml(page, "alerts")));
    expect(section).toContain(EXPORT_SECTIONS.alerts.title.fr);
    expect(section).toContain("Cloches (1)");
    expect(section).toContain("Prévenir d'une baisse de prix Oui");
    expect(section).toContain("Prévenir quand elle est épuisée Non");
    expect(section).toContain("Prix de référence 99,90 €");
    expect(section).toContain("Dernière fois vue le 8 octobre 2026");
    expect(section).toContain("Stock Disponible");
    expect(section).toContain("Baisse de prix");
    expect(section).toContain("Ancien prix 120 €");
    expect(section).toContain("Nouveau prix 99,90 €");
    expect(section).toContain("État Envoyée");
    expect(section).toContain("Signalée « Plus disponible » le 9 octobre 2026");
    // Jamais l'heure d'une observation, ni l'empreinte de la pièce signalée (seulement dans le JSON).
    expect(section).not.toContain("vue le 8 octobre 2026 à");
    expect(section).not.toContain("Plus disponible » le 9 octobre 2026 à");
    expect(section).not.toContain("a".repeat(64));
    // Une ligne dans le sommaire, avec le nombre de cloches.
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.alerts.title.fr} (1)`);
  });

  it("en anglais", () => {
    const section = spaces(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "alerts")));
    expect(section).toContain("Your price and stock alerts");
    expect(section).toContain("Price drop");
    expect(section).toContain("Last seen on October 8, 2026");
    expect(section).toContain("Status Sent");
    expect(section).toContain("Reported “No longer available” on October 9, 2026");
  });

  // Lot « durcissement des alertes » (0040) : le pays gardé pour vos prix,
  // l'origine d'un « épuisée » et le jour d'un achat sont exportés aussi.
  it("garde-fous des alertes : « épuisée selon », pays de vos prix et jour d'achat, en français et en anglais", () => {
    const base = fixture();
    const row = { ...base.wishTracking[0]!, stock_state: "sold_out", sold_out_source: "members", member_country: "fr", bought_on: "2026-10-10" };
    const data = { ...base, wishTracking: [row] };
    const fr = visibleText(sectionHtml(render({}, data), "alerts"));
    expect(fr).toContain("Épuisée selon des membres");
    expect(fr).toContain("Pays de vos prix fr");
    expect(fr).toContain("Achetée le 10 octobre 2026");
    const en = visibleText(sectionHtml(renderExportHtml(data, lookups(), options({ locale: "en", timeZone: "UTC" })), "alerts"));
    expect(en).toContain("Sold out according to members");
    expect(en).toContain("Bought on October 10, 2026");
    // Sans ces informations (base sans 0040) : rien ne s'affiche à leur place.
    const plain = visibleText(sectionHtml(render({}, base), "alerts"));
    expect(plain).not.toContain("Épuisée selon");
    expect(plain).not.toContain("Achetée le");
  });

  // Nouvelle version des alertes (0041) : le seuil de la cloche, le jour
  // d'envoi (aucune heure), et pour chaque signalement s'il aidait les
  // autres membres ; « Aider les autres membres » dans le compte.
  it("nouvelle version (0041) : seuil, jour d'envoi, signalement qui aide les autres, « Aider les autres membres », en français et en anglais", () => {
    const base = fixture();
    const data = {
      ...base,
      profile: { ...base.profile!, price_alerts_enabled: true, help_others: false },
      wishWatches: [{ ...base.wishWatches[0]!, target_price: 89.9, target_currency: "EUR", target_country: "fr", below_target: true }],
      wishTracking: [{ ...base.wishTracking[0]!, ref_price: undefined, ref_currency: undefined, ref_set_on: undefined, sold_out_source: "reported", stock_state: "sold_out" }],
      wishAlertEvents: [{ ...base.wishAlertEvents[0]!, sent_on: "2026-10-08" }],
      stockReports: [{ ...base.stockReports[0]!, country: "gb", helps_others: true, in_streak: false }],
    };
    const fr = spaces(visibleText(sectionHtml(render({}, data), "alerts")));
    expect(fr).toContain("Prévenir si le prix passe sous 89,90 €");
    expect(fr).toContain("Envoyée le 8 octobre 2026");
    expect(fr).toContain("Comptait pour les autres membres");
    expect(fr).toContain("Pays de la recherche gb");
    expect(fr).toContain("Dans la série en cours");
    expect(fr).toContain("Épuisée selon vous");
    expect(fr).not.toMatch(/Envoyée le 8 octobre 2026 à/);
    const account = spaces(visibleText(sectionHtml(render({}, data), "account")));
    expect(account).toContain("Aider les autres membres");
    const en = spaces(visibleText(sectionHtml(renderExportHtml(data, lookups(), options({ locale: "en", timeZone: "UTC" })), "alerts")));
    expect(en).toContain("Notify me if the price drops below €89.90");
    expect(en).toContain("Sent on October 8, 2026");
    expect(en).toContain("Counted for other members");
    expect(en).toContain("Search country gb");
    expect(en).toContain("Sold out according to you");
    expect(spaces(visibleText(sectionHtml(renderExportHtml(data, lookups(), options({ locale: "en", timeZone: "UTC" })), "account")))).toContain("Help other members");
  });

  it("sans alerte : la section dit « Aucune donnée »", () => {
    const data = { ...fixture(), wishWatches: [], wishTracking: [], wishAlertEvents: [], stockReports: [] };
    expect(visibleText(sectionHtml(render({}, data), "alerts"))).toContain(EXPORT_TEXT.noData.fr);
  });
});

describe("export lisible : essayage virtuel (migration 0042)", () => {
  it("statut d'âge, consentement, essais, essais offerts et signalements, en français ; jamais d'image", () => {
    const page = render();
    const html = sectionHtml(page, "tryon");
    const section = spaces(visibleText(html));
    expect(section).toContain(EXPORT_SECTIONS.tryon.title.fr);
    expect(section).toContain("Vos photos ne sont pas conservées");
    // « Avis » (0064, 30 décembre 2026) : l'image envoyée à un ami, 30 jours au plus.
    expect(section).toContain("elle est alors gardée 30 jours au plus");
    expect(section).toContain("Essais envoyés à un ami (1)");
    expect(section).toContain("Pièces essayées Veste en daim camel");
    expect(section).toContain("Image gardée jusqu'au");
    // « Avis dans le Fil » (0067) : l'image publiée vit autant que la publication.
    expect(section).toContain("elle est gardée tant que la publication existe");
    expect(section).toContain("Essais publiés dans votre Fil (1)");
    expect(section).toContain("Pièces essayées Trench en coton, Manteau en laine");
    expect(section).toContain("Avis demandé Laquelle des pièces");
    expect(section).toContain("Vos réponses aux essais publiés (2)");
    expect(section).toContain("Votre réponse Pièce n° 2");
    expect(section).toContain("Question posée « Oui » ou « Non » Votre réponse Non");
    // Une seule réponse a changé : une seule date de changement.
    expect(section.split("Réponse changée le")).toHaveLength(2);
    expect(section).toContain("Statut d'âge Majeur (18 ans ou plus)");
    expect(section).toContain("Version du texte accepté 2026-12-v4");
    expect(section).toContain("Essais (2)");
    expect(section).toContain("Résultat Réussi");
    expect(section).toContain("Décompté sur Essais gratuits du mois");
    expect(section).toContain("Résultat Échoué (non décompté)");
    expect(section).toContain("Raison de l'échec Silhouette non reconnue sur la photo");
    expect(section).toContain("Essais offerts (1)");
    expect(section).toContain("5 essais offerts");
    expect(section).toContain("Référence de la commande CMD-2026-0042");
    expect(section).toContain("Essais restants 4");
    expect(section).toContain("Ce n'est pas la bonne pièce");
    expect(section).toContain("Votre précision Ce n'est pas la bonne veste.");
    // Identifiants internes (pièce, essai) : seulement dans la version JSON.
    expect(section).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(html).not.toContain("<img");
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.tryon.title.fr} (2)`);
  });

  it("en anglais", () => {
    const section = spaces(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "tryon")));
    expect(section).toContain("Your virtual try-on");
    expect(section).toContain("Age status Adult (18 or older)");
    expect(section).toContain("Try-ons (2)");
    expect(section).toContain("Reason for the failure Figure not detected in the photo");
    expect(section).toContain("Free try-ons granted (1)");
    expect(section).toContain("Not the right piece");
    expect(section).toContain("Question asked “Yes” or “No” Your answer No");
  });

  it("sans essayage : la section dit « Aucune donnée »", () => {
    const data = { ...fixture(), tryonProfile: null, tryonEvents: [], tryonBonusGrants: [], tryonShares: [], tryonPosts: [], tryonVotes: [], tryonReports: [], tryonProviderJobs: [] };
    expect(visibleText(sectionHtml(render({}, data), "tryon"))).toContain(EXPORT_TEXT.noData.fr);
  });
});

// Compte privé (lot « vie sociale », migration 0045).
describe("export lisible : compte privé et demandes d'abonnement", () => {
  const spaces = (text: string) => text.replace(/\s+/g, " ");

  it("le profil dit « Compte privé : Oui / Non » ; rien tant que la colonne n'existe pas", () => {
    const base = fixture();
    const account = (isPrivate?: boolean, locale: "fr" | "en" = "fr") =>
      spaces(visibleText(sectionHtml(render({ locale }, { ...base, profile: { ...base.profile!, ...(isPrivate === undefined ? {} : { is_private: isPrivate }) } }), "account")));
    expect(account(true)).toContain("Compte privé Oui");
    expect(account(false)).toContain("Compte privé Non");
    expect(account(true, "en")).toContain("Private account Yes");
    expect(account()).not.toContain("Compte privé");
  });

  it("les demandes en attente, envoyées et reçues, avec le nom du compte et la date ; comptées au sommaire", () => {
    const page = render({ timeZone: "UTC" });
    const section = spaces(visibleText(sectionHtml(page, "followRequests")));
    expect(section).toContain(EXPORT_SECTIONS.followRequests.title.fr);
    expect(section).toContain("Demandes envoyées (1)");
    expect(section).toContain("@alexis");
    expect(section).toContain("Demandes reçues (1)");
    expect(section).toContain("Demandé le 11 octobre 2026");
    expect(section).toContain("Reçue le 12 octobre 2026");
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.followRequests.title.fr} (2)`);
    const english = spaces(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "followRequests")));
    expect(english).toContain("Requests sent (1)");
    expect(english).toContain("Requests received (1)");
  });

  it("un compte qui n'est pas connu de l'export (blocage) n'est jamais nommé ; sans demande : « Aucune donnée »", () => {
    const blocked = { ...fixture(), followRequestsSent: [{ target_id: BLOCKED, created_at: "2026-10-11T09:00:00+00:00" }], followRequestsReceived: [] };
    const section = visibleText(sectionHtml(render({}, blocked), "followRequests"));
    expect(section.toLowerCase()).not.toContain("importun");
    expect(section).toContain(EXPORT_TEXT.someone.fr);
    const none = { ...fixture(), followRequestsSent: [], followRequestsReceived: [] };
    expect(visibleText(sectionHtml(render({}, none), "followRequests"))).toContain(EXPORT_TEXT.noData.fr);
  });
});

// Commentaires : réponses, « j'aime », mentions (lot « vie sociale », migration 0046).
describe("export lisible : réponses, commentaires aimés, mentions", () => {
  const spaces = (text: string) => text.replace(/\s+/g, " ");

  it("le profil dit qui peut vous mentionner, en clair ; rien tant que la colonne n'existe pas", () => {
    const base = fixture();
    const account = (mentionsFrom?: string, locale: "fr" | "en" = "fr") =>
      spaces(visibleText(sectionHtml(render({ locale }, { ...base, profile: { ...base.profile!, ...(mentionsFrom === undefined ? {} : { mentions_from: mentionsFrom }) } }), "account")));
    expect(account("following")).toContain("Qui peut vous mentionner Les comptes que vous suivez");
    expect(account("everyone")).toContain("Qui peut vous mentionner Tout le monde");
    expect(account("nobody")).toContain("Qui peut vous mentionner Personne");
    expect(account("nobody", "en")).toContain("Who can mention you No one");
    expect(account()).not.toContain("Qui peut vous mentionner");
  });

  it("un commentaire qui est une réponse le dit, sans montrer d'identifiant ; un commentaire ordinaire ne dit rien", () => {
    const base = fixture();
    const reply = { ...base, comments: [{ ...base.comments[0]!, parent_id: "c0000000-0000-4000-8000-000000000009" }] };
    const section = spaces(visibleText(sectionHtml(render({}, reply), "comments")));
    expect(section).toContain("Réponse à un autre commentaire Oui");
    expect(section).not.toContain("c0000000-0000-4000-8000-000000000009");
    const plain = { ...base, comments: [{ ...base.comments[0]!, parent_id: null }] };
    expect(spaces(visibleText(sectionHtml(render({}, plain), "comments")))).not.toContain("Réponse à un autre commentaire");
  });

  it("les commentaires aimés : la date, jamais le texte d'un autre ; comptés avec les « j'aime » au sommaire", () => {
    const page = render({ timeZone: "UTC" });
    const section = spaces(visibleText(sectionHtml(page, "likes")));
    expect(section).toContain(`Publications aimées (${fixture().reactionsGiven.length})`);
    expect(section).toContain("Commentaires aimés (1)");
    expect(section).toContain("Un commentaire");
    expect(section).toContain("Aimé le 13 octobre 2026");
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.likes.title.fr} (${fixture().reactionsGiven.length + 1})`);
    // Sans commentaire aimé : la section d'avant, sans sous-titres.
    const none = spaces(visibleText(sectionHtml(render({}, { ...fixture(), commentReactionsGiven: [] }), "likes")));
    expect(none).not.toContain("Commentaires aimés");
    expect(none).not.toContain("Publications aimées");
    expect(spaces(visibleText(sectionHtml(render({ locale: "en" }), "likes")))).toContain("Liked comments (1)");
  });

  it("les mentions reçues et écrites, avec le compte, le pseudo écrit et la date ; comptées au sommaire", () => {
    const page = render({ timeZone: "UTC" });
    const section = spaces(visibleText(sectionHtml(page, "mentions")));
    expect(section).toContain(EXPORT_SECTIONS.mentions.title.fr);
    expect(section).toContain("Mentions de vous (1)");
    expect(section).toContain("Mentions que vous avez écrites (1)");
    expect(section).toContain("@alexis (Alexis Martin)");
    expect(section).toContain("Pseudo écrit @camille");
    expect(section).toContain("Pseudo écrit @alexis");
    expect(section).toContain("Mentionné(e) le 13 octobre 2026");
    expect(section).toContain("Écrite le 13 octobre 2026");
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.mentions.title.fr} (2)`);
    const english = spaces(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "mentions")));
    expect(english).toContain("Mentions of you (1)");
    expect(english).toContain("Mentions you wrote (1)");
  });

  it("un compte qui n'est pas connu de l'export (blocage) n'est jamais nommé ; sans mention : « Aucune donnée »", () => {
    const blocked = {
      ...fixture(),
      mentionsReceived: [{ comment_id: "c0000000-0000-4000-8000-000000000002", author_id: BLOCKER, handle: "camille", created_at: "2026-10-13T10:00:00+00:00" }],
      mentionsMade: [{ comment_id: "c0000000-0000-4000-8000-000000000001", user_id: BLOCKED, handle: "importun", created_at: "2026-10-13T11:00:00+00:00" }],
    };
    const section = visibleText(sectionHtml(render({}, blocked), "mentions"));
    expect(section.toLowerCase()).not.toContain("bloqueur");
    expect(section).not.toContain("Nom Secret");
    // Le compte bloqué par la personne n'est nommé que dans « Comptes bloqués ».
    expect(section).not.toContain("Importun");
    expect(section).toContain(EXPORT_TEXT.someone.fr);
    const none = { ...fixture(), mentionsReceived: [], mentionsMade: [] };
    expect(visibleText(sectionHtml(render({}, none), "mentions"))).toContain(EXPORT_TEXT.noData.fr);
  });
});

describe("export lisible : plusieurs photos, personnes identifiées (migration 0047)", () => {
  it("une publication montre ses autres photos, dans l'ordre, après la première ; sans identifiant visible", () => {
    const section = sectionHtml(render(), "posts");
    const second = section.indexOf(own("post-media", "photo-2-mini.jpg"));
    const third = section.indexOf(own("post-media", "photo-3-mini.jpg"));
    expect(second).toBeGreaterThan(section.indexOf(own("post-media", "photo-mini.jpg")));
    expect(third).toBeGreaterThan(second);
    expect(spaces(visibleText(section))).toContain("Autres photos");
    expect(spaces(visibleText(sectionHtml(render({ locale: "en" }), "posts")))).toContain("Other photos");
    // Une publication d'une seule photo ne dit rien de plus.
    expect(visibleText(sectionHtml(render({}, { ...fixture(), postMedia: [] }), "posts"))).not.toContain("Autres photos");
  });

  it("les personnes identifiées et les publications où vous l'êtes, avec le compte et la date ; « une publication indisponible » quand vous ne la voyez plus ; comptées au sommaire", () => {
    const page = render({ timeZone: "UTC" });
    const section = spaces(visibleText(sectionHtml(page, "peopleTags")));
    expect(section).toContain(EXPORT_SECTIONS.peopleTags.title.fr);
    expect(section).toContain("Personnes que vous avez identifiées (1)");
    expect(section).toContain("Publications où l'on vous a identifié(e) (2)");
    expect(section).toContain("@alexis (Alexis Martin)");
    expect(section).toContain("Sur votre publication");
    expect(section).toContain("Sur une publication de @alexis (Alexis Martin)");
    expect(section).toContain("Sur une publication indisponible");
    expect(section).toContain("Identifié(e) le 14 octobre 2026");
    // La colonne technique n'est jamais écrite telle quelle.
    expect(section).not.toContain("Vous pouvez encore voir la publication");
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.peopleTags.title.fr} (3)`);
    const english = spaces(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "peopleTags")));
    expect(english).toContain("People you tagged (1)");
    expect(english).toContain("Posts you are tagged in (2)");
    expect(english).toContain("On an unavailable post");
  });

  it("un compte qui n'est pas connu de l'export (blocage) n'est jamais nommé ; sans identification : « Aucune donnée »", () => {
    const blocked = {
      ...fixture(),
      peopleTagsMade: [{ post_id: "90000000-0000-4000-8000-000000000001", user_id: BLOCKED, created_at: "2026-10-14T09:00:00+00:00" }],
      peopleTagsReceived: [{ post_id: "90000000-0000-4000-8000-000000000003", author_id: BLOCKER, created_at: "2026-10-14T10:00:00+00:00", post_available: true }],
    };
    const section = visibleText(sectionHtml(render({}, blocked), "peopleTags"));
    expect(section.toLowerCase()).not.toContain("bloqueur");
    expect(section).not.toContain("Nom Secret");
    expect(section).not.toContain("Importun");
    expect(section).toContain(EXPORT_TEXT.someone.fr);
    const none = { ...fixture(), peopleTagsMade: [], peopleTagsReceived: [] };
    expect(visibleText(sectionHtml(render({}, none), "peopleTags"))).toContain(EXPORT_TEXT.noData.fr);
  });
});

describe("export lisible : publications enregistrées (migration 0048)", () => {
  it("chaque publication enregistrée : son auteur quand vous la voyez encore, la collection, la date ; comptées au sommaire", () => {
    const page = render({ timeZone: "UTC" });
    const section = spaces(visibleText(sectionHtml(page, "savedPosts")));
    expect(section).toContain(EXPORT_SECTIONS.savedPosts.title.fr);
    expect(section).toContain("une publication de @alexis (Alexis Martin)");
    expect(section).toContain("Rangée dans Cadeaux pour Noel");
    expect(section).toContain("Enregistrée le 15 octobre 2026");
    expect(section).toContain("Rangée dans Sans collection");
    expect(spaces(visibleText(page))).toContain(`${EXPORT_SECTIONS.savedPosts.title.fr} (3)`);
    // Les colonnes techniques ne sont jamais écrites telles quelles.
    expect(section).not.toContain("Vous pouvez encore voir la publication");
    expect(section).not.toContain("90000000-0000-4000-8000-000000000002");
    const english = spaces(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "savedPosts")));
    expect(english).toContain("Saved posts");
    expect(english).toContain("a post by @alexis (Alexis Martin)");
    expect(english).toContain("an unavailable post");
    expect(english).toContain("No collection");
  });

  it("refusé : une publication que vous ne voyez plus n'a ni auteur ni lien, et le compte qui vous a bloqué n'est jamais nommé", () => {
    const section = sectionHtml(render({ timeZone: "UTC" }), "savedPosts");
    const text = visibleText(section);
    // La phrase d'introduction, puis les deux cartes.
    expect(text.match(/une publication indisponible/g)).toHaveLength(3);
    expect(text.toLowerCase()).not.toContain("bloqueur");
    expect(text).not.toContain("Nom Secret");
    expect(section).not.toContain("<a ");
    // Même si une ligne citait par erreur un compte en blocage comme auteur d'une publication « disponible ».
    const wrong = {
      ...fixture(),
      savedPosts: [{ post_id: "90000000-0000-4000-8000-000000000003", collection_id: null, collection_name: null, author_id: BLOCKER, post_available: true, created_at: "2026-10-15T11:00:00+00:00" }],
    };
    const shown = visibleText(sectionHtml(render({}, wrong), "savedPosts"));
    expect(shown.toLowerCase()).not.toContain("bloqueur");
    expect(shown).toContain(EXPORT_TEXT.someone.fr);
  });

  it("votre propre publication enregistrée ; sans publication enregistrée : « Aucune donnée »", () => {
    const mine = {
      ...fixture(),
      savedPosts: [{ post_id: "90000000-0000-4000-8000-000000000001", collection_id: null, collection_name: null, author_id: SELF, post_available: true, created_at: "2026-10-15T11:00:00+00:00" }],
    };
    expect(spaces(visibleText(sectionHtml(render({}, mine), "savedPosts")))).toContain("votre publication");
    const none = { ...fixture(), savedPosts: [] };
    expect(visibleText(sectionHtml(render({}, none), "savedPosts"))).toContain(EXPORT_TEXT.noData.fr);
  });
});

describe("export lisible : épingles et lien en bio (migration 0049)", () => {
  const ws = (text: string) => spaces(text).replace(/\s+/g, " ");

  it("le profil montre le lien affiché, en texte (jamais un lien qui s'ouvre depuis le fichier) ; rien sans lien ou sans la colonne", () => {
    const base = fixture();
    const section = sectionHtml(render({ timeZone: "UTC" }), "account");
    expect(ws(visibleText(section))).toContain("Lien affiché sur votre profil https://camille.example.com/lookbook?saison=hiver");
    expect(section).not.toContain('href="https://camille.example.com');
    expect(ws(visibleText(sectionHtml(render({ locale: "en" }), "account")))).toContain("Link shown on your profile https://camille.example.com/lookbook?saison=hiver");
    const { link_url: _ignored, ...withoutColumn } = base.profile!;
    for (const profile of [{ ...base.profile!, link_url: null }, withoutColumn]) {
      expect(visibleText(sectionHtml(render({}, { ...base, profile }), "account"))).not.toContain("Lien affiché sur votre profil");
    }
  });

  it("une adresse piégée reste du texte échappé", () => {
    const base = fixture();
    const section = sectionHtml(render({}, { ...base, profile: { ...base.profile!, link_url: 'https://exemple.com/"><script>alert(1)</script>' } }), "account");
    expect(section).not.toContain("<script>alert(1)");
    expect(section).toContain("&lt;script&gt;");
  });

  it("une publication épinglée le dit, avec la date ; une publication qui ne l'est pas ne dit rien", () => {
    const page = render({ timeZone: "UTC" });
    const section = ws(visibleText(sectionHtml(page, "posts")));
    expect(section).toContain("Épinglée le 5 octobre 2026");
    expect(section.match(/Épinglée le/g)).toHaveLength(1);
    expect(ws(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "posts")))).toContain("Pinned on");
  });

  it("les deux colonnes ont leur libellé : aucune « colonne inconnue »", () => {
    expect(EXPORT_COLUMNS.profile.link_url.label).toEqual({ fr: "Lien affiché sur votre profil", en: "Link shown on your profile" });
    expect(EXPORT_COLUMNS.posts.pinned_at.label).toEqual({ fr: "Épinglée le", en: "Pinned on" });
    const onUnknownColumn = vi.fn();
    render({ onUnknownColumn });
    expect(onUnknownColumn).not.toHaveBeenCalled();
  });
});

describe("export lisible : réglage « Proposer mon compte aux autres membres » (migration 0050)", () => {
  const ws = (text: string) => spaces(text).replace(/\s+/g, " ");

  it("le profil dit oui ou non, en français et en anglais ; rien sans la colonne", () => {
    const base = fixture();
    expect(ws(visibleText(sectionHtml(render({ timeZone: "UTC" }), "account")))).toContain("Compte proposé aux autres membres Non");
    expect(ws(visibleText(sectionHtml(render({ locale: "en" }), "account")))).toContain("Account suggested to other members No");
    expect(ws(visibleText(sectionHtml(render({}, { ...base, profile: { ...base.profile!, discoverable: true } }), "account")))).toContain("Compte proposé aux autres membres Oui");
    const { discoverable: _ignored, ...withoutColumn } = base.profile!;
    expect(visibleText(sectionHtml(render({}, { ...base, profile: withoutColumn }), "account"))).not.toContain("Compte proposé aux autres membres");
  });

  it("la colonne a son libellé : aucune « colonne inconnue »", () => {
    expect(EXPORT_COLUMNS.profile.discoverable.label).toEqual({ fr: "Compte proposé aux autres membres", en: "Account suggested to other members" });
    const onUnknownColumn = vi.fn();
    render({ onUnknownColumn });
    expect(onUnknownColumn).not.toHaveBeenCalled();
  });
});

describe("export lisible : notifications d'activité de chaque appareil (migration 0051)", () => {
  const ws = (text: string) => spaces(text).replace(/\s+/g, " ");

  it("chaque sorte dit oui ou non, en français et en anglais ; rien sans les colonnes ; jamais le jeton", () => {
    const fr = ws(visibleText(sectionHtml(render(), "devices")));
    for (const line of [
      "Prévenu des nouveaux messages Oui",
      "Prévenu des alertes prix et stock Non",
      "Prévenu des « j'aime » Oui",
      "Prévenu des commentaires et réponses Non",
      "Prévenu des abonnés et demandes d'abonnement Non",
      "Prévenu des mentions et identifications Oui",
    ]) {
      expect(fr, line).toContain(line);
    }
    expect(fr).toContain("d'une alerte ou d'une activité");
    const en = ws(visibleText(sectionHtml(render({ locale: "en" }), "devices")));
    for (const line of ["Notified of likes Yes", "Notified of comments and replies No", "Notified of followers and follow requests No", "Notified of mentions and tags Yes"]) {
      expect(en, line).toContain(line);
    }
    const base = fixture();
    const before0051 = base.pushDevices.map(({ notify_likes: _l, notify_comments: _c, notify_follows: _f, notify_mentions: _m, ...rest }) => rest);
    const page = ws(visibleText(sectionHtml(render({}, { ...base, pushDevices: before0051 }), "devices")));
    expect(page).toContain("Prévenu des nouveaux messages Oui");
    expect(page).not.toMatch(/Prévenu des « j'aime »|Prévenu des commentaires|Prévenu des abonnés|Prévenu des mentions/);
    expect(render()).not.toContain("PushToken");
  });

  it("les quatre colonnes ont leur libellé : aucune « colonne inconnue »", () => {
    expect(EXPORT_COLUMNS.pushDevices.notify_likes.label).toEqual({ fr: "Prévenu des « j'aime »", en: "Notified of likes" });
    expect(EXPORT_COLUMNS.pushDevices.notify_mentions.label).toEqual({ fr: "Prévenu des mentions et identifications", en: "Notified of mentions and tags" });
    const onUnknownColumn = vi.fn();
    render({ onUnknownColumn });
    expect(onUnknownColumn).not.toHaveBeenCalled();
  });
});

describe("export lisible : étagères des amis (migration 0058)", () => {
  const ws = (text: string) => spaces(text).replace(/\s+/g, " ");

  it("le profil dit oui ou non pour chacun, en français et en anglais ; rien sans les colonnes", () => {
    const base = fixture();
    const fr = ws(visibleText(sectionHtml(render({ timeZone: "UTC" }), "account")));
    expect(fr).toContain("Envies montrées à vos amis Oui");
    // « Vault » devient « Mes achats » (décision du fondateur du 16 décembre 2026).
    expect(fr).toContain("Achats montrés à vos amis Non");
    const en = ws(visibleText(sectionHtml(render({ locale: "en" }), "account")));
    expect(en).toContain("Wishlist shown to your friends Yes");
    expect(en).toContain("Purchases shown to your friends No");
    const { wishes_shown_to_friends: _wishes, vault_shown_to_friends: _vault, friend_shelves_informed_at: _informed, ...withoutColumns } = base.profile!;
    const without = visibleText(sectionHtml(render({}, { ...base, profile: withoutColumns }), "account"));
    expect(without).not.toContain("montrées à vos amis");
    expect(without).not.toContain("montré à vos amis");
    expect(without).not.toContain("Ce que vos amis peuvent voir");
  });

  it("la date de l'information « Ce que vos amis peuvent voir » est dans l'export, FR et EN", () => {
    expect(EXPORT_COLUMNS.profile.friend_shelves_informed_at.label).toEqual({ fr: "Information « Ce que vos amis peuvent voir » vue le", en: "Notice “What your friends can see” seen on" });
    const fr = ws(visibleText(sectionHtml(render({ timeZone: "UTC" }), "account")));
    expect(fr).toContain("Information « Ce que vos amis peuvent voir » vue le");
    expect(fr).toMatch(/vue le [^A-Z]*25[^A-Z]*2026/);
    const en = ws(visibleText(sectionHtml(render({ locale: "en", timeZone: "UTC" }), "account")));
    expect(en).toContain("Notice “What your friends can see” seen on");
  });

  it("les deux colonnes ont leur libellé : aucune « colonne inconnue »", () => {
    expect(EXPORT_COLUMNS.profile.wishes_shown_to_friends.label).toEqual({ fr: "Envies montrées à vos amis", en: "Wishlist shown to your friends" });
    expect(EXPORT_COLUMNS.profile.vault_shown_to_friends.label).toEqual({ fr: "Achats montrés à vos amis", en: "Purchases shown to your friends" });
    const onUnknownColumn = vi.fn();
    render({ onUnknownColumn });
    expect(onUnknownColumn).not.toHaveBeenCalled();
  });
});
