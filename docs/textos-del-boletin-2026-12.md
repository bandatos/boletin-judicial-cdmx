# Textos del boletín: lo que todavía no sabemos leer (diciembre de 2026)

13 de diciembre de 2026. Surgió de revisar la ficha del 904/2023 del Juzgado
Trigésimo Segundo de lo Familiar contra el texto crudo de los boletines
(`scraper/data/*/pdfs/boletin_*.txt`) y la base v6.

## Pendiente: averiguar qué son las marcas

Después del tipo de juicio o de la descripción, el boletín pone una o dos
letras sueltas, con o sin punto:

- `Rosa su Sucesión Cruz Bautista. Sucesorio Familiar F. 2 Acdos.`
- `Sucesorio Familiar de Martha Margarita, No Ha Lugar Y. 1 Acdo.`
- `Sucesorio Familiar Minuta Carta Rogatoria D. 1 Acdo.`
- En la base, las descripciones que terminan así son frecuentes: "Acuerdo C"
  (1,118 entre los últimos 3 millones de avisos), "O. M", "Archivo R",
  "Recogen Doctos. Mm", "Jor, Lc".

No están cortadas: la misma letra aparece en avisos sin descripción
("Sucesorio Familiar J. 1 Acdo."). Puede ser la mesa, el secretario o quien
capturó, pero no está verificado. Hay que preguntarle a alguien del juzgado
o a una abogada.

Mientras tanto quedan visibles, aparte del texto: la ficha muestra
"Dada Nueva Cuenta (Marca: Y)" con un globo que dice que no sabemos qué son
(`separarMarca` en `server/lib/actuaciones.js`). Las marcas que vienen sin
descripción ("Sucesorio Familiar F.") el parser no las guarda.

## Pendiente: el parser corta la sección del sucesorio

El boletín escribe `Núm. Exp. 904/2023 Secc. Segunda.` y el parser guarda
`cuaderno = "Secc"`: pierde la palabra que sigue. En el boletín del 13 de
noviembre de 2026 hay 136 "Secc. Segunda", 73 "Cuarta", 30 "Tercera", 22
"Primera" y algunas "Secc. I", "Secc. Inventario", "Secc. Ejecución". De las entradas con "Secc." cuyo tipo de juicio
se pudo leer, 263 son sucesorios familiares y 4 de otros tipos.

Según tesis de la UNAM que aparecieron en una búsqueda web (sin leerlas
completas), el juicio sucesorio se divide en cuatro secciones: sucesión,
inventario, administración y partición. Falta confirmarlo en el Código de
Procedimientos Civiles para el Distrito Federal
(https://data.consejeria.cdmx.gob.mx//images/leyes/codigos/Codigo_Procedimientos_Civiles_DF_2.2.pdf).

Pendiente, en dos partes:

1. Confirmar en el Código de Procedimientos Civiles qué es cada sección
   (artículo y nombre). Hasta entonces, /sources lo dice como no confirmado.
2. Que el parser guarde la sección completa ("Secc. Segunda") y la ficha la
   muestre como "Segunda sección (inventario)". Requiere reprocesar. Hoy la
   línea de tiempo dice solo "Secc"; el texto de "Ver cómo salió" ya trae la
   sección completa (`findExcerpt` en `server/lib/raw-text.js`).

## Pendiente: "en Expedientillo", "en Otros"

`1 Acdo. en Expedientillo.` y `2 Acdos. en Otros.` dicen en qué cuaderno se
acordó. El parser no lo guarda. En el 904/2023, el aviso del 8 de agosto de
2023 a nombre de otra persona era "en Expedientillo": un cuadernillo aparte
con el mismo número. La ficha ahora lo marca ("A nombre de …"), pero no puede
decir que es un expedientillo.

## Pendiente: prefijos y abreviaturas sin confirmar

Salieron en una muestra de 37 fichas de 17 tipos y salas. Se muestran tal
como vienen hasta confirmar qué quieren decir:

- **"T-" o "T" al inicio de la descripción** ("T- Informe Archivo General de
  Notarias", "T- Expedientillo/Estarse a Razón Archivo"). También aparece "R.".
  Puede ser una marca como las del final. No verificado.
- **"no Publ. del 2018- 02- 07"** y "No Pub": parece un acuerdo de esa fecha
  que no se había publicado. Sin confirmar. El sitio solo pone la fecha
  legible ("del 7 feb. 2018", `limpiarCuaderno`).
- **"Exllo"**: probablemente "expedientillo". Sin confirmar, no se expande.

## Resuelto

- **Basura del parser en los nombres** ("Amp.", "no Publ.", "Cuarta.",
  "del 15.", "Promov. por", el tipo de juicio pegado al final, "su Suc."):
  se limpia en `nombreParte`, sin tocar iniciales reales ("J. P. Morgan",
  "Ma. Elena"). Tests en `server/test/db.test.js`.
- **"Secreto"**: el boletín lo publica en lugar de los nombres. La ficha
  dice "Secreto (el boletín no publica los nombres)" y el resumen no lo usa
  como nombre ni marca otros nombres por él.
- **Otros nombres en las salas**: en una sala apela cualquiera de las partes,
  así que no se marcan como "a nombre de otra persona".

- **"Aud. 801"**: el número es el artículo del Código de Procedimientos
  Civiles ("Aud. 801 Cpc", "Aud. 790 Cpc", "Aud. 910 Cpc", "Aud. 272- B", con
  cientos de casos cada uno). La ficha muestra "art. 801 del Código de
  Procedimientos Civiles". "Aud. 10 Hrs" es una hora y queda igual.
- **"Rosa su Sucesión Cruz Bautista"**: así lo publica el boletín. El sitio lo
  muestra como "Sucesión de Rosa Cruz Bautista" (`nombreParte`).
