/* Service worker de Control de gastos: guarda la app para abrirla sin conexión.
   Protección: si el sitio deja de existir o responde con error (404, 500…), se sigue usando
   la copia guardada en el teléfono en lugar de mostrar una página de error. */
var VERSION = "gastos-v20";
var SHELL = ["./", "index.html", "manifest.webmanifest", "css/styles.css", "js/app.js", "js/logic.js", "js/store.js", "js/firebase-config.js",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"];
var EXTERNOS = "gastos-externos";

self.addEventListener("install", function (ev) {
  ev.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (ev) {
  // Solo se borran copias viejas cuando la nueva ya quedó completa (install terminó bien).
  ev.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== EXTERNOS; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function copiaGuardada(req) {
  return caches.match(req, { ignoreSearch: true }).then(function (hit) {
    return hit || (req.mode === "navigate" ? caches.match("index.html") : undefined);
  });
}

self.addEventListener("fetch", function (ev) {
  var req = ev.request, url = new URL(req.url);
  if (req.method !== "GET") return;

  // Archivos propios: primero la red (para recibir cambios). Si falla o responde con error,
  // la copia guardada. Las respuestas con error nunca reemplazan la copia buena.
  if (url.origin === self.location.origin) {
    ev.respondWith(fetch(req).then(function (res) {
      if (res.ok) {
        var copy = res.clone();
        caches.open(VERSION).then(function (c) { c.put(req, copy); });
        return res;
      }
      return copiaGuardada(req).then(function (hit) { return hit || res; });
    }).catch(function () {
      return copiaGuardada(req);
    }));
    return;
  }

  // Tipografías de Google y librerías de Firebase: de la caché, y se refrescan en segundo plano.
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com" || (url.hostname === "www.gstatic.com" && url.pathname.indexOf("/firebasejs/") === 0)) {
    ev.respondWith(caches.open(EXTERNOS).then(function (c) {
      return c.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) { if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res; }).catch(function () { return hit; });
        return hit || net;
      });
    }));
  }
});
