import { describe, expect, it } from "vitest";
import { BOUTIQUES_CONNUES } from "../src/listes/boutiquesConnues.js";
import { BOUTIQUES_OFFICIELLES } from "../src/listes/boutiquesOfficielles.js";
import { SITES_DE_GROS } from "../src/listes/sitesDeGros.js";
import { isWholesalePage, visibleText } from "../src/lib/wholesalePage.js";
import { exclusionReason } from "../src/services/matchFilters.js";

// Décision du fondateur du 30 décembre 2026 : « des sites qui permettent
// l'achat », pas « un truc qu'on pouvait commander en grosse quantité, une
// sorte d'usine ». Pages inventées, écrites comme le font les vraies.
describe("liste des sites de gros (src/listes/sitesDeGros.ts)", () => {
  it("chaque adresse est bien écrite, une seule fois, et n'est ni une boutique connue ni une boutique officielle", () => {
    for (const domain of SITES_DE_GROS) expect(domain, domain).toMatch(/^(?!www\.)[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    expect(new Set(SITES_DE_GROS).size).toBe(SITES_DE_GROS.length);
    expect(SITES_DE_GROS.filter((domain) => BOUTIQUES_CONNUES.includes(domain) || BOUTIQUES_OFFICIELLES.includes(domain))).toEqual([]);
  });

  it("aucun n'est proposé, sous-domaines compris ; AliExpress et les noms voisins le restent", () => {
    for (const domain of SITES_DE_GROS) {
      expect(exclusionReason(`https://www.${domain}/veste.html`), domain).toBe("professional");
      expect(exclusionReason(`https://fr.${domain}/veste.html`), domain).toBe("professional");
    }
    expect(exclusionReason("https://fr.aliexpress.com/item/1005001234567890.html")).toBeNull();
    expect(exclusionReason("https://notalibaba.com/veste")).toBeNull();
  });
});

const page = (body: string) => `<html><head><title>Veste</title><script>var a = "MOQ: 500 pieces, request a quote";</script></head><body>${body}</body></html>`;

describe("page où l'on n'achète pas UNE pièce (lib/wholesalePage.ts)", () => {
  it.each([
    ["usine : quantité minimum et demande de prix", "<p>Min. order: 100 pieces</p><button>Request a quote</button>", false],
    ["usine : « MOQ » et prix d'usine", "<li>MOQ: 1,000</li><li>Factory price, OEM/ODM</li>", false],
    ["usine : « 200 pcs (MOQ) »", "<b>200 pcs (MOQ)</b> <a>Contact supplier</a>", false],
    ["grossiste français", "<p>Commande minimum : 50 pièces</p><p>Prix de gros dégressifs</p>", false],
    ["grossiste avec un prix : les trois signes", "<p>12,40 €</p><p>MOQ : 100 pcs</p><p>Wholesale price</p><a>Send inquiry</a>", true],
    ["prix cachés aux particuliers", "<p>Connectez-vous pour voir les prix</p>", false],
    ["prix cachés, en anglais", "<p>Log in to see wholesale pricing</p>", false],
    ["tarifs réservés", "<p>Tarifs réservés aux professionnels</p>", false],
  ])("reconnue : %s", (_, body, unitPrice) => {
    expect(isWholesalePage(page(body), unitPrice)).toBe(true);
  });

  it.each([
    ["boutique normale", "<h1>Veste en laine</h1><p>129 €</p><button>Ajouter au panier</button>", true],
    ["les mots sont seulement dans un script", "<h1>Veste</h1>", false],
    ["minimum de commande en euros", "<p>Commande minimum : 50 € pour la livraison offerte</p><a>Demander un devis</a>", false],
    ["« Demander un devis » en bas de page, pour les entreprises", "<p>89 €</p><footer>Entreprises : demander un devis</footer>", true],
    ["option de personnalisation à partir de 50 pièces, avec un prix", "<p>24 €</p><p>Logo brodé : commande minimum 50 pièces, demander un devis</p>", true],
    ["quantité minimum de 1", "<p>Minimum order quantity: 1 piece</p><p>Factory price</p>", false],
    ["lot de 3 paires", "<p>Commande minimum : 3 paires</p><p>Prix de gros</p>", false],
    ["« prix de gros » seul (accroche de solderie)", "<p>Vestes de marque à prix de gros !</p>", false],
    ["« log in to see prices » avec un prix affiché", "<p>49 €</p><p>Trade customers: log in to see prices</p>", true],
    ["avis d'une cliente", "<p>J'en ai commandé 20 pièces pour mon équipe, prix de gros imbattable</p>", false],
    ["MOQ en euros", "<p>MOQ: 100 €</p><p>Wholesale price</p>", false],
    ["page vide", "", false],
  ])("pas reconnue : %s", (_, body, unitPrice) => {
    expect(isWholesalePage(page(body), unitPrice)).toBe(false);
  });

  it("texte visible : ni script, ni style, ni commentaire ; une page coupée ou hostile est lue d'une seule traite", () => {
    expect(visibleText("<p>É&amp;A</p><style>.x{}</style><!-- caché --><b>fin</b>").trim()).toBe("e&a fin");
    expect(visibleText("<p>début</p><script>jamais fermé").trim()).toBe("debut");
    const started = Date.now();
    visibleText("<script".repeat(80_000));
    visibleText("<!--".repeat(120_000));
    visibleText("<style></style>".repeat(40_000));
    isWholesalePage("moq ".repeat(120_000) + "1".repeat(50_000), false);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
