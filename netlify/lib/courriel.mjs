// Vérification d'une adresse courriel : format, fautes de frappe courantes, adresses jetables,
// puis le domaine doit pouvoir recevoir du courrier (enregistrement MX).
// Seul l'envoi réel prouve qu'une boîte existe ; ces contrôles écartent la grande majorité des fausses adresses.
import { promises as dns } from "node:dns";

const FORMAT = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

// Fautes de frappe fréquentes → bon domaine.
const FAUTES = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com", "gmaill.com": "gmail.com", "gmail.ca": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmal.com": "hotmail.com", "hotmail.co": "hotmail.com", "hotmail.con": "hotmail.com", "hotmaill.com": "hotmail.com",
  "outlok.com": "outlook.com", "outllok.com": "outlook.com", "outlook.co": "outlook.com", "outlook.con": "outlook.com",
  "yahooo.com": "yahoo.com", "yaho.com": "yahoo.com", "yahoo.co": "yahoo.com", "yahoo.con": "yahoo.com",
  "videotron.cq": "videotron.ca",
};

// Adresses jetables ou fictives (liste courte des plus courantes).
const JETABLES = new Set([
  "mailinator.com", "yopmail.com", "yopmail.fr", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "10minutemail.com", "10minutemail.net",
  "tempmail.com", "temp-mail.org", "tempmail.net", "trashmail.com", "trashmail.net", "getnada.com", "dispostable.com", "maildrop.cc", "throwawaymail.com",
  "fakeinbox.com", "mohmal.com", "emailondeck.com", "spamgourmet.com", "tempail.com", "mintemail.com", "moakt.com", "burnermail.io", "mailnesia.com",
  "discard.email", "tmpmail.org", "tmpmail.net", "mytemp.email", "emailfake.com", "fakemail.net", "mail.tm", "inboxkitten.com", "33mail.com",
  "example.com", "example.org", "example.net", "test.com", "domain.com",
]);

export const MESSAGES = {
  vide: "Entrez votre adresse courriel.",
  format: "Cette adresse courriel ne semble pas valide. Vérifiez-la et réessayez.",
  jetable: "Les adresses temporaires ne sont pas acceptées. Entrez votre vraie adresse.",
  domaine: "Ce domaine ne semble pas recevoir de courriels. Vérifiez l'adresse.",
};

// Un échec réseau ou un délai DNS ne doit jamais bloquer un vrai visiteur : on n'écarte que sur une réponse claire.
const avecDelai = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("delai"), { code: "ETIMEOUT" })), ms))]);
const REPONSES_CLAIRES = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN"]);

// Garde-fou : si même un domaine connu ne se résout pas, c'est le résolveur DNS qui est en panne, pas l'adresse du visiteur.
async function resolveurFonctionne() {
  try { const mx = await avecDelai(dns.resolveMx("gmail.com"), 3000); return Array.isArray(mx) && mx.length > 0; } catch { return false; }
}

async function domaineRecoitCourrier(domaine) {
  if (await domaineRecoitCourrierBrut(domaine)) return true;
  return !(await resolveurFonctionne());
}

async function domaineRecoitCourrierBrut(domaine) {
  try {
    const mx = await avecDelai(dns.resolveMx(domaine), 3000);
    if (Array.isArray(mx) && mx.length) {
      // MX « nul » (RFC 7505) : le domaine déclare ne jamais recevoir de courriel.
      return mx.some((m) => m.exchange && m.exchange !== ".");
    }
    return false;
  } catch (e) {
    if (e && REPONSES_CLAIRES.has(e.code)) {
      // Sans MX, une adresse A/AAAA reçoit le courrier (règle SMTP par défaut).
      try { const a = await avecDelai(dns.resolve4(domaine), 3000); return Array.isArray(a) && a.length > 0; }
      catch (e2) { return !(e2 && REPONSES_CLAIRES.has(e2.code)); }
    }
    return true;
  }
}

// Renvoie { ok: true, courriel } ou { ok: false, raison, message }.
export async function verifierCourriel(brut, { verifierDomaine = true } = {}) {
  const courriel = String(brut || "").trim().toLowerCase();
  if (!courriel) return { ok: false, raison: "vide", message: MESSAGES.vide };
  if (courriel.length > 254 || courriel.includes("..") || !FORMAT.test(courriel)) return { ok: false, raison: "format", message: MESSAGES.format };
  const domaine = courriel.split("@")[1];
  if (FAUTES[domaine]) return { ok: false, raison: "faute", message: "Vouliez-vous dire " + courriel.split("@")[0] + "@" + FAUTES[domaine] + " ?" };
  if (JETABLES.has(domaine) || /(^|\.)(example|invalid|test|localhost)$/.test(domaine)) return { ok: false, raison: "jetable", message: MESSAGES.jetable };
  if (verifierDomaine && !(await domaineRecoitCourrier(domaine))) return { ok: false, raison: "domaine", message: MESSAGES.domaine };
  return { ok: true, courriel };
}
