// Registro de accesos, límite por IP, CSP, sitemaps, /health y páginas de
// reintento. Aparte de http.test.js porque necesita LOG_DIR y el limitador
// prendido desde el arranque.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildFixtureDb, buildFixtureScraperData } = require('./fixtures');

const LOGS = fs.mkdtempSync(path.join(os.tmpdir(), 'boletin-logs-'));
process.env.DB_PATH = buildFixtureDb();
process.env.SCRAPER_DATA_DIR = buildFixtureScraperData();
process.env.NODE_ENV = 'development';
process.env.LOG_DIR = LOGS;
const { requestListener } = require('../lib/router');
const registro = require('../lib/registro');
const limitador = require('../lib/limitador');

let server;
let base;
test.before(async () => {
  server = http.createServer(requestListener);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const pedir = (ruta, opts) => fetch(base + ruta, opts).then(async r => ({ status: r.status, headers: r.headers, body: await r.text() }));
const leerLogs = nombre => fs.readdirSync(LOGS).filter(a => a.startsWith(nombre)).map(a => fs.readFileSync(path.join(LOGS, a), 'utf8')).join('');

test('registro de accesos: un archivo por día, sin la URL ni lo buscado', async () => {
  await pedir('/buscar?q=thebart', { headers: { 'User-Agent': 'Mozilla/5.0; compatible; ChatGPT-User/1.0', Referer: 'https://chatgpt.com/c/1' } });
  await registro.flush();
  const hoy = new Date().toISOString().slice(0, 10);
  const texto = fs.readFileSync(path.join(LOGS, `acceso-${hoy}.log`), 'utf8');
  assert.match(texto, /"p":"buscar"/);
  assert.match(texto, /"bot":"ChatGPT-User"/);
  assert.match(texto, /"ref":"chatgpt.com"/);
  assert.doesNotMatch(texto, /thebart/);
});

test('limitador: ráfaga por IP, la IP es la última de X-Forwarded-For, los bots por nombre', () => {
  const req = (xff, ua = 'Mozilla/5.0') => ({ headers: { 'x-forwarded-for': xff, 'user-agent': ua }, socket: {} });
  assert.equal(limitador.ipDe(req('1.1.1.1, 9.9.9.9')), '9.9.9.9');
  const t = 1e12;
  for (let i = 0; i < 10; i++) assert.equal(limitador.revisar('busqueda', req('falsa, 5.5.5.5'), t + i), null);
  assert.ok(limitador.revisar('busqueda', req('otra, 5.5.5.5'), t + 20) > 0);
  assert.equal(limitador.revisar('busqueda', req('6.6.6.6'), t + 20), null);
  // ChatGPT sale de IPs compartidas: se cuenta por bot, con más margen.
  for (let i = 0; i < 49; i++) assert.equal(limitador.revisar('busqueda', req('7.7.7.7', 'ChatGPT-User/1.0'), t + i), null);
  assert.equal(limitador.revisar('regla-que-no-existe', req('8.8.8.8'), t), null);
});

test('recorridos (temporal): solo campos de la lista, sin URL ni lo buscado', async () => {
  const cuerpo = JSON.stringify({ v: 'abc123', t: 'ver', p: 'buscar', q: 1, f: ['anio'], us: 'chatgpt.com', um: '<script>', w: 390, url: '/buscar?q=garcia', texto: 'garcia' });
  const r = await pedir('/api/recorrido', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: cuerpo });
  assert.equal(r.status, 204);
  await pedir('/api/recorrido', { method: 'POST', body: JSON.stringify({ v: 'abc123', t: 'fin', p: 'buscar', h: 1, s: 80, seg: 12, c: ['→expediente'], por: 'salió' }) });
  await pedir('/api/recorrido', { method: 'POST', body: JSON.stringify({ v: 'abc123', t: 'ev', p: 'buscar', n: 'intencion', valor: 'abogado', otro: 'x' }) });
  await pedir('/api/recorrido', { method: 'POST', body: JSON.stringify({ v: 'MALO!', t: 'ver', p: 'x' }) });
  await registro.flush();
  const texto = leerLogs('recorridos');
  assert.match(texto, /"v":"abc123","t":"ver","p":"buscar","q":1,"f":\["anio"\]/);
  assert.match(texto, /"t":"fin".*"c":\["→expediente"\],"por":"salió"/);
  assert.match(texto, /"t":"ev","p":"buscar","n":"intencion","valor":"abogado"\}/);
  assert.match(texto, /"us":"chatgpt\.com"/);
  assert.doesNotMatch(texto, /garcia|MALO|<script>|"um"/);
});

test('limiter de Abrimos: recorta las IPs antes de escribir', () => {
  const { anonimizarIPs } = require('../lib/limiter/logs');
  assert.equal(anonimizarIPs('Blocked global:187.190.12.34 | x'), 'Blocked global:187.190.12.x | x');
  assert.equal(anonimizarIPs('global:2806:2f0:9a41:1234:: y ::ffff:10.1.2.3'), 'global:2806:2f0:9a41::x y ::ffff:10.1.2.x');
  assert.equal(anonimizarIPs('a las 18:22:03 con Chrome/120.0.0.0'), 'a las 18:22:03 con Chrome/120.0.0.0');
});

test('limiter de Abrimos: páginas de la base, 30 por minuto por IP, registro sin la IP entera', async () => {
  const persona = ip => ({ headers: { 'X-Forwarded-For': ip, 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0', 'Accept-Language': 'es-MX' } });
  for (let i = 0; i < 30; i++) assert.notEqual((await pedir(`/fecha?n=${i}`, persona('203.0.113.77'))).status, 429, `pedido ${i}`);
  const corte = await pedir('/expediente/1-x', persona('203.0.113.77'));
  assert.equal(corte.status, 429);
  assert.ok(Number(corte.headers.get('retry-after')) > 0);
  assert.match(corte.body, /Muchas páginas seguidas/);
  // Otra IP sigue. El bloqueo es de la regla: la portada sigue abierta.
  assert.notEqual((await pedir('/fecha', persona('203.0.113.78'))).status, 429);
  assert.equal((await pedir('/', persona('203.0.113.77'))).status, 200);
  const limiter = require('../lib/limiter');
  await limiter._limiter.flushLogs();
  const texto = leerLogs('rate-limit-blocks');
  assert.match(texto, /Blocked item_lookup:203\.0\.113\.x/);
  assert.doesNotMatch(texto, /203\.0\.113\.77/);
});

test('limiter de Abrimos: un bot no puede mandar formularios', async () => {
  const r = await pedir('/opinion', { method: 'POST', headers: { 'X-Forwarded-For': '198.51.100.5', 'User-Agent': 'Scrapy/2.11' }, body: 'x=1' });
  assert.equal(r.status, 403);
});

test('limitador: la búsqueda número 11 en 10 s responde 429 con Retry-After y se recarga sola', async () => {
  let ultima;
  for (let i = 0; i < 11; i++) ultima = await pedir(`/buscar?q=garcia${i}`, { headers: { 'X-Forwarded-For': '10.9.9.9' } });
  assert.equal(ultima.status, 429);
  assert.ok(Number(ultima.headers.get('retry-after')) > 0);
  assert.match(ultima.body, /Muchas búsquedas seguidas/);
  assert.match(ultima.body, /id="errorRetry"/);
  assert.match(ultima.headers.get('content-security-policy'), /script-src 'sha256-/);
  // La portada no tiene límite.
  assert.equal((await pedir('/', { headers: { 'X-Forwarded-For': '10.9.9.9' } })).status, 200);
});

test('CSP en modo reporte, con el hash de cada script en línea, y COOP', async () => {
  const r = await pedir('/');
  const csp = r.headers.get('content-security-policy-report-only');
  assert.ok(csp);
  assert.equal(r.headers.get('content-security-policy'), null);
  const { hashesEnLinea } = require('../lib/seguridad');
  const hashes = hashesEnLinea(r.body);
  assert.ok(hashes.length >= 1);
  for (const h of hashes) assert.ok(csp.includes(h), h);
  assert.match(csp, /frame-src https:\/\/\*\.poderjudicialcdmx\.gob\.mx:\*/);
  assert.match(csp, /report-uri \/csp-report/);
  assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(r.headers.get('strict-transport-security'), null); // solo en producción
});

test('/csp-report guarda el tipo de página y lo bloqueado, sin la ruta completa', async () => {
  const cuerpo = JSON.stringify({ 'csp-report': {
    'document-uri': 'https://boletinjudicial.bandatos.org/expediente/123-garcia-perez-juan?x=1',
    'effective-directive': 'script-src-elem', 'blocked-uri': 'https://malo.example/x.js?token=1',
  } });
  const r = await pedir('/csp-report', { method: 'POST', headers: { 'Content-Type': 'application/csp-report' }, body: cuerpo });
  assert.equal(r.status, 204);
  await registro.csp.flush();
  const texto = leerLogs('csp');
  assert.match(texto, /"pagina":"expediente"/);
  assert.match(texto, /"bloqueado":"https:\/\/malo.example"/);
  assert.doesNotMatch(texto, /garcia|token/);
});

test('sitemaps: índice, páginas y empresas, y robots.txt los anuncia', async () => {
  const robots = await pedir('/robots.txt');
  assert.match(robots.body, /^Sitemap: https:\/\/boletinjudicial\.bandatos\.org\/sitemap\.xml$/m);
  const indice = await pedir('/sitemap.xml');
  assert.equal(indice.status, 200);
  assert.match(indice.headers.get('content-type'), /application\/xml/);
  assert.match(indice.body, /<loc>https:\/\/boletinjudicial\.bandatos\.org\/sitemaps\/paginas\.xml<\/loc>/);
  const paginas = await pedir('/sitemaps/paginas.xml');
  assert.match(paginas.body, /<loc>https:\/\/boletinjudicial\.bandatos\.org\/<\/loc>/);
  assert.doesNotMatch(paginas.body, /\/(buscar|expediente|personas|fecha)/);
  const empresas = (indice.body.match(/sitemaps\/(empresas-\d+)\.xml/) || [])[1];
  if (empresas) assert.match((await pedir(`/sitemaps/${empresas}.xml`)).body, /\/empresas\//);
  assert.equal((await pedir('/sitemaps/empresas-999.xml')).status, 404);
  assert.equal((await pedir('/sitemaps/..%2Fx.xml')).status, 404);
});

test('/health: "ok" para el contenedor y JSON con ?detalle', async () => {
  assert.equal((await pedir('/health')).body, 'ok');
  const d = JSON.parse((await pedir('/health?detalle')).body);
  assert.equal(d.db, true);
  assert.equal(typeof d.demora_p99_ms, 'number');
  assert.ok(d.memoria_mb > 0);
});

test('página 503 que se recarga sola: Retry-After, no-store y su propia CSP', () => {
  const { paginaReintento, hashReintento } = require('../lib/reintento');
  const res = { headersSent: false, writeHead(s, h) { this.s = s; this.h = h; }, end(b) { this.b = b; } };
  paginaReintento(res, { titulo: 'X <y>' });
  assert.equal(res.s, 503);
  assert.equal(res.h['Retry-After'], '30');
  assert.equal(res.h['Cache-Control'], 'no-store');
  assert.ok(res.h['Content-Security-Policy'].includes(hashReintento));
  assert.match(res.b, /<h1>X &lt;y&gt;<\/h1>/);
});

test('recorridos (temporal): la página de resultados trae el conteo y el registro guarda espera, fichas y total', async () => {
  const r = await pedir('/buscar?q=thebart');
  assert.equal(r.status, 200);
  assert.match(r.body, /id="result-count"[^>]*data-fichas="\d+"/);
  await pedir('/api/recorrido', { method: 'POST', body: JSON.stringify({ v: 'abc124', t: 'ev', p: 'buscar', n: 'busqueda_resultado', espera: 640, fichas: 12, total: '>1000', q: 'secreto' }) });
  registro.flush && await registro.flush();
  const dia = new Date().toISOString().slice(0, 10);
  const txt = fs.readFileSync(path.join(LOGS, `recorridos-${dia}.log`), 'utf8');
  assert.match(txt, /"n":"busqueda_resultado","espera":"640","fichas":"12","total":">1000"/);
  assert.ok(!txt.includes('secreto'));
});
