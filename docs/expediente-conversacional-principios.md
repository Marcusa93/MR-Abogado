# Expediente conversacional — principios de diseño

Acordados con el Dr. Marco Rossi el 29/11/2026. Son la base de todo lo que se construya sobre el chat del
expediente. Si una entrega choca con alguno, se discute el principio antes de escribir código.

## Qué se busca

Que el expediente se trabaje desde un solo lugar: una conversación al costado de la línea de actuaciones, donde
se pregunta, se dicta (texto o audio) y desde donde salen las tareas, la agenda, las recomendaciones y lo que el
sistema aprende del caso. Sin pantallas separadas para cargar, aprobar o consultar.

**Se chatea con el proceso judicial.** El foco es el trámite: qué se presentó y cuándo, qué se notificó, qué
plazo corre, qué hay que agendar, qué puntos llevar a la audiencia o a la apelación y para cuándo. Lo que dice o
quiere el cliente no es el eje de esta conversación (para eso están las consultas y la ficha del cliente).

Ejemplos del tipo de mensaje:
- "Presentamos la expresión de agravios hoy; agendá el control de la contestación."
- "Fijate si salió el oficio; si no, que se reitere."
- "En la audiencia del 15 tenemos en cuenta estos puntos para la apelación, que tiene que estar el 22."

## Principios

1. **La ficha procesal y las actuaciones son la verdad; el chat las alimenta.** El chat sirve para cargar
   información y para preguntar. El estado del proceso (etapa, último acto, plazos que corren, próximos
   vencimientos, pendientes del estudio) está siempre visible fuera del hilo, no enterrado en el scroll.

2. **Todo dato es trazable.** Cada dato de la ficha procesal guarda qué mensaje o actuación lo originó, quién
   lo cargó y cuándo. Fechas, montos y números de actuación extraídos de un audio se muestran resaltados para
   confirmar. Si lo dictado contradice lo que figura en SAE, el sistema lo marca; no pisa uno con otro.

3. **Los plazos los calcula el código, nunca el modelo.** El modelo interpreta qué acto se notificó y qué plazo
   corre. La regla (días, hábiles o corridos, base legal) sale de la tabla de reglas por código procesal, y la
   fecha la calcula `lib/utils/judicial-calendar.ts` con ferias e inhábiles. Ver "Códigos procesales" abajo.

4. **Se muestra siempre cuán frescos están los datos.** "Sin novedades" solo vale con una sincronización SAE
   reciente, y se dice cuándo fue. Ante la duda, un expediente se trata como activo. El sistema es conservador:
   "no veo nada pendiente; última verificación hace 2 horas", nunca "no hay que hacer nada".

5. **Estado vital explícito.** Activo con plazo corriendo / en espera (p. ej. a despacho) / dormido (sin
   movimiento, vigilando caducidad de instancia) / concluido (sentencia firme, acuerdo homologado, mediación
   cerrada; solo se informa lo que queda abierto: honorarios, ejecución, cobro).

6. **Actuar según el riesgo de la acción.**
   - Interna y reversible (tarea, nota, ficha, agenda, vínculo entre expedientes): se hace y se ofrece deshacer
     en la misma tarjeta del chat.
   - Sale del estudio (aviso al cliente, mail, escrito para presentar): borrador en el chat y espera un "dale".
   - Presentar o firmar: nunca.

7. **Aprendizaje en el mismo lugar.** Lo del proceso va directo a la ficha procesal. Lo que parece criterio del estudio
   ("este juzgado siempre pide X") el bot lo propone en el mismo hilo para guardarlo en los aprendizajes
   generales. Un toque, sin otra pantalla.

8. **El hilo es registro del trámite.** Compartido con el equipo del expediente (respeta `expediente_miembros`
   y RLS). No se borran mensajes, se corrigen: queda documentado qué se decidió y presentó, y cuándo.

9. **Secreto profesional y datos personales.** Solo proveedores de modelos sin retención de datos ni
   entrenamiento, con el enrutamiento de OpenRouter fijado para no caer en otros. Datos sensibles (salud,
   menores, familia) tratados conforme Ley 25.326. Contemplarlo en la carta de encargo.

10. **Cargar tiene que ser más rápido que no cargar.** El equipo trabaja desde la app: el chat del expediente
    con texto y audio tiene que ser más rápido que anotarlo por fuera. Telegram lo usa solo Marco; sus mensajes
    ("al expediente Pérez: …") caen en el mismo hilo del expediente.

11. **Independiente del modelo.** Lo que se invierte es en datos estructurados, herramientas con contrato,
    permisos y auditoría. Nada de trucos de prompt que dependan de las debilidades del modelo de turno. Toda
    llamada pasa por `_shared/llm-guard.ts`.

12. **Convivencia gradual con la interfaz actual.** La vista nueva (conversación + ficha + actuaciones) convive
    con las pestañas, se activa por usuario y las pestañas se retiran cuando nadie las extrañe. Nada de
    reescribir lo que funciona.

13. **Entregas chicas, uso real, ajuste.** Cada entrega se usa unos días en expedientes reales antes de la
    siguiente.

## Interfaz: el patrón de NotebookLM, más lo operativo

No se inventa una forma nueva de ver la información: se sigue un patrón que el mercado ya probó (NotebookLM) y
se le agrega lo que a ese patrón le falta, que es operar sobre el expediente. En escritorio son tres columnas:

| Fuentes (izquierda) | Conversación (centro) | Operativo (derecha) |
|---|---|---|
| Actuaciones SAE, notificaciones, documentos y escritos del expediente, en orden cronológico | El chat con el proceso, por texto o audio | Ficha procesal: etapa, último acto, plazos que corren |
| Cada una con su resumen corto; al tocarla se abre el PDF | Respuestas con citas numeradas: al tocar [3] se resalta la fuente a la izquierda | Próximos vencimientos y audiencias |
| Casillas para limitar la pregunta a ciertas actuaciones | Preguntas sugeridas según el estado del proceso | Tareas y seguimientos abiertos |
| Indica cuándo fue la última sincronización con SAE | Tarjetas de lo que hizo el bot, con deshacer | Escritos en curso y accesos para generar uno nuevo |

Qué se toma de NotebookLM: fuentes al costado, citas verificables, resumen por fuente, preguntas sugeridas,
"guardar esta respuesta" (acá va a la ficha procesal) y el resumen en audio del expediente para escuchar en el
auto antes de una audiencia.

Qué se agrega: las fuentes se actualizan solas con SAE, el chat ejecuta (tareas, agenda, escritos) y la columna
derecha muestra el estado operativo, que NotebookLM no tiene.

En el celular, las tres columnas pasan a tres pestañas (Fuentes, Chat, Operativo), con el chat como vista
principal.

## Escritos desde el chat

Los escritos se redactan en el sistema, no en Claude, ChatGPT ni otro. Para eso el sistema tiene que redactar
mejor que ir afuera, y tiene una ventaja que afuera no existe: conoce el expediente.

- El pedido nace en el chat: "armá la expresión de agravios con estos puntos". El borrador se abre al costado y
  el chat sigue sirviendo para corregirlo ("acortá el punto 2", "agregá la cita del fallo que usamos en Pérez").
- El borrador usa la ficha procesal, las actuaciones y sus PDF, los escritos anteriores del mismo expediente,
  los modelos del estudio, los aprendizajes y la jurisprudencia y normativa cargadas.
- Reutiliza lo que ya existe (`escrito-asistente`, `escritos-generate`, `escrito-refinar`, `escritos-revision`).
  Se mejora, no se reescribe.

## Retroalimentación

El sistema mejora con cada uso, sin que nadie tenga que ir a otra pantalla a enseñarle.

1. **Lo que se corrige enseña solo.** Ya existe `escrito-extraer-aprendizajes`: compara el borrador de la IA con
   la versión final del abogado y propone patrones. Hoy esas propuestas se revisan en otra pantalla. Pasan a
   aparecer en el chat del expediente, con un toque para aceptar o descartar.
2. **Corregir al bot en el momento.** "Eso está mal, el plazo es de 10 días": la corrección se aplica y, si es
   general, el bot propone guardarla como aprendizaje del estudio o como corrección de una regla de plazos.
3. **Buzón de mejoras del sistema.** Lo que no es un aprendizaje sino algo que el sistema no sabe hacer ("me
   gustaría que avise cuando…", "esto tardó mucho") se anota desde el mismo chat. Queda en una lista que se
   revisa con desarrollo y se convierte en las próximas entregas.
4. **Resumen semanal.** Qué aprendió el sistema, qué errores se le corrigieron, qué reglas de plazos siguen sin
   verificar y qué pidió el equipo.

## Códigos procesales

Cada expediente se rige por un código según fuero y jurisdicción. El sistema tiene que saber cuál aplica y
calcular con sus reglas, sin que nadie revise caso por caso.

### Estado actual (relevado el 29/11/2026)

- **Hay dos fuentes de reglas y no coinciden.**
  - `pages/calculadora-plazos.tsx` tiene los plazos fijos en el código, rotulados "CPCC Tucumán", con artículos
    (338, 254, 240…) que no coinciden con los de la tabla.
  - La tabla `plazos_procesales` (migración `20261004000001`) se cargó "con valores aproximados" para Ley 6176
    (civil) y Ley 7816 (laboral), con la nota "Marco debe revisar y corregir los artículos". La usa
    `procuracion-procesar`, no la calculadora.
  - Ejemplo de discrepancia: citación a audiencia, 7 días en la calculadora y 3 en la tabla.
- Solo hay reglas para civil y laboral. Faltan familia, previsional, fuero federal y Código Procesal Civil y
  Comercial de la Nación.
- Hay que confirmar la ley vigente de cada fuero en Tucumán (la tabla cita Ley 6176 para civil; verificar si fue
  reemplazada por un código nuevo y desde cuándo rige, incluida la aplicación a causas iniciadas antes).

### Cómo debería quedar

- **Una sola tabla de reglas**, usada por la calculadora, la procuración y el bot. Cada regla indica código
  (ley y jurisdicción), fuero, tipo de proceso, acto, días, hábiles o corridos, desde cuándo se cuenta, artículo
  y el texto del artículo vinculado a la normativa cargada en el sistema.
- **Cada expediente sabe qué código lo rige** (por fuero, jurisdicción y fecha de inicio, para el derecho
  transitorio).
- **Estado de verificación por regla.** Marco valida cada regla una sola vez contra el texto oficial. Una regla
  no verificada se puede usar, pero el sistema lo advierte en cada cálculo que la use.
- **Pruebas con casos reales.** Por cada código, un juego de casos con fecha de notificación y vencimiento
  correcto (incluyendo ferias y cargo de las primeras horas) que tiene que pasar antes de cada publicación.

El objetivo es que la revisión sea por regla, una vez, y no por expediente, cada vez.
