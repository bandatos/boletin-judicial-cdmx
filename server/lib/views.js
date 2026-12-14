// views.js — handlers de página + render de templates pug con pugLocals
// compartidos, al estilo de sociedad-web-front/lib/views.js (renderCachedTemplate
// + un objeto de locals que se mezcla en cada render).

const path = require('path');
const pug = require('pug');
const db = require('./db');
const { expedienteHref, juzgadoHref, slugify } = require('./slug');
const { getBoletinText, findExcerpt, marcaDe } = require('./raw-text');
const fechas = require('./fechas');
const { getNovedades } = require('./novedades');
const opiniones = require('./opinion');
const sitemap = require('./sitemap');
const registro = require('./registro');
const { trimUrl } = require('./event-logs');
const { actuacion, actuacionClase, acuerdosExtra, esSentenciaFinal, etiqueta, expandirAbreviaturas, secretariaCorta, limpiarDescripcion, separarMarca, nombreOrgano, nombreParte, limpiarCuaderno } = require('./actuaciones');
const sivep = require('./sivep');
const resumenes = require('./resumenes');
const ocultar = require('./ocultar');
const { icono } = require('./iconos');

const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');
const isDev = process.env.NODE_ENV !== 'production';

const compiledCache = new Map();

function compile(name) {
  const file = path.join(TEMPLATES_DIR, `${name}.pug`);
  if (isDev) return pug.compileFile(file, { cache: false });
  if (!compiledCache.has(name)) {
    compiledCache.set(name, pug.compileFile(file, { cache: true }));
  }
  return compiledCache.get(name);
}

// num(): formatea números con separador de miles (es-MX), mismo rol que el
// helper num() de pugLocals en sociedad-web-front.
const numberFormat = new Intl.NumberFormat('es-MX');
function num(n) {
  return numberFormat.format(n);
}

// Assets con la versión en la URL: un hash del contenido del archivo. Así se
// pueden servir con cache "immutable" de un año (static-server.js) y el
// navegador baja de nuevo solo lo que cambió. En dev se recalcula si cambia
// la fecha del archivo.
const fs = require('fs');
const crypto = require('crypto');
const STATIC_DIR = path.join(__dirname, '..', 'static');
const versiones = new Map();
function asset(rel) {
  const archivo = path.join(STATIC_DIR, rel);
  let mtime = 0;
  try { mtime = fs.statSync(archivo).mtimeMs; } catch { return `/static/${rel}`; }
  const v = versiones.get(rel);
  if (v && v.mtime === mtime) return v.url;
  const hash = crypto.createHash('md5').update(fs.readFileSync(archivo)).digest('hex').slice(0, 10);
  const url = `/static/${rel}?v=${hash}`;
  versiones.set(rel, { mtime, url });
  return url;
}

// Todo el CSS va inline en el <head> (headStyle.css + main.css, ~17 KB, ~4 KB
// comprimido): con main.css asíncrono la página se pintaba sin los estilos de
// tarjetas y tablas y después se corría (CLS 0.30); bloqueante costaba un
// viaje más al server. Minificado simple: sin comentarios ni espacios de más.
let cssCache = null;
function cssInline() {
  if (cssCache && !isDev) return cssCache;
  const crudo = ['headStyle.css', 'main.css']
    .map(f => fs.readFileSync(path.join(STATIC_DIR, 'css', f), 'utf8')).join('\n');
  cssCache = crudo
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
  return cssCache;
}

// Resalta en `texto` las palabras de `buscado` (sin distinguir acentos ni
// mayúsculas) con <mark>. Devuelve HTML escapado, para usar con !=.
function escaparHtml(t) {
  return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function resaltar(texto, buscado) {
  if (texto == null) return '';
  const original = String(texto);
  const palabras = String(buscado || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3);
  if (!palabras.length) return escaparHtml(original);
  // Texto normalizado letra por letra, con el índice de cada letra en el original.
  let norm = '';
  const indice = [];
  for (let i = 0; i < original.length; i++) {
    const n = original[i].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (const c of n) { norm += c; indice.push(i); }
  }
  const marcado = new Array(original.length).fill(false);
  for (const w of palabras) {
    let k = norm.indexOf(w);
    while (k !== -1) {
      for (let j = k; j < k + w.length; j++) marcado[indice[j]] = true;
      k = norm.indexOf(w, k + w.length);
    }
  }
  let html = '';
  let abierto = false;
  for (let i = 0; i < original.length; i++) {
    if (marcado[i] && !abierto) { html += '<mark>'; abierto = true; }
    if (!marcado[i] && abierto) { html += '</mark>'; abierto = false; }
    html += escaparHtml(original[i]);
  }
  return abierto ? html + '</mark>' : html;
}

// pugLocals: se mezcla en TODOS los renders (mismo patrón que sociedad-web-front).
const pugLocals = {
  siteTitle: 'Boletín Judicial CDMX',
  tagline: 'Juicios civiles, mercantiles y familiares en la Ciudad de México, ' +
    'a partir del Boletín Judicial del Poder Judicial de la CDMX.',
  // Google Analytics: el ID de la propiedad (público) solo en producción, así
  // los tests y el desarrollo local no mandan visitas. GA_ID lo pisa.
  // Correo de datos personales: se escribe solo con el mixin correo
  // (chrome.pug), nunca tal cual en el HTML.
  CORREO_DPO: 'dpo@abrimos.info',
  gaId: process.env.GA_ID || (process.env.NODE_ENV === 'production' ? 'G-C5TLEW76Y3' : ''),
  // TEMPORAL: recorridos de navegación (static/js/recorrido.js). RECORRIDOS=0 los apaga.
  recorridos: process.env.RECORRIDOS ? process.env.RECORRIDOS !== '0' : process.env.NODE_ENV === 'production',
  asset,
  resaltar,
  CHART_COLORS: db.CHART_COLORS,
  num,
  expedienteHref,
  juzgadoHref,
  fechaCorta: fechas.fechaCorta,
  fechaLarga: fechas.fechaLarga,
  fechaMedia: fechas.fechaMedia,
  tituloFicha: exp => `Abre la ficha del expediente ${exp || ''}: todos sus movimientos, la sentencia si la hay y qué hacer con el número`,
  // Link al PDF del boletín en la página del aviso (#page=N lo entienden
  // los visores de Chrome y Firefox).
  pdfHref: r => (r.pagina ? `${r.pdf_url}#page=${r.pagina}` : r.pdf_url),
  // Qué se publicó en un aviso: "2 acuerdos", "Sentencia definitiva"...
  actuacion,
  actuacionClase,
  acuerdosExtra,
  esSentenciaFinal,
  etiqueta,
  expandirAbreviaturas,
  secretariaCorta,
  limpiarDescripcion,
  separarMarca,
  limpiarCuaderno,
  icono,
  nombreOrgano,
  nombreParte,
  dias: d => (d == null ? '—' : `${num(Math.round(d))} día${Math.round(d) === 1 ? '' : 's'}`),
  // Demora de publicación: con un decimal (casi todas rondan 1 a 3 días).
  diasDecimal: d => (d == null ? '—' : `${new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 }).format(d)} días`),
  organoHref: (nombre, tipo) => `/${tipo === 'sala' ? 'salas' : 'juzgados'}/${slugify(nombre)}`,
  tipoHref: tipo => `/tipos/${slugify(tipo)}`,
  slugify,
  // Orientación legal gratuita: el chatbot de Todo Derecho Vecino.
  // utm_source: para que Todo Derecho Vecino vea cuántas visitas llegan del
  // boletín. Su página no acepta un texto precargado por la URL.
  TDV_URL: 'https://bandatos.org/todo-derecho-vecino/?utm_source=boletin-judicial',
};


// URL canónica: el dominio público (el sitio también responde en el dominio
// interno de Coolify) y la ruta, con la página si no es la primera. El resto
// de los parámetros (orden, año, mes...) son vistas de la misma página.
const SITE_URL = (process.env.SITE_URL || 'https://boletinjudicial.bandatos.org').replace(/\/+$/, '');

function canonical(req) {
  if (!req || !req.url) return null;
  const url = new URL(req.url, 'http://local');
  const pagina = Number(url.searchParams.get('p'));
  return SITE_URL + url.pathname + (Number.isInteger(pagina) && pagina > 1 ? `?p=${pagina}` : '');
}

// Commit del código que corre, para el pie. En la imagen lo pasa Coolify
// como SOURCE_COMMIT (Dockerfile). En desarrollo se lee de git.
const REPO_URL = 'https://github.com/bandatos/boletin-judicial-cdmx';
const COMMIT = (() => {
  const env = (process.env.SOURCE_COMMIT || '').trim();
  if (/^[0-9a-f]{7,40}$/i.test(env)) return env;
  try {
    return require('child_process').execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000,
    }).toString().trim();
  } catch { return null; }
})();

function versionSitio() {
  let base = {};
  try { base = db.getMetaBase(); } catch { /* sin base */ }
  return {
    commit: COMMIT ? COMMIT.slice(0, 7) : null,
    commitUrl: COMMIT ? `${REPO_URL}/commit/${COMMIT}` : null,
    base: base.commit || null,
    baseFecha: base.built_at ? base.built_at.slice(0, 10) : null,
  };
}

function renderTemplate(name, locals) {
  const fn = compile(name);
  let datosHasta = null;
  let hayEstadisticas = false;
  try {
    datosHasta = db.getUltimaFecha();
    hayEstadisticas = db.hayEstadisticas();
  } catch { /* sin base (404 de arranque): sin fecha ni menú de estadísticas */ }
  const canonicalUrl = name === '404' ? null : canonical(locals && locals.req);
  return fn({ ...pugLocals, css: cssInline(), datosHasta, hayEstadisticas, canonicalUrl, version: versionSitio(), ...locals });
}

// Con una sola palabra que aparece en más avisos que esto, se sugiere acotar.
const AVISO_AMPLIO = 100000;

function buscar(req, { juzgado, formAction, heading } = {}) {
  const q = (req.query.q || '').trim();
  const tipo = req.query.tipo || '';
  const anio = req.query.anio || '';

  const tipos = db.getTipos();
  const anios = db.getAnios();
  const chart = db.getYearChart();

  const searched = Boolean(q || tipo || anio || juzgado);
  // 50 expedientes por página, del que tiene el aviso más reciente al más viejo.
  const resultado = searched ? db.buscarExpedientes({ q, tipo, anio, juzgado }, req.query.p) : null;
  // Fichas que coinciden con el nombre: solo en la primera página y sin
  // filtros (con filtros se busca un juicio puntual, no a alguien).
  const fichas = q && !tipo && !anio && !juzgado && !(req.query.p > 1) ? db.coincidenciasFichas(q) : null;
  const sugerencia = q && !(req.query.p > 1) ? db.sugerirConsulta(q) : null;
  const params = Object.fromEntries(Object.entries({ q, tipo, anio }).filter(([, v]) => v));

  return renderTemplate('index', {
    req, q, tipo, anio, tipos, anios, chart, searched, resultado, fichas, sugerencia,
    AVISO_AMPLIO,
    groups: resultado ? resultado.grupos : [],
    hrefPagina: n => `${formAction || '/buscar'}?${new URLSearchParams({ ...params, p: n })}`,
    formAction: formAction || '/buscar',
    heading: heading || null,
    candidatos: db.CANDIDATOS, porPagina: db.RESULTADOS_POR_PAGINA,
  });
}

function home(req) {
  return { status: 200, html: buscar(req) };
}

// Página propia por juzgado (no un filtro por querystring): mejor para
// compartir/marcar como favorito, y con URL legible.
function juzgado(req, params) {
  const nombre = db.findJuzgadoBySlug(params.slug);
  if (!nombre) {
    return { status: 404, html: renderTemplate('404', { req }) };
  }

  return {
    status: 200,
    html: buscar(req, {
      juzgado: nombre,
      formAction: juzgadoHref(nombre),
      heading: nombre,
    }),
  };
}

// El id real de la causa es el entradas.id de CUALQUIER aviso que le
// pertenezca (el que se haya usado para armar el link) — no un id propio
// de "expediente" (no existe esa entidad en el schema, un expediente es
// solo un (juzgado, sala, expediente) compartido por N filas de entradas).
// El slug es puro adorno para la URL: parseInt() ignora todo lo que sigue
// a los dígitos iniciales, así que cualquier slug (o ninguno) funciona.
function expediente(req, params) {
  const id = parseInt(params.idslug, 10);
  const data = Number.isInteger(id) ? db.getExpedienteById(id) : null;

  if (!data) {
    return { status: 404, html: renderTemplate('404', { req }) };
  }

  const empresasDelCaso = db.getEmpresasDeEntradas(data.avisos.map(a => a.id));
  const resumen = resumenes.resumenExpediente(data, db.getUltimaFecha());

  return {
    status: 200,
    html: renderTemplate('expediente', { req, expediente: data, empresasDelCaso, resumen }),
  };
}

// Navegación por fecha: calendario del mes y todo lo publicado ese día,
// agrupado por juzgado o sala. Sin ?organo ni ?q se listan solo los
// órganos con su cantidad de avisos (un día tiene ~15k: pintarlos todos
// haría una página de varios MB); con ?organo se ven los de ese órgano y
// con ?q los que coinciden en todo el día.
const MAX_AVISOS_FILTRO = 1000;

function fecha(req, params) {
  const { boletinesPorFecha, fechas: dias } = db.getFechas();
  if (!dias.length) return { status: 404, html: renderTemplate('404', { req }) };

  const iso = params.iso || dias[dias.length - 1];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { status: 404, html: renderTemplate('404', { req }) };

  // Mes que muestra el calendario: el del día, salvo que se navegue con
  // ?mes=AAAA-MM (flechas) o ?a=AAAA&m=M (desplegables).
  let mesPedido = req.query.mes || '';
  if (/^\d{4}$/.test(req.query.a || '') && /^\d{1,2}$/.test(req.query.m || '')) {
    mesPedido = `${req.query.a}-${String(req.query.m).padStart(2, '0')}`;
  }
  const [a0, m0] = (/^\d{4}-(0[1-9]|1[0-2])$/.test(mesPedido) ? mesPedido : iso.slice(0, 7))
    .split('-').map(Number);
  const primero = dias[0].slice(0, 7);
  const ultimo = dias[dias.length - 1].slice(0, 7);
  const ant = fechas.moverMes(a0, m0, -1);
  const sig = fechas.moverMes(a0, m0, 1);
  const calendario = {
    titulo: fechas.nombreMes(a0, m0),
    anio: a0,
    mes: m0,
    meses: fechas.MESES,
    anios: Array.from({ length: Number(ultimo.slice(0, 4)) - Number(primero.slice(0, 4)) + 1 },
      (_, k) => Number(ultimo.slice(0, 4)) - k),
    semanas: fechas.semanasDelMes(a0, m0).map(sem => sem.map(d => d && {
      iso: d,
      dia: Number(d.slice(8)),
      n: (boletinesPorFecha.get(d) || []).reduce((s, b) => s + b.n, 0),
    })),
    anterior: fechas.mesKey(ant.anio, ant.mes) >= primero ? fechas.mesKey(ant.anio, ant.mes) : null,
    siguiente: fechas.mesKey(sig.anio, sig.mes) <= ultimo ? fechas.mesKey(sig.anio, sig.mes) : null,
  };

  const i = dias.indexOf(iso);
  const q = (req.query.q || '').trim();
  const organo = req.query.organo || '';
  const dia = i === -1 ? null : db.getDia(iso, { q, organo });

  let grupos = [];
  let truncado = false;
  let coincidencias = 0;
  if (dia) {
    grupos = organo ? dia.grupos.filter(g => g.slug === organo) : dia.grupos;  // getDia ya filtró
    coincidencias = grupos.reduce((s, g) => s + g.rows.length, 0);
    if (q) {
      let restantes = MAX_AVISOS_FILTRO;
      grupos = grupos.map(g => {
        const rows = g.rows.slice(0, Math.max(restantes, 0));
        restantes -= g.rows.length;
        if (rows.length < g.rows.length) truncado = true;
        return { ...g, total: g.rows.length, rows };
      }).filter(g => g.rows.length);
    }
  }

  return {
    status: 200,
    html: renderTemplate('fecha', {
      req, iso, dia, grupos, q, organo, truncado, calendario, coincidencias,
      maxAvisos: MAX_AVISOS_FILTRO,
      diaAnterior: i > 0 ? dias[i - 1] : (i === -1 ? dias.filter(d => d < iso).pop() : null),
      diaSiguiente: i !== -1 && i < dias.length - 1 ? dias[i + 1] : (i === -1 ? dias.find(d => d > iso) : null),
      mostrarAvisos: Boolean(organo || q),
    }),
  };
}

// /empresas y /empresas/:slug: indexables, sin nombres de personas (ver
// la sección Empresas de lib/db.js).
function empresas(req) {
  if (!db.hayEmpresas()) return { status: 404, html: renderTemplate('404', { req }) };
  const q = (req.query.q || '').trim();
  const orden = req.query.orden === 'nombre' ? 'nombre' : 'avisos';
  const lista = db.getEmpresas({ q, orden, pagina: req.query.p });
  return {
    status: 200,
    html: renderTemplate('empresas', {
      req, q, orden, lista, resumen: db.getResumenEmpresas(),
      personas: db.hayPersonas() ? db.getResumenPersonas().personas : null,
    }),
  };
}

// Portada: buscador general y tablas (empresas, boletines, juzgados, tipos),
// al estilo de la portada de país de sociedad.info. Se indexa: no nombra
// personas.
function portada(req) {
  return {
    status: 200,
    html: renderTemplate('portada', {
      req,
      datos: db.getPortada(),
      resumen: db.hayEmpresas() ? db.getResumenEmpresas() : null,
      personas: db.hayPersonas() ? db.getResumenPersonas().personas : null,
      chart: db.getYearChart(),
      chartPublicacion: db.getPublicacionChart(),
      chartPublicacionMes: db.getPublicacionChartMensual(),
    }),
  };
}

// Ficha de una parte (empresa o persona): mismo template (parte.pug).
// Gráfico de avisos por año de publicación con una sola serie, en el mismo
// formato que db.getYearChart() para usar el mixin graficoAnios.
function chartPorAnio(porAnio) {
  const years = porAnio.map(r => ({
    anio: Number(r.anio), total: r.n, segments: [{ bucket: 'Movimientos', n: r.n }],
  }));
  return { buckets: ['Movimientos'], colors: [db.CHART_COLORS[0]], years, maxTotal: Math.max(1, ...years.map(y => y.total)) };
}

// Serie mensual de una parte (una sola serie, "Avisos").
function chartPorMes(porMes) {
  return porMes && porMes.length > 1 ? db.seriesSimples([], porMes).mensual : null;
}

// Avisos por año de publicación y tipos más frecuentes, a partir de todos
// los avisos de una persona (solo cuando son pocos y se trajeron todos).
function resumirAvisos(rows) {
  const anios = new Map();
  const meses = new Map();
  const tipos = new Map();
  for (const r of rows) {
    const a = (r.fecha_iso || '').slice(0, 4);
    if (a) anios.set(a, (anios.get(a) || 0) + 1);
    const m = (r.fecha_iso || '').slice(0, 7);
    if (m) meses.set(m, (meses.get(m) || 0) + 1);
    const t = r.tipo_juicio_norm || 'Sin tipo reconocido';
    tipos.set(t, (tipos.get(t) || 0) + 1);
  }
  return {
    porAnio: [...anios.entries()].sort().map(([anio, n]) => ({ anio, n })),
    porMes: [...meses.entries()].sort().map(([mes, n]) => ({ mes, n })),
    tipos: [...tipos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([tipo, n]) => ({ tipo, n })),
  };
}

function empresa(req, params) {
  const e = db.hayEmpresas() ? db.getEmpresa(params.slug) : null;
  if (!e) return { status: 404, html: renderTemplate('404', { req }) };
  const exp = db.getExpedientesEmpresa(e, req.query.p);
  return {
    status: 200,
    html: renderTemplate('parte', {
      req, clase: 'empresa', parte: e,
      totalExpedientes: e.expedientes || 0,
      chart: e.porAnio.length > 1 ? chartPorAnio(e.porAnio) : null,
      chartMes: chartPorMes(e.porMes),
      tipos: e.tipos,
      resumen: exp.pagina === 1 ? resumenes.resumenEmpresa(e) : null,
      expedientes: { filas: exp.rows, pagina: exp.pagina, paginas: exp.paginas, hayMas: exp.pagina < exp.paginas },
    }),
  };
}
// /personas y /personas/:slug: noindex (ver la sección Personas de lib/db.js).
function personas(req) {
  if (!db.hayPersonas()) return { status: 404, html: renderTemplate('404', { req }) };
  const q = (req.query.q || '').trim();
  const lista = db.getPersonas({ q, pagina: req.query.p });
  return { status: 200, html: renderTemplate('personas', { req, q, lista }) };
}

function persona(req, params) {
  // /personas/oculta-<hash>: perfil de alguien que pidió no aparecer.
  const slug = ocultar.slugReal(params.slug) || params.slug;
  const p = db.hayPersonas() ? db.getPersona(slug) : null;
  if (!p) return { status: 404, html: renderTemplate('404', { req }) };
  const res = db.getExpedientesPersona(p, req.query.p);
  const resumen = res.todos ? resumirAvisos(res.todos) : null;
  return {
    status: 200,
    html: renderTemplate('parte', {
      req, clase: 'persona', parte: res.conteos ? { ...p, ...res.conteos } : p,
      totalExpedientes: res.totalExpedientes,
      chart: resumen && resumen.porAnio.length > 1 ? chartPorAnio(resumen.porAnio) : null,
      chartMes: resumen ? chartPorMes(resumen.porMes) : null,
      tipos: resumen ? resumen.tipos : null,
      resumenPersona: res.pagina === 1 ? resumenes.resumenPersona(res, db.getUltimaFecha()) : null,
      AVISO_HOMONIMOS: resumenes.AVISO_HOMONIMOS,
      expedientes: {
        grupos: res.grupos, pagina: res.pagina, hayMas: res.hayMas,
        paginas: res.totalExpedientes == null ? null : Math.max(1, Math.ceil(res.totalExpedientes / db.EXPEDIENTES_POR_PAGINA)),
      },
    }),
  };
}
// ── Desempeño de salas y juzgados, tipos de juicio ───────────────────────
function noHay(req) {
  return { status: 404, html: renderTemplate('404', { req }) };
}

function organos(tipo) {
  return req => {
    if (!db.hayEstadisticas()) return noHay(req);
    const orden = req.query.orden || 'sentencias';
    return { status: 200, html: renderTemplate('organos', { req, tipo, orden, datos: db.getOrganos(tipo, orden) }) };
  };
}

function organo(tipo) {
  return (req, params) => {
    const o = db.hayEstadisticas() ? db.getOrgano(params.slug) : null;
    if (!o || o.tipo !== tipo) return noHay(req);
    return { status: 200, html: renderTemplate('organo', { req, o }) };
  };
}

function tipos(req) {
  if (!db.hayEstadisticas()) return noHay(req);
  return { status: 200, html: renderTemplate('tipos', { req, datos: db.getTiposEstadisticas() }) };
}

function tipo(req, params) {
  const t = db.hayEstadisticas() ? db.getTipo(params.slug) : null;
  if (!t) return noHay(req);
  return { status: 200, html: renderTemplate('tipo', { req, t }) };
}

// ── Mis expedientes ───────────────────────────────────────────────────────
// La lista está en el navegador: la página la pinta behavior.js con lo que
// devuelve /api/expedientes (solo ids numéricos, con tope).
function misExpedientes(req) {
  return { status: 200, html: renderTemplate('mis-expedientes', { req, max: db.MAX_MIS_EXPEDIENTES }) };
}

// La dirección vieja sigue funcionando (enlaces guardados, ChatGPT).
function misExpedientesViejo() {
  return { status: 301, headers: { Location: '/mis-casos' }, html: '' };
}

// Los ids van en el cuerpo del POST, no en la URL: así no quedan en el
// registro del servidor (logger.js guarda la URL) ni en cachés intermedias.
// GET con ?ids= sigue andando para versiones viejas de behavior.js.
function apiExpedientes(req) {
  const fuente = req.method === 'POST' ? (req.body || {}) : req.query;
  const ids = String(fuente.ids || '').split(',').map(x => parseInt(x, 10))
    .filter(n => Number.isInteger(n) && n > 0).slice(0, db.MAX_MIS_EXPEDIENTES);
  const filas = db.getResumenExpedientes(ids).map(r => (r.encontrado ? { ...r, href: expedienteHref({ id: r.id, actora: r.titulo, expediente: r.expediente }) } : r));
  return {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' },
    html: JSON.stringify({ hasta: db.getUltimaFecha(), expedientes: filas }),
  };
}

// Maqueta del correo de alertas, con un expediente real: no hay suscripción
// ni se guarda ningún correo (ver docs/propuesta-feedback-2026-10.md).
function alertaEjemplo(req) {
  const id = parseInt(req.query.id, 10);
  const data = Number.isInteger(id) ? db.getExpedienteById(id) : null;
  if (!data) return noHay(req);
  return { status: 200, html: renderTemplate('alerta-ejemplo', { req, expediente: data }) };
}

// /expediente/:id/avisos: la línea de tiempo de un expediente, sin layout,
// para el despliegue "Ver los N avisos" de las listas (behavior.js).
function avisosExpediente(req, params) {
  const id = parseInt(params.idslug, 10);
  const data = Number.isInteger(id) ? db.getExpedienteById(id) : null;
  if (!data) return { status: 404, html: '' };
  return { status: 200, html: renderTemplate('avisos-parcial', { req, expediente: data }) };
}

// /api/aviso/:id: texto del aviso tal como sale en el boletín, leído del
// .txt de pdftotext que guardó el scraper (no se duplica en el sqlite). La
// ficha lo pide al desplegar cada aviso (?json=1). Sin JS, el link lleva a
// la versión en texto plano.
function apiAviso(req, params) {
  // Solo para la ficha (?json=1). La versión en texto plano ya no se enlaza
  // y la pedían en masa programas que siguen enlaces: se responde sin leer
  // el boletín.
  if (!req.query.json) {
    return {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' },
      html: 'El texto de este movimiento se ve en la ficha del expediente.',
    };
  }
  const id = parseInt(params.id, 10);
  const a = Number.isInteger(id) ? db.getAviso(id) : null;
  const texto = a
    ? findExcerpt(getBoletinText(a.boletin_id), { actora: a.actora, expediente: a.expediente, marca: marcaDe(a) })
    : null;
  // ?json=1 y no el Accept: el caché HTML del router guarda por URL.
  if (req.query.json) {
    return {
      status: a ? 200 : 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
      html: JSON.stringify({ texto }),
    };
  }
  return {
    status: texto ? 200 : 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    html: texto || 'No encontramos el texto de este movimiento en el boletín.',
  };
}

// /api/textos/:id (id de cualquier aviso del expediente): el texto de todos
// sus movimientos, hasta 60, en un solo pedido. Reemplaza a pedir
// /api/aviso/:id de a uno, que con 38 movimientos chocaba contra el límite por
// IP. Cada texto sale del archivo de su boletín (varios MB, con caché en
// raw-text.js): entre uno y otro se cede el turno para no frenar al resto de
// los pedidos.
const MAX_TEXTOS = 60;
async function apiTextos(req, params) {
  const id = parseInt(params.id, 10);
  const e = Number.isInteger(id) ? db.getExpedienteById(id) : null;
  const encabezados = { 'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': 'noindex' };
  if (!e) return { status: 404, headers: encabezados, html: JSON.stringify({ textos: {} }) };
  const textos = {};
  for (const a of e.avisos.slice(0, MAX_TEXTOS)) {
    const aviso = db.getAviso(a.id);
    textos[a.id] = aviso
      ? findExcerpt(getBoletinText(aviso.boletin_id), { actora: aviso.actora, expediente: aviso.expediente, marca: marcaDe(aviso) })
      : null;
    await new Promise(r => setImmediate(r));
  }
  return { status: 200, headers: { ...encabezados, 'Cache-Control': 'public, max-age=86400' }, html: JSON.stringify({ textos }) };
}

// /sentencia-publica/:id (id del aviso de sentencia): pide al SIVEP la URL
// vigente del PDF y redirige. Si el SIVEP no responde, explica cómo
// buscarlo a mano. No se cachea: la URL vence a los 10 minutos.
const TRIMESTRES = { T01: 'primero', T02: 'segundo', T03: 'tercero', T04: 'cuarto' };
async function sentenciaPublica(req, params) {
  const id = parseInt(params.id, 10);
  const s = Number.isInteger(id) ? db.getSentenciaPublica(id) : null;
  if (!s) return { status: 404, html: renderTemplate('404', { req }) };
  let url = null;
  try {
    url = await sivep.urlVigente(s);
  } catch (err) {
    console.error(`SIVEP: ${err.message}`);
  }
  if (url) return { status: 302, headers: { Location: url, 'Cache-Control': 'no-store' }, html: '' };
  return {
    status: 502,
    html: renderTemplate('sentencia-publica', {
      req, sentencia: s, sivepBase: sivep.BASE, trimestreTexto: TRIMESTRES[s.trimestre] || s.trimestre,
      volver: expedienteHref({ id: s.entrada_id, actora: s.actora, expediente: s.expediente }),
    }),
  };
}

function novedades(req) {
  return { status: 200, html: renderTemplate('novedades', { req, dias: getNovedades() }) };
}

// /opinion: GET muestra el formulario (pie de página y destino sin JS);
// POST lo recibe. Con JS (Accept: application/json) responde JSON; sin JS,
// redirige a la página con el aviso de enviado o la vuelve a mostrar con el
// error y lo escrito.
async function opinion(req) {
  if (req.method !== 'POST') {
    return { status: 200, html: renderTemplate('opinion', { req, enviado: req.query.enviado === '1' }) };
  }
  const r = await opiniones.recibir(req, req.body || {});
  const json = /application\/json/.test(req.headers.accept || '');
  if (json) {
    return {
      status: r.ok ? 200 : (r.error === 'limite' ? 429 : r.error === 'envio' ? 502 : 400),
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      html: JSON.stringify(r.ok ? { ok: true } : { ok: false, error: r.error, mensaje: opiniones.MENSAJES[r.error] }),
    };
  }
  if (r.ok) return { status: 303, headers: { Location: '/opinion?enviado=1' }, html: '' };
  return { status: 400, html: renderTemplate('opinion', { req, error: opiniones.MENSAJES[r.error], valores: r.datos }) };
}

// /metodologia se integró en /sources ("Cómo trabajamos").
function metodologia() {
  return { status: 301, headers: { Location: '/sources#como-trabajamos' }, html: '' };
}

function privacidad(req) {
  return { status: 200, html: renderTemplate('privacidad', { req }) };
}

// PWA: el manifest y el service worker van en la raíz para que el alcance
// sea todo el sitio. start_url con ?origen=pwa: en GA se ve qué visitas
// abren la app instalada.
const MANIFEST = JSON.stringify({
  name: 'Boletín Judicial CDMX',
  short_name: 'Boletín CDMX',
  description: 'Busca juicios en el Boletín Judicial de la Ciudad de México y sigue los tuyos sin cuenta.',
  lang: 'es-MX',
  start_url: '/mis-casos?origen=pwa',
  scope: '/',
  display: 'standalone',
  background_color: '#f6f2eb',
  theme_color: '#2c5a2a',
  icons: [
    { src: '/static/img/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/static/img/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/static/img/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  shortcuts: [
    { name: 'Buscar', url: '/buscar?origen=pwa' },
    { name: 'Mis casos', url: '/mis-casos?origen=pwa' },
  ],
});

function manifest() {
  return { status: 200, headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }, html: MANIFEST };
}

const SW = fs.readFileSync(path.join(STATIC_DIR, 'js', 'sw.js'), 'utf8');
function serviceWorker() {
  const cuerpo = isDev ? fs.readFileSync(path.join(STATIC_DIR, 'js', 'sw.js'), 'utf8') : SW;
  return { status: 200, headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }, html: cuerpo };
}

function sources(req) {
  return { status: 200, html: renderTemplate('sources', { req, stats: db.getStats() }) };
}

// Healthcheck del contenedor (ver Dockerfile).
// robots.txt: los buscadores pueden recorrer la portada, empresas y las
// estadísticas; no las páginas que nombran personas (búsquedas, expedientes,
// personas, días, juzgados) ni la API. Esas ya llevan noindex, pero los bots
// las recorrían igual: 55 mil fichas de expediente en 5 días.
const ROBOTS = [
  'User-agent: *',
  'Disallow: /buscar',
  'Disallow: /expediente/',
  'Disallow: /personas',
  'Disallow: /fecha',
  'Disallow: /juzgado/',
  'Disallow: /api/',
  'Disallow: /mis-expedientes',
  'Disallow: /mis-casos',
  'Disallow: /alertas',
  // Cada visita consulta al SIVEP del Poder Judicial.
  'Disallow: /sentencia-publica/',
  '',
  `Sitemap: ${SITE_URL}/sitemap.xml`,
  '',
].join('\n');

function robots() {
  return { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, html: ROBOTS };
}

// /health responde "ok" para el healthcheck del contenedor. Con ?detalle,
// JSON con la demora del event loop (p99 del último minuto), la memoria y el
// tiempo desde el arranque: muestra si el server está trabado o por llenarse
// (el 20 de noviembre se reinició varias veces por memoria). La medición de
// la demora sale de healthPage de abrimos-web-modules/lib/server/health.js.
const { monitorEventLoopDelay } = require('perf_hooks');
const demora = monitorEventLoopDelay({ resolution: 20 });
demora.enable();
setInterval(() => demora.reset(), 60e3).unref();

function health(req) {
  const ok = db.ping();
  if (req && req.query && 'detalle' in req.query) {
    const mem = process.memoryUsage();
    return {
      status: ok ? 200 : 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      html: JSON.stringify({
        db: ok, demora_p99_ms: Math.round(demora.percentile(99) / 1e6), demora_max_ms: Math.round(demora.max / 1e6),
        memoria_mb: Math.round(mem.rss / 1048576), heap_mb: Math.round(mem.heapUsed / 1048576),
        arranque_s: Math.round(process.uptime()), version: versionSitio(),
      }),
    };
  }
  return { status: ok ? 200 : 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, html: 'ok' };
}

// Sitemaps (lib/sitemap.js).
function sitemapIndice() {
  return sitemap.indice();
}

function sitemapArchivo(req, params) {
  return sitemap.archivo(params.archivo) || { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, html: 'No existe' };
}

// Reportes de la CSP (lib/seguridad.js): al log csp, sin URL completa (las
// fichas llevan nombres en la ruta), solo el tipo de página y lo bloqueado.
// TEMPORAL: eventos de static/js/recorrido.js (lib/registro.js).
function recorrido(req) {
  const vacio = { status: 204, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, html: '' };
  if (req.method !== 'POST') return vacio;
  try { registro.recorrido(JSON.parse(req.cuerpoCrudo || 'null')); } catch { /* cuerpo inválido */ }
  return vacio;
}

function cspReporte(req) {
  const vacio = { status: 204, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, html: '' };
  if (req.method !== 'POST') return vacio;
  let datos;
  try { datos = JSON.parse(req.cuerpoCrudo || 'null'); } catch { return vacio; }
  const reportes = Array.isArray(datos) ? datos.map(r => r && r.body) : [datos && datos['csp-report']];
  for (const r of reportes.filter(Boolean).slice(0, 20)) {
    const pagina = r.documentURL || r['document-uri'] || '';
    let ruta = '';
    try { ruta = new URL(pagina).pathname; } catch { /* sin página */ }
    registro.csp({
      pagina: registro.tipoPagina(ruta),
      directiva: r.effectiveDirective || r['effective-directive'] || r['violated-directive'] || '',
      bloqueado: trimUrl(r.blockedURL || r['blocked-uri'] || ''),
      archivo: trimUrl(r.sourceFile || r['source-file'] || '', true),
      linea: r.lineNumber || r['line-number'] || null,
    });
  }
  return vacio;
}

module.exports = {
  resaltar, canonical, robots, health, home, portada, personas, persona, juzgado, expediente, fecha, empresas, empresa, sources, novedades, opinion, renderTemplate, pugLocals, sitemapIndice, sitemapArchivo, cspReporte, recorrido,
  salas: organos('sala'), juzgados: organos('juzgado'), sala: organo('sala'), juzgadoDesempeno: organo('juzgado'),
  apiTextos, tipos, tipo, misExpedientes, misExpedientesViejo, apiExpedientes, metodologia, privacidad, manifest, serviceWorker, alertaEjemplo, sentenciaPublica, apiAviso, avisosExpediente,
};
