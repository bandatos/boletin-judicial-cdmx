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
  params.forEach(function (_, k) { if (k !== 'q' && k !== 'page' && !/^utm_/.test(k) && filtros.indexOf(k) < 0) filtros.push(k); });
  // Etiquetas de campaña (utm_source=chatgpt.com): son del enlace, no de la persona.
  function utm(k) { var v = params.get(k); return v && /^[\w.\- ]{1,40}$/.test(v) ? v : ''; }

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
    us: utm('utm_source'),
    um: utm('utm_medium'),
    uc: utm('utm_campaign'),
    desde: interno ? tipo(new URL(document.referrer).pathname) : '',
    app: document.documentElement.classList.contains('modo-app') ? 1 : 0,
    w: window.innerWidth,
  });

  // Eventos de behavior.js (los mismos que van a GA): encuestas, opinión,
  // Mis casos, app. Solo nombre y los parámetros de la lista.
  var PARAMS = ['valor', 'lugar', 'con_contacto', 'encontro', 'espera', 'fichas', 'total'];
  function evento(par) {
    var d = { t: 'ev', n: String(par[0]).slice(0, 30) };
    PARAMS.forEach(function (k) { if (par[1][k] != null) d[k] = String(par[1][k]).slice(0, 30); });
    enviar(d);
  }
  var cola = window.recorridoEventos || [];
  cola.forEach(evento);
  window.recorridoEventos = { push: evento };

  // Lectura como en el chat de martinszy.com (chat/public/barra.js):
  // segundos activos (pestaña visible y algún movimiento en los últimos 30 s),
  // scroll máximo, oculta (pestaña en segundo plano, vuelve a 0 al regresar)
  // y cerrada (pagehide). Se manda cada 5 s si cambió algo que importa, y
  // siempre al ocultarse o cerrarse.
  var humano = false;
  var scroll = 0;
  var segundos = 0;
  var ultimaActividad = Date.now();
  var clicks = [];
  var ultimoInterno = 0;
  var enviado = { s: 0, seg: 0, oc: false, ce: false };

  // Señal de persona: el primer evento de entrada real (isTrusted).
  var TIPOS = ['pointermove', 'pointerdown', 'touchstart', 'wheel', 'keydown'];
  function marcarHumano(e) {
    if (humano || !e.isTrusted) return;
    humano = true;
    TIPOS.forEach(function (t) { removeEventListener(t, marcarHumano, true); });
    enviar({ t: 'humano' });
  }
  TIPOS.forEach(function (t) { addEventListener(t, marcarHumano, { passive: true, capture: true }); });

  function actividad() { ultimaActividad = Date.now(); }
  ['mousemove', 'keydown', 'touchstart', 'pointerdown'].forEach(function (t) { addEventListener(t, actividad, { passive: true }); });

  addEventListener('scroll', function () {
    actividad();
    var alto = document.documentElement.scrollHeight - innerHeight;
    if (alto > 0) scroll = Math.max(scroll, Math.min(100, Math.round(100 * scrollY / alto)));
  }, { passive: true });

  setInterval(function () {
    if (!document.hidden && Date.now() - ultimaActividad < 30000) segundos++;
  }, 1000);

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

  // por (solo al cerrar): "navegó" si fue por un link interno o un
  // formulario, "salió" si cerró o se fue a otro sitio.
  function lectura(cerrada) {
    var oculta = document.hidden;
    var cambio = Math.floor(scroll / 10) > Math.floor(enviado.s / 10) || segundos - enviado.seg >= 30 ||
      oculta !== enviado.oc || (cerrada && !enviado.ce) || clicks.length > 0;
    if (!cambio) return;
    var d = { t: 'fin', h: humano ? 1 : 0, s: scroll, seg: segundos, c: clicks, oc: oculta ? 1 : 0, ce: cerrada ? 1 : 0 };
    if (cerrada) d.por = Date.now() - ultimoInterno < 5000 ? 'navegó' : 'salió';
    enviado = { s: scroll, seg: segundos, oc: oculta, ce: enviado.ce || cerrada };
    clicks = [];
    enviar(d);
  }
  setInterval(function () { lectura(false); }, 5000);
  document.addEventListener('visibilitychange', function () { lectura(false); });
  addEventListener('pagehide', function () { lectura(true); });
})();
