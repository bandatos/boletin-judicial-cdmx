// db.js — capa de datos. Lee el MISMO boletin.sqlite que genera
// scraper/build_db.py (el que también consume el sitio estático en sql.js
// del lado del cliente) — el schema no cambia, solo cambia quién lo lee.

const path = require('path');
const Database = require('better-sqlite3');
const { slugify } = require('./slug');
const busqueda = require('./busqueda');
const actuaciones = require('./actuaciones');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', '..', 'boletin.sqlite');

let db = null;

function getDb() {
  if (!db) {
    db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
    db.pragma('query_only = ON');
  }
  return db;
}

// Reabre la base y descarta los agregados en memoria. La llama
// litigios-cdmx.js cuando cambia el archivo en disco (en dev y en producción).
// Cambia cada vez que se reabre la base: la caché de HTML del router lo usa
// para descartar lo renderizado con la base anterior.
let generacion = 0;
function getGeneracion() {
  return generacion;
}

function reloadDb() {
  generacion++;
  if (db) db.close();
  db = null;
  resumen = null;
  resumenEmpresas = null;
  resumenPersonas = null;
  portada = null;
  ultimaFecha = null;
  metaBase = null;
  columnas.clear();
  tablas.clear();
  estadisticas = null;
  getDb();
}

const MAX_RESULTS = 100;
const MAX_ROWS = 500;
const CHART_YEARS = 15;

// Agregados sobre toda la tabla (tipos, años, gráfico, conteos por tipo y
// por juzgado, total). Con el histórico completo (~30M entradas) cada uno
// es un recorrido de la tabla entera, así que se calculan una sola vez por
// apertura de la DB (reloadDb() los descarta) en vez de en cada request.
let resumen = null;

function getResumen() {
  if (resumen) return resumen;
  const d = getDb();

  // Un solo recorrido: (anio, tipo) -> n. De ahí salen el total, los
  // conteos por tipo, la lista de años y el gráfico.
  // Precalculado por build_db.py (resumen_anio_tipo); bases anteriores lo
  // cuentan acá.
  const porAnioTipo = hayTabla('resumen_anio_tipo')
    ? d.prepare('SELECT anio, tipo, n FROM resumen_anio_tipo').all()
    : d.prepare(`
      SELECT anio, tipo_juicio_norm AS tipo, COUNT(*) AS n
      FROM entradas GROUP BY anio, tipo_juicio_norm
    `).all();

  const porTipo = new Map();
  const anios = new Set();
  let total = 0;
  for (const { anio, tipo, n } of porAnioTipo) {
    total += n;
    if (tipo) porTipo.set(tipo, (porTipo.get(tipo) || 0) + n);
    if (anio) anios.add(anio);
  }

  // resumen_juzgado o, en bases anteriores, idx_expediente (juzgado,
  // expediente) como índice cubriente.
  const porJuzgado = new Map(
    d.prepare(hayTabla('resumen_juzgado')
      ? 'SELECT juzgado, n FROM resumen_juzgado'
      : 'SELECT juzgado, COUNT(*) AS n FROM entradas WHERE juzgado IS NOT NULL GROUP BY juzgado')
      .all().map(r => [r.juzgado, r.n])
  );
  const slugs = new Map([...porJuzgado.keys()].map(j => [slugify(j), j]));

  // Boletines por fecha, para el calendario de /fecha (unos 2,000: chico).
  const boletinesPorFecha = new Map();
  for (const b of d.prepare(`
    SELECT id, fecha_iso, pdf_url, n_entradas AS n, entrada_desde AS desde, entrada_hasta AS hasta
    FROM boletines WHERE fecha_iso IS NOT NULL AND n_entradas > 0 ORDER BY fecha_iso, id
  `).all()) {
    if (!boletinesPorFecha.has(b.fecha_iso)) boletinesPorFecha.set(b.fecha_iso, []);
    boletinesPorFecha.get(b.fecha_iso).push(b);
  }
  const fechas = [...boletinesPorFecha.keys()];

  // Casos (expedientes distintos) por tipo y por órgano, precalculados por
  // el build (resumen_casos). En bases anteriores no hay: la ficha cuenta
  // los del juzgado al momento (idx_expediente) y no da el número por tipo.
  // Filas (órgano, tipo, año, n): unas decenas de miles, en memoria.
  const casosTipo = new Map();
  const casosOrgano = new Map();
  const casosFilas = hayTabla('resumen_casos') && hayColumna('resumen_casos', 'organo')
    ? d.prepare('SELECT organo, tipo, anio, n FROM resumen_casos').all()
    : null;
  for (const r of casosFilas || []) {
    if (r.tipo) casosTipo.set(r.tipo, (casosTipo.get(r.tipo) || 0) + r.n);
    if (r.organo) casosOrgano.set(r.organo, (casosOrgano.get(r.organo) || 0) + r.n);
  }

  resumen = { porAnioTipo, porTipo, anios, total, porJuzgado, slugs, boletinesPorFecha, fechas, casosTipo, casosOrgano, casosFilas };
  return resumen;
}

function getTipos() {
  return [...getResumen().porTipo.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 200)
    .map(([tipo]) => tipo);
}

// Años del expediente para el filtro. Se descartan los imposibles: son
// errores de tipeo del propio boletín ("Núm. Exp. 567/9678").
function getAnios() {
  const hoy = new Date().getFullYear();
  return [...getResumen().anios].filter(a => a >= 1900 && a <= hoy).sort((a, b) => b - a);
}

// No hay tabla de juzgados ni un id propio — el nombre completo (tal cual
// aparece en el boletín) es la única identidad. Para /juzgado/:slug hay que
// resolver el slug contra los nombres reales.
function findJuzgadoBySlug(slug) {
  return getResumen().slugs.get(slug) || null;
}

const COLS_AVISO_BASE = `e.id, e.boletin_id, e.actora, e.demandada, e.tipo_juicio, e.tipo_juicio_norm,
             e.expediente, e.juzgado, e.sala, e.secretaria, e.pagina, e.num_acdos, b.fecha, b.fecha_iso, b.pdf_url`;
// Columnas de lo que pasó en cada aviso (etiqueta, descripción, cuaderno).
// Las bases viejas no las tienen: van como NULL y las páginas muestran el
// conteo de acuerdos, como antes. Las usan todas las listas de avisos, para
// que la etiqueta salga igual en la ficha, la búsqueda, la vista por fecha,
// empresas, personas y Mis expedientes.
function colsActuacion(alias = 'e') {
  return ['tipo_actuacion', 'tipo_acuerdo', 'descripcion', 'cuaderno']
    .map(c => (hayColumna('entradas', c) ? `${alias}.${c}` : `NULL AS ${c}`)).join(', ');
}
function colsAviso() {
  return `${COLS_AVISO_BASE}, ${colsActuacion('e')}`;
}

// Tramos de ids en los que el orden de los ids es el de las fechas, del más
// nuevo al más viejo. Los ids no son cronológicos (las corridas del scraper
// se cargan de la más nueva a la más vieja, ver build_db.py), pero los avisos
// de cada boletín son contiguos y, dentro de una corrida, crecen con la fecha.
function getTramos() {
  const r = getResumen();
  if (r.tramos) return r.tramos;
  const tramos = [];
  for (const iso of [...r.fechas].reverse()) {
    for (const b of [...r.boletinesPorFecha.get(iso)].reverse()) {
      if (b.desde == null) continue;
      const t = tramos[tramos.length - 1];
      if (t && b.hasta === t.lo - 1) t.lo = b.desde;
      else tramos.push({ lo: b.desde, hi: b.hasta });
    }
  }
  r.tramos = tramos;
  return tramos;
}

// Avisos que cumplen `where`, del más reciente al más viejo, hasta `limite`.
// Si hay pocos (menos de CANDIDATOS) se traen todos y se ordenan acá; si son
// muchos (un apellido común, un tipo de juicio) se recorren los tramos del
// más nuevo al más viejo con ORDER BY id DESC, que no ordena todo.
// `colId`: la columna por la que se acota el rango (f.rowid si hay FTS, así
// el índice FTS recibe el rango).
const CANDIDATOS = 5000;
// CROSS JOIN fija el orden: primero el índice FTS (con el rango de ids) y
// después la tabla. Con JOIN, SQLite a veces arranca por un índice de la
// tabla (tipo de juicio) y consulta el FTS fila por fila: 5 s en vez de 50 ms.
const FROM_FTS = 'entradas_fts f CROSS JOIN entradas e ON e.id = f.rowid';
function avisosRecientes({ from, where, params, limite, colId = 'e.id' }) {
  const d = getDb();
  const base = `SELECT ${colsAviso()} FROM ${from} LEFT JOIN boletines b ON e.boletin_id = b.id WHERE ${where}`;
  const candidatos = d.prepare(`${base} LIMIT ${CANDIDATOS}`).all(...params);
  const porFecha = (a, b) => String(b.fecha_iso || '').localeCompare(String(a.fecha_iso || '')) || b.id - a.id;
  if (candidatos.length < CANDIDATOS) {
    return { rows: candidatos.sort(porFecha).slice(0, limite), total: candidatos.length };
  }
  const stmt = d.prepare(`${base} AND ${colId} BETWEEN ? AND ? ORDER BY ${colId} DESC LIMIT ?`);
  const rows = [];
  for (const t of getTramos()) {
    rows.push(...stmt.all(...params, t.lo, t.hi, limite - rows.length));
    if (rows.length >= limite) break;
  }
  return { rows: rows.sort(porFecha), total: null };
}

// Consulta de avisos por nombre, expediente o filtros: { from, where,
// params, colId } para avisosRecientes / paginaExpedientes, o null si no hay
// nada que buscar.
function consultaAvisos({ q, tipo, anio, juzgado }) {
  const filtros = [];
  const params = [];
  if (tipo) { filtros.push('e.tipo_juicio_norm = ?'); params.push(tipo); }
  if (anio) { filtros.push('e.anio = ?'); params.push(Number(anio)); }
  if (juzgado) { filtros.push('e.juzgado = ?'); params.push(juzgado); }

  // Número de expediente en cualquier formato (ver busqueda.parsearExpediente):
  // no está en el índice FTS, se busca por prefijo en la columna. GLOB y no
  // LIKE: es sensible a mayúsculas y así SQLite puede usar idx_expediente_num.
  // Si además hay palabras ("garcia 184/2025"), se buscan en el FTS.
  const { expediente, palabras } = busqueda.parsearConsulta(q);
  if (expediente) {
    filtros.unshift('e.expediente GLOB ?');
    params.unshift(`${expediente}*`);
    return {
      from: 'entradas e', where: filtros.join(' AND '), params, expediente, palabras,
      filtro: busqueda.filtroPalabras(palabras),
    };
  }
  if (palabras.length) {
    return {
      from: FROM_FTS, colId: 'f.rowid', expediente, palabras,
      where: ['entradas_fts MATCH ?', ...filtros].join(' AND '),
      params: [busqueda.consultaFts(palabras), ...params],
      filtro: busqueda.filtroMismoLado(palabras),
      // Para paginaExpedientes: el MATCH aparte y los filtros sin texto.
      fts: { match: busqueda.consultaFts(palabras), where: filtros.join(' AND '), params },
    };
  }
  if (filtros.length) return { from: 'entradas e', where: filtros.join(' AND '), params, expediente, palabras };
  return null;
}

// Avisos del más reciente al más viejo, hasta MAX_ROWS; `total` es null si
// hay más de CANDIDATOS.
function searchEntradas(filtros) {
  const c = consultaAvisos(filtros);
  return c ? avisosRecientes({ ...c, limite: MAX_ROWS }) : { rows: [], total: 0 };
}

// Página de expedientes (agrupados como groupByExpediente), del que tiene el
// aviso más reciente al más viejo. Trae solo los avisos que hacen falta:
// recorre los tramos del más nuevo al más viejo en lotes, con un cursor de
// id dentro de cada tramo, hasta juntar los expedientes de la página y uno
// más (para saber si hay otra). Con pocos resultados (menos de CANDIDATOS)
// se traen todos y los totales son exactos. `filtro`: condición extra sobre
// cada aviso (la ficha de persona exige el nombre exacto).
// Devuelve { grupos, pagina, hayMas, totalExpedientes, totalAvisos }; los
// totales son null cuando no se conocen. Cada grupo lleva solo los avisos
// recorridos: en un expediente largo pueden faltar los más viejos.
// (EXPEDIENTES_POR_PAGINA, 50, está con las empresas.)
// En la búsqueda, 20 por página (rediseño 2026-11): en el celular 50
// tarjetas eran 20 mil px de página.
const RESULTADOS_POR_PAGINA = 20;
const LOTE = 1000;
const MAX_RECORRIDOS = 200000;
const TOPE_CASOS = 2000;
// Tiempo extra para contar, en ms, con la página ya llena. Con texto, desde
// que los ids del FTS se piden una sola vez (lotesFts), cada lote extra es
// una lectura por ids: 150 ms alcanzan para llegar a 2,000 casos o al total
// exacto en apellidos comunes (+20 a 150 ms por búsqueda en local). Sin
// texto no se usa: cada lote por rango sigue siendo caro y el total sale de
// resumen_casos.
const CONTAR_MS = Number(process.env.CONTAR_MS ?? 150);

// Con texto, cada consulta al índice FTS lee las listas completas de cada
// palabra (y expande el prefijo de la última) aunque se acote el rango de
// ids: ~200 ms por tramo. Si el filtro de "mismo lado" descarta mucho, se
// recorrían decenas de tramos ("rodriguez perez juan": 20 consultas, 2.3 s;
// 3 s en producción). Ahora se piden todos los ids una vez (0.3 s con
// "garcia", 2.8M) y los movimientos se leen por lotes de ids.
function lotesFts(d, fts) {
  const ids = d.prepare('SELECT rowid FROM entradas_fts WHERE entradas_fts MATCH ?').pluck().all(fts.match);
  const desc = (a, b) => b - a;
  const stmt = d.prepare(`SELECT ${colsAviso()} FROM entradas e LEFT JOIN boletines b ON e.boletin_id = b.id
    WHERE e.id IN (SELECT value FROM json_each(?))${fts.where ? ` AND ${fts.where}` : ''} ORDER BY e.id DESC`);
  const leer = lote => stmt.all(JSON.stringify(lote), ...fts.params);
  return { total: ids.length, ids, leer, desc };
}

function paginaExpedientes({ from, where, params, colId = 'e.id', pagina, filtro = () => true, maxCandidatos = CANDIDATOS, porPagina = EXPEDIENTES_POR_PAGINA, fts = null }) {
  const d = getDb();
  const p = Math.max(1, parseInt(pagina, 10) || 1);
  const desde = (p - 1) * porPagina;
  const base = `SELECT ${colsAviso()} FROM ${from} LEFT JOIN boletines b ON e.boletin_id = b.id WHERE ${where}`;
  const porFecha = (a, b) => String(b.fecha_iso || '').localeCompare(String(a.fecha_iso || '')) || b.id - a.id;

  // Con filtros además del texto, cuántos cumplen todo solo se sabe leyendo:
  // primero la consulta de siempre, y los ids del FTS si hace falta recorrer.
  let lf = fts && !fts.where ? lotesFts(d, fts) : null;
  const candidatos = lf
    ? (lf.total < maxCandidatos ? lf.leer(lf.ids) : new Array(maxCandidatos))
    : d.prepare(`${base} LIMIT ${maxCandidatos}`).all(...params);
  if (fts && !lf && candidatos.length >= maxCandidatos) lf = lotesFts(d, fts);
  if (candidatos.length < maxCandidatos) {
    const rows = candidatos.filter(filtro).sort(porFecha);
    const grupos = groupByExpediente(rows);
    return {
      grupos: grupos.slice(desde, desde + porPagina), pagina: p,
      hayMas: grupos.length > desde + porPagina,
      totalExpedientes: grupos.length, totalAvisos: rows.length,
      todos: rows, // todos los avisos (pocos): para resumir por año y tipo
    };
  }

  const stmt = d.prepare(`${base} AND ${colId} BETWEEN ? AND ? ORDER BY ${colId} DESC LIMIT ${LOTE}`);
  const necesarios = desde + porPagina + 1;
  const vistos = [];
  const claves = new Set();
  let recorridos = 0;
  // Con la página llena se sigue recorriendo solo para contar casos, hasta
  // TOPE_CASOS o CONTAR_MS más: "más de 2,000 casos" en vez de "muchos".
  // Si se terminan antes, el total es exacto.
  let llena = false;
  let llenaEn = 0;
  let agotado = true;
  // ids del FTS en orden ascendente: los de un tramo se buscan por bisección.
  const primerMayorIgual = (x) => { let a = 0, b = lf.ids.length; while (a < b) { const m = (a + b) >> 1; if (lf.ids[m] < x) a = m + 1; else b = m; } return a; };
  recorrer: for (const t of getTramos()) {
    let hi = t.hi;
    while (hi >= t.lo) {
      let lote;
      let hayMasEnTramo;
      if (lf) {
        // Como la consulta por rango: hasta LOTE movimientos que cumplan los
        // filtros (con tipo o año, de cada 1000 ids quedan pocos).
        const lo = primerMayorIgual(t.lo);
        let fin = primerMayorIgual(hi + 1);
        if (fin <= lo) break;
        lote = [];
        while (fin > lo && lote.length < LOTE) {
          const ini = Math.max(lo, fin - LOTE);
          for (const r of lf.leer(lf.ids.slice(ini, fin))) if (lote.length < LOTE) lote.push(r); else { fin = ini; break; }
          if (lote.length >= LOTE) { fin = primerMayorIgual(lote[lote.length - 1].id); break; }
          fin = ini;
        }
        hayMasEnTramo = fin > lo;
        hi = fin > lo ? lf.ids[fin - 1] : t.lo - 1;
      } else {
        lote = stmt.all(...params, t.lo, hi);
        hayMasEnTramo = lote.length === LOTE;
        if (lote.length) hi = lote[lote.length - 1].id - 1;
      }
      recorridos += lote.length;
      for (const r of lote) {
        if (!filtro(r)) continue;
        const clave = r.expediente ? `${r.juzgado || ''}|${r.sala || ''}|${r.expediente}` : `id${r.id}`;
        if (llena) { claves.add(clave); continue; }
        claves.add(clave);
        vistos.push(r);
      }
      if (!llena && claves.size >= necesarios) { llena = true; llenaEn = Date.now(); }
      if (recorridos >= MAX_RECORRIDOS || (llena && (claves.size >= TOPE_CASOS || Date.now() - llenaEn >= (lf ? CONTAR_MS : 0)))) {
        agotado = false;
        break recorrer;
      }
      if (!hayMasEnTramo) break;
    }
  }
  const grupos = groupByExpediente(vistos);
  return {
    grupos: grupos.slice(desde, desde + porPagina), pagina: p,
    hayMas: grupos.length > desde + porPagina || claves.size > desde + porPagina,
    totalExpedientes: agotado ? claves.size : null, totalAvisos: null,
    casosAlMenos: agotado ? null : claves.size,
  };
}

// Total exacto de avisos cuando contarlo es barato: una sola palabra (se
// cuenta en el índice FTS, 0.1 s para "garcia", 2.7M avisos) o un solo filtro
// sin texto. Con dos palabras o más el total depende del filtro de "mismo
// lado", que hay que aplicar aviso por aviso; con combinaciones de texto y
// filtros hay que cruzar cada coincidencia con la tabla.
function contarAvisos(c, { tipo, anio, juzgado }) {
  const filtros = [tipo, anio, juzgado, c.expediente].filter(Boolean).length;
  if (c.palabras.length === 1 && filtros === 0) {
    return getDb().prepare('SELECT COUNT(*) AS n FROM entradas_fts WHERE entradas_fts MATCH ?')
      .get(busqueda.consultaFts(c.palabras)).n;
  }
  if (c.palabras.length === 0 && filtros === 1) {
    return getDb().prepare(`SELECT COUNT(*) AS n FROM ${c.from} WHERE ${c.where}`).get(...c.params).n;
  }
  return null;
}

// Casos con tipo, año y juzgado (los que vengan), de resumen_casos. null si
// la base no tiene la tabla. Cada caso cuenta con su tipo más frecuente: con
// filtro de tipo puede diferir en unos pocos de lo que recorre la búsqueda.
function casosConFiltros({ tipo, anio, juzgado }) {
  const filas = getResumen().casosFilas;
  if (!filas) return null;
  const a = anio ? Number(anio) : null;
  let n = 0;
  for (const r of filas) {
    if ((tipo && r.tipo !== tipo) || (a && r.anio !== a) || (juzgado && r.organo !== juzgado)) continue;
    n += r.n;
  }
  return n;
}

// Búsqueda de /buscar y /juzgado: página de expedientes más los datos para
// ayudar a acotar. Si con dos palabras o más ningún aviso las tiene todas del
// mismo lado del juicio, se muestran los que las tienen en cualquier parte
// (relajado: true).
function buscarExpedientes(filtros, pagina) {
  const c = consultaAvisos(filtros);
  if (!c) return { grupos: [], pagina: 1, hayMas: false, totalExpedientes: 0, totalAvisos: 0 };
  let res = paginaExpedientes({ ...c, pagina, filtro: c.filtro || undefined, porPagina: RESULTADOS_POR_PAGINA });
  if (c.filtro && !c.expediente && !res.grupos.length && res.pagina === 1) {
    res = paginaExpedientes({ ...c, pagina, filtro: undefined, porPagina: RESULTADOS_POR_PAGINA });
    res.relajado = true;
  }
  if (res.totalAvisos == null) res.totalAvisos = contarAvisos(c, filtros);
  // Solo filtros, sin texto: el total de casos sale de resumen_casos.
  if (res.totalExpedientes == null && !c.palabras.length && !c.expediente) {
    const n = casosConFiltros(filtros);
    if (n != null) { res.totalExpedientes = n; res.casosAlMenos = null; }
  }
  res.palabras = c.palabras;
  res.expediente = c.expediente;
  // El mismo número de expediente existe en muchos juzgados: se listan los
  // que aparecen, para elegir uno (solo si se trajeron todos los avisos).
  if (c.expediente && res.todos) {
    const porJuzgado = new Map();
    for (const r of res.todos) if (r.juzgado) porJuzgado.set(r.juzgado, (porJuzgado.get(r.juzgado) || 0) + 1);
    res.juzgados = [...porJuzgado.entries()].sort((a, b) => b[1] - a[1])
      .map(([nombre, n]) => ({ nombre, slug: slugify(nombre), n }));
  }
  delete res.todos;
  return res;
}

// "¿Quisiste decir…?": por cada palabra de 4 letras o más que no está en el
// vocabulario de nombres (o es muy rara) se buscan parecidas: a una letra
// de distancia, todas las variantes exactas; a dos (palabras de 7 letras o
// más), por trigramas. Gana la más frecuente a una letra, salvo que haya una
// a dos letras 100 veces más frecuente ("rodriges" -> "rodriguez" y no
// "rodrigues"; "bancomr" -> "bancomer" y no "banco"). Se sugiere si la
// palabra no existe o si la parecida es al menos 20 veces más frecuente
// ("santnder", con erratas del boletín, -> "santander"). Devuelve la
// consulta corregida o null.
function sugerirConsulta(q) {
  if (!hayTabla('vocabulario')) return null;
  const { expediente, palabras } = busqueda.parsearConsulta(q);
  if (!palabras.length) return null;
  const d = getDb();
  const exacta = d.prepare('SELECT n FROM vocabulario WHERE palabra = ?');
  const porTrigramas = d.prepare(`
    SELECT v.palabra, v.n FROM vocabulario_tri t JOIN vocabulario v ON v.id = t.rowid
    WHERE vocabulario_tri MATCH ? ORDER BY bm25(vocabulario_tri) LIMIT 500
  `);
  const masFrecuente = lista => lista.reduce((m, c) => (!m || c.n > m.n ? c : m), null);
  let cambio = false;
  const corregidas = palabras.map(w => {
    if (w.length < 4) return w;
    const n = (exacta.get(w) || { n: 0 }).n;
    const vars = busqueda.variantes1(w);
    const a1 = [];
    for (let k = 0; k < vars.length; k += 500) {
      const lote = vars.slice(k, k + 500);
      a1.push(...d.prepare(`SELECT palabra, n FROM vocabulario WHERE palabra IN (${lote.map(() => '?').join(',')})`).all(...lote));
    }
    const a2 = w.length >= 7
      ? porTrigramas.all(busqueda.consultaTrigramas(w)).filter(c => busqueda.distancia(w, c.palabra) === 2)
      : [];
    const m1 = masFrecuente(a1);
    const m2 = masFrecuente(a2);
    const mejor = m2 && (!m1 || m2.n >= m1.n * 100) ? m2 : m1;
    if (mejor && (n === 0 || mejor.n >= n * 20)) { cambio = true; return mejor.palabra; }
    return w;
  });
  if (!cambio) return null;
  return [...corregidas, expediente].filter(Boolean).join(' ');
}

// Personas y empresas cuyo nombre tiene todas las palabras buscadas (la
// última como prefijo): se muestran antes de los avisos, con link a la
// ficha. Primero las de nombre idéntico a lo buscado, después las de más
// avisos.
const MAX_COINCIDENCIAS = 5;
function coincidenciasFichas(q) {
  const { expediente, palabras } = busqueda.parsearConsulta(q);
  if (expediente || !palabras.length) return { empresas: [], personas: [] };
  const fts = palabras.map(w => `${w}*`).join(' ');
  const exacto = palabras.join(' ');
  const buscar = (tabla, cols) => hayTabla(tabla) ? getDb().prepare(`
    SELECT ${cols} FROM ${tabla}
    WHERE id IN (SELECT rowid FROM ${tabla}_fts WHERE ${tabla}_fts MATCH ?)
    ORDER BY (nucleo = ?) DESC, avisos DESC LIMIT ${MAX_COINCIDENCIAS}
  `).all(fts, exacto) : [];
  return {
    empresas: buscar('empresas', 'nombre, slug, avisos, expedientes'),
    personas: buscar('personas', 'nombre, slug, avisos'),
  };
}

// Un mismo expediente acumula un aviso por cada acuerdo publicado. El
// número de expediente se reinicia por juzgado, así que la clave de
// agrupación es (juzgado o sala, expediente), no solo el expediente.
// (Misma lógica que groupByExpediente en el search.js del sitio estático.)
function groupByExpediente(rows) {
  const groups = new Map();
  let noKeyIdx = 0;

  for (const r of rows) {
    const key = r.expediente
      ? `${r.juzgado || ''}|${r.sala || ''}|${r.expediente}`
      : `__sin_exp_${noKeyIdx++}`;

    if (!groups.has(key)) groups.set(key, { avisos: [], ...r });
    const g = groups.get(key);
    g.avisos.push(r);
    if (r.boletin_id > g.boletin_id) Object.assign(g, r);
  }

  return Array.from(groups.values());
}

function getExpedienteById(id) {
  const row = getDb().prepare(`
    SELECT e.id, e.boletin_id, e.actora, e.demandada, e.tipo_juicio, e.expediente,
           e.tipo_juicio_norm, e.juzgado, e.sala, e.secretaria, e.anio, e.pagina,
           b.fecha, b.fecha_iso, b.pdf_url
    FROM entradas e
    LEFT JOIN boletines b ON e.boletin_id = b.id
    WHERE e.id = ?
  `).get(id);
  if (!row) return null;

  // Enlace a la versión pública de la sentencia (build_db.py --sivep).
  const conSivep = hayTabla('sentencias_publicas');
  const avisos = getDb().prepare(`
    SELECT e.id, e.boletin_id, e.actora, e.secretaria, e.tipo_juicio, e.tipo_juicio_norm, e.num_acdos, e.pagina, ${colsActuacion('e')},
           ${conSivep ? 'EXISTS (SELECT 1 FROM sentencias_publicas sp WHERE sp.entrada_id = e.id)' : '0'} AS sentencia_publica,
           b.fecha, b.fecha_iso, b.pdf_url
    FROM entradas e
    LEFT JOIN boletines b ON e.boletin_id = b.id
    WHERE e.juzgado IS ? AND e.sala IS ? AND e.expediente = ?
    ORDER BY b.fecha_iso DESC, e.boletin_id DESC, e.id DESC
  `).all(row.juzgado, row.sala, row.expediente);

  const { casosTipo, casosOrgano } = getResumen();
  const organo = row.sala || row.juzgado;
  const casosDelTipo = (row.tipo_juicio_norm && casosTipo.get(row.tipo_juicio_norm)) || null;
  let casosDelOrgano = (organo && casosOrgano.get(organo)) || null;
  if (casosDelOrgano == null && row.juzgado && !row.sala) {
    casosDelOrgano = getDb().prepare('SELECT COUNT(DISTINCT expediente) AS n FROM entradas WHERE juzgado = ?').get(row.juzgado).n;
  }

  // Un mismo número en un juzgado puede traer avisos de otra cosa:
  // - otro nombre y el mismo tipo de juicio (un expedientillo, una sucesión
  //   de dos personas): queda en el caso, marcado (a.otroNombre);
  // - otro nombre y otro tipo (un exhorto de 2023 en un sucesorio de 2026):
  //   es otro asunto. Sale de la línea de tiempo, del resumen y de los
  //   conteos, y la ficha lo muestra aparte (otrosAsuntos).
  // Los nombres se comparan sin puntuación ni mayúsculas ("Cerda Campos
  // Eduardo su Sucesión" y "… su sucesión" son el mismo).
  const clave = actuaciones.claveNombre;
  const propio = clave(row.actora);
  const contraparte = clave(row.demandada);
  const mismo = actuaciones.mismoNombre;
  const esOtro = k => Boolean(k) && k !== 'secreto' && propio !== 'secreto'
    && !mismo(k, propio) && !mismo(k, contraparte);
  // El tipo del caso es el más frecuente entre sus avisos con el mismo
  // nombre: el aviso por el que se entra puede traer otro (el parser le pegó
  // "Intestamentario" a un especial hipotecario).
  const tipos = new Map();
  for (const a of avisos) {
    if (a.actora && propio && !mismo(clave(a.actora), propio)) continue;
    const t = a.tipo_juicio_norm || a.tipo_juicio;
    if (t) tipos.set(t, (tipos.get(t) || 0) + 1);
  }
  const tipoMasVisto = [...tipos.entries()].sort((x, y) => y[1] - x[1])[0];
  if (tipoMasVisto && tipoMasVisto[0] !== (row.tipo_juicio_norm || row.tipo_juicio)) {
    const ej = avisos.find(a => (a.tipo_juicio_norm || a.tipo_juicio) === tipoMasVisto[0]);
    row.tipo_juicio_norm = ej.tipo_juicio_norm;
    row.tipo_juicio = ej.tipo_juicio;
  }
  const tipoPropio = row.tipo_juicio_norm || row.tipo_juicio;
  const delCaso = [];
  const otrosAsuntos = [];
  for (const a of avisos) {
    // En una sala apela cualquiera de las partes y suele haber varias
    // apelaciones del mismo juicio con distinto nombre: no se marcan.
    const otroNombre = !row.sala && esOtro(clave(a.actora));
    const otroTipo = (a.tipo_juicio_norm || a.tipo_juicio) !== tipoPropio;
    if (otroNombre && otroTipo) otrosAsuntos.push(Object.assign(a, { otroNombre: true }));
    else delCaso.push(Object.assign(a, { otroNombre }));
  }
  const secretarias = [...new Set(delCaso.map(a => a.secretaria).filter(Boolean))].sort();
  const otrosNombres = [...new Set(delCaso.filter(a => a.otroNombre).map(a => actuaciones.nombreParte(a.actora)))];

  return { ...row, avisos: delCaso, otrosAsuntos, casosDelTipo, casosDelOrgano, secretarias, otrosNombres };
}

// Validada con la guía de dataviz sobre el crema de Bandatos (#f6f2eb):
// separación para daltonismo, banda de luminosidad y contraste >= 3:1. El
// orden importa: verde y rojo no van juntos. "Otro" es un gris cálido.
const CHART_COLORS = ['#3d7a3a', '#7b4b94', '#a8730f', '#2f6db5', '#b8392f', '#b5ad9f'];

function getYearChart() {
  const { porAnioTipo } = getResumen();
  const top5 = getTipos().slice(0, 5);
  const enTop = new Set(top5);

  const buckets = [...top5, 'Otro'];
  const byAnio = new Map();
  for (const { anio, tipo, n } of porAnioTipo) {
    if (!anio) continue;
    const bucket = enTop.has(tipo) ? tipo : 'Otro';
    if (!byAnio.has(anio)) byAnio.set(anio, {});
    byAnio.get(anio)[bucket] = (byAnio.get(anio)[bucket] || 0) + n;
  }

  const currentYear = new Date().getFullYear();
  const anios = Array.from(byAnio.keys())
    .filter(a => a <= currentYear)
    .sort((a, b) => a - b)
    .slice(-CHART_YEARS);

  const years = anios.map(anio => {
    const datos = byAnio.get(anio);
    const total = buckets.reduce((s, b) => s + (datos[b] || 0), 0);
    return {
      anio,
      total,
      segments: buckets.map(b => ({ bucket: b, n: datos[b] || 0 })),
    };
  });

  const maxTotal = Math.max(...years.map(y => y.total), 1);
  return { buckets, years, maxTotal, colors: CHART_COLORS };
}

// Avisos por año de PUBLICACIÓN (getYearChart agrupa por año del
// expediente). El total por año sale de boletines.n_entradas; el desglose
// por tipo, de contar en idx_tipo_juicio_norm dentro de los rangos de ids de
// cada año (los avisos de un boletín son contiguos): ~1 s con la base
// completa, sin recorrer la tabla. "Otro" es el resto.
function getPublicacionChart() {
  const r = getResumen();
  if (r.publicacionChart) return r.publicacionChart;
  const d = getDb();
  const top5 = getTipos().slice(0, 5);
  const buckets = [...top5, 'Otro'];
  const rangos = [];
  const totales = new Map();
  for (const b of d.prepare(`
    SELECT entrada_desde AS lo, entrada_hasta AS hi, n_entradas AS n, CAST(substr(fecha_iso, 1, 4) AS INTEGER) AS anio
    FROM boletines WHERE n_entradas > 0 AND entrada_desde IS NOT NULL AND fecha_iso IS NOT NULL
    ORDER BY entrada_desde
  `).all()) {
    totales.set(b.anio, (totales.get(b.anio) || 0) + b.n);
    const t = rangos[rangos.length - 1];
    if (t && t.anio === b.anio && b.lo === t.hi + 1) t.hi = b.hi;
    else rangos.push({ lo: b.lo, hi: b.hi, anio: b.anio });
  }
  const contar = d.prepare('SELECT COUNT(*) AS n FROM entradas WHERE tipo_juicio_norm = ? AND id BETWEEN ? AND ?');
  const porAnio = new Map([...totales.keys()].map(a => [a, {}]));
  for (const tipo of top5) {
    for (const g of rangos) porAnio.get(g.anio)[tipo] = (porAnio.get(g.anio)[tipo] || 0) + contar.get(tipo, g.lo, g.hi).n;
  }
  const years = [...totales.keys()].sort((a, b) => a - b).slice(-CHART_YEARS).map(anio => {
    const datos = porAnio.get(anio);
    const total = totales.get(anio);
    const otro = total - top5.reduce((s, t) => s + (datos[t] || 0), 0);
    return {
      anio, total,
      segments: buckets.map(b => ({ bucket: b, n: b === 'Otro' ? Math.max(otro, 0) : datos[b] || 0 })),
    };
  });
  r.publicacionChart = {
    buckets, years, colors: CHART_COLORS,
    maxTotal: Math.max(...years.map(y => y.total), 1),
  };
  return r.publicacionChart;
}

function normTxt(str) {
  return String(str || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

// Todo lo publicado en los boletines de un día, agrupado por juzgado o sala
// en el orden del PDF. Las entradas de un boletín son contiguas (ver
// populate_boletin_ranges en build_db.py): se traen por rango de id, sin
// índice por boletin_id. `q` filtra por partes, expediente o tipo.
// organo (slug): solo los movimientos de ese juzgado o sala. Antes se leía el
// día entero (~10 mil movimientos) y la vista se quedaba con uno: era la
// página más pedida (/fecha/...?organo=, casi toda de robots) y el 59 % del
// tiempo del server el 13/12/2026. El total del día y la cantidad de
// órganos salen de consultas que cuentan en SQLite, sin armar filas.
const SIN_ORGANO = 'Sin juzgado identificado';
function getDia(iso, { q, organo } = {}) {
  const d = getDb();
  const boletines = getResumen().boletinesPorFecha.get(iso) || [];
  const cols = `e.id, e.juzgado, e.sala, e.secretaria, e.actora, e.demandada, e.tipo_juicio, e.expediente,
           e.num_acdos, e.pagina, ${colsActuacion('e')}`;
  const rango = 'e.id BETWEEN ? AND ? AND e.boletin_id = ?';
  let stmt = d.prepare(`SELECT ${cols} FROM entradas e WHERE ${rango} ORDER BY e.id`);
  let extra = [];
  let total = null;
  let organos = null;
  if (organo) {
    const nombres = new Set();
    total = 0;
    const distintos = d.prepare(`SELECT COALESCE(e.sala, e.juzgado) AS o, COUNT(*) AS n FROM entradas e WHERE ${rango} GROUP BY 1`);
    for (const b of boletines) {
      for (const r of distintos.all(b.desde, b.hasta, b.id)) { nombres.add(r.o || SIN_ORGANO); total += r.n; }
    }
    organos = nombres.size;
    const nombre = [...nombres].find(n => slugify(n) === organo);
    if (!nombre) return { iso, boletines, grupos: [], total, organos };
    if (nombre === SIN_ORGANO) {
      stmt = d.prepare(`SELECT ${cols} FROM entradas e WHERE ${rango} AND e.sala IS NULL AND e.juzgado IS NULL ORDER BY e.id`);
    } else {
      stmt = d.prepare(`SELECT ${cols} FROM entradas e WHERE ${rango} AND COALESCE(e.sala, e.juzgado) = ? ORDER BY e.id`);
      extra = [nombre];
    }
  }
  const filtro = normTxt((q || '').trim());
  const grupos = new Map();
  const todos = new Set();
  let leidos = 0;
  for (const b of boletines) {
    for (const r of stmt.all(b.desde, b.hasta, b.id, ...extra)) {
      leidos++;
      todos.add(r.sala || r.juzgado || SIN_ORGANO);
      if (filtro && !normTxt(`${r.actora} ${r.demandada} ${r.expediente} ${r.tipo_juicio}`).includes(filtro)) continue;
      const nombre = r.sala || r.juzgado || SIN_ORGANO;
      if (!grupos.has(nombre)) grupos.set(nombre, { nombre, slug: slugify(nombre), rows: [] });
      grupos.get(nombre).rows.push({ ...r, pdf_url: b.pdf_url, fecha_iso: iso });
    }
  }
  const lista = [...grupos.values()];
  // total y organos son del día entero, también con q (antes organos contaba
  // solo los que tenían coincidencias y total, todos).
  return { iso, boletines, grupos: lista, total: total ?? leidos, organos: organos ?? todos.size };
}

function getFechas() {
  const { boletinesPorFecha, fechas } = getResumen();
  return { boletinesPorFecha, fechas };
}

// ── Empresas ──────────────────────────────────────────────────────────────
// Tablas armadas por build_db.py --empresas. Estas páginas se indexan y NO
// muestran nombres de personas: nada acá lee entradas.actora/demandada. La
// contraparte sale de entradas_empresas (otras empresas del aviso) y de
// entradas_partes (solo el indicador de que del otro lado hay personas).

const EMPRESAS_POR_PAGINA = 50;
const EXPEDIENTES_POR_PAGINA = 50;

// Las secciones nuevas dependen de tablas y columnas que una base vieja no
// tiene: se consulta una vez por apertura y se oculta lo que falte.
const tablas = new Map();
function hayTabla(nombre) {
  if (!tablas.has(nombre)) {
    tablas.set(nombre, Boolean(getDb().prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
    ).get(nombre)));
  }
  return tablas.get(nombre);
}

const columnas = new Map();
function hayColumna(tabla, columna) {
  const clave = `${tabla}.${columna}`;
  if (!columnas.has(clave)) {
    columnas.set(clave, getDb().prepare(`PRAGMA table_info(${tabla})`).all().some(c => c.name === columna));
  }
  return columnas.get(clave);
}

function hayEmpresas() {
  return hayTabla('empresas');
}

// build_db.py --agregados-empresas precalcula tipos, años y expedientes por
// empresa. Sin eso, agregarlos en vivo para un banco con cientos de miles
// de avisos tarda ~35 s; se mantiene como respaldo para bases viejas.
function hayAgregados() {
  return hayTabla('empresas_expedientes');
}

function ftsPrefijo(q) {
  const palabras = String(q || '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return palabras.length ? palabras.map(p => `${p}*`).join(' ') : null;
}

function getEmpresas({ q, orden, pagina } = {}) {
  const d = getDb();
  const fts = ftsPrefijo(q);
  const where = fts ? 'WHERE e.id IN (SELECT rowid FROM empresas_fts WHERE empresas_fts MATCH ?)' : '';
  const params = fts ? [fts] : [];
  const orderBy = orden === 'nombre' ? 'e.nombre COLLATE NOCASE' : 'e.expedientes DESC, e.avisos DESC, e.nombre COLLATE NOCASE';
  const p = Math.max(1, parseInt(pagina, 10) || 1);
  const total = d.prepare(`SELECT COUNT(*) AS n FROM empresas e ${where}`).get(...params).n;
  const rows = d.prepare(`
    SELECT e.id, e.nombre, e.slug, e.avisos, e.expedientes,
           e.primer_boletin, e.ultimo_boletin
    FROM empresas e ${where}
    ORDER BY ${orderBy}
    LIMIT ${EMPRESAS_POR_PAGINA} OFFSET ${(p - 1) * EMPRESAS_POR_PAGINA}
  `).all(...params);
  for (const r of rows) Object.assign(r, expedientesPorRol(r.id));
  return { rows, total, pagina: p, paginas: Math.max(1, Math.ceil(total / EMPRESAS_POR_PAGINA)) };
}

// Expedientes de la empresa como actora y como demandada (un expediente
// puede contar en los dos), de empresas_expedientes.
function expedientesPorRol(empresaId) {
  if (!hayTabla('empresas_expedientes')) return {};
  const r = getDb().prepare(`SELECT SUM(rol = 'actora') AS a, SUM(rol = 'demandada') AS d
                             FROM empresas_expedientes WHERE empresa_id = ?`).get(empresaId);
  return { expActora: r.a || 0, expDemandada: r.d || 0 };
}

function getEmpresa(slug) {
  const d = getDb();
  const e = d.prepare('SELECT * FROM empresas WHERE slug = ?').get(slug);
  if (!e) return null;
  if (hayAgregados()) {
    const tipos = d.prepare(
      'SELECT tipo, n FROM empresas_tipos WHERE empresa_id = ? ORDER BY n DESC LIMIT 10'
    ).all(e.id);
    const porAnio = d.prepare(
      'SELECT anio, n FROM empresas_anios WHERE empresa_id = ? ORDER BY anio'
    ).all(e.id);
    const porMes = hayTabla('empresas_meses')
      ? d.prepare('SELECT mes, n FROM empresas_meses WHERE empresa_id = ? ORDER BY mes').all(e.id)
      : null;
    return { ...e, ...expedientesPorRol(e.id), tipos, porAnio, porMes, maxAnio: Math.max(1, ...porAnio.map(r => r.n)) };
  }
  const tipos = d.prepare(`
    SELECT COALESCE(en.tipo_juicio_norm, 'Sin tipo reconocido') AS tipo, COUNT(*) AS n
    FROM entradas_empresas ee JOIN entradas en ON en.id = ee.entrada_id
    WHERE ee.empresa_id = ? GROUP BY 1 ORDER BY n DESC LIMIT 10
  `).all(e.id);
  const porAnio = d.prepare(`
    SELECT substr(b.fecha_iso, 1, 4) AS anio, COUNT(*) AS n
    FROM entradas_empresas ee
    JOIN entradas en ON en.id = ee.entrada_id
    JOIN boletines b ON b.id = en.boletin_id
    WHERE ee.empresa_id = ? GROUP BY 1 ORDER BY 1
  `).all(e.id);
  return { ...e, tipos, porAnio, maxAnio: Math.max(1, ...porAnio.map(r => r.n)) };
}

// Expedientes de una empresa, del más reciente al más viejo, con la otra
// parte expresada solo como empresas + "persona(s) física(s)".
function getExpedientesEmpresa(empresa, pagina) {
  const d = getDb();
  const p = Math.max(1, parseInt(pagina, 10) || 1);
  const grupos = hayAgregados() ? d.prepare(`
    SELECT organo, expediente, rol, avisos, ultima_fecha, ultimo_id FROM empresas_expedientes
    WHERE empresa_id = ? ORDER BY ultima_fecha DESC, ultimo_id DESC
    LIMIT ${EXPEDIENTES_POR_PAGINA} OFFSET ${(p - 1) * EXPEDIENTES_POR_PAGINA}
  `).all(empresa.id) : d.prepare(`
    SELECT COALESCE(en.sala, en.juzgado) AS organo, en.expediente, ee.rol,
           COUNT(*) AS avisos, MAX(b.fecha_iso) AS ultima_fecha, en.id AS ultimo_id
    FROM entradas_empresas ee
    JOIN entradas en ON en.id = ee.entrada_id
    JOIN boletines b ON b.id = en.boletin_id
    WHERE ee.empresa_id = ?
    GROUP BY organo, en.expediente, ee.rol
    ORDER BY ultima_fecha DESC, ultimo_id DESC
    LIMIT ${EXPEDIENTES_POR_PAGINA} OFFSET ${(p - 1) * EXPEDIENTES_POR_PAGINA}
  `).all(empresa.id);
  if (!grupos.length) return { rows: [], pagina: p, paginas: 1 };

  const ids = grupos.map(g => g.ultimo_id);
  const marcas = ids.map(() => '?').join(',');
  const detalle = new Map(d.prepare(`
    SELECT en.id, en.tipo_juicio, en.secretaria, en.pagina, en.num_acdos, ${colsActuacion('en')}, b.fecha_iso, b.pdf_url
    FROM entradas en JOIN boletines b ON b.id = en.boletin_id WHERE en.id IN (${marcas})
  `).all(...ids).map(r => [r.id, r]));
  const sentencias = sentenciasDe(grupos.map(g => ({ organo: g.organo, expediente: g.expediente })));
  const otrasEmpresas = new Map();
  for (const r of d.prepare(`
    SELECT ee.entrada_id, ee.rol, e.nombre, e.slug
    FROM entradas_empresas ee JOIN empresas e ON e.id = ee.empresa_id
    WHERE ee.entrada_id IN (${marcas}) AND ee.empresa_id != ?
  `).all(...ids, empresa.id)) {
    if (!otrasEmpresas.has(r.entrada_id)) otrasEmpresas.set(r.entrada_id, []);
    otrasEmpresas.get(r.entrada_id).push(r);
  }
  const personas = new Map(d.prepare(
    `SELECT entrada_id, otras_actora, otras_demandada FROM entradas_partes WHERE entrada_id IN (${marcas})`
  ).all(...ids).map(r => [r.entrada_id, r]));

  const rows = grupos.map(g => {
    const otroRol = g.rol === 'actora' ? 'demandada' : 'actora';
    const contra = (otrasEmpresas.get(g.ultimo_id) || []).filter(r => r.rol === otroRol);
    const pers = personas.get(g.ultimo_id);
    return {
      ...g,
      ...detalle.get(g.ultimo_id),
      contraEmpresas: contra,
      contraPersonas: Boolean(pers && pers[`otras_${otroRol}`]),
      sentencia: sentencias.get(`${g.organo}|${g.expediente}`) || null,
    };
  });
  return {
    rows, pagina: p,
    paginas: Math.max(1, Math.ceil((empresa.expedientes || rows.length) / EXPEDIENTES_POR_PAGINA)),
  };
}

// Cifras del listado de empresas (portada). Recorre las ~150k empresas una
// vez por apertura de la DB.
let resumenEmpresas = null;
function getResumenEmpresas() {
  if (!resumenEmpresas) {
    resumenEmpresas = getDb().prepare(`
      SELECT COUNT(*) AS empresas, SUM(avisos) AS avisos, SUM(expedientes) AS expedientes,
             MIN(primer_boletin) AS desde, MAX(ultimo_boletin) AS hasta
      FROM empresas
    `).get();
  }
  return resumenEmpresas;
}

// Empresas que son parte en un aviso (para linkear desde la ficha).
function getEmpresasDeEntradas(ids) {
  if (!ids.length || !hayEmpresas()) return [];
  return getDb().prepare(`
    SELECT DISTINCT e.nombre, e.slug FROM entradas_empresas ee JOIN empresas e ON e.id = ee.empresa_id
    WHERE ee.entrada_id IN (${ids.map(() => '?').join(',')})
  `).all(...ids);
}

// ── Portada ───────────────────────────────────────────────────────────────
// Tablas de la portada (indexable, sin nombres de personas): empresas con
// más avisos y expedientes, últimos boletines, días con más avisos,
// juzgados y tipos de juicio. Se arman una vez por apertura de la DB.
const TOP_PORTADA = 10;
let portada = null;

function getPortada() {
  if (portada) return portada;
  const { boletinesPorFecha, fechas, porJuzgado, porTipo } = getResumen();
  const dias = fechas.map(iso => ({
    iso,
    avisos: boletinesPorFecha.get(iso).reduce((s, b) => s + b.n, 0),
  }));
  const top = (mapa, n) => [...mapa.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
  let empresas = null;
  if (hayEmpresas()) {
    const cols = 'nombre, slug, avisos, expedientes, primer_boletin, ultimo_boletin';
    empresas = {
      porAvisos: getDb().prepare(`SELECT ${cols} FROM empresas ORDER BY avisos DESC LIMIT ${TOP_PORTADA}`).all(),
      porExpedientes: getDb().prepare(
        `SELECT ${cols} FROM empresas ORDER BY expedientes DESC LIMIT ${TOP_PORTADA}`
      ).all(),
    };
  }
  portada = {
    empresas,
    ultimosDias: dias.slice(-TOP_PORTADA).reverse(),
    diasConMasAvisos: [...dias].sort((a, b) => b.avisos - a.avisos).slice(0, TOP_PORTADA),
    juzgados: top(porJuzgado, TOP_PORTADA).map(([nombre, avisos]) => ({ nombre, slug: slugify(nombre), avisos })),
    tipos: top(porTipo, TOP_PORTADA).map(([tipo, avisos]) => ({ tipo, avisos })),
  };
  return portada;
}

// ── Personas ──────────────────────────────────────────────────────────────
// Tabla armada por build_db.py --personas (scraper/personas.py). Estas
// páginas llevan noindex: nombran personas en juicios, muchos familiares.
// No hay tabla de unión aviso-persona: los avisos de una persona se buscan
// en vivo en entradas_fts y se filtran por el nombre exacto.

const PERSONAS_POR_PAGINA = 50;

function hayPersonas() {
  return hayTabla('personas');
}

function getPersonas({ q, pagina } = {}) {
  const d = getDb();
  const fts = ftsPrefijo(q);
  const where = fts ? 'WHERE p.id IN (SELECT rowid FROM personas_fts WHERE personas_fts MATCH ?)' : '';
  const params = fts ? [fts] : [];
  const p = Math.max(1, parseInt(pagina, 10) || 1);
  // Sin búsqueda, el total sale del resumen (contar ~1M filas en cada visita no hace falta).
  const total = fts
    ? d.prepare(`SELECT COUNT(*) AS n FROM personas p ${where}`).get(...params).n
    : getResumenPersonas().personas;
  const rows = d.prepare(`
    SELECT p.nombre, p.slug, p.avisos, p.como_actora, p.como_demandada, p.primer_boletin, p.ultimo_boletin
    FROM personas p ${where}
    ORDER BY p.avisos DESC, p.nombre COLLATE NOCASE
    LIMIT ${PERSONAS_POR_PAGINA} OFFSET ${(p - 1) * PERSONAS_POR_PAGINA}
  `).all(...params);
  return { rows, total, pagina: p, paginas: Math.max(1, Math.ceil(total / PERSONAS_POR_PAGINA)) };
}

let resumenPersonas = null;
function getResumenPersonas() {
  if (!resumenPersonas) resumenPersonas = getDb().prepare('SELECT COUNT(*) AS personas FROM personas').get();
  return resumenPersonas;
}

function getPersona(slug) {
  return getDb().prepare('SELECT * FROM personas WHERE slug = ?').get(slug) || null;
}

// Misma normalización que personas.normalizar() en Python.
function normNombre(str) {
  return ` ${normTxt(str).replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

// Expedientes donde la persona es actora o demandada, de a 50 (ver
// paginaExpedientes). Las palabras cortas y las partículas ("de", "la")
// quedan fuera del MATCH (con detail=none sus listas son enormes) y se
// verifican en el filtro, que además exige el nombre exacto.
const MAX_CANDIDATOS_PERSONA = 200000;

// Expedientes (no movimientos) en que la persona es actora y demandada. Un
// expediente puede contar en los dos. Misma clave que paginaExpedientes.
function conteosPorRol(todos, buscado) {
  const actora = new Set();
  const demandada = new Set();
  for (const r of todos) {
    const clave = r.expediente ? `${r.juzgado || ''}|${r.sala || ''}|${r.expediente}` : `id${r.id}`;
    if (normNombre(r.actora).includes(buscado)) actora.add(clave);
    if (normNombre(r.demandada).includes(buscado)) demandada.add(clave);
  }
  return { avisos: todos.length, expActora: actora.size, expDemandada: demandada.size };
}

function getExpedientesPersona(persona, pagina) {
  const buscado = ` ${persona.nucleo} `;
  // Con partes_avisos (build_db.py): los avisos de la persona por índice,
  // en milisegundos aunque el nombre sea común. Una persona son todas las
  // variantes de nombre con su núcleo.
  if (hayTabla('partes_avisos')) {
    const res = paginaExpedientes({
      from: 'entradas e',
      where: `e.id IN (SELECT pa.entrada_id FROM partes_nombres n
                       JOIN partes_avisos pa ON pa.nombre_id = n.id
                       WHERE n.tipo = 2 AND n.nucleo = ?)`,
      params: [persona.nucleo],
      pagina, maxCandidatos: Math.max(CANDIDATOS, (persona.avisos || 0) + 1),
    });
    for (const g of res.grupos) g.rol = normNombre(g.actora).includes(buscado) ? 'actora' : 'demandada';
    if (res.todos) {
      res.conteos = conteosPorRol(res.todos, buscado);
    }
    return res;
  }
  const palabras = persona.nucleo.split(' ').filter(w => w.length >= 3 && !['del', 'las', 'los'].includes(w));
  if (!palabras.length) return { grupos: [], pagina: 1, hayMas: false, totalExpedientes: 0, totalAvisos: 0 };
  // Se traen todas las coincidencias del índice (las de la persona y las de
  // otros nombres con las mismas palabras) para contar expedientes exactos y
  // resumir por año y tipo. Tope: varias veces sus avisos, hasta
  // MAX_CANDIDATOS_PERSONA; si se pasa, se pagina sin totales.
  const res = paginaExpedientes({
    from: FROM_FTS, colId: 'f.rowid', where: 'entradas_fts MATCH ?', params: [palabras.join(' ')],
    pagina, filtro: r => normNombre(r.actora).includes(buscado) || normNombre(r.demandada).includes(buscado),
    maxCandidatos: Math.min(MAX_CANDIDATOS_PERSONA, Math.max(CANDIDATOS, (persona.avisos || 0) * 5)),
  });
  for (const g of res.grupos) g.rol = normNombre(g.actora).includes(buscado) ? 'actora' : 'demandada';
  // Con todos los avisos a mano, las cifras de la ficha salen de ellos (así
  // cierran con los expedientes listados) y no de la tabla personas.
  if (res.todos) {
    res.conteos = conteosPorRol(res.todos, buscado);
  }
  return res;
}

// ── Fecha de actualización ────────────────────────────────────────────────
// Último boletín cargado: va en el pie de todas las páginas y en la ficha,
// para no confundir "no hubo movimiento" con "todavía no se cargó ese día".
let ultimaFecha = null;
function getUltimaFecha() {
  if (ultimaFecha === null) {
    ultimaFecha = getDb().prepare('SELECT MAX(fecha_iso) AS f FROM boletines WHERE n_entradas > 0').get().f || '';
  }
  return ultimaFecha;
}

// Versión de la base: commit del código que la armó y fecha del build
// (tabla meta de build_db.py). La corrida diaria suma boletines sin
// cambiarla, por eso el pie muestra además la fecha del último boletín.
let metaBase = null;
function getMetaBase() {
  if (metaBase === null) {
    metaBase = {};
    try {
      for (const r of getDb().prepare('SELECT key, value FROM meta').all()) metaBase[r.key] = r.value;
    } catch { /* base sin tabla meta */ }
  }
  return metaBase;
}

// ── Series por año o por mes ──────────────────────────────────────────────
// Mismo formato que getYearChart() (para el mixin graficoAnios): un período
// por columna, con segmentos por bucket. Por mes se completan los meses sin
// datos (abril a julio de 2020 no hubo boletines) para no juntar columnas
// separadas en el tiempo.
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function mesesEntre(desde, hasta) {
  const res = [];
  let [a, m] = desde.split('-').map(Number);
  const [ah, mh] = hasta.split('-').map(Number);
  while (a < ah || (a === ah && m <= mh)) {
    res.push(`${a}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) { m = 1; a++; }
  }
  return res;
}

// filas: [{ periodo: '2019' | '2019-04', bucket, n }]
function serie(filas, { buckets, colors = CHART_COLORS, porMes = false, maxPeriodos = 0 } = {}) {
  const datos = new Map();
  for (const f of filas) {
    if (!f.periodo) continue;
    if (!datos.has(f.periodo)) datos.set(f.periodo, {});
    datos.get(f.periodo)[f.bucket] = (datos.get(f.periodo)[f.bucket] || 0) + f.n;
  }
  let periodos = [...datos.keys()].sort();
  if (porMes && periodos.length) periodos = mesesEntre(periodos[0], periodos[periodos.length - 1]);
  if (maxPeriodos) periodos = periodos.slice(-maxPeriodos);
  const sinDatos = [];
  const years = periodos.map((p, i) => {
    const d = datos.get(p) || {};
    const total = buckets.reduce((s, b) => s + (d[b] || 0), 0);
    if (!total) sinDatos.push(p);
    const [anio, mes] = p.split('-');
    return {
      anio: p,
      etiqueta: porMes ? (mes === '01' || i === 0 ? anio : '') : anio,
      titulo: porMes ? `${MESES_CORTOS[Number(mes) - 1]}. ${anio}` : anio,
      total,
      segments: buckets.map(b => ({ bucket: b, n: d[b] || 0 })),
    };
  });
  // Meses sin datos como texto ("abr. a jul. 2020"), para la nota del gráfico.
  const huecos = [];
  if (porMes) {
    for (const p of sinDatos) {
      const ult = huecos[huecos.length - 1];
      if (ult && mesesEntre(ult[1], p).length === 2) ult[1] = p;
      else huecos.push([p, p]);
    }
  }
  const nombre = p => `${MESES_CORTOS[Number(p.slice(5)) - 1]}. ${p.slice(0, 4)}`;
  return {
    buckets, years, colors: colors.slice(0, buckets.length), porMes, sinDatos,
    huecos: huecos.map(([a, b]) => (a === b ? nombre(a) : `${nombre(a)} a ${nombre(b)}`)),
    maxTotal: Math.max(1, ...years.map(y => y.total)),
  };
}

// Una sola serie ("Avisos") por año y por mes, desde [{ anio|mes, n }].
function seriesSimples(porAnio, porMes) {
  const anual = serie(porAnio.map(r => ({ periodo: String(r.anio), bucket: 'Movimientos', n: r.n })), { buckets: ['Movimientos'] });
  const mensual = porMes && porMes.length
    ? serie(porMes.map(r => ({ periodo: r.mes, bucket: 'Movimientos', n: r.n })), { buckets: ['Movimientos'], porMes: true })
    : null;
  return { anual, mensual };
}

// Avisos por mes de publicación, con los mismos cinco tipos de juicio que
// getPublicacionChart(). Total del mes desde boletines; desglose desde
// tipo_mes (build_db.py --estadisticas).
function getPublicacionChartMensual() {
  if (!hayEstadisticas()) return null;
  const r = getResumen();
  if (r.publicacionMensual) return r.publicacionMensual;
  const d = getDb();
  const top5 = getTipos().slice(0, 5);
  const buckets = [...top5, 'Otro'];
  const filas = [];
  const totales = new Map(d.prepare(`
    SELECT substr(fecha_iso, 1, 7) AS mes, SUM(n_entradas) AS n FROM boletines
    WHERE fecha_iso IS NOT NULL AND n_entradas > 0 GROUP BY 1
  `).all().map(x => [x.mes, x.n]));
  const enTop = new Map();
  for (const x of d.prepare(`SELECT mes, tipo, avisos FROM tipo_mes WHERE tipo IN (${top5.map(() => '?').join(',')})`).all(...top5)) {
    filas.push({ periodo: x.mes, bucket: x.tipo, n: x.avisos });
    enTop.set(x.mes, (enTop.get(x.mes) || 0) + x.avisos);
  }
  for (const [mes, n] of totales) filas.push({ periodo: mes, bucket: 'Otro', n: Math.max(0, n - (enTop.get(mes) || 0)) });
  r.publicacionMensual = serie(filas, { buckets, porMes: true });
  return r.publicacionMensual;
}

// ── Estadísticas: desempeño de salas y juzgados, tipos de juicio ─────────
// Tablas de build_db.py --estadisticas. Miden lo que publica el boletín
// (acuerdos, sentencias, audiencias), no la carga de trabajo.

function hayEstadisticas() {
  return hayTabla('organo_mes');
}

const ORDEN_MATERIAS = [
  'Salas civiles', 'Salas familiares', 'Salas penales',
  'Civiles', 'Civiles de proceso oral', 'Familiares', 'Familiares de proceso oral',
  'Unidades de Gestión Judicial', 'Tutela de derechos humanos', 'Tribunales laborales', 'Otros',
];

function materiaDe(organo) {
  const o = String(organo || '').toUpperCase();
  if (/\bSALA\b/.test(o)) return o.includes('FAMILIAR') ? 'Salas familiares' : o.includes('PENAL') ? 'Salas penales' : 'Salas civiles';
  if (o.includes('GESTIÓN')) return 'Unidades de Gestión Judicial';
  if (o.includes('LABORAL')) return 'Tribunales laborales';
  if (o.includes('TUTELA') || o.includes('DERECHOS HUMANOS')) return 'Tutela de derechos humanos';
  if (o.includes('ORAL')) return o.includes('FAMILIAR') ? 'Familiares de proceso oral' : 'Civiles de proceso oral';
  if (o.includes('FAMILIAR')) return 'Familiares';
  if (o.includes('CIVIL')) return 'Civiles';
  return 'Otros';
}

// Datos fijos por apertura de la base: órganos y tipos con su slug, y la
// ventana de comparación (los 12 meses completos más recientes: el último
// mes publicado suele estar incompleto).
let estadisticas = null;
function getEstadisticasBase() {
  if (estadisticas) return estadisticas;
  const d = getDb();
  const organos = new Map();
  for (const o of d.prepare('SELECT DISTINCT organo, tipo_organo FROM organo_mes').all()) {
    organos.set(slugify(o.organo), { nombre: o.organo, tipo: o.tipo_organo, slug: slugify(o.organo), materia: materiaDe(o.organo) });
  }
  const tiposPorSlug = new Map();
  for (const t of d.prepare('SELECT tipo, SUM(avisos) AS avisos FROM tipo_mes GROUP BY tipo ORDER BY avisos DESC').all()) {
    const slug = slugify(t.tipo);
    if (slug && !tiposPorSlug.has(slug)) tiposPorSlug.set(slug, { nombre: t.tipo, slug, avisos: t.avisos });
  }
  const ultimoMes = d.prepare('SELECT MAX(mes) AS m FROM organo_mes').get().m;
  const meses = mesesEntre('2016-01', ultimoMes);
  const hasta = meses[meses.length - 2] || ultimoMes;
  const desde = meses[Math.max(0, meses.length - 13)];
  // Año de comparación para el tiempo hasta sentencia: el último completo.
  const anioDuracion = Number(hasta.slice(0, 4)) - (hasta.endsWith('-12') ? 0 : 1);
  // Demora de publicación de todo el boletín en la ventana. Es casi igual en
  // todos los órganos (1,6 a 1,7 días en 152 de 190), así que se informa una
  // sola vez y no por órgano.
  const dem = d.prepare('SELECT SUM(demora_suma) / NULLIF(SUM(demora_n), 0) AS d FROM organo_mes WHERE mes BETWEEN ? AND ?').get(desde, hasta);
  estadisticas = { organos, tiposPorSlug, ventana: { desde, hasta }, anioDuracion, demora: dem ? dem.d : null };
  return estadisticas;
}

function nombreVentana({ desde, hasta }) {
  const f = p => `${MESES_CORTOS[Number(p.slice(5)) - 1]}. ${p.slice(0, 4)}`;
  return `${f(desde)} a ${f(hasta)}`;
}

const MIN_AVISOS_ORGANO = 50;
const ORDENES_ORGANO = {
  sentencias: 'sentencias DESC', avisos: 'avisos DESC', expedientes: 'expedientes DESC',
  duracion: 'mediana IS NULL, mediana', nombre: 'm.organo',
};

// /salas y /juzgados: una tabla por materia con las cifras de la ventana.
function getOrganos(tipoOrgano, orden) {
  const base = getEstadisticasBase();
  const { desde, hasta } = base.ventana;
  const filas = getDb().prepare(`
    SELECT m.organo, SUM(m.avisos) AS avisos, SUM(m.acuerdos) AS acuerdos, SUM(m.sentencias) AS sentencias,
           SUM(m.interlocutorias) AS interlocutorias, SUM(m.audiencias) AS audiencias,
           CAST(ROUND(AVG(m.expedientes)) AS INTEGER) AS expedientes,
           ROUND(SUM(m.demora_suma) / NULLIF(SUM(m.demora_n), 0), 1) AS demora,
           d.mediana AS mediana, d.n AS conDuracion
    FROM organo_mes m
    LEFT JOIN organo_duracion d ON d.organo = m.organo AND d.anio = ? AND d.n >= 20
    WHERE m.tipo_organo = ? AND m.mes BETWEEN ? AND ?
    GROUP BY m.organo HAVING SUM(m.avisos) >= ?
    ORDER BY ${ORDENES_ORGANO[orden] || ORDENES_ORGANO.sentencias}
  `).all(base.anioDuracion, tipoOrgano, desde, hasta, MIN_AVISOS_ORGANO);
  const grupos = new Map();
  for (const f of filas) {
    const materia = materiaDe(f.organo);
    if (!grupos.has(materia)) grupos.set(materia, []);
    grupos.get(materia).push({ ...f, slug: slugify(f.organo) });
  }
  return {
    ventana: nombreVentana(base.ventana), anioDuracion: base.anioDuracion, demora: base.demora,
    grupos: ORDEN_MATERIAS.filter(m => grupos.has(m)).map(m => ({ materia: m, filas: grupos.get(m) })),
  };
}

function getOrgano(slug) {
  const base = getEstadisticasBase();
  const o = base.organos.get(slug);
  if (!o) return null;
  const d = getDb();
  const meses = d.prepare('SELECT * FROM organo_mes WHERE organo = ? ORDER BY mes').all(o.nombre);
  const buckets = ['Sentencias', 'Interlocutorias y audiencias', 'Acuerdos'];
  const filas = periodo => meses.flatMap(m => [
    { periodo: periodo(m.mes), bucket: 'Sentencias', n: m.sentencias },
    { periodo: periodo(m.mes), bucket: 'Interlocutorias y audiencias', n: m.interlocutorias + m.audiencias },
    { periodo: periodo(m.mes), bucket: 'Acuerdos', n: m.avisos - m.sentencias - m.interlocutorias - m.audiencias },
  ]);
  const colores = [CHART_COLORS[0], CHART_COLORS[2], CHART_COLORS[5]];
  const chartAnio = serie(filas(m => m.slice(0, 4)), { buckets, colors: colores });
  const chartMes = serie(filas(m => m), { buckets, colors: colores, porMes: true });

  const comparables = getOrganos(o.tipo).grupos.find(g => g.materia === o.materia);
  const lista = comparables ? comparables.filas : [];
  const actual = lista.find(f => f.organo === o.nombre) || null;
  const puesto = actual ? [...lista].sort((a, b) => b.sentencias - a.sentencias).indexOf(actual) + 1 : null;
  const mediana = arr => {
    const v = arr.filter(x => x != null).sort((a, b) => a - b);
    return v.length ? v[Math.floor((v.length - 1) / 2)] : null;
  };
  const referencia = {
    sentencias: mediana(lista.map(f => f.sentencias)),
    duracion: mediana(lista.map(f => f.mediana)),
    organos: lista.length,
  };

  const duracion = d.prepare('SELECT anio, n, mediana, p25, p75 FROM organo_duracion WHERE organo = ? AND n >= 20 ORDER BY anio').all(o.nombre);
  const tipos = d.prepare('SELECT tipo, avisos FROM tipo_organo WHERE organo = ? ORDER BY avisos DESC LIMIT 8').all(o.nombre);
  let ponencias = null;
  if (o.tipo === 'sala') {
    const filasPon = d.prepare(`
      SELECT ponencia, substr(mes, 1, 4) AS anio, SUM(sentencias) AS n FROM ponencia_mes
      WHERE sala = ? AND ponencia BETWEEN 1 AND 9 GROUP BY 1, 2 ORDER BY 2, 1
    `).all(o.nombre);
    const anios = [...new Set(filasPon.map(f => f.anio))].slice(-6);
    const nums = [...new Set(filasPon.map(f => f.ponencia))].sort((a, b) => a - b);
    const celda = new Map(filasPon.map(f => [`${f.ponencia}|${f.anio}`, f.n]));
    ponencias = { anios, filas: nums.map(p => ({ ponencia: p, valores: anios.map(a => celda.get(`${p}|${a}`) || 0) })) };
  }
  return {
    ...o, chartAnio, chartMes, actual, puesto, referencia, duracion, tipos, ponencias,
    ventana: nombreVentana(base.ventana), anioDuracion: base.anioDuracion, demora: base.demora,
    primerMes: meses.length ? meses[0].mes : null,
  };
}

// /tipos: tipos de juicio con más avisos, con las cifras de la ventana y la
// variación contra los 12 meses anteriores.
const MAX_TIPOS = 60;
function getTiposEstadisticas() {
  const base = getEstadisticasBase();
  const { desde, hasta } = base.ventana;
  const meses = mesesEntre('2016-01', hasta);
  const i = meses.indexOf(desde);
  const antes = { desde: meses[Math.max(0, i - 12)], hasta: meses[Math.max(0, i - 1)] };
  const filas = getDb().prepare(`
    SELECT t.tipo,
           SUM(t.avisos) AS total,
           SUM(CASE WHEN t.mes BETWEEN ? AND ? THEN t.avisos ELSE 0 END) AS avisos,
           SUM(CASE WHEN t.mes BETWEEN ? AND ? THEN t.sentencias ELSE 0 END) AS sentencias,
           SUM(CASE WHEN t.mes BETWEEN ? AND ? THEN t.avisos ELSE 0 END) AS avisosAntes,
           (SELECT mediana FROM tipo_duracion d WHERE d.tipo = t.tipo AND d.anio = ? AND d.n >= 20) AS mediana
    FROM tipo_mes t GROUP BY t.tipo ORDER BY avisos DESC LIMIT ${MAX_TIPOS}
  `).all(desde, hasta, desde, hasta, antes.desde, antes.hasta, base.anioDuracion);
  return {
    ventana: nombreVentana(base.ventana), anioDuracion: base.anioDuracion,
    filas: filas.map(f => ({
      ...f, slug: slugify(f.tipo),
      variacion: f.avisosAntes ? Math.round(((f.avisos - f.avisosAntes) / f.avisosAntes) * 100) : null,
    })),
  };
}

function getTipo(slug) {
  const base = getEstadisticasBase();
  const t = base.tiposPorSlug.get(slug);
  if (!t) return null;
  const d = getDb();
  const meses = d.prepare('SELECT mes, avisos, sentencias FROM tipo_mes WHERE tipo = ? ORDER BY mes').all(t.nombre);
  const buckets = ['Sentencias', 'Otros movimientos'];
  const colores = [CHART_COLORS[0], CHART_COLORS[5]];
  const filas = periodo => meses.flatMap(m => [
    { periodo: periodo(m.mes), bucket: 'Sentencias', n: m.sentencias },
    { periodo: periodo(m.mes), bucket: 'Otros movimientos', n: m.avisos - m.sentencias },
  ]);
  const organos = d.prepare('SELECT organo, avisos FROM tipo_organo WHERE tipo = ? ORDER BY avisos DESC LIMIT 10').all(t.nombre)
    .map(o => ({ ...o, slug: slugify(o.organo), materia: materiaDe(o.organo) }));
  let empresas = null;
  if (hayTabla('tipo_empresa')) {
    const top = rol => d.prepare(`
      SELECT e.nombre, e.slug, te.avisos FROM tipo_empresa te JOIN empresas e ON e.id = te.empresa_id
      WHERE te.tipo = ? AND te.rol = ? ORDER BY te.avisos DESC LIMIT 10
    `).all(t.nombre, rol);
    empresas = { actora: top('actora'), demandada: top('demandada') };
  }
  const duracion = d.prepare('SELECT anio, n, mediana, p25, p75 FROM tipo_duracion WHERE tipo = ? AND n >= 20 ORDER BY anio').all(t.nombre);
  return {
    ...t, organos, empresas, duracion,
    chartAnio: serie(filas(m => m.slice(0, 4)), { buckets, colors: colores }),
    chartMes: serie(filas(m => m), { buckets, colors: colores, porMes: true }),
    totalSentencias: meses.reduce((s, m) => s + m.sentencias, 0),
  };
}

// ── Mis expedientes ───────────────────────────────────────────────────────
// La lista vive en el navegador (localStorage): acá solo se devuelve el
// último aviso de cada expediente pedido, por id de cualquiera de sus avisos.
const MAX_MIS_EXPEDIENTES = 100;
function getResumenExpedientes(ids) {
  const d = getDb();
  const fila = d.prepare(`
    SELECT e.id, e.actora, e.demandada, e.expediente, e.juzgado, e.sala, e.secretaria, e.tipo_juicio_norm, e.tipo_juicio
    FROM entradas e WHERE e.id = ?
  `);
  const ultimo = d.prepare(`
    SELECT COUNT(*) AS avisos, MAX(b.fecha_iso) AS ultima_fecha
    FROM entradas e JOIN boletines b ON b.id = e.boletin_id
    WHERE e.juzgado IS ? AND e.sala IS ? AND e.expediente = ?
  `);
  // El aviso más reciente, para mostrar su etiqueta.
  const masReciente = d.prepare(`
    SELECT e.num_acdos, ${colsActuacion('e')}
    FROM entradas e JOIN boletines b ON b.id = e.boletin_id
    WHERE e.juzgado IS ? AND e.sala IS ? AND e.expediente = ?
    ORDER BY b.fecha_iso DESC, e.id DESC LIMIT 1
  `);
  return ids.slice(0, MAX_MIS_EXPEDIENTES).map(id => {
    const r = fila.get(id);
    if (!r) return { id, encontrado: false };
    const u = ultimo.get(r.juzgado, r.sala, r.expediente);
    const a = masReciente.get(r.juzgado, r.sala, r.expediente) || {};
    const s = sentenciasDe([{ organo: r.sala || r.juzgado, expediente: r.expediente }]).values().next().value;
    return {
      id, encontrado: true,
      ultimo_aviso: {
        etiqueta: actuaciones.etiqueta(a), clase: actuaciones.actuacionClase(a),
        descripcion: (() => { const s = actuaciones.separarMarca(actuaciones.limpiarDescripcion(a.descripcion, a)); return s.texto ? actuaciones.expandirAbreviaturas(s.texto) + (s.marca ? ` (Marca: ${s.marca})` : '') : null; })(), extra: actuaciones.acuerdosExtra(a),
      },
      sentencia: s ? s.fecha_iso : null,
      titulo: r.demandada ? `${actuaciones.nombreParte(r.actora)} vs. ${actuaciones.nombreParte(r.demandada)}` : actuaciones.nombreParte(r.actora),
      actora: actuaciones.nombreParte(r.actora), demandada: actuaciones.nombreParte(r.demandada),
      expediente: r.expediente, organo: actuaciones.nombreOrgano(r.sala || r.juzgado), secretaria: actuaciones.secretariaCorta(r.secretaria),
      tipo: r.tipo_juicio_norm || r.tipo_juicio, avisos: u.avisos, ultima_fecha: u.ultima_fecha,
    };
  });
}

function getStats() {
  // fecha_iso y no fecha: fecha es el texto crudo del portal ("Consulta del
  // Boletin Judicial de fecha 22-sep.-2026") y su MIN/MAX es alfabético.
  const { minFecha, maxFecha, boletines } = getDb().prepare(`
    SELECT MIN(fecha_iso) AS minFecha, MAX(fecha_iso) AS maxFecha, COUNT(*) AS boletines
    FROM boletines WHERE n_entradas > 0
  `).get();
  const { total, porTipo } = getResumen();
  const conTipo = [...porTipo.values()].reduce((s, n) => s + n, 0);
  return {
    totalEntradas: total, minFecha, maxFecha, boletines,
    pctConTipo: total ? Math.round((conTipo / total) * 1000) / 10 : 0,
    empresas: hayEmpresas() ? getResumenEmpresas() : null,
    personas: hayPersonas() ? getResumenPersonas() : null,
  };
}

// Para el healthcheck del contenedor: la base abre y responde.
function ping() {
  return getDb().prepare('SELECT 1 AS ok').get().ok === 1;
}

// Datos mínimos de un aviso para ubicar su texto en el boletín.
function getAviso(id) {
  return getDb().prepare(`
    SELECT e.id, e.boletin_id, e.actora, e.expediente, e.pagina, e.num_acdos,
           ${hayColumna('entradas', 'tipo_actuacion') ? 'e.tipo_actuacion' : 'NULL AS tipo_actuacion'},
           b.pdf_url, b.fecha_iso
    FROM entradas e LEFT JOIN boletines b ON b.id = e.boletin_id WHERE e.id = ?
  `).get(id) || null;
}

// Sentencia definitiva (o de sala) más reciente de cada expediente, para
// marcarla en listas (empresas, Mis expedientes). Clave "órgano|expediente".
// Usa idx_expediente (juzgado, expediente); las salas, idx_expediente_num.
function sentenciasDe(pares) {
  const out = new Map();
  if (!pares.length || !hayColumna('entradas', 'tipo_actuacion')) return out;
  // Una consulta por juzgado y otra por sala: con "juzgado = ? OR sala = ?"
  // SQLite no usaba índice y recorría toda la tabla (8 s por página).
  // En las salas, "juzgado IS NULL" deja usar idx_expediente (juzgado,
  // expediente): sin eso SQLite iba por idx_expediente_num y leía todos los
  // movimientos con ese número en cualquier juzgado (55 mil filas en una
  // página de empresa, 10 s con el disco frío en producción).
  const consulta = col => getDb().prepare(`
    SELECT b.fecha_iso FROM entradas e JOIN boletines b ON b.id = e.boletin_id
    WHERE ${col === 'sala' ? 'e.juzgado IS NULL AND ' : ''}e.${col} = ? AND e.expediente = ?
      AND e.tipo_actuacion IN ('sentencia_definitiva', 'sentencia')
    ORDER BY b.fecha_iso DESC LIMIT 1
  `);
  const porJuzgado = consulta('juzgado');
  const porSala = consulta('sala');
  for (const { organo, expediente } of pares) {
    const esSala = /\bSALA\b/i.test(organo || '');
    const r = expediente && (esSala ? porSala : porJuzgado).get(organo, expediente);
    if (r) out.set(`${organo}|${expediente}`, { fecha_iso: r.fecha_iso });
  }
  return out;
}


// Parámetros para pedir al SIVEP la URL vigente de la versión pública
// enlazada a un aviso (ver lib/sivep.js).
function getSentenciaPublica(entradaId) {
  if (!hayTabla('sentencias_publicas')) return null;
  return getDb().prepare(`
    SELECT sp.*, e.id AS entrada_id, e.actora, e.expediente
    FROM sentencias_publicas sp JOIN entradas e ON e.id = sp.entrada_id
    WHERE sp.entrada_id = ? LIMIT 1
  `).get(entradaId) || null;
}

module.exports = {
  getDb, hayTabla, sentenciasDe, RESULTADOS_POR_PAGINA,
  ping, getMetaBase, getSentenciaPublica, getAviso, getGeneracion, getTipos, getAnios, findJuzgadoBySlug, searchEntradas, groupByExpediente, getExpedienteById,
  getYearChart, getPublicacionChart, getStats, getResumen, getDia, getFechas, reloadDb,
  sugerirConsulta, coincidenciasFichas, getPortada, hayPersonas, getPersonas, getPersona, getResumenPersonas, getExpedientesPersona, buscarExpedientes, EXPEDIENTES_POR_PAGINA, PERSONAS_POR_PAGINA,
  getUltimaFecha, serie, seriesSimples, getPublicacionChartMensual, hayEstadisticas, materiaDe, getOrganos, getOrgano,
  getTiposEstadisticas, getTipo, getResumenExpedientes, MAX_MIS_EXPEDIENTES, hayColumna,
  casosConFiltros, hayEmpresas, getEmpresas, getEmpresa, getExpedientesEmpresa, getEmpresasDeEntradas, getResumenEmpresas, MAX_RESULTS, MAX_ROWS, CANDIDATOS, CHART_COLORS, DB_PATH,
};
