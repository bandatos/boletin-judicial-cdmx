# Novedades del Boletín Judicial CDMX

Los cambios que nota quien usa el sitio, una línea por cambio, agrupados por
día. El server publica esta lista tal cual en `/novedades`: todo lo que está
debajo de la marca `<!-- novedades -->` se muestra en el sitio.

## Criterio

El objetivo es que una persona que vuelve al sitio entienda en diez segundos
qué cambió, sin sentir que le venden algo ni tener que leer de más.

**Qué entra**

- Funciones nuevas o que cambiaron de una forma que se nota: una sección, un
  filtro, un botón, otra forma de mostrar resultados.
- Datos nuevos o corregidos: actualización de la base, boletines que se
  suman, correcciones que cambian lo que alguien ve. Una línea por
  actualización, no una por cada ajuste del procesamiento.
- Errores arreglados que alguien pudo haber notado.
- Cambios en lo que el sitio le pide a la persona, como una pregunta o una
  invitación.

**Qué no entra**

- Infraestructura, despliegues, servidores, caché, tests y refactors.
- Medición (Analytics, eventos, logs), salvo que cambie lo que la persona ve.
- Velocidad, salvo que la diferencia se note a simple vista.
- Ajustes de texto, color o espaciado.
- Nombres de personas o empresas concretas, datos personales y números de
  commit.

**Cómo se escribe**

- Una línea por cambio, de 120 caracteres como máximo, en español de México y
  de "tú".
- Desde quien usa el sitio: qué puede hacer ahora o qué cambió para esa
  persona. Sin términos técnicos.
- Como máximo 5 líneas por día. Si hay más, se juntan las relacionadas en una.
- El día es el de publicación en el sitio, no el del commit. Del más reciente
  al más viejo.
- Sin markdown dentro de las líneas (ni links ni negritas): el sitio las
  muestra como texto.

**Lo que no se muestra**

Lo que conviene registrar pero no entra (ajustes de texto o espaciado) va al
final del día, bajo `### Sin publicar`: el sitio no lo muestra.

**Cómo se muestra**

- Solo en `/novedades`, con un link en el pie de cada página. Sin avisos,
  ventanas emergentes ni marcas de "nuevo": quien quiere ver qué cambió lo
  busca, y al resto no se le interrumpe.

La lista arranca con la versión del sitio que corre en
boletinjudicial.bandatos.org. Lo anterior está en el historial de git.

<!-- novedades -->

## 2026-12-13

- Mis expedientes ahora se llama Mis casos, y te avisa en el menú y en la portada si alguno tuvo movimientos nuevos.
- Desde la portada llegas en un toque al último boletín publicado.
- En la búsqueda ves los filtros que aplicaste y los quitas con un clic.
- Nuevo diseño, más claro y cómodo en el celular, que también se usa con teclado y lector de pantalla.
- Al contarnos tu experiencia, ahora te preguntamos si encontraste lo que buscabas.
- Fichas más claras, con nombres limpios y aparte los otros asuntos con el mismo número.
- La búsqueda y las empresas cuentan casos, con el total exacto al filtrar.

### Sin publicar

- Menú Más del celular con Novedades y mejor espaciado. Las migas empiezan en "Inicio".
- En Mis casos el juzgado ya no sale en mayúsculas. Desplegables de la ficha más fáciles de tocar.
- La pregunta del equipo y la invitación a opinar cuentan como vistas cuando entran en pantalla, no al cargar la página.
- Límite de pedidos con los criterios del limitador de Abrimos, que registra los bloqueos con la IP recortada. Privacidad lo explica.

## 2026-11-15

- Puedes contarnos tu experiencia sin salir del sitio: en la búsqueda, las fichas, el panel del PDF o desde el pie.

## 2026-11-12

- Ahora puedes contarnos de forma anónima tu experiencia con el sitio para ayudarnos a mejorarlo.

## 2026-11-09

- Página de novedades, con lo que cambia en el sitio día por día.
- La invitación a platicar con nosotros ahora tiene botones claros, y también aparece en el panel del PDF.
- La pregunta sobre para qué usas el sitio también aparece en la ficha de cada expediente.

## 2026-11-05

- La pregunta sobre para qué usas el sitio también aparece en las fichas de empresa.

## 2026-11-04

- Una pregunta breve y opcional sobre para qué usas el buscador, con invitación a una entrevista.
- Arreglado: al responder la pregunta no pasaba nada.

## 2026-10-15

- Mis expedientes: guarda expedientes en tu navegador y ve su último aviso, sin crear cuenta.
- Ficha del expediente con el número listo para copiar, qué hacer con él y link a Todo Derecho Vecino.
- Secciones nuevas de desempeño de salas y juzgados y de tipos de juicio.
- Búsqueda más precisa: expediente en cualquier formato, nombre y número juntos, y "¿Quisiste decir…?".
- Resultados del aviso más reciente al más viejo, de 50 en 50, con resumen por año y tipo de juicio.

## 2026-10-14

- Nueva versión del sitio con todo el Boletín Judicial desde 2016: búsqueda, fichas de empresas y avisos por fecha.
