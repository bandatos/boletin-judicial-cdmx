const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { buildFixtureDb, buildFixtureScraperData } = require('./fixtures');

process.env.DB_PATH = buildFixtureDb();
process.env.SCRAPER_DATA_DIR = buildFixtureScraperData();
process.env.NODE_ENV = 'development'; // evita minificación en el test de estáticos
process.env.LIMITADOR = '0'; // el límite por IP se prueba en infra.test.js
const { requestListener } = require('../lib/router');

let server;
let base;

test.before(async () => {
  server = http.createServer(requestListener);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

async function get(pathAndQuery) {
  const res = await fetch(base + pathAndQuery);
  const body = await res.text();
  return { status: res.status, body };
}

test('GET / responde 200 y trae el formulario de búsqueda', async () => {
  const { status, body } = await get('/buscar');
  assert.equal(status, 200);
  assert.match(body, /Boletín Judicial CDMX/);
  assert.match(body, /<form class="form-busqueda-resultados" id="search-box"/);
  assert.match(body, /name="q"/);
});

test('GET /?q=... hace la búsqueda server-side y agrupa por expediente', async () => {
  const { status, body: html } = await get('/buscar?q=thebart');
  assert.equal(status, 200);
  assert.match(html, /<mark>Thebart<\/mark>/);
  const body = html.replace(/<\/?mark>/g, '');
  assert.match(body, /2 casos/);
  assert.doesNotMatch(body, /\(\d+ avisos\)/);
  assert.match(body, /Esquivel Thebart Alejandro/);
  assert.doesNotMatch(body, /class="exp-item-meta"/); // la tarjeta ya no cuenta movimientos
});

test('GET /?tipo=... filtra por tipo exacto', async () => {
  const { body } = await get('/buscar?tipo=' + encodeURIComponent('Ordinario Civil'));
  assert.match(body, /722\/2016/);
  // El tag del resultado debe ser "Ord. Civil"; "Sucesorio Familiar" solo
  // puede aparecer como <option> del dropdown, nunca como resultado (tag).
  assert.doesNotMatch(body, /class="tag">Sucesorio Familiar</);
});

test('GET /?anio=... filtra por año', async () => {
  const { body } = await get('/buscar?anio=2024');
  assert.match(body, /García Pérez Juan/);
  assert.doesNotMatch(body, /Esquivel Thebart/);
});

test('GET /buscar sin filtros no muestra resultados (estado inicial)', async () => {
  const { body } = await get('/buscar');
  assert.doesNotMatch(body, /id="result-list"/);
});

test('GET /expediente/:idslug muestra el detalle con todos los avisos', async () => {
  const { status, body } = await get('/expediente/2-esquivel-thebart-alejandro');
  assert.equal(status, 200);
  assert.match(body, /184\/2025/);
  assert.match(body, /Qué pasó: 2 movimientos/);
});

test('GET /expediente/:id sin slug también funciona (parseInt ignora lo que sigue)', async () => {
  const { status, body } = await get('/expediente/2');
  assert.equal(status, 200);
  assert.match(body, /184\/2025/);
});

test('GET /expediente/:idslug con id inexistente devuelve 404', async () => {
  const { status, body } = await get('/expediente/999999-lo-que-sea');
  assert.equal(status, 404);
  assert.match(body, /No encontramos esa página/);
});

test('GET /expediente/:idslug muestra la ficha sin PDF embebido y con links relacionados', async () => {
  const { body } = await get('/expediente/2');
  // El boletín se abre desde cada aviso (panel lateral), no embebido.
  assert.doesNotMatch(body, /<embed /);
  assert.match(body, /class="ver-pdf"[^>]*data-pdf="https:\/\/example\.org\/boletin1\.pdf"/);
  // Línea de tiempo ordenada por fecha: el 5 de junio antes que el 20 de marzo.
  assert.ok(body.indexOf('datetime="2026-06-05"') < body.indexOf('datetime="2026-03-20"'));
  assert.match(body, /Juicios de tipo Sucesorio Familiar/);
  // Número para copiar, aclaración del contenido y qué hacer con el número.
  assert.match(body, /class="boton-copiar boton-texto"/);
  assert.match(body, /Lo que dice cada acuerdo no se publica/);
  // Rediseño 2026-11: número y juzgado arriba, último movimiento con el
  // PDF, Guardar, resumen y, después de la línea de tiempo, qué hacer.
  assert.match(body, /class="ficha-id"[\s\S]*184\/2025[\s\S]*class="expediente-titulo"/);
  assert.match(body, /class="ultimo-mov"[\s\S]*class="datos-expediente"[\s\S]*class="ficha-acciones"><a class="ver-pdf boton ancho"[\s\S]*class="bloque-guardar"[\s\S]*boton-guardar/);
  assert.match(body, /class="exp-datos"[\s\S]*Secretaría A/);
  assert.match(body, /class="que-hacer"[\s\S]*Mi Tribunal[\s\S]*todo-derecho-vecino[\s\S]*boton-copiar/);
  // El correo de maqueta sale de la ficha pública.
  assert.doesNotMatch(body, /<details class="alerta-maqueta/);
  // La pregunta del equipo va después de los avisos.
  assert.ok(body.indexOf('class="linea-tiempo"') < body.indexOf('id="intencion"'));
  assert.match(body, /class="avisos-titulo"[^>]*>Qué pasó: 2 movimientos<small> · del /);
  assert.match(body, /Otros casos del Juzgado Trigésimo de lo Familiar<\/a> \(1 caso\)/);
});

test('GET /expediente/:id/avisos devuelve la línea de tiempo sin layout', async () => {
  const { status, body } = await get('/expediente/2/avisos');
  assert.equal(status, 200);
  assert.match(body, /^<ol class="linea-tiempo">/);
  assert.doesNotMatch(body, /<html/);
  assert.equal((await get('/expediente/999999/avisos')).status, 404);
});

test('la búsqueda muestra cada expediente con los avisos encontrados y el enlace a la ficha', async () => {
  const { body } = await get('/buscar?q=esquivel');
  assert.match(body, /class="exp-item"[\s\S]*class="exp-item-num"[^>]*>Exp\. 184\/2025/);
  // Tarjeta: partes, juzgado y número, último movimiento y Guardar.
  assert.match(body, /class="exp-item-partes"[\s\S]*class="exp-item-id"[\s\S]*class="exp-item-num" href="\/expediente\/\d+[^"]*"[^>]*>Exp\. 184\/2025/);
  assert.match(body, /Último movimiento: <time datetime="2026-06-05">5 jun\. 2026<\/time>/);
  assert.doesNotMatch(body, /avisos encontrados/);
  assert.match(body, /class="boton-guardar boton-guardar-chico"[^>]*data-id="\d+"/);
  // Sin despliegue de avisos ni enlaces a fechas o boletines: eso está en la ficha.
  assert.doesNotMatch(body, /class="exp-avisos"/);
  assert.doesNotMatch(body, /class="exp-item"[\s\S]*?class="ver-pdf"[\s\S]*?<\/article>/);
});

test('el header es igual en todas las páginas (salvo el ítem activo del menú)', async () => {
  const header = async path => (await get(path)).body
    .match(/<header class="site-header">[\s\S]*?<\/header>/)[0]
    .replace(/ class="(activo)?"/g, '')
    .replace(/ aria-current="page"/g, '');
  const home = await header('/');
  for (const path of ['/buscar', '/expediente/2', '/fecha', '/sources']) {
    assert.equal(await header(path), home, `header distinto en ${path}`);
  }
});

test('todas las páginas traen el footer', async () => {
  for (const path of ['/', '/expediente/2', '/sources']) {
    const { body } = await get(path);
    assert.match(body, /class="site-footer"/, `falta footer en ${path}`);
  }
});

test('GET /sources explica el origen de los datos y las limitaciones', async () => {
  const { status, body } = await get('/sources');
  assert.equal(status, 200);
  assert.match(body, /Boletín Judicial/);
  assert.match(body, /Información básica/);
  assert.match(body, /class="breadcrumbs"/);
  assert.match(body, /No incluye/);
  assert.match(body, /Domicilios, RFC/);
  assert.match(body, /Empresas identificadas/);
  assert.match(body, /\d+(\.\d)?% de los movimientos queda clasificado/);
  assert.match(body, /Conjunto de datos original/);
});

test('GET /static/css/main.css sirve el CSS', async () => {
  const { status, body } = await get('/static/css/main.css');
  assert.equal(status, 200);
  assert.match(body, /\.chart-box/);
});

test('GET a una ruta desconocida devuelve 404', async () => {
  const { status } = await get('/no-existe');
  assert.equal(status, 404);
});

test('en producción, /static sirve la versión minificada y la cachea a disco', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const minPath = path.join(__dirname, '..', 'static', 'css', 'main.min.css');
  fs.rmSync(minPath, { force: true });

  process.env.NODE_ENV = 'production';
  try {
    const { status, body } = await get('/static/css/main.css');
    assert.equal(status, 200);
    assert.ok(fs.existsSync(minPath), 'debería haber generado el .min.css');
    const original = fs.readFileSync(path.join(__dirname, '..', 'static', 'css', 'main.css'), 'utf8');
    assert.ok(body.length < original.length, 'el minificado debería pesar menos');
  } finally {
    process.env.NODE_ENV = 'development';
    fs.rmSync(minPath, { force: true });
  }
});

test('num() formatea con separador de miles (es-MX)', () => {
  const { pugLocals } = require('../lib/views');
  assert.equal(pugLocals.num(1234567), '1,234,567');
  assert.equal(pugLocals.num(500), '500');
});

test('la ficha ofrece ver los avisos tal como salieron, sin enlaces al texto plano', async () => {
  const { body } = await get('/expediente/2');
  assert.match(body, /class="avisos-textos"/);
  assert.match(body, /<li data-aviso="\d+">/);
  assert.doesNotMatch(body, /href="\/api\/aviso\//);
  // El texto plano ya no se sirve: no lee el boletín.
  assert.equal((await get('/api/aviso/2')).status, 404);
});

test('GET /api/aviso/:id devuelve el texto del aviso leído de disco', async () => {
  // El aviso 2 es del boletín 2, que tiene .txt en el fixture.
  const { status, body } = await get('/api/aviso/2?json=1');
  assert.equal(status, 200);
  const { texto } = JSON.parse(body);
  assert.match(texto, /Sucesorio Familiar 1 Acdo\. Núm\. Exp\. 184\/2025\./);
  // No debe filtrarse el texto de otro aviso del mismo archivo.
  assert.doesNotMatch(texto, /999\/2020/);
  assert.equal((await get('/api/aviso/999999?json=1')).status, 404);
});

test('findExcerpt elige la aparición del expediente más cercana a la actora', () => {
  const { findExcerpt } = require('../lib/raw-text');
  const texto = 'Banco X vs. Pérez Juan. Esp. Hip. 1 Acdo. Núm. Exp. 10/2024.\n'
    + 'Banco X vs. López Ana. Esp. Hip. 1 Acdo. Núm. Exp. 1184/2025.\n'
    + 'Banco X vs. Ruiz Eva. Esp. Hip. 2 Acdos. Núm. Exp. 184/2025.\n'
    + 'Gómez vs. Díaz. Cnpcyf Alimentos Núm. Exp. 6703/2026, Prevención. 1 Acdo.\n';
  assert.equal(findExcerpt(texto, { actora: 'Banco X', expediente: '184/2025' }),
    'Banco X vs. Ruiz Eva. Esp. Hip. 2 Acdos. Núm. Exp. 184/2025.');
  assert.equal(findExcerpt(texto, { actora: 'Gómez', expediente: '6703/2026' }),
    'Gómez vs. Díaz. Cnpcyf Alimentos Núm. Exp. 6703/2026, Prevención. 1 Acdo.');
  // Dos avisos del mismo expediente el mismo día: desempata la marca.
  const dos = 'Ana vs. Juan. Esp. Familiar 4 Acdos. Núm. Exp. 1232/2026. '
    + 'Ana vs. Juan. Esp. Familiar Aud. 272-B Sent. Def. 1 Núm. Exp. 1232/2026 SOLO CONSULTA LA SECRETARIA.';
  assert.equal(findExcerpt(dos, { actora: 'Ana', expediente: '1232/2026', marca: /\bSent\b/i }),
    'Ana vs. Juan. Esp. Familiar Aud. 272-B Sent. Def. 1 Núm. Exp. 1232/2026');
  assert.equal(findExcerpt(dos, { actora: 'Ana', expediente: '1232/2026', marca: /\b4\s+Acdos?\b/i }),
    'Ana vs. Juan. Esp. Familiar 4 Acdos. Núm. Exp. 1232/2026.');
});

test('GET /juzgado/:slug lista los expedientes de ese juzgado', async () => {
  const { status, body } = await get('/juzgado/trigesimo-de-lo-familiar');
  assert.equal(status, 200);
  assert.match(body, /<h1>Juzgado Trigésimo de lo Familiar<\/h1>/);
  assert.match(body, /184\/2025/);
  assert.doesNotMatch(body, /722\/2016/); // es de otro juzgado
});

test('GET /juzgado/:slug con slug inexistente devuelve 404', async () => {
  const { status } = await get('/juzgado/no-existe');
  assert.equal(status, 404);
});

test('GET /juzgado/:slug + ?q= combina el juzgado con más filtros', async () => {
  const { body } = await get('/juzgado/trigesimo-de-lo-familiar?q=thebart');
  assert.match(body, /184\/2025/);
});

test('el link "otros casos del mismo juzgado" apunta a /juzgado/:slug', async () => {
  const { body } = await get('/expediente/2');
  assert.match(body, /href="\/juzgado\/trigesimo-de-lo-familiar"/);
});

test('noindex en fichas, juzgados y búsquedas, no en la portada', async () => {
  const noindex = /<meta name="robots" content="noindex">/;
  assert.doesNotMatch((await get('/')).body, noindex);
  assert.match((await get('/buscar?q=thebart')).body, noindex);
  assert.match((await get('/expediente/1')).body, noindex);
  assert.match((await get('/juzgado/trigesimo-de-lo-familiar')).body, noindex);
});

test('GET /fecha abre el último boletín con calendario y órganos', async () => {
  const { status, body } = await get('/fecha');
  assert.equal(status, 200);
  assert.match(body, /viernes 5 de junio de 2026/);
  assert.match(body, /class="cal-day ab-ayuda selected"/);
  assert.match(body, /Juzgado Trigésimo de lo Familiar/);
  assert.match(body, /<meta name="robots" content="noindex">/);
});

test('GET /fecha/:iso?organo= muestra los avisos con link al PDF en su página', async () => {
  const { body } = await get('/fecha/2026-06-05?organo=trigesimo-de-lo-familiar');
  assert.match(body, /Esquivel Thebart Alejandro/);
  assert.match(body, /boletin1\.pdf#page=3/);
  assert.match(body, /ver boletín \(p\. 3\)/);
  assert.doesNotMatch(body, /Tello de Meneses/);
});

test('GET /fecha/:iso?q= filtra en todo el día; día sin boletín y fecha inválida', async () => {
  const { body } = await get('/fecha/2026-06-05?q=tello');
  assert.match(body, /Tello de Meneses/);
  assert.doesNotMatch(body, /Esquivel Thebart Alejandro<\/b>/);
  const vacio = await get('/fecha/2026-06-06');
  assert.equal(vacio.status, 200);
  assert.match(vacio.body, /No hay boletín del sábado 6 de junio de 2026/);
  assert.equal((await get('/fecha/no-es-fecha')).status, 404);
});

test('GET /?q=NNN/AAAA busca por expediente', async () => {
  const { body } = await get('/buscar?q=' + encodeURIComponent('184/2025'));
  assert.match(body, /1 caso\b/);
  assert.match(body, /Exp\. 184\/2025/);
});

test('GET /fecha con desplegables ?a=&m= muestra ese mes', async () => {
  const { body } = await get('/fecha/2026-06-05?a=2026&m=3');
  assert.match(body, /<option value="3" selected>marzo<\/option>/);
  assert.match(body, /<option value="2026" selected>2026<\/option>/);
  assert.match(body, /href="\/fecha\/2026-03-20"/); // boletín 2 del fixture
  // El día elegido no cambia: se sigue viendo el 5 de junio.
  assert.match(body, /viernes 5 de junio de 2026/);
});

const PERSONAS_FIXTURE = /García Pérez Juan|Pérez Gómez Ana|Esquivel Thebart|Tello de Meneses|Ramírez Sin Tipo/;

test('GET /empresas lista empresas, indexable y sin nombres de personas', async () => {
  const { status, body } = await get('/empresas');
  assert.equal(status, 200);
  assert.match(body, /href="\/empresas\/constructora-ejemplo"/);
  assert.match(body, /Banco Ejemplo S\.A\./);
  assert.doesNotMatch(body, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(body, PERSONAS_FIXTURE);
  const filtro = await get('/empresas?q=banco');
  assert.doesNotMatch(filtro.body, /href="\/empresas\/constructora-ejemplo"/);
});

test('GET /empresas/:slug muestra expedientes sin nombrar personas', async () => {
  const { status, body } = await get('/empresas/constructora-ejemplo');
  assert.equal(status, 200);
  assert.match(body, /Exp\. 55\/2024/);
  assert.match(body, /Exp\. 77\/2025/);
  assert.match(body, /persona\(s\) física\(s\)/);
  assert.match(body, /href="\/empresas\/banco-ejemplo"/);
  // Misma tarjeta que la búsqueda: avisos y fecha, y la ficha para el detalle.
  assert.match(body, /class="exp-item"[\s\S]*Último movimiento:/);
  assert.match(body, /class="exp-item-num"/);
  // Reportar este perfil lleva a la sección de reportes de privacidad.
  assert.match(body, /href="\/privacidad#reportar"[^>]*>Reportar este perfil/);
  assert.doesNotMatch(body, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(body, PERSONAS_FIXTURE);
  assert.equal((await get('/empresas/no-existe')).status, 404);
});

test('la ficha de expediente linkea a las empresas del caso', async () => {
  const { body } = await get('/expediente/4');
  assert.match(body, /href="\/empresas\/constructora-ejemplo"/);
});

test('el texto del aviso se lee también de .txt.gz', async () => {
  const id = (await get('/expediente/4')).body.match(/data-aviso="(\d+)"/)[1];
  const { body } = await get(`/api/aviso/${id}?json=1`);
  assert.match(JSON.parse(body).texto, /Núm\. Exp\. 55\/2024/);
});

test('GET / es la portada: buscador general, tablas y sin nombres de personas', async () => {
  const { status, body } = await get('/');
  assert.equal(status, 200);
  assert.match(body, /<h1>Encuentra un juicio con el nombre de cualquiera de las partes<\/h1>/);
  assert.match(body, /<form class="form-busqueda" method="GET" action="\/buscar" role="search"/);
  // Las tablas y el gráfico quedan solo en escritorio.
  assert.match(body, /class="solo-escritorio"[\s\S]*role="tablist"/);
  assert.match(body, /href="\/empresas\/constructora-ejemplo"/);
  assert.match(body, /href="\/fecha\/2026-06-05"/);
  assert.match(body, /href="\/juzgado\/decimo-de-lo-civil"/);
  assert.match(body, /role="tablist"/);
  assert.doesNotMatch(body, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(body, PERSONAS_FIXTURE);
});
test('todas las páginas llevan la marca de Bandatos y ninguna la de Sociedad.info', async () => {
  for (const path of ['/', '/buscar', '/buscar?q=thebart', '/fecha', '/sources', '/expediente/2', '/empresas/constructora-ejemplo', '/personas']) {
    const { body } = await get(path);
    assert.match(body, /bandatos-logo\.webp/, `falta el logo en ${path}`);
    assert.match(body, /href="https:\/\/bandatos\.org"/, `falta el link en ${path}`);
    assert.doesNotMatch(body, /sociedad\.?info/i, `aparece Sociedad.info en ${path}`);
  }
});

test('la portada: la caja primero, sin cifras, y las secciones como enlaces', async () => {
  const { body } = await get('/');
  const hero = body.match(/<section class="portada-hero">[^]*?<\/section>/)[0];
  assert.match(hero, /placeholder="Nombre y apellidos"/);
  assert.doesNotMatch(hero, /empresas<\/a>/);
  // El último boletín, a un toque: quien vuelve entra directo a la página del día.
  assert.match(hero, /<p class="portada-hoy"><a href="\/fecha\/\d{4}-\d{2}-\d{2}">Ver el último boletín →<\/a>/);
  const botones = body.match(/<nav class="acciones-portada"[^]*?<\/nav>/)[0];
  for (const href of ['/empresas', '/fecha', '/sources']) {
    assert.match(botones, new RegExp(`href="${href}"`));
  }
});
test('GET /personas lista personas, siempre con noindex', async () => {
  const { status, body } = await get('/personas');
  assert.equal(status, 200);
  assert.match(body, /<meta name="robots" content="noindex">/);
  assert.match(body, /href="\/personas\/esquivel-thebart-alejandro"/);
  const filtro = await get('/personas?q=garcia');
  assert.match(filtro.body, /<meta name="robots" content="noindex">/);
  assert.match(filtro.body, /García Pérez Juan/);
  assert.doesNotMatch(filtro.body, /Esquivel Thebart/);
});

test('GET /personas/:slug muestra sus expedientes como actora y demandada, con noindex', async () => {
  const { status, body } = await get('/personas/esquivel-thebart-alejandro');
  assert.equal(status, 200);
  assert.match(body, /<meta name="robots" content="noindex">/);
  assert.match(body, /Exp\. 184\/2025/);
  assert.match(body, /Exp\. 722\/2016/); // como demandada ("su Sucesión")
  assert.doesNotMatch(body, /Exp\. 55\/2024/);
  assert.equal((await get('/personas/no-existe')).status, 404);
});

test('GET /health responde 200', async () => {
  const res = await fetch(base + '/health');
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'ok');
});

test('las imágenes se sirven byte a byte (sin corromperlas como texto)', async () => {
  const res = await fetch(base + '/static/img/bandatos-logo.webp');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/webp');
  const bytes = Buffer.from(await res.arrayBuffer());
  const original = require('fs').readFileSync(require('path').join(__dirname, '..', 'static', 'img', 'bandatos-logo.webp'));
  assert.ok(bytes.equals(original));
});

test('el paginador muestra primera, ventana, "…" y última, con la actual marcada', () => {
  const { renderTemplate } = require('../lib/views');
  const html = renderTemplate('personas', {
    req: {}, q: '', lista: { rows: [], total: 1000, pagina: 10, paginas: 20 },
  });
  const nav = html.match(/<nav class="pagesContainer[^]*?<\/nav>/)[0];
  const paginas = [...nav.matchAll(/>(\d+)<\/a>/g)].map(m => Number(m[1]));
  assert.deepEqual(paginas, [1, 9, 10, 11, 12, 20]);
  assert.match(nav, /aria-current="page"[^>]*>10</);
  assert.match(nav, /href="\/personas\?p=9"[^>]*rel="prev"/);
  assert.equal((nav.match(/page-ellipsis/g) || []).length, 2);
});

test('el paginador sin total conocido muestra la siguiente pero no la última', () => {
  const { renderTemplate } = require('../lib/views');
  const html = renderTemplate('parte', {
    req: {}, clase: 'persona', parte: { nombre: 'X', slug: 'x', avisos: 1, como_actora: 1, como_demandada: 0 },
    totalExpedientes: null, chart: null, tipos: null,
    expedientes: { grupos: [], pagina: 3, hayMas: true, paginas: null },
  });
  const nav = html.match(/<nav class="pagesContainer[^]*?<\/nav>/)[0];
  assert.match(nav, /href="\/personas\/x\?p=4"[^>]*rel="next"/);
  assert.doesNotMatch(nav, /Última página/);
  assert.match(html, /150\+/);
});

test('el conteo de una búsqueda grande dice "muchos casos" y pagina sin NaN', () => {
  const { renderTemplate } = require('../lib/views');
  const db = require('../lib/db');
  const html = renderTemplate('index', {
    req: {}, q: 'x', tipo: '', anio: '', tipos: [], anios: [], chart: db.getYearChart(), searched: true,
    resultado: { grupos: [], pagina: 2, hayMas: true, totalExpedientes: null, totalAvisos: null },
    groups: [], hrefPagina: n => `/buscar?q=x&p=${n}`, formAction: '/buscar', heading: null,
    candidatos: db.CANDIDATOS, porPagina: db.EXPEDIENTES_POR_PAGINA,
  });
  assert.match(html, /Muchos casos/);
  assert.doesNotMatch(html, /NaN/);
  assert.match(html, /href="\/buscar\?q=x&amp;p=3"/);
});

test('GET /buscar con resultados no muestra NaN', async () => {
  const { body } = await get('/buscar?q=thebart');
  assert.doesNotMatch(body, /NaN/);
});

test('empresa y persona usan la misma ficha: resumen con pestañas y expedientes', async () => {
  const empresa = (await get('/empresas/constructora-ejemplo')).body;
  const persona = (await get('/personas/esquivel-thebart-alejandro')).body;
  for (const body of [empresa, persona]) {
    assert.match(body, /class="tarjeta-titulo"/);
    assert.match(body, /Expedientes/);
    assert.match(body, /Del más reciente al más viejo/);
  }
  assert.match(persona, /id="tab-resumen-tipos"/);
  assert.match(persona, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(empresa, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(empresa, PERSONAS_FIXTURE);
});

test('CSS inline en el head, sin pedir main.css aparte', async () => {
  const { body } = await get('/');
  assert.match(body, /<style>[^<]*\.tarjeta\{[^<]*<\/style>/);
  assert.doesNotMatch(body, /href="\/static\/css\/main\.css/);
});

test('assets con versión por hash, cacheados como inmutables', async () => {
  const { body } = await get('/');
  const logo = body.match(/src="(\/static\/img\/bandatos-logo\.webp\?v=[0-9a-f]{10})"/)[1];
  assert.match(body, /<script src="\/static\/js\/behavior\.js\?v=[0-9a-f]{10}" defer>/);
  const res = await fetch(base + logo);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const sinVersion = await fetch(base + '/static/img/bandatos-logo.webp');
  assert.equal(sinVersion.headers.get('cache-control'), 'public, max-age=3600');
});

test('el HTML lleva ETag y responde 304 si no cambió', async () => {
  const res = await fetch(base + '/sources');
  const etag = res.headers.get('etag');
  assert.ok(etag);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  const again = await fetch(base + '/sources', { headers: { 'If-None-Match': etag } });
  assert.equal(again.status, 304);
});

test('accesibilidad: main, salto al contenido, un h1, selects con nombre y sin envío automático', async () => {
  for (const ruta of ['/', '/buscar', '/buscar?q=thebart', '/fecha', '/empresas', '/personas', '/sources', '/empresas/constructora-ejemplo']) {
    const { body } = await get(ruta);
    assert.match(body, /<main id="contenido">/, `main en ${ruta}`);
    assert.match(body, /<a class="saltar" href="#contenido">/, `salto en ${ruta}`);
    assert.equal((body.match(/<h1[ >]/g) || []).length, 1, `un h1 en ${ruta}`);
    assert.doesNotMatch(body, /onchange="this\.form\.submit\(\)"/, `envío automático en ${ruta}`);
  }
  const buscar = (await get('/buscar')).body;
  assert.match(buscar, /<select id="tipo" name="tipo" aria-label="Tipo de juicio">/);
  assert.match(buscar, /class="chart" role="group" aria-label="[^"]*"/);
  assert.match(buscar, /role="img" aria-label="\d{4}: /);
});

test('con una búsqueda no se muestra el gráfico general; sin resultados hay sugerencias', async () => {
  assert.doesNotMatch((await get('/buscar?q=thebart')).body, /class="chart-box"/);
  assert.match((await get('/buscar')).body, /class="chart-box"/);
  assert.match((await get('/buscar?q=zzzqqq')).body, /Busca solo un apellido/);
});

test('búsqueda: expediente en otros formatos y combinado con un nombre', async () => {
  for (const q of ['184-2025', 'exp. 184/2025', 'expediente 0184/2025', '184/25']) {
    const body = (await get('/buscar?' + new URLSearchParams({ q }))).body;
    assert.match(body, /Exp\. 184\/2025/, q);
  }
  const mixto = (await get('/buscar?' + new URLSearchParams({ q: 'esquivel 184/2025' }))).body;
  assert.match(mixto, /Exp\. 184\/2025/);
  assert.doesNotMatch(mixto, /Exp\. 722\/2016/);
});

test('búsqueda: fichas que coinciden, prefijo y palabras del mismo lado', async () => {
  const body = (await get('/buscar?q=garcia')).body;
  assert.match(body, /¿Buscas a alguna de estas personas\?/);
  assert.match(body, /href="\/personas\/garcia-perez-juan"/);
  assert.match((await get('/buscar?' + new URLSearchParams({ q: 'esquivel theb' }))).body, /Exp\. 184\/2025/, 'prefijo de la última palabra');
  // "tello thebart": cada palabra está en un lado distinto del juicio 722/2016;
  // como ningún aviso las tiene juntas, se avisa y se muestran igual.
  const repartidas = (await get('/buscar?' + new URLSearchParams({ q: 'tello thebart' }))).body;
  assert.match(repartidas, /Ningún caso tiene todas esas palabras del mismo lado/);
  assert.match(repartidas, /Exp\. 722\/2016/);
  const juntas = (await get('/buscar?' + new URLSearchParams({ q: 'esquivel thebart' }))).body;
  assert.doesNotMatch(juntas, /Ningún caso tiene todas esas palabras del mismo lado/);
});

test('¿Quisiste decir…? ante una errata, y nada si la búsqueda está bien escrita', async () => {
  const errata = (await get('/buscar?' + new URLSearchParams({ q: 'esquivel thebrat' }))).body;
  assert.match(errata, /¿Quisiste decir/);
  assert.match(errata, /href="\/buscar\?q=esquivel\+thebart">«esquivel thebart»<\/a>/);
  assert.doesNotMatch((await get('/buscar?q=thebart')).body, /¿Quisiste decir/);
  assert.match((await get('/buscar?' + new URLSearchParams({ q: 'constructra' }))).body, /«constructora»/);
});

test('pie con la fecha del último boletín cargado', async () => {
  const { body } = await get('/buscar');
  assert.match(body, /Datos hasta el boletín del/);
});

test('Mis expedientes: página noindex y API con ids numéricos y tope', async () => {
  const pagina = await get('/mis-expedientes');
  assert.equal(pagina.status, 200);
  assert.match(pagina.body, /id="mis-expedientes"/);
  assert.match(pagina.body, /name="robots" content="noindex"/);

  const res = await fetch(`${base}/api/expedientes?ids=1,abc,999999999`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const datos = await res.json();
  assert.ok(datos.hasta);
  assert.equal(datos.expedientes.length, 2);
  assert.equal(datos.expedientes[0].encontrado, true);
  assert.match(datos.expedientes[0].href, /^\/expediente\/1-/);
  assert.equal(datos.expedientes[1].encontrado, false);
});

test('maqueta de alertas: ya no está en la ficha, la vista previa sigue', async () => {
  const ficha = await get('/expediente/1');
  assert.doesNotMatch(ficha.body, /alerta-correo/);
  const previa = await get('/alertas/ejemplo?id=1');
  assert.equal(previa.status, 200);
  assert.match(previa.body, /vista previa/);
  assert.match(previa.body, /no es una notificación oficial/);
  assert.equal((await get('/alertas/ejemplo?id=x')).status, 404);
});

test('rediseño: resumen narrativo en la ficha, sin IA y con enlaces a los avisos', async () => {
  const { body } = await get('/expediente/2');
  assert.match(body, /class="resumen"[\s\S]*Lo que pasó, en resumen/);
  assert.match(body, /Escrito por un programa con reglas fijas, sin IA\./);
  assert.match(body, /href="\/sources#resumenes"/);
  // Cada aviso de la línea de tiempo tiene un ancla para el resumen.
  assert.match(body, /<li[^>]* id="aviso-\d+"/);
});

test('rediseño: Mis casos, la dirección vieja redirige y la API acepta POST', async () => {
  const r = await fetch(base + '/mis-expedientes', { redirect: 'manual' });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('location'), '/mis-casos');
  const { status, body } = await get('/mis-casos');
  assert.equal(status, 200);
  assert.match(body, /<h1 class="titulo-seccion">Mis casos<\/h1>/);
  assert.match(body, /No guardamos tu lista en el servidor/);
  const post = await fetch(base + '/api/expedientes', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'ids=1,2',
  });
  assert.equal(post.status, 200);
  assert.equal(JSON.parse(await post.text()).expedientes.length, 2);
});

test('/api/textos/:id trae los textos de todos los movimientos en un pedido', async () => {
  const r = await fetch(base + '/api/textos/1');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.ok(j.textos && Object.keys(j.textos).length >= 1);
  assert.equal((await fetch(base + '/api/textos/999999')).status, 404);
});

test('rediseño: novedades de Mis casos sin correo (punto en el encabezado y aviso en la portada)', async () => {
  const { body } = await get('/');
  assert.match(body, /<span class="nuevos-casos" data-nuevos-casos hidden>/);
  assert.match(body, /<p class="novedades-casos" id="novedades-casos" hidden><a href="\/mis-casos"><\/a><\/p>/);
  const priv = (await get('/privacidad')).body;
  assert.match(priv, /boletin-casos-movidos/);
});

test('rediseño: metodología, privacidad y menú Más', async () => {
  const r = await fetch(base + '/metodologia', { redirect: 'manual' });
  assert.equal(r.status, 301);
  const met = await get('/sources');
  assert.equal(met.status, 200);
  assert.match(met.body, /id="resumenes"/);
  assert.match(met.body, /github\.com\/bandatos\/boletin-judicial-cdmx\/blob\/main\/scraper\/PARSEO\.md/);
  assert.match(met.body, /Lo que corre\s+todos los días no usa IA/);
  const priv = await get('/privacidad');
  assert.equal(priv.status, 200);
  assert.match(priv.body, /id="reportar"/);
  assert.match(priv.body, /Secretaría Anticorrupción y Buen Gobierno/);
  const { body } = await get('/');
  assert.match(body, /<button class="abrir-mas" type="button" aria-expanded="false" aria-controls="menu-mas">Más<\/button>/);
  assert.match(body, /href="\/privacidad"/);
});

test('rediseño: la app instalable tiene manifest y service worker', async () => {
  const m = await fetch(base + '/manifest.webmanifest');
  assert.equal(m.status, 200);
  const man = JSON.parse(await m.text());
  assert.equal(man.display, 'standalone');
  assert.match(man.start_url, /origen=pwa/);
  assert.ok(man.icons.some(i => i.sizes === '512x512'));
  const sw = await fetch(base + '/sw.js');
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type'), /javascript/);
  assert.match((await get('/')).body, /<link rel="manifest" href="\/manifest.webmanifest">/);
});

test('sin tablas de estadísticas (base vieja) las secciones nuevas dan 404 y no salen en el menú', async () => {
  for (const ruta of ['/salas', '/juzgados', '/tipos', '/salas/primera-sala-civil', '/tipos/ordinario-civil']) {
    assert.equal((await get(ruta)).status, 404, ruta);
  }
  const { body } = await get('/buscar');
  assert.doesNotMatch(body, /href="\/salas"/);
});

test('robots.txt deja fuera las páginas que nombran personas', async () => {
  const res = await fetch(base + '/robots.txt');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/plain/);
  const t = await res.text();
  for (const r of ['/buscar', '/expediente/', '/personas', '/fecha', '/juzgado/']) assert.match(t, new RegExp(`Disallow: ${r}`));
  assert.doesNotMatch(t, /Disallow: \/empresas/);
});

test('canonical: dominio público, ruta y solo la página', async () => {
  const canon = body => (body.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
  assert.equal(canon((await get('/')).body), 'https://boletinjudicial.bandatos.org/');
  assert.equal(canon((await get('/empresas?orden=nombre&p=2')).body), 'https://boletinjudicial.bandatos.org/empresas?p=2');
  assert.equal(canon((await get('/empresas?p=1')).body), 'https://boletinjudicial.bandatos.org/empresas');
  assert.equal(canon((await get('/novedades?m=1')).body), 'https://boletinjudicial.bandatos.org/novedades');
  assert.equal(canon((await get('/no-existe-esta-ruta')).body), undefined);
  const { canonical } = require('../lib/views');
  assert.equal(canonical({ url: '/buscar?q=juan&p=abc' }), 'https://boletinjudicial.bandatos.org/buscar');
});

test('sin GA en desarrollo y tests', async () => {
  assert.doesNotMatch((await get('/')).body, /googletagmanager/);
});

test('la búsqueda con resultados trae la pregunta de intención, con el formulario de opinión', async () => {
  const { body } = await get('/buscar?q=thebart');
  assert.match(body, /<section class="intencion" id="intencion"/);
  assert.match(body, /localStorage\.getItem\('boletin-intencion'\)/);
  // Una vez por navegador aunque no se responda (behavior.js la marca al verse).
  assert.match(body, /localStorage\.getItem\('boletin-intencion-mostrada'\)\) c \+= ' intencion-vista'/);
  assert.match(body, /data-valor="propio"/);
  assert.match(body, /<form class="opinion" action="\/opinion" method="POST" data-lugar="pregunta"/);
  assert.doesNotMatch(body, /docs\.google\.com/);
  const vacia = await get('/buscar?q=zzzzqqqq');
  assert.doesNotMatch(vacia.body, /id="intencion"/);
});

test('el log anota el dominio de origen externo y el bot conocido', () => {
  const { origen, bot } = require('../lib/logger');
  const req = (headers) => ({ headers });
  assert.equal(origen(req({ host: 'x.org', referer: 'https://chatgpt.com/c/123?q=juan' })), ' ref=chatgpt.com');
  assert.equal(origen(req({ host: 'x.org:3000', referer: 'http://x.org/buscar' })), '');
  assert.equal(origen(req({ host: 'x.org' })), '');
  assert.equal(bot(req({ 'user-agent': 'Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0' })), ' bot=ChatGPT-User');
  assert.equal(bot(req({ 'user-agent': 'Mozilla/5.0 (iPhone) Safari/604.1' })), '');
});

test('la ficha de empresa trae la pregunta de intención con sus opciones, la de persona no', async () => {
  const { body } = await get('/empresas/constructora-ejemplo');
  assert.match(body, /id="intencion"/);
  assert.match(body, /¿Por qué consultas esta empresa\?/);
  assert.match(body, /data-valor="propio"[^>]*>Tengo un juicio con esta empresa/);
  assert.doesNotMatch(body, /data-valor="conocido"/);
  const personas = await get('/personas');
  const slug = (personas.body.match(/href="\/personas\/([^"?]+)"/) || [])[1];
  if (slug) assert.doesNotMatch((await get('/personas/' + slug)).body, /id="intencion"/);
});

test('/novedades muestra el CHANGELOG agrupado por día, sin el criterio', async () => {
  const { status, body } = await get('/novedades');
  assert.equal(status, 200);
  assert.match(body, /<h1>Novedades<\/h1>/);
  assert.match(body, /<time datetime="2026-10-14">/);
  assert.doesNotMatch(body, /Qué no entra/);
  assert.match((await get('/')).body, /href="\/novedades"/);
});

test('parsear de novedades: solo lo de debajo de la marca, días sin líneas fuera', () => {
  const { parsear } = require('../lib/novedades');
  const dias = parsear('# X\n## 2020-01-01\n- no\n<!-- novedades -->\n## 2026-01-02\n- uno\n- dos\n## 2026-01-01\n');
  assert.deepEqual(dias, [{ fecha: '2026-01-02', cambios: ['uno', 'dos'] }]);
});

test('parsear de novedades: lo de "### Sin publicar" no se muestra', () => {
  const { parsear } = require('../lib/novedades');
  const dias = parsear('<!-- novedades -->\n## 2026-01-02\n- uno\n\n### Sin publicar\n\n- oculto\n## 2026-01-01\n- viejo\n');
  assert.deepEqual(dias, [{ fecha: '2026-01-02', cambios: ['uno'] }, { fecha: '2026-01-01', cambios: ['viejo'] }]);
  assert.doesNotMatch(require('fs').readFileSync(require.resolve('../../CHANGELOG.md'), 'utf8').split('<!-- novedades -->')[1].split('### Sin publicar')[0], /Menú Más del celular/);
});

test('la ficha de expediente trae la pregunta de intención y la invitación con botones', async () => {
  const { body } = await get('/expediente/2');
  assert.match(body, /¿Para qué consultas este expediente\?/);
  assert.match(body, /data-lugar="reoferta"/);
  assert.match(body, /id="reoferta"/);
  assert.match(body, /<form class="opinion"[^>]*data-lugar="pdf"/);
  assert.match(body, /<legend>¿Encontraste lo que buscabas\?<\/legend>/);
  assert.match(body, /<input type="radio" name="encontro" value="parte">/);
  assert.doesNotMatch(body, /name="bueno"/);
});

// ── Formulario de opinión: el server reenvía a un Google simulado ──
let google;
const recibidos = [];
let googleFalla = false;
test.before(async () => {
  google = http.createServer((req, res) => {
    let b = '';
    req.on('data', c => { b += c; });
    req.on('end', () => { recibidos.push(new URLSearchParams(b)); res.writeHead(googleFalla ? 500 : 200); res.end('ok'); });
  });
  await new Promise(r => google.listen(0, '127.0.0.1', r));
  process.env.OPINION_FORM_URL = `http://127.0.0.1:${google.address().port}/formResponse`;
});
test.after(() => google.close());

let ipFalsa = 0;
async function opinar(campos, { json = true } = {}) {
  const res = await fetch(base + '/opinion', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': `10.0.0.${++ipFalsa}`, ...(json ? { Accept: 'application/json' } : {}) },
    body: new URLSearchParams(campos).toString(),
  });
  return { status: res.status, location: res.headers.get('location'), body: await res.text() };
}

test('POST /opinion reenvía a Google con los campos del formulario', async () => {
  recibidos.length = 0;
  const r = await opinar({ bueno: ' Encontré mi juicio ', falta: 'Alertas', intencion: 'trabajo', nombre: 'Ana', contacto: 'ana@x.org', acepto: 'si', lugar: 'pregunta' });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.body), { ok: true });
  const g = recibidos[0];
  assert.equal(g.get('entry.' + parseInt('77b91c72', 16)), 'Encontré mi juicio');
  assert.equal(g.get('entry.' + parseInt('3e439be7', 16)), 'Alertas');
  assert.equal(g.get('entry.' + parseInt('3eb00f50', 16)), 'Por trabajo (casos de clientes, periodismo, investigación)');
  assert.equal(g.get('entry.' + parseInt('1bfe728e', 16)), 'Ana');
  assert.equal(g.get('entry.' + parseInt('792af782', 16)), 'Acepto');
});

test('POST /opinion: "¿Encontraste lo que buscabas?" alcanza sola y va a su pregunta de Google', async () => {
  recibidos.length = 0;
  const r = await opinar({ encontro: 'parte' });
  assert.equal(r.status, 200);
  assert.equal(recibidos[0].get('entry.' + parseInt('3554b32a', 16)), 'En parte');
  const invalida = await opinar({ encontro: 'quizas' });
  assert.equal(JSON.parse(invalida.body).error, 'vacio');
  assert.equal(recibidos.length, 1);
});

test('POST /opinion: "otro" va como opción Otro de Google', async () => {
  recibidos.length = 0;
  await opinar({ falta: 'x', intencion: 'otro' });
  const id = 'entry.' + parseInt('3eb00f50', 16);
  assert.equal(recibidos[0].get(id), '__other_option__');
  assert.equal(recibidos[0].get(id + '.other_option_response'), 'Otra cosa');
});

test('POST /opinion rechaza vacío, contacto sin consentimiento y textos largos, sin reenviar', async () => {
  recibidos.length = 0;
  assert.equal((await opinar({ bueno: '  ' })).status, 400);
  const sinOk = await opinar({ bueno: 'x', contacto: '555' });
  assert.equal(sinOk.status, 400);
  assert.equal(JSON.parse(sinOk.body).error, 'consentimiento');
  assert.equal((await opinar({ bueno: 'x'.repeat(2001) })).status, 400);
  assert.equal(recibidos.length, 0);
});

test('POST /opinion con el campo trampa responde bien y no reenvía', async () => {
  recibidos.length = 0;
  const r = await opinar({ bueno: 'spam', sitio: 'http://spam' });
  assert.equal(r.status, 200);
  assert.equal(recibidos.length, 0);
});

test('POST /opinion limita los envíos por IP', async () => {
  const { excedeLimite } = require('../lib/opinion');
  const ip = 'prueba-limite';
  for (let i = 0; i < 5; i++) assert.equal(excedeLimite(ip, 1000 + i), false);
  assert.equal(excedeLimite(ip, 2000), true);
  assert.equal(excedeLimite(ip, 1000 + 3600 * 1000 + 10), false);
});

test('POST /opinion avisa si Google falla', async () => {
  googleFalla = true;
  try {
    const r = await opinar({ bueno: 'x' });
    assert.equal(r.status, 502);
    assert.equal(JSON.parse(r.body).error, 'envio');
  } finally { googleFalla = false; }
});

test('sin JS: POST /opinion redirige a la página de gracias, y con error vuelve con lo escrito', async () => {
  const ok = await opinar({ bueno: 'x' }, { json: false });
  assert.equal(ok.status, 303);
  assert.equal(ok.location, '/opinion?enviado=1');
  assert.match((await get('/opinion?enviado=1')).body, /¡Gracias! Lo leemos todo\./);
  const mal = await opinar({ encontro: 'no', falta: 'mi texto', nombre: 'Ana' }, { json: false });
  assert.equal(mal.status, 400);
  assert.match(mal.body, /marca que aceptas/);
  assert.match(mal.body, />mi texto<\/textarea>/);
  assert.match(mal.body, /<input type="radio" name="encontro" value="no" checked>/);
});

test('GET /opinion muestra el formulario, linkeado desde el pie; otros métodos y rutas no aceptan POST', async () => {
  const { status, body } = await get('/opinion');
  assert.equal(status, 200);
  assert.match(body, /data-lugar="pagina"/);
  assert.match(body, /name="robots" content="noindex"/);
  assert.match((await get('/novedades')).body, /href="\/opinion"/);
  assert.equal((await fetch(base + '/buscar', { method: 'POST', body: 'q=x' })).status, 405);
  assert.equal((await fetch(base + '/opinion', { method: 'PUT', body: 'q=x' })).status, 405);
  assert.equal((await fetch(base + '/opinion', { method: 'POST', body: 'x'.repeat(9000) }).catch(() => ({ status: 413 }))).status, 413);
});

// Enlace a la versión pública: extrae las URLs firmadas de la respuesta xajax del SIVEP.
test('sivep: urlsDeRespuesta toma documentPath y desescapa &amp;', () => {
  const { urlsDeRespuesta } = require('../lib/sivep');
  const xml = "<td><abbr title='Sentencia original'><a href='https://gestordocumental.poderjudicialcdmx.gob.mx/preview/document?disk=volumen11&amp;documentPath=%2FEstructuras%2FTSJ%2FSIVEP%2F1%2F28%2Fx.pdf&amp;expires=1&amp;signature=ab' class='btn'></a></abbr></td>";
  const urls = urlsDeRespuesta(xml);
  assert.equal(urls.size, 1);
  assert.equal(urls.get('/Estructuras/TSJ/SIVEP/1/28/x.pdf'),
    'https://gestordocumental.poderjudicialcdmx.gob.mx/preview/document?disk=volumen11&documentPath=%2FEstructuras%2FTSJ%2FSIVEP%2F1%2F28%2Fx.pdf&expires=1&signature=ab');
});

test('expandirAbreviaturas: solo las de la lista y sin tocar las mayúsculas del boletín', () => {
  const { expandirAbreviaturas } = require('../lib/actuaciones');
  assert.equal(expandirAbreviaturas('Revocadas Autorizaciones y Dom. Procesal Cóny. Sra.'), 'Revocadas Autorizaciones y Domicilio Procesal Cónyuge Señora');
  assert.equal(expandirAbreviaturas('Desahoga Vista Mp'), 'Desahoga Vista Ministerio Público');
  // Sin verificar, queda como está; y no se expande dentro de otra palabra.
  assert.equal(expandirAbreviaturas('Oficio Rpp'), 'Oficio Rpp');
  assert.equal(expandirAbreviaturas('Domingo Mpio.'), 'Domingo Mpio.');
});

test('desempeño ordenado por nombre (salas y juzgados) no falla', async () => {
  // Con la base del fixture sin estadísticas da 404; lo que no debe dar es 500.
  for (const ruta of ['/salas?orden=nombre', '/juzgados?orden=nombre']) {
    assert.notEqual((await get(ruta)).status, 500);
  }
});
