// actuaciones.js — etiqueta de cada aviso (qué pasó) y su clase de color.
// La usan las plantillas (views.js) y las listas que arma db.js.

// Etiquetas de cada aviso. Cada una tiene su clase de color en main.css
// (.act-*): la sentencia definitiva es la más visible (negro sólido), la
// interlocutoria va con borde, la prevención en ámbar (pide hacer algo), la
// negación en rojo, y admisión, audiencia y acuerdo en neutro. El verde
// queda reservado para links y botones.
const ACTUACIONES = {
  sentencia_definitiva: 'Sentencia definitiva',
  sentencia_interlocutoria: 'Sentencia interlocutoria',
  // Las de sala no dicen si son definitivas: casi siempre resuelven la
  // apelación, por eso van con el mismo peso que la definitiva.
  sentencia: 'Sentencia',
  audiencia: 'Audiencia',
};
const TIPOS_ACUERDO = {
  prevencion: 'Prevención',
  negacion: 'Negación',
  admision: 'Admisión',
};
function esSentenciaFinal(a) {
  return a.tipo_actuacion === 'sentencia_definitiva' || a.tipo_actuacion === 'sentencia';
}
// El parser a veces toma el año como número de acuerdos ("2016 acuerdos").
const acdos = a => (a.num_acdos > 0 && a.num_acdos <= 99 ? a.num_acdos : null);
function actuacion(a) {
  if (a.tipo_actuacion && ACTUACIONES[a.tipo_actuacion]) return ACTUACIONES[a.tipo_actuacion];
  if (a.tipo_acuerdo && TIPOS_ACUERDO[a.tipo_acuerdo]) return TIPOS_ACUERDO[a.tipo_acuerdo];
  if (acdos(a)) return `${acdos(a)} acuerdo${acdos(a) !== 1 ? 's' : ''}`;
  return a.tipo_actuacion === 'acuerdo' ? 'Acuerdo' : null;
}
function actuacionClase(a) {
  if (esSentenciaFinal(a)) return 'act-sentencia';
  if (a.tipo_actuacion === 'sentencia_interlocutoria') return 'act-interlocutoria';
  if (a.tipo_actuacion === 'audiencia') return 'act-audiencia';
  if (a.tipo_acuerdo && TIPOS_ACUERDO[a.tipo_acuerdo]) return `act-${a.tipo_acuerdo}`;
  return 'act-acuerdo';
}
// La etiqueta es solo el conteo ("4 acuerdos", "Acuerdo"): no hay un tipo.
function esConteo(a) {
  return !(a.tipo_actuacion && ACTUACIONES[a.tipo_actuacion]) && !(a.tipo_acuerdo && TIPOS_ACUERDO[a.tipo_acuerdo]);
}
// Qué mostrar como etiqueta. Si el aviso es solo un conteo y el juzgado
// escribió una frase, la frase va primero y el conteo pasa a acuerdosExtra:
// el boletín da cuántos acuerdos hubo ese día y una sola frase, no un texto
// por acuerdo ("Remite resultado diligencia · 4 acuerdos ese día").
function etiqueta(a) {
  if (esConteo(a) && limpiarDescripcion(a.descripcion, a)) return null;
  return actuacion(a);
}
function acuerdosExtra(a) {
  if (!acdos(a) || acdos(a) < 2) return null;
  if (esConteo(a) && !limpiarDescripcion(a.descripcion, a)) return null; // ya es la etiqueta
  return `${acdos(a)} acuerdos ese día`;
}

// Abreviaturas frecuentes en lo que escriben los juzgados, expandidas en el
// texto para quien no es abogado ("Dom. Procesal Cóny. Sra." -> "Domicilio
// Procesal Cónyuge Señora"). Solo las de significado seguro; las demás
// quedan como están. Las mayúsculas se dejan como en el boletín, que pone
// mayúscula en cada palabra. El texto original sigue en "Ver los avisos tal
// como salieron en el boletín". "Rpp" (¿Registro Público de la Propiedad?)
// no está: falta verificarlo.
const ABREVIATURAS = {
  'Acdo.': 'Acuerdo', 'Acdos.': 'Acuerdos', 'Notif.': 'Notificación', 'Exh.': 'Exhorto',
  'Dom.': 'Domicilio', 'Apel.': 'Apelación', 'Amp.': 'Amparo', 'Inc.': 'Incidente',
  'Aud.': 'Audiencia', 'Sent.': 'Sentencia', 'Cump.': 'Cumplimiento', 'Reb.': 'Rebeldía',
  'Of.': 'Oficio', 'Cóny.': 'Cónyuge', 'Cony.': 'Cónyuge', 'Expdllo.': 'Expedientillo',
  'Sr.': 'Señor', 'Sra.': 'Señora', 'Sr': 'Señor', 'Sra': 'Señora', 'Mp': 'Ministerio Público',
};
const RE_ABREV = new RegExp(
  `(^|[\\s(,;])(${Object.keys(ABREVIATURAS).sort((a, b) => b.length - a.length).map(k => k.replace('.', '\\.')).join('|')})(?=$|[\\s),;])`, 'g');
function expandirAbreviaturas(texto) {
  if (!texto) return texto;
  return texto.replace(RE_ABREV, (m, pre, ab) => pre + ABREVIATURAS[ab]);
}

// Lo que escribió el juzgado, para mostrar. Las letras sueltas del final
// ("Dada Nueva Cuenta Y", "Acuerdo C") son una marca que el boletín pone en
// cada entrada; no sabemos qué significan y quedan visibles
// (docs/textos-del-boletin-2026-12.md).
// En las audiencias, "Aud. 801" repite la etiqueta: el número es el artículo
// del Código de Procedimientos Civiles ("Aud. 801 Cpc", "Aud. 272- B").
function limpiarDescripcion(texto, a) {
  if (!texto) return texto;
  let t = texto.trim();
  if (a && a.tipo_actuacion === 'audiencia') {
    const art = t.match(/^Aud(?:\.|iencia)?\s*(\d{3})\s*-?\s*([AB])?(?![\d:])(?!\s*hrs)\b\s*(.*)$/i);
    if (art) {
      const resto = art[3].replace(/^(del\s+)?C\.?\s?P\.?\s?C\.?\b/i, '').trim();
      t = `art. ${art[1]}${art[2] ? '-' + art[2].toUpperCase() : ''} del Código de Procedimientos Civiles${resto ? ', ' + resto : ''}`;
    } else {
      t = t.replace(/^(Aud(?:\.|iencia)?|Acta)(\s+(de|en))?$/i, '');
    }
  }
  return t || null;
}

// La marca del final, aparte del texto, para mostrarla como "(Marca: Y)".
// Una letra mayúscula suelta ("Dada Nueva Cuenta Y", "Acuerdo C"), salvo
// después de una inicial ("M. P") o de una conjunción ("G y C"), o dos letras
// ("Recogen Doctos. Mm", "Jor, Lc") que no sean una palabra ni "Mp"
// (Ministerio Público). Qué significan está pendiente
// (docs/textos-del-boletin-2026-12.md).
const NO_MARCA = new Set(['De', 'La', 'El', 'Al', 'Lo', 'Su', 'Se', 'En', 'Un', 'No', 'Ya', 'Mi', 'Le', 'Es', 'Ha', 'He', 'Mp', 'Cc', 'Ii', 'Iv', 'Vi', 'Xi']);
function separarMarca(texto) {
  if (!texto) return { texto, marca: null };
  const m = texto.match(/^(.*\S)[\s,]+([A-Z][a-z]?)\.?$/);
  if (!m || NO_MARCA.has(m[2])) return { texto, marca: null };
  const previo = m[1].split(/\s+/).pop();
  if (m[2].length === 1 && (/^[A-Z]\.$/.test(previo) || /^(y|e|o|u|de|del|la|el|a|al)$/i.test(previo))) return { texto, marca: null };
  return { texto: m[1].replace(/[\s,-]+$/, ''), marca: m[2] };
}

// "SECRETARÍA “A”" -> "Secretaría A".
function secretariaCorta(s) {
  if (!s) return null;
  const letra = s.replace(/^SECRETAR[IÍ]A\s*/i, '').replace(/[“”"]/g, '').trim();
  return letra ? `Secretaría ${letra}` : null;
}

// Órgano con mayúscula inicial en cada palabra, como en los resúmenes:
// "TRIGÉSIMO SEGUNDO DE LO FAMILIAR" -> "Juzgado Trigésimo Segundo de lo
// Familiar". Las salas y tribunales quedan con su nombre.
function nombreOrgano(o) {
  if (!o) return o;
  const t = o.toLowerCase()
    .replace(/(^|\s|\(|“|")([a-záéíóúñ])/g, (m, p, c) => p + c.toUpperCase())
    .replace(/\b(De|Lo|La|Las|Los|Del|Y|En|Con)\b/g, w => w.toLowerCase());
  if (/^(juzgado|sala|tribunal|unidad|primera|segunda|tercera|cuarta|quinta|sexta|s[eé]ptima|octava|novena|d[eé]cima)/i.test(t) && /sala|juzgado|tribunal|unidad/i.test(t)) return t;
  return `Juzgado ${t}`;
}

// Parte como se nombra. Arregla lo que el parser deja pegado al nombre
// (revisión de fichas de diciembre de 2026, test/db.test.js):
// - adelante, restos de la línea anterior: "Amp. no Publ. del 15. Pérez
//   Juan", "Cuad. Amp. II. Banco X", "Cuarta. Pérez Juan", "P. Banco X";
// - atrás, el tipo de juicio: "Alarcón Jara Carlos Ord. Civil Oral",
//   "Willcox Hoyos María Controversia de Arrendamiento Inmobiliario Sent";
// - la sucesión, escrita de varias formas ("Rosales Vargas Leonardo su
//   Sucesión", "… su Suc.", "Rosa su Sucesión Cruz Bautista"): queda como
//   "Sucesión de …", con el nombre en el orden publicado.
const PREFIJO = /^(?:(?:no\s+)?Publ\.?|del\s+[\d\s-]+\.|(?:Primera|Segunda|Tercera|Cuarta|Quinta)\.|(?:Amp|Amparo|Cuad|Acdos?|Objeci[oó]n)\b.*|[IVX]+(?:,|\s+y)\s+Acdo\.)$/;
// Una inicial suelta solo se corta antes de una sigla ("P. BBVA"): "J. Jesús"
// y "Ma. Guadalupe" son nombres.
const INICIAL = /^(?:[A-Z]|[IVX]{1,4})\.$/;
const SUFIJO_TIPO = /\s+(?:Ord\.\s*Civil|Ordinario\s+(?:Civil|Mercantil)|Controv(?:ersias?)?\b|Especial\s+(?:Hipotecario|Familiar)|Div\.\s*Nec|Divorcio\b|Inc\.\s+(?:Ces|Canc|de)\b|Ejecutivo\s+Mercantil|Proc\.?$|Sent?\.?$).*$/;
const SUC = '(?:[Ss]ucesi[oó]n|[Ss]uc\\.?)';
function limpiarNombre(s) {
  let t = String(s).trim();
  const promovido = t.match(/\bPromov\.\s+por\s+(.+)$/i);
  if (promovido) return promovido[1].trim();
  // Se cortan segmentos del principio mientras sean restos: abreviaturas de
  // trámite, o una inicial o número romano suelto antes de una sigla o de
  // otro resto ("P. BBVA", "II. BBVA").
  const partes = t.split(/(?<=[.)])\s+/);
  while (partes.length > 1 && (PREFIJO.test(partes[0]) || (INICIAL.test(partes[0]) && /^[A-ZÁÉÍÓÚÑ]{3,}\b/.test(partes[1])))) partes.shift();
  t = partes.join(' ');
  return t.replace(SUFIJO_TIPO, '').trim() || String(s).trim();
}
function nombreParte(s) {
  if (!s) return s;
  const t = limpiarNombre(s);
  if (!new RegExp(`su\\s+${SUC}`, 'i').test(t)) return t;
  const fin = new RegExp(`^(.+?)[\\s.,]*\\(?\\s*su\\s+${SUC}\\s*\\)?\\.?$`, 'i');
  const partes = t.split(/\s+y\s+/);
  const conFin = p => fin.test(p) && !/\bhoy$/i.test(p.match(fin)[1]);
  if (partes.some(conFin) && partes.every(p => conFin(p) || !new RegExp(SUC, 'i').test(p))) {
    return partes.map(p => (conFin(p) ? `Sucesión de ${p.match(fin)[1]}` : p)).join(' y ');
  }
  const medio = t.match(new RegExp(`^(.+?)[\\s.,]+[Ss]u\\s+${SUC}[\\s.,]+(?!y\\b)([A-ZÁÉÍÓÚÑ].*)$`));
  if (medio && !/\bhoy$/i.test(medio[1])) return `Sucesión de ${medio[1]} ${medio[2]}`;
  return t;
}

// Clave para comparar nombres de partes: sin puntuación, mayúsculas ni
// acentos ("Cerda Campos Eduardo su Sucesión" y "… su sucesión" son iguales).
const claveNombre = n => (n ? nombreParte(n) : '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();

// Mismo nombre (dos claves) aunque el parser corte o escriba distinto: uno
// termina con el otro, todas las palabras de uno están en el otro ("Pérez"
// suelto) o comparten dos palabras largas ("Banco Santandr México" y "Banco
// Santander México"). Sin referencia no hay con qué comparar: false.
function mismoNombre(k, ref) {
  if (!ref) return false;
  if (k === ref || k.endsWith(ref) || ref.endsWith(k)) return true;
  const palabras = x => x.split(' ').filter(w => w.length > 2);
  const a = palabras(k), b = new Set(palabras(ref));
  if (a.length && a.every(w => b.has(w))) return true;
  if (b.size && [...b].every(w => a.includes(w))) return true;
  return a.filter(w => w.length > 3 && b.has(w)).length >= 2;
}

// Cuaderno o nota del boletín: las fechas vienen como "2017- 02- 07".
const MESES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.'];
// "Secc" suelto es la sección del sucesorio que el parser cortó: no dice nada.
const limpiarCuaderno = t => (!t || /^secc\.?$/i.test(t.trim()) ? null : t.replace(/\b(\d{4})-\s*(\d{1,2})-\s*(\d{1,2})\b/g,
  (m, y, mo, d) => (mo >= 1 && mo <= 12 ? `${Number(d)} ${MESES[mo - 1]} ${y}` : m)));

module.exports = {
  limpiarCuaderno,
  claveNombre, mismoNombre,
  secretariaCorta, limpiarDescripcion, separarMarca, nombreOrgano, nombreParte,
  ACTUACIONES, TIPOS_ACUERDO, actuacion, actuacionClase, acuerdosExtra, esSentenciaFinal, etiqueta, expandirAbreviaturas,
};
