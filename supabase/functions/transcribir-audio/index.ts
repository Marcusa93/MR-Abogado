// Transcribe un audio a texto. Genérico y reutilizable (ej. modo idea libre de
// escritos). Reusa transcribeAudio de _shared/guion-reel-core.ts (Groq/OpenAI).
//
// Acciones (body.action):
//   'init'    → { filename }  : asegura bucket + URL firmada de subida
//   'process' → { path }      : baja el audio, transcribe, limpia y devuelve { texto }
//   'tarea'   → { texto }     : lee un pedido dictado («recordame el lunes presentar el alegato en López») y devuelve
//                               { titulo, descripcion, fecha_vencimiento, prioridad, asignados, expedientes } para
//                               completar «Nueva tarea»; no guarda nada (la persona revisa y crea).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
import { fetchOpenRouter } from '../_shared/openrouter.ts'
import { MODELO, RAZONAMIENTO_BAJO } from '../_shared/modelos-ia.ts'
import { transcribeAudio } from '../_shared/guion-reel-core.ts'

const BUCKET = 'contenidos-media'
const FUNCTION_NAME = 'transcribir-audio'

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })

  try {
    const anon = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
    )
    const { data: { user }, error: authError } = await anon.auth.getUser()
    if (authError || !user) return json(req, { error: 'No autorizado' }, 401)

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const body = await req.json().catch(() => null) as
      | { action: 'init'; filename?: string }
      | { action: 'process'; path?: string }
      | { action: 'tarea'; texto?: string }
      | null
    if (!body?.action) return json(req, { error: 'Falta action' }, 400)

    if (body.action === 'init') {
      await admin.storage.createBucket(BUCKET, { public: false }).catch(() => {})
      const safe = (body.filename ?? 'audio').replace(/[^\w.\-]+/g, '_').slice(-80)
      const path = `${user.id}/tr-${crypto.randomUUID()}-${safe}`
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path)
      if (error || !data) return json(req, { error: `No se pudo preparar la subida: ${error?.message}` }, 500)
      return json(req, { path: data.path, token: data.token, signedUrl: data.signedUrl })
    }

    if (body.action === 'process') {
      if (!body.path) return json(req, { error: 'Falta path' }, 400)
      if (!body.path.startsWith(`${user.id}/`)) return json(req, { error: 'Ruta no permitida' }, 403)

      const guard = await checkLlmGuard(admin, user.id, FUNCTION_NAME, 50_000)
      if (!guard.ok) return json(req, { error: guard.error }, guard.status)

      const { data: file, error: dlErr } = await admin.storage.from(BUCKET).download(body.path)
      if (dlErr || !file) return json(req, { error: `No se pudo descargar el audio: ${dlErr?.message}` }, 404)

      const texto = (await transcribeAudio(
        await file.arrayBuffer(),
        file.type || 'audio/ogg',
        Deno.env.get('GROQ_API_KEY'),
        Deno.env.get('OPENAI_API_KEY'),
      )).trim()

      admin.storage.from(BUCKET).remove([body.path]).catch(() => {})

      if (!texto) return json(req, { error: 'No se obtuvo texto (¿el audio tiene voz?)' }, 422)
      return json(req, { texto })
    }

    if (body.action === 'tarea') {
      const texto = (body.texto ?? '').trim().slice(0, 2000)
      if (!texto) return json(req, { error: 'Falta el texto' }, 400)
      const guard = await checkLlmGuard(admin, user.id, FUNCTION_NAME, texto.length)
      if (!guard.ok) return json(req, { error: guard.error }, guard.status)
      return json(req, await leerTarea(anon, user.id, texto, () => logLlmCall(admin, user.id, FUNCTION_NAME, texto.length)))
    }

    return json(req, { error: 'action inválida' }, 400)
  } catch (err) {
    console.error('[transcribir-audio]', err)
    return json(req, { error: err instanceof Error ? err.message : 'Error interno' }, 500)
  }
})

// ─── Tarea dictada ──────────────────────────────────────────────────────────

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

function hoyAR(): Date {
  return new Date(Date.now() - 3 * 60 * 60 * 1000)
}

const TAREA_SYSTEM = `Leés un pedido dictado por un abogado de un estudio de Tucumán para cargar una tarea, y devolvés solo JSON:
{"titulo": string, "descripcion": string|null, "fecha_vencimiento": "AAAA-MM-DD"|null, "prioridad": "BAJA"|"MEDIA"|"ALTA"|"URGENTE",
 "asignados": string[], "expediente_busqueda": string[]}
- titulo: la acción, breve y en infinitivo («Presentar alegato», «Llamar al cliente por la pericia»). Sin la fecha ni el nombre de quien la hace.
- descripcion: solo si el dictado trae detalles que no entran en el título; si no, null.
- fecha_vencimiento: la fecha que se menciona («el lunes» es el próximo lunes, «mañana», «el 15», «en 10 días»). Sin fecha, null.
- prioridad: URGENTE si dice urgente o «hoy sin falta»; ALTA si dice importante o es un plazo procesal; si no, MEDIA.
- asignados: ids de la lista del equipo solo si el dictado nombra a alguien («que lo haga Facundo»); si no, [].
- expediente_busqueda: apellidos de las partes, razón social o número de expediente mencionados, tal como se dijeron
  («López», «Pérez», «1234/2025»). Sin mención, [].`

type TareaLeida = {
  titulo: string
  descripcion: string | null
  fecha_vencimiento: string | null
  prioridad: 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE'
  asignados: string[]
  expedientes: { id: string; caratula: string | null; numero: string | null }[]
}

// deno-lint-ignore no-explicit-any
async function leerTarea(cliente: any, userId: string, texto: string, registrar: () => void): Promise<TareaLeida | { error: string }> {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) return { error: 'Falta OPENROUTER_API_KEY' }

  const { data: equipo } = await cliente.from('profiles').select('id, nombre, apellido').eq('activo', true)
  const lista = ((equipo ?? []) as { id: string; nombre: string | null; apellido: string | null }[])
    .map((p) => `${p.id}: ${[p.nombre, p.apellido].filter(Boolean).join(' ')}`).join('\n')
  const hoy = hoyAR()
  const contexto = `Hoy es ${DIAS_SEMANA[hoy.getUTCDay()]} ${hoy.toISOString().slice(0, 10)}.\nEquipo:\n${lista}\n\nDictado: «${texto}»`

  const res = await fetchOpenRouter('tarea-dictada', 'https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: MODELO.liviano,
      messages: [{ role: 'system', content: TAREA_SYSTEM }, { role: 'user', content: contexto }],
      response_format: { type: 'json_object' },
      max_tokens: 600,
      reasoning: RAZONAMIENTO_BAJO,
    }),
  })
  registrar()
  if (!res.ok) return { error: `No se pudo leer el pedido (${res.status})` }
  const payload = await res.json() as { choices?: { message?: { content?: string } }[] }
  const crudo = payload.choices?.[0]?.message?.content ?? ''
  let r: Record<string, unknown>
  try {
    r = JSON.parse(crudo.slice(crudo.indexOf('{'), crudo.lastIndexOf('}') + 1))
  } catch {
    return { error: 'No se entendió el pedido' }
  }

  const ids = new Set(((equipo ?? []) as { id: string }[]).map((p) => p.id))
  const fecha = typeof r.fecha_vencimiento === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.fecha_vencimiento) ? r.fecha_vencimiento : null
  const prioridad = ['BAJA', 'MEDIA', 'ALTA', 'URGENTE'].includes(String(r.prioridad)) ? r.prioridad as TareaLeida['prioridad'] : 'MEDIA'

  // Expedientes: se buscan con la sesión de la persona (solo ve los suyos); primero el que coincide con más términos.
  const terminos = (Array.isArray(r.expediente_busqueda) ? r.expediente_busqueda : [])
    .map((t) => String(t).replace(/[%,()]/g, ' ').trim()).filter((t) => t.length >= 3).slice(0, 4)
  const puntaje = new Map<string, { exp: TareaLeida['expedientes'][number]; n: number }>()
  for (const t of terminos) {
    const { data } = await cliente.from('expedientes').select('id, caratula, numero')
      .or(`caratula.ilike.%${t}%,numero.ilike.%${t}%`).is('deleted_at', null).limit(8)
    for (const e of (data ?? []) as TareaLeida['expedientes']) {
      const v = puntaje.get(e.id)
      puntaje.set(e.id, { exp: e, n: (v?.n ?? 0) + 1 })
    }
  }
  const expedientes = [...puntaje.values()].sort((a, b) => b.n - a.n).slice(0, 4).map((v) => v.exp)

  return {
    titulo: String(r.titulo ?? '').trim().slice(0, 200) || texto.slice(0, 120),
    descripcion: typeof r.descripcion === 'string' && r.descripcion.trim() ? r.descripcion.trim() : null,
    fecha_vencimiento: fecha,
    prioridad,
    asignados: (Array.isArray(r.asignados) ? r.asignados : []).map(String).filter((id) => ids.has(id)),
    expedientes,
  }
}
