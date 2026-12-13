// limiter/index.js — el limitador de Abrimos (abrimos-web-limiter) dentro del
// server, con los mismos criterios: tipo de agente por User-Agent, reglas por
// IP con bloqueo que escala, global por IP, subred /24 y /16 y POST de bots.
// En Abrimos corre como servicio aparte detrás de nginx (auth_request). Acá no
// hay nginx propio, así que el router le pasa los datos del pedido directo.
//
// core.js y check.js son copias sin cambios. logs.js recorta las IPs antes de
// escribir (anonimizarIPs), y la consola también, para que ninguna IP entera
// llegue al disco ni a los logs del contenedor. En memoria sí queda la IP
// entera mientras dura la ventana o el bloqueo, y la historia de escalado
// hasta 6 horas después del último bloqueo (ESCALATION_DECAY_MS).
//
// Sin país ni ASN: no hay GeoIP delante, así que las reglas de país y de ASN
// no actúan.
//
// LIMITER_MODO=shadow solo registra (no corta), enforce (por defecto) corta.
// LIMITADOR=0 lo apaga, como al limitador de acciones (lib/limitador.js).

const { createLimiter } = require('./core');
const { createChecker } = require('./check');
const { anonimizarIPs } = require('./logs');
const { ipDe } = require('../limitador');
const config = require('../../config/limiter.json');

const activo = process.env.LIMITADOR !== '0';
const modo = process.env.LIMITER_MODO === 'shadow' ? 'shadow' : 'enforce';

function crear({ logDir = process.env.LOG_DIR || undefined, now, logger } = {}) {
  const limiter = createLimiter({
    logDir,
    now,
    rules: config.rules,
    logger: logger || (linea => console.log(anonimizarIPs(linea))),
  });
  const check = createChecker(limiter, config);
  return { limiter, check };
}

const { limiter, check } = crear();
if (activo) limiter.start();

function pedidoDe(req) {
  return {
    ip: ipDe(req),
    site: req.headers.host || '',
    uri: req.url,
    method: req.method,
    ua: req.headers['user-agent'] || '',
    acceptLanguage: req.headers['accept-language'] || '',
    country: '',
    asn: '',
    asnOrg: '',
  };
}

// null si pasa, o { action: 429 | 403 | 444, retryAfter, rule, agent }.
// En modo shadow siempre null: el bloqueo queda en rate-limit-blocks.log.
function revisar(req) {
  if (!activo) return null;
  const r = check(pedidoDe(req));
  return r && modo === 'enforce' ? r : null;
}

module.exports = { revisar, crear, pedidoDe, modo, activo, _limiter: limiter };
