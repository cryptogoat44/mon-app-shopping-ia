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
  /** loading, gate, today, security, enroll */
  screen: "loading",
  gateNotice: "",
  gateText: "",
  status: null,
  today: null,
  journal: null,
  filter: null,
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
  lock: ["M8 10.500h8a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z", "M8 10.500V8a4 4 0 0 1 8 0v2.500"],
  right: ["m9 5.500 6.500 6.500L9 18.500"],
  cross: ["m6 6 12 12M18 6 6 18"],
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

function row(title, detail, value, { late = false, soft = false, onclick = null } = {}) {
  const inside = [
    h("div", {}, h("span", { class: soft ? "t doux" : "t" }, title), detail ? h("span", { class: "d" }, detail) : null),
    value ? h("span", { class: `v ${late ? "bronze" : "acier"}` }, value) : null,
  ];
  return onclick ? h("button", { type: "button", class: "ligne", onclick }, ...inside, h("span", { class: "fl" }, icon("right", true))) : h("div", { class: "ligne" }, ...inside);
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
  Object.assign(state, { token: "", session: null, today: null, journal: null, filter: null, enroll: null });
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
    const main = h("div", {}, heading("Ce qui vous attend"), h("div", { class: "bloc" }, ...waiting(status, today)), heading("Le service"), h("div", { class: "bloc" }, service(status, today)));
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
        { class: "seg", role: "group", "aria-label": "Lignes affichées" },
        [
          [null, "Tout"],
          ["g", "Gestes"],
          ["c", "Connexions"],
        ].map(([kind, label]) => h("button", { type: "button", "aria-pressed": String(state.filter === kind), onclick: () => openJournal(kind) }, label))
      ),
      h("div", { class: "bloc" }, ...journalLines(journal.lines), journal.more ? h("div", { class: "suite" }, button("Voir la suite", moreJournal, "plein")) : null),
      h("p", { class: "petit acier sous" }, "Le site ne peut ni modifier ni effacer ces lignes. Elles partent seules après 12 mois.")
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
    ["today", "Aujourd’hui", "day"],
    ["security", "Sécurité", "lock"],
  ];
  const buttons = () => entries.map(([screen, label, name]) => h("button", { type: "button", "aria-current": state.screen === screen ? "page" : null, onclick: () => go(screen) }, icon(name), h("span", {}, label)));
  return [
    h(
      "div",
      { class: "cadre dedans-session" },
      h(
        "nav",
        { class: `rail ${dead}`, "aria-label": "Écrans" },
        h("div", { class: "marque" }, letter(), h("span", {}, "Administration")),
        ...buttons(),
        h("div", { class: "fin acier" }, state.session ? h("span", {}, "Session ouverte, ", h("span", { "data-left": "" }, `${minutesLeft()}${NBSP}min`)) : "Session fermée")
      ),
      h("div", { class: "page" }, ...content)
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
    rows.push(row(`${plural(removals, "demande", "demandes")} de retrait d’image`, today ? "Une réponse est due en 48 heures." : "", removalLeft < 0 ? `en retard de ${-removalLeft}${NBSP}h` : `reste ${removalLeft}${NBSP}h`, { late: true }));
  }
  const reports = today ? today.reports.count : numbers.reports;
  const left = today ? today.reports.hoursLeft : numbers.reportHoursLeft;
  if (reports > 0 && left !== null) {
    const late = left < 0;
    const age = 24 - left;
    const detail = today ? `${reports > 1 ? "Le plus ancien attend" : "Il attend"} depuis ${age < 48 ? plural(age, "heure", "heures") : plural(Math.floor(age / 24), "jour", "jours")}. Vous promettez 24 heures. À traiter dans l’app, écran Modération.` : "";
    rows.push(row(plural(reports, "signalement", "signalements"), detail, late ? `en retard de ${-left}${NBSP}h` : `reste ${left}${NBSP}h`, { late: true }));
  } else rows.push(row("Aucun signalement", "", "", { soft: true }));
  rows.push(row("Demandes de données", "", "Pas encore en service", { soft: true }));
  rows.push(row("Messages sans réponse", "", "Pas encore en service", { soft: true }));
  const closes = today ? today.search.closesInDays : numbers.searchClosesInDays;
  const detail = today ? `${plural(today.search.used, "appel payé", "appels payés")} sur ${today.search.cap.toLocaleString("fr-FR")}, à raison de ${today.search.perDay.toLocaleString("fr-FR")} par jour. Le compteur repart le ${dayText(today.search.renewsOn)}.` : "";
  if (closes === null) rows.push(row("La recherche tient ce mois-ci", detail, "", { soft: !today }));
  else if (closes === 0) rows.push(row(status.search === "monthly_cap" ? "La recherche est fermée" : "La recherche ferme aujourd’hui", detail, "plafond du mois", { late: true }));
  else rows.push(row(today ? `La recherche fermera vers le ${dayText(today.search.closesOn)}` : "La recherche fermera", detail, `dans ${plural(closes, "jour", "jours")}`, { late: true }));
  return rows;
}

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
  return row(title, detail, "", {});
}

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
      )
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
const ACTIONS = { connexion: "Connexion", installation: "Installation", mode_absence: "Mode absence" };

/** Une ligne : [titre, détail, à remarquer]. */
function journalText(line) {
  const where = line.device || line.country ? `${places(line.device, line.country)}.` : "";
  const code = line.codeAsked ? "Code demandé : oui." : "";
  const failed = line.outcome === "failed" ? `N’a pas abouti${line.about ? `, voir n° ${line.about}` : ""}.` : "";
  const detail = (...parts) => parts.filter(Boolean).join(" ");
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
  const stops = [...sheet.querySelectorAll("button:not([disabled]),input:not([tabindex='-1']),a[href]")];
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
  else if (!["today", "security"].includes(state.screen)) state.screen = "today";
  draw();
}

async function go(screen) {
  if (state.downSince && screen !== "today") return say("Le serveur ne répond pas : rien d’autre ne s’ouvre");
  if (screen === "security" && !state.session) return login("security");
  state.screen = screen;
  draw(true);
  if (screen === "security") return openJournal();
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
  if (focusTitle && state.screen !== shown) {
    window.scrollTo(0, 0);
    app.querySelector("h1")?.focus({ preventScroll: true });
  }
  shown = state.screen;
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
