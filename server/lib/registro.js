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
    const m = a.match(/^acceso-(\d{4}-\d{2}-\d{2})\.log$/);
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

// Reportes de la CSP (lib/seguridad.js), con tope por hora.
const csp = DIR ? createCappedLog('csp', { tag: 'CSP', dir: DIR, maxPerHour: 500 }) : () => {};

function flush() {
  return Promise.all([log && log.flush(), csp.flush && csp.flush()]);
}

module.exports = { registrar, csp, flush, tipoPagina };
