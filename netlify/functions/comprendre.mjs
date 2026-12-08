// Audit Google Ads — étape 1 : comprendre le métier du site avec Claude.
// POST /api/comprendre  { "url": "exemple.ca" }  →  { profil }
import { lirePage, liensServices, lienAnglais, parseSite } from "../lib/lecture.mjs";
import { comprendreSite, texteDePage, iaDisponible } from "../lib/ia.mjs";
import { lire, ecrire, cleDomaine } from "../lib/cache.mjs";

const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const CHEMINS = ["/services", "/nos-services", "/expertise", "/expertises", "/solutions"];

export default async (req) => {
  if (req.method !== "POST") return json({ error: "Méthode non permise." }, 405);
  const origine = req.headers.get("origin") || req.headers.get("referer") || "";
  if (origine && !/^https:\/\/([a-z0-9-]+\.)*(expert-360\.ca|netlify\.app)(\/|$)/i.test(origine)) return json({ error: "Origine refusée." }, 403);
  if (!iaDisponible()) return json({ error: "ia-indisponible" }, 503);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
  const u = parseSite(body.url);
  if (!u) return json({ error: "Adresse de site invalide. Exemple : votresite.ca" }, 400);
  const site = { host: u.hostname.replace(/^www\./, ""), url: u.origin + "/" };

  const t0 = Date.now();
  // Diagnostic (lecture seule d'une page d'accueil publique) : statut et cause réseau selon l'identité du lecteur.
  if (body.diag === true) {
    const uas = { actuel: "Mozilla/5.0 (compatible; Expert360-Audit/1.0; +https://expert-360.ca/opportunity-google-ads)", navigateur: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", aucun: "" };
    const sortie = {};
    for (const [n, ua] of Object.entries(uas)) for (const h of [site.host, "www." + site.host]) {
      const k = n + "|" + h;
      try {
        const r = await fetch("https://" + h + "/", { redirect: "manual", signal: AbortSignal.timeout(5000), headers: ua ? { "User-Agent": ua, Accept: "text/html" } : {} });
        sortie[k] = { s: r.status, loc: r.headers.get("location") || undefined, srv: r.headers.get("server") || undefined };
      } catch (e) { sortie[k] = { e: String(e.message || e), cause: String((e.cause && (e.cause.code || e.cause.message)) || "") }; }
    }
    return json(sortie);
  }
  // Un même domaine garde le même profil pendant 30 jours : version FR, version EN ou sous-page, même résultat.
  const cle = cleDomaine("profil", site.host);
  if (body.fresh !== true) {
    const memo = await lire(cle);
    if (memo && memo.donnees && memo.donnees.profil) return json({ ...memo.donnees, cache: memo.t, ms: Date.now() - t0 });
  }
  try {
    const accueil = await lirePage(new URL(site.url), 4000);
    const memeSite = (h) => { try { return new URL(h).hostname.replace(/^www\./, "") === accueil.final.hostname.replace(/^www\./, ""); } catch { return false; } };
    let liens = liensServices(accueil.html, accueil.final);
    if (!liens.length) liens = CHEMINS.map((c) => accueil.final.origin + c);
    // Pages de services liées depuis l'accueil (sous-pages d'un menu « Services » incluses).
    const sous = [...accueil.html.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => { try { return new URL(m[1], accueil.final).href; } catch { return null; } })
      .filter((h) => h && memeSite(h) && /(services?|expertises?|solutions?|prestations|nos-services|formations?)\/[^/]+/i.test(h));
    const lire1 = (h, n = 2500) => { const v = parseSite(h); return v ? lirePage(v, n).then((r) => ({ url: h, html: r.html, final: r.final })).catch(() => null) : null; };
    const premieres = (await Promise.all([...new Set([...liens, ...sous])].slice(0, 6).map((h) => lire1(h)))).filter(Boolean);
    // Pages de détail : liens d'une page « Services » vers chaque service (ex. /services/branding/), lues une à une.
    const dejaLues = new Set(premieres.map((p) => p.url));
    const details = [...new Set(premieres.flatMap((p) => [...p.html.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => { try { return new URL(m[1], p.final || accueil.final).href; } catch { return null; } })))]
      .filter((h) => h && memeSite(h) && !dejaLues.has(h) && /(services?|expertises?|solutions?|prestations|nos-services|conception|formations?)\/[^/]+/i.test(h) && !/\.(jpg|png|pdf|svg|webp)(\?|$)/i.test(h)).slice(0, 8);
    const plus = (await Promise.all(details.map((h) => lire1(h, 2500)))).filter(Boolean);
    const lues = premieres.concat(plus).slice(0, 12);
    const pages = [{ url: accueil.final.href, texte: texteDePage(accueil.html, 5000) }]
      .concat(lues.map((p) => ({ url: p.url, texte: texteDePage(p.html, 1500) })));
    const restant = Math.max(6000, 22000 - (Date.now() - t0));
    const profil = await comprendreSite({ host: site.host, pages, timeoutMs: restant });
    if (!profil.services.length) return json({ error: "metier-introuvable" }, 422);
    // Ce que le site a déjà, pour ne pas le recommander : pages de service, formulaire sur ces pages, téléphone cliquable.
    const avecForm = lues.filter((p) => (p.html.match(/<form[\s\S]*?<\/form>/gi) || []).some((f) => (f.match(/<input(?![^>]*type=["']?(hidden|search|submit))/gi) || []).length >= 2 && !/search|recherche/i.test(f.slice(0, 300)))).length;
    profil.deja = {
      pagesService: lues.length,
      formulaireSurPagesService: avecForm,
      telephoneCliquable: /href=["']tel:/i.test(accueil.html),
      versionAnglaise: Boolean(lienAnglais(accueil.html, accueil.final)),
    };
    const reponse = { site: site.host, profil, anglais: Boolean(lienAnglais(accueil.html, accueil.final)) };
    await ecrire(cle, reponse);
    return json({ ...reponse, ms: Date.now() - t0 });
  } catch (e) {
    console.error("comprendre", site.host, String(e.message || e));
    return json({ error: "comprendre-echec", raison: String(e.name === "AbortError" ? "delai" : (e.message || e)).slice(0, 400), cause: String((e.cause && (e.cause.code || e.cause.message)) || "").slice(0, 120), ms: Date.now() - t0 }, 502);
  }
};

export const config = { path: "/api/comprendre" };
