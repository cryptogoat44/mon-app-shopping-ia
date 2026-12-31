import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_EMAILS } from "../src/constants/brand";
import { CONTACT_EMAIL, CONTACT_SUBJECT, contactEmail, contactMailto, REPORT_EMAIL } from "../src/lib/contact";
import { PUBLISHER, PUBLISHER_EN, readPublisher } from "../src/legal/publisher";
import { termsOfUse } from "../src/legal/conditions";
import { termsOfUseEn } from "../src/legal/conditions.en";
import { privacyPolicy } from "../src/legal/confidentialite";
import { privacyPolicyEn } from "../src/legal/confidentialite.en";
import { fr } from "../src/i18n/fr";
import { en } from "../src/i18n/en";

// « Nous contacter » : une adresse par sujet, sur le domaine de Spotto
// (constants/brand.ts, 31 décembre 2026), ou rien — jamais un champ à compléter
// ni un lien cassé, jamais une adresse personnelle. Ailleurs, adresses fictives.
const EMAIL = "contact@exemple-factice.invalid";

describe("adresse de contact", () => {
  it("adresse réelle : gardée, sans les espaces autour", () => {
    expect(contactEmail(EMAIL)).toBe(EMAIL);
    expect(contactEmail(`  ${EMAIL}\n`)).toBe(EMAIL);
    expect(contactEmail("prenom.nom+spotto@aide.exemple-factice.invalid")).toBe("prenom.nom+spotto@aide.exemple-factice.invalid");
    // La même valeur que celle des documents juridiques.
    expect(contactEmail(readPublisher({ email: ` ${EMAIL} ` }).email)).toBe(EMAIL);
  });

  it("lien mailto avec l'objet encodé", () => {
    expect(CONTACT_SUBJECT).toBe("Spotto — contact");
    expect(contactMailto(EMAIL)).toBe("mailto:contact@exemple-factice.invalid?subject=Spotto%20%E2%80%94%20contact");
    // « & », « ? » et « # » restent dans l'objet, sans casser le lien.
    expect(contactMailto(EMAIL, "Question & suite ? #1")).toBe("mailto:contact@exemple-factice.invalid?subject=Question%20%26%20suite%20%3F%20%231");
  });

  it("variable absente ou vide : aucune adresse", () => {
    expect(contactEmail(undefined)).toBeNull();
    expect(contactEmail(null)).toBeNull();
    expect(contactEmail("")).toBeNull();
    expect(contactEmail("   ")).toBeNull();
  });

  it("champ « À compléter » des documents juridiques : aucune adresse", () => {
    expect(contactEmail(readPublisher({}).email)).toBeNull();
    expect(contactEmail(readPublisher({ email: "  " }, "en").email)).toBeNull();
    expect(contactEmail("[À compléter : adresse e-mail de contact]")).toBeNull();
  });

  it("adresse mal formée : aucune adresse", () => {
    for (const malformed of [
      "contact",
      "contact@",
      "@exemple-factice.invalid",
      "contact@exemple-factice",
      "contact@exemple-factice.i",
      "contact@.invalid",
      "contact@@exemple-factice.invalid",
      "contact @exemple-factice.invalid",
      ".contact@exemple-factice.invalid",
      "contact..aide@exemple-factice.invalid",
      "mailto:contact@exemple-factice.invalid",
      // Plusieurs adresses, ou des champs glissés dans le lien.
      "contact@exemple-factice.invalid, autre@exemple-factice.invalid",
      "contact@exemple-factice.invalid?cc=autre@exemple-factice.invalid",
      "contact@exemple-factice.invalid&bcc=autre@exemple-factice.invalid",
      "contact@exemple-factice.invalid#suite",
    ]) {
      expect(contactEmail(malformed), malformed).toBeNull();
    }
  });

  it("31 décembre 2026 : une adresse par sujet, toutes sur le domaine de Spotto, chacune à sa place", () => {
    expect(Object.values(BRAND_EMAILS)).toEqual(["contact", "support", "privacy", "report", "legal"].map((name) => `${name}@spottoapp.ai`));
    for (const email of Object.values(BRAND_EMAILS)) expect(contactEmail(email)).toBe(email);
    expect([CONTACT_EMAIL, REPORT_EMAIL]).toEqual([BRAND_EMAILS.support, BRAND_EMAILS.report]);
    expect([PUBLISHER.email, PUBLISHER_EN.email]).toEqual([BRAND_EMAILS.contact, BRAND_EMAILS.contact]);
    expect(readFileSync(join(__dirname, "../src/app/look.tsx"), "utf8")).toContain("lookReportMailto(REPORT_EMAIL,");
    // La variable d'avant n'est plus lue : une adresse personnelle saisie autrefois ne peut plus s'afficher.
    expect(readFileSync(join(__dirname, "../src/legal/publisher.ts"), "utf8")).not.toContain("process.env.EXPO_PUBLIC_PUBLISHER_EMAIL");
    // Les documents, dans les deux langues : les mêmes adresses, aux mêmes sujets.
    const count = (document: typeof termsOfUse, email: string) => JSON.stringify(document).split(email).length - 1;
    for (const terms of [termsOfUse, termsOfUseEn]) {
      expect(Object.values(BRAND_EMAILS).map((email) => count(terms, email))).toEqual([3, 1, 1, 3, 1]);
    }
    for (const policy of [privacyPolicy, privacyPolicyEn]) {
      expect(count(policy, BRAND_EMAILS.privacy)).toBeGreaterThanOrEqual(2);
      expect([BRAND_EMAILS.contact, BRAND_EMAILS.support, BRAND_EMAILS.report, BRAND_EMAILS.legal].map((email) => count(policy, email))).toEqual([0, 0, 0, 0]);
    }
  });

  it("aucune adresse écrite dans le code de l'entrée (dépôt public)", () => {
    for (const file of ["../src/lib/contact.ts", "../src/components/contact-entry.tsx"]) {
      expect(readFileSync(join(__dirname, file), "utf8"), file).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
    }
  });
});

// Retour du fondateur du 15 décembre 2026 : « Nous contacter » (Réglages, page « Aide et contact ») ne montre plus
// l'adresse. Le lien ouvre toujours la messagerie (moyen de nous joindre demandé par Apple) ; l'adresse ne s'écrit
// nulle part à l'écran, ni dans ce que lit VoiceOver.
describe("« Nous contacter » sans l'adresse à l'écran", () => {
  const read = (path: string) => readFileSync(join(__dirname, "../src", path), "utf8");
  const entry = read("components/contact-entry.tsx");

  it("le lien ouvre la messagerie ; l'adresse n'est ni écrite, ni lue par VoiceOver", () => {
    expect(entry).toContain("await Linking.openURL(contactMailto(email, CONTACT_SUBJECT, currentBody()));");
    // Refusé : l'adresse en texte (sélectionnable ou non) sous le lien.
    expect(entry).not.toMatch(/>\s*\{email\}\s*</);
    expect(entry).not.toContain("selectable");
    // Le libellé et l'indication : des textes du catalogue, sans l'adresse.
    expect(entry).toContain("accessibilityLabel={t.contact.link}");
    expect(entry).toContain("accessibilityHint={t.contact.linkHint}");
    expect(entry).not.toMatch(/accessibility(Label|Hint)=\{[^}]*email/);
    // Messagerie impossible à ouvrir : l'adresse est copiée, jamais affichée.
    expect(entry).toContain("const copied = await Clipboard.setStringAsync(email).catch(() => false);");
    for (const catalog of [fr, en]) {
      for (const text of Object.values(catalog.contact)) expect(text).not.toMatch(/@|ci-dessus|above/);
      expect(catalog.help.contactBody).not.toMatch(/@|cette adresse|this address/);
    }
  });

  it("Réglages et « Aide et contact » : seulement le lien ; sans adresse réelle, rien (jamais un « à compléter », ni une valeur refusée)", () => {
    const settings = read("app/(app)/settings.tsx");
    // Charte d'homogénéité (croquis 28) : une ligne de la carte « Aide », comme ses voisines (48 pt, 16 pt).
    expect(settings).toContain("<ContactEntry email={CONTACT_EMAIL} rowStyle={styles.contactRow} linkStyle={styles.contactLabel} textStyle={styles.contactError} />");
    // La ligne de Réglages n'agrandit pas sa zone de toucher sur ses voisines.
    expect(entry).toContain("hitSlop={rowStyle ? undefined : 12}");
    const help = read("app/aide.tsx");
    // Version 6 : la ligne d'action commune, avec le signe « quitte l'app » ; VoiceOver la lit toujours « Nous contacter,
    // lien », avec la même indication ; l'échec est dit dessous, comme avant.
    expect(help).toContain("<ContactEntry asLine email={CONTACT_EMAIL} textStyle={styles.body} style={styles.contact} />");
    expect(entry).toContain('<ActionLine label={t.contact.link} accessibilityHint={t.contact.linkHint} sign="leave" onPress={() => void openMail()} />');
    expect(entry.match(/\{openFailed \? <ErrorMessage style=\{textStyle\}>\{openFailed === "copied" \? t\.contact\.openFailedCopied : t\.contact\.openFailed\}<\/ErrorMessage> : null\}/g)).toHaveLength(2);
    expect(read("components/action-line.tsx")).toContain('accessibilityRole={accessibilityRole ?? (sign === "leave" ? "link" : "button")}');
    // 31 décembre 2026 : « Nous écrire » dans l'app passe devant dès que le serveur l'ouvre (tests/nous-ecrire.test.ts).
    expect(help).toMatch(/\) : CONTACT_EMAIL \? \(\s*<ContactEntry [^\n]* \/>\s*\) : null\}/);
    // Refusé : l'adresse en texte sur la page.
    expect(help).not.toMatch(/>\s*\{CONTACT_EMAIL\}|<Text[^>]*>\s*\{email\}/);
  });
});
