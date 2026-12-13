# Perfil de quien usa el sitio (noviembre de 2026)

18 de noviembre de 2026. Primera lectura de la pregunta de intención y del formulario de opinión, comparada con los supuestos de octubre y noviembre.

## Con qué datos

- **GA** (propiedad `560451546`), del 23 de octubre al 18 de noviembre: 842 personas, unas 1,100 sesiones.
- **Pregunta "¿Para qué estás buscando?"** (evento `intencion`), desde el 4 de noviembre: 48 respuestas. La vieron 327 personas y respondió una de cada siete.
- **Formulario de opinión** (Google Forms, dentro del sitio desde el 15 de noviembre): 1 respuesta real. La otra es la prueba del server.
- **El log del server no sirvió:** se pierde con cada deploy.

Con 48 respuestas, los porcentajes orientan pero no alcanzan para decidir entre opciones parecidas.

## Quién es

| Para qué busca | Respuestas | Desde ChatGPT | Desde el celular |
|---|---|---|---|
| Su propio juicio | 18 (39 %) | 15 | 14 |
| El juicio de alguien que conoce | 10 (22 %) | 9 | 7 |
| Una empresa o un inmueble | 8 (17 %) | 2 | 4 |
| Otra cosa | 6 (13 %) | 3 | 3 |
| Trabajo (abogacía, periodismo, investigación) | 4 (9 %) | 2 | 2 |

Dos respuestas llegaron sin valor y no están en la tabla.

- **Seis de cada diez buscan un juicio propio o cercano.** Es una persona con un problema concreto, no alguien que explora datos.
- **Esa persona llega desde ChatGPT y con el celular.** 24 de las 28 respuestas de juicio propio o cercano vienen de ChatGPT, y 21 desde el celular. En el total del sitio el escritorio y el celular están parejos (431 y 408 personas).
- **Busca por nombre.** A fines de octubre el 75 % de las búsquedas eran nombres y el 23 % números de expediente.
- **Verifica en el PDF oficial.** 136 personas abrieron el boletín, una de cada tres de las que buscan (360). Es la acción más frecuente después de buscar.
- **Quiere seguimiento, pero casi no usa Mis expedientes.** 7 personas guardaron un expediente y 6 volvieron a ver su lista. La única opinión recibida, de alguien con un juicio propio, valora "el seguimiento" y pide algo "más personalizado, sin leer todos los expedientes".
- **Quien busca empresas entra por la ficha de la empresa** y llega desde Google o directo. 5 de sus 8 respuestas se dieron en `/empresas`.
- **Todo Derecho Vecino casi no recibe clics.** Fueron 6 clics de 5 personas en todo el período: 5 desde el enlace normal y 1 con `utm_source=boletin-judicial`. El evento propio `ir_tdv`, que existe desde el 15 de noviembre, registró 1, desde una ficha de expediente.

## Cómo llega

| Origen (sesiones) | 23 oct al 4 nov | 5 al 11 nov | 12 al 18 nov |
|---|---|---|---|
| ChatGPT | 187 | 149 | 85 |
| Google | 161 | 156 | 5 |
| Directo | 101 | 133 | 70 |
| Bing | 10 | 24 | 5 |
| **Personas en total** | 395 | 362 | 115 |

- **Google traía gente a las fichas de empresa, no a las páginas con `noindex`.** De 322 sesiones desde Google, 231 entraron por `/empresas/<empresa>` (muchas empresas distintas, pocas visitas cada una) y 42 por `/juzgados/<órgano>`. Las páginas con `noindex` o bloqueadas en `robots.txt` (búsqueda, expedientes, personas, días) trajeron 13 entradas, todas a `/buscar`. El `noindex` no le quitó tráfico al sitio.
- **Google tuvo una sola semana fuerte y se cortó de golpe.** Por día: 46, 49, 74 y 58 sesiones del 3 al 6 de noviembre, y después 12, 2 y 2. Solo cayó Google: ChatGPT, directo y Bing siguieron igual, así que no fue una caída del sitio. Las fichas siguen respondiendo y el dominio no cambió. La causa no está verificada. Una hipótesis es que Google probó las fichas nuevas de empresa y las dejó de mostrar. No hay acceso a Search Console de `bandatos.org` para confirmarlo.
- **El sitio estuvo caído desde la tarde del 17 hasta el 18 de noviembre a las 15:55 UTC** (502 en todas las páginas: el proxy de Coolify perdió la conexión con Docker). Explica parte de la baja de la última semana.
- **El tráfico total bajó a un tercio** en la última semana, y ChatGPT a la mitad, sin contar el día caído.

## Supuestos contra datos

| Supuesto (dónde) | Qué muestran los datos | Estado |
|---|---|---|
| El público es gente sin conocimiento jurídico que no tiene el número de expediente (propuesta de octubre) | 61 % juicio propio o cercano, 75 % de búsquedas por nombre | Confirmado |
| Los abogados no son el público, ya los cubre Búho Legal (abogado consultado, octubre) | 9 % por trabajo | Confirmado |
| Quien llega de ChatGPT busca su propio juicio y quien llega de Google busca empresas (plan de medición) | 24 de 28 juicios propios o cercanos vienen de ChatGPT. Las empresas vienen más de Google y directo (6 de 8) | Confirmado, con pocas respuestas |
| Google como canal que crece (plan de medición, 4 de noviembre) | Un pico de una semana en las fichas de empresa y después casi nada | Contradicho, causa sin verificar |
| Sacar del buscador las páginas que nombran personas no cuesta tráfico (robots.txt y `noindex`, 23 de octubre) | Esas páginas trajeron 13 de 322 entradas desde Google | Confirmado |
| Seguir expedientes guardados y alertas por correo es lo que más capta (propuesta de octubre, fases 3 y 5) | La necesidad aparece en la opinión, pero solo 7 personas guardaron un expediente | Necesidad confirmada, la función no se descubre |
| Interés en el desempeño judicial y las estadísticas (historia para el ITAM) | `/tipos` tuvo 32 personas en todo el período. Nadie respondió con algo parecido | Sin evidencia de uso |
| Instituciones que siguen muchos expedientes (app de 2013) | 4 respuestas "por trabajo", ninguna identificada | Sin evidencia |
| Todo Derecho Vecino como salida para quien encuentra su juicio (propuesta de octubre, 1.4) | 6 clics en casi un mes | No funciona así como está |
| La gente quiere contar su experiencia si se lo pedimos (fase 2) | La pregunta, sí. El formulario, casi nadie: 2 clics a Google Forms sin envíos y, dentro del sitio, 3 que empezaron y 1 que envió | Contradicho para el formulario |

## Qué cambia

1. **Pensar el sitio para quien llega de ChatGPT, con el celular y por su propio juicio.** Es el caso principal, no uno más.
2. **El seguimiento es la necesidad, no la sección.** Ofrecer guardar el expediente donde ya está la intención (al abrir el PDF y en cada resultado), como propone la fase 3, y medirlo.
3. **Investigar la caída del tráfico** antes de sumar funciones. Para Google hace falta verificar `bandatos.org` en Search Console. Mientras tanto conviene agregar `<link rel="canonical">` y sacar el dominio interno de Coolify, que sirve el sitio entero duplicado. También hay que ver por qué ChatGPT manda la mitad que antes.
4. **Monitorear que el sitio responda.** Estuvo un día caído y nadie se enteró: la corrida diaria verifica la base, no el sitio público.
5. **Las estadísticas y el desempeño judicial no traen usuarios por ahora.** Sirven para la historia institucional, no para captar.
6. **Todo Derecho Vecino necesita otro lugar o mensaje.** Hoy es un enlace en la ficha del expediente y de la empresa, en la portada y en Mis expedientes, y su alcance (conflictos vecinales) no coincide con la mayoría de los juicios que se buscan.
7. **Para saber más hay que conversar.** La pregunta funciona y el formulario no: buscar entrevistas por otra vía, con Todo Derecho Vecino o el ITAM.

## Pendiente para la próxima lectura

- ~~`opinion_enviada` no aparece en GA~~: aparece desde el 19 de noviembre (ver lectura del 21).
- Guardar el log del server fuera del contenedor para que sobreviva a los deploys, y así contar cuántas veces ChatGPT lee el sitio.
- Repetir con al menos 100 respuestas, la meta del plan de medición.

## Lectura del 21 de noviembre

Del 19 al 21 de noviembre (el 21 recién empezaba), con la misma propiedad de GA y el formulario.

| Día | Personas | Nuevas | Sesiones |
|---|---|---|---|
| 12 al 17 (promedio) | 20 | 17 | 28 |
| 18 | 46 | 44 | 53 |
| 19 | 43 | 38 | 50 |
| 20 | 64 | 58 | 82 |

- **El tráfico se recuperó después de la caída del 17 y 18.** El 20 fue el mejor día desde el 11, aunque fue también el día en que el sitio se reinició varias veces por falta de memoria. Del 19 al 21 llegaron 107 personas, 97 nuevas.
- **Directo y ChatGPT siguen trayendo casi todo:** 69 y 54 sesiones. Google, 5. Celular y escritorio parejos (52 y 51 personas).
- **La pregunta de intención bajó a 1 de cada 10:** se mostró a 71 personas y respondieron 7 (4 juicio propio, 2 otra cosa, 1 trabajo). Antes era 1 de cada 7. Suman unas 55 desde el 4 de noviembre.
- **Dos opiniones nuevas, las dos desde la pregunta y llegadas de ChatGPT.** Una, por trabajo, deja solo un número de expediente civil en "qué falta": parece que no lo encontró. Otra, de un juicio propio, responde "Nada" y "Todo". Son 3 opiniones reales en total.
- **`opinion_enviada` ya aparece en GA** (2 envíos). El pendiente de la lectura anterior queda resuelto.
- **Otras acciones:** 19 personas abrieron el PDF, 3 guardaron un expediente y 2 pidieron alerta por correo. "Ver texto" (12 personas) dejó de existir el 20 con el arreglo de memoria.

Detalle de los problemas de búsqueda que mostró una de estas opiniones en `docs/problemas-busqueda-2026-11.md`.

## Lectura del 2 de diciembre

Del 21 de noviembre al 2 de diciembre. GA se consultó con la cuenta de servicio de `sociedad-dashboard` (el MCP pedía volver a autenticar) y las opiniones salen de la hoja del formulario.

### Personas por semana

| Semana (domingo a sábado) | Personas | Nuevas | Sesiones |
|---|---|---|---|
| 23 y 24 oct (empieza la medición) | 18 | 18 | 25 |
| 25 al 31 oct | 155 | 154 | 187 |
| 1 al 7 nov | 454 | 449 | 529 |
| 8 al 14 nov | 209 | 187 | 288 |
| 15 al 21 nov (caído el 17 y 18) | 208 | 190 | 278 |
| 22 al 28 nov | 379 | 356 | 550 |
| 29 nov al 2 dic (4 días) | 302 | 262 | 468 |

Una persona que vuelve en dos semanas cuenta en las dos, así que las semanas no se suman.

- **Los mejores días desde que hay datos:** 108, 121 y 97 personas del 30 de noviembre al 2 de diciembre. El pico anterior fue de 86 el 3 de noviembre.
- **Del 21 de noviembre al 2 de diciembre:** 656 personas (629 nuevas) y 1,035 sesiones.

| Origen (sesiones) | 21 nov al 2 dic |
|---|---|
| Directo | 460 |
| ChatGPT | 456 |
| Bing | 78 |
| Google | 15 |

- **Directo pasó a ChatGPT en la última semana** (184 contra 159 sesiones en 4 días). Bing crece: 3, 27 y 48 sesiones en tres semanas. Google sigue casi en cero.
- **Celular y escritorio empatados en personas** (328 y 328). El escritorio tiene más sesiones (615 contra 419).
- **Entradas:** portada 343, `/buscar` 201 y muchas fichas de expediente con pocas visitas cada una, probablemente enlaces que da ChatGPT.

### Pregunta de intención

En el período respondieron 39 de las 470 personas que la vieron, 1 de cada 12. Sigue bajando (1 de cada 7 y después 1 de cada 10). La franja se mostró 2,402 veces, unas 5 por persona, porque vuelve en cada página hasta que se responde o se cierra. Puede explicar la baja.

Desde el 4 de noviembre hay 97 respuestas, casi la meta de 100. Sin las 2 que llegaron sin valor:

| Para qué busca | Respuestas |
|---|---|
| Su propio juicio | 40 (42 %) |
| El juicio de alguien que conoce | 21 (22 %) |
| Otra cosa | 13 (14 %) |
| Una empresa o un inmueble | 11 (12 %) |
| Trabajo | 10 (11 %) |

El perfil de la primera lectura se sostiene con el doble de respuestas: el 64 % busca un juicio propio o cercano. En el período fueron 28 de 39, 17 de ellas desde ChatGPT.

### Qué hace

- **Busca:** 346 personas, 1,530 búsquedas.
- **Abre el PDF:** 171 personas (26 %).
- **Guarda expedientes:** 25 personas en 12 días, contra 7 en todo el primer mes. 5 volvieron a ver su lista.
- **Pide alerta por correo:** 14 personas.
- **Abre el texto de un movimiento** (`ver_texto_aviso`, en la ficha): 128 personas, con un pico de 105 eventos el 1 de diciembre sin explicar.
- **Sale a los sitios del Poder Judicial:** 68 personas al gestor documental, 45 a `poderjudicialcdmx.gob.mx` y 13 a SIVEPJ.
- **Todo Derecho Vecino:** 4 personas en el período, todas desde una ficha de expediente y llegadas de ChatGPT. Desde el 23 de octubre son 9 personas y 10 clics, menos del 1 % de quienes llegaron.
- El evento `accion` (893) no se puede desglosar: su parámetro `accion` no está registrado como dimensión personalizada en GA.

### Opiniones

Hay 6 opiniones reales desde el 15 de noviembre, más la prueba del server. Ninguna dejó nombre ni contacto. 40 personas empezaron el formulario y 14 lo rechazaron.

| Fecha | Para qué busca | Qué le sirvió | Qué le faltó |
|---|---|---|---|
| 16 nov | Juicio propio | "si el seguimiento" | Más personalizado, sin leer todos los expedientes |
| 19 nov | Trabajo | (vacío) | Solo un número de expediente: no lo encontró |
| 20 nov | Juicio propio | "Nada" | "Todo" |
| 22 nov | Otra cosa | "Si" | "Nada" |
| 27 nov | Juicio de alguien que conoce | "Mucho" | (vacío) |
| 2 dic | Juicio de alguien que conoce | "SI" | Que no combine nombres de personas distintas en un resultado |

- **Cuatro opiniones son positivas o neutras, una es negativa total y otra es una búsqueda que falló.**
- **Los dos pedidos concretos son el seguimiento y la precisión al buscar por nombre.** Los problemas de búsqueda del 19 de noviembre y del 2 de diciembre están en `docs/problemas-busqueda-2026-11.md`, secciones 1 a 4.
- **El formulario sigue dando poco:** se envía 1 de cada 20 que lo empiezan, y la mitad de los textos son de una palabra.

### Pendiente

- Registrar en GA el parámetro `accion` como dimensión personalizada.
- Mostrar la pregunta de intención una sola vez por navegador, aunque no se responda.
- Volver a autenticar el MCP de GA, o seguir con la cuenta de servicio.

## Lectura del 13 de diciembre

Del 3 al 12 de diciembre. GA con la cuenta de servicio de `sociedad-dashboard`. El sitio público sigue con el diseño anterior: el rediseño está solo en la rama `rediseno-2026-11`.

### Personas por semana, solo México

El total incluye tráfico que no es de personas buscando su juicio: del 22 de noviembre al 12 de diciembre hubo 92 personas desde China con 85 sesiones y 1 sola con interacción (bots), y 255 desde Estados Unidos. Por eso se separa México.

| Semana (domingo a sábado) | Todas | México | México celular | México escritorio |
|---|---|---|---|---|
| 22 al 28 nov | 379 | 305 | 191 | 114 |
| 29 nov al 5 dic | 547 | 422 | 205 | 217 |
| 6 al 12 dic | 669 | 466 | 221 | 244 |

- Desde el 23 de octubre: 2,394 personas en total y 1,858 desde México.
- La semana del 6 al 12 es la mejor también contando solo México. El récord anterior era 454 del 1 al 7 de noviembre, con todo el tráfico.
- El salto del escritorio en el total viene sobre todo de fuera de México. En México celular y escritorio siguen parejos.

### Origen (3 al 12 dic, 1,474 sesiones)

Directo 880 (60 %), ChatGPT 456 (31 %), Bing 67, Google 34. ChatGPT se mantiene en su nivel y lo que crece es directo.

- Parte de lo directo son personas que vuelven a la página del día (`/fecha/<fecha>`): unas 25 personas que regresan, de Zapopan y de la Ciudad de México, entran directo al boletín del día. Es un uso que el rediseño manda al menú "Más".

### Pregunta de intención

50 respuestas de 634 personas que la vieron (1 de cada 13). La franja aparece en cada página hasta que se responde o se cierra: se mostró 3,113 veces. Desde el 4 de noviembre hay unas 150 respuestas, por encima de la meta de 100.

| Para qué busca | Desde el 4 nov | 3 al 12 dic |
|---|---|---|
| Su propio juicio | 70 (47 %) | 29 |
| El juicio de alguien que conoce | 32 (22 %) | 9 |
| Una empresa o un inmueble | 17 (11 %) | 6 |
| Trabajo | 16 (11 %) | 6 |
| Otra cosa | 13 (9 %) | 0 |

### Acciones

360 personas buscaron (2,210 búsquedas), 182 abrieron el PDF, 20 guardaron un expediente, 15 pidieron alerta. Todo Derecho Vecino suma 15 personas desde octubre.

### Opiniones

Ninguna nueva desde el 2 de diciembre. GA registra 41 personas con `opinion_empezada` del 3 al 12 y ningún envío, sin ningún `opinion_error`.

`opinion_empezada` no quiere decir que la persona empezó a escribir. Al responder la pregunta de intención el cursor pasa solo al formulario, y ese foco dispara el evento. Cuenta a casi todos los que responden la pregunta (47 de 50 en el período). El dato real es que nadie llenó el formulario.

No es una falla del envío: el 13 de diciembre los IDs de `server/config/opinion.json` coincidían con los del formulario de Google y el formulario aceptaba respuestas.

### Búsqueda

Tiempo hasta el primer byte el 13 de diciembre: «garcia martinez juan» 3,7 s, «hernandez lopez maria» 5,8 s, «rodriguez perez» 3,2 s. El 18 de noviembre eran 15,3 s, 21,7 s y 5,7 s. Una muestra de tres, no una medición.
