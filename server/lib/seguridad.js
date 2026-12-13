// seguridad.js — encabezados de seguridad: CSP, HSTS y COOP. La idea y los
// valores salen de abrimos-web-modules/lib/headers (Abrimos.info, commit
// ab27cf4), reescritos para el boletín: no hay archivos de política por sitio
// y los scripts en línea se permiten por su hash, calculado al armar cada
// página (las páginas se cachean con sus encabezados, así que se calcula una
// vez por página y no por pedido).
//
// La CSP va como Report-Only hasta revisar los reportes (/csp-report, que
// quedan en LOG_DIR/csp.log). Para aplicarla, CSP_APLICAR=1.

const crypto = require('crypto');

const APLICAR = process.env.CSP_APLICAR === '1';
const PRODUCCION = process.env.NODE_ENV === 'production';

const GOOGLE = 'https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com';
// Los PDF del boletín se abren en un iframe (panel del PDF) desde el
// servidor del Poder Judicial, con puerto propio (consultabpj...:2096).
const PDF = 'https://*.poderjudicialcdmx.gob.mx:*';

function hashesEnLinea(html) {
  const hashes = new Set();
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (/\ssrc\s*=/i.test(attrs)) continue;
    const tipo = (attrs.match(/\stype\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
    if (tipo && !/javascript|module/i.test(tipo)) continue; // JSON-LD y otros datos no se ejecutan
    hashes.add(`'sha256-${crypto.createHash('sha256').update(m[2], 'utf8').digest('base64')}'`);
  }
  return [...hashes];
}

function politica(html) {
  return [
    "default-src 'self'",
    `script-src 'self' ${hashesEnLinea(html).join(' ')} https://www.googletagmanager.com`.replace(/\s+/g, ' '),
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: ${GOOGLE}`,
    `connect-src 'self' ${GOOGLE}`,
    `frame-src ${PDF}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    'report-uri /csp-report',
    'report-to csp',
  ].join('; ');
}

// Encabezados para una página HTML ya armada.
function encabezadosHtml(html) {
  return {
    [APLICAR ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only']: politica(html),
    'Reporting-Endpoints': 'csp="/csp-report"',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

// Para todas las respuestas: HSTS solo en producción y detrás de https.
function encabezadosComunes(req) {
  if (!PRODUCCION || req.headers['x-forwarded-proto'] !== 'https') return {};
  return { 'Strict-Transport-Security': 'max-age=31536000' };
}

module.exports = { encabezadosHtml, encabezadosComunes, hashesEnLinea, politica };
