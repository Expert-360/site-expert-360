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
  seuilCampagne: 50,               // recherches d'achat par mois pour justifier une campagne à part
};

// Mots anglais : sert seulement quand l'analyse en mémoire ne sépare pas encore les langues par service.
const MOTS_EN = new Set(["insurance", "travel", "health", "life", "term", "employee", "employees", "private", "medical", "critical", "illness", "coverage", "quote", "quotes", "cost", "best", "for", "the", "and", "of", "group", "benefits", "disability", "mortgage", "dental", "plan", "plans", "cheap", "online", "visitors", "cancer", "income", "protection"]);
const estAnglais = (t) => String(t || "").toLowerCase().split(/[^a-zà-ÿ]+/).some((w) => MOTS_EN.has(w));

const R0 = (n) => Math.round(n);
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

  // Objectifs de clics par mois pour chaque phase.
  const objectif = (part) => { const b = Vf * part * ctr; return [arrondi(b * (1 - H.marge)), arrondi(b * (1 + H.marge))]; };
  const clics = H.partImpressions.map(objectif);
  const limite = clics[0][1] < H.clicsApprentissage;   // trop peu de clics pour que Google apprenne vite
  const durees = limite ? ["Semaines 1 à 12", "Mois 4 à 8", "Mois 8 et plus"] : ["Semaines 1 à 6", "Mois 2 à 4", "Mois 4 et plus"];
  const phases = [
    { nom: "Démarrage", duree: durees[0], strategie: "Maximiser les clics", clics: clics[0],
      but: "Récolter des données : quelles recherches sont tapées, quelles annonces sont cliquées. Un plafond de coût par clic garde le contrôle.",
      passage: "le suivi des conversions fonctionne et les premières conversions arrivent.",
      note: limite ? "Volume limité : sous environ " + H.clicsApprentissage + " clics par mois, Google apprend lentement. Cette phase durera plus longtemps, avec des mots-clés très précis." : "" },
    { nom: "Croissance", duree: durees[1], strategie: "Maximiser les conversions", clics: clics[1],
      but: "Laisser Google chercher les clics qui deviennent des contacts, retirer les recherches inutiles et lancer les campagnes suivantes.",
      passage: "environ 15 à 30 conversions sur 30 jours (seuil recommandé par Google).", note: "" },
    { nom: "Stabilisation", duree: durees[2], strategie: "CPA cible", clics: clics[2],
      but: "Piloter le coût par contact avec un CPA cible fixé sur le coût réel observé, et ajuster selon la saisonnalité.",
      passage: "", note: "" },
  ];

  // Architecture : une campagne par service, sur les recherches d'achat seulement, classées par volume d'achat.
  // Les recherches en anglais ont leur propre campagne : jamais d'anglais dans une ligne « Français ».
  const ratio = (x) => (x.volumeIntentionForte != null && x.volume > 0 ? x.volumeIntentionForte / x.volume : 0.3);
  const avecLangue = services.map((x) => {
    const sait = typeof x.volumeFr === "number";
    const exFr = sait ? (x.exemplesFr || []) : (x.recherches || []).filter((r) => !estAnglais(r));
    const exEn = sait ? (x.exemplesEn || []) : (x.recherches || []).filter((r) => estAnglais(r));
    const volFr = sait ? x.volumeFr : (exEn.length && !exFr.length ? 0 : x.volume);
    return { ...x, exFr, exEn, achatFr: R0(volFr * ratio(x)), achatEn: sait ? R0((x.volumeEn || 0) * ratio(x)) : 0 };
  });
  const fr = avecLangue.filter((x) => x.achatFr > 0).sort((a, b) => b.achatFr - a.achatFr);
  const grands = fr.filter((x) => x.achatFr >= H.seuilCampagne), petits = fr.filter((x) => x.achatFr < H.seuilCampagne);
  const campagnes = grands.slice(0, 5).map((x) => ({ nom: x.nom, langue: "fr", volume: x.achatFr, groupes: x.exFr.length ? x.exFr.slice(0, 4) : [x.nom], note: "" }));
  const reste = grands.slice(5).concat(petits);
  const volReste = reste.reduce((t, x) => t + x.achatFr, 0);
  if (volReste >= H.seuilCampagne) campagnes.push({ nom: reste.length === 1 ? reste[0].nom : "Autres services", langue: "fr", volume: volReste, groupes: reste.slice(0, 4).map((x) => x.nom), note: "" });
  const achatFrTotal = fr.reduce((t, x) => t + x.achatFr, 0);
  const lg = d.apercu.langues || {};
  const sansLangue = !services.some((x) => typeof x.volumeFr === "number");
  const achatEn = sansLangue ? R0((lg.en || 0) * (Vf / V)) : avecLangue.reduce((t, x) => t + x.achatEn, 0);
  if (achatEn >= H.seuilCampagne && achatEn / (achatEn + achatFrTotal || 1) >= 0.15) {
    const exEn = [...new Set(avecLangue.flatMap((x) => x.exEn))].slice(0, 4);
    campagnes.push({ nom: "Recherches en anglais", langue: "en", volume: achatEn, groupes: exEn.length ? exEn : ["Mêmes services, annonces et page en anglais"], note: "Annonces et page de destination en anglais." });
  }
  if (((d.rapport && d.rapport.recherchesMarque) || 0) >= 30) campagnes.push({ nom: "Marque (protection)", langue: "fr", volume: d.rapport.recherchesMarque, groupes: ["Nom de l'entreprise"], note: "Recherches sur le nom de l'entreprise : petit budget, CPC plafonné." });
  if (!campagnes.length) campagnes.push({ nom: p.metier || "Services", langue: "fr", volume: R0(Vf), groupes: services.slice(0, 4).map((x) => x.nom), note: "" });
  // Lancement : on commence avec 2 campagnes pour que Google apprenne vite, on ajoute ensuite.
  const noms = phases.map((x) => x.nom);
  const principales = campagnes.filter((c) => !/Marque/.test(c.nom));
  principales.forEach((c, i) => { c.palier = /anglais/i.test(c.nom) ? noms[1] : i < 2 ? noms[0] : i < 4 ? noms[1] : noms[2]; });
  campagnes.filter((c) => /Marque/.test(c.nom)).forEach((c) => { c.palier = noms[1]; });

  // Verdict de viabilité : volume d'achat et coût par clic seulement (aucun coût par contact ou par client).
  const clicsPotentiel = clics[2][1];
  const feu = clicsPotentiel < H.clicsMax[0] ? "rouge" : clicsPotentiel < H.clicsMax[1] ? "jaune" : "vert";
  const raisons = [
    "Marché : environ " + sig2(Vf).toLocaleString("fr-CA") + " recherches par mois au Québec où la personne veut acheter, souscrire ou demander un prix.",
    "Coût par clic moyen : environ " + cpc.toFixed(2).replace(".", ",") + " $.",
  ];
  if (feu === "rouge") raisons.push("Le volume d'achat est faible : même une fois le compte mature, il resterait peu de clics par mois. Mieux vaut des mots-clés très précis qu'un gros budget.");
  else if (feu === "jaune") raisons.push("Marché de taille moyenne : il faut viser juste (peu de campagnes, mots-clés précis) pour que chaque clic compte.");
  else raisons.push("Le volume d'achat est suffisant pour que Google apprenne et optimise.");
  if (landing === "faible") raisons.push("Votre site n'a pas encore de page dédiée par service avec formulaire ou téléphone cliquable : à corriger avant de lancer, sinon les clics se perdent.");
  else if (landing === "moyen") raisons.push("Votre site a une partie de ce qu'il faut (page de service, formulaire ou téléphone cliquable) : des pages dédiées par service amélioreront les résultats.");
  else raisons.push("Votre site a déjà des pages de service avec formulaire et téléphone cliquable : bonne base de départ.");
  const rangFeu = { vert: 0, jaune: 1, rouge: 2 };
  const feuFinal = landing === "faible" && rangFeu[feu] < 1 ? "jaune" : feu;

  const titres = { vert: "Oui, Google Ads vaut le coup pour votre métier au Québec", jaune: "Oui, à certaines conditions", rouge: "Le volume d'achat est trop faible pour que Google Ads vaille le coup à ce stade" };
  return {
    verdict: { feu: feuFinal, titre: titres[feuFinal], raisons },
    architecture: { campagnes },
    phases,
    cpcMoyen: Math.round(cpc * 100) / 100,
    noteDepart: "Si votre compte a déjà un suivi de conversions avec de l'historique, on saute le démarrage et on commence directement par « Maximiser les conversions ».",
  };
}
