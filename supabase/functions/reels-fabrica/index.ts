// ─────────────────────────────────────────────────────────────────────────────
// Edge function: reels-fabrica  ("Hacer reels" en Contenidos)
//
// De un video largo de Marco (charla, clase, vivo) saca 3 a 5 reels listos para revisar.
//
//  POST { action: 'iniciar', path, contexto?, nombre? }   (JWT de DIRECTOR o SECRETARIA)
//    path: el video ya subido a contenidos-media con 'init' de contenido-desde-video.
//    video → audio (compresor de la VPS) → Whisper con tiempos → IA (momentos de 30 a 60 s,
//    título y caption con la voz de Marco) → un borrador de Instagram por momento, con
//    reel_estado 'procesando' → pedido a la fábrica de reels de la VPS (vps/fabrica-reels).
//    → { trabajo, contenidos: [ids], descartados }
//    Todo pasa dentro del request, como contenido-desde-video: tiene que responder antes del
//    límite de 150 s de las edge functions.
//
//  POST de la fábrica al terminar (header x-fabrica-secreto, sin JWT):
//    { trabajo, estado, error?, clips: [{ id, estado, error?, duracion }] }   (id = contenido)
//    Cada clip listo deja video_url (mp4) e imagen_url (portada JPG) en su contenido, con el
//    formato de link que firma instagram-contenidos al publicar. Los que fallaron quedan como
//    borrador con el error en notas_internas. Avisa a Marco por Telegram y al creador con una
//    alerta, y borra el video fuente.
//
// verify_jwt = false (config.toml): el aviso de la fábrica no trae JWT; 'iniciar' valida al usuario adentro.
//
// Secrets: OPENROUTER_API_KEY, GROQ_API_KEY u OPENAI_API_KEY, AUDIO_COMPRESSOR_URL,
//   AUDIO_COMPRESSOR_TOKEN, FABRICA_REELS_TOKEN, FABRICA_REELS_CALLBACK_SECRET,
//   FABRICA_REELS_URL (default https://vps.marcorossi.com.ar/reels), TELEGRAM_BOT_TOKEN y
//   TELEGRAM_MARCO_CHAT_ID (opcionales: sin ellos no hay Telegram).
// ─────────────────────────────────────────────────────────────────────────────

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { checkLlmGuard, logLlmCall, estimateBytes } from '../_shared/llm-guard.ts'
import { MODELO, RAZONAMIENTO_BAJO } from '../_shared/modelos-ia.ts'
import { fetchOpenRouter, registrarCosto } from '../_shared/openrouter.ts'
import { APP_URL, tgSendKb } from '../_shared/tareas-telegram.ts'
import { extraerAudio, transcribirConTiempos } from '../_shared/transcripcion-video.ts'
import {
  avisoAutorizado, leerAviso, leerJsonClips, mensajeReelsListos, mensajeUsuario, mmss, REELS_BUCKET,
  REELS_SYSTEM, resultadosDelAviso, rutasReel, subtitulosDelClip, tituloDelVideo, urlStorage, validarClips,
  type ClipElegido, type Descartado,
} from '../_shared/reels-core.ts'

const FUNCTION_NAME = 'reels-fabrica'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const ROLES = ['DIRECTOR', 'SECRETARIA']
const FABRICA_DEFAULT = 'https://vps.marcorossi.com.ar/reels'
/** Transcripción que entra en el pedido (~2 h de charla). Por encima se recorta. */
const TRANSCRIPCION_MAX_CHARS = 140_000
/** Hasta este tamaño el video se baja a memoria (camino probado); más grande, se pasa como stream. */
const VIDEO_EN_MEMORIA_MAX = 120 * 1024 * 1024
/** La fábrica procesa un trabajo por vez: el link del video fuente tiene que durar la cola. */
const FIRMA_FUENTE_SEG = 12 * 3600
/** Segundo intento con la IA solo si queda tiempo dentro del request. */
const REINTENTO_HASTA_MS = 80_000

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

// deno-lint-ignore no-explicit-any
type Admin = SupabaseClient<any, any, any>

class ErrorVisible extends Error {
  status: number
  constructor(message: string, status = 500) {
    super(message)
    this.status = status
  }
}

async function borrarFuente(admin: Admin, path: string) {
  const { error } = await admin.storage.from(REELS_BUCKET).remove([path])
  if (error) console.warn(`[${FUNCTION_NAME}] no se pudo borrar el video fuente ${path}:`, error.message)
}

// ── IA: elegir los momentos ─────────────────────────────────────────────────

async function pedirClips(apiKey: string, mensaje: string): Promise<string | null> {
  const res = await fetchOpenRouter(FUNCTION_NAME, OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar',
      'X-Title': 'MR Abogado Reels',
    },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [{ role: 'system', content: REELS_SYSTEM }, { role: 'user', content: mensaje }],
      max_tokens: 4000,
      reasoning: RAZONAMIENTO_BAJO,
      response_format: { type: 'json_object' },
    }),
  })
  if (!res.ok) {
    console.error(`[${FUNCTION_NAME}] IA ${res.status}:`, (await res.text().catch(() => '')).slice(0, 300))
    return null
  }
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  return d.choices?.[0]?.message?.content ?? null
}

// ── 'iniciar' ───────────────────────────────────────────────────────────────

async function iniciar(req: Request, admin: Admin, userId: string, body: { path?: string; contexto?: string; nombre?: string }) {
  const t0 = Date.now()
  const path = body.path?.trim()
  if (!path) return json(req, { error: 'Falta path (el video subido)' }, 400)
  if (!path.startsWith(`${userId}/`) || path.includes('..')) return json(req, { error: 'Ruta no permitida' }, 403)

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  const compresorUrl = Deno.env.get('AUDIO_COMPRESSOR_URL')
  const compresorToken = Deno.env.get('AUDIO_COMPRESSOR_TOKEN')
  const fabricaUrl = (Deno.env.get('FABRICA_REELS_URL') || FABRICA_DEFAULT).replace(/\/$/, '')
  const fabricaToken = Deno.env.get('FABRICA_REELS_TOKEN')
  const secretoAviso = Deno.env.get('FABRICA_REELS_CALLBACK_SECRET')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  if (!compresorUrl || !compresorToken) return json(req, { error: 'Compresor de audio no configurado' }, 500)
  if (!fabricaToken || !secretoAviso) return json(req, { error: 'La fábrica de reels no está configurada (FABRICA_REELS_TOKEN / FABRICA_REELS_CALLBACK_SECRET)' }, 500)

  // Rate limit antes de gastar en audio y transcripción (el tamaño se controla con el pedido armado).
  const pre = await checkLlmGuard(admin, userId, FUNCTION_NAME, 0)
  if (!pre.ok) return json(req, { error: pre.error }, pre.status)

  const titulo = tituloDelVideo(path, body.nombre)
  let fuenteEnUso = false // true cuando la fábrica aceptó el pedido: el video se borra en el aviso
  try {
    // 1) Link firmado del video: lo usan el compresor (ahora) y la fábrica (cuando le toque).
    const { data: firma, error: fErr } = await admin.storage.from(REELS_BUCKET).createSignedUrl(path, FIRMA_FUENTE_SEG)
    if (fErr || !firma?.signedUrl) throw new ErrorVisible(`No se encontró el video subido: ${fErr?.message ?? 'sin link'}`, 404)
    const videoUrl = firma.signedUrl

    // 2) Audio y transcripción con tiempos
    const fuente = await fetch(videoUrl)
    if (!fuente.ok || !fuente.body) throw new ErrorVisible(`No se pudo leer el video subido (${fuente.status})`, 404)
    const tamano = Number(fuente.headers.get('content-length') || 0)
    const cuerpoVideo: BodyInit = tamano && tamano <= VIDEO_EN_MEMORIA_MAX ? await fuente.arrayBuffer() : fuente.body
    const audio = await extraerAudio(compresorUrl, compresorToken, cuerpoVideo)
    const t = await transcribirConTiempos(
      audio,
      { groq: Deno.env.get('GROQ_API_KEY'), openai: Deno.env.get('OPENAI_API_KEY') },
      (modelo, usd) => registrarCosto('reels-fabrica-audio', modelo, { costo_usd: usd }),
    )
    console.log(`[${FUNCTION_NAME}] ${(tamano / 1048576).toFixed(0)} MB, ${mmss(t.duracion)} de video, ${t.segmentos.length} segmentos (${Date.now() - t0} ms)`)
    if (!t.segmentos.length) throw new ErrorVisible('No se obtuvo texto del video (¿tiene audio hablado?)', 422)
    if (t.duracion < 20) throw new ErrorVisible('El video es demasiado corto para sacar reels (mínimo 20 segundos).', 422)

    // 3) IA: momentos, títulos y captions
    const { mensaje, hasta } = mensajeUsuario({
      titulo, duracion: t.duracion, segmentos: t.segmentos, contexto: body.contexto, maxChars: TRANSCRIPCION_MAX_CHARS,
    })
    const inputBytes = estimateBytes(mensaje)
    const guard = await checkLlmGuard(admin, userId, FUNCTION_NAME, inputBytes)
    if (!guard.ok) throw new ErrorVisible(guard.error ?? 'Límite de IA', guard.status)

    let clips: ClipElegido[] = []
    let descartados: Descartado[] = []
    for (let intento = 0; intento < 2 && !clips.length; intento++) {
      if (intento > 0 && Date.now() - t0 > REINTENTO_HASTA_MS) break
      const salida = await pedirClips(apiKey, mensaje)
      logLlmCall(admin, userId, FUNCTION_NAME, inputBytes)
      const crudos = leerJsonClips(salida)
      if (!crudos) { console.warn(`[${FUNCTION_NAME}] la IA no devolvió JSON (intento ${intento + 1})`); continue }
      ;({ clips, descartados } = validarClips(crudos, { duracion: Math.min(t.duracion, hasta), segmentos: t.segmentos }))
      if (descartados.length) console.log(`[${FUNCTION_NAME}] descartados:`, JSON.stringify(descartados))
    }
    if (!clips.length) throw new ErrorVisible('La IA no encontró momentos que sirvan como reel. Probá con otro video o con una indicación más concreta.', 422)

    // 4) Trabajo y borradores (sin video hasta que la fábrica avise)
    const { data: trabajo, error: tErr } = await admin.from('reels_trabajos').insert({
      video_path: path,
      video_titulo: titulo,
      created_by: userId,
      clips: clips.map((c) => ({ inicio: c.inicio, fin: c.fin, titulo: c.titulo })),
    }).select('id').single()
    if (tErr || !trabajo) throw new Error(`No se pudo registrar el trabajo: ${tErr?.message}`)
    const trabajoId = (trabajo as { id: string }).id

    const filas = clips.map((c) => ({
      titulo: c.titulo,
      categoria: 'instagram',
      estado: 'borrador',
      cuerpo: c.caption,
      hashtags: c.hashtags || null,
      notas_internas: [c.por_que, `Reel generado desde «${titulo}» (${mmss(c.inicio)} a ${mmss(c.fin)}).`].filter(Boolean).join('\n\n'),
      created_by: userId,
      reel_trabajo_id: trabajoId,
      reel_estado: 'procesando',
    }))
    const { data: insertados, error: iErr } = await admin.from('contenidos').insert(filas).select('id')
    if (iErr || !insertados?.length) {
      await admin.from('reels_trabajos').delete().eq('id', trabajoId)
      throw new Error(`No se pudieron crear los borradores: ${iErr?.message}`)
    }
    const ids = (insertados as { id: string }[]).map((r) => r.id)
    await admin.from('reels_trabajos').update({ contenido_ids: ids }).eq('id', trabajoId)

    // 5) Pedido a la fábrica: un clip por borrador, con sus subtítulos y adónde subir el mp4 y la portada.
    const marcarError = async (motivo: string) => {
      await admin.from('reels_trabajos').update({ estado: 'error', error: motivo.slice(0, 500), terminado_at: new Date().toISOString() }).eq('id', trabajoId)
      for (let i = 0; i < ids.length; i++) {
        await admin.from('contenidos').update({
          reel_estado: 'error',
          notas_internas: `${filas[i].notas_internas}\n\nNo se pudo cortar el video: ${motivo}`.slice(0, 5000),
        }).eq('id', ids[i])
      }
    }
    let pedidoClips
    try {
      pedidoClips = await Promise.all(clips.map(async (c, i) => {
        const rutas = rutasReel(ids[i])
        const [v, p] = await Promise.all([
          admin.storage.from(REELS_BUCKET).createSignedUploadUrl(rutas.video, { upsert: true }),
          admin.storage.from(REELS_BUCKET).createSignedUploadUrl(rutas.portada, { upsert: true }),
        ])
        if (v.error || !v.data?.signedUrl || p.error || !p.data?.signedUrl) {
          throw new Error(`no se pudo preparar la subida (${v.error?.message ?? p.error?.message ?? 'sin link'})`)
        }
        return {
          id: ids[i],
          inicio: c.inicio,
          fin: c.fin,
          titulo: c.titulo,
          recorte_x: 0.5,
          subtitulos: subtitulosDelClip(t.segmentos, c.inicio, c.fin),
          subir_video_a: v.data.signedUrl,
          subir_portada_a: p.data.signedUrl,
        }
      }))
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e)
      await marcarError(motivo)
      throw new ErrorVisible(`No se pudo preparar el pedido a la fábrica: ${motivo}. Los textos quedaron como borradores sin video.`, 500)
    }

    let respuesta: Response
    try {
      respuesta = await fetch(`${fabricaUrl}/clips`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${fabricaToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          video_url: videoUrl,
          clips: pedidoClips,
          // Sin `cierre`: el de la fábrica ya es «Consulta gratis · 20 min / marcorossi.com.ar».
          avisar_a: `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/${FUNCTION_NAME}`,
          avisar_secreto: secretoAviso,
        }),
        signal: AbortSignal.timeout(20_000),
      })
    } catch (e) {
      const motivo = `la fábrica no respondió (${e instanceof Error ? e.message : e})`
      await marcarError(motivo)
      throw new ErrorVisible(`La fábrica de reels no respondió. Los textos quedaron como borradores sin video.`, 502)
    }
    const r = await respuesta.json().catch(() => ({})) as { trabajo?: string; en_cola?: number; error?: string }
    if (respuesta.status !== 202 || !r.trabajo) {
      const motivo = `la fábrica rechazó el pedido (${respuesta.status}${r.error ? `: ${r.error}` : ''})`
      await marcarError(motivo)
      throw new ErrorVisible(`La fábrica de reels rechazó el pedido (${respuesta.status}). Los textos quedaron como borradores sin video.`, 502)
    }
    fuenteEnUso = true
    await admin.from('reels_trabajos').update({ fabrica_trabajo: r.trabajo }).eq('id', trabajoId)

    console.log(`[${FUNCTION_NAME}] trabajo ${r.trabajo}: ${ids.length} clips pedidos (${Date.now() - t0} ms)`)
    return json(req, { trabajo: r.trabajo, en_cola: r.en_cola ?? null, contenidos: ids, descartados: descartados.length })
  } catch (e) {
    if (!fuenteEnUso) await borrarFuente(admin, path)
    if (e instanceof ErrorVisible) return json(req, { error: e.message }, e.status)
    console.error(`[${FUNCTION_NAME}] iniciar:`, e)
    return json(req, { error: e instanceof Error ? e.message : 'Error interno' }, 500)
  }
}

// ── Aviso de la fábrica ─────────────────────────────────────────────────────

interface TrabajoRow {
  id: string
  estado: string
  video_path: string
  video_titulo: string
  contenido_ids: string[]
  created_by: string
}

async function aviso(req: Request, admin: Admin) {
  if (!avisoAutorizado(req.headers.get('x-fabrica-secreto'), Deno.env.get('FABRICA_REELS_CALLBACK_SECRET'))) {
    return json(req, { error: 'No autorizado' }, 401)
  }
  const a = leerAviso(await req.json().catch(() => null))
  if (!a) return json(req, { error: 'Aviso inválido' }, 400)

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const columnas = 'id, estado, video_path, video_titulo, contenido_ids, created_by'
  // Por el id de la fábrica; si el aviso llegó antes de guardarlo (falla inmediata), por el contenido del primer clip.
  let { data } = await admin.from('reels_trabajos').select(columnas).eq('fabrica_trabajo', a.trabajo).maybeSingle()
  if (!data && a.clips[0]) {
    const { data: c } = await admin.from('contenidos').select('reel_trabajo_id').eq('id', a.clips[0].id).maybeSingle()
    const tid = (c as { reel_trabajo_id: string | null } | null)?.reel_trabajo_id
    if (tid) ({ data } = await admin.from('reels_trabajos').select(columnas).eq('id', tid).maybeSingle())
  }
  const trabajo = data as TrabajoRow | null
  if (!trabajo) return json(req, { error: 'Trabajo desconocido' }, 404)

  // Se toma el trabajo una sola vez (si la fábrica repite el aviso, no se duplica nada).
  const resultados = resultadosDelAviso(a, trabajo.contenido_ids)
  const listos = resultados.filter((r) => r.listo).length
  const { data: tomado } = await admin.from('reels_trabajos').update({
    estado: listos ? 'listo' : 'error',
    fabrica_trabajo: a.trabajo,
    error: a.error,
    terminado_at: new Date().toISOString(),
  }).eq('id', trabajo.id).eq('estado', 'procesando').select('id')
  if (!tomado?.length) return json(req, { ok: true, ya_procesado: true })

  for (const r of resultados) {
    if (r.listo) {
      const rutas = rutasReel(r.id)
      const { error } = await admin.from('contenidos').update({
        video_url: urlStorage(SUPABASE_URL, REELS_BUCKET, rutas.video),
        imagen_url: urlStorage(SUPABASE_URL, REELS_BUCKET, rutas.portada),
        reel_estado: 'listo',
        instagram_error: null,
      }).eq('id', r.id)
      if (error) console.error(`[${FUNCTION_NAME}] no se pudo guardar el reel ${r.id}:`, error.message)
    } else {
      const { data: c } = await admin.from('contenidos').select('notas_internas').eq('id', r.id).maybeSingle()
      const notas = (c as { notas_internas: string | null } | null)?.notas_internas ?? ''
      const { error } = await admin.from('contenidos').update({
        reel_estado: 'error',
        notas_internas: `${notas}\n\nLa fábrica no pudo cortar este reel: ${r.error}`.trim().slice(0, 5000),
      }).eq('id', r.id)
      if (error) console.error(`[${FUNCTION_NAME}] no se pudo guardar el error de ${r.id}:`, error.message)
    }
  }

  await borrarFuente(admin, trabajo.video_path)

  const texto = mensajeReelsListos(listos, resultados.length, trabajo.video_titulo)
  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
  const marcoChat = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '')
  if (botToken && marcoChat) {
    const ok = await tgSendKb(botToken, marcoChat, texto, [[{ text: 'Abrir Contenidos', url: `${APP_URL}/contenidos` }]])
    if (!ok) console.warn(`[${FUNCTION_NAME}] no se pudo mandar el Telegram`)
  }
  const { error: alErr } = await admin.from('alertas').insert({
    tipo: 'SISTEMA',
    titulo: (listos ? `Reels listos: ${trabajo.video_titulo}` : `No se pudieron cortar los reels de ${trabajo.video_titulo}`).slice(0, 200),
    mensaje: texto,
    destinatario_id: trabajo.created_by,
    prioridad: 'MEDIA',
    payload: { origen: 'reels', trabajo: a.trabajo, contenidos: trabajo.contenido_ids, listos },
  })
  if (alErr) console.error(`[${FUNCTION_NAME}] alerta:`, alErr.message)

  console.log(`[${FUNCTION_NAME}] aviso ${a.trabajo}: ${listos}/${resultados.length} listos`)
  return json(req, { ok: true, listos })
}

// ── Handler ─────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405)

  try {
    const admin: Admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    })

    // La fábrica avisa con su secreto y sin JWT.
    if (req.headers.has('x-fabrica-secreto')) return await aviso(req, admin)

    const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: { user }, error: authErr } = await anon.auth.getUser()
    if (authErr || !user) return json(req, { error: 'No autorizado' }, 401)
    const { data: perfil } = await admin.from('profiles').select('rol, activo').eq('id', user.id).maybeSingle()
    const p = perfil as { rol: string; activo: boolean } | null
    if (!p?.activo || !ROLES.includes(p.rol)) return json(req, { error: 'Solo dirección o secretaría pueden hacer reels' }, 403)

    const body = await req.json().catch(() => null) as { action?: string; path?: string; contexto?: string; nombre?: string } | null
    if (body?.action === 'iniciar') return await iniciar(req, admin, user.id, body)
    return json(req, { error: 'action inválida' }, 400)
  } catch (err) {
    console.error(`[${FUNCTION_NAME}]`, err)
    return json(req, { error: err instanceof Error ? err.message : 'Error interno' }, 500)
  }
})
