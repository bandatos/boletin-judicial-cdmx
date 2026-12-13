// reintento.js — páginas 503 y 429 que se recargan solas. Adaptado de
// send503 de abrimos-web-modules/lib/server/send503.js (Abrimos.info, commit
// ab27cf4): el mismo script error-retry.js en línea, con su hash en una CSP
// propia de la respuesta, Retry-After para los rastreadores y no-store.
// Cambios: textos en español del boletín, sirve para 503 y 429, y el mensaje
// lo pone quien llama.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const script = fs.readFileSync(path.join(__dirname, 'error-retry.js'), 'utf8');
if (/<\/script/i.test(script)) throw new Error('error-retry.js no puede tener </script');
const hash = 'sha256-' + crypto.createHash('sha256').update(script).digest('base64');
const CSP = `default-src 'none'; script-src '${hash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function paginaReintento(res, { status = 503, retryAfter = 30, titulo, mensaje } = {}) {
  if (!res.headersSent) {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Retry-After': String(retryAfter),
      'Cache-Control': 'no-store',
      'Content-Security-Policy': CSP,
    });
  }
  res.end(
    '<!doctype html><html lang="es"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${esc(titulo || 'El sitio no responde por un momento')}</title>` +
    '<style>body{font:1.05rem/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#1a1a1a}</style>' +
    `<h1>${esc(titulo || 'El sitio no responde por un momento')}</h1>` +
    `<p>${esc(mensaje || 'Puede ser una actualización. Volvemos a intentar solos.')}</p>` +
    '<div id="errorRetry">' +
    '<p id="errorRetryMsg" hidden>Reintentando en <span id="errorRetrySeconds"></span> s</p>' +
    '<p id="errorRetryGaveUp" hidden>Sigue sin responder. Prueba de nuevo en unos minutos.</p>' +
    '</div><p><a href="/">Ir a la portada</a></p>' +
    `<script>${script}</script>`
  );
}

module.exports = { paginaReintento, hashReintento: hash };
