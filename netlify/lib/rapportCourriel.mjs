// Courriel du rapport : construit côté serveur à partir de l'analyse gardée en mémoire (jamais à partir de ce que le navigateur envoie).
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nf = new Intl.NumberFormat("fr-CA");
const argent = (v) => new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: v < 100 ? 2 : 0 }).format(Number(v) || 0);

// Volumes en fourchette : Google donne des moyennes arrondies (même logique que le rapport en ligne).
function sig2(n) { if (n < 100) return Math.round(n / 5) * 5; const d = Math.pow(10, Math.floor(Math.log10(n)) - 1); return Math.round(n / d) * d; }
function fourch(n) {
  n = Number(n) || 0; if (n <= 0) return "0";
  const bas = sig2(n * 0.9); let haut = sig2(n * 1.1); if (haut <= bas) haut = bas + (n < 100 ? 5 : 0);
  return nf.format(bas) + " – " + nf.format(haut);
}

export const lienRapport = (host) => "https://expert-360.ca/audit-google-ads?site=" + encodeURIComponent(host) + "&rapport=1";
const RDV = "https://calendly.com/lamri-l8ih/30min";

const NAVY = "#12324a", ORANGE = "#f26f21", GRIS = "#5b6773", BORD = "#e3e7eb";
const td = "padding:8px 6px;border-bottom:1px solid #eef1f4;font-size:14px;color:#1b2b38;vertical-align:top";
const th = "padding:6px;border-bottom:2px solid " + NAVY + ";font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:" + GRIS + ";text-align:left";
const h2 = (t) => '<h2 style="margin:26px 0 8px;font-size:17px;color:' + NAVY + '">' + esc(t) + "</h2>";

export function construireCourriel({ host, donnees, redac }) {
  const a = donnees.apercu || {}, ia = donnees.ia || {}, r = donnees.rapport || {};
  const services = (ia.services || []).slice(0, 8);
  const aFort = services.some((x) => x.volumeIntentionForte != null);
  const totSv = services.reduce((t, x) => t + (x.volume || 0), 0);
  const fortSv = services.reduce((t, x) => t + (x.volumeIntentionForte || 0), 0);
  const lien = lienRapport(host);

  const kpi = (val, txt) => '<td style="width:33%;padding:12px;background:#f6f8fa;border-radius:10px;vertical-align:top"><div style="font-size:21px;font-weight:700;color:' + NAVY + '">' + val + '</div><div style="font-size:12px;color:' + GRIS + ';margin-top:4px">' + txt + "</div></td>";
  let h = "";
  h += '<table role="presentation" width="100%" cellspacing="8" cellpadding="0" style="border-collapse:separate"><tr>' +
    kpi(aFort && fortSv > 0 ? fourch(fortSv) : fourch(a.recherchesMois), aFort && fortSv > 0 ? "recherches par mois où la personne veut engager un prestataire (sur " + fourch(totSv) + " liées aux services)" : "recherches par mois liées à vos services") +
    kpi(argent(a.cpcMoyen), "coût par clic moyen") +
    kpi(esc(a.concurrence || "—"), "niveau de concurrence") + "</tr></table>";

  if (services.length) {
    h += h2("Vos services sur Google") + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><th style="' + th + '">Service</th><th style="' + th + ';text-align:right">Recherches par mois</th></tr>' +
      services.map((x) => '<tr><td style="' + td + '"><b>' + esc(x.nom) + '</b></td><td style="' + td + ';text-align:right;white-space:nowrap">≈ ' + nf.format(x.volume || 0) + "</td></tr>").join("") + "</table>";
  }
  const kws = (r.motsCles || []).slice(0, 6);
  if (kws.length) {
    h += h2("Les recherches principales") + '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><th style="' + th + '">Recherche</th><th style="' + th + ';text-align:right">Volume</th></tr>' +
      kws.map((k) => '<tr><td style="' + td + '">' + esc(k.mot) + '</td><td style="' + td + ';text-align:right">' + nf.format(k.volume || 0) + "</td></tr>").join("") + "</table>";
  }
  if (r.moisFort && r.moisFaible) h += '<p style="font-size:14px;color:#1b2b38;margin:14px 0 0">Les recherches atteignent leur pic en <b>' + esc(String(r.moisFort).replace(/\.$/, "")) + "</b> et leur creux en <b>" + esc(String(r.moisFaible).replace(/\.$/, "")) + "</b> : le budget doit suivre cette courbe.</p>";

  if (redac && Array.isArray(redac.observations) && redac.observations.length) {
    h += h2("Ce que je remarque") + '<ul style="margin:0;padding-left:20px">' +
      redac.observations.slice(0, 4).map((o) => '<li style="font-size:14px;color:#1b2b38;margin:6px 0"><b>' + esc(o.titre) + "</b> " + esc(o.texte) + "</li>").join("") + "</ul>";
  }
  if (redac && Array.isArray(redac.budget) && redac.budget.length) {
    let tmin = 0, tmax = 0; redac.budget.forEach((b) => { tmin += Number(b.min) || 0; tmax += Number(b.max) || 0; });
    h += h2("Budget indicatif") + '<p style="font-size:14px;color:#1b2b38;margin:0">Environ <b>' + nf.format(tmin) + " – " + nf.format(tmax) + " $ par mois</b> au total, à répartir selon la saison. Le détail par campagne est dans le rapport complet.</p>";
  }

  const bouton = (href, txt, fond) => '<a href="' + href + '" style="display:inline-block;background:' + fond + ';color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 22px;border-radius:10px">' + txt + "</a>";
  const html = '<!doctype html><html lang="fr"><body style="margin:0;background:#eef1f4;font-family:Arial,Helvetica,sans-serif">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef1f4"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid ' + BORD + ';border-radius:14px">' +
    '<tr><td style="background:' + NAVY + ';padding:18px 24px;border-radius:14px 14px 0 0;color:#ffffff;font-size:15px;font-weight:700">Expert 360</td></tr>' +
    '<tr><td style="padding:24px">' +
    '<h1 style="margin:0 0 6px;font-size:22px;color:' + NAVY + '">Votre rapport Google Ads : ' + esc(host) + "</h1>" +
    '<p style="margin:0 0 18px;font-size:14px;color:' + GRIS + '">Voici le résumé du rapport que vous avez demandé. Le rapport complet reste en ligne pendant 30 jours.</p>' +
    h +
    '<p style="margin:28px 0 8px;text-align:center">' + bouton(lien, "Voir le rapport complet", ORANGE) + "</p>" +
    '<div style="margin-top:26px;padding:16px;background:#fdf0e8;border-left:4px solid ' + ORANGE + ';border-radius:8px;font-size:14px;color:#1b2b38">' +
    "<b>Transformer ce potentiel en demandes ?</b><br>On regarde ensemble votre compte Google Ads et votre site, et on vous dit honnêtement ce qui rapporterait le plus. 30 minutes, sans engagement.<br><br>" + bouton(RDV, "Réserver un appel", NAVY) + "</div>" +
    '<p style="margin:24px 0 0;font-size:12px;color:' + GRIS + '">Les volumes sont des moyennes arrondies de Google Keyword Planner sur 12 mois, au Québec. Les coûts et les budgets sont des estimations.</p>' +
    "</td></tr>" +
    '<tr><td style="padding:16px 24px;border-top:1px solid ' + BORD + ';font-size:12px;color:' + GRIS + '">Expert 360 · <a href="https://expert-360.ca" style="color:' + GRIS + '">expert-360.ca</a><br>Vous recevez ce courriel parce que vous avez demandé ce rapport sur expert-360.ca. <a href="https://expert-360.ca/confidentialite" style="color:' + GRIS + '">Confidentialité</a></td></tr>' +
    "</table></td></tr></table></body></html>";

  const texte = "Votre rapport Google Ads : " + host + "\n\n" +
    "Recherches par mois liées à vos services : " + fourch(aFort && fortSv > 0 ? fortSv : a.recherchesMois) + "\n" +
    "Coût par clic moyen : " + argent(a.cpcMoyen) + "\nConcurrence : " + (a.concurrence || "—") + "\n\n" +
    (services.length ? "Vos services :\n" + services.map((x) => "- " + x.nom + " : ≈ " + nf.format(x.volume || 0) + " recherches par mois").join("\n") + "\n\n" : "") +
    "Rapport complet (en ligne 30 jours) : " + lien + "\n\nRéserver un appel de 30 minutes : " + RDV + "\n\nExpert 360 · expert-360.ca";
  return { sujet: "Votre rapport Google Ads : " + host, html, texte };
}
