// Evento de Google Analytics, si está cargado (en desarrollo, en los tests o
// con bloqueadores no hace nada). tipo_pagina: primera parte de la ruta.
function eventoGa(nombre, params) {
  // TEMPORAL: copia al recorrido (recorrido.js), también sin GA cargado.
  (window.recorridoEventos = window.recorridoEventos || []).push([nombre, params || {}]);
  if (typeof window.gtag !== 'function') return;
  var p = params || {};
  p.tipo_pagina = location.pathname.split('/')[1] || 'portada';
  // Si la visita es desde la app instalada (PWA), para comparar el uso.
  p.modo = document.documentElement.classList.contains('modo-app') ? 'app' : 'web';
  window.gtag('event', nombre, p);
}

// behavior.js — panel lateral con el PDF. La búsqueda es 100% server-side
// (formulario GET, sin fetch/XHR).

// Panel lateral con el PDF del boletín, para comparar lo parseado contra el
// original. Los links .ver-pdf lo abren en la página del aviso (#page=N);
// con Ctrl o clic del medio siguen siendo links comunes.
(function () {
  var panel = document.getElementById('pdf-panel');
  if (!panel) return;

  function abrir(url, pagina, titulo) {
    var href = pagina ? url + '#page=' + pagina : url;
    var actual = document.getElementById('pdf-frame');
    // Si solo cambia el #page, el visor de Chrome no salta de página (ni
    // cambiando el src): se reemplaza el iframe. El PDF sale de la caché.
    if (actual.getAttribute('data-href') !== href) {
      var frame = document.createElement('iframe');
      frame.id = 'pdf-frame';
      frame.title = actual.title;
      frame.setAttribute('data-href', href);
      frame.src = href;
      actual.parentNode.replaceChild(frame, actual);
    }
    document.getElementById('pdf-panel-title').textContent = titulo || 'Boletín';
    document.getElementById('pdf-panel-open').href = href;
    panel.hidden = false;
    document.body.classList.add('pdf-open');
  }

  function cerrar() {
    panel.hidden = true;
    document.body.classList.remove('pdf-open');
    var marcados = document.querySelectorAll('.comparando');
    for (var i = 0; i < marcados.length; i++) marcados[i].classList.remove('comparando');
  }

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a.ver-pdf');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    // Debajo de 900 px el PDF se abre en otra pestaña (Chrome en Android no
    // muestra PDFs en un iframe) y al volver se ofrece guardar el caso.
    if (window.matchMedia('(max-width: 899px)').matches) {
      eventoGa(a.getAttribute('data-tipo') === 'sentencia' ? 'ver_sentencia' : 'ver_pdf', { como: 'pestana' });
      if (window.__pdfVuelta) window.__pdfVuelta(a);
      return;
    }
    e.preventDefault();
    var marcados = document.querySelectorAll('.comparando');
    for (var i = 0; i < marcados.length; i++) marcados[i].classList.remove('comparando');
    var item = a.closest('li, .card');
    if (item) item.classList.add('comparando');
    abrir(a.getAttribute('data-pdf'), a.getAttribute('data-pagina'), a.getAttribute('data-titulo'));
    eventoGa(a.getAttribute('data-tipo') === 'sentencia' ? 'ver_sentencia' : 'ver_pdf');
  });
  document.getElementById('pdf-panel-close').addEventListener('click', cerrar);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !panel.hidden) cerrar();
  });
})();

// Avisos tal como salieron en el boletín (ficha del expediente): al abrir
// el desplegable se piden todos los textos en un solo pedido
// (/api/textos/:id, hasta 60).
(function () {
  document.addEventListener('toggle', function (e) {
    var d = e.target;
    if (!d.classList || !d.classList.contains('avisos-textos') || !d.open || d.getAttribute('data-cargado')) return;
    d.setAttribute('data-cargado', '1');
    var items = d.querySelectorAll('li[data-aviso]');
    if (!items.length) return;
    var cuerpos = {};
    for (var k = 0; k < items.length; k++) {
      var c = items[k].querySelector('.aviso-texto-cuerpo');
      c.textContent = 'Cargando…';
      cuerpos[items[k].getAttribute('data-aviso')] = c;
    }
    function poner(texto) { for (var id in cuerpos) cuerpos[id].textContent = texto; }
    function pedir(intentos) {
      fetch('/api/textos/' + items[0].getAttribute('data-aviso'))
        .then(function (r) {
          // Límite por IP: espera lo que dice Retry-After y reintenta.
          if (r.status === 429 && intentos < 2) {
            var espera = Math.min(30, Number(r.headers.get('Retry-After')) || 5);
            poner('Cargando… (esperando ' + espera + ' s)');
            setTimeout(function () { pedir(intentos + 1); }, espera * 1000);
            return null;
          }
          return r.json();
        })
        .then(function (j) {
          if (!j) return;
          for (var id in cuerpos) cuerpos[id].textContent = (j.textos && j.textos[id]) || 'No encontramos el texto en el boletín.';
        })
        .catch(function () { poner('No se pudo cargar el texto.'); });
    }
    pedir(0);
    eventoGa('ver_texto_aviso');
  }, true);
})();

// "Ver los N avisos" en las listas de expedientes: la línea de tiempo se
// pide al desplegar (/expediente/:id/avisos), la misma que en la ficha.
document.addEventListener('toggle', function (e) {
  var d = e.target;
  if (!d.classList || !d.classList.contains('exp-avisos') || !d.open || d.getAttribute('data-cargado')) return;
  d.setAttribute('data-cargado', '1');
  var lista = d.querySelector('.exp-avisos-lista');
  var enlace = lista.innerHTML;
  lista.textContent = 'Cargando…';
  fetch('/expediente/' + d.getAttribute('data-expediente') + '/avisos')
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
    .then(function (html) { lista.innerHTML = html; })
    .catch(function () { lista.innerHTML = enlace; d.removeAttribute('data-cargado'); });
  eventoGa('ver_avisos_lista');
}, true);

// Maqueta de avisos por correo: cuánta gente la pide y si escribió algo en
// el campo. Nunca se manda el correo (el campo no tiene name y acá solo se
// mira si está vacío).
document.addEventListener('submit', function (e) {
  var f = e.target;
  if (!f.closest || !f.closest('.alerta-maqueta')) return;
  var campo = f.querySelector('input[type="email"]');
  eventoGa('alerta_pedida', { con_correo: campo && campo.value.trim() ? 'si' : 'no' });
}, true);

// Interés en avisos por correo de una empresa (maqueta sin formulario).
document.addEventListener('toggle', function (e) {
  var d = e.target;
  if (d.classList && d.classList.contains('alerta-empresa') && d.open) eventoGa('alerta_pedida', { tipo: 'empresa' });
}, true);

// Acciones (botones y enlaces con data-accion): un evento "accion" con su
// nombre. tipo_pagina dice en qué página (eventoGa). Las que tienen evento
// propio (guardar, ver_pdf, ir_tdv, alerta_pedida) no llevan data-accion.
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('[data-accion]');
  if (a) eventoGa('accion', { accion: a.getAttribute('data-accion') });
}, true);
// Abrir el formulario de avisos por correo de la ficha (enviarlo es
// alerta_pedida).
document.addEventListener('toggle', function (e) {
  var d = e.target;
  if (d.classList && d.classList.contains('alerta-maqueta') && !d.classList.contains('alerta-empresa') && d.open) {
    eventoGa('accion', { accion: 'alerta_abrir' });
  }
}, true);

// Clics hacia Todo Derecho Vecino (orientación legal): evento propio, con la
// página desde la que se fue. La medición automática de clics salientes de
// GA puede no contarlo, porque está en el mismo dominio (bandatos.org).
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[href*="todo-derecho-vecino"]');
  if (a) eventoGa('ir_tdv');
});

// Pestañas: cada botón muestra su tabpanel y oculta los otros del mismo
// grupo. Teclado como el patrón ARIA de pestañas: flechas, Inicio y Fin
// mueven entre pestañas; solo la activa está en el orden de tabulación.
(function () {
  function delGrupo(tab) {
    return document.querySelectorAll('button.pestana[data-grupo="' + tab.getAttribute('data-grupo') + '"]');
  }
  function activar(tab, enfocar) {
    var tabs = delGrupo(tab);
    for (var i = 0; i < tabs.length; i++) {
      var activa = tabs[i] === tab;
      tabs[i].setAttribute('aria-selected', activa ? 'true' : 'false');
      tabs[i].tabIndex = activa ? 0 : -1;
      document.getElementById(tabs[i].getAttribute('aria-controls')).hidden = !activa;
    }
    if (enfocar) tab.focus();
  }
  var iniciales = document.querySelectorAll('button.pestana');
  for (var i = 0; i < iniciales.length; i++) {
    iniciales[i].tabIndex = iniciales[i].getAttribute('aria-selected') === 'true' ? 0 : -1;
  }
  document.addEventListener('click', function (e) {
    var tab = e.target.closest && e.target.closest('button.pestana');
    if (tab) activar(tab, false);
  });
  document.addEventListener('keydown', function (e) {
    var tab = e.target.closest && e.target.closest('button.pestana');
    if (!tab) return;
    var tabs = Array.prototype.slice.call(delGrupo(tab));
    var k = tabs.indexOf(tab);
    var destino = { ArrowRight: k + 1, ArrowLeft: k - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (destino === undefined) return;
    e.preventDefault();
    activar(tabs[(destino + tabs.length) % tabs.length], true);
  });
})();

// Términos de búsqueda en Google Analytics: al enviar cualquier caja de
// búsqueda (name="q") con texto se manda el evento estándar "search" con lo
// escrito y la sección, y después sigue el envío. Si GA no confirma en
// 800 ms, se envía igual. Sin GA (desarrollo, bloqueadores) no hace nada.
(function () {
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var campo = form.querySelector('input[name="q"]');
    if (!campo || typeof window.gtag !== 'function' || form.getAttribute('data-registrada')) return;
    var termino = campo.value.trim();
    if (!termino) return;
    e.preventDefault();
    form.setAttribute('data-registrada', '1');
    var enviado = false;
    function seguir() {
      if (enviado) return;
      enviado = true;
      form.submit();
    }
    window.gtag('event', 'search', {
      search_term: termino,
      seccion: location.pathname.split('/')[1] || 'portada',
      transport_type: 'beacon',
      event_callback: seguir,
    });
    setTimeout(seguir, 800);
  });
  // Al volver con "atrás", que la próxima búsqueda se registre de nuevo.
  window.addEventListener('pageshow', function () {
    var forms = document.querySelectorAll('form[data-registrada]');
    for (var i = 0; i < forms.length; i++) forms[i].removeAttribute('data-registrada');
  });
})();

// Formularios de búsqueda: el botón avisa que está buscando (algunas
// búsquedas tardan uno o dos segundos en el server).
(function () {
  document.addEventListener('submit', function (e) {
    if (e.target.matches && e.target.matches('form.opinion')) return; // tiene su propio estado
    var boton = e.target.querySelector('button[type="submit"]');
    if (!boton || boton.getAttribute('aria-busy') === 'true') return;
    boton.setAttribute('aria-busy', 'true');
    boton.setAttribute('data-texto', boton.textContent);
    boton.textContent = 'Buscando…';
  });
  // Al volver con "atrás", el navegador puede mostrar la página guardada con
  // el botón en "Buscando…".
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    var botones = document.querySelectorAll('button[aria-busy="true"]');
    for (var i = 0; i < botones.length; i++) {
      botones[i].removeAttribute('aria-busy');
      botones[i].textContent = botones[i].getAttribute('data-texto') || 'Buscar';
    }
  });
})();

// Copiar el número de expediente (ficha).
(function () {
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button.boton-copiar');
    if (!b) return;
    var texto = b.getAttribute('data-copiar');
    if (texto === 'url') texto = location.origin + location.pathname;
    var listo = function () {
      var antes = b.textContent;
      b.textContent = 'Copiado';
      setTimeout(function () { b.textContent = antes; }, 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(listo, function () {});
    }
  });
})();

// Mis casos: la lista se guarda solo en este navegador (localStorage), sin
// cuentas ni datos en el servidor. Cada elemento: { id, apodo, titulo,
// expediente, organo, visto } (visto: fecha del último aviso que la persona
// ya vio, para marcar lo nuevo). La clave sigue siendo "mis-expedientes"
// para no perder las listas guardadas antes del cambio de nombre.
var misCasos = (function () {
  var CLAVE = 'mis-expedientes';
  function leer() {
    try { return JSON.parse(localStorage.getItem(CLAVE)) || []; } catch (err) { return null; }
  }
  function escribir(lista) {
    try { localStorage.setItem(CLAVE, JSON.stringify(lista)); } catch (err) { return false; }
    contar();
    return true;
  }
  // Contador del encabezado ("Mis casos 2").
  function contar() {
    var l = leer() || [];
    var marcas = document.querySelectorAll('[data-contador-casos]');
    for (var i = 0; i < marcas.length; i++) {
      marcas[i].textContent = l.length;
      marcas[i].hidden = !l.length;
    }
    document.documentElement.classList.toggle('con-casos', l.length > 0);
    if (novedadesCasos) novedadesCasos.pintar();
  }
  contar();
  return { leer: leer, escribir: escribir };
})();

// Novedades de Mis casos sin correo: cada pocas horas el navegador pide el
// último movimiento de los expedientes guardados (el mismo POST que usa
// /mis-casos) y cuenta cuántos se movieron desde que la persona abrió su
// ficha. Lo muestra con un punto en "Mis casos" del encabezado, un aviso en
// la portada y el número sobre el ícono de la app instalada
// (navigator.setAppBadge). En el servidor no queda nada: la fecha de cada
// expediente se guarda en este navegador (boletin-casos-movidos).
var novedadesCasos = (function () {
  var CLAVE = 'boletin-casos-movidos';
  var CADA = 3 * 3600 * 1000;
  var MAX = 100;
  var avisado = false;
  function firma(lista) {
    return lista.slice(0, MAX).map(function (x) { return x.id; }).sort(function (a, b) { return a - b; }).join(',');
  }
  function leerCache() {
    try { return JSON.parse(localStorage.getItem(CLAVE)); } catch (err) { return null; }
  }
  function contarNuevos(lista, ultimas) {
    return lista.filter(function (x) {
      var u = ultimas[x.id];
      return u && (!x.visto || u > x.visto);
    }).length;
  }
  function pintar() {
    var lista = misCasos.leer() || [];
    var cache = leerCache();
    var n = lista.length && cache && cache.ultimas ? contarNuevos(lista, cache.ultimas) : 0;
    var marcas = document.querySelectorAll('[data-nuevos-casos]');
    for (var i = 0; i < marcas.length; i++) {
      marcas[i].hidden = !n;
      marcas[i].textContent = n ? ', ' + n + ' con movimientos nuevos' : '';
    }
    var aviso = document.getElementById('novedades-casos');
    if (aviso) {
      aviso.hidden = !n;
      if (n) {
        aviso.querySelector('a').textContent = (n === 1 ? 'Uno de tus casos tiene movimientos nuevos' : n + ' de tus casos tienen movimientos nuevos') + ' →';
        if (!avisado) { avisado = true; eventoGa('novedades_mostradas', { cantidad: n }); }
      }
    }
    if (navigator.setAppBadge) {
      try { (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(function () {}); } catch (err) { /* sin permiso */ }
    }
  }
  function guardar(lista, expedientes) {
    var ultimas = {};
    (expedientes || []).forEach(function (x) { if (x.ultima_fecha) ultimas[x.id] = x.ultima_fecha; });
    try { localStorage.setItem(CLAVE, JSON.stringify({ t: Date.now(), firma: firma(lista), ultimas: ultimas })); } catch (err) { /* sin almacenamiento */ }
    pintar();
  }
  function revisar() {
    var lista = misCasos.leer();
    var cache = leerCache();
    // /mis-casos hace su propio pedido y llama a guardar().
    if (!lista || !lista.length || document.getElementById('mis-expedientes') || navigator.onLine === false ||
      (cache && Date.now() - cache.t < CADA && cache.firma === firma(lista))) {
      pintar();
      return;
    }
    fetch('/api/expedientes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'ids=' + encodeURIComponent(lista.slice(0, MAX).map(function (x) { return x.id; }).join(',')),
    }).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function (datos) { guardar(lista, datos.expedientes); })
      .catch(function () { pintar(); });
  }
  return { pintar: pintar, guardar: guardar, revisar: revisar };
})();
novedadesCasos.revisar();

// Botones Guardar: en la ficha (grande) y en cada tarjeta de resultado
// (chico). Un mismo expediente puede aparecer en varios botones.
(function () {
  if (misCasos.leer() === null) return;
  var botones = document.querySelectorAll('button.boton-guardar');
  if (!botones.length) return;

  function pintar() {
    var ids = {};
    (misCasos.leer() || []).forEach(function (x) { ids[x.id] = true; });
    for (var i = 0; i < botones.length; i++) {
      var b = botones[i];
      var guardado = Boolean(ids[Number(b.getAttribute('data-id'))]);
      var chico = b.classList.contains('boton-guardar-chico');
      b.textContent = chico ? (guardado ? 'Guardado' : 'Guardar') : (guardado ? 'Guardado en Mis casos · Quitar' : 'Guardar en Mis casos');
      b.setAttribute('aria-pressed', guardado ? 'true' : 'false');
      b.hidden = false;
    }
  }

  // En la ficha: lo publicado hasta hoy queda como visto.
  var ficha = document.querySelector('.bloque-guardar button.boton-guardar');
  if (ficha) {
    var idFicha = Number(ficha.getAttribute('data-id'));
    var ultima = ficha.getAttribute('data-ultima');
    var lista = misCasos.leer();
    var item = lista.filter(function (x) { return x.id === idFicha; })[0];
    if (item && ultima && (!item.visto || item.visto < ultima)) {
      item.visto = ultima;
      misCasos.escribir(lista);
    }
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button.boton-guardar');
    if (!b) return;
    var id = Number(b.getAttribute('data-id'));
    var l = misCasos.leer() || [];
    var ya = l.some(function (x) { return x.id === id; });
    if (ya) l = l.filter(function (x) { return x.id !== id; });
    else {
      l.push({
        id: id, apodo: '', titulo: b.getAttribute('data-titulo'),
        expediente: b.getAttribute('data-expediente'), organo: b.getAttribute('data-organo'),
        visto: b.getAttribute('data-ultima'),
      });
    }
    misCasos.escribir(l);
    pintar();
    eventoGa(ya ? 'quitar_expediente' : 'guardar_expediente', {
      cantidad: l.length,
      desde: b.classList.contains('boton-guardar-chico') ? 'tarjeta' : b.classList.contains('boton-guardar-vuelta') ? 'vuelta_pdf' : 'ficha',
    });
    if (!ya && window.__ofrecerInstalar) window.__ofrecerInstalar('guardar');
  });
  pintar();
  window.__pintarGuardar = pintar;
})();

// Página /mis-casos.
(function () {
  var cont = document.getElementById('mis-expedientes');
  if (!cont) return;
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function fecha(iso) {
    if (!iso) return '';
    var p = iso.split('-');
    return Number(p[2]) + ' ' + MESES[Number(p[1]) - 1] + '. ' + p[0];
  }
  function el(tag, clase, texto) {
    var n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }
  var lista = misCasos.leer();
  cont.textContent = '';
  if (lista === null) {
    cont.appendChild(el('p', null, 'Tu navegador no permite guardar datos de este sitio, así que no se puede armar la lista.'));
    return;
  }
  if (!lista.length) {
    var vacio = el('div', 'mis-vacio');
    var t = el('p');
    t.appendChild(el('strong', null, 'Todavía no guardas ningún caso.'));
    vacio.appendChild(t);
    vacio.appendChild(el('p', null, 'Cuando encuentres el tuyo, toca «Guardar». Aquí lo vas a ver con su último movimiento, y te marcamos lo nuevo cada vez que vuelvas.'));
    var ir = el('a', 'boton ancho', 'Buscar un expediente');
    ir.href = '/';
    vacio.appendChild(ir);
    cont.appendChild(vacio);
    return;
  }
  eventoGa('mis_expedientes_con_lista', { cantidad: lista.length });
  cont.appendChild(el('p', 'nota', 'Cargando…'));
  var max = Number(cont.getAttribute('data-max')) || 100;
  var ids = lista.slice(0, max).map(function (x) { return x.id; }).join(',');
  // POST: los números no quedan en la URL ni en el registro del servidor.
  fetch('/api/expedientes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'ids=' + encodeURIComponent(ids),
  }).then(function (r) { return r.json(); }).then(function (datos) {
    var porId = {};
    datos.expedientes.forEach(function (x) { porId[x.id] = x; });
    novedadesCasos.guardar(lista, datos.expedientes);
    var filas = lista.map(function (x) { return { guardado: x, dato: porId[x.id] }; });
    filas.sort(function (a, b) {
      return ((b.dato && b.dato.ultima_fecha) || '').localeCompare((a.dato && a.dato.ultima_fecha) || '');
    });
    cont.textContent = '';
    if (datos.hasta) cont.appendChild(el('p', 'nota', 'Revisamos hasta el boletín del ' + fecha(datos.hasta) + '.'));
    var ol = el('ol', 'mis-lista');
    // Mismo orden que la tarjeta de resultado (mixins.pug: expedienteItem):
    // partes, juzgado y número, último movimiento. Arriba, el nombre que le
    // pone la persona y si hay novedades.
    filas.forEach(function (f) {
      var g = f.guardado;
      var d = f.dato || {};
      var li = el('li', 'mis-item');
      var art = el('article', 'exp-item');
      var apodoId = 'apodo-' + g.id;
      var cab = el('div', 'mis-cabecera');
      var etiqueta = el('label', 'visualmente-oculto', 'Nombre para reconocer este expediente');
      etiqueta.htmlFor = apodoId;
      var apodo = el('input', 'mis-apodo');
      apodo.id = apodoId;
      apodo.type = 'text';
      apodo.maxLength = 80;
      apodo.placeholder = 'Ponle un nombre (opcional)';
      apodo.value = g.apodo || '';
      apodo.addEventListener('change', function () {
        var l = misCasos.leer() || [];
        l.forEach(function (x) { if (x.id === g.id) x.apodo = apodo.value.trim(); });
        misCasos.escribir(l);
      });
      cab.appendChild(etiqueta);
      cab.appendChild(apodo);
      if (d.ultima_fecha && (!g.visto || d.ultima_fecha > g.visto)) cab.appendChild(el('span', 'mis-nuevo', 'Nuevo movimiento'));
      art.appendChild(cab);

      var partes = el('div', 'exp-item-partes');
      if (d.encontrado && d.demandada) {
        partes.appendChild(el('b', null, d.actora));
        partes.appendChild(document.createTextNode(' '));
        var vs = el('span', 'vs', 'vs.');
        vs.setAttribute('aria-label', 'contra');
        partes.appendChild(vs);
        partes.appendChild(document.createTextNode(' '));
        partes.appendChild(el('b', null, d.demandada));
      } else {
        partes.textContent = d.encontrado ? d.titulo : (g.titulo || 'Expediente') + ' (ya no está en la base)';
      }
      art.appendChild(partes);

      var idl = el('p', 'exp-item-id');
      idl.appendChild(el('span', 'exp-item-organo', [d.organo || g.organo, d.secretaria].filter(Boolean).join(' · ')));
      if (d.tipo) idl.appendChild(el('span', 'exp-item-tipo', d.tipo));
      var num = el(d.encontrado ? 'a' : 'span', 'exp-item-num', 'Exp. ' + (d.expediente || g.expediente || '—'));
      if (d.encontrado) num.href = d.href;
      idl.appendChild(num);
      art.appendChild(idl);

      var u = d.ultimo_aviso || {};
      if (d.ultima_fecha) {
        var meta = el('p', 'exp-item-ultimo');
        meta.appendChild(el('span', null, 'Último movimiento: ' + fecha(d.ultima_fecha)));
        if (u.etiqueta) meta.appendChild(el('span', 'actuacion ' + (u.clase || ''), u.etiqueta));
        if (d.sentencia) {
          var et = el('span', 'actuacion act-sentencia', 'Sentencia ' + fecha(d.sentencia).replace('.', ''));
          et.title = 'Sentencia publicada en el boletín del ' + fecha(d.sentencia);
          meta.appendChild(et);
        }
        art.appendChild(meta);
      }
      var quitar = el('button', 'boton-borde mis-quitar', 'Quitar');
      quitar.type = 'button';
      quitar.addEventListener('click', function () {
        misCasos.escribir((misCasos.leer() || []).filter(function (x) { return x.id !== g.id; }));
        eventoGa('quitar_expediente', { desde: 'mis_casos' });
        li.remove();
      });
      art.appendChild(quitar);
      li.appendChild(art);
      ol.appendChild(li);
    });
    cont.appendChild(ol);
    if (window.__ofrecerInstalar) window.__ofrecerInstalar('mis_casos');
  }).catch(function () {
    cont.textContent = 'No se pudo cargar la lista. Prueba de nuevo en un rato.';
  });
})();

// Menú "Más" del celular: ventana modal (<dialog> con showModal, que encierra
// el foco, deja inerte el fondo y cierra con Escape). Se cierra también con
// Cerrar o tocando el fondo, y el foco vuelve al botón (lo hace el navegador).
(function () {
  var boton = document.querySelector('.abrir-mas');
  var panel = document.getElementById('menu-mas');
  if (!boton || !panel || typeof panel.showModal !== 'function') return;
  boton.addEventListener('click', function () {
    panel.showModal();
    boton.setAttribute('aria-expanded', 'true');
    eventoGa('menu_mas');
  });
  panel.addEventListener('close', function () { boton.setAttribute('aria-expanded', 'false'); });
  panel.querySelector('.cerrar-mas').addEventListener('click', function () { panel.close(); });
  // Un clic en el fondo (fuera de la caja) llega con el dialog como destino.
  panel.addEventListener('click', function (e) {
    if (e.target !== panel) return;
    var r = panel.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) panel.close();
  });
})();

// Filtros plegados en el celular.
(function () {
  var boton = document.querySelector('.abrir-filtros');
  var filtros = document.getElementById('filtros');
  if (!boton || !filtros) return;
  boton.addEventListener('click', function () {
    var abre = !filtros.classList.contains('abiertos');
    filtros.classList.toggle('abiertos', abre);
    boton.setAttribute('aria-expanded', abre ? 'true' : 'false');
    if (abre) filtros.querySelector('select').focus();
  });
})();

// Precarga de la búsqueda: mientras el server busca (las búsquedas por
// nombre tardan de 5 a 20 segundos), la página muestra un esqueleto de
// tarjetas y un mensaje que cambia con la espera, con opción de cancelar.
(function () {
  var MENSAJES = [
    [0, 'Buscando «%q» en todos los boletines desde 2016…'],
    [4000, 'Los nombres comunes tardan más. Seguimos buscando…'],
    [10000, 'Ya casi. Las búsquedas largas pueden tardar hasta 20 segundos.'],
  ];
  var timers = [];
  var inicio = 0;

  function precarga() {
    var p = document.getElementById('precarga');
    if (p) return p;
    // La portada no tiene el bloque: se arma uno igual debajo del formulario.
    var tpl = document.createElement('div');
    tpl.id = 'precarga';
    tpl.className = 'precarga';
    tpl.hidden = true;
    tpl.innerHTML = '<p id="precarga-estado" class="precarga-estado" role="status" aria-live="polite"></p>'
      + '<ol class="esqueleto" aria-hidden="true"><li><span class="esq-linea larga"></span><span class="esq-linea"></span><span class="esq-linea corta"></span></li>'
      + '<li><span class="esq-linea larga"></span><span class="esq-linea"></span><span class="esq-linea corta"></span></li></ol>'
      + '<p><a class="cancelar-busqueda" href="#">Cancelar la búsqueda</a></p>';
    var hero = document.querySelector('.portada-hero') || document.querySelector('main');
    hero.appendChild(tpl);
    return tpl;
  }

  function terminar() {
    timers.forEach(clearTimeout);
    timers = [];
    document.documentElement.classList.remove('buscando');
    var p = document.getElementById('precarga');
    if (p) p.hidden = true;
    var botones = document.querySelectorAll('button[aria-busy="true"]');
    for (var i = 0; i < botones.length; i++) {
      botones[i].removeAttribute('aria-busy');
      botones[i].textContent = botones[i].getAttribute('data-texto') || 'Buscar';
    }
  }

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f.matches || !f.matches('form[role="search"]')) return;
    var campo = f.querySelector('input[name="q"]');
    var q = campo ? campo.value.trim() : '';
    if (!q) return;
    var p = precarga();
    var estado = p.querySelector('.precarga-estado');
    inicio = Date.now();
    document.documentElement.classList.add('buscando');
    p.hidden = false;
    MENSAJES.forEach(function (m) {
      timers.push(setTimeout(function () { estado.textContent = m[1].replace('%q', q); }, m[0]));
    });
    eventoGa('busqueda_espera_inicio');
    try { sessionStorage.setItem('busqueda-inicio', String(inicio)); } catch (err) { /* nada */ }
  });

  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a.cancelar-busqueda');
    if (!a) return;
    e.preventDefault();
    if (window.stop) window.stop();
    eventoGa('busqueda_cancelada', { segundos: Math.round((Date.now() - inicio) / 1000) });
    terminar();
  });

  // Página de resultados tras enviar una búsqueda: cuánto esperó la persona
  // (del envío a esta página) y cuántos casos recibió. Solo va al recorrido.
  var cuenta = document.getElementById('result-count');
  var guardado = null;
  try { guardado = sessionStorage.getItem('busqueda-inicio'); sessionStorage.removeItem('busqueda-inicio'); } catch (err) { /* nada */ }
  if (cuenta && guardado) {
    var espera = Date.now() - Number(guardado);
    if (espera >= 0 && espera < 120000) {
      var total = cuenta.getAttribute('data-total');
      var minimo = cuenta.getAttribute('data-minimo');
      (window.recorridoEventos = window.recorridoEventos || []).push(['busqueda_resultado', {
        espera: espera,
        fichas: cuenta.getAttribute('data-fichas'),
        total: total != null ? total : (minimo ? '>' + minimo : 'muchos'),
      }]);
    }
  }

  // Al volver con "atrás", la página guardada puede tener la precarga puesta.
  window.addEventListener('pageshow', function (e) { if (e.persisted) terminar(); });
})();

// Al volver del PDF en el celular (se abrió en otra pestaña): una barra
// ofrece guardar el expediente, el momento de mayor intención.
(function () {
  var barra = document.getElementById('pdf-vuelta');
  if (!barra) return;
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var pendiente = null;

  window.__pdfVuelta = function (a) {
    // El botón Guardar del mismo expediente: el de la tarjeta o el de la ficha.
    var tarjeta = a.closest('.exp-item');
    var guardar = (tarjeta && tarjeta.querySelector('button.boton-guardar')) || document.querySelector('.bloque-guardar button.boton-guardar');
    pendiente = { a: a, guardar: guardar };
  };

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible' || !pendiente) return;
    var a = pendiente.a;
    var guardar = pendiente.guardar;
    pendiente = null;
    var f = a.getAttribute('data-fecha') || '';
    var pagina = a.getAttribute('data-pagina');
    var partes = f.split('-');
    var cuando = partes.length === 3 ? ' del ' + Number(partes[2]) + ' de ' + MESES[Number(partes[1]) - 1] : '';
    var yaGuardado = !guardar || guardar.getAttribute('aria-pressed') === 'true';
    document.getElementById('pdf-vuelta-texto').textContent = 'Abriste el boletín' + cuando + (pagina ? ', página ' + pagina : '') + '.'
      + (yaGuardado ? '' : ' ¿Quieres guardar este expediente en Mis casos?');
    var boton = barra.querySelector('.boton-guardar-vuelta');
    boton.hidden = yaGuardado;
    if (!yaGuardado) {
      boton.onclick = function () {
        guardar.click();
        boton.hidden = true;
        document.getElementById('pdf-vuelta-texto').textContent = 'Listo: está en Mis casos.';
      };
    }
    barra.hidden = false;
    eventoGa('vuelta_pdf', { guardado: yaGuardado ? 'si' : 'no' });
  });
  barra.querySelector('.cerrar-vuelta').addEventListener('click', function () { barra.hidden = true; });
})();

// App instalable (PWA). Mide tres cosas en GA:
// - pwa_ofrecida, pwa_instalar_click, pwa_instalar_resultado: el pedido
//   propio, cuando hay al menos un caso guardado.
// - pwa_instalada: el navegador avisa que se instaló (por el pedido propio
//   o por el menú del navegador).
// - pwa_abierta: una vez por sesión, si la visita es desde la app (además,
//   todos los eventos llevan modo=app|web, ver eventoGa).
(function () {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  }
  var enApp = document.documentElement.classList.contains('modo-app');
  if (enApp) {
    try {
      if (!sessionStorage.getItem('pwa-abierta')) {
        sessionStorage.setItem('pwa-abierta', '1');
        eventoGa('pwa_abierta', { origen: new URLSearchParams(location.search).get('origen') || 'interna' });
      }
    } catch (err) { /* sin sessionStorage */ }
  }

  var aviso = document.getElementById('instalar-app');
  var pedido = null;
  var NO = 'boletin-instalar-no';
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    pedido = e;
    if (window.__ofrecerInstalar) window.__ofrecerInstalar('carga');
  });
  window.addEventListener('appinstalled', function () {
    eventoGa('pwa_instalada');
    if (aviso) aviso.hidden = true;
  });

  // Se ofrece solo con un caso guardado, una vez cada 30 días si dijo que no.
  window.__ofrecerInstalar = function (desde) {
    if (!pedido || !aviso || enApp) return;
    var casos = (misCasos.leer() || []).length;
    if (!casos) return;
    try {
      var no = Number(localStorage.getItem(NO)) || 0;
      if (Date.now() - no < 30 * 864e5) return;
    } catch (err) { return; }
    if (!aviso.hidden) return;
    aviso.hidden = false;
    eventoGa('pwa_ofrecida', { desde: desde, cantidad: casos });
  };
  if (!aviso) return;
  aviso.querySelector('.instalar-si').addEventListener('click', function () {
    if (!pedido) return;
    eventoGa('pwa_instalar_click');
    pedido.prompt();
    pedido.userChoice.then(function (r) {
      eventoGa('pwa_instalar_resultado', { resultado: r.outcome });
      if (r.outcome !== 'accepted') { try { localStorage.setItem(NO, String(Date.now())); } catch (err) { /* nada */ } }
    });
    pedido = null;
    aviso.hidden = true;
  });
  aviso.querySelector('.instalar-no').addEventListener('click', function () {
    try { localStorage.setItem(NO, String(Date.now())); } catch (err) { /* nada */ }
    eventoGa('pwa_rechazada');
    aviso.hidden = true;
  });
})();

// Pregunta de intención, una vez por navegador. La respuesta va a GA
// (evento "intencion") y no se guarda en el server. Después se invita a una
// entrevista con un formulario de Google, con la respuesta ya marcada.
// Qué franja se ve lo decide head.pug antes de pintar (clases en <html>):
// acá solo se registran los eventos y se guardan las respuestas.
// Sin variables que dependan de otras del mismo bloque: el minificador de
// producción junta los var y los reordena.
(function () {
  var raiz = document.documentElement;
  var guardar = function (clave, valor) { try { localStorage.setItem(clave, valor); } catch (err) { /* sin almacenamiento */ } };
  var leer = function (clave) { try { return localStorage.getItem(clave); } catch (err) { return null; } };
  var caja = document.getElementById('intencion');
  var reoferta = document.getElementById('reoferta');
  // Una pregunta cuenta como mostrada cuando la mitad entra en pantalla, no
  // al cargar la página: la de la búsqueda va después del tercer resultado
  // y muchos no llegan a verla. Sin IntersectionObserver, al cargar.
  var alVer = function (el, fn) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    new IntersectionObserver(function (entradas, obs) {
      if (!entradas.some(function (x) { return x.isIntersecting; })) return;
      obs.disconnect();
      fn();
    }, { threshold: 0.5 }).observe(el);
  };
  if (caja && raiz.classList.contains('js') && !raiz.classList.contains('intencion-vista')) {
    // Una sola vez por navegador, aunque no se responda: head.pug la oculta
    // en las páginas siguientes.
    alVer(caja, function () {
      guardar('boletin-intencion-mostrada', String(Date.now()));
      eventoGa('intencion_mostrada');
    });
  }
  if (reoferta && raiz.classList.contains('entrevista-reofrecer')) {
    alVer(reoferta, function () {
      guardar('boletin-reofrecida', String(Date.now()));
      eventoGa('intencion_reofrecida');
    });
  }
  // Invitación a opinar debajo del PDF (chrome.pug): se ve al abrir el panel.
  var invitaPdf = document.querySelector('.pdf-panel-invita');
  if (invitaPdf) alVer(invitaPdf, function () { eventoGa('opinion_invitacion_vista', { lugar: 'pdf' }); });

  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    var opcion = caja && e.target.closest('#intencion button[data-valor]');
    if (opcion) {
      guardar('boletin-intencion', opcion.getAttribute('data-valor'));
      guardar('boletin-intencion-fecha', String(Date.now()));
      eventoGa('intencion', { valor: opcion.getAttribute('data-valor') });
      caja.querySelector('.intencion-pregunta').hidden = true;
      caja.querySelector('.intencion-gracias').hidden = false;
      caja.querySelector('input[name=encontro]').focus();
      return;
    }
    var cerrar = e.target.closest('.intencion-cerrar');
    if (cerrar) {
      var franja = cerrar.closest('.intencion');
      // Cerrar la pregunta sin responder la marca como cerrada. Cerrar el
      // formulario sin enviarlo (después de responder o en la reoferta) es
      // un "no"; después de enviarlo, solo se cierra.
      if (franja === caja && !caja.querySelector('.intencion-pregunta').hidden) {
        guardar('boletin-intencion', 'cerrada');
        eventoGa('intencion_cerrada');
      } else if (leer('boletin-entrevista') !== 'si') {
        guardar('boletin-entrevista', 'no');
        eventoGa('entrevista_rechazada', { lugar: franja === caja ? 'pregunta' : 'reoferta' });
      }
      franja.hidden = true;
      return;
    }
    var abrir = e.target.closest('.opinion-abrir');
    if (abrir) {
      var destino = document.getElementById(abrir.getAttribute('aria-controls'));
      destino.hidden = !destino.hidden;
      abrir.setAttribute('aria-expanded', String(!destino.hidden));
      if (!destino.hidden) destino.querySelector('input[name=encontro]').focus();
      return;
    }
    var no = e.target.closest('.entrevista-no');
    if (no) {
      guardar('boletin-entrevista', 'no');
      eventoGa('entrevista_rechazada', { lugar: no.closest('form').getAttribute('data-lugar') });
      no.closest('.intencion').hidden = true;
    }
  });

  // Formulario de opinión (form-opinion.pug): se envía sin salir de la
  // página. Sin fetch, el navegador lo manda a /opinion como cualquier form.
  var empezados = {};
  document.addEventListener('focusin', function (e) {
    var form = e.target.closest && e.target.closest('form.opinion');
    if (!form || empezados[form.getAttribute('data-lugar')]) return;
    empezados[form.getAttribute('data-lugar')] = true;
    eventoGa('opinion_empezada', { lugar: form.getAttribute('data-lugar') });
  });

  // "¿Encontraste lo que buscabas?" va a GA al tocar la opción, aunque no se
  // envíe el formulario: es la medida para comparar con el rediseño.
  document.addEventListener('change', function (e) {
    var opcion = e.target;
    if (opcion.name !== 'encontro' || !opcion.closest || !opcion.closest('form.opinion')) return;
    eventoGa('encontro', { valor: opcion.value, lugar: opcion.closest('form.opinion').getAttribute('data-lugar') });
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.matches || !form.matches('form.opinion') || typeof fetch !== 'function') return;
    e.preventDefault();
    var lugar = form.getAttribute('data-lugar');
    var error = form.querySelector('.opinion-error');
    var mostrarError = function (texto) { error.textContent = texto; error.hidden = false; };
    var valor = function (nombre) { return form.elements[nombre].value.trim(); };
    var conContacto = !!(valor('nombre') || valor('contacto'));
    var encontro = form.querySelector('input[name=encontro]:checked');
    if (!encontro && !valor('falta')) return mostrarError('Responde si encontraste lo que buscabas o escribe qué te faltó.');
    if (conContacto && !form.elements.acepto.checked) return mostrarError('Para dejarnos tus datos, marca que aceptas que te contactemos.');
    var intencion = leer('boletin-intencion');
    if (intencion && intencion !== 'cerrada') form.elements.intencion.value = intencion;
    var boton = form.querySelector('button[type=submit]');
    boton.disabled = true;
    boton.textContent = 'Enviando…';
    error.hidden = true;
    fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(new FormData(form)).toString()
    }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.ok) { var x = new Error(r.mensaje); x.delServer = true; throw x; }
      guardar('boletin-entrevista', 'si');
      eventoGa('opinion_enviada', { lugar: lugar, con_contacto: conContacto ? 'si' : 'no', encontro: encontro ? encontro.value : 'sin_respuesta' });
      form.hidden = true;
      var gracias = form.nextElementSibling;
      gracias.hidden = false;
      var franja = form.closest('.intencion');
      if (franja) {
        Array.prototype.forEach.call(franja.querySelectorAll('h2, .nota'), function (n) { if (!form.contains(n)) n.hidden = true; });
      }
    }).catch(function (err) {
      eventoGa('opinion_error', { lugar: lugar });
      mostrarError(err.delServer && err.message ? err.message : 'No se pudo enviar. Intenta de nuevo en unos minutos.');
      boton.disabled = false;
      boton.textContent = 'Enviar';
    });
  });
})();

// Correos protegidos (mixin correo de chrome.pug): la dirección se arma acá,
// no está en el HTML.
(function () {
  var al = function (t) { return (t || '').split('').reverse().join(''); };
  document.querySelectorAll('a.correo[data-u]').forEach(function (a) {
    var dir = al(a.getAttribute('data-u')) + '\u0040' + al(a.getAttribute('data-d'));
    var asunto = a.getAttribute('data-asunto');
    a.href = 'mailto:' + dir + (asunto ? '?subject=' + encodeURIComponent(asunto) : '');
    if (!a.hasAttribute('data-texto')) a.textContent = dir;
  });
})();
