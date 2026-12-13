// Personas que pidieron no aparecer: el filtro de salida (lib/ocultar.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocultar-'));
process.env.OCULTAR_PATH = path.join(dir, 'personas-ocultas.txt');
fs.writeFileSync(process.env.OCULTAR_PATH, '# prueba\nGarcía López Juan\n');
const ocultar = require('../lib/ocultar');

test('ocultar: tapa el nombre con o sin acentos y en mayúsculas', () => {
  const html = '<title>García López Juan</title><p>BANCO vs. GARCIA LOPEZ JUAN y otra</p>';
  assert.strictEqual(ocultar.aplicar(html), '<title>G*** L*** J***</title><p>BANCO vs. G*** L*** J*** y otra</p>');
});

test('ocultar: no toca nombres más largos ni parecidos', () => {
  const html = 'García López Juana · Ana García López Juanito';
  assert.strictEqual(ocultar.aplicar(html), html);
});

test('ocultar: cambia el slug en los enlaces y lo resuelve', () => {
  const s = ocultar.aplicar('<a href="/personas/garcia-lopez-juan">x</a> <a href="/expediente/9-banco-garcia-lopez-juan-184-2025">y</a>');
  const tok = s.match(/\/personas\/(oculta-[0-9a-f]+)/)[1];
  assert.ok(!s.includes('garcia-lopez-juan'));
  assert.strictEqual(ocultar.slugReal(tok), 'garcia-lopez-juan');
  assert.strictEqual(ocultar.slugReal('garcia-lopez-juan'), null);
});

test('protegerCorreos: tapa la arroba de cualquier correo', () => {
  assert.strictEqual(ocultar.protegerCorreos('Escribe a juan.p@correo.com.mx o @media x'), 'Escribe a juan.p [arroba] correo.com.mx o @media x');
});
