// sw.js — service worker de la app instalada (PWA). Se sirve desde /sw.js
// (lib/views.js) para que su alcance sea todo el sitio.
//
// Qué hace: guarda los archivos estáticos (llevan la versión en la URL, así
// que nunca quedan viejos) y una copia de Mis casos y de las fichas que se
// abrieron, para mostrarlas sin conexión. Las búsquedas y el resto siempre
// van a la red: el sitio cambia todos los días.
var VERSION = 'v1';
var ESTATICOS = 'estaticos-' + VERSION;
var PAGINAS = 'paginas-' + VERSION;

self.addEventListener('install', function () { self.skipWaiting(); });

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (claves) {
    return Promise.all(claves.filter(function (k) { return k !== ESTATICOS && k !== PAGINAS; })
      .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function guardable(url) {
  return url.pathname === '/mis-casos' || url.pathname.indexOf('/expediente/') === 0;
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (url.pathname.indexOf('/static/') === 0) {
    e.respondWith(caches.open(ESTATICOS).then(function (c) {
      return c.match(req).then(function (r) {
        return r || fetch(req).then(function (resp) {
          if (resp.ok) c.put(req, resp.clone());
          return resp;
        });
      });
    }));
    return;
  }

  if (req.mode === 'navigate' && guardable(url)) {
    // Primero la red; sin conexión, la última copia.
    e.respondWith(fetch(req).then(function (resp) {
      if (resp.ok) {
        var copia = resp.clone();
        caches.open(PAGINAS).then(function (c) { c.put(url.pathname, copia); });
      }
      return resp;
    }).catch(function () {
      return caches.open(PAGINAS).then(function (c) { return c.match(url.pathname); })
        .then(function (r) { return r || Response.error(); });
    }));
  }
});
