// Expert 360 — outil d'audit Google Ads (page /audit-google-ads)
// Tableau de bord : graphes du marché, scénarios de budget, détail.
// Dans chaque liste, 3 éléments sont visibles et le reste est flouté jusqu'au courriel.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var form = $('audit-form'), input = $('audit-url'), err = $('audit-error');
  var progress = $('audit-progress'), result = $('audit-result');
  var data = null, site = null, unlocked = false, VISIBLE = 3;
  // Le rapport complet s'ouvre quand le visiteur laisse un courriel valide (ou arrive par le lien reçu par courriel).
  var courrielDonne = false, depuisCourriel = false, dernierCourriel = '';
  var NS = 'http://www.w3.org/2000/svg';
  var COLORS = ['#0E2A3B', '#FA7119', '#2D82AB', '#FEB412', '#19A9E0', '#9AAAB5'];
  var nf = new Intl.NumberFormat('fr-CA');
  var money = function (v) { return new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: v < 100 ? 2 : 0 }).format(v); };
  var short = function (v) { return v >= 1000 ? (Math.round(v / 100) / 10).toString().replace('.', ',') + ' k' : String(v); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  var svg = function (tag, attrs, text) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
  // Texte de remplacement pour les lignes floutées : la vraie donnée n'est pas dans la page avant le déblocage.
  var fake = function (n) { return '■■■■■■■■■■■■■■■■■■■■'.slice(0, n); };
  var isMobile = function () { return window.innerWidth < 600; };

  function showError(e, msg) { e.textContent = msg; e.hidden = !msg; }

  // Progression visible dès le clic : la première étape s'allume aussitôt, la barre avance en continu
  // (sans jamais atteindre 100 % avant la fin réelle), et les étapes suivantes s'allument pendant l'analyse.
  function progression() {
    var items = progress.querySelectorAll('.steps li'), fill = $('pbar-fill');
    var dernier = items.length - 1;
    var etape = 0, pct = 4, cible = 18, fini = false, minuteries = [], tBarre = null;
    function montrer() {
      items.forEach(function (li, k) { li.className = k < etape ? 'done' : (k === etape ? 'active' : ''); });
      fill.style.width = Math.round(pct) + '%';
    }
    // Rythme : les 3 premières étapes s'allument vite (0 s, 1 s, 2 s), les suivantes sont plus lentes.
    // La dernière s'allume seulement quand le vrai résultat arrive.
    function planifier(k, delai, nouvelleCible) {
      minuteries.push(setTimeout(function () {
        if (fini) return;
        etape = Math.min(k, dernier - 1); if (nouvelleCible) cible = nouvelleCible; montrer();
      }, delai));
    }
    montrer();
    planifier(1, 1000, 26);
    planifier(2, 2000, 34); minuteries.push(setTimeout(function () { if (!fini) { pct = Math.max(pct, 30); montrer(); } }, 2000));
    planifier(3, 10000, 62);
    planifier(4, 20000, 85);
    tBarre = setInterval(function () { if (fini) return; pct += (cible - pct) * 0.05 + 0.05; fill.style.width = Math.round(pct) + '%'; }, 300);
    function arreter() { fini = true; minuteries.forEach(clearTimeout); clearInterval(tBarre); }
    return {
      analyse: function () {},
      fin: function () {
        if (fini) return wait(0);
        arreter(); etape = dernier; pct = 96; montrer();
        return wait(700).then(function () {
          items.forEach(function (li) { li.className = 'done'; }); fill.style.width = '100%';
          return wait(350);
        });
      },
      stop: arreter
    };
  }

  var post = function (path, body) {
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); });
  };

  var lastUrl = '';
  // L'analyse guidée par l'IA est maintenant la version par défaut, rapport complet sans blocage.
  var IA = true;

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    showError(err, '');
    var url = input.value.trim();
    if (!url || url.indexOf('.') === -1) { showError(err, 'Entrez une adresse valide, par exemple : votresite.ca'); input.focus(); return; }
    lancer(url, '');
  });

  async function lancer(url, metier) {
    lastUrl = url;
    var btn = form.querySelector('button'), btnHtml = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '<span class="spin" aria-hidden="true"></span> Analyse en cours…';
    result.hidden = true; $('report').hidden = true; unlocked = false; $('unlock').classList.remove('done');
    $('unlock-fab').hidden = true; $('metier-form').hidden = true;
    $('p-site').textContent = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    progress.hidden = false;
    var prog = progression();
    progress.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try {
      // Version avec Claude (?ia=1) : comprendre le métier d'abord, puis guider Keyword Planner.
      var profil = null;
      if (IA && !metier) {
        try { var c = await post('/api/comprendre', { url: url }); if (c.ok && c.j.profil) profil = c.j.profil; } catch (e) {}
      }
      prog.analyse();
      var res = await post('/api/analyse', { url: url, metier: metier, profil: profil });
      // Le tri IA a manqué de temps : on réessaie une fois plutôt que d'afficher un rapport dégradé.
      if (IA && profil && res.ok && res.j && !res.j.empty && !(res.j.ia && res.j.ia.tri)) {
        try { var res2 = await post('/api/analyse', { url: url, metier: metier, profil: profil }); if (res2.ok && res2.j && res2.j.ia && res2.j.ia.tri) res = res2; } catch (e) {}
      }
      if (!res.ok) throw new Error(res.j.error || 'Erreur');
      if (res.j.empty) throw new Error(res.j.message);
      // Jamais de rapport dégradé : si l'IA n'a pas pu trier, on le dit plutôt que d'afficher de mauvais mots-clés.
      if (!(res.j.ia && res.j.ia.tri)) throw new Error("L'analyse est temporairement indisponible. Réessayez dans quelques minutes.");
      data = res.j; redac = null; redacEnCours = false;
      // Rapport complet : ouvert après le courriel. Sans courriel, le visiteur voit un aperçu.
      unlocked = depuisCourriel || courrielDonne;
      $('unlock').classList.add('done');
      await prog.fin();
      progress.hidden = true;
      render();
      result.hidden = false;
      $('unlock-fab').hidden = true;
      // Recommandations préparées d'avance : le courriel les contiendra et le déblocage sera instantané.
      lancerRedaction();
      result.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (ex) {
      prog.stop();
      progress.hidden = true;
      showError(err, ex.message || "L'analyse n'a pas pu aboutir. Réessayez dans un instant.");
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally { btn.disabled = false; btn.innerHTML = btnHtml; }
  }

  // Métier analysé : affiché en puces, corrigeable par le visiteur.
  function renderMetier() {
    var box = $('r-metier'); box.innerHTML = '';
    var list = (data.metier || []).slice(0, 6);
    if (!list.length) { box.appendChild(el('span', 'metier-none', 'déduit des recherches liées à votre site')); }
    list.forEach(function (m) { box.appendChild(el('span', 'chip metier-chip', m)); });
    $('metier-input').value = (data.metier || []).slice(0, 6).join(', ');
    if (data.ia && data.ia.profil) {
      var n = 'Analyse guidée par IA · ' + (data.ia.profil.metier || '');
      if (data.ia.tri) n += ' · ' + data.ia.rejetes + ' recherches hors sujet écartées';
      else n += ' · tri automatique indisponible';
      box.appendChild(el('span', 'metier-none', n));
    }
  }
  $('metier-edit').addEventListener('click', function () {
    var f = $('metier-form'); f.hidden = !f.hidden;
    if (!f.hidden) $('metier-input').focus();
  });
  $('metier-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('metier-input').value.trim();
    if (v.length < 3) { $('metier-input').focus(); return; }
    lancer(lastUrl, v);
  });

  function animateGauge(arc, label, target) {
    var t0 = Date.now();
    arc.style.transition = 'none'; arc.style.strokeDashoffset = '327';
    setTimeout(function () {
      arc.style.transition = 'stroke-dashoffset 1.2s cubic-bezier(.65,0,.35,1)';
      arc.style.strokeDashoffset = String(327 * (1 - target / 100));
    }, 60);
    var timer = setInterval(function () {
      var n = Math.round(target * Math.min(1, (Date.now() - t0) / 1200));
      label.textContent = n;
      if (n >= target) clearInterval(timer);
    }, 30);
  }

  // ---------- Graphes (SVG maison, sans librairie) ----------

  function seasonChart(box, months, peak, low) {
    box.innerHTML = '';
    var m = isMobile(), W = m ? 360 : 640, H = m ? 230 : 200, top = 22, bottom = 26, n = months.length, gap = m ? 5 : 10;
    var bw = (W - gap * (n - 1)) / n, max = Math.max.apply(null, months.map(function (m) { return m.recherches; })) || 1;
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H });
    s.appendChild(svg('line', { x1: 0, x2: W, y1: H - bottom, y2: H - bottom, stroke: '#DCE3E8' }));
    months.forEach(function (m, i) {
      var h = Math.max(3, Math.round((m.recherches / max) * (H - top - bottom)));
      var x = i * (bw + gap), y = H - bottom - h;
      var fill = m.mois === peak ? '#FA7119' : m.mois === low ? '#9AAAB5' : '#2D82AB';
      s.appendChild(svg('rect', { x: x, y: y, width: bw, height: h, rx: 4, fill: fill }));
      var lab = svg('text', { x: x + bw / 2, y: y - 6, 'text-anchor': 'middle', 'class': 'v' }, short(m.recherches));
      lab.style.fontSize = isMobile() ? '9px' : '11px';
      s.appendChild(lab);
      s.appendChild(svg('text', { x: x + bw / 2, y: H - 8, 'text-anchor': 'middle' }, isMobile() ? m.mois.charAt(0).toUpperCase() : m.mois.replace('.', '')));
    });
    box.appendChild(s);
    box.setAttribute('aria-label', 'Recherches par mois. Mois le plus fort : ' + peak + '. Mois le plus faible : ' + low + '.');
  }

  function donut(box, items, center, centerSub) {
    box.innerHTML = '';
    if (!items || !items.length) { box.appendChild(el('p', 'chart-empty', 'Pas assez de données pour ce graphe.')); return false; }
    var wrap = el('div', 'donut-wrap');
    var s = svg('svg', { viewBox: '0 0 120 120', role: 'img', 'aria-label': items.map(function (it) { return it.nom + ' ' + it.part + ' %'; }).join(', ') });
    var r = 46, c = 2 * Math.PI * r, off = 0;
    s.appendChild(svg('circle', { cx: 60, cy: 60, r: r, fill: 'none', stroke: '#EAF1F5', 'stroke-width': 18 }));
    items.forEach(function (it, i) {
      var len = Math.max(0, (it.part / 100) * c - 1.5);
      s.appendChild(svg('circle', { cx: 60, cy: 60, r: r, fill: 'none', stroke: it.color || COLORS[i % COLORS.length], 'stroke-width': 18,
        'stroke-dasharray': len + ' ' + (c - len), 'stroke-dashoffset': -off, transform: 'rotate(-90 60 60)' }));
      off += (it.part / 100) * c;
    });
    s.appendChild(svg('text', { x: 60, y: 62, 'text-anchor': 'middle', 'class': 'center' }, center));
    s.appendChild(svg('text', { x: 60, y: 76, 'text-anchor': 'middle', 'class': 'center-sub' }, centerSub));
    wrap.appendChild(s);
    var ul = el('ul', 'legend');
    items.forEach(function (it, i) {
      var li = el('li'), sw = el('i'); sw.style.background = it.color || COLORS[i % COLORS.length];
      li.appendChild(sw); li.appendChild(el('span', '', it.nom)); li.appendChild(el('b', '', it.part + ' %'));
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    box.appendChild(wrap);
    return true;
  }

  function hbars(box, items) {
    box.innerHTML = '';
    if (!items || !items.length) { box.appendChild(el('p', 'chart-empty', 'Pas assez de données pour ce graphe.')); return; }
    var max = Math.max.apply(null, items.map(function (it) { return it.part; })) || 1;
    var wrap = el('div', 'hbars');
    items.forEach(function (it) {
      var row = el('div', 'hbar'), track = el('span', 'track'), bar = el('i');
      bar.style.width = Math.max(2, Math.round((it.part / max) * 100)) + '%';
      track.appendChild(bar);
      row.appendChild(el('em', '', it.nom));
      row.appendChild(track); row.appendChild(el('b', '', it.part + ' %'));
      wrap.appendChild(row);
    });
    box.appendChild(wrap);
  }

  // Les 10 recherches principales du métier, avec leur volume mensuel.
  function renderTopKw(list) {
    var box = $('c-topkw'); box.innerHTML = '';
    var rows = list.slice(0, 10);
    if (!rows.length) { box.appendChild(el('p', 'chart-empty', 'Pas assez de recherches pour ce métier.')); return; }
    var max = Math.max.apply(null, rows.map(function (k) { return k.volume; })) || 1;
    var wrap = el('div', 'hbars');
    var head = el('div', 'hbar hbar-head'); ['Recherche', '', 'Par mois', 'Concurrence'].forEach(function (t) { head.appendChild(el('span', '', t)); }); wrap.appendChild(head);
    rows.forEach(function (k) {
      var row = el('div', 'hbar'), track = el('span', 'track'), bar = el('i');
      bar.style.width = Math.max(2, Math.round((k.volume / max) * 100)) + '%';
      track.appendChild(bar);
      var nom = el('em', '', k.mot); if (k.langue === 'en') { var t = el('small', 'lang-tag', 'EN'); nom.appendChild(t); }
      row.appendChild(nom); row.appendChild(track); row.appendChild(el('b', '', nf.format(k.volume)));
      var bg = badge(k.concurrence); if (k.concurrence === 'Élevée') bg.textContent = 'Forte';
      var c = el('span', 'kw-comp'); c.appendChild(bg); row.appendChild(c);
      wrap.appendChild(row);
    });
    box.appendChild(wrap);
  }

  // Concurrents : recherches sur leur nom (3 premiers) face à celles sur le nom du prospect.
  function renderRivaux(r) {
    var box = $('c-rivaux'); box.innerHTML = '';
    var rows = (r.concurrents || []).slice(0, 3).map(function (c) { return { nom: c.nom, v: c.recherches }; });
    if (!rows.length) { box.appendChild(el('p', 'chart-empty', 'Google ne montre pas de concurrent direct par nom de marque ici. Les annonces affichées dans votre région se regardent dans l’audit complet.')); $('c-rivaux-note').textContent = ''; return; }
    rows.push({ nom: 'Vous (' + data.site + ')', v: r.recherchesMarque || 0, me: true });
    var max = Math.max.apply(null, rows.map(function (x) { return x.v; })) || 1;
    var wrap = el('div', 'hbars');
    rows.forEach(function (x) {
      var row = el('div', 'hbar' + (x.me ? ' me' : '')), track = el('span', 'track'), bar = el('i');
      bar.style.width = Math.max(2, Math.round((x.v / max) * 100)) + '%';
      track.appendChild(bar);
      row.appendChild(el('em', '', x.nom)); row.appendChild(track); row.appendChild(el('b', '', nf.format(x.v)));
      wrap.appendChild(row);
    });
    box.appendChild(wrap);
    $('c-rivaux-note').textContent = 'Plus une marque est cherchée par son nom, plus elle capte de clics sans payer. La liste complète est dans le rapport.';
  }

  // ---------- Blocs verrouillés ----------

  function lockTag(n, label) {
    return el('span', 'lock-tag', n > 0 ? '+ ' + n + ' ' + label + ' · rapport complet' : 'Rapport complet');
  }

  function rankList(ol, items, opts) {
    ol.innerHTML = '';
    if (!items.length) { var e = el('li', 'more-row', opts.empty); e.style.gridTemplateColumns = '1fr'; ol.appendChild(e); return; }
    var max = items[0].value || 1;
    (unlocked ? items : items.slice(0, VISIBLE)).forEach(function (it) {
      var li = el('li');
      li.appendChild(el('b', '', it.name));
      li.appendChild(el('small', '', it.label));
      if (opts.bars) { var bar = el('i'); bar.style.width = Math.max(6, Math.round((it.value / max) * 100)) + '%'; li.appendChild(bar); }
      ol.appendChild(li);
    });
    if (unlocked) return;
    var hidden = Math.max(0, items.length - VISIBLE);
    for (var i = 0; i < Math.min(hidden || 2, opts.ghosts || 3); i++) {
      var g = el('li', 'locked');
      g.appendChild(el('b', '', fake(10 + (i * 5) % 8)));
      g.appendChild(el('small', '', fake(6)));
      ol.appendChild(g);
    }
    var t = el('li', 'more-row lock-line'); t.style.gridTemplateColumns = '1fr';
    t.appendChild(lockTag(hidden, opts.unit)); ol.appendChild(t);
  }

  function badge(level) {
    var cls = { 'Faible': 'b-faible', 'Moyenne': 'b-moyenne', 'Élevée': 'b-elevee' }[level] || '';
    return el('span', 'badge ' + cls, level);
  }
  function cpcText(k) { return k.cpcBas !== null ? money(k.cpcBas) + ' – ' + money(k.cpcHaut) : '—'; }

  function renderKeywords(list) {
    var tb = $('r-kw'); tb.innerHTML = '';
    (unlocked ? list : list.slice(0, VISIBLE)).forEach(function (k) {
      var tr = el('tr');
      tr.appendChild(el('td', '', k.mot));
      tr.appendChild(el('td', '', nf.format(k.volume)));
      tr.appendChild(el('td', '', cpcText(k)));
      var td = el('td'); td.appendChild(badge(k.concurrence)); tr.appendChild(td);
      tb.appendChild(tr);
    });
    if (!unlocked) {
      var hidden = Math.max(0, list.length - VISIBLE);
      for (var i = 0; i < Math.min(hidden, 4); i++) {
        var tr = el('tr', 'locked');
        [14 + (i * 3) % 6, 5, 12, 7].forEach(function (n) { tr.appendChild(el('td', '', fake(n))); });
        tb.appendChild(tr);
      }
      var trTag = el('tr'), tdTag = el('td'); tdTag.colSpan = 4; tdTag.className = 'lock-line';
      tdTag.appendChild(lockTag(hidden, 'mots-clés')); trTag.appendChild(tdTag); tb.appendChild(trTag);
    }
    var top = list.filter(function (k) { return k.cpcBas !== null; })[0];
    $('r-hook').textContent = top
      ? '« ' + top.mot + ' » : ' + nf.format(top.volume) + ' recherches par mois, et un clic vaut ' + cpcText(top) + '.'
      : 'Ce que vos clients tapent sur Google';
  }

  function renderScenarios(list) {
    var box = $('r-scen'); box.innerHTML = '';
    var NOMS = ['Démarrage', 'Croissance', 'Accélération'];
    var mid = list.length > 1 ? 1 : 0;
    list.forEach(function (sc, i) {
      var visible = unlocked || i === mid;
      var card = el('div', 'card scen ' + (i === mid ? 'card-dark' : 'card-muted') + (visible ? '' : ' scen-locked'));
      var inner = el('div', 'inner');
      inner.appendChild(el('span', 'scen-tag', NOMS[i] || 'Scénario'));
      inner.appendChild(el('span', 'amount', visible ? money(sc.budget) + ' / mois' : fake(8)));
      var dl = el('dl');
      [['Clics estimés', visible ? nf.format(sc.clics) : fake(4)],
       ['Impressions', visible ? nf.format(sc.impressions) : fake(5)],
       ['Coût par clic moyen', visible ? money(sc.cpc) : fake(5)],
       ['Dépense réelle prévue', visible ? money(sc.cout) : fake(5)]].forEach(function (p) {
        dl.appendChild(el('dt', '', p[0])); dl.appendChild(el('dd', '', p[1]));
      });
      inner.appendChild(dl);
      card.appendChild(inner);
      if (!visible) card.appendChild(lockTag(0));
      box.appendChild(card);
    });
    var g = list[mid];
    $('r-scen-note').textContent = g && g.source === 'google'
      ? 'Prévisions Google Ads sur les 30 prochains jours, stratégie « Maximiser les clics », sur vos 20 mots-clés principaux.'
      : 'Estimation à partir du coût par clic moyen de votre secteur.';
    if (g) {
      $('r-clics').textContent = nf.format(g.clics);
      $('r-clics-sub').textContent = 'avec ' + money(g.budget) + ' par mois';
    }
  }

  function render() {
    var a = data.apercu, r = data.rapport, gr = data.graphes || {};
    renderMetier();
    var modeIA = Boolean(data.ia && data.ia.tri);
    result.classList.toggle('mode-ia', modeIA);
    if (modeIA) {
      renderIA();
    }
    $('r-site').textContent = data.site;
    $('r-title').textContent = 'Le marché de votre secteur : ' + data.site;
    $('r-vol').textContent = nf.format(a.recherchesMois);
    var lg = a.langues || {};
    $('r-vol-sub').textContent = lg.en ? 'français ' + nf.format(lg.fr) + ' · anglais ' + nf.format(lg.en) : 'sur les mots-clés de votre secteur au Québec';
    $('c-topkw-note').textContent = lg.en
      ? 'Recherches mensuelles moyennes sur Google au Québec, en français et en anglais (EN).'
      : 'Recherches mensuelles moyennes sur Google au Québec. Aucune version anglaise du site trouvée : le marché anglophone n’est pas inclus.';
    $('r-cpc').textContent = money(a.cpcMoyen);
    $('r-comp').textContent = a.concurrence;
    $('r-comp-sub').textContent = 'indice ' + a.concurrenceIndice + ' / 100 sur ces recherches';

    seasonChart($('c-season'), r.saisonnalite, r.moisFort, r.moisFaible);
    $('r-season-note').textContent = 'Pic en ' + r.moisFort.replace(/\.$/, '') + ', creux en ' + r.moisFaible.replace(/\.$/, '') + '. Le budget doit suivre cette courbe.';
    renderRivaux(r);
    renderTopKw(r.motsCles || []);

    renderScenarios(data.scenarios || []);
    renderKeywords(r.motsCles);

    var comps = r.concurrents || [];
    $('r-comp-title').textContent = comps.length ? 'Qui capte les recherches de votre secteur' : 'Pas de concurrent direct par nom de marque';
    rankList($('r-comp-list'), comps.map(function (c) { return { name: c.nom, value: c.recherches, label: nf.format(c.recherches) + '/mois' }; }),
      { bars: true, unit: 'concurrents', empty: "Personne n'a imposé son nom dans vos recherches : le terrain est libre." });
    $('r-comp-note').textContent = comps.length ? 'Recherches mensuelles sur leur nom au Québec.' : '';
    rankList($('r-reg'), (data.regions || []).map(function (g) { return { name: g.ville, value: g.recherches, label: nf.format(g.recherches) + '/mois' }; }),
      { bars: true, unit: 'villes', empty: 'Répartition par ville disponible lors de l’appel.' });
    rankList($('r-opp'), (r.opportunites || []).map(function (k) { return { name: k.mot, value: k.volume, label: nf.format(k.volume) + '/mois · ' + (k.cpcBas !== null ? money(k.cpcBas) : '—') }; }),
      { bars: false, unit: 'opportunités', ghosts: 4, empty: 'Pas d’opportunité peu disputée repérée : votre secteur est très concurrentiel.' });

    var f = $('lead-form').elements;
    f.namedItem('site').value = data.site; f.namedItem('score').value = a.score;
    f.namedItem('recherches').value = a.recherchesMois; f.namedItem('cpc').value = a.cpcMoyen;
    f.namedItem('concurrence').value = a.concurrence;
    f.namedItem('metier').value = (data.metier || []).slice(0, 6).join(', ');
    if (modeIA) $('r-title').textContent = 'Analyse Opportunité Google Ads : ' + data.site;
  }


  // ===== Rapport guidé par l'IA (?ia=1) : même structure que les audits manuels =====
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var redac = null, redacEnCours = false;
  function tag(c) { var k = c === 'Faible' ? 'f' : c === 'Moyenne' ? 'm' : 'e'; return '<span class="ria-tag ria-' + k + '">' + esc(c) + '</span>'; }
  function cpcR(k) { return k.cpcBas !== null && k.cpcBas !== undefined ? money(k.cpcBas) + ' – ' + money(k.cpcHaut) : '—'; }
  // Volume en fourchette : Google donne des moyennes arrondies, une fourchette est plus honnête qu'un chiffre précis.
  function sig2(n) { if (n < 100) return Math.round(n / 5) * 5; var d = Math.pow(10, Math.floor(Math.log10(n)) - 1); return Math.round(n / d) * d; }
  function fourch(n) {
    n = Number(n) || 0; if (n <= 0) return '0';
    var bas = sig2(n * 0.9), haut = sig2(n * 1.1); if (haut <= bas) haut = bas + (n < 100 ? 5 : 0);
    return nf.format(bas) + ' – ' + nf.format(haut);
  }
  function sec(n, titre, corps) { return '<h3 class="ria-h"><span>' + n + '</span>' + esc(titre) + '</h3>' + corps; }
  function verrou(titre) {
    return '<div class="ria-card ria-lock"><p>' + esc(titre) + '</p><p class="ria-blur">■■■■■■■■■■ ■■■■■■ ■■■■■■■■■■■■ ■■■■■■■ ■■■■■■■■■ ■■■■■■■■■■■■■■ ■■■■■ ■■■■■■■■■■</p>' +
      '<button type="button" class="btn btn-orange btn-sm ria-unlock">🔒 Débloquer avec votre courriel</button></div>';
  }
  function chiffresPourRedaction() {
    var r = data.rapport, ia = data.ia;
    return { total: data.apercu.recherchesMois, cpcMoyen: data.apercu.cpcMoyen, concurrence: data.apercu.concurrence, services: ia.services, motsCles: r.motsCles,
      ecartes: ia.ecartes, moisFort: r.moisFort, moisFaible: r.moisFaible, regions: data.regions, marque: r.recherchesMarque };
  }
  async function lancerRedaction() {
    if (redac || redacEnCours || !data || !data.ia) return;
    redacEnCours = true;
    try {
      var r = await post('/api/rediger', { profil: data.ia.profil, chiffres: chiffresPourRedaction(), site: data.site });
      redac = r.ok ? r.j : { erreur: true };
    } catch (e) { redac = { erreur: true }; }
    redacEnCours = false;
    renderIA();
  }
  // Boutons « Recevoir par courriel » et « Enregistrer en PDF » : en haut, au milieu et en bas du rapport.
  function barre() {
    return '<div class="ria-actions"><button type="button" class="btn btn-orange btn-sm ria-pdf">⬇ Enregistrer en PDF</button>' +
      '<button type="button" class="btn btn-outline btn-sm ria-mail">✉ Me l\'envoyer par courriel</button></div>';
  }
  function enteteImpression() {
    var d = new Date(data.cache || Date.now()).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' });
    return '<div class="print-only"><b>Expert 360</b> · expert-360.ca · Rapport Google Ads : ' + esc(data.site) + ' · ' + esc(d) + '</div>';
  }
  // ===== Stratégie recommandée =====
  function plage(a, b, suffixe) { suffixe = suffixe || ''; return (a === b ? nf.format(a) : nf.format(a) + ' à ' + nf.format(b)) + suffixe; }
  function strategieHtml(st) {
    if (!st) return '';
    var v = st.verdict, hy = st.hypotheses || {};
    var h = '<div class="ria-card ria-feu ria-feu-' + esc(v.feu) + '"><p class="ria-feu-titre">' + esc(v.titre) + '</p><ul>' +
      v.raisons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul></div>';
    var camps = (st.architecture && st.architecture.campagnes) || [];
    var arch = '<div class="ria-card"><table><tr><th>Campagne</th><th>Langue</th><th class="n">Recherches / mois</th><th>Groupes d’annonces</th><th>Lancement</th></tr>' +
      camps.map(function (c) {
        return '<tr><td><b>' + esc(c.nom) + '</b>' + (c.note ? '<div class="ria-note">' + esc(c.note) + '</div>' : '') + '</td><td>' + (c.langue === 'en' ? 'Anglais' : 'Français') + '</td><td class="n">' + nf.format(c.volume) + '</td><td class="ria-ex">' + esc((c.groupes || []).join(' · ')) + '</td><td>' + esc(c.palier || '') + '</td></tr>';
      }).join('') + '</table></div>';
    var pal = '<div class="ria-paliers">' + st.paliers.map(function (p, i) {
      return '<div class="ria-palier' + (i === 1 ? ' ria-palier-mid' : '') + '"><span class="ria-palier-nom">' + esc(p.nom) + '</span>' +
        '<b class="ria-palier-budget">' + nf.format(p.budget) + ' $<small> / mois</small></b>' +
        '<ul><li><b>' + plage(p.clics[0], p.clics[1]) + '</b> clics qualifiés</li>' +
        '<li><b>' + plage(p.leads[0], p.leads[1]) + '</b> contacts (formulaires et appels)</li>' +
        '<li>Coût par contact : <b>' + (p.cpl[0] && p.cpl[1] ? plage(p.cpl[0], p.cpl[1], ' $') : '–') + '</b></li>' +
        '<li class="ria-note">' + p.campagnes + ' campagne' + (p.campagnes > 1 ? 's' : '') + '</li></ul>' +
        (p.plafond ? '<p class="ria-note">Le marché est presque couvert : dépenser plus ne donnerait pas beaucoup plus de clics.</p>' : '') + '</div>';
    }).join('') + '</div>';
    var tc = hy.tauxConv || [0, 0];
    var hyp = '<p class="ria-note">Hypothèses de calcul : CPC moyen ' + String(hy.cpc).replace('.', ',') + ' $ (± ' + Math.round((hy.margeCpc || 0.1) * 100) + ' %), ' + Math.round((hy.ctr || 0) * 100) + ' % des affichages cliqués, ' +
      Math.round(tc[0] * 100) + ' à ' + Math.round(tc[1] * 100) + ' % des clics qui deviennent un contact, 1 contact sur ' + Math.round(1 / (hy.closing || 0.2)) + ' qui devient client. Ce sont des estimations prudentes, pas des promesses : elles se précisent avec les vraies données de votre compte.</p>';
    return sec('06', 'Stratégie recommandée', '<h4 class="ria-h4">Est-ce que Google Ads vaut le coup ?</h4>' + h +
      '<h4 class="ria-h4">Architecture recommandée</h4>' + arch +
      '<h4 class="ria-h4">Trois paliers de budget</h4>' + pal + hyp);
  }
  // Fin du rapport : deux actions simples, courriel et réservation.
  function finHtml() {
    var mail = courrielDonne
      ? '<p class="ria-ok">✓ Rapport envoyé à ' + esc(dernierCourriel) + '. S’il n’arrive pas dans quelques minutes, vérifiez vos courriels indésirables.</p>'
      : '<form class="ria-inline-mail" novalidate><label for="ria-inline-email"><b>Recevez ce rapport par courriel</b></label>' +
        '<div class="ria-inline-row"><input id="ria-inline-email" class="ria-inline-email" type="email" autocomplete="email" placeholder="nom@entreprise.ca" required>' +
        '<input type="text" class="ria-hp" name="bot" tabindex="-1" autocomplete="off" aria-hidden="true">' +
        '<button type="submit" class="btn btn-outline btn-sm">Recevoir le rapport</button></div><p class="audit-error ria-inline-err" role="alert" hidden></p></form>';
    return '<div class="ria-card ria-fin">' + mail +
      '<div class="ria-fin-rdv"><p><b>Ces chiffres vous parlent ?</b> On regarde ensemble comment les appliquer à votre entreprise.</p>' +
      '<a class="btn btn-orange" href="https://calendly.com/lamri-l8ih/30min" target="_blank" rel="noopener">Réserver une session</a></div></div>';
  }
  async function envoyerInline(e) {
    e.preventDefault();
    var f = e.target, champ = f.querySelector('.ria-inline-email'), err = f.querySelector('.ria-inline-err'), btn = f.querySelector('button');
    err.hidden = true;
    var v = champ.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { err.textContent = 'Entrez une adresse courriel valide, par exemple : nom@entreprise.ca'; err.hidden = false; champ.focus(); return; }
    btn.disabled = true; btn.textContent = 'Envoi en cours…';
    try {
      var t0 = Date.now(); while (redacEnCours && Date.now() - t0 < 15000) await wait(300);
      var r = await post('/api/envoyer', { courriel: v, site: data.site, bot: f.querySelector('.ria-hp').value });
      if (!r.ok) throw new Error((r.j && r.j.error) || "L'envoi n'a pas fonctionné. Réessayez dans un instant.");
      courrielDonne = true; dernierCourriel = v; unlocked = true;
      renderIA();
    } catch (ex) {
      err.textContent = ex instanceof SyntaxError ? "L'envoi n'a pas fonctionné. Réessayez dans un instant." : (ex.message || "L'envoi n'a pas fonctionné. Réessayez dans un instant.");
      err.hidden = false; btn.disabled = false; btn.textContent = 'Recevoir le rapport';
    }
  }
  function renderIA() {
    var box = $('rapport-ia'); if (!box || !data || !data.ia) return;
    var ia = data.ia, p = ia.profil, a = data.apercu, r = data.rapport, h = '';
    var services = ia.services || [], kws = r.motsCles || [];
    h += enteteImpression() + barre();
    // 01 · Le métier
    var moitie = Math.ceil(p.services.length / 2);
    var liste = function (arr) { return '<ul>' + arr.map(function (x) { return '<li>' + esc(x.nom) + '</li>'; }).join('') + '</ul>'; };
    h += sec('01', 'Le métier', '<div class="ria-card"><p><b>Ce que ' + esc(p.entreprise || data.site) + ' vend :</b> ' + esc(p.metier) + (p.zone ? ', ' + esc(p.zone) : '') + '.</p>' +
      (p.clientele ? '<p class="ria-note">Clientèle : ' + esc(p.clientele) + '</p>' : '') +
      '<div class="ria-2col"><div>' + liste(p.services.slice(0, moitie)) + '</div><div>' + liste(p.services.slice(moitie)) + '</div></div>' +
      (p.atouts && p.atouts.length ? '<p class="ria-note"><b>Atouts à mettre en avant dans les annonces :</b> ' + esc(p.atouts.join(' · ')) + '</p>' : '') + '</div>');
    // 02 · Le marché
    var s0 = services[0];
    var aFort = services.some(function (x) { return x.volumeIntentionForte != null; });
    var totSv = services.reduce(function (t, x) { return t + x.volume; }, 0), fortSv = services.reduce(function (t, x) { return t + (x.volumeIntentionForte || 0); }, 0);
    if (aFort) s0 = services.slice().sort(function (x, y) { return (y.volumeIntentionForte || 0) - (x.volumeIntentionForte || 0); })[0];
    h += sec('02', 'Le marché sur Google', '<div class="ria-kpis">' +
      (aFort && fortSv > 0
        ? '<div class="ria-kpi"><b>' + fourch(fortSv) + '</b><small>recherches par mois où la personne veut acheter ou demander un prix, sur ' + fourch(totSv) + ' liées aux services</small></div>'
        : '<div class="ria-kpi"><b>' + fourch(a.recherchesMois) + '</b><small>recherches par mois réellement liées aux services</small></div>') +
      (s0 ? '<div class="ria-kpi"><b>' + fourch(aFort ? (s0.volumeIntentionForte || 0) : s0.volume) + '</b><small>pour « ' + esc(s0.nom) + ' », ' + (aFort ? 'le plus gros volume à forte intention' : 'le plus gros volume') + '</small></div>' : '') +
      '<div class="ria-kpi"><b>' + money(a.cpcMoyen) + '</b><small>coût par clic moyen, concurrence ' + esc(a.concurrence.toLowerCase()) + '</small></div>' +
      '<div class="ria-kpi"><b>' + nf.format(r.recherchesMarque || 0) + '</b><small>recherches sur la marque</small></div></div>' +
      '<div class="ria-card"><table><tr><th>Service</th><th class="n">Recherches par mois</th>' + (aFort ? '<th class="n">Dont intention forte</th>' : '') + '<th class="ria-ex">Exemples de recherches</th></tr>' +
      services.map(function (x) { return '<tr><td><b>' + esc(x.nom) + '</b></td><td class="n">≈ ' + nf.format(x.volume) + '</td>' + (aFort ? '<td class="n"><b>≈ ' + nf.format(x.volumeIntentionForte || 0) + '</b></td>' : '') + '<td class="ria-note ria-ex">' + esc(x.recherches.join(', ')) + '</td></tr>'; }).join('') + '</table></div>' +
      '');
    // 03 · Les recherches principales
    var max = Math.max.apply(null, kws.map(function (k) { return k.volume; }).concat([1]));
    var vis = kws;
    h += sec('03', 'Les recherches principales liées au métier', '<div class="ria-card"><table><tr><th>Recherche</th><th class="n">Volume</th><th class="ria-barcol"></th><th class="n">CPC (fourchette)</th><th>Concurrence</th></tr>' +
      vis.map(function (k) { return '<tr><td>' + esc(k.mot) + (k.langue === 'en' ? ' <span class="ria-en">EN</span>' : '') + '</td><td class="n">' + nf.format(k.volume) + '</td><td><div class="ria-bar" style="width:' + Math.max(2, Math.round(k.volume / max * 100)) + '%"></div></td><td class="n">' + cpcR(k) + '</td><td>' + tag(k.concurrence) + '</td></tr>'; }).join('') +
      '</table></div>');
    // 04 · Saisonnalité et régions
    var ms = r.saisonnalite || [], mx = Math.max.apply(null, ms.map(function (m) { return m.recherches; }).concat([1]));
    var regs = (data.regions || []).slice(0, 6), rmax = regs.length ? regs[0].recherches : 1;
    h += sec('04', 'Saisonnalité et régions', '<div class="ria-card"><b>Recherches liées aux services, par mois</b><div class="ria-chart">' +
      ms.map(function (m) { var v = m.recherches; return '<div><em>' + (v >= 1000 ? (Math.round(v / 100) / 10).toString().replace('.', ',') + 'k' : v) + '</em><i' + (v >= mx * 0.75 ? ' class="hi"' : '') + ' style="height:' + Math.max(3, Math.round(v / mx * 100)) + '%"></i>' + esc(m.mois) + '</div>'; }).join('') +
      '</div><p class="ria-note">Pic en ' + esc(r.moisFort.replace(/\.$/, '')) + ', creux en ' + esc(r.moisFaible.replace(/\.$/, '')) + '. Le budget doit suivre cette courbe.</p></div>' +
      (regs.length ? '<div class="ria-card"><b>Où ça cherche</b><table>' + regs.map(function (g) { return '<tr><td>' + esc(g.ville) + '</td><td class="n">' + nf.format(g.recherches) + '</td><td style="width:55%"><div class="ria-bar" style="width:' + Math.max(3, Math.round(g.recherches / rmax * 100)) + '%"></div></td></tr>'; }).join('') + '</table></div>' : ''));
    h += barre();
    // 05 · Ce que je remarque (après le courriel)
    if (!redac) {
      h += sec('05', 'Ce que je remarque', '<div class="ria-card"><p class="ria-note">Rédaction des recommandations en cours…</p></div>');
    } else if (redac.erreur) {
      h += sec('05', 'Ce que je remarque', '<div class="ria-card"><p class="ria-note">Les recommandations n’ont pas pu être rédigées. Réservez un appel : on vous les présente de vive voix.</p></div>');
    } else {
      h += sec('05', 'Ce que je remarque', '<div class="ria-card"><ul>' + redac.observations.map(function (o) { return '<li><b>' + esc(o.titre) + '</b> ' + esc(o.texte) + '</li>'; }).join('') +
        ((redac.negatifs || []).length ? '<li><b>Mots-clés négatifs dès le départ :</b> ' + esc(redac.negatifs.join(', ')) + '.</li>' : '') + '</ul></div>');
    }
    // 06 · Stratégie recommandée : verdict, architecture, 3 paliers (tout est visible)
    h += strategieHtml(data.strategie);
    // 07 · Méthode et limites
    var en = (a.langues || {}).en;
    var memo = data.cache ? ' Analyse du ' + new Date(data.cache).toLocaleDateString('fr-CA', { day: 'numeric', month: 'long', year: 'numeric' }) + ', conservée 30 jours pour que les résultats restent comparables.' : '';
    h += sec(data.strategie ? '07' : '06', 'Méthode et limites', '<div class="ria-card ria-note"><p><b>Zone et langues :</b> Québec, ' + esc(data.langue || 'français') + '.' + memo + '</p><p><b>Méthode :</b> le site a été lu pour comprendre le métier et les services. Google Keyword Planner a ensuite été interrogé service par service (compte gestionnaire Expert 360), et seules les recherches liées aux services ont été gardées.</p>' +
      '<p><b>Limites :</b> les volumes sont des moyennes arrondies de Google sur 12 mois, au Québec. Les coûts par clic sont des fourchettes pour une annonce en haut de page. ' + (en ? 'Les recherches en anglais sont incluses. ' : 'Les recherches en anglais ne sont pas incluses. ') + 'L’historique Google Ads de l’entreprise, s’il existe, n’a pas été consulté.</p></div>');
    h += finHtml();
    h += '<p class="ria-foot">Préparé par Expert 360 · expert-360.ca</p>';
    var gardeCourriel = box.querySelector('.ria-inline-email'), valeurGardee = gardeCourriel ? gardeCourriel.value : '';
    box.innerHTML = h;
    var champ = box.querySelector('.ria-inline-email'); if (champ && valeurGardee) champ.value = valeurGardee;
    var fi = box.querySelector('.ria-inline-mail'); if (fi) fi.addEventListener('submit', envoyerInline);
    Array.prototype.forEach.call(box.querySelectorAll('.ria-mail'), function (b) { b.addEventListener('click', ouvrirCourriel); });
    Array.prototype.forEach.call(box.querySelectorAll('.ria-pdf'), function (b) { b.addEventListener('click', imprimer); });
    Array.prototype.forEach.call(box.querySelectorAll('.ria-unlock'), function (b) { b.addEventListener('click', ouvrirCourriel); });
    if (unlocked) lancerRedaction();
  }

  // ===== Recevoir le rapport par courriel / l'enregistrer en PDF =====
  var dlg = $('mail-dialog'), mf = $('mail-form'), me = $('mail-error');
  function ouvrirCourriel() {
    showError(me, ''); $('mail-ok').hidden = true; $('mail-champs').hidden = false; $('mail-fin').hidden = true;
    $('mail-title').textContent = 'Recevez le rapport par courriel';
    $('mail-intro').textContent = 'Nous vous envoyons le résumé et le lien du rapport complet, conservé 30 jours.';
    $('mail-send').textContent = 'Envoyer le rapport';
    if (dernierCourriel && !$('mail-email').value) $('mail-email').value = dernierCourriel;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    setTimeout(function () { $('mail-email').focus(); }, 60);
  }
  function fermerCourriel() {
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
    if (debloqueIci) { debloqueIci = false; $('rapport-ia').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }
  var debloqueIci = false;
  function imprimer() {
    var t = document.title, rendre = function () { document.title = t; window.removeEventListener('afterprint', rendre); };
    if (data) document.title = 'Rapport Google Ads - ' + data.site;
    window.addEventListener('afterprint', rendre);
    setTimeout(rendre, 4000);
    window.print();
  }
  $('mail-cancel').addEventListener('click', fermerCourriel);
  $('mail-close').addEventListener('click', fermerCourriel);
  dlg.addEventListener('click', function (e) { if (e.target === dlg) fermerCourriel(); });
  mf.addEventListener('submit', async function (e) {
    e.preventDefault(); showError(me, '');
    var v = $('mail-email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { showError(me, 'Entrez une adresse courriel valide, par exemple : nom@entreprise.ca'); $('mail-email').focus(); return; }
    var btn = $('mail-send'); btn.disabled = true; btn.textContent = 'Envoi en cours…';
    try {
      // Si les recommandations sont encore en préparation, on les attend un peu pour qu'elles soient dans le courriel.
      var t0 = Date.now(); while (redacEnCours && Date.now() - t0 < 15000) await wait(300);
      var r = await post('/api/envoyer', { courriel: v, site: data.site, bot: $('mail-bot').value });
      if (!r.ok) throw new Error((r.j && r.j.error) || "L'envoi n'a pas fonctionné. Réessayez dans un instant.");
      $('mail-champs').hidden = true;
      var etaitVerrouille = false;
      courrielDonne = true; dernierCourriel = v; unlocked = true; debloqueIci = etaitVerrouille;
      $('mail-ok').textContent = (etaitVerrouille ? 'Merci ! Votre rapport complet est maintenant affiché. ' : '') + 'Nous l\'avons envoyé à ' + v + '. S\'il n\'arrive pas dans quelques minutes, vérifiez vos courriels indésirables.';
      $('mail-ok').hidden = false; $('mail-fin').hidden = false;
      $('mail-close').textContent = etaitVerrouille ? 'Voir le rapport' : 'Fermer';
      renderIA();
    } catch (ex) {
      showError(me, ex instanceof SyntaxError ? "L'envoi n'a pas fonctionné. Réessayez dans un instant." : (ex.message || "L'envoi n'a pas fonctionné. Réessayez dans un instant."));
    } finally { btn.disabled = false; btn.textContent = 'Envoyer le rapport'; }
  });

  $('lead-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var lf = e.target, le = $('lead-error');
    showError(le, '');
    if (!lf.checkValidity()) { lf.reportValidity(); return; }
    var btn = lf.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      var r = await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(new FormData(lf)).toString() });
      if (!r.ok) throw new Error();
      unlocked = true;
      $('unlock-fab').hidden = true;
      render();
      var rm = data.rapport.recherchesMarque;
      $('r-brand').textContent = rm > 0
        ? 'Votre nom est déjà cherché environ ' + nf.format(rm) + ' fois par mois : protégez-le avec une campagne de marque.'
        : "Votre nom d'entreprise est encore peu cherché sur Google : la pub peut accélérer votre notoriété.";
      $('unlock').classList.add('done');
      $('report').hidden = false;
      ((data.ia && data.ia.tri) ? $('rapport-ia') : $('r-scen')).scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (ex) {
      showError(le, "L'envoi n'a pas fonctionné. Vérifiez votre courriel et réessayez.");
    } finally { btn.disabled = false; }
  });

  // Le bouton flottant s'efface quand la carte de déblocage est à l'écran.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (en) { $('unlock-fab').style.visibility = en[0].isIntersecting ? 'hidden' : ''; })
      .observe($('unlock'));
  }

  $('unlock-fab').addEventListener('click', function () {
    $('unlock').scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(function () { $('lead-email').focus({ preventScroll: true }); }, 500);
  });

  $('restart').addEventListener('click', function () {
    result.hidden = true; $('unlock-fab').hidden = true; input.value = ''; window.scrollTo({ top: 0, behavior: 'smooth' }); input.focus();
  });

  var qs = new URLSearchParams(location.search), q = qs.get('site');
  if (q) { input.value = q; if (qs.get('rapport') === '1') { depuisCourriel = true; lancer(q, ''); } }
})();
