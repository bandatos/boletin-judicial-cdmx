# Rediseño a partir del perfil de usuario (noviembre de 2026)

18 de noviembre de 2026. Propuesta para revisar, sin implementar. Parte de `docs/perfil-usuario-2026-11.md` y de una revisión del sitio público en un celular emulado (390 × 844, Chrome).

## El caso que manda

Una persona con un juicio propio o de alguien cercano (61 % de las respuestas), que llega desde ChatGPT, con el celular, y busca por nombre. Lo que hace cuando encuentra el expediente es abrir el PDF del boletín para verificarlo. Quiere seguir el caso pero no descubre cómo.

Hoy el sitio está ordenado como un portal de datos: menú con siete secciones, portada con tablas de empresas, boletines y juzgados, ficha con toda la información al mismo nivel. El rediseño pone un solo recorrido adelante, **nombre → mi expediente → qué pasó → seguirlo**, y deja el resto (empresas, estadísticas, desempeño, fechas) como secciones de consulta para quien las busca.

## Lo que se ve hoy en el celular

Medido el 18 de noviembre sobre `boletinjudicial.bandatos.org`.

**La portada es la puerta de entrada y está rota en el celular.**

- De unas 420 sesiones que llegaron desde ChatGPT, 302 entraron por `/`, y 192 de esas desde el celular (GA, `landingPagePlusQueryString` por `sessionSource`, 23 de octubre al 18 de noviembre, consultado con el service account). No llegan a la ficha ni a una búsqueda armada: llegan a la portada con un nombre en la cabeza.
- La tabla "Empresas con más juicios" mide 511 px de ancho (la columna Período) en una pantalla de 390. El navegador aleja toda la página para que entre, así que el texto se achica y la caja de búsqueda se ve cortada, con el botón encima del campo y el placeholder truncado ("Nombre de persona, empr").
- Antes de la caja hay un encabezado de 138 px con el menú en dos filas y un título de tres líneas.

**La búsqueda por nombre es lenta y el primer resultado queda lejos.**

- Tiempo hasta el primer byte, con `curl` desde esta máquina: «garcia martinez juan» 15,3 s, «rodriguez perez» 5,7 s, «184/2025» 1,5 s, y «hernandez lopez maria» 21,7 s la primera vez y 0,8 s la segunda (caché). Es una muestra de cuatro, no una medición. En el celular, con datos móviles, una espera de 15 a 20 segundos sin indicación de progreso es abandono `[hipotesis]`, se prueba cruzando en GA las búsquedas con las sesiones que no llegan a ver resultados.
- En «hernandez lopez maria» el primer resultado es «Ventas Celeste SA de CV vs. López Alva María Gregoria y Hernández Salazar José Guadalupe»: las palabras están, pero repartidas entre dos personas. Los resultados van del más reciente al más viejo, no por qué tan bien coinciden.
- En el celular el primer expediente arranca a 1.299 px, una pantalla y media más abajo: antes están los tres filtros apilados, las fichas de persona que coinciden, el conteo y la pregunta de intención (384 px). La página tiene 50 resultados y mide 19.844 px.
- Las fichas de persona que coinciden («Hernández López María del Carmen · 342 avisos») son, para este caso, el mejor atajo de toda la página, y están presentadas como una nota al margen.

**En la ficha, lo que la persona viene a hacer está a dos pantallas.**

- El título con las partes ocupa cinco líneas. La caja del expediente mide 740 px y casi la mitad es un párrafo sobre el SIVEP.
- "Guardar en Mis expedientes" aparece en el borde de la primera pantalla (826 px), junto a cinco acciones más del mismo peso visual (correo de maqueta, copiar, Mi Tribunal, orientación vecinal).
- La pregunta de intención (430 px) va antes de los avisos. El primer enlace al boletín, la acción más frecuente del sitio, está a 1.819 px.

**Guardar casi no existe frente a abrir el PDF.** En el período, `ver_pdf` 328 eventos (138 personas) y `guardar_expediente` 12 eventos (7 personas).

**El PDF en el celular se abre en un iframe a pantalla completa** (`#pdf-panel`, `--pdf-w: 100vw` debajo de 900 px). Chrome en Android no muestra PDFs dentro de un iframe `[sin verificar]`, se confirma abriendo un aviso en un teléfono Android real. Si es así, la mitad de los `ver_pdf` desde el celular terminan en un panel vacío o en un botón de descarga.

## Principios

1. **Celular primero.** Se diseña a 360 px y se agranda, no al revés. Nada más ancho que la pantalla.
2. **Un recorrido adelante.** En cada pantalla del recorrido hay una acción principal y como mucho una secundaria. Lo demás se pliega o se va abajo.
3. **Reconocer antes que leer.** La persona tiene que poder decir "este es el mío" mirando nombres, juzgado y fecha, sin entrar a la ficha.
4. **Seguir es parte de encontrar.** El botón de seguir aparece donde está la intención (resultado, ficha, después del PDF), no en una sección aparte.
5. **Pedir ayuda al final.** Las preguntas del equipo van después de que la persona obtuvo lo que vino a buscar.

## Propuesta por pantalla

### Encabezado y navegación

- En el celular: logo, nombre corto y dos accesos fijos, **Buscar** y **Seguidos** (con la cantidad si hay alguno). El resto del menú (Empresas, Tipos de juicio, Desempeño, Por fecha, Fuentes) va a un botón "Más".
- En escritorio el menú puede seguir completo, pero en el mismo orden de prioridad.
- "Mis expedientes" pasa a llamarse **Expedientes que sigo** o **Seguidos** (decisión pendiente). "Mis expedientes" suena a cuenta y a trámite, y la acción que la llena hoy se llama "guardar".

### Portada

La primera pantalla del celular tiene que mostrar la pregunta, la caja y el botón sin hacer scroll.

```
[Bandatos] Boletín Judicial CDMX        Buscar · Seguidos · Más

Encuentra un juicio con el nombre
de cualquiera de las partes

[ Nombre y apellidos              ]
[            Buscar               ]
¿Tienes el número? Escríbelo: 184/2025

Datos de todos los boletines desde oct. 2016
hasta el 18 nov. 2026, con liga a cada PDF oficial
```

- Caja a ancho completo y botón debajo en pantallas angostas. Placeholder corto: "Nombre y apellidos".
- Debajo, "Para qué sirve" con los tres casos que ya están, primero el juicio propio y el de un familiar.
- **Las tablas salen de la portada.** Empresas con más juicios, boletines y juzgados se mudan a sus secciones (`/empresas`, `/fecha`, `/juzgados`). En la portada queda una fila de enlaces a esas secciones. Arregla el desborde y además baja el peso de la página.
- Si las tablas se quedan en escritorio, la de empresas pierde la columna Período en pantallas angostas y queda dentro de un contenedor con scroll horizontal propio.
- Las cifras (150 mil empresas, 2,4 millones de personas) salen de la primera pantalla. Para quien busca su juicio no dicen nada y "2,481,389 personas" asusta más de lo que informa `[hipotesis]`, se prueba con las entrevistas.

### Resultados de búsqueda

1. **Respuesta rápida o una espera explicada.** Mientras no se resuelva la lentitud del server, la caja muestra "Buscando en 10 años de boletines, puede tardar unos segundos" al enviar. Lo de fondo es la velocidad de la búsqueda por nombre, que es un trabajo aparte del rediseño (ver "Fuera de este rediseño").
2. **Orden por coincidencia.** Primero los expedientes donde todas las palabras están en el nombre de una misma parte, después el resto. Dentro de cada grupo, del más reciente al más viejo. Hoy existe `resultado.relajado` para el caso inverso: se puede separar en dos bloques con un título ("Coinciden con el nombre completo" y "Tienen esas palabras en distintas partes").
3. **Las personas que coinciden, como primer paso.** Cuando la búsqueda es un nombre y hay fichas de persona, se presentan arriba como "¿Buscas a alguna de estas personas?" con el número de juicios, no de avisos. Elegir una lleva a sus expedientes. Es el atajo que más acorta el camino a "mi juicio".
4. **Filtros plegados.** Tipo de juicio y año van detrás de un botón "Filtrar" en el celular. Hoy ocupan tres filas antes de cualquier resultado.
5. **Tarjeta de resultado reordenada para reconocer:**

```
María del Carmen Hernández López  vs.  Banco X SA
Juzgado 8° Civil · Hipotecario · Exp. 184/2025
Último movimiento: 3 nov. 2026 (acuerdo)          [Seguir]
```

   Las partes arriba y grandes, con lo buscado resaltado. Debajo, en una línea, juzgado, tipo y número. Después el último movimiento con su fecha y, si la tiene, la marca de sentencia. El botón **Seguir** en la misma tarjeta (fase 3 del plan de medición). Toda la tarjeta lleva a la ficha.
6. **La pregunta de intención después del tercer resultado**, no antes del primero.
7. **20 resultados por página** en lugar de 50. Con el orden por coincidencia, lo que importa está arriba.

### Ficha del expediente

Orden en el celular:

```
Exp. 184/2025 · Juzgado 8° Civil                     [Copiar]
María del Carmen Hernández López vs. Banco X SA

Último movimiento: 3 de noviembre de 2026
1 acuerdo · Ver en el boletín oficial (PDF)

[ Seguir este expediente ]

─ Qué pasó (línea de tiempo) ─
...
─ Qué puedes hacer ahora ─
Leer los acuerdos en Mi Tribunal · Orientación gratuita · Copiar datos
─ Datos del expediente ─ (tipo, secretaría, cómo trabaja el juzgado)
```

- **Número y juzgado arriba, en una línea**, con copiar. Es lo que la persona va a anotar o mandar por WhatsApp.
- **Partes en tamaño de subtítulo**, no de título: con nombres de empresas largos el h1 actual ocupa la primera pantalla.
- **Último movimiento con el PDF como acción principal.** Es lo que 1 de cada 3 personas que buscan termina haciendo, hoy a dos pantallas.
- **Seguir este expediente**, un solo botón grande. El correo de maqueta sale de la ficha pública hasta que exista de verdad (sigue en `/alertas/ejemplo` para la demo).
- **La sentencia como estado**, en una línea ("Sentencia definitiva publicada el 12 nov. 2020"), con la explicación del SIVEP plegada en un "¿Qué significa?".
- **"Qué puedes hacer ahora" después de la línea de tiempo**: Mi Tribunal, orientación, copiar. Ahí va Todo Derecho Vecino, destacado solo en los tipos de juicio que cruzan con lo vecinal (arrendamiento, interdictos, los que defina TDV), y en el resto un enlace de orientación general cuando exista con quién (ver decisiones).
- La pregunta de intención al final de la ficha, después de "Qué puedes hacer ahora".

### PDF del boletín en el celular

- Debajo de 900 px, no usar el iframe: abrir el PDF en una pestaña nueva en la página del aviso. Antes de irse, mostrar una barra "Abriste el boletín del 3 nov., página 214. ¿Quieres seguir este expediente?" con el botón **Seguir**, que es el momento de mayor intención.
- Agregar a la línea de tiempo el texto del aviso tal como salió (ya se carga con `/api/aviso/:id`) a la vista, para que en el celular verificar no dependa del PDF de 300 páginas.

### Seguidos (hoy Mis expedientes)

- Vacía: explicar en dos líneas qué es, que no pide cuenta y cómo se llena ("Toca Seguir en cualquier expediente").
- Con expedientes: cada uno con su apodo, el último movimiento y "Nuevo" si salió algo desde la última visita.
- Con un expediente seguido, ofrecer **instalar el sitio en la pantalla de inicio** (manifest de PWA). Es la forma de volver sin correo ni cuenta. Las notificaciones push quedan para después, porque necesitan backend como el correo.

### Empresas

- Es la entrada de Google (231 de 322 sesiones). Se mantiene como está en estructura, con la misma tarjeta de resultado reordenada y la pregunta de intención propia que ya tiene.
- Las tablas anchas con scroll propio en el celular.

### Secciones de consulta

`/tipos`, `/salas`, `/juzgados`, `/fecha` y `/sources` no cambian de contenido. Salen del menú principal del celular y quedan en "Más" y en el pie. Sirven para la historia institucional y para quien las busca, no para el caso principal.

### Precarga de la búsqueda

Mientras la búsqueda por nombre tarde segundos, la página tiene que aparecer al instante. El server manda el encabezado, la caja y un esqueleto de tarjetas antes de terminar la consulta (respuesta en partes), con un mensaje que cambia con el tiempo ("Buscando…", "Los nombres comunes tardan más", "Ya casi") en una región `role="status"`, y un enlace para cancelar. Con los resultados en pantalla, se precarga la ficha del primero con `<link rel="prefetch">`.

### Resúmenes narrativos

Un párrafo corto arriba de la línea de tiempo del expediente, y al principio de los perfiles de empresa y de persona, que cuenta lo que pasó con los hitos más significativos.

- **Expediente:** quién demandó a quién y en qué juicio, admisión, audiencias, prevenciones, negaciones, sentencias, paso a sala, más de 12 meses sin movimiento y último movimiento. Los acuerdos de trámite no entran. Cada fecha enlaza a su aviso.
- **Empresa:** de qué lado litiga, tipos de juicio y juzgados principales, año pico y cuántas sentencias. Sale de los agregados que ya existen.
- **Persona:** cuántos juicios, de qué lado, contra quién, cuáles tuvieron sentencia y cuál se movió hace poco, con el aviso de homónimos.
- **Reglas de redacción** (probadas con 30 casos reales, ver `private-docs/resumenes-muestra-2026-11-v2.md`):
  - Duraciones de más de 13 meses en años ("un año y medio", "casi 3 años").
  - Lenguaje neutro: "aparece como parte demandada", "quien demanda es". El género no se deduce del nombre.
  - En personas, el aviso "este resumen podría estar mezclando casos de personas distintas", al principio si hay más de 10 juicios. Con más de 50, no hay resumen.
  - La otra parte se nombra solo si es empresa.
  - Sucesorios: "juicio sucesorio a nombre de", nunca "promovió".
  - Si los nombres de las partes traen restos del parser (`Acdo.`, `Toca`, `Cnpcyf`), el resumen dice "las partes".
  - Empresas con nombre de una sola palabra genérica ("Transportes") no llevan resumen, porque pueden juntar empresas distintas.
- **Se generan con plantillas sobre los datos de la base, no con un modelo de lenguaje:** no pueden inventar y no mandan nombres a un servicio externo. Dicen "sin sentencia publicada", nunca "sigue abierto", porque el boletín no informa convenios ni desistimientos.
- **Cada resumen lo aclara:** "Texto armado por un programa con reglas fijas, no por inteligencia artificial", con enlace a Metodología.

### Metodología, privacidad y reporte de perfiles

- **Metodología, dentro de Fuentes** (`/sources`, sección "Cómo trabajamos"; `/metodologia` redirige ahí): tres párrafos sobre de dónde vienen los datos y sobre el uso de IA. La IA se usó para escribir el código y para el análisis inicial de los PDF. La descarga, la actualización, los perfiles y los resúmenes son código con reglas fijas, sin servicios de terceros. Cada párrafo enlaza a un archivo del repositorio público: `scraper/PARSEO.md`, `scraper/diario.py` y `scraper/boletin_rs/src/partes.rs`. Además, una lista corta de límites.
- **Aviso de privacidad:** el simplificado va en el sitio y el completo está en `docs/politica-datos-personales-2026-11.md`. Toma la estructura de la política de Pídala. El responsable es Bandatos, con el correo cdmx.bandatos@gmail.com. Sigue la LFPDPPP de 2025, cotejada con el texto vigente. Distingue a quien aparece en el boletín de quien usa el sitio.
- **Botón "Reportar este perfil":** está en persona, empresa y metodología. Lleva a la sección del aviso que explica cómo pedir la rectificación, la cancelación o la oposición.

## Fuera de este rediseño

- **Velocidad de la búsqueda por nombre.** Con 5 a 20 segundos el rediseño no alcanza. Hay que perfilar las consultas lentas (qué parte del FTS o del agrupado por expediente tarda) antes de decidir si es índice, caché o límite de candidatos.
- **Caída del tráfico de Google y ChatGPT, y monitoreo del sitio**, ya anotados en el perfil.
- **Alertas por correo**, que siguen dependiendo del abogado y del servicio de envío.

## Orden propuesto

| Paso | Qué | Esfuerzo |
|---|---|---|
| 1 | Arreglo del desborde de la portada y caja de búsqueda a ancho completo en el celular | horas |
| 2 | Portada sin tablas, encabezado con Buscar, Seguidos y Más | medio día |
| 3 | Probar el PDF en un Android real y, si falla, pestaña nueva con la barra de Seguir | medio día |
| 4 | Resultados: orden por coincidencia, personas arriba, filtros plegados, tarjeta con Seguir, pregunta después del tercero | 1 a 2 días |
| 5 | Ficha reordenada | 1 día |
| 6 | Seguidos con estado vacío explicado e instalación como app | medio día |

El paso 1 es un arreglo, no un cambio de diseño, y conviene hacerlo ya.

## Cómo saber si funcionó

Con los eventos que ya existen, comparando dos semanas antes y después:

- Sesiones desde ChatGPT en el celular que hacen al menos una búsqueda, sobre las que entran por `/`.
- Sesiones con búsqueda que llegan a una ficha.
- `guardar_expediente` sobre `ver_pdf`: de 12 sobre 328 hoy a al menos 5 %, la meta de la fase 3.
- Personas que vuelven a Seguidos con al menos un expediente (`mis_expedientes_con_lista`).

Con el tráfico actual (115 personas la última semana) dos semanas dan pocas sesiones por grupo. Los cambios grandes se van a ver, los chicos no.

## Decisiones pendientes

1. **Nombre de la sección:** "Mis casos" (la palabra que usa la persona, con la acción Guardar), "Seguidos", "Expedientes que sigo" o mantener "Mis expedientes".
2. **Tablas de la portada:** sacarlas del todo o dejarlas solo en escritorio.
3. **Orientación fuera de lo vecinal:** a quién derivar a quien tiene un juicio familiar o una deuda (defensoría pública, clínicas jurídicas). Necesita una fuente verificada y, en lo posible, el acuerdo con quien recibe a esas personas.
4. **Maqueta de correo en la ficha:** sacarla de la ficha pública o dejarla.
5. **Instalación como app (PWA):** si entra en esta tanda o después.
6. **Resumen en las personas:** queda con el aviso de que podría mezclar personas y sin nombrar a otras personas físicas. Falta confirmar si se publica, porque igual junta en un párrafo la historia judicial de alguien.
7. **Respuesta a una oposición o cancelación:** quitar el perfil de persona, poner iniciales en las fichas, o ambas cosas. Además, completar el plazo de conservación de los registros y pasar el aviso por revisión legal, porque va sin domicilio ni nombre legal del responsable (pendientes en `docs/politica-datos-personales-2026-11.md`).
