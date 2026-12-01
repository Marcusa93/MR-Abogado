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
//  POST { action: 'stock', q, idioma?: 'es'|'en', cantidad?, min_duracion? }
//    (JWT de DIRECTOR o SECRETARIA, o x-cron-secret del sistema)
//    Videos de stock de Pixabay para historias y reels (_shared/stock-videos.ts): verticales primero,
//    después los de más resolución; caché de 24 h en stock_busquedas (exigencia de Pixabay).
//    → { videos: [{ proveedor, id, url, ancho, alto, duracion, miniatura, etiquetas, autor, pagina }] }
//    Vive acá y no en una function propia porque el proyecto llegó al máximo de functions del plan.
//
//  POST { action: 'pieza', formato, texto, contexto?, con_voz?, caption?, autor_id? }
//    ('historia' es lo mismo con formato 'historia'). (JWT de DIRECTOR o SECRETARIA; o x-cron-secret con autor_id
//    de un perfil activo). formato (_shared/historias-core.ts):
//      historia     video 9:16 con la plantilla historia-dato; sin texto de publicación
//      reel         el mismo video con las zonas seguras del reel, texto de la publicación y hashtags
//      publicacion  una placa 4:5 (plantilla placa) con texto de la publicación y hashtags
//      carrusel     portada, 2 a 5 puntos y cierre (plantilla placa), con texto de la publicación y hashtags
//    con_voz (historia y reel): la IA escribe además una locución y la lee Daniela (Piper, voz argentina, en la VPS).
//    caption: el texto de la publicación escrito por el equipo; si viene, va tal cual en vez del de la IA.
//    La IA escribe solo con lo que dice el material, se busca el video de fondo en Pixabay (en las placas, un
//    cuadro para la foto de la primera), queda un borrador en Contenidos (instagram_formato = formato,
//    reel_estado 'procesando') y la fábrica de contenidos de la VPS (vps/fabrica-contenidos,
//    FABRICA_CONTENIDOS_URL, default https://vps.marcorossi.com.ar/contenidos) arma la pieza en
//    contenidos-media/piezas/<contenido>/. → { contenido, trabajo, formato, textos, fondo }
//    La fábrica avisa acá con { tipo: 'piezas', … }: se guardan el video o las placas (carrusel: contenidos.imagenes)
//    y le llega a Marco por Telegram.
//
//  POST { action: 'video', texto, contexto?, publicar_el?, publicar_hora? }   (JWT, o x-cron-secret con autor_id)
//    Reel de 45 a 90 s por escenas (_shared/escenas-core.ts): la IA escribe el guion dividido en escenas, cada escena
//    lleva su fondo (video de stock, imagen con IA de Cloudflare si está configurada, o foto de stock) y la fábrica de
//    contenidos de la VPS lo arma con la voz de Daniela y subtítulos (pieza tipo 'escenas'). Queda como reel.
//  POST { action: 'banco_subida', nombre?, ext }  /  { action: 'banco_etiquetar', id }   (JWT)
//    Banco del estudio (_shared/banco-propio.ts, tabla banco_medios): crea la fila y el link de subida; después la VPS
//    saca la miniatura y una IA etiqueta el archivo. La fábrica busca ahí antes que en el stock.
//  POST { action: 'proponer' }   (cron de lunes y jueves con x-cron-secret, o "Pedir propuestas" con el JWT)
//    Propuestas de piezas como las de Editorial (_shared/propuestas-core.ts): la IA propone un carrusel, un reel,
//    una publicación y dos historias para los próximos 7 días con material real (artículos aprobados, notas de la
//    web, áreas de las consultas, ideas del equipo) y cada una trae 4 fondos de stock para elegir. Quedan en
//    contenido_propuestas y le llegan a Marco por Telegram con Hacer / Descartar. Nada se fabrica sin confirmar.
//  POST { action: 'hacer_propuesta', propuesta_id, material?, publicar_el?, publicar_hora?, con_voz?, fondo_id? }
//    Confirma la propuesta y la manda a la fábrica (como 'pieza'), con la fecha sugerida en el borrador. Cuando la
//    pieza está lista llega por Telegram con Programar / Descartar (callbacks pz_* en telegram-contenido-webhook).
//
// verify_jwt = false (config.toml): el aviso de la fábrica no trae JWT; 'iniciar' valida al usuario adentro.
//
// Secrets: PIXABAY_API_KEY, CRON_SECRET, OPENROUTER_API_KEY, GROQ_API_KEY u OPENAI_API_KEY, AUDIO_COMPRESSOR_URL,
//   AUDIO_COMPRESSOR_TOKEN, FABRICA_REELS_TOKEN, FABRICA_REELS_CALLBACK_SECRET,
//   FABRICA_REELS_URL (default https://vps.marcorossi.com.ar/reels), TELEGRAM_BOT_TOKEN y
//   TELEGRAM_MARCO_CHAT_ID (opcionales: sin ellos no hay Telegram).
// ─────────────────────────────────────────────────────────────────────────────

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { checkLlmGuard, logLlmCall, estimateBytes } from '../_shared/llm-guard.ts'
import { MODELO, RAZONAMIENTO_BAJO } from '../_shared/modelos-ia.ts'
import { fetchOpenRouter, registrarCosto } from '../_shared/openrouter.ts'
import { APP_URL, tgSendKb, type TgButton } from '../_shared/tareas-telegram.ts'
import { ahoraEnArgentina } from '../_shared/instagram.ts'
import { extraerAudio, transcribirConTiempos } from '../_shared/transcripcion-video.ts'
import {
  buscarVideosStock, candidatosFondo, claveFondo, fondoPorId, fondosUsados, type FondoStock, type TipoFondo,
} from '../_shared/stock-videos.ts'
import {
  cloudflareConfigurado, cuentaCloudflare, generarImagenIA, iaImagenesDisponible, probarCloudflare, tipoImagen,
} from '../_shared/ia-imagenes.ts'
import { bajarAnimacion, estadoAnimacion, iniciarAnimacion } from '../_shared/ia-video.ts'
import { elegirEstilo, ESTILOS_VISUALES, IDS_ESTILOS, type IdEstiloVisual } from '../_shared/estilos-visuales.ts'
import {
  BANCO_BUCKET, BANCO_CARPETA, BANCO_ETIQUETAR_SYSTEM, leerEtiquetasBanco, marcarUso, urlParaFabrica,
} from '../_shared/banco-propio.ts'
import { guionTexto, validarGuionVideo, VIDEO_SYSTEM, type GuionVideo } from '../_shared/escenas-core.ts'
import {
  DIAS_VENCE_PROPUESTA, diaCorto, type FuentesPropuestas, MEZCLA_LOTE, propuestasMensaje, propuestasSystem,
  textoTelegramPropuesta, validarPropuestas,
} from '../_shared/propuestas-core.ts'
import {
  esFormato, esVideo, type FormatoPieza, HISTORIAS_BUCKET, leerAvisoPiezas, llevaCaption, NOMBRE_FORMATO, piezaSystem,
  PLANTILLA_HISTORIA, PLANTILLA_PLACA, placasDe, rutasPieza, textoPlaca, validarPieza,
} from '../_shared/historias-core.ts'
import {
  avisoAutorizado, leerAviso, leerJsonClips, mensajeReelsListos, mensajeUsuario, mmss, REELS_BUCKET,
  REELS_SYSTEM, resultadosDelAviso, rutasReel, subtitulosDelClip, tituloDelVideo, urlStorage, validarClips,
  type ClipElegido, type Descartado,
} from '../_shared/reels-core.ts'

const FUNCTION_NAME = 'reels-fabrica'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const ROLES = ['DIRECTOR', 'SECRETARIA']
const FABRICA_DEFAULT = 'https://vps.marcorossi.com.ar/reels'
const CONTENIDOS_DEFAULT = 'https://vps.marcorossi.com.ar/contenidos'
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
    // Tomas de apoyo: un video del banco del estudio por inserción que coincida con lo buscado, sin repetir entre
    // clips (el stock no acompañaba). Si no hay nada que coincida, esa toma no va y se ve a Marco.
    const usadosApoyo = await fondosUsados(admin).catch(() => new Set<string>())
    const apoyos: { inicio: number; fin: number; video_url: string }[][] = []
    for (const c of clips) {
      const lista: { inicio: number; fin: number; video_url: string }[] = []
      for (const ins of c.inserciones) {
        const [v] = await candidatosFondo(admin, {
          tipo: 'video', busqueda: ins.busqueda, busquedaEn: ins.busqueda_en, cantidad: 1, minDuracion: 3,
          usados: usadosApoyo, estricto: true, soloPropios: true,
        }).catch(() => [])
        if (!v) continue
        usadosApoyo.add(claveFondo(v))
        const url = await urlParaFabrica(admin, v)
        if (!url) continue
        await marcarUso(admin, v)
        lista.push({ inicio: ins.inicio, fin: ins.fin, video_url: url })
      }
      apoyos.push(lista)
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
          inserciones: apoyos[i],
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
          // Sin `cierre`: la fábrica pega el cierre con el logo animado («Consulta presencial y virtual» y la web).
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
  const cuerpo = await req.json().catch(() => null)
  // La fábrica de contenidos (historias) avisa con tipo 'piezas'; la de reels, con clips.
  if ((cuerpo as { tipo?: unknown } | null)?.tipo === 'piezas') return await avisoPiezas(req, admin, cuerpo)
  const a = leerAviso(cuerpo)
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

// ── Piezas: historia, reel, publicación y carrusel (fábrica de contenidos de la VPS) ──

async function pedirPieza(apiKey: string, formato: FormatoPieza, mensaje: string): Promise<string | null> {
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-${formato}`, OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar',
      'X-Title': 'MR Abogado Contenidos',
    },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [{ role: 'system', content: piezaSystem(formato) }, { role: 'user', content: mensaje }],
      max_tokens: formato === 'carrusel' ? 2600 : formato === 'historia' ? 1200 : 2000,
      reasoning: RAZONAMIENTO_BAJO,
      response_format: { type: 'json_object' },
    }),
  })
  if (!res.ok) {
    console.error(`[${FUNCTION_NAME}] IA ${formato} ${res.status}:`, (await res.text().catch(() => '')).slice(0, 300))
    return null
  }
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  return d.choices?.[0]?.message?.content ?? null
}

interface PedidoPieza {
  texto?: string
  contexto?: string
  formato?: string
  con_voz?: boolean
  /** Texto de la publicación escrito por el equipo: si viene, se usa tal cual en vez del de la IA. */
  caption?: string
  /** Fondo ya elegido (propuestas): se vuelve a pedir por su id en vez de buscar. */
  fondo?: { tipo?: string; id?: string; proveedor?: string } | null
  /** Fecha y hora sugeridas (propuestas): quedan en el borrador para programarlo con un toque. */
  publicar_el?: string | null
  publicar_hora?: string | null
  /** Estilo de dibujo para el fondo (estilos-visuales.ts) o 'variar'; sin él, foto del banco o de stock. */
  estilo_visual?: string
}

/**
 * 'pieza' (y 'historia', que es la pieza con formato historia): la IA escribe los textos a partir del material,
 * se busca el video de fondo en Pixabay, queda un borrador en Contenidos (instagram_formato = formato,
 * reel_estado 'procesando') y la VPS arma el video o las placas.
 */
async function pieza(req: Request, admin: Admin, autorId: string, body: PedidoPieza) {
  const formato: FormatoPieza = esFormato(body.formato) ? body.formato : 'historia'
  const nombre = NOMBRE_FORMATO[formato]
  const material = String(body.texto ?? '').trim()
  if (material.length < 15) return json(req, { error: 'Falta el material: al menos una frase con el dato.' }, 400)
  const captionPropio = llevaCaption(formato) ? String(body.caption ?? '').trim().slice(0, 2000) : ''

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  const contenidosUrl = (Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')
  const fabricaToken = Deno.env.get('FABRICA_REELS_TOKEN') // la fábrica de contenidos usa el mismo token
  const secretoAviso = Deno.env.get('FABRICA_REELS_CALLBACK_SECRET')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  if (!fabricaToken || !secretoAviso) return json(req, { error: 'La fábrica no está configurada (FABRICA_REELS_TOKEN / FABRICA_REELS_CALLBACK_SECRET)' }, 500)

  const mensaje = [
    `Material:\n\n${material.slice(0, 8000)}`,
    body.contexto ? `Indicación: ${String(body.contexto).slice(0, 500)}` : '',
    captionPropio ? 'El texto de la publicación ya lo escribió el estudio: en "caption" devolvé una cadena vacía.' : '',
  ].filter(Boolean).join('\n\n')
  const system = piezaSystem(formato)
  const inputBytes = estimateBytes(system + mensaje)
  const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)

  const salida = await pedirPieza(apiKey, formato, mensaje)
  logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
  const v = validarPieza(formato, salida)
  if (!v.ok) return json(req, { error: v.motivo }, 422)
  const h = v.h
  if (captionPropio) h.caption = captionPropio
  // Si el texto propio ya trae hashtags, no se suman los de la IA.
  if (captionPropio && /(^|\s)#[\p{L}\p{N}_]+/u.test(captionPropio)) h.hashtags = ''

  // Fondo: video (historia, reel) o foto (placas). Si la propuesta ya trae uno elegido, se vuelve a pedir por su
  // id; si no, el candidato que mejor combina con la búsqueda (inglés y castellano) y no se usó en 45 días.
  // Si falla, la pieza sale con el fondo de la marca.
  const tipoFondo: TipoFondo = esVideo(formato) ? 'video' : 'foto'
  // Estilo de dibujo: el fondo es un dibujo con IA (gratis con Cloudflare) en vez de foto o video.
  let estiloDibujo: IdEstiloVisual | null = null
  if (body.estilo_visual && body.estilo_visual !== 'foto' && iaImagenesDisponible()) {
    const { data: previos } = body.estilo_visual === 'variar'
      ? await admin.from('contenidos').select('notas_internas').eq('categoria', 'instagram')
        .like('notas_internas', '%Estilo de dibujo:%').order('created_at', { ascending: false }).limit(6)
      : { data: [] }
    const ultimos = ((previos ?? []) as { notas_internas: string | null }[])
      .map((p) => /Estilo de dibujo: [^(]*\((\w+)\)/.exec(p.notas_internas ?? '')?.[1] ?? '').filter(Boolean)
    estiloDibujo = elegirEstilo(body.estilo_visual, ultimos)
  }
  let fondo: FondoStock | null = null
  if (!estiloDibujo) try {
    const elegido = body.fondo
    if (elegido?.id && (elegido.tipo === 'video' || elegido.tipo === 'foto') && (elegido.tipo === 'video' || !esVideo(formato))) {
      fondo = await fondoPorId(admin, elegido.tipo, String(elegido.id), elegido.proveedor)
    }
    if (!fondo) {
      fondo = (await candidatosFondo(admin, {
        tipo: tipoFondo, busqueda: h.busqueda, busquedaEn: h.busqueda_en, cantidad: 1, minDuracion: esVideo(formato) ? 6 : 3,
      }))[0] ?? null
    }
  } catch (e) {
    console.warn(`[${FUNCTION_NAME}] stock «${h.busqueda}»:`, e instanceof Error ? e.message : e)
  }
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.publicar_el ?? '')) ? String(body.publicar_el) : null
  const hora = /^\d{2}:\d{2}/.test(String(body.publicar_hora ?? '')) ? String(body.publicar_hora).slice(0, 5) : null

  const conVoz = esVideo(formato) && body.con_voz === true && !!h.locucion
  const placas = placasDe(h)
  const notas = [
    h.por_que,
    estiloDibujo ? `Estilo de dibujo: ${ESTILOS_VISUALES[estiloDibujo].nombre} (${estiloDibujo}).` : '',
    conVoz ? `Voz (Daniela): «${h.locucion}»` : esVideo(formato) && body.con_voz ? 'Se pidió con voz, pero la IA no escribió una locución que sirva: va sin voz.' : '',
    llevaCaption(formato) ? `Texto de las placas:\n${textoPlaca(h)}` : '',
    captionPropio ? 'El texto de la publicación lo escribió el estudio.' : '',
    estiloDibujo ? '' : fondo
      ? `${esVideo(formato) ? 'Video de fondo' : fondo.tipo === 'foto' ? 'Foto de la primera placa' : 'Foto de la primera placa (cuadro de un video)'}: ${fondo.proveedor === 'estudio' ? `banco del estudio${fondo.pagina ? ` (${fondo.pagina})` : ''}` : `${fondo.autor} en Pixabay (${fondo.pagina})`}.`
      : esVideo(formato) ? 'Sin video de fondo: va el fondo de la marca.' : 'Sin foto: va el fondo de la marca.',
    `Búsqueda del fondo: ${h.busqueda}${h.busqueda_en ? ` / ${h.busqueda_en}` : ''}.`,
  ].filter(Boolean).join('\n\n')
  const { data: fila, error: iErr } = await admin.from('contenidos').insert({
    titulo: h.titulo,
    categoria: 'instagram',
    estado: 'borrador',
    // Historias: el texto de la placa (no llevan texto de publicación). El resto: el texto de la publicación.
    cuerpo: llevaCaption(formato) ? h.caption : textoPlaca(h),
    hashtags: h.hashtags || null,
    notas_internas: notas,
    created_by: autorId,
    reel_estado: 'procesando',
    instagram_formato: formato,
    fondo_stock: fondo ? claveFondo(fondo) : null,
    publicar_el: fecha,
    publicar_hora: fecha ? hora : null,
  }).select('id').single()
  if (iErr || !fila) return json(req, { error: `No se pudo crear el borrador: ${iErr?.message}` }, 500)
  const id = (fila as { id: string }).id

  const marcarError = async (motivo: string) => {
    await admin.from('contenidos').update({
      reel_estado: 'error',
      notas_internas: `${notas}\n\nNo se pudo armar ${nombre.articulo} ${nombre.nombre}: ${motivo}`.slice(0, 5000),
    }).eq('id', id)
  }

  try {
    const rutas = rutasPieza(id)
    const subida = async (ruta: string) => {
      const { data, error } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUploadUrl(ruta, { upsert: true })
      if (error || !data?.signedUrl) throw new Error(`no se pudo preparar la subida (${error?.message ?? 'sin link'})`)
      return data.signedUrl
    }
    // Los medios del banco del estudio van con link firmado.
    let fondoUrl = await urlParaFabrica(admin, fondo)
    await marcarUso(admin, fondo)
    // Estilo de dibujo: se dibuja la escena y va de fondo (en video, con un acercamiento lento que arma la VPS).
    let fondoDibujo = false
    if (estiloDibujo) {
      const img = await generarImagenIA(h.prompt_imagen || h.busqueda_en || h.titulo, 'ilustrado', estiloDibujo).catch(() => null)
      if (img) {
        const { mime, ext } = tipoImagen(img.bytes)
        const ruta = `piezas/${id}/fondo.${ext}`
        const { error: upErr } = await admin.storage.from(HISTORIAS_BUCKET).upload(ruta, img.bytes, { contentType: mime, upsert: true })
        const { data: firma } = upErr ? { data: null } : await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(ruta, 6 * 3600)
        if (firma?.signedUrl) { fondoUrl = firma.signedUrl; fondoDibujo = true }
      }
    }
    let piezaVps: Record<string, unknown>
    if (esVideo(formato)) {
      const [video, portada] = await Promise.all([subida(rutas.video), subida(rutas.portada)])
      piezaVps = {
        id,
        plantilla: PLANTILLA_HISTORIA,
        variables: { eyebrow: h.eyebrow, titulo: h.titulo, cuerpo: h.cuerpo, fuente: h.fuente, cierre: h.cierre, formato },
        fondo_url: fondoUrl,
        fondo_tipo: fondoDibujo ? 'imagen' : undefined,
        voz: conVoz ? { texto: h.locucion } : undefined,
        subir_video_a: video,
        subir_portada_a: portada,
      }
    } else {
      const urls = await Promise.all(placas.map((_, i) => subida(rutas.placa(i + 1))))
      piezaVps = {
        id,
        tipo: 'imagenes',
        plantilla: PLANTILLA_PLACA,
        comunes: { eyebrow: h.eyebrow },
        placas: placas.map((p, i) => ({ ...p, subir_a: urls[i] })),
        fondo_url: fondoUrl,
        fondo_tipo: fondoDibujo ? 'foto' : fondo?.tipo,
      }
    }
    const respuesta = await fetch(`${contenidosUrl}/piezas`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fabricaToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        piezas: [piezaVps],
        avisar_a: `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/${FUNCTION_NAME}`,
        avisar_secreto: secretoAviso,
      }),
      signal: AbortSignal.timeout(20_000),
    })
    const r = await respuesta.json().catch(() => ({})) as { trabajo?: string; en_cola?: number; error?: string }
    if (respuesta.status !== 202 || !r.trabajo) throw new Error(`la fábrica rechazó el pedido (${respuesta.status}${r.error ? `: ${r.error}` : ''})`)
    console.log(`[${FUNCTION_NAME}] ${formato} ${id} pedido (trabajo ${r.trabajo})`)
    return json(req, {
      contenido: id, trabajo: r.trabajo, en_cola: r.en_cola ?? null, formato,
      textos: {
        eyebrow: h.eyebrow, titulo: h.titulo, cuerpo: h.cuerpo, fuente: h.fuente, locucion: conVoz ? h.locucion : null,
        caption: llevaCaption(formato) ? h.caption : null, hashtags: h.hashtags || null, placas: placas.length || null,
      },
      fondo: fondo ? { autor: fondo.autor, pagina: fondo.pagina } : null,
    })
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    await marcarError(motivo)
    return json(req, { error: `No se pudo pedir ${nombre.articulo} ${nombre.nombre} a la fábrica: ${motivo}. El texto quedó como borrador.`, contenido: id }, 502)
  }
}

/**
 * Bot de contenidos (TELEGRAM_BOT_TOKEN), por el que llegan a Marco las propuestas y las piezas. Sus botones
 * (Hacer, Programar, Descartar: callbacks cp_* y pz_*) los atiende telegram-contenido-webhook.
 */
function botContenidos(): { token: string; chat: number; botones: boolean } | null {
  const chat = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '')
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  return chat && token ? { token, chat, botones: true } : null
}

const BOTON_CONTENIDOS: TgButton = { text: 'Abrir Contenidos', url: `${APP_URL}/contenidos` }

/** Telegram con fotos (publicación: una; carrusel: el álbum) o el video, y si no se puede, solo el texto. */
async function avisarPorTelegram(
  botToken: string, chat: number, texto: string, medio: { video?: string; fotos?: string[] },
  teclado: TgButton[][] = [[BOTON_CONTENIDOS]],
): Promise<void> {
  const boton = { inline_keyboard: teclado }
  const tg = (metodo: string, cuerpo: unknown) => fetch(`https://api.telegram.org/bot${botToken}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  }).then((r) => r.ok).catch(() => false)

  if (medio.video) {
    if (await tg('sendVideo', { chat_id: chat, video: medio.video, caption: texto, supports_streaming: true, reply_markup: boton })) return
  } else if (medio.fotos?.length === 1) {
    if (await tg('sendPhoto', { chat_id: chat, photo: medio.fotos[0], caption: texto, reply_markup: boton })) return
  } else if (medio.fotos && medio.fotos.length > 1) {
    // Los álbumes no llevan botones: el botón va en un mensaje aparte.
    const album = medio.fotos.slice(0, 10).map((url, i) => ({ type: 'photo', media: url, ...(i === 0 ? { caption: texto } : {}) }))
    if (await tg('sendMediaGroup', { chat_id: chat, media: album })) {
      await tgSendKb(botToken, chat, 'Para programarlo o descartarlo:', teclado)
      return
    }
  }
  await tgSendKb(botToken, chat, texto, teclado)
}

/** Aviso de la fábrica de contenidos: guarda el video o las placas de cada pieza y avisa a Marco con la pieza adjunta. */
async function avisoPiezas(req: Request, admin: Admin, cuerpo: unknown) {
  const a = leerAvisoPiezas(cuerpo)
  if (!a) return json(req, { error: 'Aviso inválido' }, 400)
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const bot = botContenidos()
  let listos = 0

  for (const p of a.piezas) {
    // Solo las que siguen esperando (si la fábrica repite el aviso, no se duplica nada).
    const { data } = await admin.from('contenidos')
      .select('id, titulo, notas_internas, created_by, instagram_formato, publicar_el, publicar_hora')
      .eq('id', p.id).eq('reel_estado', 'procesando').maybeSingle()
    const c = data as {
      id: string; titulo: string; notas_internas: string | null; created_by: string; instagram_formato: string | null
      publicar_el: string | null; publicar_hora: string | null
    } | null
    if (!c) continue
    const formato: FormatoPieza = esFormato(c.instagram_formato) ? c.instagram_formato : 'historia'
    const nombre = NOMBRE_FORMATO[formato]
    const rutas = rutasPieza(p.id)
    // Las historias de antes del 30/11/2026 (historias/<id>.mp4) ya están avisadas: acá llegan solo las nuevas.
    const placas = esVideo(formato) ? [] : Array.from({ length: Math.max(1, p.placas ?? 1) }, (_, i) => rutas.placa(i + 1))

    let listo = p.listo
    if (listo) {
      const cambios: Record<string, unknown> = { reel_estado: 'listo', instagram_error: null }
      if (esVideo(formato)) {
        cambios.video_url = urlStorage(SUPABASE_URL, HISTORIAS_BUCKET, rutas.video)
        cambios.imagen_url = urlStorage(SUPABASE_URL, HISTORIAS_BUCKET, rutas.portada)
      } else {
        cambios.imagen_url = urlStorage(SUPABASE_URL, HISTORIAS_BUCKET, placas[0])
        if (formato === 'carrusel') cambios.imagenes = placas.map((r) => urlStorage(SUPABASE_URL, HISTORIAS_BUCKET, r))
      }
      const { error } = await admin.from('contenidos').update(cambios).eq('id', p.id).eq('reel_estado', 'procesando')
      if (error) { console.error(`[${FUNCTION_NAME}] ${formato} ${p.id}:`, error.message); listo = false }
      else listos++
    }
    if (!listo) {
      await admin.from('contenidos').update({
        reel_estado: 'error',
        notas_internas: `${c.notas_internas ?? ''}\n\nLa fábrica no pudo armar ${nombre.articulo} ${nombre.nombre}: ${p.error ?? 'no se pudo guardar'}`.trim().slice(0, 5000),
      }).eq('id', p.id).eq('reel_estado', 'procesando')
    }

    // Si salió de una propuesta, queda hecha (o con el error).
    await admin.from('contenido_propuestas').update({
      estado: listo ? 'hecha' : 'error', error: listo ? null : (p.error ?? 'no se pudo guardar').slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq('contenido_id', p.id).eq('estado', 'en_fabrica')

    const Nombre = nombre.nombre[0].toUpperCase() + nombre.nombre.slice(1)
    const extra = formato === 'carrusel' && placas.length ? ` (${placas.length} placas)` : ''
    const cuando = c.publicar_el ? diaCorto(c.publicar_el, (c.publicar_hora ?? '10:00').slice(0, 5)) : null
    const texto = listo
      ? `${Nombre} ${nombre.listo} para revisar${extra}: «${c.titulo}».${cuando ? ` Fecha sugerida: ${cuando}.` : ''} Está en Contenidos como borrador.`
      : `No se pudo armar ${nombre.articulo} ${nombre.nombre} «${c.titulo}»: ${p.error ?? 'no se pudo guardar'}`
    // A Marco, con la pieza para verla desde el teléfono y, con el bot de escritos, los botones para programarla.
    const teclado: TgButton[][] = listo && bot?.botones
      ? [
        [
          { text: cuando ? `Programar ${cuando}` : 'Programar (próximo día hábil)', callback_data: `pz_prog:${p.id}` },
          { text: 'Descartar', callback_data: `pz_no:${p.id}` },
        ],
        [BOTON_CONTENIDOS],
      ]
      : [[BOTON_CONTENIDOS]]
    if (bot) {
      const medio: { video?: string; fotos?: string[] } = {}
      if (listo) {
        const firmar = async (ruta: string) =>
          (await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(ruta, 3600)).data?.signedUrl ?? null
        if (esVideo(formato)) medio.video = (await firmar(rutas.video)) ?? undefined
        else medio.fotos = (await Promise.all(placas.map(firmar))).filter((u): u is string => !!u)
      }
      await avisarPorTelegram(bot.token, bot.chat, texto, medio, teclado)
    }
    const { error: alErr } = await admin.from('alertas').insert({
      tipo: 'SISTEMA',
      titulo: (listo ? `${Nombre} ${nombre.listo}: ${c.titulo}` : `No se pudo armar ${nombre.articulo} ${nombre.nombre} ${c.titulo}`).slice(0, 200),
      mensaje: texto,
      destinatario_id: c.created_by,
      prioridad: 'MEDIA',
      payload: { origen: 'piezas', formato, trabajo: a.trabajo, contenido: p.id },
    })
    if (alErr) console.error(`[${FUNCTION_NAME}] alerta pieza:`, alErr.message)
  }

  console.log(`[${FUNCTION_NAME}] aviso piezas ${a.trabajo}: ${listos}/${a.piezas.length} listas`)
  return json(req, { ok: true, listos })
}

// ── Video por escenas (reel de 45 a 90 s con la voz de Daniela) ──────────────

interface VisualVps { tipo: 'video' | 'imagen'; url: string }

/**
 * El fondo de cada escena. Sin bancos de stock: no acompañaban lo que se dice (prueba del 30/11/2026). Ilustrado: un
 * dibujo con IA por escena. Real: video o foto del banco del estudio que coincida con lo buscado; si no hay, imagen con
 * IA de Cloudflare; si tampoco, el fondo de la marca (los subtítulos grandes alcanzan). Las imágenes con IA quedan en piezas/<contenido>/escena-<n>.
 */
async function fondosDeEscenas(
  admin: Admin, contenidoId: string, g: GuionVideo, estilo: 'ilustrado' | 'real', estiloVisual?: IdEstiloVisual,
) {
  const usados = await fondosUsados(admin).catch(() => new Set<string>())
  const visuales: (VisualVps | null)[] = g.escenas.map(() => null)
  const detalle: string[] = g.escenas.map(() => '')
  const paraIA: number[] = []
  /** Ruta en Storage del dibujo de cada escena (para animarlo). */
  const rutasIA: (string | null)[] = g.escenas.map(() => null)
  let primerStock: FondoStock | null = null
  const ilustrado = estilo === 'ilustrado'

  for (const [i, e] of g.escenas.entries()) {
    // Ilustrado: todas las escenas son dibujos (el mismo estilo de principio a fin).
    if (ilustrado || (e.visual === 'ia' && iaImagenesDisponible() && e.prompt_imagen)) { paraIA.push(i); continue }
    const [v] = await candidatosFondo(admin, {
      tipo: 'video', busqueda: e.busqueda, busquedaEn: e.busqueda_en, cantidad: 1, minDuracion: 4, usados, estricto: true,
      soloPropios: true,
    })
    if (v) {
      usados.add(claveFondo(v))
      primerStock ??= v
      const url = await urlParaFabrica(admin, v)
      if (!url) continue
      await marcarUso(admin, v)
      visuales[i] = { tipo: v.tipo === 'foto' ? 'imagen' : 'video', url }
      detalle[i] = v.proveedor === 'estudio' ? `banco del estudio (${v.pagina || v.id})` : `video de ${v.autor} en Pixabay (${v.pagina})`
    } else if (iaImagenesDisponible() && e.prompt_imagen) paraIA.push(i)
  }

  // Imágenes con IA, de a tres a la vez.
  for (let k = 0; k < paraIA.length; k += 3) {
    await Promise.all(paraIA.slice(k, k + 3).map(async (i) => {
      const pedido = g.escenas[i].prompt_imagen || g.escenas[i].busqueda_en || g.escenas[i].locucion
      const img = await generarImagenIA(pedido, ilustrado ? 'ilustrado' : 'foto', estiloVisual).catch(() => null)
      if (!img) return
      const { mime, ext } = tipoImagen(img.bytes)
      const ruta = `piezas/${contenidoId}/escena-${i + 1}.${ext}`
      const { error } = await admin.storage.from(HISTORIAS_BUCKET).upload(ruta, img.bytes, { contentType: mime, upsert: true })
      if (error) { console.warn(`[${FUNCTION_NAME}] imagen IA ${i + 1}:`, error.message); return }
      const { data } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(ruta, 6 * 3600)
      if (!data?.signedUrl) return
      visuales[i] = { tipo: 'imagen', url: data.signedUrl }
      rutasIA[i] = ruta
      detalle[i] = `${ilustrado ? 'dibujo' : 'imagen'} con IA (${img.modelo.startsWith('@cf/') ? 'Cloudflare' : 'OpenRouter'}, ${img.modelo.split('/').pop()})`
    }))
  }

  // Lo que quedó sin fondo: foto de stock (en el ilustrado, el fondo de la marca, para no mezclar estilos).
  for (const [i, e] of g.escenas.entries()) {
    if (visuales[i]) continue
    if (ilustrado) { detalle[i] = 'fondo de la marca (no salió el dibujo)'; continue }
    const [f] = await candidatosFondo(admin, {
      tipo: 'foto', busqueda: e.busqueda, busquedaEn: e.busqueda_en, cantidad: 1, usados, estricto: true, soloPropios: true,
    })
    if (f) {
      usados.add(claveFondo(f))
      const url = await urlParaFabrica(admin, f)
      if (!url) continue
      await marcarUso(admin, f)
      visuales[i] = { tipo: f.tipo === 'foto' ? 'imagen' : 'video', url }
      detalle[i] = f.proveedor === 'estudio' ? `banco del estudio (${f.pagina || f.id})` : `foto de ${f.autor} en Pixabay (${f.pagina})`
    } else detalle[i] = 'fondo de la marca'
  }
  return { visuales, detalle, primerStock, rutasIA }
}

/** 'video': reel de 45 a 90 s por escenas a partir de un texto. Queda un borrador (formato reel) y la VPS lo arma. */
async function video(
  req: Request, admin: Admin, autorId: string,
  body: {
    texto?: string; contexto?: string; publicar_el?: string | null; publicar_hora?: string | null; estilo?: string
    animar?: boolean; estilo_visual?: string
  },
) {
  // Ilustrado (dibujos con IA, como los reels que se ven en todos lados) si hay IA de imágenes; si no, real (banco del
  // estudio). Ilustrado y con animar (por defecto, salvo IA_ANIMAR=no): cada dibujo se anima con IA antes de armar.
  const estilo: 'ilustrado' | 'real' = body.estilo === 'real' || !iaImagenesDisponible() ? 'real' : 'ilustrado'
  const animar = estilo === 'ilustrado' && body.animar !== false && Deno.env.get('IA_ANIMAR') !== 'no'
  // Estilo de dibujo (estilos-visuales.ts). 'variar': uno distinto de los últimos videos (queda en las notas).
  let estiloVisual: IdEstiloVisual = 'plano'
  if (estilo === 'ilustrado') {
    const { data: previos } = body.estilo_visual === 'variar'
      ? await admin.from('contenidos').select('notas_internas').eq('categoria', 'instagram')
        .like('notas_internas', '%Estilo de dibujo:%').order('created_at', { ascending: false }).limit(6)
      : { data: [] }
    const ultimos = ((previos ?? []) as { notas_internas: string | null }[])
      .map((p) => /Estilo de dibujo: [^(]*\((\w+)\)/.exec(p.notas_internas ?? '')?.[1] ?? '').filter(Boolean)
    estiloVisual = elegirEstilo(body.estilo_visual, ultimos)
  }
  const notaEstilo = estilo === 'ilustrado' ? `Estilo de dibujo: ${ESTILOS_VISUALES[estiloVisual].nombre} (${estiloVisual}).` : ''
  const material = String(body.texto ?? '').trim()
  if (material.length < 40) return json(req, { error: 'Para un video largo hace falta más material: al menos un párrafo.' }, 400)
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  const contenidosUrl = (Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')
  const fabricaToken = Deno.env.get('FABRICA_REELS_TOKEN')
  const secretoAviso = Deno.env.get('FABRICA_REELS_CALLBACK_SECRET')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  if (!fabricaToken || !secretoAviso) return json(req, { error: 'La fábrica no está configurada' }, 500)

  const mensaje = [`Material:\n\n${material.slice(0, 10000)}`, body.contexto ? `Indicación: ${String(body.contexto).slice(0, 500)}` : '']
    .filter(Boolean).join('\n\n')
  const inputBytes = estimateBytes(VIDEO_SYSTEM + mensaje)
  const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-video`, OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
    },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [{ role: 'system', content: VIDEO_SYSTEM }, { role: 'user', content: mensaje }],
      max_tokens: 4000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
    }),
  })
  logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!res.ok) return json(req, { error: 'La IA no respondió. Probá de nuevo en un rato.' }, 502)
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  const v = validarGuionVideo(d.choices?.[0]?.message?.content ?? null)
  if (!v.ok) return json(req, { error: v.motivo }, 422)
  const g = v.g
  const caption = g.caption.length >= 60 ? g.caption : `${g.titulo}\n\n${g.escenas.map((e) => e.locucion).join(' ')}`.slice(0, 1800)

  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.publicar_el ?? '')) ? String(body.publicar_el) : null
  const hora = /^\d{2}:\d{2}/.test(String(body.publicar_hora ?? '')) ? String(body.publicar_hora).slice(0, 5) : null
  const { data: fila, error: iErr } = await admin.from('contenidos').insert({
    titulo: g.titulo, categoria: 'instagram', estado: 'borrador', cuerpo: caption, hashtags: g.hashtags || null,
    notas_internas: [g.por_que, notaEstilo, `Guion (voz de Daniela):\n${guionTexto(g)}`].filter(Boolean).join('\n\n'),
    created_by: autorId, reel_estado: 'procesando', instagram_formato: 'reel',
    publicar_el: fecha, publicar_hora: fecha ? hora : null,
  }).select('id').single()
  if (iErr || !fila) return json(req, { error: `No se pudo crear el borrador: ${iErr?.message}` }, 500)
  const id = (fila as { id: string }).id

  try {
    const { visuales, detalle, primerStock, rutasIA } = await fondosDeEscenas(admin, id, g, estilo, estiloVisual)
    const rutas = rutasPieza(id)
    const subida = async (ruta: string) => {
      const { data, error } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUploadUrl(ruta, { upsert: true })
      if (error || !data?.signedUrl) throw new Error(`no se pudo preparar la subida (${error?.message ?? 'sin link'})`)
      return data.signedUrl
    }
    const [subirVideo, subirPortada] = await Promise.all([subida(rutas.video), subida(rutas.portada)])
    await admin.from('contenidos').update({
      fondo_stock: primerStock ? claveFondo(primerStock) : null,
      notas_internas: [g.por_que, notaEstilo, `Guion (voz de Daniela):\n${guionTexto(g)}`,
        `Fondos:\n${detalle.map((x, i) => `${i + 1}. ${x}`).join('\n')}`].filter(Boolean).join('\n\n').slice(0, 5000),
    }).eq('id', id)

    const pieza: PiezaEscenas = {
      id, tipo: 'escenas', titulo: g.titulo, subtitulos: 'grandes',
      escenas: g.escenas.map((e, i) => ({ texto: e.locucion, visual: visuales[i] ?? undefined })),
      subir_video_a: subirVideo, subir_portada_a: subirPortada,
    }
    const ia = visuales.filter((x) => x?.tipo === 'imagen' && x.url.includes('.supabase.co')).length

    // Animar: una animación por dibujo; el video se arma cuando estén (cron video-animaciones).
    if (animar) {
      const pedidos = await Promise.all(g.escenas.map(async (e, i) => {
        const ruta = rutasIA[i]
        if (!ruta) return null
        const { data } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(ruta, 3600)
        if (!data?.signedUrl) return null
        const duracion = duracionAnimacion(e.locucion)
        const r = await iniciarAnimacion(data.signedUrl, e.prompt_imagen || e.locucion, { duracion, estiloVisual }).catch(() => null)
        return r && 'id' in r ? { i, job: r.id, estado: 'pendiente', duracion } : null
      }))
      const escenasAnim = pedidos.filter((x): x is NonNullable<typeof x> => !!x)
      if (escenasAnim.length) {
        const { error } = await admin.from('video_animaciones').insert({ contenido_id: id, pieza, escenas: escenasAnim })
        if (!error) {
          console.log(`[${FUNCTION_NAME}] video ${id}: ${escenasAnim.length}/${g.escenas.length} escenas animándose`)
          return json(req, {
            contenido: id, trabajo: null, formato: 'reel', animando: escenasAnim.length,
            textos: { titulo: g.titulo, escenas: g.escenas.length, caption },
            fondos: { escenas: g.escenas.length, con_ia: ia, cloudflare: cloudflareConfigurado(), estilo, estilo_visual: estiloVisual },
          })
        }
        console.warn(`[${FUNCTION_NAME}] video ${id}: no se guardaron las animaciones (${error.message}); va sin animar`)
      }
    }

    const r = await mandarEscenas(pieza)
    console.log(`[${FUNCTION_NAME}] video ${id}: ${g.escenas.length} escenas (${ia} con IA), trabajo ${r.trabajo}`)
    return json(req, {
      contenido: id, trabajo: r.trabajo, formato: 'reel',
      textos: { titulo: g.titulo, escenas: g.escenas.length, caption },
      fondos: { escenas: g.escenas.length, con_ia: ia, cloudflare: cloudflareConfigurado(), estilo, estilo_visual: estiloVisual },
    })
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    await admin.from('contenidos').update({ reel_estado: 'error', notas_internas: `No se pudo armar el video: ${motivo}` }).eq('id', id)
    return json(req, { error: `No se pudo pedir el video a la fábrica: ${motivo}. El guion quedó como borrador.`, contenido: id }, 502)
  }
}

/** Pedido de un video por escenas para la fábrica de contenidos (pieza tipo 'escenas'). */
interface PiezaEscenas {
  id: string; tipo: 'escenas'; titulo: string; subtitulos: 'grandes'
  escenas: { texto: string; visual?: VisualVps & { sostener?: boolean } }[]
  subir_video_a: string; subir_portada_a: string
}

/** Manda el video por escenas a la VPS. Devuelve el trabajo o tira error. */
async function mandarEscenas(pieza: PiezaEscenas): Promise<{ trabajo: string }> {
  const contenidosUrl = (Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')
  const respuesta = await fetch(`${contenidosUrl}/piezas`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('FABRICA_REELS_TOKEN') ?? ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      piezas: [pieza],
      avisar_a: `${(Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')}/functions/v1/${FUNCTION_NAME}`,
      avisar_secreto: Deno.env.get('FABRICA_REELS_CALLBACK_SECRET') ?? '',
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const r = await respuesta.json().catch(() => ({})) as { trabajo?: string; error?: string }
  if (respuesta.status !== 202 || !r.trabajo) throw new Error(`la fábrica rechazó el pedido (${respuesta.status}${r.error ? `: ${r.error}` : ''})`)
  return { trabajo: r.trabajo }
}

/** Duración del clip animado según lo que dura la voz (~2,4 palabras por segundo): 4, 6 u 8 s. */
function duracionAnimacion(locucion: string): number {
  const segundos = locucion.split(/\s+/).filter(Boolean).length / 2.4 + 0.4
  return segundos <= 4 ? 4 : segundos <= 6 ? 6 : 8
}

/** Después de este lapso se arma el video con lo que haya (las que no terminaron, con el dibujo quieto). */
const ANIMACION_ESPERA_MAX_MIN = 15

/**
 * 'animaciones' (cron video-animaciones, cada minuto): junta las animaciones que terminaron, las guarda en Storage y,
 * cuando están todas (o pasó ANIMACION_ESPERA_MAX_MIN), manda el video a la VPS con los clips animados.
 */
async function animaciones(req: Request, admin: Admin) {
  const { data } = await admin.from('video_animaciones').select('contenido_id, pieza, escenas, created_at')
    .eq('estado', 'animando').order('created_at', { ascending: true }).limit(4)
  const filas = (data ?? []) as {
    contenido_id: string; pieza: PiezaEscenas; created_at: string
    escenas: { i: number; job: string; estado: string; ruta?: string; duracion: number }[]
  }[]
  const resultado: Record<string, string> = {}
  for (const f of filas) {
    for (const e of f.escenas) {
      if (e.estado !== 'pendiente') continue
      const st = await estadoAnimacion(e.job, 'animar-escena').catch(() => ({ estado: 'pending' }))
      if (st.estado === 'completed') {
        const bytes = await bajarAnimacion(e.job)
        const ruta = `piezas/${f.contenido_id}/escena-${e.i + 1}-anim.mp4`
        const subida = bytes ? await admin.storage.from(HISTORIAS_BUCKET).upload(ruta, bytes, { contentType: 'video/mp4', upsert: true }) : null
        if (bytes && !subida?.error) { e.estado = 'listo'; e.ruta = ruta } else e.estado = 'fallo'
      } else if (['failed', 'cancelled', 'expired'].includes(st.estado)) e.estado = 'fallo'
    }
    const pendientes = f.escenas.filter((e) => e.estado === 'pendiente').length
    const vencido = Date.now() - new Date(f.created_at).getTime() > ANIMACION_ESPERA_MAX_MIN * 60_000
    if (pendientes && !vencido) {
      await admin.from('video_animaciones').update({ escenas: f.escenas, updated_at: new Date().toISOString() }).eq('contenido_id', f.contenido_id)
      resultado[f.contenido_id] = `esperando ${pendientes}`
      continue
    }
    // Todas listas (o se venció la espera): los clips animados reemplazan a los dibujos quietos.
    const pieza = f.pieza
    for (const e of f.escenas) {
      if (e.estado !== 'listo' || !e.ruta || !pieza.escenas[e.i]) continue
      const { data: firma } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(e.ruta, 6 * 3600)
      if (firma?.signedUrl) pieza.escenas[e.i].visual = { tipo: 'video', url: firma.signedUrl, sostener: true }
    }
    // Los dibujos quietos que quedan: link fresco (los de la pieza guardada pueden haber vencido).
    for (const [i, esc] of pieza.escenas.entries()) {
      if (esc.visual?.tipo !== 'imagen') continue
      const { data: lista } = await admin.storage.from(HISTORIAS_BUCKET).list(`piezas/${f.contenido_id}`, { search: `escena-${i + 1}.` })
      const nombre = ((lista ?? []) as { name: string }[]).find((o) => new RegExp(`^escena-${i + 1}\\.(jpg|png|webp)$`).test(o.name))?.name
      if (!nombre) continue
      const { data: firma } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(`piezas/${f.contenido_id}/${nombre}`, 6 * 3600)
      if (firma?.signedUrl) esc.visual = { tipo: 'imagen', url: firma.signedUrl }
    }
    const listos = f.escenas.filter((e) => e.estado === 'listo').length
    try {
      const r = await mandarEscenas(pieza)
      await admin.from('video_animaciones').update({ estado: 'enviado', escenas: f.escenas, updated_at: new Date().toISOString() }).eq('contenido_id', f.contenido_id)
      const { data: c } = await admin.from('contenidos').select('notas_internas').eq('id', f.contenido_id).maybeSingle()
      await admin.from('contenidos').update({
        notas_internas: `${(c as { notas_internas?: string } | null)?.notas_internas ?? ''}\n\nEscenas animadas con IA: ${listos} de ${pieza.escenas.length}.`.trim().slice(0, 5000),
      }).eq('id', f.contenido_id)
      resultado[f.contenido_id] = `enviado (${listos} animadas, trabajo ${r.trabajo})`
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e)
      await admin.from('video_animaciones').update({ estado: 'error', error: motivo.slice(0, 300), updated_at: new Date().toISOString() }).eq('contenido_id', f.contenido_id)
      await admin.from('contenidos').update({ reel_estado: 'error' }).eq('id', f.contenido_id)
      resultado[f.contenido_id] = `error: ${motivo}`
    }
  }
  if (filas.length) console.log(`[${FUNCTION_NAME}] animaciones: ${JSON.stringify(resultado)}`)
  return json(req, { ok: true, resultado })
}

// ── Propuestas (como Editorial: nada se fabrica hasta confirmarlas) ─────────

function extracto(s: string | null | undefined, max: number): string {
  return String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/[#*_>`|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

const TEMA_CONSULTA: Record<string, string> = {
  laboral_trabajador: 'laboral (trabajadores)', laboral_empleador: 'laboral (empleadores)', previsional: 'previsional',
  civil: 'civil', familia: 'familia', penal: 'penal', sucesiones: 'sucesiones', consumidor: 'consumidor',
}

/** Material para las propuestas. De las consultas se toman solo las áreas (cuántas de cada una), nunca datos de nadie. */
async function juntarFuentes(admin: Admin, hoy: string): Promise<FuentesPropuestas> {
  const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString()
  const [art, notas, ideas, cons, recientes, props] = await Promise.all([
    admin.from('editorial_articulos').select('titulo, bajada, cuerpo').in('estado', ['aprobado', 'publicado'])
      .order('updated_at', { ascending: false }).limit(5),
    admin.from('web_notas').select('titulo, bajada, cuerpo').eq('estado', 'publicada')
      .order('publicada_at', { ascending: false }).limit(5),
    admin.from('contenidos').select('titulo, cuerpo').eq('categoria', 'instagram').eq('estado', 'borrador')
      .is('deleted_at', null).is('imagen_url', null).is('video_url', null).is('reel_estado', null)
      .not('cuerpo', 'is', null).order('updated_at', { ascending: false }).limit(6),
    admin.from('consultas').select('areas_derecho, tipo_asunto').gte('created_at', hace(30)).limit(500),
    admin.from('contenidos').select('titulo').eq('categoria', 'instagram').is('deleted_at', null)
      .gte('created_at', hace(45)).order('created_at', { ascending: false }).limit(40),
    admin.from('contenido_propuestas').select('titulo').gte('created_at', hace(30)).neq('estado', 'error').limit(40),
  ])
  const material = (filas: unknown, max: number) => ((filas ?? []) as { titulo: string; bajada?: string | null; cuerpo?: string | null }[])
    .filter((f) => f.titulo)
    .map((f) => ({ titulo: f.titulo.slice(0, 160), texto: extracto([f.bajada, f.cuerpo].filter(Boolean).join(' — '), max) }))
  const cuenta = new Map<string, number>()
  for (const c of (cons.data ?? []) as { areas_derecho: string[] | null; tipo_asunto: string | null }[]) {
    const areas = c.areas_derecho?.length ? c.areas_derecho : c.tipo_asunto ? [c.tipo_asunto] : []
    for (const a of areas) {
      if (!a || a === 'otro') continue
      const tema = TEMA_CONSULTA[a] ?? a.replace(/_/g, ' ')
      cuenta.set(tema, (cuenta.get(tema) ?? 0) + 1)
    }
  }
  const titulos = [...((recientes.data ?? []) as { titulo: string }[]), ...((props.data ?? []) as { titulo: string }[])]
    .map((r) => r.titulo?.trim()).filter((t): t is string => !!t)
  return {
    hoy,
    articulos: material(art.data, 1400),
    notas: material(notas.data, 1400),
    ideas: material(ideas.data, 500),
    temasConsultas: [...cuenta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tema, n]) => ({ tema, n })),
    recientes: [...new Set(titulos)].slice(0, 50),
  }
}

interface PropuestaFila {
  id: string; formato: FormatoPieza; titulo: string; material: string; por_que: string | null; fuente: string | null
  con_voz: boolean; publicar_el: string | null; publicar_hora: string | null; fondos: FondoStock[]; fondo: FondoStock | null
  estado: string
}

/** Cada propuesta a Marco por Telegram, con la imagen del primer fondo y los botones Hacer / Descartar. */
async function avisarPropuestas(filas: PropuestaFila[]) {
  const bot = botContenidos()
  if (!bot || !filas.length) return
  await tgSendKb(bot.token, bot.chat,
    `Propuestas de Instagram (${filas.length}). Nada se arma hasta que toques «Hacer»; en Contenidos podés cambiar el texto, la fecha o el fondo antes.`,
    [[BOTON_CONTENIDOS]])
  for (const [i, f] of filas.entries()) {
    const texto = textoTelegramPropuesta({ ...f, por_que: f.por_que ?? '', fuente: f.fuente ?? '', publicar_el: f.publicar_el ?? '', publicar_hora: f.publicar_hora ?? '' }, i + 1, filas.length)
    const teclado: TgButton[][] = bot.botones
      ? [[{ text: 'Hacer', callback_data: `cp_si:${f.id}` }, { text: 'Descartar', callback_data: `cp_no:${f.id}` }]]
      : [[BOTON_CONTENIDOS]]
    const foto = f.fondos[0]?.vista || f.fondos[0]?.miniatura
    const ok = foto && await fetch(`https://api.telegram.org/bot${bot.token}/sendPhoto`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: bot.chat, photo: foto, caption: texto, reply_markup: { inline_keyboard: teclado } }),
    }).then((r) => r.ok).catch(() => false)
    if (!ok) await tgSendKb(bot.token, bot.chat, texto, teclado)
  }
}

/**
 * 'proponer': un lote de propuestas (el cron de lunes y jueves, o "Pedir propuestas" en Contenidos). Descarta las
 * que vencieron sin respuesta; el cron no propone si todavía hay un lote entero sin responder.
 */
async function proponer(req: Request, admin: Admin, autorId: string, origen: 'auto' | 'manual') {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  const ahora = new Date()
  const { fecha: hoy } = ahoraEnArgentina(ahora)

  await admin.from('contenido_propuestas').update({ estado: 'descartada', error: 'Venció sin respuesta', updated_at: ahora.toISOString() })
    .eq('estado', 'propuesta').lt('created_at', new Date(ahora.getTime() - DIAS_VENCE_PROPUESTA * 86_400_000).toISOString())
  if (origen === 'auto') {
    const { count } = await admin.from('contenido_propuestas').select('id', { count: 'exact', head: true }).eq('estado', 'propuesta')
    if ((count ?? 0) >= MEZCLA_LOTE.length) {
      console.log(`[${FUNCTION_NAME}] propuestas: hay ${count} sin responder, no se propone`)
      return json(req, { ok: true, lote: null, motivo: 'Hay propuestas sin responder' })
    }
  }

  const fuentes = await juntarFuentes(admin, hoy)
  const system = propuestasSystem()
  const mensaje = propuestasMensaje(fuentes)
  const inputBytes = estimateBytes(system + mensaje)
  const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-propuestas`, OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
    },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [{ role: 'system', content: system }, { role: 'user', content: mensaje }],
      max_tokens: 4000,
      reasoning: RAZONAMIENTO_BAJO,
      response_format: { type: 'json_object' },
    }),
  })
  logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!res.ok) {
    console.error(`[${FUNCTION_NAME}] IA propuestas ${res.status}:`, (await res.text().catch(() => '')).slice(0, 300))
    return json(req, { error: 'La IA no respondió. Probá de nuevo en un rato.' }, 502)
  }
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  const v = validarPropuestas(d.choices?.[0]?.message?.content ?? null, hoy)
  if (!v.ok) return json(req, { error: v.motivo }, 422)

  // Fondos para elegir: 4 por propuesta, sin repetir entre ellas ni con lo usado en 45 días.
  const usados = await fondosUsados(admin).catch(() => new Set<string>())
  const lote = ahora.toISOString()
  const filas: Record<string, unknown>[] = []
  for (const p of v.propuestas) {
    const fondos = await candidatosFondo(admin, {
      tipo: esVideo(p.formato) ? 'video' : 'foto', busqueda: p.busqueda, busquedaEn: p.busqueda_en, cantidad: 4,
      minDuracion: esVideo(p.formato) ? 6 : 3, usados,
    })
    for (const f of fondos.slice(0, 1)) usados.add(claveFondo(f))
    filas.push({
      lote, origen, formato: p.formato, titulo: p.titulo, material: p.material, por_que: p.por_que || null,
      fuente: p.fuente, con_voz: p.con_voz, publicar_el: p.publicar_el, publicar_hora: p.publicar_hora,
      busqueda: `${p.busqueda} / ${p.busqueda_en}`, fondos,
    })
  }
  const { data: guardadas, error } = await admin.from('contenido_propuestas').insert(filas)
    .select('id, formato, titulo, material, por_que, fuente, con_voz, publicar_el, publicar_hora, fondos, fondo, estado')
  if (error) return json(req, { error: `No se pudieron guardar las propuestas: ${error.message}` }, 500)
  const lista = (guardadas ?? []) as PropuestaFila[]
  await avisarPropuestas(lista)
  console.log(`[${FUNCTION_NAME}] propuestas ${origen}: ${lista.length} (lote ${lote})`)
  return json(req, { ok: true, lote, propuestas: lista.length })
}

/**
 * 'hacer_propuesta': confirma una propuesta y la manda a la fábrica (la misma 'pieza'), con la fecha sugerida y el
 * fondo elegido. Se puede corregir en el mismo pedido el material, la fecha, la hora, la voz o el fondo.
 */
async function hacerPropuesta(
  req: Request, admin: Admin, autorId: string,
  body: { propuesta_id?: string; material?: string; publicar_el?: string; publicar_hora?: string; con_voz?: boolean; fondo_id?: string },
) {
  const id = String(body.propuesta_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(req, { error: 'Falta la propuesta' }, 400)
  const ahora = new Date().toISOString()
  const cambios: Record<string, unknown> = { estado: 'en_fabrica', decidido_por: autorId, decidido_at: ahora, updated_at: ahora, error: null }
  const material = typeof body.material === 'string' ? body.material.trim().slice(0, 2000) : ''
  if (material.length >= 15) cambios.material = material
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(body.publicar_el ?? ''))) cambios.publicar_el = body.publicar_el
  if (/^\d{2}:\d{2}/.test(String(body.publicar_hora ?? ''))) cambios.publicar_hora = String(body.publicar_hora).slice(0, 5)
  if (typeof body.con_voz === 'boolean') cambios.con_voz = body.con_voz
  // Solo la toma quien llega primero (botón de Telegram y de la app a la vez).
  const { data, error } = await admin.from('contenido_propuestas').update(cambios)
    .eq('id', id).in('estado', ['propuesta', 'error'])
    .select('id, formato, titulo, material, por_que, fuente, con_voz, publicar_el, publicar_hora, fondos, fondo, estado').maybeSingle()
  if (error) return json(req, { error: error.message }, 500)
  const p = data as PropuestaFila | null
  if (!p) return json(req, { error: 'La propuesta ya se confirmó o se descartó.' }, 409)

  const fondos = Array.isArray(p.fondos) ? p.fondos : []
  const fondo = (body.fondo_id ? fondos.find((f) => f.id === String(body.fondo_id)) : null) ?? p.fondo ?? fondos[0] ?? null
  const r = await pieza(req, admin, autorId, {
    texto: p.material, formato: p.formato, con_voz: p.con_voz,
    fondo: fondo ? { tipo: fondo.tipo, id: fondo.id, proveedor: fondo.proveedor } : null, publicar_el: p.publicar_el, publicar_hora: p.publicar_hora,
  })
  const out = await r.clone().json().catch(() => ({})) as { contenido?: string; error?: string }
  await admin.from('contenido_propuestas').update(r.ok && out.contenido
    ? { contenido_id: out.contenido, fondo, updated_at: new Date().toISOString() }
    : { estado: 'error', error: (out.error ?? `HTTP ${r.status}`).slice(0, 500), contenido_id: out.contenido ?? null, updated_at: new Date().toISOString() },
  ).eq('id', p.id)
  return r
}

// ── Banco del estudio (videos y fotos propios) ───────────────────────────────

const EXT_BANCO: Record<string, 'video' | 'foto'> = {
  mp4: 'video', mov: 'video', m4v: 'video', webm: 'video', jpg: 'foto', jpeg: 'foto', png: 'foto', webp: 'foto',
}

/** 'banco_subida': crea la fila y el link para subir el archivo a contenidos-media/banco/<id>.<ext>. */
async function bancoSubida(req: Request, admin: Admin, autorId: string, body: { nombre?: string; ext?: string }) {
  const ext = String(body.ext ?? '').toLowerCase().replace(/^\./, '')
  const tipo = EXT_BANCO[ext]
  if (!tipo) return json(req, { error: 'Formato no admitido: videos MP4, MOV o WEBM, y fotos JPG, PNG o WEBP.' }, 400)
  const id = crypto.randomUUID()
  const ruta = `${BANCO_CARPETA}/${id}.${ext}`
  const { error } = await admin.from('banco_medios').insert({
    id, tipo, ruta, nombre: String(body.nombre ?? '').slice(0, 120) || null, subido_por: autorId, estado: 'subiendo',
  })
  if (error) return json(req, { error: `No se pudo registrar el archivo: ${error.message}` }, 500)
  const { data, error: uErr } = await admin.storage.from(BANCO_BUCKET).createSignedUploadUrl(ruta, { upsert: true })
  if (uErr || !data?.token) return json(req, { error: `No se pudo preparar la subida: ${uErr?.message ?? 'sin link'}` }, 500)
  return json(req, { id, tipo, path: ruta, token: data.token })
}

/**
 * 'banco_etiquetar': la VPS saca la miniatura (y la duración) y una IA que mira la imagen escribe la descripción, las
 * etiquetas en castellano e inglés y si se ve alguien reconocible o un texto legible (no apto hasta que lo revisen).
 */
async function bancoEtiquetar(req: Request, admin: Admin, autorId: string, body: { id?: string }) {
  const id = String(body.id ?? '')
  const { data: fila } = await admin.from('banco_medios').select('id, tipo, ruta, nombre').eq('id', id).maybeSingle()
  const m = fila as { id: string; tipo: 'video' | 'foto'; ruta: string; nombre: string | null } | null
  if (!m) return json(req, { error: 'No encontré ese archivo del banco' }, 404)
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  const contenidosUrl = (Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')
  const fabricaToken = Deno.env.get('FABRICA_REELS_TOKEN')
  if (!apiKey || !fabricaToken) return json(req, { error: 'Falta configurar la IA o la fábrica' }, 500)
  const marcarError = async (motivo: string) => {
    await admin.from('banco_medios').update({ estado: 'error', error: motivo.slice(0, 300), updated_at: new Date().toISOString() }).eq('id', m.id)
    return json(req, { error: motivo }, 502)
  }
  await admin.from('banco_medios').update({ estado: 'etiquetando', error: null, updated_at: new Date().toISOString() }).eq('id', m.id)

  // 1) Miniatura (640 px) y medidas, en la VPS.
  const rutaMini = `${BANCO_CARPETA}/${m.id}-mini.jpg`
  const [bajada, subida] = await Promise.all([
    admin.storage.from(BANCO_BUCKET).createSignedUrl(m.ruta, 3600),
    admin.storage.from(BANCO_BUCKET).createSignedUploadUrl(rutaMini, { upsert: true }),
  ])
  if (!bajada.data?.signedUrl || !subida.data?.signedUrl) return await marcarError('No se pudo preparar el archivo (¿terminó de subir?)')
  const r = await fetch(`${contenidosUrl}/miniatura`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${fabricaToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: bajada.data.signedUrl, tipo: m.tipo, subir_a: subida.data.signedUrl }),
    signal: AbortSignal.timeout(110_000),
  }).catch((e) => e as Error)
  if (r instanceof Error || !r.ok) {
    const det = r instanceof Error ? r.message : ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`
    return await marcarError(`La fábrica no pudo leer el archivo: ${det}`)
  }
  const info = await r.json() as { ancho?: number | null; alto?: number | null; duracion?: number | null }

  // 2) La IA mira la miniatura.
  const { data: firmaMini } = await admin.storage.from(BANCO_BUCKET).createSignedUrl(rutaMini, 900)
  if (!firmaMini?.signedUrl) return await marcarError('No se pudo leer la miniatura')
  const inputBytes = estimateBytes(BANCO_ETIQUETAR_SYSTEM) + 60_000
  const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-banco`, OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
    },
    body: JSON.stringify({
      model: MODELO.liviano,
      messages: [
        { role: 'system', content: BANCO_ETIQUETAR_SYSTEM },
        {
          role: 'user', content: [
            { type: 'text', text: `${m.tipo === 'video' ? 'Cuadro de un video' : 'Foto'}${m.nombre ? ` («${m.nombre}»)` : ''}.` },
            { type: 'image_url', image_url: { url: firmaMini.signedUrl } },
          ],
        },
      ],
      max_tokens: 900, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
    }),
  })
  logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!res.ok) return await marcarError('La IA no pudo mirar el archivo. Probá de nuevo en un rato.')
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  const e = leerEtiquetasBanco(d.choices?.[0]?.message?.content ?? null)
  if (!e || !e.etiquetas.length) return await marcarError('La IA no devolvió etiquetas')

  const { error } = await admin.from('banco_medios').update({
    miniatura: rutaMini, descripcion: e.descripcion, etiquetas: e.etiquetas, apto: e.apto, motivo_no_apto: e.motivo,
    duracion: info.duracion ?? null, ancho: info.ancho ?? null, alto: info.alto ?? null,
    estado: 'listo', error: null, updated_at: new Date().toISOString(),
  }).eq('id', m.id)
  if (error) return json(req, { error: error.message }, 500)
  return json(req, { ok: true, id: m.id, descripcion: e.descripcion, etiquetas: e.etiquetas, apto: e.apto, motivo: e.motivo })
}

// ── Videos de stock (Pixabay) ───────────────────────────────────────────────

async function stock(req: Request, admin: Admin, body: { q?: string; idioma?: string; cantidad?: number; min_duracion?: number }) {
  const q = String(body.q ?? '').trim()
  if (q.length < 2) return json(req, { error: 'Falta qué buscar (q)' }, 400)
  const videos = await buscarVideosStock(admin, q, {
    idioma: body.idioma === 'en' ? 'en' : 'es',
    cantidad: Number(body.cantidad) || 8,
    minDuracion: Number(body.min_duracion) || 8,
  })
  return json(req, { videos })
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

    // El sistema (armado automático de historias) llama con x-cron-secret; la app, con el JWT.
    const cronSecret = Deno.env.get('CRON_SECRET')
    const esSistema = !!cronSecret && req.headers.get('x-cron-secret') === cronSecret
    let userId: string | null = null
    if (!esSistema) {
      const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      })
      const { data: { user }, error: authErr } = await anon.auth.getUser()
      if (authErr || !user) return json(req, { error: 'No autorizado' }, 401)
      const { data: perfil } = await admin.from('profiles').select('rol, activo').eq('id', user.id).maybeSingle()
      const p = perfil as { rol: string; activo: boolean } | null
      if (!p?.activo || !ROLES.includes(p.rol)) return json(req, { error: 'Solo dirección o secretaría pueden hacer reels' }, 403)
      userId = user.id
    }

    const body = await req.json().catch(() => null) as
      | {
        action?: string; path?: string; contexto?: string; nombre?: string; q?: string; idioma?: string; cantidad?: number
        min_duracion?: number; texto?: string; autor_id?: string; con_voz?: boolean; formato?: string; caption?: string
        propuesta_id?: string; material?: string; publicar_el?: string; publicar_hora?: string; fondo_id?: string
        estilo?: string; id?: string; tipo?: string; ext?: string; estilo_visual?: string; animar?: boolean
      }
      | null
    if (body?.action === 'stock') return await stock(req, admin, body)
    // Prueba de animación de un dibujo (imagen → video con IA). Solo el sistema: cuesta unos centavos por clip.
    if (body?.action === 'animar_prueba' && esSistema) {
      const ruta = String((body as { ruta?: string }).ruta ?? '')
      if (!/^piezas\/[0-9a-f-]{36}\/escena-\d+\.(jpg|png|webp)$/.test(ruta)) return json(req, { error: 'ruta inválida' }, 400)
      const { data } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(ruta, 3600)
      if (!data?.signedUrl) return json(req, { error: 'no encontré la imagen' }, 404)
      const r = await iniciarAnimacion(data.signedUrl, String(body.texto ?? ''), { modelo: (body as { modelo?: string }).modelo })
      return json(req, r, 'error' in r ? 502 : 200)
    }
    if (body?.action === 'animar_estado' && esSistema) {
      const id = String(body.id ?? '')
      const e = await estadoAnimacion(id, 'animar-prueba')
      if (e.estado !== 'completed') return json(req, e)
      const bytes = await bajarAnimacion(id)
      if (!bytes) return json(req, { ...e, error: 'no se pudo bajar el video' }, 502)
      const ruta = `piezas/pruebas/animacion-${id.replace(/[^\w-]/g, '').slice(0, 40)}.mp4`
      await admin.storage.from(HISTORIAS_BUCKET).upload(ruta, bytes, { contentType: 'video/mp4', upsert: true })
      return json(req, { ...e, ruta, bytes: bytes.length })
    }
    if (body?.action === 'animaciones' && esSistema) return await animaciones(req, admin)
    // Una imagen de muestra por estilo de dibujo (para elegir en la app). Solo el sistema.
    if (body?.action === 'muestra_estilos' && esSistema) {
      const escena = String(body.texto ?? '') || 'a retired man reviewing his pension papers at a kitchen table by a sunny window, a cup of coffee'
      const hechos: Record<string, string> = {}
      await Promise.all(IDS_ESTILOS.map(async (id) => {
        const img = await generarImagenIA(escena, 'ilustrado', id).catch(() => null)
        if (!img) { hechos[id] = 'error'; return }
        const { mime, ext } = tipoImagen(img.bytes)
        const ruta = `piezas/estilos/${id}.${ext}`
        const { error } = await admin.storage.from(HISTORIAS_BUCKET).upload(ruta, img.bytes, { contentType: mime, upsert: true })
        hechos[id] = error ? `error: ${error.message}` : ruta
      }))
      return json(req, { ok: true, muestras: hechos })
    }
    if (body?.action === 'verificar_cloudflare') {
      // Diagnóstico: ¿el token ve la cuenta y genera un dibujo? (el Account ID no es secreto)
      const r = await probarCloudflare('a lawyer reviewing documents at a desk, warm lamp light')
      return json(req, { ...r, account_id: await cuentaCloudflare() })
    }
    const acciones = ['historia', 'pieza', 'proponer', 'hacer_propuesta', 'video', 'banco_subida', 'banco_etiquetar']
    if (body?.action && acciones.includes(body.action)) {
      // El sistema (bot, cron) indica a nombre de quién queda el borrador; tiene que ser un perfil activo. Para
      // 'proponer' sin autor_id (el cron) se usa el director.
      let autor = userId
      if (!autor && esSistema && /^[0-9a-f-]{36}$/i.test(String(body.autor_id ?? ''))) {
        const { data: pa } = await admin.from('profiles').select('id, activo').eq('id', body.autor_id!).maybeSingle()
        if ((pa as { activo?: boolean } | null)?.activo) autor = body.autor_id!
      }
      if (!autor && esSistema && body.action === 'proponer') {
        const { data: dir } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
          .order('created_at', { ascending: true }).limit(1).maybeSingle()
        autor = (dir as { id?: string } | null)?.id ?? null
      }
      if (!autor) return json(req, { error: `${body.action} necesita un usuario (o autor_id de un perfil activo)` }, 400)
      if (body.action === 'proponer') return await proponer(req, admin, autor, userId ? 'manual' : 'auto')
      if (body.action === 'hacer_propuesta') return await hacerPropuesta(req, admin, autor, body)
      if (body.action === 'video') return await video(req, admin, autor, body)
      if (body.action === 'banco_subida') return await bancoSubida(req, admin, autor, body)
      if (body.action === 'banco_etiquetar') return await bancoEtiquetar(req, admin, autor, body)
      return await pieza(req, admin, autor, { ...body, formato: body.action === 'historia' ? 'historia' : body.formato })
    }
    if (body?.action === 'iniciar') {
      if (!userId) return json(req, { error: 'iniciar necesita un usuario' }, 400)
      return await iniciar(req, admin, userId, body)
    }
    return json(req, { error: 'action inválida' }, 400)
  } catch (err) {
    console.error(`[${FUNCTION_NAME}]`, err)
    return json(req, { error: err instanceof Error ? err.message : 'Error interno' }, 500)
  }
})
