// limitador.js — límite de pedidos por IP para las rutas caras (búsqueda,
// API, consulta al SIVEP), en memoria. Es la parte del limitador de Abrimos
// (abrimos-web-limiter) que se puede tener sin un servicio aparte: no
// comparte estado entre procesos ni sobrevive a un reinicio, y con un solo
// proceso alcanza.
//
// Motivo: el 4 de noviembre de 2026 un script hizo unas 1,000 búsquedas en 27
// minutos, con picos de 9 por segundo (docs/plan-medicion-y-captacion-2026-11.md,
// fase 4). Los límites dejan margen de sobra a una persona que busca y pagina.
//
// Los bots conocidos (ChatGPT-User y otros, ver logger.js) salen de IPs
// compartidas por muchas personas: se cuentan por nombre de bot con un límite
// más alto, para no cortarle a ChatGPT las lecturas que hace por sus usuarios.

const { nombreBot } = require('./logger');

// [pedidos, ventana en ms]. Se aplican todas: ráfaga corta y total.
const REGLAS = {
  busqueda: [[10, 10e3], [60, 5 * 60e3]],
  sivep: [[3, 10e3], [15, 5 * 60e3]],
  // Texto de cada movimiento (/api/aviso/:id): la ficha pide hasta 60 de a
  // uno al abrir "Ver cómo salió". Con la regla de búsqueda se cortaba a los
  // 10 y gastaba el cupo de buscar.
  texto: [[60, 10e3], [240, 5 * 60e3]],
  // Todos los textos de un expediente en un pedido (/api/textos/:id).
  textos: [[5, 10e3], [30, 5 * 60e3]],
};
const FACTOR_BOT = 5;
const MAX_CLAVES = 20000;

const vistos = new Map(); // `${regla}|${clave}` -> [timestamps]

// La IP real es la última de X-Forwarded-For: la agrega el proxy de Coolify,
// y las anteriores las puede inventar el cliente.
function ipDe(req) {
  const xff = String(req.headers['x-forwarded-for'] || '');
  const partes = xff.split(',').map(s => s.trim()).filter(Boolean);
  return partes.length ? partes[partes.length - 1] : (req.socket && req.socket.remoteAddress) || '';
}

// Devuelve null si pasa, o los segundos que hay que esperar.
function revisar(regla, req, ahora = Date.now()) {
  const limites = REGLAS[regla];
  if (!limites) return null;
  const bot = nombreBot(req);
  const clave = `${regla}|${bot ? 'bot:' + bot : ipDe(req)}`;
  const factor = bot ? FACTOR_BOT : 1;
  const mayor = Math.max(...limites.map(l => l[1]));
  const lista = (vistos.get(clave) || []).filter(t => ahora - t < mayor);
  for (const [max, ventana] of limites) {
    const enVentana = lista.filter(t => ahora - t < ventana);
    if (enVentana.length >= max * factor) {
      vistos.set(clave, lista);
      return Math.max(1, Math.ceil((enVentana[0] + ventana - ahora) / 1000));
    }
  }
  lista.push(ahora);
  vistos.delete(clave);
  vistos.set(clave, lista);
  if (vistos.size > MAX_CLAVES) vistos.delete(vistos.keys().next().value);
  return null;
}

// Limpieza de claves sin actividad, para que el Map no crezca.
setInterval(() => {
  const ahora = Date.now();
  for (const [k, lista] of vistos) if (!lista.length || ahora - lista[lista.length - 1] > 10 * 60e3) vistos.delete(k);
}, 60e3).unref();

// LIMITADOR=0 lo apaga (los tests de http.test.js hacen muchas búsquedas seguidas).
const activo = process.env.LIMITADOR !== '0';

module.exports = { revisar, ipDe, activo, REGLAS, _vistos: vistos };
