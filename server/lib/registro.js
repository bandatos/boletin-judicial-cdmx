// registro.js — registro de accesos en disco, para que sobreviva a los
// deploys (el de la consola se pierde con el contenedor). Un archivo por día
// en LOG_DIR (en producción /data/logs, el volumen persistente) y se borran
// los de más de LOG_DIAS días (90).
//
// No guarda la URL: las búsquedas y las fichas llevan nombres de personas.
// Queda solo el tipo de página (primer tramo de la ruta), el status, la
// duración, el dominio de origen y el bot conocido. Alcanza para contar
// visitas por sección y cuántas veces ChatGPT o un buscador leen el sitio.
// Sin LOG_DIR no escribe nada (desarrollo y tests).

const fs = require('fs');
const path = require('path');
const { createLog, createCappedLog } = require('./event-logs');

const DIR = process.env.LOG_DIR || '';
const DIAS = Number(process.env.LOG_DIAS) || 90;

let dia = null;
let log = null;

function borrarViejos(hoy) {
  const limite = new Date(Date.parse(hoy) - DIAS * 864e5).toISOString().slice(0, 10);
  let archivos = [];
  try { archivos = fs.readdirSync(DIR); } catch { return; }
  for (const a of archivos) {
    const m = a.match(/^(?:acceso|recorridos)-(\d{4}-\d{2}-\d{2})\.log$/);
    if (m && m[1] < limite) fs.promises.unlink(path.join(DIR, a)).catch(() => {});
  }
}

function tipoPagina(url) {
  const tramo = String(url || '').split('?')[0].split('/')[1] || '';
  return tramo || 'portada';
}

// { metodo, status, ms, url, ref, bot } -> una línea JSON en el archivo del día.
function registrar({ metodo, status, ms, url, ref, bot }) {
  if (!DIR) return;
  const p = tipoPagina(url);
  if (p === 'health' && status === 200) return; // el healthcheck del contenedor, cada pocos segundos
  const hoy = new Date().toISOString().slice(0, 10);
  if (hoy !== dia) {
    dia = hoy;
    log = createLog(`acceso-${hoy}`, { dir: DIR });
    borrarViejos(hoy);
  }
  const fila = { m: metodo, s: status, ms, p };
  if (ref) fila.ref = ref;
  if (bot) fila.bot = bot;
  log.write(JSON.stringify(fila));
}

// TEMPORAL: recorridos de navegación (static/js/recorrido.js), un archivo
// por día. Solo campos de la lista, recortados.
let diaRec = null;
let logRec = null;
function recorrido(d) {
  if (!DIR || !d || typeof d !== 'object') return;
  const corto = (x, n) => String(x == null ? '' : x).slice(0, n);
  const fila = { v: corto(d.v, 8), t: corto(d.t, 8), p: corto(d.p, 30) };
  if (!/^[a-z0-9]{1,8}$/.test(fila.v) || !['ver', 'humano', 'fin', 'ev'].includes(fila.t)) return;
  if (d.t === 'ver') {
    fila.q = d.q ? 1 : 0;
    fila.f = (Array.isArray(d.f) ? d.f : []).slice(0, 8).map(x => corto(x, 20));
    if (d.pg) fila.pg = Number(d.pg) || 0;
    if (d.ref) fila.ref = corto(d.ref, 60);
    if (d.desde) fila.desde = corto(d.desde, 30);
    if (d.app) fila.app = 1;
    for (const k of ['us', 'um', 'uc']) if (d[k] && /^[\w.\- ]{1,40}$/.test(String(d[k]))) fila[k] = String(d[k]);
    fila.w = Number(d.w) || 0;
  } else if (d.t === 'fin') {
    fila.h = d.h ? 1 : 0;
    fila.s = Math.min(100, Number(d.s) || 0);
    fila.seg = Math.min(86400, Number(d.seg) || 0);
    fila.c = (Array.isArray(d.c) ? d.c : []).slice(0, 30).map(x => corto(x, 45));
    if (d.oc) fila.oc = 1;
    if (d.ce) fila.ce = 1;
    if (['navegó', 'pestaña', 'salió'].includes(d.por)) fila.por = d.por;
  } else if (d.t === 'ev') {
    fila.n = corto(d.n, 30);
    for (const k of ['valor', 'lugar', 'con_contacto', 'encontro', 'espera', 'fichas', 'total']) if (d[k] != null) fila[k] = corto(d[k], 30);
  }
  const hoy = new Date().toISOString().slice(0, 10);
  if (hoy !== diaRec) { diaRec = hoy; logRec = createLog(`recorridos-${hoy}`, { dir: DIR }); }
  logRec.write(JSON.stringify(fila));
}

// Reportes de la CSP (lib/seguridad.js), con tope por hora.
const csp = DIR ? createCappedLog('csp', { tag: 'CSP', dir: DIR, maxPerHour: 500 }) : () => {};

function flush() {
  return Promise.all([log && log.flush(), logRec && logRec.flush(), csp.flush && csp.flush()]);
}

module.exports = { registrar, recorrido, csp, flush, tipoPagina };
