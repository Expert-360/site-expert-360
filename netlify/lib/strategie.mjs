// Stratégie recommandée : verdict de viabilité, architecture de campagnes et 3 phases (Démarrage, Croissance, Stabilisation).
// Calcul 100 % déterministe (aucun appel à l'IA, aucun appel Keyword Planner de plus) à partir de l'analyse déjà faite.
// Aucun budget, aucun coût par contact, aucune prévision de résultat : avant d'avoir lancé des campagnes, ces chiffres seraient des suppositions.
// Les phases donnent des OBJECTIFS DE CLICS, calculés avec des chiffres mesurés par Google :
//   volume mensuel d'intention d'achat × part des affichages visée × taux de clic.
// La part visée monte avec la maturité du compte (niveau de qualité, apprentissage des enchères).

export const HYPOTHESES = {
  ctr: { b2b: 0.05, b2c: 0.07 },   // part des affichages qui donnent un clic (hypothèse prudente pour des recherches d'achat)
  partImpressions: [0.25, 0.45, 0.65],
  marge: 0.15,                     // fourchette de l'objectif : ± 15 %
  clicsApprentissage: 100,         // clics par mois sous lesquels Google apprend lentement : la phase de démarrage sera plus longue
  clicsMax: [50, 150],             // objectif de la phase 3 sous 50 : volume trop faible ; sous 150 : à certaines conditions
  portee: [2, 4],                  // la prévision Google sous-estime la portée réelle : constatée entre 2 et 4 fois sur des comptes réels de taille petite à moyenne (hypothèse, à revoir avec plus de comptes)
  porteeGrand: [1, 1.5],           // sur un très gros marché la longue traîne pèse moins : le coefficient diminue entre 300 et 5 000 clics prévus par Google
  seuilCampagne: 150,              // (repli sans prévision) recherches d'achat par mois pour une campagne à part
  clicsCampagne: 40,               // clics potentiels (haut de la fourchette) pour justifier une campagne à part
  clicsAnglais: 30,                // idem pour la campagne en anglais
  repli: [0.15, 0.4],              // sans prévision Google : clics potentiels = volume d'achat × cette fourchette (constatée sur des comptes réels)              // recherches d'achat par mois pour justifier une campagne à part (à 9 $ le clic, 50 recherches donnent 1 ou 2 clics)
};

// Mots anglais : sert seulement quand l'analyse en mémoire ne sépare pas encore les langues par service.
const MOTS_EN = new Set(["insurance", "travel", "health", "life", "term", "employee", "employees", "private", "medical", "critical", "illness", "coverage", "quote", "quotes", "cost", "best", "for", "the", "and", "of", "group", "benefits", "disability", "mortgage", "dental", "plan", "plans", "cheap", "online", "visitors", "cancer", "income", "protection"]);
const estAnglais = (t) => String(t || "").toLowerCase().split(/[^a-zà-ÿ]+/).some((w) => MOTS_EN.has(w));

const R0 = (n) => Math.round(n);
const sommePor = (l) => { const a = l.filter(Boolean); return a.length ? [a.reduce((t, x) => t + x[0], 0), a.reduce((t, x) => t + x[1], 0)] : null; };
// Objectifs et volumes arrondis : Google donne des moyennes, un chiffre trop précis serait trompeur.
const arrondi = (n) => (n < 100 ? Math.max(5, Math.round(n / 5) * 5) : Math.round(n / 10) * 10);
const sig2 = (n) => { if (n < 100) return Math.round(n / 5) * 5; const d = Math.pow(10, Math.floor(Math.log10(n)) - 1); return Math.round(n / d) * d; };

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

const MOIS = { janv: "janvier", févr: "février", avr: "avril", juil: "juillet", sept: "septembre", oct: "octobre", nov: "novembre", déc: "décembre" };
const moisLong = (m) => { const k = String(m || "").replace(/\.$/, ""); return MOIS[k] || k; };
// Fourchette de CPC pondérée sur plusieurs services (volume d'achat comme poids).
const cpcMoyen2 = (liste) => { const a = liste.filter((x) => x.cpc && x.poids > 0); const p = a.reduce((t, x) => t + x.poids, 0); return p ? [0, 1].map((i) => Math.round(a.reduce((t, x) => t + x.cpc[i] * x.poids, 0) / p * 100) / 100) : null; };
// Mois courant à Montréal (0 = janvier) : sert à situer le démarrage par rapport à la haute saison.
const moisCourant = () => new Date(new Date().toLocaleString("en-US", { timeZone: "America/Toronto" })).getMonth();

function calendrier(d, limite) {
  const r = d.rapport || {}, sa = Array.isArray(r.saisonnalite) ? r.saisonnalite : [];
  if (sa.length !== 12 || !r.moisFort) return "";
  let pic = sa.findIndex((m) => m.mois === r.moisFort);
  if (pic < 0) pic = sa.reduce((b, m, i) => (m.recherches > sa[b].recherches ? i : b), 0);
  const dist = (pic - moisCourant() + 12) % 12, mf = moisLong(r.moisFort);
  if (dist === 0) return "Nous sommes en haute saison (pic en " + mf + ") : chaque semaine d'attente coûte des recherches.";
  if (dist < (limite ? 5 : 3)) return "Le pic de recherches est en " + mf + ", dans " + dist + " mois : c'est court pour que Google apprenne, mais démarrer tout de suite reste préférable à attendre la saison suivante.";
  return "Le pic de recherches est en " + mf + ", dans " + dist + " mois : en démarrant maintenant, le compte aura appris avant la haute saison.";
}

export function calculerStrategie(d) {
  if (!d || !d.ia || !d.ia.tri || !d.apercu) return null;
  const H = HYPOTHESES, p = d.ia.profil || {}, services = (d.ia.services || []).filter((s) => s.volume > 0);
  const V = services.reduce((t, s) => t + s.volume, 0) || d.apercu.recherchesMois || 0;
  if (!V) return null;
  // Volume d'intention d'achat : la seule base de la stratégie (les recherches à l'intérêt flou n'y comptent pas).
  const Vf0 = services.reduce((t, s) => t + (s.volumeIntentionForte || 0), 0);
  const Vf = Vf0 > 0 ? Vf0 : V * 0.3;
  const cpc = Math.max(0.3, Number(d.apercu.cpcMoyen) || 3);
  const type = clientele(p), ctr = H.ctr[type], landing = etatLanding(p);

  // Architecture : une campagne par service, sur les recherches d'achat seulement, classées par volume d'achat.
  // Les recherches en anglais ont leur propre campagne : jamais d'anglais dans une ligne « Français ».
  const ratio = (x) => (x.volumeIntentionForte != null && x.volume > 0 ? x.volumeIntentionForte / x.volume : 0.3);
  // Coefficient de portée : plein sur un petit marché, réduit sur un gros marché (interpolation sur l'échelle logarithmique).
  const totalPrev = services.reduce((t, x) => t + ((x.prevision && x.prevision.fr && x.prevision.fr.haut) || 0) + ((x.prevision && x.prevision.en && x.prevision.en.haut) || 0), 0);
  const t = Math.min(1, Math.max(0, (Math.log10(Math.max(totalPrev, 1)) - Math.log10(300)) / (Math.log10(5000) - Math.log10(300))));
  const kBas = H.portee[0] + (H.porteeGrand[0] - H.portee[0]) * t, kHaut = H.portee[1] + (H.porteeGrand[1] - H.portee[1]) * t;
  const avecLangue = services.map((x) => {
    const sait = typeof x.volumeFr === "number";
    const exFr = sait ? (x.exemplesFr || []) : (x.recherches || []).filter((r) => !estAnglais(r));
    const exEn = sait ? (x.exemplesEn || []) : (x.recherches || []).filter((r) => estAnglais(r));
    const volFr = sait ? x.volumeFr : (exEn.length && !exFr.length ? 0 : x.volume);
    const achatFr = R0(volFr * ratio(x)), achatEn = sait ? R0((x.volumeEn || 0) * ratio(x)) : 0;
    // Clics potentiels (prévision Google, expression = bas, large = haut) × coefficient de portée. Sans prévision : repli sur le volume × part × taux de clic.
    const pv = x.prevision || {};
    const por = (l) => (l ? [l.bas * kBas, l.haut * kHaut] : null);
    return { ...x, exFr, exEn, achatFr, achatEn, porFr: por(pv.fr) || (achatFr > 0 ? [achatFr * H.repli[0], achatFr * H.repli[1]] : null), porEn: por(pv.en) || (achatEn > 0 ? [achatEn * H.repli[0], achatEn * H.repli[1]] : null), cpcFrP: { cpc: x.cpcFr || null, poids: achatFr }, cpcEnP: { cpc: x.cpcEn || null, poids: achatEn } };
  });
  const fr = avecLangue.filter((x) => x.achatFr > 0).sort((a, b) => (b.porFr ? b.porFr[1] : 0) - (a.porFr ? a.porFr[1] : 0) || b.achatFr - a.achatFr);
  let grands = fr.filter((x) => x.porFr && x.porFr[1] >= H.clicsCampagne);
  if (!grands.length) grands = fr.slice(0, 2);   // petit marché : on garde au moins les deux plus gros services
  const petits = fr.filter((x) => !grands.includes(x));
  const inclus = new Set();
  const campagnes = grands.slice(0, 5).map((x) => { inclus.add(x.nom); return { nom: x.nom, langue: "fr", volume: x.achatFr, groupes: x.exFr.length ? x.exFr.slice(0, 4) : [x.nom], cpc: x.cpcFr || null, potentiel: x.porFr, note: "" }; });
  const reste = grands.slice(5).concat(petits);
  const volReste = reste.reduce((t, x) => t + x.achatFr, 0);
  const porReste = sommePor(reste.map((x) => x.porFr));
  if (porReste && porReste[1] >= H.clicsCampagne) {
    reste.forEach((x) => inclus.add(x.nom));
    campagnes.push({ nom: reste.length === 1 ? reste[0].nom : "Autres services", langue: "fr", volume: volReste, groupes: reste.slice(0, 4).map((x) => x.nom), cpc: cpcMoyen2(reste.map((x) => x.cpcFrP)), potentiel: sommePor(reste.map((x) => x.porFr)), note: "" });
  }
  const achatFrTotal = fr.reduce((t, x) => t + x.achatFr, 0);
  const lg = d.apercu.langues || {};
  const sansLangue = !services.some((x) => typeof x.volumeFr === "number");
  const achatEn = sansLangue ? R0((lg.en || 0) * (Vf / V)) : avecLangue.reduce((t, x) => t + x.achatEn, 0);
  const porEnTotal = sommePor(avecLangue.map((x) => x.porEn));
  if (achatEn > 0 && porEnTotal && porEnTotal[1] >= H.clicsAnglais) {
    const exEn = [...new Set(avecLangue.flatMap((x) => x.exEn))].slice(0, 4);
    campagnes.push({ nom: "Recherches en anglais", langue: "en", volume: achatEn, potentiel: sommePor(avecLangue.map((x) => x.porEn)), cpc: cpcMoyen2(avecLangue.map((x) => x.cpcEnP)), groupes: exEn.length ? exEn : ["Mêmes services, annonces et page en anglais"], note: "Annonces et page de destination en anglais." });
  }
  if (((d.rapport && d.rapport.recherchesMarque) || 0) >= 30) campagnes.push({ nom: "Marque (protection)", langue: "fr", volume: d.rapport.recherchesMarque, groupes: ["Nom de l'entreprise"], note: "Recherches sur le nom de l'entreprise : petit budget, CPC plafonné." });
  if (!campagnes.length) campagnes.push({ nom: p.metier || "Services", langue: "fr", volume: R0(Vf), groupes: services.slice(0, 4).map((x) => x.nom), note: "" });
  // Lancement : on commence avec 2 campagnes pour que Google apprenne vite, on en ajoute ensuite.
  const noms = ["Démarrage", "Croissance", "Stabilisation"];
  const principales = campagnes.filter((c) => !/Marque/.test(c.nom));
  principales.forEach((c, i) => { c.palier = /anglais/i.test(c.nom) ? noms[1] : i < 2 ? noms[0] : i < 4 ? noms[1] : noms[2]; });
  // La marque (peu chère, très convertissante) démarre dès le départ ; elle n'entre pas dans l'objectif de clics.
  campagnes.filter((c) => /Marque/.test(c.nom)).forEach((c) => { c.palier = noms[0]; });

  // Coût par clic affiché : le bas de la fourchette d'enchères de Google (le haut est le prix du haut de page, le coût réellement payé est plus proche du bas : comptes réels ≈ 4,70 $ pour un bas de fourchette ≈ 5 $).
  const baseCpc = principales.filter((c) => c.langue !== "en");   // la campagne en anglais tire la moyenne vers le bas : elle pèse peu dans le budget réel
  const cb = cpcMoyen2((baseCpc.length ? baseCpc : principales).map((c) => ({ cpc: c.cpc, poids: c.volume })));
  const cpcAff = cb ? Math.round(Math.max(0.3, cb[0]) * 2) / 2 : Math.round(cpc * 0.5 * 2) / 2;
  const cpcHaut = cb ? Math.round(cb[1]) : null;

  // Objectifs de clics : calculés sur les campagnes actives à chaque phase (la marque n'est pas une recherche d'achat).
  const actives = (i) => principales.filter((c) => noms.indexOf(c.palier) <= i).reduce((t, c) => t + c.volume, 0);
  const avecPot = principales.length > 0 && principales.every((c) => c.potentiel);
  const potActif = (i, k) => principales.filter((c) => noms.indexOf(c.palier) <= i).reduce((t, c) => t + c.potentiel[k], 0);
  const objectif = (i) => {
    if (avecPot) return [arrondi(potActif(i, 0) * H.partImpressions[i]), arrondi(potActif(i, 1) * H.partImpressions[i])];
    const b = actives(i) * H.partImpressions[i] * ctr; return [arrondi(b * (1 - H.marge)), arrondi(b * (1 + H.marge))];
  };
  const clics = [0, 1, 2].map(objectif);
  for (let i = 1; i < 3; i++) { if (clics[i][0] < clics[i - 1][0]) clics[i][0] = clics[i - 1][0]; if (clics[i][1] < clics[i - 1][1]) clics[i][1] = clics[i - 1][1]; }
  const clicsPotentiel = clics[2][1];
  const niche = clicsPotentiel < H.clicsMax[0];
  const limite = clics[0][1] < H.clicsApprentissage;   // trop peu de clics pour que Google apprenne vite
  const durees = limite ? ["Semaines 1 à 12", "Mois 4 à 8", "Mois 8 et plus"] : ["Semaines 1 à 6", "Mois 2 à 4", "Mois 4 et plus"];
  const de = (i) => principales.filter((c) => c.palier === noms[i]).map((c) => c.nom).concat(i === 0 ? campagnes.filter((c) => /Marque/.test(c.nom)).map((c) => c.nom) : []);
  const centre = (a, b) => arrondi(Math.sqrt(Math.max(a, 1) * Math.max(b, 1)));   // un seul chiffre : milieu (géométrique) de la fourchette
  campagnes.forEach((c) => { c.potentiel = c.potentiel ? centre(c.potentiel[0], c.potentiel[1]) : null; });
  const clicsC = clics.map((x) => centre(x[0], x[1]));
  for (let i = 1; i < 3; i++) if (clicsC[i] < clicsC[i - 1]) clicsC[i] = clicsC[i - 1];
  const phases = [
    { nom: noms[0], duree: durees[0], strategie: "Maximiser les clics", clics: clicsC[0], campagnes: de(0), verbe: "Lancer",
      but: "Récolter des données : quelles recherches sont tapées, quelles annonces sont cliquées. Un plafond de coût par clic garde le contrôle." },
    { nom: noms[1], duree: durees[1], strategie: "Maximiser les conversions", clics: clicsC[1], campagnes: de(1), verbe: "Ajouter",
      but: "Laisser Google chercher les clics qui deviennent des contacts et retirer les recherches inutiles." },
    { nom: noms[2], duree: durees[2], strategie: "CPA cible", clics: clicsC[2], campagnes: de(2), verbe: "Ajouter",
      but: "Piloter le coût par contact avec un CPA cible fixé sur le coût réel observé." },
  ];

  if (niche) phases.forEach((ph) => { ph.clics = null; });

  // Services du site sans assez de recherches d'achat pour justifier une campagne.
  const sansVolume = (p.services || []).map((x) => x.nom).filter((n) => n && !inclus.has(n));

  // Verdict de viabilité : volume d'achat et coût par clic seulement (aucun coût par contact ou par client).
  // Jamais de « non » fondé sur le volume mesuré : les outils de Google sous-estiment les marchés spécialisés. Un petit volume donne un « marché de niche ».
  const feu = clicsPotentiel < H.clicsMax[1] ? "jaune" : "vert";
  const raisons = [
    "Marché : environ " + sig2(principales.reduce((t, c) => t + c.volume, 0) || Vf).toLocaleString("fr-CA") + " recherches par mois au Québec où la personne veut acheter, souscrire ou demander un prix.",
    "Coût par clic moyen estimé : environ " + cpcAff.toFixed(2).replace(".", ",") + " $" + (cpcHaut && cpcHaut > cpcAff * 1.3 ? " (les enchères de Google en haut de page vont jusqu'à " + cpcHaut + " $ pour les recherches les plus disputées)." : "."),
  ];
  if (avecPot && !niche) raisons.splice(1, 0, "Potentiel de trafic à maturité : environ " + clicsC[2].toLocaleString("fr-CA") + " clics par mois. C'est le maximum atteignable avec un budget suffisant : le nombre de clics réel dépend du budget (clics ≈ budget ÷ coût par clic). Ordre de grandeur à partir des prévisions de Google, à confirmer au lancement.");
  if (niche) raisons.push("Marché de niche : la demande est peu visible dans les outils de Google, qui sous-estiment les recherches spécialisées. Mieux vaut des mots-clés très précis et un budget de test qu'un gros budget.");
  else if (feu === "jaune") raisons.push("Marché de taille moyenne : il faut viser juste (peu de campagnes, mots-clés précis) pour que chaque clic compte.");
  else raisons.push("Le volume d'achat est suffisant pour que Google apprenne et optimise.");
  if (landing === "faible") raisons.push("Nous n'avons pas détecté de page dédiée par service avec formulaire ou téléphone cliquable sur votre site : à vérifier avant de lancer, sinon les clics se perdent.");
  else if (landing === "moyen") raisons.push("Nous n'avons détecté qu'une partie de ce qu'il faut (page de service, formulaire, téléphone cliquable) : des pages dédiées par service amélioreront les résultats.");
  else raisons.push("Nous avons détecté des pages de service avec formulaire et téléphone cliquable : bonne base de départ.");
  const feuFinal = landing === "faible" && feu === "vert" ? "jaune" : feu;

  const titres = { vert: "Oui, Google Ads vaut le coup pour votre métier au Québec", jaune: niche ? "Marché de niche : à tester avec un budget prudent" : "Oui, à certaines conditions", rouge: "" };
  return {
    verdict: { feu: feuFinal, titre: titres[feuFinal], raisons },
    architecture: { campagnes, sansVolume },
    phases,
    cpcMoyen: cpcAff,
    cpcHaut,
    calendrier: calendrier(d, limite),
  };
}
