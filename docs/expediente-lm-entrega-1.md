# Expediente LM — plan de la primera entrega

Base: `docs/expediente-conversacional-principios.md`. Relevamiento hecho el 29/11/2026.

## Diagnóstico

**Hoy, al abrir un expediente hay entre 50 y 55 elementos clickeables a la vista.**

- Cabecera: 10 acciones (estrella, etiqueta de parte, Seguimiento, WhatsApp, Notificar, Tarea, Estado, Editar,
  menú "…").
- 5 pestañas que esconden 14 sub-pestañas (15 para Dirección). Solo "Actuaciones" tiene 27 botones.
- El Resumen ya suma entre 15 y 20 acciones.
- Alrededor: barra lateral con hasta 22 secciones, 7 controles en el encabezado, la burbuja de Bogabot, el tour de
  bienvenida (13 pasos, se abre solo) y el aviso de instalar la app.

**Bogabot no sirve como base del chat del expediente.**

- Busca el expediente por nombre antes de cada pregunta. Si hay varios que coinciden, repregunta.
- Encadena hasta 6 vueltas al modelo y no muestra nada hasta terminar.
- Sus instrucciones piden "respuestas breves", con un tope de 2048 tokens.
- No da citas a las actuaciones.
- El historial queda solo en el navegador.
- No pasa por `llm-guard`, así que no hay registro de uso ni de costo.

**Pequeños defectos encontrados de paso.**

- `CrearSeguimientoDialog` está montado en el expediente pero nada lo abre.
- Un paso del tour apunta a un elemento que ya no existe.
- `auto_tarea_id` se escribe en `sae_movements` pero falta en `database.types.ts`.

## Qué es Expediente LM

Es una vista nueva del expediente: una sola pantalla y tres columnas, sin pestañas.

| Fuentes | Conversación | Operativo |
|---|---|---|
| Actuaciones SAE (`sae_movements`, con `ai_summary`), notificaciones, escritos y documentos, en orden cronológico | El chat con el proceso | Ficha procesal (`expediente_fichas`), etapa y último acto |
| Al tocar una se abre el PDF (`sae-document`) | Respuestas con citas [n] que resaltan la fuente | Próximos vencimientos y audiencias |
| Casillas para acotar la pregunta | 3 o 4 preguntas sugeridas según el estado | Tareas y seguimientos abiertos |
| Última sincronización SAE, siempre visible | Tarjetas de lo que hizo el bot, con deshacer | Escritos en curso |

**Cabecera mínima:** carátula, número, estado vital y un solo menú "…". Todo lo demás (Editar, Estado, PDF,
Notificar, Nueva audiencia) va dentro de ese menú o se pide desde el chat.

**Dentro de Expediente LM se ocultan** el tour, la burbuja de Bogabot y el aviso de instalar la app. La barra
lateral queda plegada por defecto.

**En el celular:** tres pestañas (Fuentes, Chat, Operativo). Se abre en el chat.

**Convivencia:** un interruptor "Expediente LM / Vista clásica" por usuario, guardado en el perfil. La vista
clásica no se toca.

## Motor nuevo: function `expediente-lm`

- **Contexto precargado.** Al abrir la conversación, el motor arma un bloque fijo con:
  - la ficha procesal;
  - las actuaciones, con fecha, título, `ai_summary` y plazos de `ai_extracted`;
  - las notificaciones;
  - las tareas, audiencias y escritos.

  Cada ítem lleva un identificador citable. El bloque se cachea, así que las preguntas siguientes salen más
  baratas y más rápidas.
- **Herramientas mínimas.**
  - Leer el texto completo o el PDF de una actuación.
  - Crear y completar tareas y seguimientos.
  - Anotar en la ficha procesal.
  - Agendar.

  No hay búsqueda de expediente: el expediente ya es el contexto. Se reutilizan los handlers de
  `_shared/bogabot-tools.ts` que sirvan, filtrados al expediente.
- **La respuesta se escribe a medida que se genera.** La extensión depende de la pregunta, con un tope alto.
  Toda afirmación sobre el proceso lleva su cita. Si un dato no figura, la respuesta es "no consta".
- **Acciones.** Las internas se ejecutan y devuelven una tarjeta con deshacer. Las externas (aviso al cliente)
  quedan como borrador para confirmar. Presentar y firmar no están disponibles.
- **Obligatorio:** `llm-guard`, `corsHeaders(req)`, el patrón `json(req, …)`, la visibilidad por
  `expediente_miembros`, `audit_log` en cada acción y un proveedor sin retención de datos.

## Datos nuevos (migración con timestamp)

- `expediente_lm_mensajes`: id, expediente_id, autor (profile_id o "bot"), contenido, citas (jsonb), acciones
  (jsonb, con estado y forma de deshacer), created_at, corregido_por. Sin DELETE. RLS por miembros del
  expediente.
- `profiles.vista_expediente` ('lm' | 'clasica').
- La ficha procesal reutiliza `expediente_fichas`. Cada cambio que hace el bot registra el mensaje de origen.

## Fuera de la primera entrega

- Cálculo de vencimientos desde el chat. Va en la segunda entrega, con la tabla de plazos ya unificada.
- Audio.
- Redacción de escritos desde el chat.
- Vínculos entre expedientes.
- Mensajes proactivos.
- Entrada desde Telegram.
- La simplificación del resto del sistema (barra lateral, inicio): es un trabajo aparte, después de validar
  Expediente LM.

## Cómo sabemos que funciona

Sobre 5 expedientes reales que elija Marco (uno activo con plazo, uno en espera, uno concluido, uno con muchas
actuaciones y uno nuevo):

- Responde "¿cuál fue la última actuación y la última notificación?" sin pasos intermedios y en pocos segundos
  hasta la primera palabra.
- Todas las afirmaciones llevan cita, y al tocar cada cita se abre la fuente correcta.
- "Agendá controlar la contestación para el viernes" crea la tarea, y deshacer la elimina.
- No afirma nada que no esté en las fuentes.
- Se registra en `llm_call_log`.
- `npm run build` pasa, y la Action de Cloudflare queda en verde después del push.

## Pasos

1. Migración y tipos (`expediente_lm_mensajes`, `vista_expediente`, `auto_tarea_id`).
2. Function `expediente-lm`: contexto, citas, herramientas mínimas, respuesta progresiva y llm-guard.
3. Página `ExpedienteLmView`: tres columnas, versión celular e interruptor de vista.
4. Columna de fuentes con visor de PDF y resaltado por cita.
5. Columna operativa con datos de los hooks existentes.
6. Prueba sobre los 5 expedientes y ajuste con Marco.

## Estado (29/11/2026)

Construido:
- Migración `20261129153050_expediente_lm` aplicada en producción y registrada.
- Function `expediente-lm` publicada.
- Frontend en `components/expediente-lm/`, `hooks/use-expediente-lm.ts` y `lib/expediente-lm/`, con la vista inmersiva en `dashboard-layout`. Compila, pero todavía no está publicado.

Medido contra producción. Tiempos del lado del servidor, en un expediente de 225 actuaciones y en otro de 499:
- Preparación del contexto: 0,8 a 1,6 s.
- Primera palabra: 2,5 a 3,6 s. Antes de ajustar el razonamiento y paralelizar la preparación eran 15 a 17 s.
- Respuesta completa: 5 a 8 s.
- Costo: US$ 0,04 a 0,09 por pregunta.

Probado:
- Respuestas con citas.
- "No consta" cuando el dato no figura.
- Fecha relativa ("el viernes") convertida bien.
- Crear tarea y deshacer: la tarea queda CANCELADA, con alta y deshacer en `audit_log` y la llamada en `llm_call_log`.

Configuración opcional (secrets de la function):
- `EXPEDIENTE_LM_MODEL`: por defecto `MODELO.equilibrado`.
- `EXPEDIENTE_LM_RAZONAMIENTO`: `off`, `low`, `medium` o `high`; por defecto `low`.
- `EXPEDIENTE_LM_ZDR`: por defecto `true`.

Pendiente:
- Revisar la pantalla con sesión iniciada en el servidor local o después de publicar.
- Prueba sobre los 5 expedientes elegidos por Marco.

Encontrado de paso: `_shared/bogabot-tools.ts` consulta columnas de `audiencias` que no existen (`tipo`, `organismo`, `observaciones`, `motivo`).

## Lectura de PDF adjuntos (29/11/2026)

Al relevar la base había 1.035 actuaciones con PDF adjunto (en general, escritos de las partes). De esas, 953 no tenían texto y solo 27 tenían resumen hecho por la IA. Ahora:

- **Una sola vez por archivo.**
  - Se baja con `sae-document` (mismas credenciales y caché que el visor).
  - Se extrae el texto con `unpdf`.
  - Si es un escaneo, la IA lo transcribe en tramos de 4 páginas en paralelo (hasta 24 páginas).
  - El texto queda en `sae_documento_textos`, con `metodo` = texto u ocr.
  - Con ese texto, Haiku resume la actuación en `ai_summary` / `ai_extracted` y se marca `sae_movements.docs_leidos_at`.
  - No crea tareas automáticas.
- **Al abrir Expediente LM** se leen solos los 6 PDF más recientes. El resto, con "Leer los N restantes" en Fuentes.
- **En el chat:** el contexto usa el resumen guardado. `leer_actuacion` devuelve el texto guardado y, si el PDF no se leyó todavía, lo lee en ese momento.

Medido:
- Un PDF con texto: unos 17 s, entre la bajada del SAE y el resumen.
- Un recurso escaneado de 14 páginas: 58 s, con transcripción completa (30.000 caracteres).
- Costo estimado: US$ 0,01 a 0,02 por PDF con texto y unos US$ 0,06 por un escaneo de 14 páginas. Se paga una sola vez.

## Foco de fuentes (29/11/2026)

Como en NotebookLM, cada fuente de la columna Fuentes (actuación, notificación, escrito, documento)
tiene su casilla. La elección se guarda por expediente en el dispositivo (`localStorage`
`lm-foco:<id>`), como diferencia: `{ modo: 'todas', ids }` = todas menos esas (lo nuevo del SAE
entra solo); `{ modo: 'solo', ids }` = solo esas. Lógica en `frontend/src/lib/expediente-lm/foco.ts`.

El motor recibe `foco` en la acción `enviar`:
- Sin foco: expediente entero con resúmenes (igual que antes).
- Con foco: solo las tildadas. Si son hasta 40 actuaciones, van con el texto completo (cuerpo + PDF
  leídos, hasta 60.000 caracteres por fuente y 200.000 en total); si son hasta 5 escritos del estudio,
  con su texto. `leer_actuacion` rechaza las que quedaron afuera. Las referencias (A12…) no cambian.

Prueba en producción (GONZALEZ NOEL, 2 de 233 fuentes): respondió los agravios sobre daño punitivo y
costas, que antes no alcanzaba a leer; 25.272 tokens de entrada, USD 0,08, 15 s.

## Modelos y costo (29/11/2026)

Por decisión de Marco, sin prueba comparativa previa, Expediente LM usa **Claude Haiku 5.5**
(`MODELO.liviano`, OpenRouter `anthropic/claude-haiku-5.5`) para todo:
- Conversación: antes Sonnet 5.5 (USD 2 / 10 por millón de tokens). Haiku 5.5 cuesta USD 0,10 / 0,50:
  unas 20 veces menos. Se puede volver con el secreto `EXPEDIENTE_LM_MODEL=anthropic/claude-sonnet-5.5`.
- Lectura de PDF (resumen y OCR de escaneados): antes Haiku 4.5 (USD 1 / 5), diez veces más caro.
  Razonamiento en `low` y sin `temperature` (los modelos 5.x no aceptan valores distintos del default).

Medido con Sonnet 5.5 (8 preguntas): USD 0,07 de promedio, 0,02 con caché, 0,14 la más cara.
Si la calidad de alguna respuesta no alcanza, el primer paso es volver la conversación a Sonnet 5.5.

## Audiencias grabadas y comparación de modelos (29/11/2026)

**Audio y video de audiencias.** Los adjuntos webm/mp4/mp3… de las actuaciones se transcriben con el
mecanismo que ya existía (`sae-transcribe-audio`: compresión en el VPS con ffmpeg y Whisper
large-v3-turbo en Groq, unos USD 0,04 la hora de audio; OpenAI Whisper de respaldo). Es asíncrono:
`leer_pdfs` dispara la transcripción, devuelve `transcribiendo` y la próxima pasada copia el texto a
`sae_documento_textos` (`metodo = 'audio'`) y resume la actuación. Se reusan las transcripciones ya
hechas en `audiencia_transcripts`; hasta 3 intentos. Requiere que quien lo pide tenga credenciales SAE.
Prueba: audiencia del 18/06/2026 de GONZALEZ NOEL, 3 videos (85 min), transcriptos en menos de un
minuto. Whisper confunde nombres propios ("Velo" por "Belo").

**Comparación en OpenRouter (solo endpoints sin retención de datos), costo de una pregunta típica
(40.000 tokens de entrada, 1.500 de salida):**

| Modelo | Entrada / salida por millón | Pregunta |
|---|---|---|
| GLM 5.3 Flash (Relace) | 0,036 / 0,08 | 0,0015 |
| DeepSeek V4.1 Flash (Sail Research) | 0,04 / 0,10 | 0,0018 |
| GPT-5 nano (Azure) | 0,05 / 0,40 | 0,0026 |
| DeepSeek V4 Flash (Fireworks) | 0,07 / 0,14 | 0,0030 |
| **Claude Haiku 5.5 (Google)** | **0,10 / 0,50** | **0,0047** |
| Gemini 3.1 Flash-Lite (Google) | 0,125 / 0,75 | 0,0061 |
| Gemini 3.8 Flash (Google) | 0,375 / 1,88 | 0,0178 |
| Claude Haiku 4.5 | 1 / 5 | 0,0475 |

Se queda Haiku 5.5 en todo: lo más barato ahorraría unos USD 0,003 por pregunta (centavos por mes) con
proveedores chicos y más riesgo en herramientas, citas y castellano jurídico. Gemini Flash es más caro.
Para audio, Groq Whisper sigue siendo lo más barato. Topes subidos por el costo bajo: el analizador
lee hasta 200.000 caracteres con modelos 5.x; leer_actuacion devuelve hasta 140.000.

## Actualización de modelos en todo el sistema (29/11/2026)

Por pedido de Marco ("cambiá todo lo que esté desactualizado"), 26 archivos y 29 functions:
- Claude Sonnet 4.6 → Sonnet 5.5 (`MODELO.equilibrado`; USD 2/10 contra 3/15): Bogabot, ficha,
  briefs, consultas (diagnóstico, notas, hechos, estructurado de la grabadora), daños, procuración,
  chat de adjuntos, análisis de adjuntos y de sentencias, guiones.
- Claude Haiku 4.5 y GPT-4o mini → Haiku 5.5 (`MODELO.liviano`): prioridad de notificaciones,
  reclasificación del SAE, análisis de transcripciones, briefs del SAE, caja, calendario editorial,
  contenidos, intimaciones, referencias de escritos, bogabot-chat.
- Todas con `reasoning: RAZONAMIENTO_BAJO`; topes de salida chicos subidos (80→400, 350→800,
  600→1200, 700→1200). Se dejó de leer el secreto `OPENROUTER_MODEL` (quedó sin uso).
- Sin cambio: embeddings `text-embedding-3-small` (cambiarlos obliga a recalcular todos los índices) y
  Whisper en Groq/OpenAI.
Verificado en producción: bogabot-agent (herramientas) y dano-extraer (JSON).

## Medición de costos y caché (29/11/2026)

- `_shared/openrouter.ts`: `fetchOpenRouter(uso, url, init)` reemplaza a `fetch` en las 46 llamadas a
  OpenRouter (chat y embeddings). Pide el costo y lo guarda en `llm_costos` en segundo plano (también con
  streaming), y marca con `cache_control` las instrucciones de sistema de 4.000 caracteres o más en
  modelos de Anthropic. Whisper (grabadora y audiencias) registra su costo estimado por segundo de audio.
- Por decisión de Marco pasan a Haiku 5.5: la grabadora (etiquetar hablantes y proponer qué incorporar) y
  el análisis de adjuntos. No se recorta el contexto de Expediente LM (sacar decretos implica decidir qué
  importa sin saberlo).
