// La page du site d'administration. JavaScript ordinaire : aucune bibliothèque,
// aucune construction, ce fichier est celui qui tourne.
//
// Tout ce qui s'affiche passe par createElement et textContent, jamais par du
// HTML écrit en texte (le navigateur le refuserait : require-trusted-types-for).
// Rien n'est rangé dans le navigateur : ni cookie, ni stockage. Le numéro de la
// session vit dans la mémoire de cette page ; la recharger demande d'entrer de
// nouveau. Ce numéro n'est pas un jeton de Supabase et ne sert qu'ici.
const API = "/api/admin/v1";
/** Au-delà, on dit que le serveur se réveille. */
const SLOW_MS = 4_000;
const TIMEOUT_MS = 100_000;
const IDLE_MS = 15 * 60_000;
const RETRY_MS = 60_000;
/** Les fichiers dont l'empreinte est comparée à celle du serveur, dans cet ordre
 * (scripts/empreinte-page-admin.ts). */
const PAGE_FILES = ["/index.html", "/admin.css", "/admin.js"];

const app = document.getElementById("app");
const layer = document.getElementById("calque");
const notice = document.getElementById("avis");

const state = {
  /** loading, gate, today, retours, retour (téléphone), data, security, enroll */
  screen: "loading",
  gateNotice: "",
  gateText: "",
  status: null,
  today: null,
  journal: null,
  filter: null,
  /** La liste des messages : son onglet, ses lignes, combien attendent. */
  box: { tab: "waiting", list: null },
  /** La conversation ouverte, et la réponse qui part dans dix secondes. */
  talk: null,
  /** Une réponse commencée, par conversation : en mémoire, comme le reste. */
  drafts: {},
  token: "",
  session: null,
  lastCallAt: 0,
  downSince: null,
  enroll: null,
  brand: "",
  upToDate: null,
};

// ---- Dessiner ----

/** h("p", { class: "petit" }, "texte", autreElement) : jamais de HTML en texte. */
function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name === "onclick" || name === "onsubmit" || name === "oninput") element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false && child !== "") element.append(typeof child === "string" ? fr(child) : child);
  return element;
}

const ICONS = {
  day: ["M7 5h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z", "M4 10h16M8.5 3v4M15.5 3v4M9 15l2.2 2.2L15.5 13"],
  bubble: ["M20 11.500c0 4.100-3.600 7.400-8 7.400-1.100 0-2.200-.2-3.100-.6L4.500 20l1.300-3.700A7 7 0 0 1 4 11.500C4 7.400 7.600 4 12 4s8 3.400 8 7.500Z"],
  left: ["M15 5.500 8.500 12l6.500 6.500"],
  lock: ["M8 10.500h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z", "M8 10.500V8a4 4 0 0 1 8 0v2.500"],
  right: ["m9 5.500 6.500 6.500L9 18.500"],
  cross: ["m6 6 12 12M18 6 6 18"],
  search: ["M11 4.500a6.500 6.500 0 1 1 0 13a6.500 6.500 0 0 1 0-13Z", "m16 16 4 4"],
  out: ["M8 16 17 7M9.500 7H17v7.500"],
  garment: ["M9 3.500v3L7.500 9l2 3L6 20.500h12L14.500 12l2-3L15 6.500v-3", "M9 6.500c1 1 2 1.500 3 1.500s2-.5 3-1.500M9.500 12h5"],
  face: ["M4 8.500V7a3 3 0 0 1 3-3h1.500M15.500 4H17a3 3 0 0 1 3 3v1.500M20 15.500V17a3 3 0 0 1-3 3h-1.500M8.500 20H7a3 3 0 0 1-3-3v-1.500M9 9v1.500M15 9v1.500M12 9v3.800l-1 .4M9.200 15.500c1.700 1.200 3.900 1.200 5.600 0"],
};
function icon(name, small = false) {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("class", small ? "i p" : "i");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICONS[name]) {
    const path = document.createElementNS(namespace, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
const button = (label, onclick, kind = "") => h("button", { type: "button", class: `b ${kind}`.trim(), onclick }, label);
const heading = (text, right) => h("div", { class: "partie" }, h("h2", {}, text), right ? h("span", { class: "petit acier" }, right) : null);
const facts = (rows) => h("dl", { class: "faits" }, rows.flatMap(([name, value]) => [h("dt", {}, name), h("dd", {}, value)]));
const letter = () => (state.brand ? h("span", { class: "lettre", "aria-hidden": "true" }, state.brand[0]) : null);

function row(title, detail, value, { late = false, soft = false, onclick = null, short = false, arrow = true, here = false, sign = "right", before = null } = {}) {
  const inside = [
    before,
    h("div", {}, h("span", { class: soft ? "t doux" : "t" }, title), detail ? h("span", { class: short ? "d extrait" : "d" }, detail) : null),
    value ? h("span", { class: `v ${late ? "bronze" : "acier"}` }, value) : null,
  ];
  return onclick ? h("button", { type: "button", class: here ? "ligne ici" : "ligne", onclick }, ...inside, arrow ? h("span", { class: "fl" }, icon(sign, true)) : null) : h("div", { class: "ligne" }, ...inside);
}

// ---- Les mots et les dates : l'heure de Paris, toujours ----

const NBSP = "\u00a0";
/** Les espaces qui ne doivent pas se couper : avant « : ; ? ! % », dans les
 * guillemets, entre un nombre et son unité. h() l'applique à tous les textes. */
const fr = (text) => text.replace(/ ([:;?!%»])/g, `${NBSP}$1`).replace(/« /g, `«${NBSP}`).replace(/(\d) (heure|minute|seconde|jour|mois|essai)/g, `$1${NBSP}$2`).replace(/([Nn]°) /g, `$1${NBSP}`);
const plural = (count, one, many) => `${count.toLocaleString("fr-FR")}${NBSP}${count > 1 ? many : one}`;
const inParis = (options) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", ...options });
const LONG_DAY = inParis({ weekday: "long", day: "numeric", month: "long" });
const SHORT_DAY = inParis({ day: "numeric", month: "long" });
const WEEKDAY = inParis({ weekday: "long" });
const TIME = inParis({ hour: "numeric", minute: "2-digit", hourCycle: "h23" });
const KEY = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const first = (text) => text.replace(/\b1 /, `1er${NBSP}`);
const hour = (date) => TIME.format(new Date(date)).replace(":", `${NBSP}h${NBSP}`);
/** « 2027-02-03 » : « 3 février ». */
const dayText = (day) => first(SHORT_DAY.format(new Date(`${day}T12:00:00Z`)));
function relativeDay(date) {
  const day = KEY.format(new Date(date));
  if (day === KEY.format(new Date())) return "Aujourd’hui";
  if (day === KEY.format(new Date(Date.now() - 86_400_000))) return "Hier";
  return capital(first(Date.now() - new Date(date).getTime() < 6 * 86_400_000 ? WEEKDAY.format(new Date(date)) : SHORT_DAY.format(new Date(date))));
}
const places = (device, country) => [device, country].filter(Boolean).join(", ") || "Appareil inconnu";

// ---- Parler au serveur ----

/** { status, body }, ou { down: true } si le serveur n'a pas répondu, ou
 * { gate: true } si la porte a repris la main (laissez-passer terminé). */
async function api(path, body = {}) {
  const slow = setTimeout(() => say("Le serveur se réveille. Cela prend jusqu’à une minute."), SLOW_MS);
  try {
    const response = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(state.token ? { "x-admin-session": state.token } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.type === "opaqueredirect") return { gate: true };
    const text = await response.text();
    let answer = null;
    try {
      answer = JSON.parse(text);
    } catch {
      return response.status === 403 ? { gate: true } : { down: true };
    }
    if (answer?.error === "server_down") return { down: true };
    return { status: response.status, body: answer };
  } catch {
    return { down: true };
  } finally {
    clearTimeout(slow);
  }
}

const GATE_ERRORS = {
  pass: "Cette entrée n’est pas reconnue par le serveur. Entrez de nouveau.",
  pass_too_old: "Votre entrée a plus d’une heure. Entrez de nouveau.",
  origin: "Cette page n’est pas à l’adresse réglée chez Render (ADMIN_ORIGIN).",
};
const LOCKED = "Cinq codes refusés : tout est fermé pour 30 minutes. Un avis vous a été envoyé.";
const STOPPED = "Le site est arrêté par votre fiche rouge.";
const STOPPED_TEXT = "Pour le rouvrir, suivez le guide, « Rouvrir après un arrêt », depuis votre ordinateur. L’app continue pour les membres.";
const UNVERIFIABLE = "La vérification est impossible pour l’instant : rien n’a été fait. Réessayez dans un instant.";

/** Les réponses communes à toutes les demandes. Vrai si l'écran a déjà changé. */
function handled(result) {
  if (result.down) {
    state.downSince ??= new Date();
    closeSheet();
    go("today");
    return true;
  }
  state.downSince = null;
  if (result.gate) return gate("Votre entrée est terminée. Entrez de nouveau.");
  const { status, body } = result;
  const error = body?.error;
  if (GATE_ERRORS[error]) return gate(GATE_ERRORS[error]);
  if (error === "locked") return gate(LOCKED);
  if (error === "stopped") return gate(STOPPED, STOPPED_TEXT);
  // L'heure d'installation des codes vient de s'ouvrir ou de finir : l'écran n'est plus le bon.
  if (["session", "enrolling", "not_enrolling"].includes(error)) {
    endSession();
    closeSheet();
    say(error === "session" ? "Votre session est fermée." : "Un réglage a changé chez Render : la page s’est remise à jour.");
    void refresh();
    return true;
  }
  if (status === 404 && error === "Not Found") return gate("Le site d’administration est éteint chez Render.", "Il se rallume avec ADMIN_SITE_ENABLED, dans les réglages du serveur.");
  if (error === "settings") return gate("Il manque des réglages chez Render, ou ils sont mal recopiés :", body.missing.join(", "));
  if (error === "relay_settings") return gate("Il manque un réglage chez Cloudflare :", "SERVER_URL, l’adresse du serveur.");
  if (error === "not_ready") return gate("Pas encore en service.", "La base de données n’a pas encore la migration 0070.");
  if (error === "limited") {
    closeSheet();
    say("Trop de demandes en peu de temps. Réessayez dans une heure.");
    return true;
  }
  return false;
}

// ---- La session ----

function openSession(token, session) {
  state.token = token;
  state.session = session;
  state.lastCallAt = Date.now();
}
function endSession() {
  stopLeaving();
  for (const address of state.data.pictures.values()) if (address) URL.revokeObjectURL(address);
  Object.assign(state, { data: DATA(), token: "", session: null, today: null, journal: null, filter: null, enroll: null, box: { tab: "waiting", list: null }, talk: null, drafts: {} });
}
const minutesTo = (time) => Math.ceil((time - Date.now()) / 60_000);
/** Minutes qui restent sur l'heure ; les cinq dernières minutes sans rien faire
 * prennent leur place. */
function minutesLeft() {
  if (!state.session) return 0;
  const [end, idle] = [minutesTo(new Date(state.session.expiresAt).getTime()), minutesTo(state.lastCallAt + IDLE_MS)];
  return idle <= 5 ? Math.min(idle, end) : end;
}

/** Une demande avec la session : elle compte comme une activité. */
async function sessionApi(path, body) {
  const result = await api(path, body);
  if (result.status === 200) {
    state.lastCallAt = Date.now();
    if (result.body.session) state.session = result.body.session;
  }
  return result;
}

// ---- Les écrans ----

function gate(noticeText = "", text = "") {
  endSession();
  closeSheet();
  Object.assign(state, { screen: "gate", gateNotice: noticeText, gateText: text });
  draw(true);
  return true;
}

async function enterAgain() {
  // Ferme le passage chez Cloudflare, puis repasse par la porte.
  await fetch("/cdn-cgi/access/logout", { redirect: "manual", cache: "no-store" }).catch(() => undefined);
  location.replace("/");
}

const screens = {
  loading: () => h("section", { class: "porte" }, h("div", { class: "corps" }, h("h1", {}, "Administration"), h("p", {}, "Un instant…"))),

  gate: () =>
    h(
      "section",
      { class: "porte" },
      h(
        "div",
        { class: "corps" },
        state.gateNotice ? h("p", { class: "avis", role: "status" }, state.gateNotice) : null,
        letter(),
        h("h1", { tabindex: "-1" }, "Administration"),
        h("p", {}, state.gateText || "Cette première porte est gardée par Cloudflare, une entreprise dont c’est le métier. Elle s’ouvre avec votre visage, et seulement à la vraie adresse."),
        h("button", { type: "button", class: "b fort plein", onclick: enterAgain }, icon("face"), "Entrer de nouveau"),
        h("button", { type: "button", class: "lien", onclick: lostPhone }, "J’ai perdu mon iPhone")
      )
    ),

  today() {
    if (state.downSince) return framed(header("Aujourd’hui", now()), serverDown());
    const { status, today } = state;
    if (!status) return framed(header("Aujourd’hui", now()), h("p", { class: "acier" }, "Un instant…"));
    const main = h("div", {}, heading("Ce qui vous attend"), h("div", { class: "bloc" }, ...waiting(status, today)), heading("Le service"), h("div", { class: "bloc" }, ...service(status, today)));
    if (!today) {
      main.append(
        h(
          "div",
          { class: "bloc sous" },
          h("div", { class: "dedans" }, h("p", { class: "petit" }, "Vous voyez des nombres, rien d’autre. Pour lire le détail ou agir, il faut votre mot de passe et un code."), button("Ouvrir ma session", () => login(), "fort plein"))
        )
      );
      return framed(header("Aujourd’hui", now()), h("div", { class: "large" }, main));
    }
    return framed(header("Aujourd’hui", now()), readOnlyNotice(), h("div", { class: "large" }, main, lastVisit(today)));
  },

  security() {
    const { journal, session } = state;
    if (!journal) return framed(header("Sécurité"), h("p", { class: "acier" }, "Un instant…"));
    const left = h(
      "div",
      {},
      heading("Journal", journal.complete ? (journal.last < journal.first ? "Vide" : `Complet, du n° ${journal.first} au n° ${journal.last}`) : ""),
      journal.complete
        ? null
        : h("div", { class: "bloc haut-de-page" }, h("div", { class: "dedans" }, h("p", { class: "bronze" }, h("strong", {}, "Il manque des lignes au journal.")), h("p", { class: "petit" }, "Rien ne devrait pouvoir l’effacer. Fermez toutes vos sessions, puis demandez à Claude de regarder."))),
      h(
        "div",
        { class: "seg libre", role: "group", "aria-label": "Lignes affichées" },
        [
          [null, "Tout"],
          ["g", "Gestes"],
          ["l", "Consultations"],
          ["c", "Connexions"],
        ].map(([kind, label]) => h("button", { type: "button", "aria-pressed": String(state.filter === kind), onclick: () => openJournal(kind) }, label))
      ),
      h("div", { class: "bloc" }, ...journalLines(journal.lines), journal.more ? h("div", { class: "suite" }, button("Voir la suite", moreJournal, "plein")) : null),
      h("p", { class: "petit acier sous" }, "Le site ne peut ni modifier ni effacer ces lignes. Elles partent seules après 12 mois. Jamais un mot cherché ni un texte lu.")
    );
    const right = h(
      "aside",
      { class: "sess" },
      heading("Votre session"),
      h(
        "div",
        { class: "bloc" },
        h(
          "div",
          { class: "dedans" },
          facts([
            ["Appareil", places(session.device, session.country)],
            ["Se ferme", h("span", {}, "dans ", h("span", { "data-left": "" }, `${minutesLeft()}${NBSP}min`), ", ou après 15 minutes sans rien faire")],
          ]),
          button("Fermer toutes mes sessions", closeAll, "rouge plein"),
          h("p", { class: "petit acier" }, "Vous déconnecte partout, tout de suite. Les membres ne sont pas touchés.")
        )
      ),
      h(
        "div",
        { class: "bloc" },
        row("Mode absence", journal.absence.active ? (journal.absence.until ? `Allumé, retour le ${dayText(journal.absence.until)}` : "Allumé par l’arrêt d’urgence") : "Éteint. À allumer avant de partir plusieurs jours.", "", { onclick: absence }),
        row("iPhone perdu ou volé", "La marche à suivre, avec votre fiche rouge", "", { onclick: lostPhone })
      ),
      versionLine(journal)
    );
    return framed(header("Sécurité"), readOnlyNotice(), h("div", { class: "large" }, left, right));
  },

  retours: () => framed(h("div", { class: "colonnes" }, h("div", { class: "page" }, ...box()), h("div", { class: "page detail seul-ordi" }, ...(state.talk ? talk() : [h("p", {}, h("strong", {}, "Choisissez une conversation.")), h("p", { class: "petit acier" }, "L’ouvrir s’inscrit au journal.")])))),
  // Sur téléphone, la conversation prend tout l'écran.
  retour: () => framed(...talk()),

  data: () => dataScreen(),

  enroll: () => enrollScreen(),
};

const now = () => `${capital(first(LONG_DAY.format(new Date())))}, ${hour(new Date())}`;

function header(title, detail = "") {
  return h(
    "header",
    { class: "tete" },
    h("div", {}, h("h1", { tabindex: "-1" }, title), detail ? h("p", { class: "acier petit" }, detail) : null),
    state.session && !state.downSince
      ? h("button", { type: "button", class: "cadenas", "aria-label": "Sécurité, session ouverte", onclick: () => go("security") }, icon("lock", true), h("span", { "data-left": "" }, `${minutesLeft()}${NBSP}min`))
      : null
  );
}

/** Le cadre : la colonne à gauche sur ordinateur, la barre en bas sur téléphone. */
function framed(...content) {
  const dead = state.downSince ? "mort" : "";
  const entries = [
    ["today", "Aujourd’hui", "day", 0],
    ["retours", "Retours", "bubble", waitingCount()],
    ["data", "Données", "search", 0],
    ["security", "Sécurité", "lock", 0],
  ];
  const here = state.screen === "retour" ? "retours" : state.screen;
  const buttons = () =>
    entries.map(([screen, label, name, count]) =>
      h(
        "button",
        { type: "button", "aria-current": here === screen ? "page" : null, "data-screen": screen, "aria-label": count > 0 ? `${label}, ${count} à répondre` : null, onclick: () => go(screen) },
        icon(name),
        h("span", {}, label),
        count > 0 ? h("b", { "aria-hidden": "true" }, count > 99 ? "99+" : String(count)) : null
      )
    );
  return [
    h(
      "div",
      { class: "cadre dedans-session" },
      h(
        "nav",
        { class: `rail ${dead}`, "aria-label": "Écrans" },
        h("div", { class: "marque" }, letter(), h("span", {}, "Administration")),
        ...buttons().flatMap((entry) => (entry.getAttribute("data-screen") === "data" ? [entry, subMenu()] : [entry])).filter(Boolean),
        h("div", { class: "fin acier" }, state.session ? h("span", {}, "Session ouverte, ", h("span", { "data-left": "" }, `${minutesLeft()}${NBSP}min`)) : "Session fermée")
      ),
      ...(content[0]?.className === "colonnes" ? content : [h("div", { class: "page" }, ...content)])
    ),
    h("nav", { class: `bas ${dead}`, "aria-label": "Écrans" }, ...buttons()),
  ];
}

function readOnlyNotice() {
  if (!state.session?.readOnly) return null;
  return h(
    "section",
    { class: "bloc haut-de-page" },
    h("div", { class: "dedans" }, h("h2", { class: "bronze" }, "Lecture seule"), h("p", { class: "petit" }, "Aucune alerte n’a pu partir, ni par e-mail ni sur votre iPhone. Tant qu’une entrée ne vous prévient pas, le site ne laisse rien modifier. Vous pouvez toujours fermer vos sessions."))
  );
}

/** Les nombres. Ce qui n'existe pas encore le dit. */
function waiting(status, today) {
  const { numbers } = status;
  const rows = [];
  // Une demande de retrait d’image passe avant tout : 48 heures. Aucune : aucune ligne.
  const removals = today ? today.removals.count : numbers.removals;
  const removalLeft = today ? today.removals.hoursLeft : numbers.removalHoursLeft;
  if (removals > 0 && removalLeft !== null) {
    rows.push(row(`${plural(removals, "demande", "demandes")} de retrait d’image`, today ? "Une réponse est due en 48 heures." : "", removalLeft < 0 ? `en retard de ${-removalLeft}${NBSP}h` : `reste ${removalLeft}${NBSP}h`, { late: true, onclick: today ? () => openReports("removals") : null }));
  }
  const reports = today ? today.reports.count : numbers.reports;
  const left = today ? today.reports.hoursLeft : numbers.reportHoursLeft;
  if (reports > 0 && left !== null) {
    const late = left < 0;
    const age = 24 - left;
    const detail = today ? `${reports > 1 ? "Le plus ancien attend" : "Il attend"} depuis ${age < 48 ? plural(age, "heure", "heures") : plural(Math.floor(age / 24), "jour", "jours")}. Vous promettez 24 heures.` : "";
    rows.push(row(plural(reports, "signalement", "signalements"), detail, late ? `en retard de ${-left}${NBSP}h` : `reste ${left}${NBSP}h`, { late: true, onclick: today ? () => openReports("open") : null }));
  } else rows.push(row("Aucun signalement", "", "", { soft: true }));
  rows.push(...retoursRows(today ?? numbers, Boolean(today)));
  const closes = today ? today.search.closesInDays : numbers.searchClosesInDays;
  const detail = today ? `${plural(today.search.used, "appel payé", "appels payés")} sur ${today.search.cap.toLocaleString("fr-FR")}, à raison de ${today.search.perDay.toLocaleString("fr-FR")} par jour. Le compteur repart le ${dayText(today.search.renewsOn)}.` : "";
  if (closes === null) rows.push(row("La recherche tient ce mois-ci", detail, "", { soft: !today }));
  else if (closes === 0) rows.push(row(status.search === "monthly_cap" ? "La recherche est fermée" : "La recherche ferme aujourd’hui", detail, "plafond du mois", { late: true }));
  else rows.push(row(today ? `La recherche fermera vers le ${dayText(today.search.closesOn)}` : "La recherche fermera", detail, `dans ${plural(closes, "jour", "jours")}`, { late: true }));
  return rows;
}

/** Les demandes de données (un mois, dans la loi), puis les messages (3 jours, le but). */
function retoursRows({ dataRequests: data, messages }, open) {
  if (!data || !messages) return [row("Demandes de données", "", "Pas encore en service", { soft: true }), row("Messages sans réponse", "", "Pas encore en service", { soft: true })];
  const read = open ? () => go("retours") : null;
  const age = messages.count > 0 ? 72 - messages.hoursLeft : 0;
  return [
    data.count > 0
      ? row(plural(data.count, "demande de données", "demandes de données"), open ? "La loi donne un mois pour répondre." : "", daysLeft(data.hoursLeft), { late: true, onclick: read })
      : row("Aucune demande de données", "", "", { soft: true }),
    messages.count > 0
      ? row(plural(messages.count, "message sans réponse", "messages sans réponse"), open ? `${messages.count > 1 ? "Le plus ancien" : "Il"} attend depuis ${ageText(age)}. Le but : 3 jours.` : "", messages.hoursLeft < 0 ? (messages.hoursLeft > -48 ? `en retard de ${-messages.hoursLeft}${NBSP}h` : `en retard de ${ageText(-messages.hoursLeft)}`) : "", { late: true, onclick: read })
      : row("Aucun message sans réponse", "", "", { soft: true }),
  ];
}
const ageText = (hours) => (hours < 48 ? plural(Math.max(hours, 0), "heure", "heures") : plural(Math.floor(hours / 24), "jour", "jours"));
const daysLeft = (hours) => (hours < 0 ? "délai dépassé" : `reste ${ageText(hours)}`);

function service(status, today) {
  const search = today ? today.search.state : status.search;
  const checked = today ? `Vérifié à ${hour(today.now)}. ${today.version ? `Version ${today.version} en service.` : ""}` : "";
  const texts = {
    ok: ["Tout répond", checked],
    paused: ["La recherche est en pause", "Le fournisseur répond mal. Elle reprend seule, en 15 minutes au plus."],
    daily_cap: ["La recherche est fermée jusqu’à minuit", today ? `${today.search.usedToday} appels payés aujourd’hui, sur ${today.search.dailyCap} permis.` : "Le plafond du jour est atteint."],
    monthly_cap: ["La recherche est fermée", "Le plafond du mois est atteint. Le serveur et la base répondent."],
    unknown: ["Le serveur et la base répondent", "L’état de la recherche est illisible pour l’instant."],
  };
  const [title, detail] = texts[search] ?? texts.unknown;
  const more = today?.service;
  if (!more) return [row(title, detail, "", {})];
  const { failuresToday: failures, tryonUsd } = more;
  return [
    row(title, detail, "", {}),
    failures > 0 ? row(plural(failures, "panne de recherche", "pannes de recherche"), "Depuis minuit.", "", { onclick: () => openFrom("searches", "failed") }) : row("Aucune panne de recherche", "Depuis minuit.", "", { soft: true }),
    row("Coûts", `Essayages : ${tryonUsd.toLocaleString("fr-FR", { minimumFractionDigits: tryonUsd === 0 ? 0 : 2, maximumFractionDigits: 2 })}${NBSP}$ ce mois-ci.`, "", { onclick: () => openFrom("costs", "this") }),
  ];
}
/** Du premier écran à une liste de « Données ». */
async function openFrom(name, filter) {
  if (!state.data.home) await openHome();
  if (!state.data.home?.lists) return go("data");
  return openList(name, filter);
}
const openReports = (filter) => openFrom("reports", filter);

function lastVisit({ lastVisit: visit }) {
  const { session, refusedSince, refusedThisWeek } = visit;
  const before = refusedThisWeek.length;
  return h(
    "aside",
    {},
    heading("Depuis votre dernière visite"),
    h(
      "div",
      { class: "bloc" },
      session
        ? h(
            "div",
            { class: "jour" },
            h("span", { class: "acier" }, relativeDay(session.openedAt)),
            h("span", {}, `Session de ${hour(session.openedAt)}${session.closedAt ? ` à ${hour(session.closedAt)}` : ""}, ${places(session.device, session.country)}`),
            h("span", { class: "d" }, "Ce n’était pas vous ? Sortez votre fiche rouge, la feuille imprimée dont l’adresse ferme tout.")
          )
        : h("div", { class: "jour" }, h("span", { class: "acier" }, "—"), h("span", {}, "C’est votre première session.")),
      h(
        "div",
        { class: "jour" },
        h("span", { class: refusedSince > 0 ? "bronze" : "acier" }, String(refusedSince)),
        h("span", {}, refusedSince > 1 ? "essais d’entrée refusés" : "essai d’entrée refusé"),
        h("span", { class: "d" }, before === 0 ? "Aucun cette semaine." : `${before === 1 ? "Un seul" : before} cette semaine, le dernier ${relativeDay(refusedThisWeek[0]).toLowerCase()} à ${hour(refusedThisWeek[0])}.`)
      ),
      row("Ce que vous avez consulté", "", "", { onclick: openConsultations })
    )
  );
}

function serverDown() {
  return h(
    "div",
    { class: "etroit" },
    h(
      "section",
      { class: "bloc haut-de-page" },
      h(
        "div",
        { class: "dedans" },
        h("h2", { class: "bronze" }, `Le serveur ne répond pas depuis ${hour(state.downSince)}`),
        facts([
          ["Ce qui se passe", "Cette page vient de Cloudflare, pas de notre serveur. Elle essaie de le joindre chaque minute."],
          ["Les membres lisent", "Que le service est momentanément injoignable."],
          ["Ça reprend", "Le plus souvent tout seul, en quelques minutes."],
          ["À faire", h("strong", {}, "Attendre 10 minutes. Ensuite, ouvrir Render depuis vos favoris et regarder si le serveur est arrêté.")],
        ]),
        button("Réessayer maintenant", () => void refresh(), "plein")
      )
    ),
    h("p", { class: "petit acier" }, "Rien d’autre ne s’ouvre tant que le serveur ne répond pas : vos signalements sont chez lui. Ils n’ont pas bougé.")
  );
}

// ---- Le journal ----

const REASONS = {
  une_heure: "Au bout d’une heure.",
  inactivite: "Après 15 minutes sans rien faire.",
  autre_laissez_passer: "Une nouvelle entrée par la porte.",
  nouvelle_session: "Remplacée par une nouvelle.",
  cinq_codes: "Cinq codes refusés.",
  arret_urgence: "Par votre fiche rouge.",
  jeton_perdu: "Le serveur a redémarré, ou la connexion a expiré.",
  autre_compte: "Un autre compte a été présenté.",
  email_change: "L’e-mail du compte a changé.",
  generateur_inconnu: "Une application de codes inconnue est sur le compte.",
  compte_non_inscrit: "Le compte n’est plus dans la liste des administrateurs.",
  mot_de_passe_change: "Le mot de passe du compte a changé.",
};
const ANOMALIES = new Set(["autre_compte", "email_change", "generateur_inconnu", "compte_non_inscrit", "mot_de_passe_change"]);
const ACTIONS = {
  connexion: "Connexion",
  installation: "Installation",
  mode_absence: "Mode absence",
  reponse_envoyee: "Réponse à un membre",
  recherche_email: "Recherche par e-mail",
  partie_ouverte: "Essayages d’un membre",
  objet_ouvert: "Lecture sous clé",
  email_affiche: "E-mail à afficher",
  decision: "Décision",
  suspension: "Suspension",
  decision_annulee: "Décision à annuler",
  photo_retiree: "Photo à retirer",
  retrait_refuse: "Demande à refuser",
};

/** Une ligne : [titre, détail, à remarquer]. */
function journalText(line) {
  const where = line.device || line.country ? `${places(line.device, line.country)}.` : "";
  const code = line.codeAsked ? "Code demandé : oui." : "";
  const failed = line.outcome === "failed" ? `N’a pas abouti${line.about ? `, voir n° ${line.about}` : ""}.` : "";
  const detail = (...parts) => parts.filter(Boolean).join(" ");
  if (line.text) return [line.text[0], detail(line.text[1], code, failed), line.outcome === "failed"];
  const talk = /^conversation_\d+$/.test(line.newValue ?? "") ? `${capital(line.newValue.replace("_", " "))}.` : "";
  switch (line.action) {
    case "session_ouverte":
      return ["Session ouverte", detail(where, line.newValue === "lecture_seule" && "Lecture seule : aucune alerte n’est partie."), false];
    case "session_fermee":
      return line.reason === "par_vous"
        ? ["Toutes les sessions fermées", "Par vous, depuis le site.", false]
        : ["Session fermée", REASONS[line.reason] ?? "", ANOMALIES.has(line.reason)];
    case "code_refuse":
      return ["Code refusé", detail(`${ACTIONS[line.reason] ?? "Geste"}. ${(line.newValue ?? "").replace("_sur_", " sur ")}.`, where), true];
    case "cinq_codes_refuses":
      return ["Cinq codes refusés : fermé 30 minutes", where, true];
    case "arret_urgence":
      return ["Arrêt d’urgence", "Par votre fiche rouge.", true];
    case "site_rouvert":
      return ["Site rouvert", "Depuis Supabase.", false];
    case "mode_absence":
      return [line.newValue === "eteint" ? "Mode absence éteint" : "Mode absence allumé", detail(/^\d{4}-/.test(line.newValue ?? "") && `Retour le ${dayText(line.newValue)}.`, code, failed), line.outcome === "failed"];
    case "generateur_ajoute":
      return ["Application de codes ajoutée", detail(failed, where), true];
    case "generateur_retire":
      return ["Application de codes retirée", detail(failed, where), true];
    case "mot_de_passe_change":
      return ["Mot de passe changé", detail(failed, where), true];
    case "conversation_ouverte":
      return ["Conversation ouverte", detail(talk, failed), false];
    case "reponse_envoyee":
      return ["Réponse envoyée", detail(talk, code, failed), false];
    case "reponse_annulee":
      return ["Réponse annulée", detail(talk, failed), false];
    case "conversation_rangee":
      return [line.reason === "rouverte" ? "Conversation rouverte" : "Conversation terminée", detail(talk, failed), false];
    case "messages_coupes":
      return [line.reason === "retablis" ? "Messages d’un membre rétablis" : "Messages d’un membre coupés, 30 jours", detail(talk, failed), false];
    default:
      return [line.action.replaceAll("_", " "), detail(code, failed), false];
  }
}

function journalLines(lines) {
  if (lines.length === 0) return [h("p", { class: "vide" }, "Aucune ligne.")];
  let day = "";
  return lines.flatMap((line) => {
    const [title, detail, alert] = journalText(line);
    const label = relativeDay(line.at);
    const changed = label !== day;
    day = label;
    return [
      changed ? h("p", { class: "petit date" }, label) : null,
      h("div", { class: "jour" }, h("span", { class: "acier" }, hour(line.at)), h("span", { class: alert ? "bronze" : null }, title), h("span", { class: "d" }, `${detail ? `${detail} ` : ""}N° ${line.n}`)),
    ];
  });
}

async function openJournal(kind = state.filter) {
  const result = await sessionApi("/journal", kind ? { kind } : {});
  if (handled(result)) return;
  if (result.status !== 200) return say(UNVERIFIABLE);
  state.filter = kind;
  state.journal = result.body;
  draw();
  if (state.upToDate === null) void checkPage(result.body.pageFingerprint);
}

async function moreJournal() {
  const before = state.journal.lines.at(-1).n;
  const result = await sessionApi("/journal", { before, ...(state.filter ? { kind: state.filter } : {}) });
  if (handled(result)) return;
  if (result.status !== 200) return say(UNVERIFIABLE);
  state.journal = { ...result.body, lines: [...state.journal.lines, ...result.body.lines] };
  draw();
}

/** L'empreinte des fichiers de cette page, comparée à celle que connaît le serveur. */
async function checkPage(expected) {
  try {
    const parts = await Promise.all(PAGE_FILES.map(async (path) => new Uint8Array(await (await fetch(path === "/index.html" ? "/" : path, { cache: "no-store" })).arrayBuffer())));
    const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
      all.set(part, offset);
      offset += part.length;
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
    state.upToDate = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("") === expected;
  } catch {
    state.upToDate = null;
  }
  if (state.screen === "security") draw();
}

function versionLine({ version }) {
  if (state.upToDate === null) return null;
  return h(
    "p",
    { class: "petit acier sous" },
    h("strong", { class: state.upToDate ? null : "bronze" }, state.upToDate ? "Page et serveur à jour." : "La page et le serveur ne vont pas ensemble."),
    state.upToDate ? (version ? ` Version ${version}.` : "") : " Ne correspond pas à votre dernière mise en ligne : une des deux a été oubliée, ou changée sans vous. Demandez à Claude."
  );
}

// ---- Retours : lire et répondre (étape 2) ----

const TOPICS = { problem: "Un problème", wrong_result: "Un résultat faux", subscription: "Mon abonnement", decision: "Une décision sur mon compte", data: "Mes données", idea: "Une idée" };
const TABS = [
  ["waiting", "À répondre"],
  ["answered", "Répondu"],
  ["closed", "Terminé"],
];
/** Les écrans de l'app que l'on reconnaît ; les autres gardent leur nom. */
const APP_SCREENS = { spotter: "Spotter", "spot/lecteur": "Lecteur vidéo", "spot/ciblage": "Choix de la pièce", "spot/analysis": "Recherche en cours", "spot/result": "Résultats", feed: "Fil", messages: "Messages", conversation: "Conversation", activite: "Activité", profile: "Profil", envie: "Une envie", "vault-item": "Un achat", publication: "Une publication", publish: "Publier", "ma-formule": "Ma formule", formules: "Formules", settings: "Réglages" };
/** Ce que veut dire l'erreur jointe : [en deux mots, une phrase]. Un code
 * inconnu s'affiche tel quel : jamais une explication inventée. */
const APP_ERRORS = {
  search_paused: ["Recherche en pause", "Le fournisseur de la recherche répondait mal. Elle reprend seule, en 15 minutes au plus. Son iPhone n’y est pour rien."],
  server_busy: ["Serveur très demandé", "Trop de demandes au même moment. Réessayer suffit le plus souvent."],
  internal_error: ["Panne du serveur", "Une erreur de notre côté. Si plusieurs personnes l’ont, demandez à Claude de regarder."],
  file_too_large: ["Fichier trop lourd", "La photo ou la vidéo dépasse la taille permise."],
  upload_failed: ["Envoi non abouti", "La photo n’a pas pu être enregistrée. Réessayer suffit le plus souvent."],
  rate_limited: ["Trop de demandes en peu de temps", "Une limite de protection. Elle se lève seule."],
};
/** Fixes, dans la langue du membre. Ce qui est entre crochets se remplace avant d'envoyer. */
const SAVED = [
  {
    title: "La recherche était en pause",
    fr: "Bonjour, la recherche s’est arrêtée quelque temps : un de nos fournisseurs ne répondait plus. Tout est revenu, et votre iPhone n’y est pour rien. Désolé pour la gêne.",
    en: "Hello, search stopped for a while: one of our providers was no longer responding. Everything is back, and your iPhone had nothing to do with it. Sorry for the trouble.",
  },
  {
    title: "Prix différent en boutique",
    fr: "Bonjour, merci de l’avoir signalé. Les prix viennent des boutiques et peuvent changer entre deux passages. Le prix affiché par la boutique est le bon.",
    en: "Hello, thank you for letting us know. Prices come from the shops and can change between two checks. The price shown by the shop is the right one.",
  },
  {
    title: "Compte rouvert",
    fr: "Bonjour, nous avons relu la décision : c’était une erreur de notre part. Votre compte est rouvert. Désolé pour la gêne.",
    en: "Hello, we reviewed the decision: it was a mistake on our part. Your account is open again. Sorry for the trouble.",
  },
  {
    title: "Décision gardée",
    fr: "Bonjour, nous avons relu la décision et nous la gardons, pour cette raison : [écrivez la raison]. Vous pouvez répondre à ce message.",
    en: "Hello, we reviewed the decision and we are keeping it, for this reason: [write the reason]. You can reply to this message.",
  },
  {
    title: "Merci pour l’idée",
    fr: "Bonjour, merci pour l’idée, elle est notée. Nous ne pouvons rien promettre, mais nous lisons tout.",
    en: "Hello, thank you for the idea, we have written it down. We can’t promise anything, but we read everything.",
  },
];
const ADDRESS_WARNING = "Votre réponse contient une adresse ou un numéro : un code sera demandé.";
/** Seulement pour prévenir avant : c'est le serveur qui décide (lib/admin/retours.ts). */
const mayHoldAddress = (text) => /:\/\/|www\.|@|\bpoint\s+(com|fr|net|org|app|io|ai)\b|[\p{L}\p{N}-]\.\p{L}{2,}|(?:\d[\s().-]*){9,}/iu.test(text);
const wide = matchMedia("(min-width:62.5em)");

function waitingCount() {
  if (state.box.list) return state.box.list.waiting;
  const { messages, dataRequests } = state.today ?? state.status?.numbers ?? {};
  return (messages?.count ?? 0) + (dataRequests?.count ?? 0);
}

function rowAge(item) {
  if (item.dueAt && item.waitingSince) return [daysLeft(hoursTo(item.dueAt)), true];
  if (!item.waitingSince) return [relativeDay(item.lastAt).toLowerCase(), false];
  const hours = Math.max(0, -hoursTo(item.waitingSince));
  return [hours < 1 ? "à l’instant" : hours < 48 ? `${hours}${NBSP}h` : `${Math.floor(hours / 24)}${NBSP}jours`, hours >= 72];
}
/** Heures jusqu'à une date, à l'heure du serveur ; négatif : passées. */
const hoursTo = (date) => Math.trunc((new Date(date).getTime() - Date.now()) / 3_600_000);

function box() {
  const { tab, list } = state.box;
  const head = [
    header("Retours", tab === "waiting" ? "Le but : une réponse sous 3 jours." : ""),
    readOnlyNotice(),
    h(
      "div",
      { class: "seg", role: "group", "aria-label": "Conversations affichées" },
      TABS.map(([name, label]) => h("button", { type: "button", "aria-pressed": String(tab === name), onclick: () => openBox(name) }, name === "waiting" && waitingCount() > 0 ? `${label} ${waitingCount()}` : label))
    ),
  ];
  if (!list) return [...head, h("p", { class: "acier" }, "Un instant…")];
  if (list.notReady) return [...head, h("div", { class: "bloc" }, h("div", { class: "dedans" }, h("p", {}, h("strong", {}, "Pas encore en service.")), h("p", { class: "petit acier" }, "La base de données n’a pas encore la migration 0078.")))];
  if (list.items.length === 0) return [...head, h("div", { class: "bloc" }, h("p", { class: "vide" }, tab === "waiting" ? "Personne n’attend de réponse." : "Rien ici."))];
  return [
    ...head,
    h(
      "div",
      { class: "bloc" },
      ...list.items.map((item) => {
        const [age, late] = rowAge(item);
        const excerpt = item.excerpt === null ? `Conversation ${item.number}` : `${item.fromTeam ? "Vous" : (item.username ?? "Sans pseudo")} : ${item.excerpt}`;
        return row(TOPICS[item.topic], excerpt, age, { late, short: true, arrow: false, here: state.talk?.number === item.number, onclick: () => openTalk(item.number) });
      })
    ),
    list.more ? h("p", { class: "petit acier sous" }, "Les 100 premières. Les suivantes arrivent quand vous en rangez.") : null,
  ].filter(Boolean);
}

async function openBox(tab = state.box.tab) {
  const result = await sessionApi("/retours", { state: tab });
  if (result.body?.error === "not_ready") state.box = { tab, list: { notReady: true, waiting: 0, items: [] } };
  else {
    if (handled(result)) return;
    if (result.status !== 200) return say(UNVERIFIABLE);
    state.box = { tab, list: result.body };
  }
  if (["retours", "retour"].includes(state.screen)) redraw();
}

async function openTalk(number) {
  const result = await sessionApi("/retours/ouvrir", { number });
  if (handled(result)) return;
  if (result.status !== 200) return say(refusal(result));
  stopLeaving();
  state.talk = result.body;
  state.screen = wide.matches ? "retours" : "retour";
  const last = state.talk.messages.at(-1);
  if (last?.fromTeam && new Date(last.at) > new Date(state.talk.now)) startLeaving(state.talk.messages.pop(), state.talk.now);
  draw(true);
  if (wide.matches) app.querySelector(".detail")?.scrollTo(0, 0);
}

/** Les refus propres aux conversations. */
function refusal({ body }) {
  if (body.error === "not_found") return "Cette conversation n’existe plus : le compte a été supprimé.";
  if (body.error === "read_only") return "Lecture seule : aucune alerte n’a pu partir, les messages restent fermés.";
  if (body.error === "pending") return "Une réponse part déjà. Attendez quelques secondes.";
  if (body.error === "already_left") return "Trop tard : elle est déjà partie.";
  return UNVERIFIABLE;
}

const bubble = (text, mine = false) => h("div", { class: mine ? "bulle moi" : "bulle" }, text);
const when = (date) => `${relativeDay(date).toLowerCase()}, ${hour(date)}`;
/** « 503 search_paused » : ce que cela veut dire, ou le code tel quel. */
const errorOf = ({ errorCode }) => (errorCode ? APP_ERRORS[errorCode.replace(/^\d+ ?/, "")] ?? [errorCode, ""] : null);
const screensOf = ({ screen }) =>
  (screen ?? "")
    .split(" > ")
    .filter(Boolean)
    .map((name) => APP_SCREENS[name] ?? APP_SCREENS[name.split("/")[0]] ?? name)
    .join(", puis ");

function talk() {
  const open = state.talk;
  const { attached } = open;
  const problem = errorOf(attached);
  const data = open.topic === "data" && open.state === "waiting" && open.dueAt ? hoursTo(open.dueAt) : null;
  const screenNames = screensOf(attached);
  return [
    h("button", { type: "button", class: "retour", onclick: () => go("retours") }, icon("left", true), "Retours"),
    h("header", { class: "tete" }, h("div", {}, h("h1", { tabindex: "-1" }, TOPICS[open.topic]), h("p", { class: "petit acier" }, `Conversation ${open.number}`))),
    h("div", { class: "bloc" }, row(open.username ?? "Membre sans pseudo", open.language === "en" ? "Son app est en anglais : répondez en anglais." : "Son app est en français.", "", { onclick: () => openFile(open.member) })),
    open.decision ? h("div", { class: "bloc" }, row("La décision contestée", decisionText(open.decision), "")) : null,
    data === null
      ? null
      : h(
          "div",
          { class: "bloc" },
          h(
            "div",
            { class: "dedans" },
            h("p", {}, h("strong", { class: "bronze" }, `Réponse due avant le ${dayText(KEY.format(new Date(open.dueAt)))}`), `, un mois après sa demande. ${data < 0 ? "Ce délai est dépassé." : `Il reste ${ageText(data)}.`}`),
            h("p", { class: "petit acier" }, "Dans l’app, « Exporter mes données » lui donne tout, tout de suite : Réglages, puis Vos données. Sa fiche n’est utile que si cela ne marche pas.")
          )
        ),
    problem ? h("div", { class: "bloc" }, h("div", { class: "dedans" }, h("p", {}, h("strong", {}, `${problem[0]}${attached.errorAt ? `, ${when(attached.errorAt)}` : ""}.`), problem[1] ? ` ${problem[1]}` : ""))) : null,
    h("div", { class: "fil" }, ...thread(open)),
    answer(open),
    heading("Joint par l’app, avec son accord"),
    h(
      "div",
      { class: "bloc" },
      h(
        "div",
        { class: "dedans" },
        attached.version || attached.device || screenNames || problem
          ? facts([
              ["Version", attached.version ?? "Non joint"],
              ["iPhone", attached.device ?? "Non joint"],
              ["Écran", screenNames || "Non joint"],
              ["Erreur", problem ? problem[0] : "Aucune"],
            ])
          : h("p", { class: "petit acier" }, "Rien : le membre n’a rien joint, ou 30 jours ont passé."),
        button("Copier pour Claude", copyForClaude, "mince")
      )
    ),
    h(
      "div",
      { class: "bloc" },
      open.state === "closed" ? null : row("Conversation terminée", "Elle se range. Si le membre réécrit, elle revient.", "", { arrow: false, onclick: () => closeTalk(true) }),
      open.mutedUntil
        ? row("Ses messages sont coupés", `Jusqu’au ${dayText(KEY.format(new Date(open.mutedUntil)))}. Ses demandes sur ses données passent toujours. Toucher pour les recevoir de nouveau.`, "", { arrow: false, onclick: () => mute(false) })
        : row("Ne plus recevoir ses messages", "Pendant 30 jours, s’il abuse.", "", { arrow: false, onclick: askMute })
    ),
  ].filter(Boolean);
}

/** La fiche de ce membre, depuis sa conversation ; le retour y ramène. */
async function openFile(member) {
  if (!state.data.home) await openHome();
  if (!state.data.home?.lists) return state.data.home && say("Les fiches ne sont pas encore en service.");
  const target = { to: "member", member };
  const result = await readTarget(target);
  if (refused(result)) return;
  state.data.stack = [];
  push({ target, view: result.body, from: "retours" }, false);
}

const DECIDED = { hide: "Contenu masqué", suspend: "Compte suspendu" };
const decisionText = (decision) => `${DECIDED[decision.action] ?? decision.action}, ${when(decision.at)}. Pour la revoir : sa fiche, puis Signalements.`;

function thread({ messages, username }) {
  const lines = messages.flatMap((message, index) => {
    const before = messages[index - 1];
    return [
      !message.fromTeam && (!before || before.fromTeam) ? h("p", { class: "quand" }, "Écrit par le membre") : null,
      bubble(message.body, message.fromTeam),
      h("p", { class: message.fromTeam ? "quand moi" : "quand" }, `${when(message.at)}${message.fromTeam ? (message.read ? (username ? `, lu par ${username}` : ", lu") : ", pas encore lu") : ""}`),
    ];
  });
  if (leaving) {
    lines.push(
      bubble(leaving.body, true),
      h("p", { class: "quand moi" }, h("span", { "data-leaves": "" }, leavesText()), h("button", { type: "button", class: "lien", onclick: holdBack }, "Annuler")),
      h("p", { class: "quand moi" }, "Enregistrée : elle part même si vous quittez cette page.")
    );
  }
  return lines;
}

function answer(open) {
  if (leaving) return null;
  if (open.state === "closed") return h("div", { class: "reponse" }, button("Rouvrir la conversation", () => closeTalk(false)));
  const text = h("textarea", { class: "champ", id: "reponse", maxlength: "2000", rows: "4", lang: open.language });
  text.value = state.drafts[open.number] ?? "";
  const warning = h("p", { class: "petit acier", hidden: true }, ADDRESS_WARNING);
  const missing = h("p", { class: "petit bronze", hidden: true }, "Remplacez ce qui est entre crochets avant d’envoyer.");
  const send = button("Envoyer", () => sendReply(text.value), "fort");
  const update = () => {
    state.drafts[open.number] = text.value;
    const hole = /\[[^\]]*\]/.test(text.value);
    missing.hidden = !hole;
    warning.hidden = !mayHoldAddress(text.value);
    send.disabled = hole || text.value.trim() === "" || Boolean(state.session?.readOnly);
  };
  text.addEventListener("input", update);
  update();
  return h("div", { class: "reponse" }, h("label", { class: "lab", for: "reponse" }, "Votre réponse"), text, warning, missing, h("div", { class: "rang" }, send, button("Réponses enregistrées", savedReplies)), h("p", { class: "aide" }, "Elle arrive dans l’app, avec une notification si le membre les a allumées."));
}

function savedReplies() {
  const { language, number } = state.talk;
  openSheet(
    "Réponses enregistrées",
    h(
      "div",
      { class: "bloc" },
      ...SAVED.map((reply) =>
        row(reply.title, reply[language], "", {
          short: true,
          arrow: false,
          onclick: () => {
            state.drafts[number] = reply[language];
            closeSheet();
            redraw();
            document.getElementById("reponse")?.focus();
          },
        })
      )
    )
  );
}

/** La réponse écrite, en attente de ses dix secondes : { id, body, at, skew, timer }. */
let leaving = null;
const secondsLeft = () => Math.max(0, Math.ceil((leaving.at - Date.now()) / 1_000));
const leavesText = () => `Part dans ${secondsLeft()}${NBSP}s`;

function startLeaving({ id, body, at }, serverNow) {
  // L'heure de départ est celle du serveur : l'horloge du téléphone peut différer.
  leaving = { id, body, number: state.talk.number, at: Date.now() + (new Date(at) - new Date(serverNow)), timer: setInterval(tick, 500) };
}
function stopLeaving() {
  if (leaving) clearInterval(leaving.timer);
  leaving = null;
}
function tick() {
  for (const element of document.querySelectorAll("[data-leaves]")) element.textContent = leavesText();
  if (secondsLeft() > 0) return;
  const { number, id, body, at } = leaving;
  stopLeaving();
  if (state.talk?.number !== number) return;
  state.talk.messages.push({ id, fromTeam: true, body, at: new Date(at).toISOString(), read: false });
  state.talk.state = "answered";
  if (["retours", "retour"].includes(state.screen)) redraw();
  say("Réponse envoyée");
}

/** Rend un message d'erreur, ou "" si c'est fait. */
async function postReply(text, code) {
  const { number } = state.talk;
  const result = await sessionApi("/retours/repondre", { number, text, ...(code ? { code } : {}) });
  if (handled(result)) return "";
  if (result.status !== 200) {
    if (result.body.error === "code_needed") return askReplyCode(text);
    return ["code_wrong", "code_used"].includes(result.body.error) ? codeError(result, "Code refusé. Rien n’est parti.") : refusal(result);
  }
  closeSheet();
  delete state.drafts[number];
  startLeaving({ id: result.body.id, body: text.trim(), at: result.body.leavesAt }, result.body.now);
  redraw();
  document.querySelector("[data-leaves]")?.nextElementSibling?.focus({ preventScroll: true });
  void openBox();
  return "";
}

let sending = false;
async function sendReply(text) {
  if (sending) return;
  sending = true;
  const message = await postReply(text);
  sending = false;
  if (message) say(message);
}

function askReplyCode(text) {
  const { input: code, field } = codeField();
  openSheet(
    "Envoyer cette réponse ?",
    bullets(mayHoldAddress(text) ? ["Elle contient une adresse ou un numéro.", "Une session volée pourrait s’en servir pour tromper un membre."] : ["Vous avez déjà répondu cinq fois en une heure.", "Un code prouve que c’est bien vous. Il vaut ensuite dix minutes."]),
    form({
      fields: [field],
      ready: () => /^\d{6}$/.test(code.value),
      label: "Envoyer",
      send: async () => {
        const message = await postReply(text, code.value);
        if (message) {
          code.value = "";
          code.focus();
        }
        return message;
      },
    })
  );
  code.focus();
  return "";
}

async function holdBack() {
  const { id, body, number } = leaving;
  const result = await sessionApi("/retours/annuler", { number, id });
  if (handled(result)) return;
  if (result.status !== 200) return say(refusal(result));
  stopLeaving();
  state.drafts[number] = body;
  redraw();
  document.getElementById("reponse")?.focus();
  say("Rien n’est parti");
  void openBox();
}

async function closeTalk(closed) {
  const { number } = state.talk;
  const result = await sessionApi("/retours/terminer", { number, closed });
  if (handled(result)) return;
  if (result.status !== 200) return say(refusal(result));
  if (!closed) return openTalk(number).then(() => openBox());
  stopLeaving();
  state.talk = null;
  state.screen = "retours";
  say("Conversation rangée");
  await openBox();
}

function askMute() {
  openSheet(
    state.talk.username ? `Ne plus recevoir les messages de ${state.talk.username} ?` : "Ne plus recevoir ses messages ?",
    bullets(["Pendant 30 jours, l’app lui dit qu’il ne peut pas nous écrire ici pour le moment.", "Ses demandes sur ses données passent toujours."]),
    h("div", {}, button("Couper pendant 30 jours", () => mute(true), "rouge plein"), button("Annuler", closeSheet, "plein"))
  );
}
async function mute(muted) {
  const result = await sessionApi("/retours/sourdine", { number: state.talk.number, muted });
  if (handled(result)) return;
  closeSheet();
  if (result.status !== 200) return say(refusal(result));
  state.talk.mutedUntil = result.body.mutedUntil;
  redraw();
  say(muted ? "Coupés pendant 30 jours" : "Ses messages arrivent de nouveau");
}

/** Jamais le pseudo, ni l'adresse, ni ce que le membre a écrit : son texte pourrait contenir des ordres pour Claude. */
function copyForClaude() {
  const { number, topic, attached } = state.talk;
  const text = h("textarea", { class: "champ haute", id: "pour-claude", rows: "7" });
  text.value = [
    `Conversation ${number}, « ${TOPICS[topic]} »`,
    `Version : ${attached.version ?? "non jointe"}`,
    `iPhone : ${attached.device ?? "non joint"}`,
    `Écran : ${attached.screen ?? "non joint"}`,
    `Erreur : ${attached.errorCode ?? "aucune"}${attached.errorAt ? `, ${when(attached.errorAt)}` : ""}`,
    "Ce que dit le membre, en une phrase : ",
  ].join("\n");
  openSheet(
    "Copier pour Claude",
    h("p", { class: "petit" }, "Ni le pseudo, ni l’adresse, ni le texte du membre. Résumez-le vous-même : quelqu’un pourrait y glisser des ordres pour Claude."),
    h("div", {}, h("label", { class: "sr", for: "pour-claude" }, "Texte à copier"), text),
    button(
      "Copier",
      () =>
        navigator.clipboard.writeText(text.value).then(
          () => {
            closeSheet();
            say("Copié");
          },
          () => say("Touchez le texte, puis « Copier »")
        ),
      "fort plein"
    )
  );
}

// ---- Données : lire, et décider ----
//
// Le serveur envoie chaque écran tout écrit : des blocs (faits, lignes, images,
// boutons) que cette partie dessine. Un écran s'ouvre par-dessus le précédent ;
// sur ordinateur, la liste reste à gauche. Ce qui est lu reste dans la mémoire
// de la page et part avec la session.

const DATA = () => ({
  /** Les listes, les trois dernières fiches, ce qui attend. */
  home: null,
  /** Le champ « Chercher un membre », et sa réponse : { rows } ou { error }. */
  query: "",
  found: null,
  /** Par liste : son filtre, ses lignes, le mot qui les trie. */
  lists: {},
  /** Les écrans ouverts, l'un sur l'autre ; vide : l'accueil. */
  stack: [],
  /** Le dernier code accepté : dix minutes, il suffit. */
  codeAt: 0,
  /** Une adresse e-mail affichée, soixante secondes. */
  email: null,
  /** La demande de retrait en main, le temps d'ouvrir la photo visée. */
  removal: null,
  /** Jeton d'une image : son adresse dans la mémoire du navigateur, ou null si elle est absente. */
  pictures: new Map(),
});
state.data = DATA();
const CODE_MS = 9.5 * 60_000;
const EMAIL_MS = 60_000;
const IMAGES_AT_ONCE = 12;
const THINGS = { search: "La recherche", piece: "La pièce", post: "La publication", wish: "L’Envie", purchase: "L’achat", subscription: "L’abonnement", report: "Le signalement", tryon_report: "L’essayage", removal: "La demande" };
const DATA_ERRORS = {
  not_found: "Ce n’est plus là : effacé entre-temps, ou le compte a été supprimé.",
  read_only: "Lecture seule : aucune alerte n’a pu partir, rien d’un membre ne s’ouvre.",
  already_handled: "Déjà décidé entre-temps : rien n’a été changé.",
  already_hidden: "Déjà masqué entre-temps : rien n’a été changé.",
  already_suspended: "Ce compte est déjà suspendu : rien n’a été changé.",
  already_undone: "Déjà annulé entre-temps : rien n’a été changé.",
  not_undoable: "Cette décision ne s’annule pas.",
};
const dataError = ({ body }) => DATA_ERRORS[body?.error] ?? UNVERIFIABLE;
const top = () => state.data.stack.at(-1);
const viewOf = (name) => state.data.home?.lists.find((list) => list.name === name);
const entryName = (entry) => (!entry ? "Données" : entry.list ? viewOf(entry.list).title : entry.never ? "Jamais affiché" : entry.target.to === "object" ? THINGS[entry.target.kind] : entry.view.title);

/** Une réponse de « Données ». Vrai si l'écran a déjà changé ou si le refus est dit. */
function refused(result) {
  if (result.body?.error === "not_ready") {
    Object.assign(state.data, { home: { notReady: true }, stack: [] });
    redraw();
    return true;
  }
  if (handled(result)) return true;
  if (result.status === 200) return false;
  say(dataError(result));
  return true;
}

// Les lectures. Chaque adresse est écrite en entier : un test les compare à celles du serveur.
function readTarget(target, extra = {}) {
  if (target.to === "member") return sessionApi("/donnees/fiche", { member: target.member });
  if (target.to === "part") return sessionApi("/donnees/partie", { member: target.member, part: target.part, ...(target.about ? { about: target.about } : {}), ...extra });
  return sessionApi("/donnees/objet", { kind: target.kind, ref: target.ref, ...extra });
}

async function openHome() {
  const result = await sessionApi("/donnees/accueil", {});
  if (refused(result)) return;
  state.data.home = result.body;
  if (state.screen === "data") redraw();
}

/** Ce que touche une ligne. `side` : depuis la colonne de gauche, ou l'accueil. */
async function open(target, side = false) {
  if (target.to === "talk") return openTalk(target.number);
  const result = await readTarget(target);
  if (!refused(result)) push({ target, view: result.body }, side);
}
function push(entry, side) {
  const { stack } = state.data;
  if (stack.length > 0) stack.at(-1).scroll = window.scrollY;
  else state.data.scroll = window.scrollY;
  // Une ligne de la colonne de gauche remplace ce qui est à droite.
  if (side && wide.matches) stack.splice(stack.findLastIndex((other) => other.list) + 1);
  stack.push(entry);
  const moved = state.screen !== "data";
  state.screen = "data";
  if (moved || !wide.matches) return draw(true);
  // La colonne de gauche garde sa place.
  redraw();
  const detail = app.querySelector(".detail");
  detail?.scrollTo(0, 0);
  detail?.querySelector("h1")?.focus({ preventScroll: true });
}
function back() {
  const { stack } = state.data;
  const left = stack.pop();
  if (left?.from) {
    state.screen = state.talk && !wide.matches ? "retour" : "retours";
    return draw(true);
  }
  if (wide.matches) return redraw();
  draw(true);
  window.scrollTo(0, top()?.scroll ?? (stack.length === 0 ? state.data.scroll : 0) ?? 0);
}

/** Le même écran, relu : après une décision, ce qu'il dit a changé. */
async function reopen() {
  const entry = top();
  if (!entry?.target) return;
  let result = await readTarget(entry.target, entry.extra);
  // Le dernier code a plus de dix minutes : l'enveloppe seule, sans rien demander.
  if (result.body?.error === "code_needed") result = await readTarget(entry.target);
  if (refused(result)) return;
  entry.view = result.body;
  redraw();
}

// ---- Le code, et le motif ----

/** « extra » : ce que l'ouverture sous clé ajoute à la demande. */
function unlock(lock, target, side) {
  askCode({
    ...lock,
    label: lock.button,
    choices: lock.motives ? state.data.home.motives : null,
    legend: "Pourquoi",
    send: async (motive, code) => {
      const extra = { ...(target.to === "object" ? { unlock: true } : {}), ...(motive ? { motive } : {}) };
      const result = await readTarget(target, { ...extra, ...(code ? { code } : {}) });
      if (result.status !== 200) return result;
      closeSheet();
      if (top()?.target === target) Object.assign(top(), { view: result.body, extra });
      else return void push({ target, view: result.body, extra }, side);
      redraw();
    },
  });
}

/** La feuille d'un geste : ce qui va se passer, un choix, un texte, et le code s'il
 * en faut un. `send(choix, code, texte)` rend la réponse du serveur si elle refuse. */
function askCode({ title, note, effects, choices, chosen, legend, answer, always, label, kind = "fort", send }) {
  const { input: code, field } = codeField();
  const fresh = !always && Date.now() - state.data.codeAt < CODE_MS;
  const enough = h("p", { class: "petit acier", hidden: !fresh }, "Votre dernier code a moins de 10 minutes : il suffit.");
  field.hidden = fresh;
  const radios = Object.entries(choices ?? {}).map(([value, text]) => {
    const radio = h("input", { type: "radio", name: "choix", value });
    radio.checked = value === chosen;
    return [radio, h("label", {}, radio, text)];
  });
  const written = answer ? h("textarea", { class: "champ", id: "reponse-demande", rows: "3", maxlength: "1000" }) : null;
  const choice = () => radios.find(([radio]) => radio.checked)?.[0].value;
  openSheet(
    title,
    note ? h("p", { class: "petit acier" }, note) : null,
    effects ? bullets(effects) : null,
    form({
      fields: [
        radios.length > 0 ? h("div", { role: "radiogroup", "aria-label": legend }, h("p", { class: "lab" }, legend), h("div", { class: "bloc choix" }, ...radios.map(([, line]) => line))) : null,
        written ? h("div", {}, h("label", { class: "lab", for: "reponse-demande" }, "Votre réponse"), written) : null,
        enough,
        field,
      ].filter(Boolean),
      ready: () => (radios.length === 0 || choice() !== undefined) && (!written || written.value.trim() !== "") && (field.hidden || /^\d{6}$/.test(code.value)),
      label,
      kind,
      send: async () => {
        const typed = field.hidden ? null : code.value;
        const result = await send(choice(), typed, written?.value.trim());
        if (!result) {
          if (typed && !always) state.data.codeAt = Date.now();
          return "";
        }
        if (result.body?.error === "code_needed") {
          state.data.codeAt = 0;
          field.hidden = false;
          enough.hidden = true;
          code.focus();
          return "Votre dernier code a plus de 10 minutes. Écrivez celui qui s’affiche.";
        }
        if (result.body?.error !== "not_ready" && handled(result)) return "";
        code.value = "";
        if (result.body?.left !== undefined) {
          code.focus();
          return codeError(result, "Code refusé.");
        }
        return dataError(result);
      },
    })
  );
}

// ---- Décider ----

function decideAsk(action) {
  const { call } = action;
  askCode({
    title: action.title,
    effects: action.effects,
    choices: action.reason ? { spam: "Spam", inappropriate: "Contenu inapproprié", harassment: "Harcèlement", other: "Autre" } : null,
    chosen: action.reason,
    legend: "Motif, montré à ce membre",
    answer: action.answer,
    always: action.always,
    label: action.confirm,
    kind: action.red ? "rouge" : "fort",
    send: async (reason, code, answer) => {
      const extra = { ...(reason ? { reason } : {}), ...(code ? { code } : {}) };
      const result = await (call.do === "decide"
        ? sessionApi("/moderation/decider", { report: call.report, action: call.action, ...extra })
        : call.do === "suspend"
          ? sessionApi("/moderation/suspendre", { report: call.report, ...extra })
          : call.do === "undo"
            ? sessionApi("/moderation/annuler", { action: call.action, ...extra })
            : sessionApi("/moderation/refus", { request: call.request, answer, ...extra }));
      if (result.status !== 200) return result;
      await settled(result.body);
    },
  });
}

/** La demande de retrait en main vise cette photo. */
function removeAsk(target) {
  const { request } = state.data.removal;
  askCode({
    title: "Retirer la photo ?",
    effects: ["Toute publication qui montre cette photo se masque, copies comprises.", "L’app prévient son auteur.", "La photo est gardée 30 jours hors de l’app, puis effacée. Cela ne s’annule pas."],
    label: "Retirer",
    kind: "rouge",
    send: async (_choice, code) => {
      const result = await sessionApi("/moderation/retrait", { request, type: target.type, ref: target.ref, ...(code ? { code } : {}) });
      if (result.status !== 200) return result;
      state.data.removal = null;
      await settled(result.body);
    },
  });
}

/** C'est fait : l'écran, la liste à gauche et les nombres se relisent. */
async function settled({ line, filesPending }) {
  closeSheet();
  say(`C’est fait. Noté au journal, n° ${line}.${filesPending ? " La photo met encore un instant à disparaître : le serveur s’en charge." : ""}`);
  const lists = Object.keys(state.data.lists);
  for (const name of lists) if (name !== "costs") state.data.lists[name].rows = null;
  await Promise.all([reopen(), openHome(), ...state.data.stack.filter((entry) => entry.list && entry.list !== "costs").map((entry) => readList(entry.list))]);
}

// ---- Les listes ----

function openList(name, filter) {
  const list = (state.data.lists[name] ??= { filter: viewOf(name).filters[0].key, rows: null, q: "" });
  if (filter && filter !== list.filter) Object.assign(list, { filter, rows: null, q: "" });
  // Une liste prend toute la place : ce qui était ouvert se range.
  state.data.stack = [{ list: name }];
  state.screen = "data";
  draw(true);
  return readList(name);
}
/** Un autre filtre lit d'autres lignes : c'est une ouverture de plus. */
function filterList(name, filter) {
  Object.assign(state.data.lists[name], { filter, rows: null });
  redraw();
  return readList(name);
}
async function readList(name) {
  const list = state.data.lists[name];
  const { filter } = list;
  const result = await sessionApi("/donnees/liste", { list: name, filter });
  if (refused(result) || list.filter !== filter) return;
  Object.assign(list, { rows: [], ...result.body });
  if (state.screen === "data") redraw();
}
async function moreRows(name) {
  const list = state.data.lists[name];
  const { filter, next } = list;
  const result = await sessionApi("/donnees/liste", { list: name, filter, before: next });
  if (refused(result) || list.filter !== filter) return;
  Object.assign(list, { rows: [...list.rows, ...result.body.rows], next: result.body.next });
  redraw();
}
async function moreOfPart(entry) {
  const result = await readTarget(entry.target, { ...entry.extra, before: entry.view.next });
  if (refused(result)) return;
  const rows = (view) => view.blocks.find((block) => block.type === "rows");
  rows(entry.view).rows.push(...(rows(result.body)?.rows ?? []));
  entry.view.next = result.body.next;
  redraw();
}

function listPage(name) {
  const view = viewOf(name);
  const list = state.data.lists[name];
  const zone = h("div", { "aria-live": "polite" });
  const waits = name === "reports" ? { open: state.data.home.reports, removals: state.data.home.removals } : {};
  const fill = () => {
    const q = list.q.trim().toLowerCase();
    if (!list.rows) return zone.replaceChildren(h("p", { class: "acier" }, "Un instant…"));
    if (name === "costs") return zone.replaceChildren(h("p", { class: "petit acier" }, capital(list.month)), ...list.blocks.map((block) => blockOf(block, true)).flat().filter(Boolean));
    const rows = list.rows.filter((line) => `${line.title} ${line.detail ?? ""}`.toLowerCase().includes(q));
    zone.replaceChildren(
      ...[
        rows.length > 0 ? h("div", { class: "bloc" }, ...rows.map((line) => dataRow(line, true))) : h("div", { class: "bloc" }, h("p", { class: "vide" }, q ? `Rien pour « ${list.q.trim()} ».` : list.empty)),
        list.next ? h("div", { class: "marge" }, button("Voir la suite", () => moreRows(name), "plein")) : null,
        q && list.next ? h("p", { class: "petit acier sous" }, `Seulement parmi les ${list.rows.length} lignes affichées.`) : null,
      ].filter(Boolean)
    );
    void loadPictures();
  };
  const search = view.search
    ? h("input", { class: "champ", id: "trier", type: "search", autocomplete: "off", autocapitalize: "none", spellcheck: "false", placeholder: view.search, "aria-label": view.search, oninput: () => ((list.q = search.value), fill()) })
    : null;
  if (search) search.value = list.q;
  fill();
  return [
    wide.matches ? null : backButton(),
    header(view.title),
    readOnlyNotice(),
    search ? h("div", { class: "chercher" }, search) : null,
    h(
      "div",
      { class: "seg libre", role: "group", "aria-label": "Lignes affichées" },
      view.filters.map(({ key, label }) => h("button", { type: "button", "aria-pressed": String(list.filter === key), onclick: () => filterList(name, key) }, waits[key] > 0 ? `${label} ${waits[key]}` : label))
    ),
    zone,
  ];
}

// ---- L'accueil : chercher un membre, ou prendre une liste ----

async function findMember(event) {
  event.preventDefault();
  const { data } = state;
  const q = data.query.trim().toLowerCase().replace(/^@/, "");
  if (/^\S+@\S+\.\S+$/.test(q))
    return askCode({
      title: "Chercher par e-mail",
      note: "10 par heure au plus. L’adresse tapée ne s’écrit nulle part.",
      choices: data.home.motives,
      legend: "Pourquoi",
      label: "Chercher",
      send: async (motive, code) => {
        const result = await sessionApi("/donnees/chercher-email", { email: q, motive, ...(code ? { code } : {}) });
        if (result.status !== 200) return result;
        Object.assign(data, { query: "", found: { rows: result.body.rows, empty: "Aucun compte n’a cet e-mail." } });
        closeSheet();
        redraw();
      },
    });
  if (!q) data.found = null;
  else if (q.includes("@")) data.found = { error: "Écrivez l’adresse e-mail entière." };
  else if (q.length < 3) data.found = { error: "Écrivez au moins 3 lettres." };
  else if (!/^[a-z0-9_]{3,20}$/.test(q)) data.found = { rows: [], empty: "Aucun pseudo ne commence ainsi." };
  else {
    const result = await sessionApi("/donnees/chercher", { start: q });
    if (refused(result)) return;
    data.found = { rows: result.body.rows, empty: "Aucun pseudo ne commence ainsi." };
    if (!wide.matches) document.activeElement?.blur();
  }
  redraw();
}

function homePage() {
  const { home, found } = state.data;
  const title = header(wide.matches ? "Membres" : "Données");
  if (!home) return [title, h("p", { class: "acier" }, "Un instant…")];
  if (home.notReady) return [title, h("div", { class: "bloc" }, h("div", { class: "dedans" }, h("p", {}, h("strong", {}, "Pas encore en service.")), h("p", { class: "petit acier" }, "La base de données n’a pas encore la migration 0079.")))];
  const search = h("input", {
    class: "champ",
    id: "qui",
    type: "search",
    autocomplete: "off",
    autocapitalize: "none",
    spellcheck: "false",
    enterkeyhint: "search",
    placeholder: "Début du pseudo, ou e-mail",
    oninput: () => {
      state.data.query = search.value;
      if (!search.value && state.data.found) ((state.data.found = null), redraw());
    },
  });
  search.value = state.data.query;
  const members = (rows) => h("div", { class: "bloc" }, ...rows.map((line) => dataRow(line, true, true)));
  const detail = (name) => (name === "reports" && home.removals > 0 ? `Et ${plural(home.removals, "demande", "demandes")} de retrait` : "");
  return [
    title,
    readOnlyNotice(),
    h("form", { class: "chercher", onsubmit: findMember, role: "search" }, h("label", { class: "lab", for: "qui" }, "Chercher un membre"), search, h("button", { type: "submit", class: "b fort plein" }, "Chercher")),
    h(
      "div",
      { "aria-live": "polite" },
      ...(found?.rows
        ? [heading(found.rows.length > 0 ? plural(found.rows.length, "membre", "membres") : "Aucun membre"), found.rows.length > 0 ? members(found.rows) : h("div", { class: "bloc" }, h("p", { class: "vide" }, found.empty))]
        : [found?.error ? h("p", { class: "erreur marge" }, found.error) : null, ...(home.recent.length > 0 ? [heading("Ouvertes récemment"), members(home.recent)] : [])].filter(Boolean))
    ),
    h("div", { class: "seul-tel" }, heading("Toutes les listes"), h("div", { class: "bloc" }, ...home.lists.map(({ name, title: label }) => row(label, detail(name), name === "reports" && home.reports > 0 ? `${home.reports} à traiter` : "", { late: true, onclick: () => openList(name) })))),
    h(
      "div",
      { class: "seul-tel" },
      heading("Vos garde-fous"),
      h("div", { class: "bloc" }, row("Ce qui ne s’affiche jamais", "", "", { onclick: openNever }), row("Journal des consultations", "", "", { onclick: () => openConsultations() }))
    ),
    h("p", { class: "petit acier sous" }, "Chaque recherche et chaque ouverture s’inscrivent au journal, même répétées. 30 fiches par heure au plus."),
  ];
}
function openNever() {
  state.data.stack = [{ never: true }];
  state.screen = "data";
  draw(true);
}
function openConsultations() {
  state.filter = "l";
  return go("security");
}

function neverPage() {
  const list = (items) => h("ul", { class: "bloc jamais" }, items.map(([name, why]) => h("li", {}, h("div", {}, h("strong", {}, name), h("span", { class: "petit" }, why)))));
  return [
    wide.matches ? null : backButton(),
    header("Ce qui ne s’affiche jamais"),
    heading("Fermé, même pour vous"),
    list([
      ["Les mots de passe", "L’app n’en garde qu’une empreinte, illisible."],
      ["Les cartes bancaires", "Apple s’occupe des paiements. L’app ne les voit jamais."],
      ["Les messages privés", "Sauf celui qu’un membre vous a signalé, lui seul."],
      ["Les mots d’une recherche", "Vous voyez qu’il y en a, jamais lesquels."],
      ["Qui a répondu quoi à un avis", "Le nombre de votes s’affiche, jamais les noms."],
      ["La liste des membres à télécharger", "50 lignes à la fois, et aucun bouton pour tout emporter."],
      ["Les codes techniques", "Ceux des appareils et des connexions restent sur le serveur."],
    ]),
    heading("Jamais gardé par l’app"),
    list([
      ["La photo d’une recherche", "Elle sert à chercher, puis elle disparaît."],
      ["La date de naissance", "Le membre certifie son âge minimum, rien de plus."],
      ["L’image d’un essayage", "Ni la photo du membre, ni le résultat. Sauf un essai envoyé à un ami : 30 jours."],
      ["Le prix payé", "Un achat confirmé n’a pas de montant."],
    ]),
  ];
}

// ---- Dessiner un écran ----

function backButton() {
  const { stack } = state.data;
  const previous = stack.at(-2);
  // Sur ordinateur, revenir à la liste n'a pas de sens : elle est à gauche.
  const keep = stack.length > 1 && !previous.list ? "retour garde" : "retour";
  return h("button", { type: "button", class: top()?.from ? "retour garde" : keep, onclick: back }, icon("left", true), top()?.from ? "Retours" : entryName(previous));
}

/** Une ligne : elle ouvre son écran, ou demande d'abord un code. */
function dataRow(line, side = false, member = false) {
  const target = line.open;
  const here = side && wide.matches && target && JSON.stringify(state.data.stack.find((entry) => entry.target)?.target) === JSON.stringify(target);
  return row(line.title, line.detail, line.value, {
    late: line.late,
    soft: line.soft,
    here,
    sign: line.lock ? "lock" : "right",
    before: line.image === undefined ? null : picture(line.image, member ? "rond" : "vignette", line.title),
    onclick: target ? () => (line.lock ? unlock(line.lock, target, side) : open(target, side)) : null,
  });
}

/** Le cadre d'une image ; elle y entre quand le serveur l'a envoyée. */
function picture(token, kind, name = "") {
  const frame = h("span", { class: kind, "data-image": token || null }, kind === "rond" ? name[0]?.toUpperCase() : icon("garment"));
  const ready = token ? state.data.pictures.get(token) : null;
  if (ready) frame.replaceChildren(h("img", { src: ready, alt: "" }));
  return frame;
}
let loading = false;
async function loadPictures() {
  if (loading) return;
  loading = true;
  try {
    for (;;) {
      const { pictures } = state.data;
      const wanted = [...new Set([...app.querySelectorAll("[data-image]")].map((frame) => frame.getAttribute("data-image")))].filter((token) => !pictures.has(token)).slice(0, IMAGES_AT_ONCE);
      if (wanted.length === 0 || !state.session) return;
      const result = await sessionApi("/donnees/images", { images: wanted });
      // Une image absente n'empêche pas de lire l'écran : son cadre reste vide.
      for (const token of wanted) pictures.set(token, result.status === 200 && result.body.images[token] ? photo(result.body.images[token]) : null);
      if (result.status !== 200) return;
      for (const frame of app.querySelectorAll("[data-image]")) {
        const ready = pictures.get(frame.getAttribute("data-image"));
        if (ready && !frame.querySelector("img")) frame.replaceChildren(h("img", { src: ready, alt: "" }));
      }
    }
  } finally {
    loading = false;
  }
}
const photo = (base64) => URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], { type: "image/jpeg" }));

const shut = (text, label, onclick) => h("div", { class: "image" }, icon("lock", true), h("p", {}, text), button(label, onclick, "mince"));

function blockOf(block, side = false) {
  switch (block.type) {
    case "heading":
      return heading(block.text, block.right);
    case "facts":
      return h("div", { class: "bloc" }, h("div", { class: "dedans" }, facts(block.rows.map(([name, value, late]) => [name, late ? h("span", { class: "bronze" }, value) : value]))));
    case "rows":
      return h("div", { class: "bloc" }, ...block.rows.map((line) => dataRow(line, side)));
    case "empty":
      return h("div", { class: "bloc" }, h("p", { class: "vide" }, block.text));
    case "note":
      return h("p", { class: "petit acier sous" }, block.text);
    case "quote":
      return h("div", { class: "marge" }, h("div", { class: "bulle" }, block.text), block.by ? h("p", { class: "quand" }, block.by) : null);
    case "image":
      return h("div", { class: "marge" }, picture(block.image, block.round ? "rond grand" : "image photo"));
    case "link":
      return h("a", { class: "b plein marge dehors", href: block.url, target: "_blank", rel: "noopener noreferrer" }, block.label, icon("out", true));
    case "email":
      return h("div", { class: "bloc" }, emailRow(block));
    case "locked":
      return shut(block.text, block.lock.button, () => unlock(block.lock, top().target, false));
    case "removal": {
      const taken = state.data.removal?.request === block.request;
      return h(
        "div",
        { class: "bloc" },
        h(
          "div",
          { class: "dedans" },
          h("p", {}, h("strong", {}, "Retirer la photo")),
          h("p", { class: "petit" }, "Ouvrez la publication, le profil ou le signalement qui la montre : le bouton « Retirer la photo » y sera."),
          button(taken ? "Demande en main" : "Prendre la demande en main", () => ((state.data.removal = taken ? null : { request: block.request, reference: block.reference }), redraw()), taken ? "mince" : "fort mince")
        )
      );
    }
    case "actions":
      return h("div", { class: "rang" }, ...block.actions.map((action) => button(action.button, () => decideAsk(action), action.red ? "rouge" : "")));
    default:
      return null;
  }
}

/** Une adresse e-mail : cachée, puis affichée une minute. */
function emailRow({ of, ref }) {
  const shown = state.data.email;
  if (shown?.ref !== ref)
    return h(
      "div",
      { class: "mail" },
      h("div", {}, h("strong", {}, "E-mail"), h("span", { class: "petit acier" }, "Caché. Un code est demandé.")),
      button(
        "Voir",
        () =>
          askCode({
            title: "Voir son e-mail",
            note: "Il se cache tout seul après une minute.",
            choices: of === "member" ? state.data.home.motives : null,
            legend: "Pourquoi",
            label: "Voir l’e-mail",
            send: async (motive, code) => {
              const result = await sessionApi("/donnees/email", { of, ref, ...(motive ? { motive } : {}), ...(code ? { code } : {}) });
              if (result.status !== 200) return result;
              state.data.email = { ref, name: result.body.name, email: result.body.email ?? "Aucune adresse", until: Date.now() + EMAIL_MS };
              closeSheet();
              redraw();
            },
          }),
        "mince"
      )
    );
  const left = Math.max(Math.ceil((shown.until - Date.now()) / 1_000), 1);
  return h(
    "div",
    { class: "mail" },
    h("div", {}, shown.name ? h("span", { class: "petit" }, shown.name) : null, h("strong", {}, shown.email), h("span", { class: "petit acier", "data-hides": "" }, `Se cache dans ${left}${NBSP}s`)),
    button("Cacher", () => ((state.data.email = null), redraw()), "mince")
  );
}
setInterval(() => {
  const shown = state.data.email;
  if (!shown) return;
  const left = Math.ceil((shown.until - Date.now()) / 1_000);
  if (left <= 0) {
    state.data.email = null;
    if (state.screen === "data") redraw();
  } else for (const element of app.querySelectorAll("[data-hides]")) element.textContent = `Se cache dans ${left}${NBSP}s`;
}, 1_000);

/** L'écran ouvert : une fiche, une de ses parties, ou une chose. */
function opened(entry) {
  const { view, target } = entry;
  const known = state.data.stack.some((other) => other.target?.to === "member" && other.target.member === view.member?.id);
  const isMember = target.to === "member";
  const title = h("div", {}, h("h1", { tabindex: "-1" }, view.title), h("p", { class: view.alert ? "petit bronze" : "petit acier" }, view.detail));
  return [
    backButton(),
    h("header", { class: isMember ? "tete avec" : "tete" }, isMember ? picture(view.portrait, "rond", view.title) : null, title),
    removalBanner(view.target),
    ...view.blocks.map((block) => blockOf(block)),
    view.next ? h("div", { class: "marge" }, button("Voir la suite", () => moreOfPart(entry), "plein")) : null,
    view.member && !known ? heading("Le membre") : null,
    view.member && !known ? h("div", { class: "bloc" }, dataRow({ title: view.member.username, detail: "Sa fiche complète", open: { to: "member", member: view.member.id } })) : null,
    h("p", { class: "petit acier sous" }, `Cette ouverture est notée au journal, n° ${view.line}.`),
  ].filter(Boolean);
}
function removalBanner(target) {
  const { removal } = state.data;
  if (!removal || !target) return null;
  return h("div", { class: "bloc haut-de-page" }, h("div", { class: "dedans" }, h("p", { class: "petit" }, `Demande de retrait n° ${removal.reference} en main.`), button("Retirer la photo", () => removeAsk(target), "rouge plein")));
}

function dataScreen() {
  const { stack } = state.data;
  const page = (entry) => (!entry ? homePage() : entry.list ? listPage(entry.list) : entry.never ? neverPage() : opened(entry));
  const now = state.data.home ? top() : null;
  setTimeout(loadPictures, 0);
  if (!wide.matches) return framed(...page(now).filter(Boolean));
  if (now?.never) return framed(h("div", { class: "colonnes" }, h("div", { class: "page" }, ...homePage().filter(Boolean)), h("div", { class: "page detail" }, ...neverPage().filter(Boolean))));
  const left = stack.findLast((entry) => entry.list);
  const right = now && !now.list ? opened(now) : [h("p", {}, h("strong", {}, left ? `Choisissez une ligne.` : "Cherchez un membre, ou choisissez une liste.")), h("p", { class: "petit acier" }, "L’ouvrir s’inscrit au journal.")];
  return framed(h("div", { class: "colonnes" }, h("div", { class: "page" }, ...page(left).filter(Boolean)), h("div", { class: now && !now.list ? "page detail" : "page detail seul-ordi" }, ...right)));
}
/** Sur ordinateur, les listes sous « Données », dans la colonne de gauche. */
function subMenu() {
  const { home, stack } = state.data;
  if (state.screen !== "data" || !home?.lists) return null;
  const list = stack.findLast((entry) => entry.list)?.list;
  const never = Boolean(top()?.never);
  const entry = (label, here, onclick, count = 0) => h("button", { type: "button", "aria-current": here ? "true" : null, onclick }, h("span", {}, label), count > 0 ? h("b", {}, String(count)) : null);
  return h(
    "div",
    { class: "dessous" },
    entry("Membres", !list && !never, () => ((state.data.stack = []), draw(true))),
    ...home.lists.map(({ name, title }) => entry(title, list === name, () => openList(name), name === "reports" ? home.reports + home.removals : 0)),
    h("hr"),
    entry("Jamais affiché", never, openNever)
  );
}

/** Redessine sans perdre sa place dans les colonnes ni ce qui est en train de s'écrire. */
function redraw() {
  const focused = document.activeElement?.id;
  const places = [...app.querySelectorAll(".colonnes>.page")].map((column) => column.scrollTop);
  const caret = document.activeElement?.selectionStart;
  draw();
  app.querySelectorAll(".colonnes>.page").forEach((column, index) => (column.scrollTop = places[index] ?? 0));
  if (!["reponse", "qui", "trier"].includes(focused)) return;
  const text = document.getElementById(focused);
  text?.focus({ preventScroll: true });
  text?.setSelectionRange(caret, caret);
}

// ---- Les feuilles ----

let focusBefore = null;

function openSheet(title, ...content) {
  if (!layer.firstChild) focusBefore = document.activeElement;
  notice.replaceChildren();
  const sheet = h(
    "div",
    { class: "feuille", role: "dialog", "aria-modal": "true", "aria-label": title, tabindex: "-1" },
    h("div", { class: "haut" }, h("h2", {}, title), h("button", { type: "button", class: "fermer", "aria-label": "Fermer", onclick: closeSheet }, icon("cross"))),
    h("div", { class: "pile" }, ...content)
  );
  layer.replaceChildren(h("div", { class: "voile" }, sheet));
  app.inert = true;
  document.body.classList.add("feuille-ouverte");
  sheet.focus({ preventScroll: true });
  return sheet;
}
function closeSheet() {
  if (!layer.firstChild) return;
  layer.replaceChildren();
  app.inert = false;
  document.body.classList.remove("feuille-ouverte");
  if (focusBefore?.isConnected) focusBefore.focus({ preventScroll: true });
}
document.addEventListener("keydown", (event) => {
  const sheet = layer.querySelector(".feuille");
  if (!sheet) return;
  if (event.key === "Escape") return closeSheet();
  if (event.key !== "Tab") return;
  const stops = [...sheet.querySelectorAll("button:not([disabled]),input:not([tabindex='-1']),textarea,a[href]")];
  const [start, end] = [stops[0], stops.at(-1)];
  if (event.shiftKey && (document.activeElement === start || document.activeElement === sheet)) {
    event.preventDefault();
    end?.focus();
  } else if (!event.shiftKey && document.activeElement === end) {
    event.preventDefault();
    start?.focus();
  }
});

const bullets = (items) => h("ul", { class: "puces" }, items.map((item) => h("li", {}, ...[item].flat())));

function codeField(label = "Code à 6 chiffres", help = "Dans votre application de codes") {
  const input = h("input", { class: "champ code", id: "code", name: "code", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", pattern: "[0-9]{6}", "aria-describedby": "code-aide" });
  return { input, field: h("div", {}, h("label", { class: "lab", for: "code" }, label), input, h("p", { class: "aide", id: "code-aide" }, help)) };
}

/** Un formulaire : ses champs, un message d'erreur, un bouton qui attend. */
function form({ fields, ready, label, kind = "fort", send }) {
  const error = h("p", { class: "erreur", role: "alert", hidden: true });
  const submit = h("button", { type: "submit", class: `b ${kind} plein` }, label);
  const element = h("form", { class: "pile", novalidate: true }, ...fields, error, submit);
  let busy = false;
  const update = () => (submit.disabled = busy || !ready());
  element.addEventListener("input", update);
  element.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || !ready()) return;
    busy = true;
    error.hidden = true;
    submit.textContent = "Un instant…";
    update();
    const message = await send();
    busy = false;
    submit.textContent = label;
    if (message) {
      error.replaceChildren(fr(message));
      error.hidden = false;
    }
    update();
  });
  update();
  return element;
}

/** La phrase d'un refus de code, ou d'une vérification impossible. */
function codeError(result, start) {
  const { body } = result;
  if (body.error === "code_wrong" || body.error === "code_used") {
    const why = body.error === "code_used" ? "Ce code a déjà servi : attendez le suivant, 30 secondes au plus." : start;
    return `${why} Il reste ${body.left} essai${body.left > 1 ? "s" : ""} avant que tout se ferme pour 30 minutes.`;
  }
  if (body.error === "read_only") return "Lecture seule : aucune alerte n’a pu partir, rien ne se modifie.";
  return UNVERIFIABLE;
}

function login(then = "today") {
  const password = h("input", { class: "champ", id: "motdepasse", name: "password", type: "password", autocomplete: "current-password" });
  const { input: code, field } = codeField();
  openSheet(
    "Ouvrir ma session",
    h("p", { class: "acier petit" }, "Une heure au plus. Elle se ferme seule après 15 minutes sans rien faire."),
    form({
      fields: [
        // Pour que « Mots de passe » range l'entrée sous un nom, jamais votre e-mail.
        h("input", { class: "sr", type: "text", name: "username", autocomplete: "username", value: "administration", tabindex: "-1", "aria-hidden": "true", readonly: true }),
        h("div", {}, h("label", { class: "lab", for: "motdepasse" }, "Mot de passe"), password),
        field,
      ],
      ready: () => password.value.length > 0 && /^\d{6}$/.test(code.value),
      label: "Ouvrir",
      send: async () => {
        const result = await api("/session/ouvrir", { password: password.value, code: code.value });
        if (handled(result)) return "";
        if (result.status !== 200) {
          code.value = "";
          code.focus();
          return codeError(result, "Connexion refusée.");
        }
        password.value = "";
        openSession(result.body.token, result.body.session);
        closeSheet();
        await go(then);
        return "";
      },
    })
  );
  password.focus();
}

function closeAll() {
  openSheet(
    "Fermer toutes mes sessions ?",
    bullets(["Vous êtes déconnecté ici et partout ailleurs, tout de suite.", [h("strong", {}, "Les membres ne sont pas touchés."), " L’app continue."], "Pour revenir : Face ID, mot de passe et code."]),
    h(
      "div",
      {},
      button(
        "Fermer toutes mes sessions",
        async (event) => {
          event.currentTarget.disabled = true;
          const result = await sessionApi("/session/fermer-tout");
          if (handled(result)) return;
          if (result.status !== 200) {
            closeSheet();
            return say(UNVERIFIABLE);
          }
          gate("Toutes vos sessions sont fermées. Les membres n’ont rien vu.");
        },
        "rouge plein"
      ),
      button("Rester connecté", closeSheet, "plein")
    )
  );
}

function lostPhone() {
  const step = (strong, rest, detail) => h("li", {}, h("strong", {}, strong), rest, h("span", { class: "acier" }, detail));
  openSheet(
    "iPhone perdu ou volé",
    h(
      "ol",
      { class: "etapes" },
      step("Avec le téléphone d’un proche, ouvrez icloud.com/find.", "", "Passez l’iPhone en mode Perdu. Apple ne demande pas de code, mais il faut votre mot de passe Apple, de mémoire."),
      step("Sortez votre fiche rouge", ", la feuille imprimée rangée avec vos papiers.", "Ouvrez son adresse et touchez « Tout fermer ». Elle ne sait faire que cela."),
      step("Vous pouvez souffler.", "", "L’app continue. Jusqu’à votre retour, tout contenu signalé se masque dès le premier signalement. Vous ne pourrez rien traiter d’ici là."),
      step("Au retour, avec la clé de sécurité et votre Mac :", "", "retirez l’iPhone de vos comptes, rallumez le site, traitez les signalements, relisez le journal.")
    ),
    h("p", { class: "petit acier" }, "Il n’y a aucun bouton « code oublié » : un voleur s’en servirait le premier.")
  );
}

function absence() {
  if (state.session?.readOnly) return say("Lecture seule : rien ne se modifie.");
  const { active } = state.journal.absence;
  const { input: code, field } = codeField();
  const dayAfter = (days) => KEY.format(new Date(Date.now() + days * 86_400_000));
  const until = h("input", { class: "champ", id: "retour", type: "date", min: dayAfter(1), max: dayAfter(61), value: dayAfter(7) });
  openSheet(
    active ? "Éteindre le mode absence ?" : "Mode absence",
    bullets(
      active
        ? ["Un contenu signalé se masque de nouveau quand trois personnes le signalent."]
        : ["Tout contenu signalé est masqué dès le premier signalement.", "Les alertes vous parviennent toujours.", "La promesse de 24 heures continue de courir. En attendant votre examen, plus personne ne voit le contenu.", "Un message ou un profil signalé ne se masque pas : lui seul attend votre retour."]
    ),
    form({
      fields: [active ? null : h("div", {}, h("label", { class: "lab", for: "retour" }, "Jour de votre retour"), until), field, h("p", { class: "petit acier" }, "Ce geste touche tout le monde : un code à chaque fois.")],
      ready: () => /^\d{6}$/.test(code.value) && (active || (until.value !== "" && until.checkValidity())),
      label: active ? "Éteindre" : "Allumer",
      send: async () => {
        const result = await sessionApi("/absence", { until: active ? null : until.value, code: code.value });
        if (handled(result)) return "";
        if (result.status !== 200) {
          code.value = "";
          code.focus();
          return codeError(result, "Code refusé. Rien n’a été fait.");
        }
        closeSheet();
        say(active ? "Mode absence éteint" : `Allumé jusqu’au ${dayText(until.value)}`);
        await openJournal();
        return "";
      },
    })
  );
}

// ---- L'installation des codes (deux heures au plus, site fermé) ----

function enrollScreen() {
  const { enroll, status } = state;
  const body = [];
  if (!enroll) {
    const password = h("input", { class: "champ", id: "motdepasse", type: "password", autocomplete: "current-password" });
    const { input: code, field } = codeField("Code à 6 chiffres", "Laissez vide la toute première fois, quand aucune application n’est encore installée.");
    body.push(
      h("p", {}, `Cette page est ouverte jusqu’à ${hour(status.until)}. Le site, lui, est fermé pendant ce temps.`),
      form({
        fields: [h("div", {}, h("label", { class: "lab", for: "motdepasse" }, "Mot de passe du compte d’administration"), password), field],
        ready: () => password.value.length > 0 && (code.value === "" || /^\d{6}$/.test(code.value)),
        label: "Commencer",
        send: async () => {
          const result = await api("/installation/ouvrir", { password: password.value, ...(code.value ? { code: code.value } : {}) });
          if (handled(result)) return "";
          if (result.status !== 200) return codeError(result, "Connexion refusée.");
          password.value = "";
          state.token = result.body.token;
          state.enroll = { ...result.body, prepared: null };
          draw(true);
          return "";
        },
      })
    );
  } else {
    if (!enroll.registered) body.push(h("div", { class: "bloc" }, h("div", { class: "dedans" }, h("p", { class: "bronze" }, h("strong", {}, "Ce compte n’est pas dans la table admins.")), h("p", { class: "petit" }, "Ajoutez-le dans Supabase (guide, étape 14), puis recommencez ici."))));
    body.push(h("div", { class: "bloc" }, h("div", { class: "dedans" }, ...enrollApps(enroll))));
    if (enroll.factors.length > 0 && enroll.passwordMark) {
      body.push(
        h(
          "div",
          { class: "bloc" },
          h(
            "div",
            { class: "dedans" },
            h("h2", {}, "À recopier chez Render"),
            h("p", { class: "petit acier" }, "Deux réglages. Ce ne sont pas des secrets."),
            copyable("ADMIN_FACTOR_IDS", enroll.factors.map((factor) => factor.id).join(",")),
            copyable("ADMIN_PASSWORD_MARK", enroll.passwordMark),
            h("p", { class: "petit" }, "Ensuite, chez Render : videz ADMIN_ENROLL_UNTIL et mettez ADMIN_SITE_ENABLED sur true.")
          )
        ),
        h("div", { class: "bloc" }, row("Changer le mot de passe", "16 caractères au moins. Une phrase est plus sûre qu’un mot compliqué.", "", { onclick: changePassword }))
      );
    }
  }
  return h("div", { class: "cadre" }, h("div", { class: "page" }, h("div", { class: "pile etroit" }, header("Installation des codes"), ...body)));
}

function enrollApps(enroll) {
  const list = enroll.factors.map((factor) =>
    h(
      "div",
      {},
      h("p", {}, `Installée le ${dayText(KEY.format(new Date(factor.addedAt)))} à ${hour(factor.addedAt)}`),
      enroll.factors.length > 1 ? h("button", { type: "button", class: "lien", onclick: () => removeApp(factor) }, "Retirer celle-ci") : null
    )
  );
  if (!enroll.prepared) {
    return [
      h("h2", {}, "Vos applications de codes"),
      ...(list.length > 0 ? list : [h("p", { class: "petit acier" }, "Aucune pour l’instant.")]),
      button(list.length > 0 ? "En ajouter une autre" : "Préparer une application de codes", prepareApp, list.length > 0 ? "plein" : "fort plein"),
    ];
  }
  const { input: code, field } = codeField("Le code que l’application affiche", "Six chiffres, qui changent toutes les 30 secondes.");
  return [
    h("h2", {}, "Ajouter une application de codes"),
    h("p", { class: "petit" }, h("strong", {}, "1. Sur votre iPhone. "), "Touchez ce bouton, puis choisissez l’application qui gardera les codes."),
    h("a", { class: "b fort plein", href: enroll.prepared.uri }, "Ajouter à mon application"),
    h("p", { class: "petit" }, h("strong", {}, "2. La seconde copie. "), "Écrivez ces lettres à la main, sur la feuille rangée avec votre clé de sécurité. Elles ne s’affichent qu’une fois. Ni photo, ni capture d’écran."),
    h("p", { class: "recopier" }, enroll.prepared.secret.match(/.{1,4}/g).join(" ")),
    form({
      fields: [h("p", { class: "petit" }, h("strong", {}, "3. La preuve que tout marche.")), field],
      ready: () => /^\d{6}$/.test(code.value),
      label: "Confirmer",
      kind: "",
      send: async () => {
        const result = await api("/installation/confirmer", { factorId: enroll.prepared.factorId, code: code.value });
        if (handled(result)) return "";
        code.value = "";
        if (result.status !== 200) return codeError(result, "Code refusé.");
        enrolled(result.body, "Application de codes installée");
        return "";
      },
    }),
  ];
}

function enrolled(values, message) {
  state.enroll = { ...values, prepared: null };
  closeSheet();
  draw(true);
  say(message);
}

async function prepareApp(event) {
  event.currentTarget.disabled = true;
  const result = await api("/installation/preparer");
  if (handled(result)) return;
  if (result.status === 200) state.enroll = { ...state.enroll, prepared: result.body };
  else say(result.body.error === "enroll_refused" ? "Supabase refuse une nouvelle application de codes." : UNVERIFIABLE);
  draw(true);
}

function removeApp(factor) {
  openSheet(
    "Retirer cette application de codes ?",
    bullets(["Les codes de cet appareil n’ouvriront plus le site.", "Gardez toujours celle dont vous venez de vous servir."]),
    h(
      "div",
      {},
      button(
        "Retirer",
        async () => {
          const result = await api("/installation/retirer", { factorId: factor.id });
          if (handled(result)) return;
          if (result.status === 200) return enrolled(result.body, "Application retirée");
          closeSheet();
          say(UNVERIFIABLE);
        },
        "rouge plein"
      ),
      button("Annuler", closeSheet, "plein")
    )
  );
}

function changePassword() {
  const password = h("input", { class: "champ", id: "nouveau", type: "password", autocomplete: "new-password", minlength: "16" });
  const again = h("input", { class: "champ", id: "encore", type: "password", autocomplete: "new-password" });
  openSheet(
    "Changer le mot de passe",
    form({
      fields: [h("div", {}, h("label", { class: "lab", for: "nouveau" }, "Nouveau mot de passe"), password, h("p", { class: "aide" }, "16 caractères au moins.")), h("div", {}, h("label", { class: "lab", for: "encore" }, "Encore une fois"), again)],
      ready: () => password.value.length >= 16 && password.value === again.value,
      label: "Changer",
      send: async () => {
        const result = await api("/installation/mot-de-passe", { password: password.value });
        if (handled(result)) return "";
        if (result.status !== 200) return result.body.error === "password_refused" ? "Supabase refuse ce mot de passe. Choisissez-en un autre." : UNVERIFIABLE;
        enrolled(result.body, "Mot de passe changé : recopiez la nouvelle valeur");
        return "";
      },
    })
  );
}

function copyable(name, value) {
  return h(
    "div",
    {},
    h("p", { class: "lab" }, name),
    h("p", { class: "recopier" }, value),
    h(
      "button",
      {
        type: "button",
        class: "lien",
        onclick: () => navigator.clipboard.writeText(value).then(() => say("Copié"), () => say("Touchez la valeur, puis « Copier »")),
      },
      "Copier"
    )
  );
}

// ---- Aller et venir ----

/** Le premier écran : ce que montre la porte seule, puis les détails si une session est ouverte. */
async function refresh() {
  const result = await api("/etat");
  if (handled(result)) return;
  if (result.status !== 200) return void gate(UNVERIFIABLE);
  const status = result.body;
  state.status = status;
  state.brand = status.brand ?? state.brand;
  if (status.mode === "settings") return void gate("Il manque des réglages chez Render, ou ils sont mal recopiés :", status.missing.join(", "));
  if (status.mode === "not_ready") return void gate("Pas encore en service.", "La base de données n’a pas encore la migration 0070.");
  if (status.mode === "database_down") return void gate("La base de données ne répond pas.", "Le serveur, lui, répond. Le plus souvent, elle revient seule en quelques minutes. Rien ne s’ouvre d’ici là.");
  if (status.mode === "stopped") return void gate(STOPPED, STOPPED_TEXT);
  if (status.mode === "locked") return void gate(LOCKED, `Tout rouvre à ${hour(status.until)}. Votre fiche rouge marche toujours.`);
  if (status.mode === "enroll") state.screen = "enroll";
  else if (!["today", "retours", "retour", "data", "security"].includes(state.screen)) state.screen = "today";
  draw();
}

async function go(screen) {
  if (state.downSince && screen !== "today") return say("Le serveur ne répond pas : rien d’autre ne s’ouvre");
  if (screen !== "today" && !state.session) return login(screen);
  // Toucher « Données » une seconde fois ramène à son accueil.
  if (screen === "data" && state.screen === "data") state.data.stack = [];
  state.screen = screen;
  draw(true);
  if (screen === "data") return openHome();
  if (screen === "security") return openJournal();
  if (screen === "retours") return openBox();
  if (state.downSince || !state.session) return state.status || state.downSince ? undefined : refresh();
  const result = await sessionApi("/aujourdhui");
  if (handled(result)) return;
  if (result.status !== 200) return say(UNVERIFIABLE);
  state.today = result.body;
  draw();
}

let shown = "";
function draw(focusTitle = false) {
  app.replaceChildren(...[screens[state.screen]()].flat());
  const place = state.screen === "data" ? `data ${state.data.stack.length} ${JSON.stringify(top()?.target ?? top()?.list ?? "")}` : state.screen;
  if (focusTitle && place !== shown) {
    window.scrollTo(0, 0);
    (app.querySelector(".detail:not(.seul-ordi) h1") ?? app.querySelector("h1"))?.focus({ preventScroll: true });
  }
  shown = place;
}

let sayTimer = 0;
function say(text) {
  clearTimeout(sayTimer);
  notice.replaceChildren(h("div", { class: "capsule" }, fr(text)));
  sayTimer = setTimeout(() => notice.replaceChildren(), 5_000);
}

// Le compte à rebours, et la fin de session sans rien demander au serveur (une
// demande automatique compterait comme une activité).
setInterval(() => {
  if (!state.session) return;
  const left = minutesLeft();
  if (left <= 0) {
    endSession();
    closeSheet();
    state.screen = "today";
    draw(true);
    say("Votre session s’est fermée.");
    return;
  }
  for (const element of document.querySelectorAll("[data-left]")) element.textContent = `${left}${NBSP}min`;
}, 5_000);

// Serveur muet : un essai par minute, sans la session.
setInterval(() => {
  if (state.downSince && document.visibilityState === "visible") void refresh();
}, RETRY_MS);

void refresh();
