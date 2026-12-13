// Copiado de abrimos-web-modules/lib/server/error-retry.js (Abrimos.info, commit ab27cf4).
/*
 * Recarga automática de las páginas 503. Un 503 de la app es pasajero: OpenSearch reiniciando
 * un nodo, el limitador de /search o el cambio de worker en un deploy. Reintenta durante
 * 2 minutos como máximo, con esperas crecientes, y después se detiene.
 * El estado va en sessionStorage, por URL, para no entrar en bucle si el error sigue.
 * Los rastreadores no ejecutan esto: para ellos está la cabecera Retry-After.
 */
(function () {
  var WINDOW_MS = 120000;
  var DELAYS_S = [5, 10, 15, 20, 30, 40];
  // Si el último intento fue hace más de 3 minutos, es un corte nuevo: arranca de cero.
  var STALE_MS = 180000;

  var box = document.getElementById("errorRetry");
  if (!box) return;
  if (navigator.webdriver === true) return;

  var key = "retry503:" + location.pathname + location.search;
  var now = Date.now();
  var state = null;
  try { state = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (e) {}
  if (!state || typeof state.start !== "number" || now - (state.last || state.start) > STALE_MS) {
    state = { start: now, n: 0 };
  }

  var remaining = WINDOW_MS - (now - state.start);
  var msg = document.getElementById("errorRetryMsg");
  var gaveUp = document.getElementById("errorRetryGaveUp");

  if (remaining <= 0) {
    try { sessionStorage.removeItem(key); } catch (e) {}
    if (msg) msg.hidden = true;
    if (gaveUp) gaveUp.hidden = false;
    return;
  }

  var wait = DELAYS_S[Math.min(state.n, DELAYS_S.length - 1)];
  wait = Math.max(1, Math.min(wait, Math.ceil(remaining / 1000)));
  state.n += 1;
  state.last = now;
  try { sessionStorage.setItem(key, JSON.stringify(state)); } catch (e) { return; }

  var count = document.getElementById("errorRetrySeconds");
  var left = wait;
  if (count) count.textContent = String(left);
  if (msg) msg.hidden = false;
  var timer = setInterval(function () {
    left -= 1;
    if (count && left >= 0) count.textContent = String(left);
    if (left <= 0) {
      clearInterval(timer);
      location.reload();
    }
  }, 1000);
})();
