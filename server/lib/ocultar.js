// ocultar.js — nombres de personas que pidieron no aparecer (oposición o
// cancelación, ver /privacidad). No cambia la base: se aplica a la salida de
// cada respuesta (router.js), así que alcanza a títulos, textos, JSON, el
// texto del boletín y los enlaces.
//
// La lista vive al lado de la base, no en el repositorio (publicarla sería
// publicar los nombres): un nombre por línea, tal como sale en el sitio. Si
// la persona aparece con el nombre en otro orden, va una línea por variante.
// Las líneas con # son comentarios. Ruta: OCULTAR_PATH o
// <carpeta de DB_PATH>/personas-ocultas.txt.
//
// Cada nombre se muestra como "G*** L*** J***" y su slug como
// "oculta-<hash>", que /personas/:slug resuelve con slugReal().

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { slugify } = require('./slug');

const RUTA = process.env.OCULTAR_PATH
  || path.join(path.dirname(process.env.DB_PATH || path.join(__dirname, '..', '..', 'boletin.sqlite')), 'personas-ocultas.txt');
const REVISAR_CADA_MS = 30 * 1000;

const VARIANTES = {
  a: 'aáàäâ', e: 'eéèëê', i: 'iíìïî', o: 'oóòöô', u: 'uúùüû', n: 'nñ', c: 'cç',
};
const LETRA = 'A-Za-zÀ-ÖØ-öø-ÿ';

function sinAcentos(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function escapar(c) {
  return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// "García López" → /(?<![letra])g[aá…]rc[iíì…]a\s+l[oó…]p[eé…]z(?![letra])/gi
function regexTexto(nombre) {
  const tokens = sinAcentos(nombre).toLowerCase().split(/\s+/).filter(Boolean);
  const cuerpo = tokens.map(t => [...t].map(c => (VARIANTES[c] ? `[${VARIANTES[c]}${VARIANTES[c].toUpperCase()}]` : escapar(c))).join('')).join('\\s+');
  return new RegExp(`(?<![${LETRA}])${cuerpo}(?![${LETRA}])`, 'gi');
}

function enmascarar(nombre) {
  return nombre.trim().split(/\s+/).map(t => `${t[0].toUpperCase()}***`).join(' ');
}

function token(slug) {
  return `oculta-${crypto.createHash('sha1').update(slug).digest('hex').slice(0, 10)}`;
}

let reglas = [];
let porToken = new Map();
let generacion = 0;
let mtime = null;
let revisado = 0;

function cargar() {
  const ahora = Date.now();
  if (ahora - revisado < REVISAR_CADA_MS) return;
  revisado = ahora;
  let m = null;
  try { m = fs.statSync(RUTA).mtimeMs; } catch { /* sin lista */ }
  if (m === mtime) return;
  mtime = m;
  generacion++;
  reglas = [];
  porToken = new Map();
  if (m === null) return;
  const nombres = fs.readFileSync(RUTA, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  // Los nombres más largos primero: "García López Juan Carlos" antes que "García López Juan".
  nombres.sort((a, b) => b.length - a.length);
  for (const nombre of nombres) {
    const slug = slugify(nombre);
    if (!slug) continue;
    porToken.set(token(slug), slug);
    reglas.push({
      texto: regexTexto(nombre),
      mascara: enmascarar(nombre),
      slug: new RegExp(`(?<=[/-]|^)${escapar(slug)}(?=[-/?#"'&]|$)`, 'g'),
      tokenSlug: token(slug),
    });
  }
}

// Cambia cuando cambia la lista: el router la usa para descartar la caché.
function getGeneracion() {
  cargar();
  return generacion;
}

function hayNombres() {
  cargar();
  return reglas.length > 0;
}

function aplicar(cuerpo) {
  if (typeof cuerpo !== 'string' || !hayNombres()) return cuerpo;
  let s = cuerpo;
  for (const r of reglas) {
    s = s.replace(r.slug, r.tokenSlug).replace(r.texto, r.mascara);
  }
  return s;
}

// Red de seguridad para correos que lleguen en el contenido (por ejemplo, en
// el texto de un boletín): "usuario [arroba] dominio". Los del sitio van con
// el mixin correo y no tienen arroba en el HTML.
const CORREO = /([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;
function protegerCorreos(cuerpo) {
  if (typeof cuerpo !== 'string' || cuerpo.indexOf('@') === -1) return cuerpo;
  return cuerpo.replace(CORREO, '$1 [arroba] $2');
}

// Slug real de /personas/oculta-<hash>, o null.
function slugReal(slug) {
  cargar();
  return porToken.get(slug) || null;
}

module.exports = { aplicar, protegerCorreos, slugReal, getGeneracion, hayNombres, enmascarar, regexTexto };
