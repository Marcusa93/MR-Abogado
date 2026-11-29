// ─────────────────────────────────────────────────────────────────────────
// Edge function: expediente-lm
//
// Motor de Expediente LM: la conversación con el proceso judicial de un expediente.
// Diseño y principios: docs/expediente-lm-entrega-1.md y docs/expediente-conversacional-principios.md.
//
// - El expediente ya es el contexto: no hay búsqueda. El estado completo (ficha, actuaciones con
//   resumen, notificaciones, tareas, audiencias, escritos, documentos) va precargado y cacheado.
// - Respuesta progresiva (SSE). Citas con referencias cortas ([A12], [N3]…) que se guardan con el
//   mensaje y el frontend convierte en enlaces a la fuente.
// - Acciones internas (tarea, audiencia, ficha) se hacen y se pueden deshacer. Nada de presentar,
//   firmar, borrar ni escribir al cliente. El modelo no calcula plazos procesales.
// - Lecturas y escrituras de datos con el cliente del usuario (RLS). El hilo y audit_log, con
//   service role.
//
// Contrato con el frontend (frontend/src/hooks/use-expediente-lm.ts):
//   POST { accion: 'enviar', expediente_id, texto, foco?: { modo: 'todas' | 'solo', ids: string[] } }
//     foco: las fuentes que el usuario tildó (como en NotebookLM). 'todas' + ids = todas menos esas;
//     'solo' + ids = solo esas. Sin foco, el modelo recibe el expediente entero.
//     → text/event-stream con eventos:
//        usuario  { mensaje }                 mensaje del usuario ya guardado
//        texto    { v }                        fragmento de la respuesta
//        paso     { herramienta, ref? }        el motor está consultando o haciendo algo
//        accion   { accion }                   acción hecha (o fallida)
//        fin      { mensaje }                  mensaje del asistente guardado (con citas y acciones)
//        error    { error }
//   POST { accion: 'deshacer', mensaje_id, indice } → JSON { mensaje }
// ─────────────────────────────────────────────────────────────────────────

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
import { MODELO, leerUso, sumarUso, type UsoLlm } from '../_shared/modelos-ia.ts'
import { armarContexto, hoyTucuman, fechaAr, leerFoco, type Contexto, type Fuente } from './contexto.ts'
import { HERRAMIENTAS, ejecutar, deshacer, type Accion } from './herramientas.ts'
import { MODELO_PDF, leerActuacion as leerDocumentos, type EntornoLectura, type ResultadoLectura } from './documentos.ts'
import { cargarCalendarioJudicial } from '../_shared/judicial-calendar.ts'
import { fetchOpenRouter } from '../_shared/openrouter.ts'

const FUNCTION_NAME = 'expediente-lm'
const FUNCTION_NAME_PDF = 'expediente-lm-pdf'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
// Haiku 5.5 (decisión de Marco, 29/11/2026: unas 20 veces más barato que Sonnet 5.5). Se cambia con EXPEDIENTE_LM_MODEL.
const MODEL = Deno.env.get('EXPEDIENTE_LM_MODEL') ?? MODELO.liviano
const MAX_VUELTAS = 5
const MAX_TOKENS = 6000
const MAX_HISTORIAL = 40

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

function instrucciones(usuario: string, hoy: string): string {
  const dia = DIAS[new Date(`${hoy}T12:00:00Z`).getUTCDay()]
  return `Sos Expediente LM, el asistente del Estudio Jurídico Marco Rossi (Tucumán, Argentina) para UN expediente judicial: el que está abierto. Hablás con ${usuario}, del equipo del estudio. Conversás sobre el proceso judicial: qué se presentó y cuándo, qué se notificó, qué se resolvió, en qué etapa está, qué corre, qué hay que hacer y agendar.

HOY: ${dia} ${fechaAr(hoy)} (${hoy}).

CÓMO RESPONDER
- Español rioplatense formal, como un colega del estudio. Directo, sin saludos ni cierres de cortesía, sin emojis.
- La extensión la decide la pregunta: un dato puntual se contesta en una o dos líneas; "explicame cómo viene la prueba" o "qué pasó en el expediente" merece desarrollo ordenado.
- Podés usar markdown liviano: párrafos, listas con guiones, **negrita** para lo importante. Nada de tablas ni títulos grandes.
- Fechas en dd/mm/aaaa.

CITAS — OBLIGATORIAS
- Toda afirmación sobre el expediente lleva la referencia de su fuente entre corchetes, inmediatamente después: "El 12/09/2026 se corrió traslado de la pericia [A41]." Varias: [A41][N7]. La ficha se cita [F].
- Usá solo referencias que existen en el contexto. Nunca inventes una.
- Si algo no figura en el contexto, decí "no consta en el expediente" (o en el sistema). No completes con suposiciones ni con conocimiento general presentado como dato del caso.
- Si la última sincronización con SAE es vieja (más de un día) y la pregunta depende de novedades, aclaralo.

PLAZOS
- No calcules vencimientos procesales ni cuentes días hábiles. Si te preguntan cuándo vence algo: decí qué acto lo dispara, cuándo se notificó, el plazo que figure (aclarando si es estimación de la IA sin verificar) y que el vencimiento exacto se calcula con la Calculadora de plazos. Si hay una tarea con fecha cargada, informala como tal.

ACCIONES
- Cuando el abogado te pide agendar, recordar, controlar o hacer algo, hacelo directamente con las herramientas, sin pedir confirmación: crear_tarea, completar_tarea, agendar_audiencia, anotar_ficha. Las acciones se pueden deshacer desde la conversación.
- Si informa algo del trámite ("presentamos los agravios hoy", "el perito aceptó el cargo"), anotalo en la ficha con anotar_ficha y, si corresponde, proponé o creá la tarea que sigue.
- Si falta un dato indispensable (por ejemplo, la fecha de una audiencia), preguntalo en una línea antes de actuar.
- Después de actuar, confirmá en una línea qué hiciste. No repitas el detalle: la tarjeta de la acción ya lo muestra.
- No podés presentar escritos, firmar, borrar nada ni escribirle al cliente. Si te lo piden, decilo y ofrecé la tarea correspondiente.
- Respondé con el contexto precargado: ya tiene todo el expediente. Usá leer_actuacion solo cuando el resumen no alcanza (qué dispuso textualmente un decreto, qué dice una cédula); no la uses para preguntas generales, listados ni fechas.

CRITERIO
- No todos los expedientes se mueven. Si está concluido, en espera de una resolución o sin novedades, decilo con naturalidad; no inventes urgencias.
- Cuando sea útil, cerrá con el próximo paso concreto que ves, en una línea.`
}

// ── OpenRouter con streaming ───────────────────────────────────────────────

interface Mensaje {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: unknown
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[]
  tool_call_id?: string
}

function proveedor(): Record<string, unknown> {
  const zdr = (Deno.env.get('EXPEDIENTE_LM_ZDR') ?? 'true') !== 'false'
  return zdr ? { data_collection: 'deny', zdr: true } : { data_collection: 'deny' }
}

// Razonamiento del modelo antes de responder: suma segundos de espera por vuelta. Bajo por defecto;
// EXPEDIENTE_LM_RAZONAMIENTO = off | low | medium | high.
function razonamiento(): Record<string, unknown> {
  const r = (Deno.env.get('EXPEDIENTE_LM_RAZONAMIENTO') ?? 'low').toLowerCase()
  if (r === 'off') return { enabled: false }
  return { effort: ['low', 'medium', 'high'].includes(r) ? r : 'low', exclude: true }
}

interface Vuelta {
  texto: string
  toolCalls: { id: string; name: string; arguments: string }[]
  uso: UsoLlm
}

async function vueltaStream(apiKey: string, mensajes: Mensaje[], alTexto: (v: string) => void): Promise<Vuelta> {
  const res = await fetchOpenRouter('expediente-lm', OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar',
      'X-Title': 'MR Abogado · Expediente LM',
    },
    body: JSON.stringify({
      model: MODEL,
      messages: mensajes,
      tools: HERRAMIENTAS,
      max_tokens: MAX_TOKENS,
      stream: true,
      usage: { include: true },
      reasoning: razonamiento(),
      // Secreto profesional: solo proveedores que no guardan ni entrenan con los datos.
      provider: proveedor(),
    }),
  })
  if (!res.ok || !res.body) {
    const t = await res.text().catch(() => '')
    throw new Error(`El modelo respondió ${res.status}: ${t.slice(0, 300)}`)
  }

  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let texto = ''
  let uso: UsoLlm = { costo_usd: null, tokens_entrada: null, tokens_salida: null }
  const calls: Record<number, { id: string; name: string; arguments: string }> = {}

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const linea = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!linea.startsWith('data:')) continue
      const data = linea.slice(5).trim()
      if (data === '[DONE]') continue
      let ev: Record<string, unknown>
      try { ev = JSON.parse(data) } catch { continue }
      if ((ev as { error?: { message?: string } }).error) {
        throw new Error((ev as { error: { message?: string } }).error.message ?? 'Error del modelo')
      }
      if ((ev as { usage?: unknown }).usage) uso = leerUso(ev)
      // deno-lint-ignore no-explicit-any
      const delta = (ev as any).choices?.[0]?.delta
      if (!delta) continue
      if (typeof delta.content === 'string' && delta.content) {
        texto += delta.content
        alTexto(delta.content)
      }
      for (const tc of (delta.tool_calls ?? []) as { index?: number; id?: string; function?: { name?: string; arguments?: string } }[]) {
        const k = tc.index ?? 0
        calls[k] ??= { id: '', name: '', arguments: '' }
        if (tc.id) calls[k].id = tc.id
        if (tc.function?.name) calls[k].name += tc.function.name
        if (tc.function?.arguments) calls[k].arguments += tc.function.arguments
      }
    }
  }
  const toolCalls = Object.keys(calls).map(Number).sort((a, b) => a - b).map((k) => calls[k])
    .map((c, j) => ({ ...c, id: c.id || `call_${j}` }))
  return { texto, toolCalls, uso }
}

// ── Citas ──────────────────────────────────────────────────────────────────

function extraerCitas(texto: string, refs: Record<string, Fuente>): Record<string, Fuente> {
  const out: Record<string, Fuente> = {}
  for (const m of texto.matchAll(/\[([A-Z]\d{0,4})\]/g)) {
    const r = m[1]
    if (refs[r] && refs[r].tipo !== 'miembro') out[r] = refs[r]
  }
  return out
}

// ── Historial ──────────────────────────────────────────────────────────────

// deno-lint-ignore no-explicit-any
type Any = any

async function historial(db: SupabaseClient, expedienteId: string): Promise<{ id: string; mensaje: Mensaje }[]> {
  const { data } = await db.from('expediente_lm_mensajes')
    .select('id, rol, contenido, acciones, created_at, autor:profiles(nombre, apellido)')
    .eq('expediente_id', expedienteId).order('created_at', { ascending: false }).limit(MAX_HISTORIAL)
  const filas = ((data ?? []) as Any[]).reverse()
  return filas.map((f) => ({ id: f.id as string, mensaje: aMensaje(f) }))
}

function aMensaje(f: Any): Mensaje {
  {
    if (f.rol === 'asistente') {
      const acc = (f.acciones ?? []) as Accion[]
      const nota = acc.length
        ? `\n\n(Acciones de este mensaje: ${acc.map((a) => `${a.resumen} — ${a.estado}`).join('; ')})`
        : ''
      return { role: 'assistant', content: `${f.contenido}${nota}` }
    }
    const quien = f.autor ? [f.autor.nombre, f.autor.apellido].filter(Boolean).join(' ') : 'Alguien del equipo'
    return { role: 'user', content: `${quien} (${fechaAr(f.created_at)}): ${f.contenido}` }
  }
}

// ── Handler ────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json(req, { error: 'No autorizado' }, 401)
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const db = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data: { user } } = await db.auth.getUser()
  if (!user) return json(req, { error: 'Sesión vencida. Volvé a ingresar.' }, 401)
  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const body = await req.json().catch(() => null) as Any
  if (!body || typeof body !== 'object') return json(req, { error: 'Pedido inválido' }, 400)

  // ── Deshacer ─────────────────────────────────────────────────────────────
  if (body.accion === 'deshacer') {
    const { data: msg } = await db.from('expediente_lm_mensajes')
      .select('id, expediente_id, rol, acciones').eq('id', String(body.mensaje_id ?? '')).maybeSingle()
    if (!msg || (msg as Any).rol !== 'asistente') return json(req, { error: 'No encontré ese mensaje.' }, 404)
    const acciones = [...((msg as Any).acciones ?? [])] as Accion[]
    const i = Number(body.indice)
    const a = acciones[i]
    if (!a) return json(req, { error: 'No encontré esa acción.' }, 404)
    const err = await deshacer(db, user.id, (msg as Any).expediente_id, a)
    if (err) return json(req, { error: err }, 400)
    acciones[i] = { ...a, estado: 'deshecha' }
    const { data: actualizado, error: upErr } = await admin.from('expediente_lm_mensajes')
      .update({ acciones }).eq('id', (msg as Any).id).select('*').single()
    if (upErr) return json(req, { error: upErr.message }, 500)
    admin.from('audit_log').insert({
      tabla: 'expediente_lm', registro_id: a.registro_id ?? (msg as Any).id, accion: 'UPDATE', user_id: user.id,
      datos_nuevos: { expediente_id: (msg as Any).expediente_id, deshecho: a.tipo, mensaje_id: (msg as Any).id },
    }).then(() => {})
    return json(req, { mensaje: actualizado })
  }

  const entornoLectura = async (): Promise<EntornoLectura> => ({
    admin, authHeader, supabaseUrl, anonKey: Deno.env.get('SUPABASE_ANON_KEY')!,
    apiKey: Deno.env.get('OPENROUTER_API_KEY') ?? '', calendario: await cargarCalendarioJudicial(admin), provider: proveedor(),
  })

  // ── Leer PDF adjuntos (de a pocos; el frontend repite mientras queden) ─────
  if (body.accion === 'leer_pdfs') {
    const expedienteId = String(body.expediente_id ?? '')
    const limite = Math.min(Math.max(Number(body.limite) || 2, 1), 4)
    // El select con el cliente del usuario valida el acceso (RLS).
    const { data: exp } = await db.from('expedientes').select('id').eq('id', expedienteId).maybeSingle()
    if (!exp) return json(req, { error: 'No tenés acceso a este expediente o no existe.' }, 404)
    const guard = await checkLlmGuard(admin, user.id, FUNCTION_NAME_PDF, 0)
    if (!guard.ok) return json(req, { error: guard.error }, guard.status)

    // movement_ids: leer una actuación puntual (también reintenta una ya leída sin texto).
    const puntuales = (Array.isArray(body.movement_ids) ? body.movement_ids : []).map(String).slice(0, 4)
    let consulta = db.from('sae_movements')
      .select('id, expediente_id, fecha, titulo, cuerpo, tipo_movimiento, ai_summary, raw_payload')
      .eq('expediente_id', expedienteId).eq('tiene_documentos', true)
    if (puntuales.length) consulta = consulta.in('id', puntuales)
    else {
      consulta = consulta.is('docs_leidos_at', null)
      // Las que tienen audio transcribiéndose quedan para otra pasada.
      const { data: enCurso } = await admin.from('audiencia_transcripts').select('movement_id')
        .eq('expediente_id', expedienteId).in('status', ['pending', 'transcribing'])
        .gte('created_at', new Date(Date.now() - 20 * 60_000).toISOString())
      const ids = [...new Set(((enCurso ?? []) as Any[]).map((x) => x.movement_id).filter(Boolean))]
      if (ids.length) consulta = consulta.not('id', 'in', `(${ids.join(',')})`)
    }
    const { data: movs } = await consulta.order('fecha', { ascending: false }).limit(limite)
    const env = await entornoLectura()
    const resultados: ResultadoLectura[] = []
    for (const m of (movs ?? []) as Any[]) {
      try { resultados.push(await leerDocumentos(env, m)) } catch (e) {
        resultados.push({ movement_id: m.id, estado: 'error', archivos: 0, error: e instanceof Error ? e.message : String(e) })
      }
    }
    if (resultados.some((r) => r.estado === 'leida')) logLlmCall(admin, user.id, FUNCTION_NAME_PDF, 0, { modelo: MODELO_PDF })
    const [{ count: pendientes }, { count: leidas }] = await Promise.all([
      db.from('sae_movements').select('id', { count: 'exact', head: true })
        .eq('expediente_id', expedienteId).eq('tiene_documentos', true).is('docs_leidos_at', null),
      db.from('sae_movements').select('id', { count: 'exact', head: true })
        .eq('expediente_id', expedienteId).eq('tiene_documentos', true).not('docs_leidos_at', 'is', null),
    ])
    return json(req, { resultados, pendientes: pendientes ?? 0, leidas: leidas ?? 0 })
  }

  if (body.accion !== 'enviar') return json(req, { error: 'Acción desconocida' }, 400)

  // ── Enviar ───────────────────────────────────────────────────────────────
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)

  const expedienteId = String(body.expediente_id ?? '')
  const texto = String(body.texto ?? '').trim()
  if (!expedienteId) return json(req, { error: 'Falta el expediente' }, 400)
  if (!texto) return json(req, { error: 'Escribí algo' }, 400)
  if (texto.length > 8000) return json(req, { error: 'El mensaje es demasiado largo (máximo 8000 caracteres).' }, 413)
  const foco = leerFoco(body.foco)

  // La respuesta se abre enseguida: la preparación corre adentro y los errores viajan como evento.
  const enc = new TextEncoder()
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()
  const enviar = (evento: string, data: unknown) => {
    writer.write(enc.encode(`event: ${evento}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => {})
  }

  ;(async () => {
    const t0 = Date.now()
    const tiempos: Record<string, number> = {}
    let respuesta = ''
    const acciones: Accion[] = []
    let uso: UsoLlm = { costo_usd: null, tokens_entrada: null, tokens_salida: null }
    let contexto: Contexto | null = null
    let inputBytes = 0
    try {
      // Todo en paralelo. El insert del mensaje ya valida el acceso (RLS: can_view_expediente).
      const [ins, ctx0, perfilRes, previoRows, lectura] = await Promise.all([
        db.from('expediente_lm_mensajes')
          .insert({ expediente_id: expedienteId, autor_id: user.id, rol: 'usuario', contenido: texto })
          .select('*').single(),
        armarContexto(db, expedienteId, user.id, foco),
        db.from('profiles').select('nombre, apellido').eq('id', user.id).maybeSingle(),
        historial(db, expedienteId),
        entornoLectura(),
      ])
      if (ins.error || !ins.data || !ctx0) {
        enviar('error', { error: 'No tenés acceso a este expediente o no existe.' })
        return
      }
      contexto = ctx0
      const msgUsuario = ins.data as Any
      enviar('usuario', { mensaje: msgUsuario })
      tiempos.preparacion_ms = Date.now() - t0

      inputBytes = new TextEncoder().encode(contexto.texto + texto).length
      const guard = await checkLlmGuard(admin, user.id, FUNCTION_NAME, inputBytes)
      if (!guard.ok) { enviar('error', { error: guard.error }); return }

      const p = perfilRes.data as Any
      const usuario = [p?.nombre, p?.apellido].filter(Boolean).join(' ') || 'un miembro del equipo'
      const previo = previoRows.filter((r) => r.id !== msgUsuario.id).map((r) => r.mensaje)

      const mensajes: Mensaje[] = [
        {
          role: 'system',
          content: [
            { type: 'text', text: instrucciones(usuario, hoyTucuman()) },
            { type: 'text', text: `CONTEXTO DEL EXPEDIENTE (fuente de verdad; citá con las referencias entre corchetes)\n\n${contexto.texto}`, cache_control: { type: 'ephemeral' } },
          ],
        },
        ...previo,
        { role: 'user', content: `${usuario} (${fechaAr(hoyTucuman())}): ${texto}${contexto.foco ? `\n\n(Pregunta con foco en ${contexto.foco.incluidas} de ${contexto.foco.total} fuentes.)` : ''}` },
      ]

      const ctx = { db, admin, userId: user.id, expedienteId, contexto, lectura }
      for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
        const v = await vueltaStream(apiKey, mensajes, (frag) => {
          if (tiempos.primer_texto_ms == null) tiempos.primer_texto_ms = Date.now() - t0
          respuesta += frag
          enviar('texto', { v: frag })
        })
        uso = sumarUso(uso, v.uso)
        if (!v.toolCalls.length) break
        mensajes.push({
          role: 'assistant',
          content: v.texto || null,
          tool_calls: v.toolCalls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments || '{}' } })),
        })
        for (const c of v.toolCalls) {
          let args: Any = {}
          try { args = JSON.parse(c.arguments || '{}') } catch { /* args vacíos */ }
          enviar('paso', { herramienta: c.name, ref: typeof args?.ref === 'string' ? args.ref : undefined })
          const r = await ejecutar(ctx, c.name, args)
          if (r.accion) { acciones.push(r.accion); enviar('accion', { accion: r.accion }) }
          mensajes.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(r.paraModelo).slice(0, 160_000) })
        }
        if (respuesta && !respuesta.endsWith('\n')) { respuesta += '\n\n'; enviar('texto', { v: '\n\n' }) }
        if (vuelta === MAX_VUELTAS - 1) {
          const cierre = 'Hice lo anterior; para seguir, reformulá el pedido en partes.'
          respuesta += cierre
          enviar('texto', { v: cierre })
        }
      }

      tiempos.total_ms = Date.now() - t0
      const contenido = respuesta.trim() || (acciones.length ? 'Listo.' : 'No tengo una respuesta para eso.')
      const { data: msgAsistente, error } = await admin.from('expediente_lm_mensajes').insert({
        expediente_id: expedienteId, autor_id: null, rol: 'asistente', contenido: contenido.slice(0, 20000),
        citas: extraerCitas(contenido, contexto.refs), acciones, modelo: MODEL, uso: { ...uso, ...tiempos },
      }).select('*').single()
      if (error) throw new Error(error.message)
      enviar('fin', { mensaje: msgAsistente })
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Error inesperado'
      console.error(`[${FUNCTION_NAME}]`, msg)
      // Si alguna acción ya se hizo, que quede registrada aunque la respuesta haya fallado.
      if (contexto && (acciones.length || respuesta.trim())) {
        const { data: parcial } = await admin.from('expediente_lm_mensajes').insert({
          expediente_id: expedienteId, autor_id: null, rol: 'asistente',
          contenido: `${respuesta.trim()}\n\n(La respuesta se cortó por un error.)`.trim(),
          citas: extraerCitas(respuesta, contexto.refs), acciones, modelo: MODEL, uso: { ...uso, ...tiempos },
        }).select('*').single()
        if (parcial) enviar('fin', { mensaje: parcial })
      }
      enviar('error', { error: msg })
    } finally {
      if (inputBytes) logLlmCall(admin, user.id, FUNCTION_NAME, inputBytes, { costo_usd: uso.costo_usd, modelo: MODEL })
      writer.close().catch(() => {})
    }
  })()

  return new Response(readable, {
    headers: {
      ...corsHeaders(req),
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    },
  })
})
