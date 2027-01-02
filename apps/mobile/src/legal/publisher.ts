// Identité de l'éditeur et des hébergeurs, utilisée par les deux documents
// juridiques (une seule source).
//
// Éditeur : le dépôt est PUBLIC — aucune coordonnée personnelle n'est
// écrite ici (règle du fondateur, 2026-09-25). Elles sont lues au moment de
// la construction du site dans des variables d'environnement publiques
// (fichier apps/mobile/.env en local, ignoré par Git ; variables du service
// Render du site en production).
//
// Le jour où la société existe (30 décembre 2026) : ces quatre lignes, et rien
// d'autre, portent son nom. Mêmes valeurs chez Expo et chez Render :
//   EXPO_PUBLIC_PUBLISHER_NAME     « Société Exemple »
//   EXPO_PUBLIC_PUBLISHER_STATUS   « SASU au capital de 1 000 €, RCS Paris 000 000 000 »
//   EXPO_PUBLIC_PUBLISHER_ADDRESS  l'adresse du siège
//   EXPO_PUBLIC_PUBLISHER_PHONE    le téléphone
// L'adresse e-mail n'est plus une variable (31 décembre 2026) : c'est contact@, sur le domaine de Spotto
// (constants/brand.ts). EXPO_PUBLIC_PUBLISHER_EMAIL n'est plus lue : une adresse personnelle ne peut plus s'afficher.
// D'ici là, elles restent vides : la phrase qui en dépend ne s'affiche pas
// (memberText, lib/legal.ts), et un build de production s'arrête avant de
// commencer. Les « [À compléter : …] » ci-dessous ne servent qu'à ces deux
// contrôles : aucun membre ne les voit.
//
// Hébergeurs : informations publiques, relevées sur leurs pages officielles
// le 2026-09-25 (sources dans docs/journal-decisions.md).

import { BRAND_EMAILS } from "../constants/brand";
import type { Locale } from "../lib/preferences";

export interface Publisher {
  name: string;
  status: string;
  address: string;
  email: string;
  phone: string;
}

const PLACEHOLDERS: Record<Locale, Publisher> = {
  fr: {
    name: "[À compléter : nom de l'éditeur]",
    status: "[À compléter : statut de l'éditeur]",
    address: "[À compléter : adresse postale]",
    email: "[À compléter : adresse e-mail de contact]",
    phone: "[À compléter : numéro de téléphone]",
  },
  en: {
    name: "[To be completed: publisher's name]",
    status: "[To be completed: publisher's legal status]",
    address: "[To be completed: postal address]",
    email: "[To be completed: contact email address]",
    phone: "[To be completed: telephone number]",
  },
};

// Statuts juridiques connus, traduits pour la version anglaise (décision du
// fondateur, 2026-09-30). Un statut inconnu est affiché tel quel.
const STATUS_EN: Readonly<Record<string, string>> = {
  "personne physique non immatriculée": "individual, not registered",
};

/** Complète chaque champ absent ou vide par son « [À compléter : …] » (ou
 * « [To be completed: …] » en anglais). Les valeurs sont les mêmes dans les
 * deux langues, sauf un statut connu, traduit en anglais. */
export function readPublisher(values: Partial<Record<keyof Publisher, string | undefined>>, locale: Locale = "fr"): Publisher {
  const pick = (key: keyof Publisher) => values[key]?.trim() || PLACEHOLDERS[locale][key];
  const status = pick("status");
  const translated = locale === "en" ? STATUS_EN[status.toLowerCase()] : undefined;
  return { name: pick("name"), status: translated ?? status, address: pick("address"), email: pick("email"), phone: pick("phone") };
}

// Chaque variable est écrite en entier : Expo ne remplace, à la
// construction, que les accès littéraux « process.env.EXPO_PUBLIC_… ».
const PUBLISHER_VALUES = {
  name: process.env.EXPO_PUBLIC_PUBLISHER_NAME,
  status: process.env.EXPO_PUBLIC_PUBLISHER_STATUS,
  address: process.env.EXPO_PUBLIC_PUBLISHER_ADDRESS,
  email: BRAND_EMAILS.contact,
  phone: process.env.EXPO_PUBLIC_PUBLISHER_PHONE,
};

export const PUBLISHER = readPublisher(PUBLISHER_VALUES, "fr");
export const PUBLISHER_EN = readPublisher(PUBLISHER_VALUES, "en");

export const HOSTS = {
  // Conditions d'utilisation de Render (render.com/terms), section de l'agent DMCA.
  render: "Render Services, Inc., 525 Brannan Street, Suite 300, San Francisco, CA 94107, États-Unis — téléphone : +1 415 319 8186",
  // Conditions d'utilisation de Supabase (supabase.com/terms). Aucun numéro
  // de téléphone sur ses pages officielles (conditions, confidentialité,
  // contact, société, DPA) : point signalé au juriste.
  supabase:
    "Supabase Pte. Ltd., 65 Chulia Street #38-02/03, OCBC Centre, Singapour 049513 — téléphone : aucun numéro publié par la société ; contact : supabase.com/support",
} as const;

export const HOSTS_EN = {
  render: "Render Services, Inc., 525 Brannan Street, Suite 300, San Francisco, CA 94107, United States — telephone: +1 415 319 8186",
  supabase:
    "Supabase Pte. Ltd., 65 Chulia Street #38-02/03, OCBC Centre, Singapore 049513 — telephone: no number published by the company; contact: supabase.com/support",
} as const;
