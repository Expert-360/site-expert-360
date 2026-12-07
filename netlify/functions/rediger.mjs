// Audit Google Ads — étape 3 : rédiger « Ce que je remarque » avec Claude.
// POST /api/rediger  { profil, chiffres }  →  { observations, negatifs }
// Le budget et les concurrents ne sont plus fournis : ils sont réservés à l'appel avec Expert 360.
import { profilValide, redigerAudit, iaDisponible } from "../lib/ia.mjs";
import { createHash } from "node:crypto";
import { lire, ecrire, cleDomaine } from "../lib/cache.mjs";

const MOIS = { janv: "janvier", févr: "février", avr: "avril", juil: "juillet", sept: "septembre", oct: "octobre", nov: "novembre", déc: "décembre" };
const moisLong = (m) => { const k = String(m || "").replace(/\.$/, "").slice(0, 10); return MOIS[k] || k; };
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Méthode non permise." }, 405);
  const origine = req.headers.get("origin") || req.headers.get("referer") || "";
  if (origine && !/^https:\/\/([a-z0-9-]+\.)*(expert-360\.ca|netlify\.app)(\/|$)/i.test(origine)) return json({ error: "Origine refusée." }, 403);
  if (!iaDisponible()) return json({ error: "ia-indisponible" }, 503);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
  const profil = profilValide(body.profil);
  const c = body.chiffres || {};
  if (!profil || typeof c !== "object") return json({ error: "Requête invalide." }, 400);
  // On ne transmet à Claude que des chiffres bornés, venus de l'analyse Google.
  const n = (v) => Math.max(0, Math.min(1e7, Number(v) || 0));
  const t = (v, m = 80) => String(v || "").slice(0, m);
  const donnees = {
    profil: { entreprise: profil.entreprise, metier: profil.metier, secteur: profil.secteur, clientele: profil.clientele, zone: profil.zone, atouts: profil.atouts, services: profil.services.map((s) => s.nom) },
    deja_en_place: profil.deja,
    marche: {
      recherchesAchatParMois: (Array.isArray(c.campagnes) ? c.campagnes : []).slice(0, 10).reduce((t, k) => t + n(k.volume), 0),
      cpcMoyen: n(c.cpcMoyen),
      concurrence: t(c.concurrence, 20),
      campagnes: (Array.isArray(c.campagnes) ? c.campagnes : []).slice(0, 10).map((k) => ({ campagne: t(k.nom), langue: k.langue === "en" ? "anglais" : "français", recherchesAchat: n(k.volume) })),
      recherchesPrincipales: (Array.isArray(c.motsCles) ? c.motsCles : []).slice(0, 15).map((k) => ({ mot: t(k.mot), volume: n(k.volume), cpcBas: n(k.cpcBas), cpcHaut: n(k.cpcHaut), concurrence: t(k.concurrence, 12) })),
      recherchesEcartees: (Array.isArray(c.ecartes) ? c.ecartes : []).slice(0, 6).map((k) => ({ mot: t(k.mot), volume: n(k.volume) })),
      moisFort: moisLong(c.moisFort), moisFaible: moisLong(c.moisFaible),
      regions: (Array.isArray(c.regions) ? c.regions : []).slice(0, 6).map((r) => ({ ville: t(r.ville, 40), recherches: n(r.recherches) })),
      recherchesSurLaMarque: n(c.marque),
    },
  };
  // Mêmes recommandations pour un même domaine pendant 30 jours (la rédaction doit rester comparable d'une visite à l'autre).
  const host = String(body.site || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const sig = createHash("sha256").update(JSON.stringify(donnees)).digest("hex").slice(0, 16);
  const cle = /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) ? cleDomaine("redac", host) : null;
  if (cle && body.fresh !== true) {
    const memo = await lire(cle);
    // La rédaction en mémoire n'est reprise que si elle a été écrite à partir des MÊMES chiffres (signature) :
    // sinon l'analyse a changé depuis, et d'anciens chiffres se retrouveraient dans le rapport.
    if (memo && memo.donnees && memo.donnees.observations && memo.donnees.sig === sig) return json({ observations: memo.donnees.observations, negatifs: memo.donnees.negatifs || [], cache: memo.t });
  }
  try {
    const rep = await redigerAudit({ donnees, timeoutMs: 22000 });
    // Un mot négatif ne doit jamais figurer dans les recherches du rapport (recherches principales ou groupes d'annonces).
    const mots = new Set(donnees.marche.recherchesPrincipales.flatMap((k) => k.mot.toLowerCase().split(/[^a-zà-ÿ0-9]+/)).concat((Array.isArray(c.campagnes) ? c.campagnes : []).flatMap((k) => t(k.nom).toLowerCase().split(/[^a-zà-ÿ0-9]+/))));
    rep.negatifs = (rep.negatifs || []).filter((x) => !String(x).toLowerCase().split(/[^a-zà-ÿ0-9]+/).filter(Boolean).some((w) => mots.has(w)));
    if (cle && rep.observations.length) await ecrire(cle, { ...rep, sig });
    return json(rep);
  } catch (e) {
    console.error("rediger", String(e.message || e));
    return json({ error: "rediger-echec", raison: String(e.name === "AbortError" ? "delai" : (e.message || e)).slice(0, 160) }, 502);
  }
};

export const config = { path: "/api/rediger" };
