/* Relia — traceur d'audience des catalogues (v1, 30/11/2026)
 *
 * Inerte par défaut :
 *  - aucun suivi sans lien personnalisé (?c=CODE fourni par le Hub, fiche client) ;
 *  - tant que ENDPOINT est vide (serveur de réception pas encore en place), rien n'est envoyé.
 *    Seul le mode test (&relia_test=1, usage interne) garde les événements dans le navigateur
 *    du testeur, où le Hub (même domaine) peut les lire : Paramètres > Suivi catalogues.
 * Aucun cookie. En production, rien n'est stocké sur l'appareil du visiteur : le code du lien
 * reste en mémoire le temps de la visite.
 * Événements : ouverture, fiche (produit consulté), panier (ajout), envoi (commande par e-mail),
 * export (copie du panier, Excel, photos), sortie (durée de la visite).
 */
(function () {
  'use strict';
  var ENDPOINT = ''; // étape 3 : URL du serveur de réception (ex. https://…/api/events)

  var q = new URLSearchParams(location.search);
  var tok = (q.get('c') || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  var TEST = q.get('relia_test') === '1';
  if (!tok || (!ENDPOINT && !TEST)) return;

  var cat = ((location.pathname.match(/Catalogue-([A-Z]+)-/) || [])[1] || '?').toLowerCase();
  var sid = Math.random().toString(36).slice(2, 10), t0 = Date.now(), nFiche = 0, last = {};

  function send(type, data) {
    var ev = { t: type, c: tok, cat: cat, s: sid, at: Date.now(), d: data || null };
    if (ENDPOINT) {
      try {
        var body = JSON.stringify(ev);
        if (!(navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, body)))
          fetch(ENDPOINT, { method: 'POST', body: body, keepalive: true, mode: 'no-cors' });
      } catch (e) {}
    } else if (TEST) {
      try {
        var k = 'relia-track-test', a = JSON.parse(localStorage.getItem(k) || '[]');
        a.push(ev); localStorage.setItem(k, JSON.stringify(a.slice(-500)));
      } catch (e) {}
    }
  }
  function once(type, key, data) { // évite les doublons rapprochés (même fiche rouverte)
    var now = Date.now(), id = type + '|' + key;
    if (last[id] && now - last[id] < 1500) return;
    last[id] = now; if (type === 'fiche') nFiche++; send(type, data);
  }
  function wrap(name, after) { // ajoute une écoute à une fonction du catalogue sans la modifier
    var orig = window[name];
    if (typeof orig !== 'function' || orig.__relia) return;
    var w = function () {
      var r = orig.apply(this, arguments), args = arguments;
      try { after.apply(this, args); } catch (e) {}
      return r;
    };
    w.__relia = true; window[name] = w;
  }
  function g(fn) { try { return fn(); } catch (e) { return null; } }

  // --- fiches produit
  wrap('openDetail', function () { var r = g(function () { return dVar().ref; }); once('fiche', r, { ref: r }); });           // bagagerie
  wrap('openOrder', function () { var r = g(function () { return P.offers[0].ref; }); once('fiche', r, { ref: r }); });       // maroquinerie
  var inToggle = false;
  wrap('openM', function (k) { if (inToggle) return; var r = g(function () { return byK[k].ref; }) || k; once('fiche', r, { ref: r }); }); // jouet, PEM
  wrap('openSheet', function (d) { var r = d && d.ref; once('fiche', r, { ref: r }); });                                     // parfum
  // --- ajouts au panier
  wrap('addCart', function (a, b, c) {
    var r = g(function () { return byRef[a] ? a : null; }) ||                 // bagagerie : addCart(ref, q)
            g(function () { return byEan[a].o ? byEan[a].o.ref : byEan[a].ref; }) || a; // maroquinerie / parfum : addCart(ean, …)
    once('panier', r, { ref: r });
  });
  (function () { // jouet, PEM : toggle() peut rafraîchir la fiche ouverte -> ne pas compter une fiche vue
    var t = window.toggle; if (typeof t !== 'function') return;
    window.toggle = function () { inToggle = true; try { return t.apply(this, arguments); } finally { inToggle = false; } };
  })();
  wrap('toggle', function (k) { if (g(function () { return cart.has(k); })) { var r = g(function () { return byK[k].ref; }) || k; once('panier', r, { ref: r }); } }); // jouet, PEM
  // --- envois et exports (boutons du panier)
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button,a');
    if (!b) return;
    var t = (b.textContent || '').trim().toLowerCase();
    if (/envoyer|transmettre/.test(t)) once('envoi', t, { via: 'email' });
    else if (/excel/.test(t)) once('export', 'xlsx', { via: 'excel' });
    else if (/copier/.test(t)) once('export', 'copie', { via: 'copie' });
    else if (/photos/.test(t)) once('export', 'photos', { via: 'photos' });
  }, true);
  // --- ouverture et sortie
  send('ouverture', null);
  var left = false;
  function leave() { if (left) return; left = true; send('sortie', { ms: Date.now() - t0, fiches: nFiche }); }
  addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') leave();
    else if (left) { left = false; } // retour sur l'onglet : une nouvelle sortie sera comptée plus tard
  });
})();
