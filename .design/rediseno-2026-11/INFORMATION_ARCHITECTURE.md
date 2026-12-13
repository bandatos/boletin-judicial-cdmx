# Arquitectura de la información: Boletín Judicial CDMX

19 de noviembre de 2026. Esta propuesta parte de `docs/rediseno-2026-11.md` (el brief) y de la rama `rediseno-2026-11`. El foco es el vocabulario: hoy el sitio usa "aviso", "acuerdo", "publicación" y "movimiento" para cosas que la persona no distingue.

## El problema

Hoy la interfaz tiene cuatro palabras para lo que pasa en un juicio. Conteo en plantillas, `behavior.js` y `resumenes.js`:

| Palabra | Veces | Qué nombra hoy |
|---|---|---|
| aviso | 275 | Cada línea del boletín sobre un expediente ("63 avisos") |
| acuerdo | 31 | Lo que dictó el juzgado ("3 acuerdos"), dentro de una línea |
| publicación | 15 | Fecha o demora de publicación, "publicada el…" |
| movimiento | 20 | "Último movimiento" (rediseño), "sin movimiento desde" (resúmenes) |

Hay dos problemas más:

- **"Aviso" choca con el boletín.** En el boletín, "AVISOS" es una sección de comunicados institucionales (índice, p. 5). Las líneas de los juicios están bajo "ACUERDOS DEL [fecha]".
- **El modelo no le sirve a la persona.** Quien busca su juicio no piensa en líneas del boletín ni en acuerdos. Piensa en "¿se movió mi caso?, ¿cuándo?, ¿qué pasó?".

## Modelo de objetos simplificado

```
Juicio (expediente)                              → la ficha
  └─ Movimiento: una fecha en que salió en el boletín → la línea de tiempo
        ├─ qué pasó: etiqueta (Admisión, Prevención, Sentencia, Audiencia…)
        │    o "N acuerdos" si el juzgado no dijo más
        └─ comprobante: la página del PDF oficial
Persona / Empresa                                → reúne juicios
Juzgado / Sala                                   → reúne juicios y sus cifras
```

Solo hay un objeto con fecha, el **movimiento**. "Acuerdo" deja de ser un objeto: pasa a ser una de las etiquetas posibles del movimiento ("2 acuerdos"). "Publicación" deja de ser un objeto: es el comprobante ("ver en el boletín oficial").

## Convención de nombres

| Concepto | Etiqueta en la interfaz | Notas |
|---|---|---|
| Una línea del boletín sobre un expediente, en una fecha | **movimiento** | Ya se usa en "Último movimiento" y en los resúmenes ("sin movimiento desde"). Es la palabra de quien sigue un caso. Reemplaza a "aviso". |
| Lo que dictó el juzgado | **acuerdo** | Solo dentro de un movimiento: "2 acuerdos". No se cuenta aparte ni aparece en títulos. |
| El PDF oficial | **boletín oficial** | Siempre como verbo de comprobación: "Ver en el boletín oficial (p. 214)". Nunca "publicación" como sustantivo contable. |
| Fecha de un movimiento | la fecha del boletín | Sin "publicado el". Es "3 nov. 2026". La nota de método explica que el acuerdo es del día hábil anterior. |
| El juicio | **juicio** en textos y **expediente** junto al número | "Este juicio…", "Exp. 184/2025". "Toca" solo en salas, junto al número. |
| Lo guardado | **Mis casos** | La única vez que se usa "caso". El botón dice "Guardar". |
| Persona o empresa con sus juicios | **perfil** | "Reportar este perfil". |
| Juzgado o sala | **juzgado** o **sala** | "Órgano" solo en el código. |
| Sentencia | **sentencia** | Etiqueta del movimiento. "Sentencia definitiva" solo en la leyenda. |

Regla: si una cifra cuenta líneas del boletín, dice "movimientos". Si no se puede decir sin explicación, no se muestra.

## Contenido por pantalla, con el vocabulario nuevo

### Ficha del juicio
1. "Exp. 184/2025 · Juzgado Octavo de lo Civil": el número, que es lo que la persona anota.
2. Partes.
3. **Último movimiento**: fecha, qué pasó y "Ver en el boletín oficial". Responde "¿se movió?".
4. Guardar en Mis casos.
5. Resumen ("En un año y medio el boletín publicó 4 avisos" pasa a "…tuvo 4 movimientos").
6. **Qué pasó**: "4 movimientos, del 10 mar. 2025 al 3 nov. 2026". Es la línea de tiempo.
7. Qué puedes hacer ahora, la pregunta del equipo y "Ver más".

### Resultados de búsqueda
- Tarjeta: partes, juzgado · tipo · Exp., "Último movimiento: 3 nov. 2026 · Prevención".
- Conteo: "12 juicios". Hoy dice "12 expedientes (84 avisos)", y el segundo número sale.
- "23 avisos encontrados" se elimina de la tarjeta. Es una cifra técnica del motor de búsqueda.

### Perfil de persona o empresa
- Las cifras dicen "juicios", "como quien demanda" y "como parte demandada".
- La tarjeta "Avisos" de la grilla de cifras sale.
- El gráfico pasa a "Movimientos por año".

### Juzgados, salas y tipos de juicio
- "Avisos" en tablas y gráficos pasa a "Movimientos".
- "Del primer aviso a la sentencia" pasa a **"Del primer movimiento a la sentencia"**, con la nota unificada.

### Fuentes (glosario)
Tres entradas en lugar de las actuales:
- **Movimiento**: cada vez que un juicio aparece en la lista de acuerdos del boletín. Puede informar uno o varios acuerdos, una audiencia o una sentencia.
- **Acuerdo**: lo que decide el juzgado. El boletín informa que lo hubo, no lo que dice.
- **Boletín Judicial**: la publicación oficial, cada día hábil.

## Flujos afectados

### "¿Se movió mi caso?" (el caso que manda)
1. Entra a Mis casos o busca su nombre.
2. Ve "Último movimiento: 3 nov. 2026 · Prevención" en la tarjeta.
   - Si es nuevo, ve la marca "Nuevo movimiento" (hoy dice "Nuevo aviso").
3. Abre la ficha y ve el mismo dato arriba, con "Ver en el boletín oficial".

### Verificar en la fuente
1. Desde un movimiento, toca "Ver en el boletín oficial (p. 214)".
2. Vuelve y ve la barra "Abriste el boletín del 3 de noviembre…".

## Reuso de componentes

| Componente | Usado en | Cambio de vocabulario |
|---|---|---|
| `expedienteItem` (tarjeta) | búsqueda, perfiles, juzgado, Mis casos (JS) | "N avisos encontrados" sale. "Último movimiento" queda. |
| `lineaTiempo` | ficha, `/expediente/:id/avisos` | Título "Qué pasó: N movimientos". |
| `graficoAnios` | portada, perfiles, juzgados, tipos | aria-label y títulos: "movimientos". |
| `notaMetodo` y `notaDuracion` | desempeño y tipos | "primer movimiento". |
| `resumenes.js` | ficha, perfiles | "avisos" pasa a "movimientos". |

## Crecimiento

No cambia. Los movimientos crecen cada día hábil. La ficha muestra la línea completa (paginarla si pasa de 200) y las listas paginan de a 20 (búsqueda) o de a 50 (perfiles).

## URLs

No se cambian URLs por esto: `/expediente/:id/avisos` queda, porque es interna (la pide el JS). Los nombres de columnas y tablas de la base (`entradas`, `avisos`) tampoco cambian. Es un cambio de interfaz.

## Decisiones para confirmar

1. **"Movimiento" en lugar de "aviso".** Recomendado. Conviene preguntarle al abogado que da feedback si "movimiento" les suena natural. Creo que sí ("ya hubo movimiento en el expediente"), sin verificar.
2. **Sacar el conteo de avisos de búsqueda y perfiles.** Recomendado: no ayuda a reconocer el juicio propio.
3. **Mantener "acuerdo" solo como etiqueta.** Recomendado.
