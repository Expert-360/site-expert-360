// Stratégie recommandée : verdict de viabilité, architecture de campagnes et 3 paliers de budget.
// Calcul 100 % déterministe (aucun appel à l'IA, aucun appel Keyword Planner de plus) à partir de l'analyse déjà faite.
// Les ratios sont des HYPOTHÈSES prudentes, affichées dans le rapport ; ils s'appuient sur 24 mois de données Géosphère
// (contacts par clic ≈ 5,5 %, CPC réel ≈ 4,60 à 5,10 $) et sur nos règles de gestion (15 à 30 conversions par mois pour Smart Bidding).

export const HYPOTHESES = {
  plafondsBudget: [2000, 4500, 9000], // $ par mois : un « Démarrage » reste à l'échelle d'une PME, même sur un très grand marché
  plancherBudget: 1000,            // $ par mois : en dessous, Smart Bidding n'apprend pas
  conversionsMin: 10,              // contacts par mois au palier de départ pour parler d'un bon départ (Google en demande 15 à 30 pour optimiser seul)
  budgetParCampagne: 500,          // $ par mois minimum pour nourrir une campagne (plancher)
  joursCpc: 6,                     // budget quotidien d'une campagne : au moins 6 fois le CPC (Google conseille davantage), sinon trop peu de clics par jour pour apprendre
  ctr: { b2b: 0.05, b2c: 0.07 },   // part des impressions qui donnent un clic (hypothèse)
  partImpressions: [0.25, 0.45, 0.65],
  partIntentionFaible: 0.4,        // poids des recherches sans intention d'achat claire
  plafondMarche: 0.8,              // jamais plus de 80 % des recherches utiles
  marge: 0.1,                      // fourchette du CPC : ± 10 %
  closing: 0.2,                    // part des leads qui deviennent clients (hypothèse prudente)
  tauxConv: { bon: [0.05, 0.07], moyen: [0.03, 0.05], faible: [0.02, 0.03] },
  facteurPalier: [1, 0.95, 0.9],   // les clics supplémentaires convertissent un peu moins bien
};

// Mots anglais : sert seulement quand l'analyse en mémoire ne sépare pas encore les langues par service.
const MOTS_EN = new Set(["insurance", "travel", "health", "life", "term", "employee", "employees", "private", "medical", "critical", "illness", "coverage", "quote", "quotes", "cost", "best", "for", "the", "and", "of", "group", "benefits", "disability", "mortgage", "dental", "plan", "plans", "cheap", "online", "visitors", "cancer", "income", "protection"]);
const estAnglais = (t) => String(t || "").toLowerCase().split(/[^a-zà-ÿ]+/).some((w) => MOTS_EN.has(w));

const arrondir = (n, pas) => Math.max(pas, Math.round(n / pas) * pas);
const R0 = (n) => Math.round(n);

function clientele(profil) {
  const t = String((profil && (profil.clientele || "")) + " " + (profil && (profil.secteur || ""))).toLowerCase();
  return /entreprise|industri|b2b|municipal|gestionnaire|promoteur|professionnel|organisation|institution|manufactur|ville|gouvernement/.test(t) ? "b2b" : "b2c";
}

function etatLanding(profil) {
  const d = (profil && profil.deja) || {};
  const forme = (d.formulaireSurPagesService || 0) > 0, tel = Boolean(d.telephoneCliquable), pages = (d.pagesService || 0) > 0;
  if (pages && forme && tel) return "bon";
  if ((pages && forme) || (pages && tel) || (forme && tel)) return "moyen";
  return "faible";
}

export function calculerStrategie(d) {
  if (!d || !d.ia || !d.ia.tri || !d.apercu) return null;
  const H = HYPOTHESES, p = d.ia.profil || {}, services = (d.ia.services || []).filter((s) => s.volume > 0);
  const V = services.reduce((t, s) => t + s.volume, 0) || d.apercu.recherchesMois || 0;
  if (!V) return null;
  const Vf = services.reduce((t, s) => t + (s.volumeIntentionForte || 0), 0);
  const utile = Vf + H.partIntentionFaible * Math.max(0, V - Vf);
  const cpc = Math.max(0.3, Number(d.apercu.cpcMoyen) || 3);
  const type = clientele(p), ctr = H.ctr[type], landing = etatLanding(p);
  const conv = H.tauxConv[landing];
  const plafondClics = utile * H.plafondMarche * ctr;

  // Budgets : part des recherches utiles captée × CTR × CPC, avec un plancher et un écart d'au moins 60 % entre paliers.
  const noms = ["Démarrage", "Croissance", "Agressif"];
  const bruts = H.partImpressions.map((s) => utile * s * ctr * cpc);
  const b1 = arrondir(Math.min(Math.max(H.plancherBudget, bruts[0]), H.plafondsBudget[0]), 50);   // le plancher peut dépasser ce que le marché absorbe : géré plus bas
  const b2 = arrondir(Math.min(Math.max(bruts[1], b1 * 1.6), H.plafondsBudget[1]), 50);
  const b3 = arrondir(Math.min(Math.max(bruts[2], b2 * 1.6), H.plafondsBudget[2]), 50);
  let budgets = [b1, b2, b3];
  // Petit marché : le plancher ou l'écart entre paliers dépasse ce que les recherches peuvent absorber.
  // Les 3 paliers deviennent alors des parts de ce que le marché permet, pour rester distincts.
  const cap = plafondClics * cpc;
  if (b3 > cap * 0.98 || b1 > cap) budgets = [0.4, 0.7, 1].map((f) => arrondir(Math.max(150, cap * f), 50));

  const paliers = budgets.map((b, i) => {
    const sature = b / (cpc * (1 - H.marge)) >= plafondClics;
    const clicsBas = Math.min(plafondClics, b / (cpc * (1 + H.marge)));
    const clicsHaut = Math.min(plafondClics, b / (cpc * (1 - H.marge)));
    const f = H.facteurPalier[i];
    const leadsBas = clicsBas * conv[0] * f, leadsHaut = clicsHaut * conv[1] * f;
    const lb = Math.max(0, R0(leadsBas)), lh = Math.max(lb, R0(leadsHaut));
    const cplMin = lh > 0 ? R0(b / lh) : null, cplMax = lb > 0 ? R0(b / lb) : null;
    return { nom: noms[i], budget: b, clics: [R0(clicsBas), R0(clicsHaut)], leads: [lb, lh], cpl: [cplMin, cplMax], plafond: sature };
  });

  // Architecture : une campagne par service d'au moins 100 recherches (en français), classées par intention d'achat,
  // les autres regroupés. Les recherches en anglais ont leur propre campagne : jamais d'anglais dans une ligne « Français ».
  const intention = (x) => (x.volumeIntentionForte || 0) || x.volume * 0.3;
  const avecLangue = services.map((x) => {
    const sait = typeof x.volumeFr === "number";
    const exFr = sait ? (x.exemplesFr || []) : (x.recherches || []).filter((r) => !estAnglais(r));
    const exEn = sait ? (x.exemplesEn || []) : (x.recherches || []).filter((r) => estAnglais(r));
    // Volume français : mesuré si disponible, sinon on retire la part anglaise estimée à partir des exemples.
    const volFr = sait ? x.volumeFr : (exEn.length && !exFr.length ? 0 : x.volume);
    return { ...x, volFr, exFr, exEn, volEn: sait ? (x.volumeEn || 0) : 0 };
  }).filter((x) => x.volFr > 0).sort((a, b) => intention(b) - intention(a));
  const grands = avecLangue.filter((x) => x.volFr >= 100), petits = avecLangue.filter((x) => x.volFr < 100);
  const campagnes = grands.slice(0, 5).map((x) => ({
    nom: x.nom, langue: "fr", volume: x.volFr,
    groupes: x.exFr.length ? x.exFr.slice(0, 4) : [x.nom],
    note: x.volumeIntentionForte && x.volumeIntentionForte < x.volume * 0.6 ? "Séparer les recherches d'achat (prix, soumission) des recherches d'information." : "",
  }));
  const reste = grands.slice(5).concat(petits);
  const volReste = reste.reduce((t, x) => t + x.volFr, 0);
  if (volReste >= 100) campagnes.push({ nom: reste.length === 1 ? reste[0].nom : "Autres services", langue: "fr", volume: volReste, groupes: reste.slice(0, 4).map((x) => x.nom), note: "" });
  const lg = d.apercu.langues || {};
  const total = (lg.fr || 0) + (lg.en || 0);
  if ((lg.en || 0) >= 100 && total && lg.en / total >= 0.2) {
    const exEn = [...new Set(services.flatMap((x) => (typeof x.volumeFr === "number" ? (x.exemplesEn || []) : (x.recherches || []).filter(estAnglais))))].slice(0, 4);
    campagnes.push({ nom: "Recherches en anglais", langue: "en", volume: lg.en, groupes: exEn.length ? exEn : ["Mêmes services, annonces et page en anglais"], note: "Annonces et page de destination en anglais." });
  }
  if (((d.rapport && d.rapport.recherchesMarque) || 0) >= 30) campagnes.push({ nom: "Marque (protection)", langue: "fr", volume: d.rapport.recherchesMarque, groupes: ["Nom de l'entreprise"], note: "Petit budget, CPC plafonné." });
  if (!campagnes.length) campagnes.push({ nom: p.metier || "Services", langue: "fr", volume: V, groupes: services.slice(0, 4).map((x) => x.nom), note: "" });
  // Quelles campagnes à quel palier : selon le CPC (au moins 10 fois le CPC par jour et par campagne).
  const principales = campagnes.filter((c) => !/Marque/.test(c.nom));
  const parCampagne = Math.max(H.budgetParCampagne, cpc * H.joursCpc * 30);
  const nb = (b) => Math.max(1, Math.floor(b / parCampagne));
  principales.forEach((c, i) => { c.palier = i < nb(budgets[0]) ? noms[0] : i < nb(budgets[1]) ? noms[1] : noms[2]; });
  campagnes.filter((c) => /Marque/.test(c.nom)).forEach((c) => { c.palier = noms[1]; });
  paliers.forEach((pl, i) => { pl.campagnes = campagnes.filter((c) => noms.indexOf(c.palier) <= i).length; });

  // Verdict de viabilité.
  const p1 = paliers[0], leadsMid = (p1.leads[0] + p1.leads[1]) / 2;
  const cplMid = p1.cpl[0] && p1.cpl[1] ? (p1.cpl[0] + p1.cpl[1]) / 2 : null;
  const coutClient = cplMid ? R0(cplMid / H.closing) : null;
  const clicsPlancher = H.plancherBudget / cpc;
  const raisons = [];
  let feu = "vert";
  const baisse = (nv) => { if (nv === "rouge" || (nv === "jaune" && feu === "vert")) feu = nv; };

  const marchePetit = plafondClics < clicsPlancher * 0.4, marcheEtroit = !marchePetit && plafondClics < clicsPlancher;
  raisons.push("Marché : environ " + V.toLocaleString("fr-CA") + " recherches par mois liées à vos services au Québec, dont " + R0(Vf).toLocaleString("fr-CA") + " avec une intention d'achat claire.");
  raisons.push("Coût par clic moyen : environ " + cpc.toFixed(2).replace(".", ",") + " $.");
  if (marchePetit) { baisse("rouge"); raisons.push("Le volume est trop faible pour absorber même un budget minimal de " + H.plancherBudget.toLocaleString("fr-CA") + " $ par mois sans payer cher pour peu de clics."); }
  if (marcheEtroit) { baisse("jaune"); raisons.push("Marché étroit : même au maximum, les recherches de vos services ne permettent qu'environ " + R0(plafondClics) + " clics par mois. Il faut viser juste (peu de campagnes, mots-clés précis) plutôt que dépenser plus."); }
  if (!marchePetit && leadsMid < 5) { baisse("jaune"); raisons.push("Au palier de départ, environ " + p1.leads[0] + " à " + p1.leads[1] + " contacts par mois : trop peu pour que Google apprenne vite. Les premiers mois serviront à tester, avec des mots-clés très précis."); }
  else if (!marchePetit && leadsMid < H.conversionsMin) { baisse("jaune"); raisons.push("Le palier de départ donne environ " + p1.leads[0] + " à " + p1.leads[1] + " contacts par mois : sous les " + H.conversionsMin + " d'un bon départ. Il faudra viser le palier suivant pour que Google optimise seul."); }
  else if (!marchePetit) raisons.push("Le palier de départ vise " + p1.leads[0] + " à " + p1.leads[1] + " contacts par mois : assez pour que Google optimise.");
  if (landing === "faible") { baisse("jaune"); raisons.push("Votre site n'a pas encore de page dédiée par service avec formulaire ou téléphone cliquable : on estime moins de contacts par clic (2 à 3 %) tant que ce n'est pas corrigé."); }
  else if (landing === "moyen") raisons.push("Votre site a une partie de ce qu'il faut (page de service, formulaire ou téléphone cliquable) : on estime 3 à 5 % de contacts par clic.");
  else raisons.push("Votre site a des pages de service avec formulaire et téléphone cliquable : on estime 5 à 7 % de contacts par clic.");
  if (coutClient && coutClient > 2000) { baisse("jaune"); raisons.push("Un nouveau client vous coûterait environ " + coutClient.toLocaleString("fr-CA") + " $ en publicité : rentable seulement si un client vaut nettement plus."); }
  else if (coutClient) raisons.push("Un nouveau client vous coûterait environ " + coutClient.toLocaleString("fr-CA") + " $ en publicité (1 contact sur 5 devient client). Si un client vous rapporte davantage, la pub est rentable.");

  const titres = { vert: "Oui, Google Ads vaut le coup pour votre métier au Québec", jaune: "Oui, à certaines conditions", rouge: "Le volume est trop faible pour que Google Ads vaille le coup à ce stade" };
  return {
    verdict: { feu, titre: titres[feu], raisons, coutClient },
    architecture: { campagnes },
    paliers,
    hypotheses: {
      clientele: type, ctr, landing, tauxConv: conv, closing: H.closing, cpc: Math.round(cpc * 100) / 100,
      partImpressions: H.partImpressions, plancherBudget: H.plancherBudget, margeCpc: H.marge,
    },
  };
}
