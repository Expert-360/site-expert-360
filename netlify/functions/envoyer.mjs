// Audit Google Ads : envoi du rapport par courriel.
// POST /api/envoyer  { courriel, site, bot }  →  { ok: true }
// Le contenu du courriel vient de l'analyse gardée en mémoire (30 jours), jamais du navigateur :
// la fonction ne peut donc pas servir à envoyer un message libre à n'importe qui.
import nodemailer from "nodemailer";
import { createHash } from "node:crypto";
import { lire, cleDomaine } from "../lib/cache.mjs";
import { verifierCourriel } from "../lib/courriel.mjs";
import { construireCourriel, lienRapport } from "../lib/rapportCourriel.mjs";

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const hash = (v) => createHash("sha256").update(String(v)).digest("hex").slice(0, 20);

const EXPEDITEUR = process.env.COURRIEL_EXPEDITEUR || "Expert 360 <rapport@expert-360.ca>";
const NOTIFIER = process.env.COURRIEL_NOTIFICATION || "l.lamri@expert-360.ca";
const MAX_PAR_IP_HEURE = 5;
const MAX_PAR_DESTINATAIRE_JOUR = 3;

async function magasin(nom) {
  try { const { getStore } = await import("@netlify/blobs"); return getStore(nom); } catch (e) { console.error("envoyer:blobs", String(e && e.message || e)); return null; }
}

// Compteur simple par fenêtre de temps. Si la mémoire n'est pas disponible, on laisse passer (le confort ne bloque pas le visiteur).
async function sousLaLimite(s, cle, max) {
  if (!s) return true;
  try {
    const v = await s.get(cle, { type: "json" });
    const n = v && typeof v.n === "number" ? v.n : 0;
    if (n >= max) return false;
    await s.setJSON(cle, { n: n + 1 });
    return true;
  } catch (e) { console.error("envoyer:limite", String(e && e.message || e)); return true; }
}

export default async (req, context) => {
  if (req.method !== "POST") return json({ error: "Méthode non permise." }, 405);
  const origine = req.headers.get("origin") || req.headers.get("referer") || "";
  if (origine && !/^https:\/\/([a-z0-9-]+\.)*(expert-360\.ca|netlify\.app)(\/|$)/i.test(origine)) return json({ error: "Origine refusée." }, 403);
  if (!process.env.BREVO_SMTP_LOGIN || !process.env.BREVO_SMTP_KEY) return json({ error: "L'envoi par courriel est temporairement indisponible." }, 503);

  let body;
  try { body = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
  // Champ piège invisible : un robot le remplit, un humain non. On répond « ok » sans rien envoyer.
  if (body.bot) return json({ ok: true });

  const host = String(body.site || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return json({ error: "Site invalide." }, 400);

  const v = await verifierCourriel(body.courriel);
  if (!v.ok) return json({ error: v.message, raison: v.raison }, 400);

  const memo = await lire(cleDomaine("analyse", host));
  if (!memo || !memo.donnees || !memo.donnees.apercu) return json({ error: "Ce rapport n'est plus en mémoire. Relancez l'analyse du site, puis réessayez." }, 404);
  const memoRedac = await lire(cleDomaine("redac", host));

  const limites = await magasin("limites");
  const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "inconnue";
  const heure = Math.floor(Date.now() / 3600000), jour = Math.floor(Date.now() / 86400000);
  if (!(await sousLaLimite(limites, "ip:" + hash(ip) + ":" + heure, MAX_PAR_IP_HEURE)) ||
      !(await sousLaLimite(limites, "dest:" + hash(v.courriel) + ":" + jour, MAX_PAR_DESTINATAIRE_JOUR))) {
    return json({ error: "Trop de demandes. Réessayez plus tard, ou vérifiez vos courriels indésirables." }, 429);
  }

  const { sujet, html, texte } = construireCourriel({ host, donnees: memo.donnees, redac: memoRedac && memoRedac.donnees });
  const transport = nodemailer.createTransport({
    host: "smtp-relay.brevo.com", port: 587, secure: false, requireTLS: true,
    auth: { user: process.env.BREVO_SMTP_LOGIN, pass: process.env.BREVO_SMTP_KEY },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
  });
  try {
    await transport.sendMail({ from: EXPEDITEUR, to: v.courriel, replyTo: NOTIFIER, subject: sujet, html, text: texte });
  } catch (e) {
    console.error("envoyer:smtp", String(e && e.code || ""), String(e && e.message || e).slice(0, 200));
    return json({ error: "L'envoi n'a pas fonctionné. Réessayez dans un instant." }, 502);
  }

  // Le visiteur a demandé le rapport : on garde la trace et on prévient Lyes (au mieux, sans jamais faire échouer la réponse).
  const metier = (memo.donnees.metier || []).slice(0, 6).join(", ");
  try {
    const leads = await magasin("leads");
    if (leads) await leads.setJSON(Date.now() + "-" + hash(v.courriel).slice(0, 8), { courriel: v.courriel, site: host, metier, t: Date.now() });
  } catch (e) { console.error("envoyer:lead", String(e && e.message || e)); }
  try {
    await transport.sendMail({
      from: EXPEDITEUR, to: NOTIFIER, subject: "Nouveau rapport demandé : " + host,
      text: "Quelqu'un a demandé son rapport Google Ads.\n\nCourriel : " + v.courriel + "\nSite analysé : " + host + "\nMétier : " + (metier || "—") + "\nRapport : " + lienRapport(host) + "\n",
    });
  } catch (e) { console.error("envoyer:notification", String(e && e.message || e).slice(0, 200)); }

  return json({ ok: true });
};

export const config = { path: "/api/envoyer" };
