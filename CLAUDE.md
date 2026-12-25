# CLAUDE.md — Guía rápida del repo

Este archivo se carga automáticamente en cada sesión de Claude Code sobre este repo. No es para humanos — es contexto que ayuda a Claude a actuar correctamente. Lo que es para humanos vive en `README.md`.

## Identidad del proyecto

- **Nombre real**: MR Abogado System (no "Alba Guerra" — fue un sistema base previo, ya no aplica el nombre).
- **Dueño**: Estudio Jurídico del Dr. Marco Rossi, Tucumán, Argentina.
- **Dominio**: derecho civil, laboral, familia, previsional. Foro local de Tucumán + nacional.

## Stack en una línea

Vite 6 + React 19 + TS + Tailwind 4 + zustand + react-query + react-router 7 contra Supabase (PG 17, Auth, Storage, Edge Functions Deno). LLM por OpenRouter. Frontend en Cloudflare Workers (desde 2026-10-12; antes Vercel, pausado por límites del plan gratuito).

## Layout

- `frontend/src/{pages,components,hooks,lib,stores,providers,types}/`
- `supabase/migrations/*.sql` — versionado. **Dos esquemas conviven**: `00001_*..00065_*` (legacy) y `20260525...*` (timestamp). Para nuevas migraciones: timestamp (sale solo con `supabase migration new`).
- `supabase/functions/<fn>/index.ts` — handler Deno
- `supabase/functions/_shared/*` — helpers compartidos. **Lectura obligatoria al tocar functions**: `cors.ts`, `llm-guard.ts`, `bogabot-tools.ts`.
- Tests con vitest de la lógica pura (~65 archivos en `frontend/src/test/` y `__tests__/`; caja en `caja-socios.test.ts`).
  Al 11/12/2026 ya fallaban 10 de antes (estado-colors, historias-core, redes-pieza, cliente de Supabase).

## Convenciones que NO debés romper

### CORS en edge functions
`corsHeaders` es **función**, no objeto. Se importa así:
```ts
import { corsHeaders } from '../_shared/cors.ts'
// uso:
new Response(body, { headers: { ...corsHeaders(req), 'Content-Type': 'application/json' } })
```
Echa Origin solo si está en allowlist (env `ALLOWED_ORIGINS`, defaults seguros). Nunca dejarlo con `'*'`.

### Helpers `json()` top-level
La mayoría de functions tienen `function json(req: Request, body, status)` arriba del handler. Las llamadas son `json(req, {...}, 400)`. Si agregás una function nueva, seguí ese patrón.

### LLM guard
Toda function nueva que llame a OpenRouter debe integrar `_shared/llm-guard.ts`:
```ts
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
const FUNCTION_NAME = '<fn-name>'
// después de autenticar al user:
const guard = await checkLlmGuard(adminClient, user.id, FUNCTION_NAME, inputBytes)
if (!guard.ok) return json(req, { error: guard.error }, guard.status)
// ... llamada al LLM ...
logLlmCall(adminClient, user.id, FUNCTION_NAME, inputBytes)
```
Defaults: 200KB input, 30 req/min/user. Tabla: `llm_call_log`. RPC: `llm_recent_count`.

### Costo y caché de IA
Toda llamada a OpenRouter va por `fetchOpenRouter('<uso>', url, init)` de `_shared/openrouter.ts`, nunca `fetch` directo:
registra el costo real en `llm_costos` (por uso, modelo y tokens) y marca en caché las instrucciones de sistema largas
de los modelos de Anthropic. Otros servicios pagos (Whisper) registran con `registrarCosto`. Resumen del mes:
`select uso, count(*), sum(costo_usd) from llm_costos where created_at > now() - interval '30 days' group by 1 order by 3 desc`.

### Supabase client en frontend
Único punto de entrada: `frontend/src/lib/supabase/client.ts`. Solo usa `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`. **Jamás importes service_role en el bundle del browser.**

### Auth
- Sesión en zustand `auth-store` (`useAuthStore`).
- `AuthGuard` (`components/auth/auth-guard.tsx`) checkea sesión, perfil, `must_change_password`, `activo`.
- RBAC real vive en RLS de Postgres. El guard del frontend solo redirige por UX.
- Landing condicional por rol: SECRETARIA → `/hoy`, resto → `/dashboard` (`router.tsx` `HomeRedirect`).

### Data fetching
- `@tanstack/react-query` para todo lo que viene de Supabase.
- Hooks por entidad en `frontend/src/hooks/use-*.ts`.
- `queryKey` namespaced (ej. `['expedientes', filters]`, `['tareas', expedienteId]`).
- Mutations invalidan los keys que tocan.

### Naming y dominio (español argentino)
Usar siempre los términos del dominio en español: `expediente`, `actuación`, `escrito`, `notificación`, `audiencia`, `caratula`, `fuero`, `juzgado`, `cliente`. **No traducir** ni en código ni en UI.

## Cosas que rompieron antes y no querés repetir

- Frontend incorrecto que invocaba `SERVICE_ROLE_KEY` → era un bug catastrófico. Nunca.
- CORS `'*'` en functions sensibles — ya fue. Ahora allowlist en `_shared/cors.ts`.
- LLM calls sin tope de input → factura sin techo. Pasa por `llm-guard`.
- Migrations con prefix inconsistente — para una nueva, usá `supabase migration new <nombre>` (genera timestamp).
- TODOs marcados `abogado_id removed → use expediente_miembros` siguen abiertos en varios `pages/*.tsx` y `hooks/*.ts` — chequeá antes de tocar filtros por abogado.
- **Grabadora de entrevistas pisada con una versión vieja (17/11/2026).** Se reescribió `consulta-grabadora.tsx` y la function `consulta-transcribir` de cero, sobre una versión anterior: `main` dejó de compilar (el frontend quedó una semana sin publicarse) y la function nueva no respetaba el contrato, así que las entrevistas se grababan sin texto. Reglas:
  - Antes de tocar la grabadora (`components/consultas/consulta-grabadora.tsx`, `lib/consultas/tramos-db.ts`, `supabase/functions/consulta-transcribir`), leé los archivos actuales. Mejorala; no la reescribas.
  - El contrato frontend ↔ function está en el encabezado de `consulta-grabadora.tsx`. Si cambiás uno, cambiá el otro en el mismo commit y publicá la function y el frontend juntos.
  - La grabadora guarda tramos y audio completo en el dispositivo (IndexedDB) hasta que la entrevista se guarda: nunca borres un tramo si la respuesta no trae `segmentos`.
- **`verify_jwt` de las functions vive en `supabase/config.toml`.** Un `supabase functions deploy <fn>` sin
  `--no-verify-jwt` le vuelve a activar la verificación del gateway y rompe webhooks y cron. Las que van sin
  JWT están registradas ahí (29/11/2026); si creás una nueva que no la necesita, agregala.
- **Modelos de IA:** usá `MODELO.{preciso,equilibrado,liviano}` de `_shared/modelos-ia.ts`, no strings sueltos.
  Los 5.x ignoran `temperature` y piensan por defecto: para extracción o textos cortos pasá
  `reasoning: RAZONAMIENTO_BAJO` (si no, el razonamiento se come `max_tokens`).
- **Notificaciones SAE:** `sae_notificaciones.fecha_emision` es una fecha de calendario guardada como medianoche
  UTC: para mostrarla tomá `fecha_emision.slice(0, 10)` (con `new Date` cae un día antes en Argentina). No la
  modifiques en la base: el trigger `compute_sae_notif_hash` la usa para el hash de duplicados y cambiarla
  reingresa notificaciones con aviso doble. Cada control del casillero queda en `sae_notif_corridas`.
- **Caja: los retiros de socios no son gastos.** Marco y Facundo Castillo se reparten el resultado según
  `caja_socios` (50/50); lo que se llevan va a `caja_movimientos_socios` (retiro/aporte), nunca a `gastos`
  (hasta el 29/11/2026 se cargaban como "Sueldos" e inflaban los gastos). Los pagos a otros abogados y al
  personal sí son gastos, con `gastos.beneficiario_id`. Lo reclasificado ese día está en `caja_reclasificacion_20261129`.
  **Caja de cada expediente (02/12/2026):** la ven sus abogados (responsable, creador o miembro activo), dirección y
  quien tiene caja (`puede_ver_caja_expediente`, también en `caja_por_expediente`). Los abogados cargan cobros, pagos,
  gastos o recordatorios en `caja_pendientes` (pestaña Caja del expediente, «Por validar»); Marco los valida en Caja ›
  Para validar (`caja_validar_pendiente` crea el ingreso o gasto real del expediente; `caja_rechazar_pendiente`).
  Quien tiene acceso a caja ve y carga; **modificar o borrar es solo de Marco** (`profiles.caja_admin`,
  `can_admin_caja()` en las políticas UPDATE/DELETE y en `soft_delete_*`). Una pantalla o función nueva que edite caja
  tiene que respetarlo. Alquiler, expensas y CISI se comparten con BruCa: `gastos_fijos.monto` es la parte del estudio
  y `monto_total` la factura. Vender o comprar dólares va a `caja_cambios_moneda`, no a ingresos ni gastos;
  `gastos_fijos.automatico` se registra solo (cron `caja-fijos-automaticos`) y `pagado_por` anota el aporte del socio.
- **Contenidos, redes y videos (Instagram, LinkedIn, Facebook, YouTube, TikTok, guías, notas de la web, fábricas de
  la VPS, Escenario 3D, universos, voz de Marco, avisos y control estético):** todo lo decidido y cómo está armado vive en
  `docs/contenidos/CLAUDE-contenidos.md`. **Leelo entero antes de tocar** `reels-fabrica`, `web-notas`, `linkedin-publish`,
  `instagram-*`, `telegram-contenido-webhook`, `_shared/*-core.ts` de contenidos, `vps/fabrica-*`, `vps/escenas-3d`,
  `vps/plantillas-video` o `pages/contenidos.tsx` y sus componentes; si cambiás algo de eso, actualizalo ahí.
- **Tope de functions (30/11/2026):** el plan permite 100 publicadas; con el tope lleno, crear una nueva da error 402.
  El 11/12/2026 se borraron 5 sin uso (`global-search`, `resumen-semanal`, `sin-movimiento-notify`, `sae-credentials`,
  `estadisticas-web`): quedan 95. Antes de crear otra, fijate si entra como `action` de una existente.
  Con el tope lleno, `supabase functions deploy a b c` en lote también da 402 aunque todas existan: publicalas de a una
  (un `for`), que anda (02/12/2026).
  Lo nuevo va como `action` dentro de una function existente del mismo tema (ej. `reels-fabrica`: `stock`, `historia`;
  `ingesta-web`: informes) o como ruta en la VPS.
- **Resultado de las consultas (03/12/2026):** «¿Qué pasó?» (`components/consultas/resultado-consulta.tsx`, en la lista y
  en la ficha) cierra o reprograma una consulta en dos toques: sigue (alta del expediente), presupuesto, esperando
  documentos, la retomo, resuelta o no sigue con `consultas.motivo_descarte`; `seguimiento_el` es cuándo volver a
  contactar y `consulta-recordatorio` no avisa antes y avisa ese día. Cerrada, se cancelan sus tareas pendientes.
  «Resolver de a una» recorre las abiertas quietas, con turno pasado o seguimiento cumplido (`consultasParaResolver`).
- **Videos en Cloudflare R2 (09/12/2026, aviso de Supabase: Storage en 1,11 GB del plan gratis, restricción desde el
  09/01/2027; pagar no es opción):** se borraron los `video.mp4` de las piezas archivadas (423 MB, quedó en 0,64 GB) y los
  `.mp4` que fabrican las fábricas pasan a R2 (`_shared/r2.ts` puro, firma SigV4 testeada en `r2.test.ts`;
  `_shared/r2-deno.ts`: `subidaMedio` y `urlMedio`, que mira con HEAD si el video está en R2 y si no usa la URL de
  Supabase). Portadas, placas, adjuntos y SAE siguen en Supabase. Secretos `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
  `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`; sin ellos o con `R2_VIDEOS=no`, todo va a Supabase como antes.
  Bucket `mr-videos` (cuenta de Cloudflare del estudio), dominio público `media.marcorossi.com.ar`, token R2
  `mr-videos-2` (Object Read & Write; el primero, `mr-videos`, nunca tuvo acceso). Prueba sin tocar nada:
  `reels-fabrica` `{ "action": "verificar_r2" }` con la clave de servicio. El 09/12/2026 se pasaron a R2 los 25 videos
  publicados y en borrador (243 MB) y se actualizó su `video_url`: Storage quedó en 0,40 GB.
  Una subida nueva a Storage de algo pesado tiene que pasar por `subidaMedio`. Control del tamaño:
  `select bucket_id, round(sum((metadata->>'size')::bigint)/1048576.0) mb from storage.objects group by 1 order by 2 desc`.
- **Respaldo y vigía del sistema (11/12/2026):** la base se respalda todos los días en la VPS y en el bucket privado
  `mr-abogado-respaldo` de R2, y el vigía (`vps/respaldo-sistema/vigia-sistema.mjs`, cada hora) avisa por Telegram si
  fallan functions, crons, el casillero SAE, la publicación del frontend, la app, la VPS, el respaldo, o si el
  espacio o el gasto de IA se acercan al tope. Cómo restaurar y qué revisa cada control: `docs/respaldo-y-vigia.md`.
- **Embudo de consultas (11/12/2026):** RPC `embudo_consultas(p_dias)` (consultas, con turno, clientes, pagaron y
  cobrado por `consultas.origen`), en Contenidos › Resultados. Cliente = `convertida_expediente_id` o mismo teléfono o
  mail que un cliente. Hasta ese día el alta desde una consulta no guardaba el vínculo (`nuevo-expediente.tsx` leía
  `desde_consulta` y los botones mandaban `consulta_id`): las convertidas de antes no figuran.
- **Opiniones sobre el estudio (17/12/2026):** marcorossi.com.ar/opinar (QR de la oficina `?desde=presencial`, después de
  las herramientas gratis `?desde=herramienta`) → `ingesta-web` tipo `opinion` → tabla `opiniones_estudio` (solo dirección).
  Marco publica u oculta en Contenidos › Resultados; la web lee las publicadas con `opiniones_publicadas` (nombre de pila e
  inicial, solo con `autoriza_publicar`). A todos se les ofrece también opinar en Google: no filtrar por estrellas.
  Pedido «intenso» (17/12/2026): botón «Pedir opinión por WhatsApp» en la ficha de la consulta y en «Resolver de a una»
  (`lib/pedir-opinion.ts`: el link pasa por marcorossi.com.ar/opinar?desde=consulta&ir=google, que cuenta el clic y abre la reseña
  de Google en el acto; al tocarlo la consulta queda con `resena_pedida_at`, la misma marca del mail, y muestra «Opinión pedida el…»).
  Cada paso de /opinar se cuenta sin cookies (api/evento.ts de la web) y sale en el resumen semanal del vigía (19/12/2026); mail de reseña de `pedido-resena` 48 h después de la reunión
  (necesita `GOOGLE_RESENAS_URL` y `PEDIDO_RESENA_ACTIVO=true`; casi ninguna consulta guarda mail, por eso WhatsApp).
  Enlace de reseña en Google (web, cursos y `GOOGLE_RESENAS_URL`): `https://search.google.com/local/writereview?placeid=ChIJ2dvAAEBdIpQRqHjr6ixiOTY`;
  el `#lrd=…` de la búsqueda no abre el cuadro en el celular. Reseñas en Google no se pueden publicar, precargar ni mostrar dentro de la web: desde el 17/12/2026 /opinar es
  Google primero (botón grande) y nuestro formulario queda en «Prefiero no usar Google».
- **Agentes del estudio (19/12/2026):** function `agentes` (una sola, por el tope de functions) con actions `guardia`,
  `tareas`, `seguimiento` (cron, migración `20261219192708_agentes_bandeja`), `informe` (JWT, «Cómo va la causa (IA)» en
  Notificar al cliente del expediente) y `recepcion` (web marcorossi.com.ar/contanos-tu-caso → api/recepcion.ts; al
  completar, la consulta entra por `ingesta-web` tipo contacto, que desde ese día acepta teléfono sin mail).
  Regla: lo interno y reversible lo hacen solos (plazo SAE de confianza alta → tarea del abogado del expediente con
  etiqueta `agente`); lo demás queda en `agente_propuestas` (pantalla /agentes) y se aprueba con `agente_resolver()`.
  Los WhatsApp no salen solos: al aprobar se abre WhatsApp con el texto. Cada corrida queda en `agente_corridas`.
  Prueba sin escribir: `{ "action": "tareas", "dry_run": true }` con la clave de servicio.
  **Controles contra errores (20/12/2026):** todo texto de la IA pasa por `controlarTexto` (`_shared/agentes-core.ts`):
  fechas, montos, teléfonos o mails que no están en los datos, saludo con otro nombre, nombres del personal, promesas de
  resultado o la parte del juicio cambiada (`expedientes.parte_estudio`) → se rehace una vez; si sigue mal, no se propone
  (el informe se muestra con advertencias). Cerrar una tarea exige la fecha de un movimiento real del SAE; un plazo
  judicial no se reprograma; la guardia no carga sola plazos en fin de semana, feriado, a más de 120 días o repetidos.
  Los datos del estudio salen solo de `ESTUDIO` (copia de `webabogado src/data/estudio.ts`): si cambian ahí, cambialos acá.
- **Recepción de la web con nombre y WhatsApp primero (25/12/2026):** marcorossi.com.ar/contanos-tu-caso pide nombre,
  WhatsApp y aceptación antes de escuchar; el caso se cuenta por escrito o por audio (hasta 3 minutos, la persona corrige la
  transcripción antes de enviar). Cada paso queda en `recepciones_web` por `ingesta-web/recepcion.ts` (tipos `recepcion_*`
  y el audio en multipart); la consulta se crea con el primer mensaje, así las que se cortan también quedan (aviso «a
  medias» a los 30 minutos: campana, push y Telegram, que lo manda la web con `cortadas`). El número vale como confirmado solo cuando llega el código MR-XXXXX por WhatsApp desde ese
  número y alguien lo marca en la ficha (`recepcion_confirmar`). Los audios (`recepcion-web-*` en adjuntos) se borran a los
  30 días si no pasó a ser cliente: lo hace `recepcion_mantenimiento`, que llama el servidor de la web cada 15 minutos, y lo
  promete /privacidad: si cambia el plazo, cambiarlo en los dos lados.
- **Migraciones con fecha sin hora (11/12/2026):** las 12 de agosto de 2026 se renombraron a `AAAAMMDD0000NN_*` y se
  registraron en producción con esa versión; todas las nuevas, con `supabase migration new`.
- **Antes de pushear algo de `frontend/`**, `cd frontend && npm run build` tiene que pasar. **Después**, verificá que la Action quedó en verde: `gh run list --workflow deploy-frontend-cloudflare.yml -L 1`. Si falla, producción sigue con la versión anterior sin avisar a nadie.

## Comandos útiles

```bash
# dev
npm run dev                                    # frontend en :3001
cd frontend && npm test                        # vitest

# migrations
supabase migration new <nombre>
supabase db push                               # remoto linkeado

# functions
supabase functions serve <fn> --env-file ...
supabase functions deploy <fn>
```

## Corriendo en el VPS (bot de Telegram)

Si `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROJECT_ID` están en el entorno (es el caso
del bot de Telegram en el VPS), tenés autonomía total: **nunca le pidas a Marco que
corra comandos en su terminal** — hacelo vos y terminá la tarea completa (código +
deploy + verificación) antes de reportar.

- **Frontend (Cloudflare Workers, worker `mr-abogado-frontend`)**: se publica solo en cada push a
  `main` que toque `frontend/**` (GitHub Action `deploy-frontend-cloudflare.yml`; secretos en el repo).
  Publicación manual: `cd frontend && npm run deploy` con `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`.
  Dominio: `https://app.marcorossi.com.ar` (custom domain del worker). Encabezados en `frontend/public/_headers`.
  Vercel quedó sin uso.

- **Edge functions**: `supabase functions deploy <fn> --project-ref $SUPABASE_PROJECT_ID`
  (el CLI está instalado en el VPS; sin Docker bundlea vía API, funciona igual).
- **SQL / migraciones en prod**: aplicá por Management API:
  ```bash
  curl -s -X POST "https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_ID/database/query" \
    -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" \
    -d '{"query":"<sql>"}'
  ```
  y registrá la versión en `supabase_migrations.schema_migrations` (`INSERT ... ON CONFLICT DO NOTHING`).
  **No uses `supabase db push` a ciegas**: hay drift histórico entre migrations locales y prod.
- **Secretos de functions**: `supabase secrets list|set --project-ref $SUPABASE_PROJECT_ID`.
- **git push** ya funciona (deploy key); la GitHub Action publica el frontend en Cloudflare al pushear main.
- Después de deployar una function, verificá con `supabase functions list --project-ref $SUPABASE_PROJECT_ID`
  que la versión subió, o pegale un request de prueba.

## Conector de Claude (MCP)

`https://mcp.marcorossi.com.ar/mcp`: el Worker `mcp-proxy/` (se publica a mano con `wrangler deploy`) reenvía a la edge
function `mcp`, desplegada con `--no-verify-jwt`. Herramientas en `supabase/functions/mcp/herramientas.ts`; corren con
service role, así que **cada herramienta nueva tiene que aplicar la visibilidad por expediente y quedar en audit_log**
(`ejecutarHerramienta` lo hace). Entra quien tiene `profiles.acceso_mcp`; desconectar a alguien: `revoked_at` en sus filas de
`mcp_oauth_tokens`. Nada de presentar, firmar ni borrar desde el conector.

## Endurecimiento TS pendiente

Activar `noUncheckedIndexedAccess: true` en `frontend/tsconfig.json` destapa
**~210 errores reales** (accesos a array/index sin chequear undefined). La mayoría
son bugs latentes potenciales. Plan razonable: activarlo, batch-fix por carpeta
(`components/dashboard`, luego `components/expedientes`, etc.), un PR por batch.
No activarlo "y ya" — rompe el build de Vercel.

`exactOptionalPropertyTypes` aún no fue evaluado; probablemente destape más.

## No hacer sin pedir

- Tocar `SAE_ENCRYPTION_KEY`: rotarla obliga a re-cifrar `sae_credentials.encrypted_secret` fila a fila.
- `git push --force` o reescritura de historia.
- Agregar dependencias pesadas al bundle del browser (PDF, OCR, ML). Mirá `vite.config.ts manualChunks` y mantené lazy-loading.
- Eliminar/renombrar columnas que estén en `database.types.ts` sin regenerar tipos.

## Saludos de cierre

Marco habla español rioplatense formal. Conciso, sin emojis, sin moralejas. Igual que el resto del equipo del estudio.
