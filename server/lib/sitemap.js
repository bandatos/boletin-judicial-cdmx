// sitemap.js — sitemaps para los buscadores: las páginas que robots.txt deja
// recorrer (portada, empresas, juzgados, salas, tipos de juicio y páginas
// fijas). Nada que nombre personas: ni búsquedas, ni expedientes, ni días.
//
// Empresas: solo las que tienen al menos 2 expedientes (unas 113 mil de 150
// mil, diciembre de 2026). Las de uno solo son fichas casi vacías y muchas
// son errores de lectura del boletín (docs/problemas-busqueda-2026-11.md, 3).
// Google traía la mayoría de sus visitas a esas fichas hasta noviembre.
//
// Formato de sitemaps.org: hasta 50 mil URL por archivo, con un índice.

const db = require('./db');

const SITE_URL = (process.env.SITE_URL || 'https://boletinjudicial.bandatos.org').replace(/\/+$/, '');
const POR_ARCHIVO = 45000;
const MIN_EXPEDIENTES = 2;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const XML = { 'Content-Type': 'application/xml; charset=utf-8', 'X-Robots-Tag': 'noindex' };

function urlset(urls) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(u => `<url><loc>${esc(SITE_URL + u.loc)}</loc>${u.lastmod ? `<lastmod>${esc(u.lastmod)}</lastmod>` : ''}</url>`).join('\n') +
    '\n</urlset>\n';
}

function cantidadEmpresas() {
  if (!db.hayEmpresas()) return 0;
  return db.getDb().prepare('SELECT COUNT(*) AS n FROM empresas WHERE expedientes >= ?').get(MIN_EXPEDIENTES).n;
}

function indice() {
  const archivos = ['paginas'];
  const n = Math.ceil(cantidadEmpresas() / POR_ARCHIVO);
  for (let i = 1; i <= n; i++) archivos.push(`empresas-${i}`);
  const hoy = db.getUltimaFecha();
  return {
    status: 200, headers: XML,
    html: '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      archivos.map(a => `<sitemap><loc>${SITE_URL}/sitemaps/${a}.xml</loc>${hoy ? `<lastmod>${hoy}</lastmod>` : ''}</sitemap>`).join('\n') +
      '\n</sitemapindex>\n',
  };
}

function paginas() {
  const urls = ['/', '/empresas', '/sources', '/novedades', '/privacidad'].map(loc => ({ loc }));
  if (db.hayEstadisticas()) {
    urls.push({ loc: '/juzgados' }, { loc: '/salas' }, { loc: '/tipos' });
    for (const [tipo, ruta] of [['juzgado', '/juzgados/'], ['sala', '/salas/']]) {
      for (const g of db.getOrganos(tipo, 'sentencias').grupos) for (const f of g.filas) urls.push({ loc: ruta + f.slug });
    }
    for (const f of db.getTiposEstadisticas().filas) urls.push({ loc: '/tipos/' + f.slug });
  }
  return urls;
}

function empresas(n) {
  if (!db.hayEmpresas()) return null;
  const filas = db.getDb().prepare(
    `SELECT slug, ultimo_boletin FROM empresas WHERE expedientes >= ? ORDER BY id LIMIT ${POR_ARCHIVO} OFFSET ?`
  ).all(MIN_EXPEDIENTES, (n - 1) * POR_ARCHIVO);
  if (!filas.length) return null;
  return filas.map(f => ({ loc: '/empresas/' + f.slug, lastmod: /^\d{4}-\d{2}-\d{2}$/.test(f.ultimo_boletin || '') ? f.ultimo_boletin : null }));
}

function archivo(nombre) {
  const m = String(nombre || '').match(/^(paginas|empresas-(\d{1,3}))\.xml$/);
  const urls = !m ? null : m[1] === 'paginas' ? paginas() : empresas(Number(m[2]));
  if (!urls) return null;
  return { status: 200, headers: XML, html: urlset(urls) };
}

module.exports = { indice, archivo, SITE_URL, POR_ARCHIVO };
