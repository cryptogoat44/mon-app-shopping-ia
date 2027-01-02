// Écrit l'empreinte de la page d'administration dans le serveur. À relancer
// après chaque changement de apps/admin/public (tests/adminPage.test.ts échoue
// sinon) :
//
//   npx tsx scripts/empreinte-page-admin.ts
import { readFileSync, writeFileSync } from "node:fs";
import { pageFingerprint } from "./lib/empreintePageAdmin.js";

const target = new URL("../src/lib/admin/pageFingerprint.ts", import.meta.url);
const print = pageFingerprint();
writeFileSync(target, readFileSync(target, "utf8").replace(/PAGE_FINGERPRINT = "[^"]*"/, `PAGE_FINGERPRINT = "${print}"`));
console.log(`Empreinte de la page : ${print}`);
