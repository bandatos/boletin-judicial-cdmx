const test = require('node:test');
const assert = require('node:assert/strict');
const { buildFixtureDb } = require('./fixtures');

process.env.DB_PATH = buildFixtureDb();
const db = require('../lib/db');

test('getTipos ordena por frecuencia', () => {
  const tipos = db.getTipos();
  assert.ok(tipos.includes('Sucesorio Familiar'));
  assert.ok(tipos.includes('Ordinario Civil'));
  assert.ok(!tipos.includes(null));
});

test('getAnios ordena descendente', () => {
  const anios = db.getAnios();
  assert.deepEqual(anios, [...anios].sort((a, b) => b - a));
  assert.ok(anios.includes(2025));
  assert.ok(anios.includes(2016));
});

test('searchEntradas por texto encuentra por nombre (FTS)', () => {
  const rows = db.searchEntradas({ q: 'thebart' }).rows;
  // 3 filas: 2 avisos de Esquivel Thebart como actora + 1 como demandada.
  assert.equal(rows.length, 3);
});

test('searchEntradas por tipo filtra exacto', () => {
  const rows = db.searchEntradas({ tipo: 'Ordinario Civil' }).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].expediente, '722/2016');
});

test('searchEntradas por año filtra exacto', () => {
  const rows = db.searchEntradas({ anio: 2024 }).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actora, 'García Pérez Juan');
});

test('searchEntradas combina texto + tipo + año', () => {
  const rows = db.searchEntradas({ q: 'thebart', tipo: 'Sucesorio Familiar', anio: 2025 }).rows;
  assert.equal(rows.length, 2);
});

test('searchEntradas sin ningún filtro devuelve vacío', () => {
  const rows = db.searchEntradas({}).rows;
  assert.equal(rows.length, 0);
});

test('groupByExpediente agrupa avisos del mismo caso (juzgado+expediente)', () => {
  const rows = db.searchEntradas({ q: 'thebart' }).rows;
  const groups = db.groupByExpediente(rows);
  // Debe haber 2 expedientes: 184/2025 (2 avisos fusionados) y 722/2016 (1 aviso).
  assert.equal(groups.length, 2);
  const g184 = groups.find(g => g.expediente === '184/2025');
  assert.equal(g184.avisos.length, 2);
  // La fila representativa debe ser la del boletin_id más alto (más reciente).
  assert.equal(g184.boletin_id, 2);
});

test('groupByExpediente no fusiona el mismo número de expediente en juzgados distintos', () => {
  // Fabricamos un escenario ad-hoc reusando filas ya cargadas más una simulada.
  const rows = [
    { id: 10, boletin_id: 1, juzgado: 'A', sala: null, expediente: '1/2020', actora: 'X' },
    { id: 11, boletin_id: 1, juzgado: 'B', sala: null, expediente: '1/2020', actora: 'Y' },
  ];
  const groups = db.groupByExpediente(rows);
  assert.equal(groups.length, 2);
});

test('getExpedienteById devuelve el expediente con todos sus avisos', () => {
  const exp = db.getExpedienteById(2); // el aviso más reciente del expediente 184/2025
  assert.ok(exp);
  assert.equal(exp.expediente, '184/2025');
  assert.equal(exp.avisos.length, 2);
  // Ordenados por fecha del boletín, más reciente primero (en el fixture el
  // boletín 1 es del 5 de junio y el 2 del 20 de marzo).
  assert.equal(exp.avisos[0].boletin_id, 1);
});

test('getExpedienteById con id inexistente devuelve null', () => {
  assert.equal(db.getExpedienteById(99999), null);
});

test('getExpedienteById cuenta casos del juzgado y junta secretarías y otros nombres', () => {
  const exp = db.getExpedienteById(2);
  // TRIGÉSIMO DE LO FAMILIAR: un solo caso (ids 1 y 2, mismo número). La
  // base de prueba no tiene resumen_casos: se cuenta al momento y sin
  // número por tipo.
  assert.equal(exp.casosDelOrgano, 1);
  assert.equal(exp.casosDelTipo, null);
  assert.ok(Array.isArray(exp.secretarias) && exp.secretarias.length >= 1);
  assert.deepEqual(exp.otrosNombres, []);
});

test('nombreParte, limpiarDescripcion y nombreOrgano', () => {
  const a = require('../lib/actuaciones');
  assert.equal(a.nombreParte('Rosa su Sucesión Cruz Bautista'), 'Sucesión de Rosa Cruz Bautista');
  assert.equal(a.nombreParte('Rosales Vargas Leonardo su Sucesión'), 'Sucesión de Rosales Vargas Leonardo');
  assert.equal(a.nombreParte('Pérez Juan hoy su Sucesión'), 'Pérez Juan hoy su Sucesión');
  assert.equal(a.limpiarDescripcion('Dada Nueva Cuenta Y', {}), 'Dada Nueva Cuenta Y');
  assert.deepEqual(a.separarMarca('Dada Nueva Cuenta Y'), { texto: 'Dada Nueva Cuenta', marca: 'Y' });
  assert.deepEqual(a.separarMarca('Recogen Doctos. Mm'), { texto: 'Recogen Doctos.', marca: 'Mm' });
  assert.equal(a.separarMarca('Vista Al M. P').marca, null);
  assert.equal(a.separarMarca('Inc. de G y C').marca, null);
  assert.equal(a.separarMarca('Vista Mp').marca, null);
  assert.equal(a.limpiarDescripcion('Aud. 801', { tipo_actuacion: 'audiencia' }), 'art. 801 del Código de Procedimientos Civiles');
  assert.equal(a.limpiarDescripcion('Aud. 10 Hrs', { tipo_actuacion: 'audiencia' }), 'Aud. 10 Hrs');
  assert.equal(a.nombreOrgano('TRIGÉSIMO SEGUNDO DE LO FAMILIAR'), 'Juzgado Trigésimo Segundo de lo Familiar');
  assert.equal(a.nombreOrgano('PRIMERA SALA CIVIL'), 'Primera Sala Civil');
});

test('nombreParte limpia lo que el parser pega al nombre y respeta las iniciales', () => {
  const a = require('../lib/actuaciones');
  const casos = {
    'Amp. Banco Azteca S. A': 'Banco Azteca S. A',
    'no Publ. Pérez Juan': 'Pérez Juan',
    'P. INFONAVIT': 'INFONAVIT',
    'Cuarta. García Luis': 'García Luis',
    'del 15. López Ana': 'López Ana',
    'Promov. por Martínez Rosa': 'Martínez Rosa',
    'Hernández Ana Ord. Civil': 'Hernández Ana',
    'Gómez Luis Especial Hipotecario': 'Gómez Luis',
    'Ramos Juan su Suc.': 'Sucesión de Ramos Juan',
    // Iniciales y abreviaturas de nombre que son parte del nombre.
    'J. P. Morgan Grupo Financiero': 'J. P. Morgan Grupo Financiero',
    'Ma. Elena Ríos': 'Ma. Elena Ríos',
    'J. Jesús Torres': 'J. Jesús Torres',
  };
  for (const [entra, sale] of Object.entries(casos)) assert.equal(a.nombreParte(entra), sale, entra);
});

test('limpiarCuaderno pone las fechas legibles', () => {
  const a = require('../lib/actuaciones');
  assert.equal(a.limpiarCuaderno('no Publ. del 2018- 02- 07'), 'no Publ. del 7 feb. 2018');
  assert.equal(a.limpiarCuaderno('Secc'), null);
});

test('mismoNombre tolera cortes y erratas del parser, no nombres distintos', () => {
  const a = require('../lib/actuaciones');
  const m = (x, y) => a.mismoNombre(a.claveNombre(x), a.claveNombre(y));
  assert.ok(m('Cerda Campos Eduardo su Sucesión', 'Cerda Campos Eduardo su sucesión'));
  assert.ok(m('Pérez', 'Pérez López Juan'));
  assert.ok(m('Banco Santandr México, S. A.', 'Banco Santander México S. A.'));
  assert.ok(!m('Cuevas López Pedro', 'Cruz Bautista Rosa'));
  assert.ok(!m('Cuevas López Pedro', ''));
});

test('acuerdos: un año tomado como cantidad no se muestra', () => {
  const a = require('../lib/actuaciones');
  assert.equal(a.actuacion({ num_acdos: 2019, tipo_actuacion: 'acuerdo' }), 'Acuerdo');
  assert.equal(a.actuacion({ num_acdos: 3, tipo_actuacion: 'acuerdo' }), '3 acuerdos');
});

test('resumen: admisión antes de la sentencia, sin Secreto y apelación sin tipo', () => {
  const { resumenExpediente } = require('../lib/resumenes');
  const texto = r => r.flat().map(x => x.t).join(' ');
  const av = [
    { id: 1, fecha_iso: '2023-01-10', tipo_acuerdo: 'admision' },
    { id: 2, fecha_iso: '2023-06-10', tipo_actuacion: 'sentencia_definitiva' },
    { id: 3, fecha_iso: '2023-08-10', tipo_acuerdo: 'admision' },
  ];
  const r = texto(resumenExpediente({ juzgado: 'DÉCIMO CIVIL', tipo_juicio_norm: 'Ordinario Civil', actora: 'Secreto', demandada: 'Ruiz Eva', avisos: av }, '2023-09-01'));
  assert.match(r, /El 10 de enero de 2023 el juzgado admitió la demanda/);
  assert.doesNotMatch(r, /agosto de 2023 el juzgado admitió/);
  assert.doesNotMatch(r, /Secreto/);
  const s = texto(resumenExpediente({ sala: 'PRIMERA SALA CIVIL', actora: 'A B C', demandada: 'D E F', avisos: av.slice(0, 1) }, '2023-09-01'));
  assert.match(s, /se tramita una apelación entre A B C y D E F/);
});

test('searchEntradas también filtra por juzgado', () => {
  const rows = db.searchEntradas({ juzgado: 'CUADRAGÉSIMO DE LO CIVIL' }).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].expediente, '722/2016');
});

test('getYearChart arma buckets top5 + Otro y respeta el total por año', () => {
  const chart = db.getYearChart();
  assert.ok(chart.buckets.includes('Otro'));
  for (const y of chart.years) {
    const sumaSegmentos = y.segments.reduce((s, seg) => s + seg.n, 0);
    assert.equal(sumaSegmentos, y.total);
  }
});

test('getStats cuenta el total de entradas', () => {
  const stats = db.getStats();
  assert.equal(stats.totalEntradas, 6);
});

test('searchEntradas con caracteres especiales de FTS5 no rompe', () => {
  assert.doesNotThrow(() => db.searchEntradas({ q: 'thebart/2025 (sucesión): "x"' }));
  assert.equal(db.searchEntradas({ q: '///' }).rows.length, 0);
  assert.equal(db.searchEntradas({ q: 'Esquivel-Thebart' }).rows.length, 3);
});

test('getStats usa fecha_iso para el rango de fechas', () => {
  const stats = db.getStats();
  assert.equal(stats.totalEntradas, 6);
  assert.equal(stats.minFecha, '2025-06-03');
  assert.equal(stats.maxFecha, '2026-06-05');
});

test('searchEntradas por número de expediente busca por prefijo en la columna', () => {
  const rows = db.searchEntradas({ q: '184/2025' }).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => r.expediente === '184/2025'));
  assert.equal(db.searchEntradas({ q: ' 722 / 2016 ' }).rows.length, 1);
  assert.equal(db.searchEntradas({ q: '184/2025', tipo: 'Ordinario Civil' }).rows.length, 0);
});

test('getDia agrupa por juzgado en orden y filtra con q', () => {
  const dia = db.getDia('2026-06-05');
  assert.equal(dia.total, 3); // boletín 1: entradas 1, 3 y 6
  assert.deepEqual(dia.grupos.map(g => g.nombre), ['TRIGÉSIMO DE LO FAMILIAR', 'CUADRAGÉSIMO DE LO CIVIL', 'DÉCIMO DE LO CIVIL']);
  assert.equal(dia.grupos[0].rows[0].pagina, 3);
  assert.equal(dia.grupos[0].rows[0].pdf_url, 'https://example.org/boletin1.pdf');
  const filtrado = db.getDia('2026-06-05', { q: 'tello' });
  assert.equal(filtrado.grupos.length, 1);
  assert.equal(filtrado.grupos[0].rows[0].expediente, '722/2016');
  assert.equal(db.getDia('2030-01-01').total, 0);
  // Con q, el total y los órganos siguen siendo del día entero.
  assert.equal(filtrado.total, 3);
  assert.equal(filtrado.organos, 3);
});

test('getDia con organo lee solo ese juzgado y cuenta el día entero', () => {
  const dia = db.getDia('2026-06-05', { organo: 'decimo-de-lo-civil' });
  assert.deepEqual(dia.grupos.map(g => g.nombre), ['DÉCIMO DE LO CIVIL']);
  assert.equal(dia.total, 3);
  assert.equal(dia.organos, 3);
  const nada = db.getDia('2026-06-05', { organo: 'no-existe' });
  assert.deepEqual(nada.grupos, []);
  assert.equal(nada.total, 3);
});

test('getEmpresas lista, busca por prefijo y ordena', () => {
  const todas = db.getEmpresas({});
  assert.equal(todas.total, 2);
  assert.equal(todas.rows[0].slug, 'constructora-ejemplo'); // más avisos primero
  assert.equal(db.getEmpresas({ q: 'constr' }).total, 1);
  assert.equal(db.getEmpresas({ q: 'banco ejem' }).rows[0].slug, 'banco-ejemplo');
  assert.equal(db.getEmpresas({ orden: 'nombre' }).rows[0].slug, 'banco-ejemplo');
});

test('getExpedientesEmpresa: contraparte solo como empresa o "persona física"', () => {
  const e = db.getEmpresa('constructora-ejemplo');
  const { rows } = db.getExpedientesEmpresa(e, 1);
  assert.equal(rows.length, 2);
  const conBanco = rows.find(r => r.expediente === '77/2025');
  assert.deepEqual(conBanco.contraEmpresas.map(c => c.slug), ['banco-ejemplo']);
  assert.equal(conBanco.contraPersonas, false); // Pérez Gómez Ana está del MISMO lado
  const conPersona = rows.find(r => r.expediente === '55/2024');
  assert.equal(conPersona.contraEmpresas.length, 0);
  assert.equal(conPersona.contraPersonas, true); // García Pérez Juan, sin nombrarlo
  assert.ok(!('actora' in conPersona) && !('demandada' in conPersona));
  assert.equal(db.getEmpresa('no-existe'), null);
});

test('searchEntradas devuelve del aviso más reciente al más viejo, con el total', () => {
  const { rows, total } = db.searchEntradas({ q: 'thebart' });
  assert.equal(total, rows.length);
  const fechas = rows.map(r => r.fecha_iso);
  assert.deepEqual(fechas, [...fechas].sort().reverse());
});

test('buscarExpedientes pagina de a 50, del más reciente al más viejo, con totales exactos si son pocos', () => {
  const r = db.buscarExpedientes({ q: 'thebart' }, 1);
  assert.equal(r.pagina, 1);
  assert.equal(r.hayMas, false);
  assert.equal(r.totalExpedientes, r.grupos.length);
  const fechas = r.grupos.map(g => g.fecha_iso);
  assert.deepEqual(fechas, [...fechas].sort().reverse());
  const fuera = db.buscarExpedientes({ q: 'thebart' }, 9);
  assert.equal(fuera.grupos.length, 0);
  assert.equal(db.buscarExpedientes({}, 1).grupos.length, 0);
});
