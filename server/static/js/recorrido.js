// recorrido.js — TEMPORAL. Recorridos de navegación para ver cómo usan el
// sitio las personas, al estilo del chat de martinszy.com, pero sin mandar
// nada afuera: cada evento va a /api/recorrido y queda en
// LOG_DIR/recorridos-AAAA-MM-DD.log. Se apaga con RECORRIDOS=0.
//
// No manda la URL ni lo buscado ni textos de la página (llevan nombres de
// personas): solo el tipo de página, si hay filtros, el scroll, los segundos
// activos y a qué tipo de página lleva cada click. El id del visitante es al
// azar, vive en localStorage y cambia cada día. Quien manda DNT o GPC no se
// registra.
(function () {
  if (navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl) return;
  if (!navigator.sendBeacon) return;

  var hoy = new Date().toISOString().slice(0, 10);
  var v;
  try {
    var g = JSON.parse(localStorage.getItem('boletin-rv') || 'null');
    if (g && g.d === hoy) v = g.v;
    else {
      v = Math.random().toString(36).slice(2, 8);
      localStorage.setItem('boletin-rv', JSON.stringify({ v: v, d: hoy }));
    }
  } catch (e) { v = Math.random().toString(36).slice(2, 8); }

  function tipo(path) { return String(path || '').split('/')[1] || 'portada'; }
  var pagina = tipo(location.pathname);
  var params = new URLSearchParams(location.search);
  var filtros = [];
  params.forEach(function (_, k) { if (k !== 'q' && k !== 'page' && filtros.indexOf(k) < 0) filtros.push(k); });

  function enviar(datos) {
    datos.v = v;
    datos.p = pagina;
    try { navigator.sendBeacon('/api/recorrido', JSON.stringify(datos)); } catch (e) { /* nada */ }
  }

  var ref = '';
  try { if (document.referrer && new URL(document.referrer).host !== location.host) ref = new URL(document.referrer).host; } catch (e) { /* nada */ }
  var interno = false;
  try { interno = document.referrer && new URL(document.referrer).host === location.host; } catch (e) { /* nada */ }

  enviar({
    t: 'ver',
    q: params.has('q') ? 1 : 0,
    f: filtros.slice(0, 8),
    pg: Number(params.get('page')) || 0,
    ref: ref,
    desde: interno ? tipo(new URL(document.referrer).pathname) : '',
    app: document.documentElement.classList.contains('modo-app') ? 1 : 0,
    w: window.innerWidth,
  });

  // Eventos de behavior.js (los mismos que van a GA): encuestas, opinión,
  // Mis casos, app. Solo nombre y los parámetros de la lista.
  var PARAMS = ['valor', 'lugar', 'con_contacto', 'encontro'];
  function evento(par) {
    var d = { t: 'ev', n: String(par[0]).slice(0, 30) };
    PARAMS.forEach(function (k) { if (par[1][k] != null) d[k] = String(par[1][k]).slice(0, 30); });
    enviar(d);
  }
  var cola = window.recorridoEventos || [];
  cola.forEach(evento);
  window.recorridoEventos = { push: evento };

  var humano = false;
  var scroll = 0;
  var activos = 0;
  var visibleDesde = document.visibilityState === 'visible' ? Date.now() : 0;
  var clicks = [];
  var ultimoInterno = 0;

  function marcarHumano() {
    if (humano) return;
    humano = true;
    enviar({ t: 'humano' });
  }
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (e) {
    addEventListener(e, marcarHumano, { passive: true, capture: true });
  });

  addEventListener('scroll', function () {
    var alto = document.documentElement.scrollHeight - innerHeight;
    if (alto > 0) scroll = Math.max(scroll, Math.round(100 * scrollY / alto));
  }, { passive: true });

  addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest && ev.target.closest('a, button, summary, input[type=submit]');
    if (!el) return;
    var c;
    if (el.tagName === 'A') {
      var h = el.getAttribute('href') || '';
      if (h.charAt(0) === '#') c = 'ancla';
      else {
        try {
          var u = new URL(h, location.href);
          c = u.host === location.host ? '→' + tipo(u.pathname) : '↗' + u.host;
        } catch (e) { c = 'link'; }
      }
    } else if (el.tagName === 'SUMMARY') {
      c = 'desplegable';
    } else {
      // Etiquetas de la interfaz ("Guardar", "Buscar"), no datos del boletín.
      c = 'botón:' + (el.getAttribute('aria-label') || el.value || el.textContent || '').trim().replace(/\s+/g, ' ').replace(/\d+/g, 'N').slice(0, 30);
    }
    clicks.push(c);
    if (clicks.length > 30) clicks.shift();
    ultimoInterno = c.charAt(0) === '→' || c.indexOf('envió') === 0 ? Date.now() : 0;
  }, true);

  addEventListener('submit', function (ev) {
    ultimoInterno = Date.now();
    var f = ev.target;
    var n = 0;
    try { new FormData(f).forEach(function (val, k) { if (val && k !== 'q') n++; }); } catch (e) { /* nada */ }
    clicks.push('envió ' + (f.getAttribute('action') ? tipo(f.getAttribute('action')) : pagina) + (n ? ' con ' + n + ' filtros' : ''));
  }, true);

  var cerrado = false;
  // por: "navegó" (siguió en el sitio), "pestaña" (dejó la pestaña en
  // segundo plano), "salió" (cerró o se fue a otro sitio).
  function cerrar(por) {
    if (visibleDesde) { activos += Date.now() - visibleDesde; visibleDesde = 0; }
    if (cerrado) return;
    cerrado = true;
    if (Date.now() - ultimoInterno < 5000) por = 'navegó';
    enviar({ t: 'fin', h: humano ? 1 : 0, s: scroll, seg: Math.round(activos / 1000), c: clicks, por: por });
    clicks = [];
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      visibleDesde = Date.now();
      cerrado = false; // volvió a la pestaña: el próximo cierre manda otro resumen
    } else cerrar('pestaña');
  });
  addEventListener('pagehide', function () { cerrado = false; cerrar('salió'); });
})();
