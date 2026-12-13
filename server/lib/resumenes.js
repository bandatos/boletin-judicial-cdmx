// resumenes.js — párrafos que cuentan lo que pasó en un expediente, una
// empresa o una persona, con los hitos más significativos. Son plantillas
// sobre los datos de la base: no hay un modelo de lenguaje ni ningún servicio
// externo. Cada frase sale de un dato (tipo de actuación, fechas, tipo de
// juicio, partes), así que no puede afirmar nada que el boletín no publicó.
//
// Reglas de redacción (docs/rediseno-2026-11.md, "Resúmenes narrativos"):
// - "sin sentencia publicada", nunca "sigue abierto": el boletín no informa
//   convenios ni desistimientos.
// - Duraciones de más de 13 meses en años ("un año y medio", "casi 3 años").
// - Lenguaje neutro: el género no se deduce del nombre ("aparece como parte
//   demandada", "quien demanda es").
// - En personas, la otra parte se nombra solo si es una empresa, y siempre
//   con el aviso de que el nombre puede juntar a personas distintas.
// - Lo que anotó el juzgado se cita entre comillas, sin interpretarlo.
//
// Cada párrafo es una lista de trozos { t, id }: si tiene id, la plantilla
// lo enlaza al aviso de la línea de tiempo (#aviso-<id>).

const db = require('./db');
const { esSentenciaFinal, expandirAbreviaturas, nombreParte, separarMarca } = require('./actuaciones');

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const f = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d} de ${MESES[m - 1]} de ${y}`; };
const fm = iso => { const [y, m] = iso.split('-').map(Number); return `${MESES[m - 1]} de ${y}`; };
const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const meses = (a, b) => Math.round(dias(a, b) / 30.44);
const num = n => new Intl.NumberFormat('es-MX').format(n);
const pct = (a, t) => (t ? Math.round(100 * a / t) : 0);
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const minus = t => t.charAt(0).toLowerCase() + t.slice(1);
const lista = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);

// Hasta 13 meses, en meses. Desde ahí, en años.
function duracion(m) {
  if (m <= 13) return m <= 1 ? 'un mes' : `${m} meses`;
  const a = m / 12;
  const ent = Math.floor(a);
  const fr = a - ent;
  const anios = n => (n === 1 ? 'un año' : `${n} años`);
  if (fr < 0.1) return anios(ent);
  if (fr < 0.25) return `más de ${anios(ent)}`;
  if (fr < 0.75) return `${ent === 1 ? 'un año' : `${ent} años`} y medio`;
  return `casi ${anios(ent + 1)}`;
}

// Órgano con su artículo: "el Juzgado Octavo de lo Civil", "la Primera Sala Civil".
const titulo = o => o.toLowerCase()
  .replace(/(^|\s|\()([a-záéíóúñ])/g, (m, p, c) => p + c.toUpperCase())
  .replace(/\b(De|Lo|La|Las|Los|Del|Y|En|Con)\b/g, w => w.toLowerCase());
function organo(o) {
  if (!o) return 'un juzgado';
  const t = titulo(o);
  if (/sala/i.test(o) || /^unidad/i.test(o)) return `la ${t}`;
  if (/tribunal/i.test(o)) return `el ${t}`;
  return /^juzgado/i.test(t) ? `el ${t}` : `el Juzgado ${t}`;
}

// Tipo de juicio como frase: "un juicio especial hipotecario".
function limpiaTipo(t) {
  if (!t) return null;
  let x = t.toLowerCase().replace(/^cnpcyf\s*-\s*/, '').replace(/\s+/g, ' ').trim();
  x = x.replace(/prov\.\s*prec\.\s*merc\.?/, 'providencias precautorias mercantil')
    .replace(/^audiencia de ley.*/, '').replace(/^oral oralidad/, 'oral').replace(/^otros oralidad/, 'oralidad')
    .replace(/\(individual\) laboral individual/, 'laboral individual');
  return x || null;
}
function fraseTipo(t) {
  const x = limpiaTipo(t);
  if (!x) return 'un juicio';
  if (/^controversias? del orden familiar/.test(x)) return 'una controversia del orden familiar';
  if (/^controversias? de arrendamiento/.test(x)) return 'una controversia de arrendamiento';
  if (/jurisdicci[oó]n voluntaria/.test(x)) return 'un procedimiento de jurisdicción voluntaria';
  if (/^juicio /.test(x)) return `un ${x}`;
  return `un juicio ${x}`;
}
const esSucesorio = t => /sucesori|intestamentar|testamentar/i.test(t || '');
const esVoluntario = t => /jurisdicci[oó]n voluntaria|exhorto|diligencias/i.test(t || '');

// Partes: se corta lo que el parser pegó y, si quedan abreviaturas de
// trámite, no se nombra a nadie ("las partes").
function limpiaParte(s) {
  if (!s) return null;
  const x = s.replace(/\.\s*(Cnpcyf|Controv|Acdo|Ord\.|Esp\.)[\s\S]*$/i, '').trim();
  if (/\b(Acdo|Acdos|Toca|Controv|Cnpcyf|Exp|Sent|Arrend)\b\.?/i.test(x) || x.length < 4 || /^secreto$/i.test(x)) return null;
  return nombreParte(x);
}

// ── Expediente ─────────────────────────────────────────────────────────
// Lo que escribió el juzgado en la descripción, con su prioridad.
const CLAVES = [
  [/conclu|archiv/i, 9], [/pago/i, 8], [/desist/i, 9], [/convenio/i, 8], [/caducidad/i, 9],
  [/apel/i, 7], [/amparo/i, 7], [/emplaz/i, 3], [/contestaci[oó]n de (la )?demanda/i, 3],
  [/turn\w* a sent|citaci[oó]n (para|a) sent/i, 4],
];

function hitosExpediente(av, sala, org) {
  const asc = av.filter(a => a.fecha_iso).slice().sort((a, b) => a.fecha_iso.localeCompare(b.fecha_iso) || a.id - b.id);
  const quien = sala ? 'La sala' : /^unidad/i.test(org || '') ? 'La unidad' : /tribunal/i.test(org || '') ? 'El tribunal' : 'El juzgado';
  const h = [];
  if (!asc.length) return { asc, h, sent: [] };
  const sent = asc.filter(esSentenciaFinal);
  const fSent = sent.length ? sent[0].fecha_iso : null;
  const add = (p, a, t) => h.push({ p, f: a.fecha_iso, id: a.id, t });
  // La admisión (o radicación) cuenta aunque antes haya habido una prevención.
  // Solo antes de la sentencia: después es la de un incidente o un recurso.
  const adm = asc.find(a => a.tipo_acuerdo === 'admision' && (!fSent || a.fecha_iso <= fSent));
  if (adm) add(3, adm, `El ${f(adm.fecha_iso)} ${minus(quien)} admitió la demanda o radicó el asunto (admisión).`);
  const prev = asc.filter(a => a.tipo_acuerdo === 'prevencion');
  if (prev.length) add(3, prev[0], prev.length === 1 ? `El ${f(prev[0].fecha_iso)} ${minus(quien)} pidió aclarar o completar algo (prevención).` : `${quien} pidió aclarar o completar algo ${prev.length} veces (prevención), la primera el ${f(prev[0].fecha_iso)}.`);
  const neg = asc.filter(a => a.tipo_acuerdo === 'negacion');
  if (neg.length) add(4, neg[0], neg.length === 1 ? `El ${f(neg[0].fecha_iso)} ${minus(quien)} negó o desechó algo que se pidió.` : `${quien} negó o desechó lo que se pidió ${neg.length} veces, la primera el ${f(neg[0].fecha_iso)}.`);
  const aud = asc.filter(a => a.tipo_actuacion === 'audiencia');
  if (aud.length) add(2, aud[0], aud.length === 1 ? `Hubo una audiencia el ${f(aud[0].fecha_iso)}.` : `Hubo ${aud.length} audiencias, la primera el ${f(aud[0].fecha_iso)}.`);
  const inter = asc.filter(a => a.tipo_actuacion === 'sentencia_interlocutoria');
  if (inter.length) add(5, inter[0], inter.length === 1 ? `El ${f(inter[0].fecha_iso)} ${minus(quien)} resolvió una cuestión dentro del juicio (sentencia interlocutoria).` : `${quien} resolvió ${inter.length} cuestiones dentro del juicio (sentencias interlocutorias), la primera el ${f(inter[0].fecha_iso)}.`);
  if (sent.length) add(10, sent[0], sala ? `La sala resolvió la apelación el ${f(fSent)}.` : `${quien} dictó sentencia definitiva el ${f(fSent)}.`);
  const vistos = new Set();
  for (const a of asc) {
    if (!a.descripcion) continue;
    for (const [re, p] of CLAVES) {
      if (!re.test(a.descripcion) || vistos.has(re)) continue;
      vistos.add(re);
      const desc = separarMarca(a.descripcion).texto;
      const tramo = desc.split(/,\s*/).find(x => re.test(x)) || desc;
      add(p, a, `El ${f(a.fecha_iso)} ${minus(quien)} anotó «${expandirAbreviaturas(tramo).replace(/\s+/g, ' ').trim().slice(0, 60)}».`);
      break;
    }
  }
  // El hueco más largo antes de la sentencia, si pasa de un año.
  let gap = null;
  for (let i = 1; i < asc.length; i++) {
    if (fSent && asc[i].fecha_iso > fSent) break;
    const d = dias(asc[i - 1].fecha_iso, asc[i].fecha_iso);
    if (d > 365 && (!gap || d > gap.d)) gap = { d, a: asc[i - 1].fecha_iso, b: asc[i].fecha_iso, id: asc[i].id };
  }
  if (gap) h.push({ p: 6, f: gap.b, id: gap.id, t: `Entre ${fm(gap.a)} y ${fm(gap.b)} no hubo movimiento (${duracion(meses(gap.a, gap.b))}).` });
  // Sin repetir el mismo aviso, máximo cinco, contados en orden.
  const porId = new Map();
  for (const x of h.sort((a, b) => b.p - a.p)) if (!porId.has(x.id)) porId.set(x.id, x);
  const elegidos = [...porId.values()].slice(0, 5).sort((a, b) => a.f.localeCompare(b.f) || a.id - b.id);
  return { asc, h: elegidos, sent };
}

// e: db.getExpedienteById(). hasta: fecha del último boletín de la base.
function resumenExpediente(e, hasta) {
  const sala = Boolean(e.sala);
  const org = e.sala || e.juzgado;
  const tipo = e.tipo_juicio_norm || e.tipo_juicio;
  const A = limpiaParte(e.actora);
  const D = limpiaParte(e.demandada);
  const { asc, h, sent } = hitosExpediente(e.avisos || [], sala, org);
  if (!asc.length) return null;
  const p1 = [];
  if (sala) p1.push({ t: `En ${organo(org)} se tramita ${limpiaTipo(tipo) ? `la apelación de ${fraseTipo(tipo)}` : 'una apelación'}${A && D ? ` entre ${A} y ${D}` : ''}.` });
  else if (esSucesorio(tipo)) {
    // "Sucesión de Rosa Cruz Bautista" -> "Juicio sucesorio de Rosa Cruz Bautista".
    const difunto = A && A.replace(/^Sucesión de /, '');
    p1.push({ t: `Juicio sucesorio${difunto ? ` de ${difunto}` : ''}, en ${organo(org)}.` });
  }
  else if (esVoluntario(tipo)) p1.push({ t: `${A ? `${A} promovió` : 'Se promovió'} ${fraseTipo(tipo)}, en ${organo(org)}.` });
  else if (A && D) p1.push({ t: `${A} demandó a ${D} en ${fraseTipo(tipo)}, en ${organo(org)}.` });
  else p1.push({ t: `${cap(fraseTipo(tipo))} en ${organo(org)}${A ? `, en el que aparece ${A}` : ''}.` });
  for (const x of h) p1.push({ t: x.t, id: x.id });
  const p2 = [];
  const ult = asc[asc.length - 1];
  if (sent.length) {
    const despues = asc.filter(a => a.fecha_iso > sent[0].fecha_iso);
    if (despues.length) p2.push({ t: `Después de la sentencia hubo ${despues.length === 1 ? 'un movimiento más' : `${despues.length} movimientos más`}. El último es de ${fm(ult.fecha_iso)}.` });
  } else {
    p2.push({ t: 'No hay sentencia publicada.' });
    const sin = hasta ? meses(ult.fecha_iso, hasta) : 0;
    if (sin > 12) p2.push({ t: `El último movimiento es de ${fm(ult.fecha_iso)}: no tiene movimiento desde hace ${duracion(sin)}.` });
    else if (asc.length > 1) p2.push({ t: `El último movimiento fue el ${f(ult.fecha_iso)}.`, id: ult.id });
  }
  if (asc.length > 1) p2.push({ t: `En ${duracion(Math.max(1, meses(asc[0].fecha_iso, ult.fecha_iso)))} el boletín publicó ${asc.length} movimientos de este ${sala ? 'toca' : 'expediente'}.` });
  else p2.push({ t: `Es el único movimiento publicado, del ${f(asc[0].fecha_iso)}.` });
  return [p1, p2].filter(p => p.length);
}

// ── Empresa ────────────────────────────────────────────────────────────
const nombreCorto = n => n.replace(/,?\s+(S\.?\s?A\.?(\s|,|$)|S\.?A\.?B\.?|Sab\b|S\.?A\.?P\.?I|S\. de R|Sociedad\s+An[oó]nima|Sociedad\s+Nacional|Sociedad\s+Cooperativa|Instituci[oó]n\s+de|Grupo\s+Financiero)[\s\S]*$/i, '').trim() || n;

function tiposAgrupados(tipos) {
  const m = new Map();
  for (const t of tipos || []) {
    if (!t.tipo || /sin tipo/i.test(t.tipo)) continue;
    const lt = limpiaTipo(t.tipo);
    if (!lt) continue;
    const k = lt.replace(/\s+(civil|mercantil|familiar)$/, '');
    m.set(k, (m.get(k) || 0) + t.n);
  }
  return [...m.entries()].map(([tipo, n]) => ({ tipo, n })).sort((a, b) => b.n - a.n);
}

// Las empresas cambian una vez por día: el resumen se guarda por empresa
// hasta que la base cambie (Santander tiene 59 mil expedientes).
const cacheEmpresas = new Map();
let generacionEmpresas = null;

// d: db.getEmpresa(slug). Devuelve null si no conviene resumir.
function resumenEmpresa(d) {
  if (!d || !db.hayTabla('empresas_expedientes')) return null;
  // Un nombre de una sola palabra ("Transportes") junta empresas distintas.
  if (!/\s/.test(String(d.nucleo || '').trim())) return null;
  if (generacionEmpresas !== db.getGeneracion()) { cacheEmpresas.clear(); generacionEmpresas = db.getGeneracion(); }
  if (cacheEmpresas.has(d.id)) return cacheEmpresas.get(d.id);
  const r = armarResumenEmpresa(d);
  cacheEmpresas.set(d.id, r);
  if (cacheEmpresas.size > 2000) cacheEmpresas.delete(cacheEmpresas.keys().next().value);
  return r;
}

function armarResumenEmpresa(d) {
  const raw = db.getDb();
  const nom = nombreCorto(d.nombre);
  const exps = raw.prepare('SELECT organo, expediente, rol, ultima_fecha, ultimo_id FROM empresas_expedientes WHERE empresa_id = ? ORDER BY ultima_fecha DESC').all(d.id);
  if (!exps.length) return null;
  const n = new Set(exps.map(x => `${x.organo}|${x.expediente}`)).size;
  const enSala = exps.filter(x => /sala/i.test(x.organo));
  const prim = exps.filter(x => !/sala/i.test(x.organo));
  const act = prim.filter(x => x.rol === 'actora').length;
  const dem = prim.length - act;
  const tops = tiposAgrupados(d.tipos);
  const voluntario = tops[0] && esVoluntario(tops[0].tipo);

  if (n <= 3) {
    // Pocos casos: se cuentan uno por uno.
    const tipoDe = raw.prepare('SELECT tipo_juicio_norm, tipo_juicio FROM entradas WHERE id = ?');
    const sent = db.sentenciasDe(exps.map(x => ({ organo: x.organo, expediente: x.expediente })));
    const frases = exps.map(x => {
      const en = tipoDe.get(x.ultimo_id) || {};
      const s = sent.get(`${x.organo}|${x.expediente}`);
      return `${fraseTipo(en.tipo_juicio_norm || en.tipo_juicio)} en ${organo(x.organo)}, como parte ${x.rol === 'actora' ? 'que demanda' : 'demandada'}, ${s ? `con sentencia en ${fm(s.fecha_iso)}` : 'sin sentencia publicada'} (último aviso: ${fm(x.ultima_fecha)})`;
    });
    return [[{ t: `${nom} aparece en ${n === 1 ? 'un expediente' : `${n} expedientes`}: ${frases.join('. Y ')}.` }]];
  }

  const p1 = [`${nom} aparece en ${num(n)} expedientes entre ${fm(d.primer_boletin)} y ${fm(d.ultimo_boletin)}.`];
  const pa = pct(act, act + dem);
  const verbo = voluntario ? 'promueve' : 'demanda';
  if (act + dem) {
    if (pa >= 80) p1.push(`En ${pa >= 95 ? 'casi todos' : 'la mayoría'} es la parte que ${verbo}.`);
    else if (pa <= 20) p1.push(`En ${pa <= 5 ? 'casi todos' : 'la mayoría'} es la parte demandada.`);
    else p1.push(`Es la parte que ${verbo} en ${pa} % de sus expedientes y la parte demandada en el resto.`);
  }
  const tt = tops.reduce((s, t) => s + t.n, 0);
  const t2 = tops.slice(0, 2).filter(t => pct(t.n, tt) >= 10);
  if (t2.length) p1.push(`Los juicios más frecuentes son ${lista(t2.map(t => `${t.tipo} (${pct(t.n, tt)} %)`))}.`);
  const porOrg = new Map();
  prim.filter(x => !/exhorto/i.test(x.organo)).forEach(x => porOrg.set(x.organo, (porOrg.get(x.organo) || 0) + 1));
  const orgs = [...porOrg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([o]) => organo(o));
  if (orgs.length) p1.push(`Se tramitan sobre todo en ${lista(orgs)}.`);

  const p2 = [];
  const nSala = new Set(enSala.map(x => `${x.organo}|${x.expediente}`)).size;
  if (nSala) p2.push(nSala === 1 ? 'Uno llegó a apelación en una sala.' : `${num(nSala)} llegaron a apelación en las salas.`);
  if (d.porAnio && d.porAnio.length > 1) {
    const pico = d.porAnio.slice().sort((a, b) => b.n - a.n)[0];
    p2.push(`El año con más actividad fue ${pico.anio}.`);
  }
  // Sentencias: con el precálculo de duraciones (expedientes desde 2017),
  // por eso "al menos". Recorrer los avisos tardaba 13 s con Santander.
  if (db.hayTabla('duracion_expedientes')) {
    const ns = raw.prepare(`
      SELECT count(*) n FROM empresas_expedientes ee
      JOIN duracion_expedientes de ON de.organo = ee.organo AND de.expediente = ee.expediente
      WHERE ee.empresa_id = ? AND ee.organo NOT LIKE '%SALA%'
    `).get(d.id).n;
    if (ns) p2.push(ns === 1 ? 'Al menos uno tiene sentencia definitiva publicada.' : `Al menos ${num(ns)} tienen sentencia definitiva publicada.`);
  }
  return [p1, p2].filter(p => p.length).map(p => [{ t: p.join(' ') }]);
}

// ── Persona ────────────────────────────────────────────────────────────
const AVISO_HOMONIMOS = 'Puede haber más de una persona con este nombre: este resumen podría estar mezclando casos de personas distintas. Revisa el juzgado y las fechas de cada uno.';

// p: db.getPersona(). res: db.getExpedientesPersona(p, 1), el que ya pide
// la página. Devuelve { parrafos, aviso: 'antes' | 'despues' } o null.
function resumenPersona(res, hasta) {
  const g = (res && res.grupos) || [];
  const n = res && res.totalExpedientes;
  if (!g.length) return null;
  if (n == null || n > 50) return { parrafos: [[{ t: `Con este nombre hay más de ${n == null ? g.length : 50} juicios. Es muy probable que sean varias personas, así que no armamos un resumen.` }]], aviso: 'antes' };
  const fechas = g.flatMap(x => x.avisos.map(a => a.fecha_iso)).filter(Boolean).sort();
  if (!fechas.length) return null;
  const a1 = fechas[0].slice(0, 4);
  const a2 = fechas[fechas.length - 1].slice(0, 4);
  const out = [];
  const p1 = [`Este nombre aparece en ${n === 1 ? 'un juicio' : `${num(n)} juicios`}, con movimientos ${a1 === a2 ? `en ${a1}` : `entre ${a1} y ${a2}`}.`];
  const dem = g.filter(x => x.rol === 'demandada').length;
  const act = g.length - dem;
  if (n > 1 && g.length === n) {
    p1.push(dem && act ? `En ${dem} aparece como parte demandada y en ${act} como quien demanda.`
      : dem ? `En ${n === 2 ? 'los dos' : 'todos'} aparece como parte demandada.`
      : `En ${n === 2 ? 'los dos' : 'todos'} aparece como quien demanda.`);
  }
  out.push([{ t: p1.join(' ') }]);

  const empresaContraria = db.getDb().prepare('SELECT e.nombre FROM entradas_empresas ee JOIN empresas e ON e.id = ee.empresa_id WHERE ee.entrada_id = ? AND ee.rol = ? LIMIT 1');
  const det = g.map(x => {
    const av = x.avisos.filter(a => a.fecha_iso).slice().sort((a, b) => a.fecha_iso.localeCompare(b.fecha_iso));
    const otroRol = x.rol === 'demandada' ? 'actora' : 'demandada';
    const e = db.hayTabla('entradas_empresas') ? empresaContraria.get(x.id, otroRol) : null;
    return { x, s: av.find(esSentenciaFinal), ult: av[av.length - 1], emp: e ? nombreCorto(e.nombre) : null };
  }).filter(d => d.ult).sort((a, b) => b.ult.fecha_iso.localeCompare(a.ult.fecha_iso));

  // Mismo tipo, mismo papel y la misma empresa enfrente: se cuentan juntos.
  const grupos = [];
  for (const d of det) {
    const k = `${limpiaTipo(d.x.tipo_juicio_norm || d.x.tipo_juicio)}|${d.x.rol}|${d.emp || ''}`;
    const ex = d.emp && grupos.find(z => z.k === k);
    if (ex) { ex.items.push(d); continue; }
    grupos.push({ k, items: [d] });
  }
  const frases = grupos.slice(0, 3).map(({ items }) => {
    const { x, s, ult, emp } = items[0];
    const tipo = x.tipo_juicio_norm || x.tipo_juicio;
    const org = organo(x.sala || x.juzgado);
    if (items.length > 1) {
      return { t: `en ${items.length} juicios de tipo ${limpiaTipo(tipo) || 'sin tipo reconocido'}, ${x.rol === 'demandada' ? `quien demanda es ${emp}` : `demanda a ${emp}`}` };
    }
    if (esSucesorio(tipo)) return { t: `aparece en un juicio sucesorio en ${org}${s ? `, con sentencia en ${fm(s.fecha_iso)}` : ''}`, id: x.id };
    const rol = esVoluntario(tipo) ? 'promueve el procedimiento'
      : x.rol === 'demandada' ? `es la parte demandada${emp ? ` y quien demanda es ${emp}` : ''}`
      : `demanda a ${emp || 'otra persona'}`;
    const estado = s ? `con sentencia en ${fm(s.fecha_iso)}`
      : hasta && meses(ult.fecha_iso, hasta) > 12 ? `sin movimiento desde ${fm(ult.fecha_iso)}`
      : `sin sentencia publicada y con movimiento el ${f(ult.fecha_iso)}`;
    return { t: `en ${fraseTipo(tipo)} en ${org} ${rol}, ${estado}`, id: x.id };
  });
  if (frases.length) {
    const textos = frases.map((fr, i) => (i === 0 && n > 3 ? `Los más recientes: ${fr.t}` : cap(fr.t)));
    out.push([{ t: `${textos.join('. ')}.` }]);
  }
  const mostrados = grupos.slice(0, 3).reduce((s, z) => s + z.items.length, 0);
  if (n > mostrados) {
    const resto = [...new Set(grupos.slice(3).flatMap(z => z.items.map(d => limpiaTipo(d.x.tipo_juicio_norm || d.x.tipo_juicio))).filter(Boolean))].slice(0, 3);
    const cuenta = n - mostrados;
    out.push([{ t: `${cuenta === 1 ? 'Hay uno más' : `Hay ${num(cuenta)} más`}${resto.length ? `, sobre todo de tipo ${lista(resto)}` : ''}.` }]);
  }
  return { parrafos: out, aviso: n > 10 ? 'antes' : 'despues' };
}

module.exports = { resumenExpediente, resumenEmpresa, resumenPersona, duracion, AVISO_HOMONIMOS };
