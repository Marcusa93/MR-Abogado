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
//  POST { action: 'proponer' }   (cron de los sábados con x-cron-secret, o "Pedir propuestas" con el JWT)
//    { temporada: N, temas? }: N capítulos de «Los casos de Martín» (hasta 12), uno por martes y sábado libre.
//    Propuestas de piezas como las de Editorial (_shared/propuestas-core.ts): el lote de la semana que viene (de lunes
//    a domingo, para revisarlo el fin de semana; pedido en la semana, desde mañana), una del feed y una historia por día (4 reels, 2 carruseles, 1 publicación y 7 historias), con material real (artículos
//    aprobados, notas de la web, áreas de las consultas, ideas del equipo) y 4 fondos para elegir en cada una.
//    Quedan en contenido_propuestas y le llegan a Marco por Telegram con Hacer / Descartar y, al final, «Aprobar
//    todas». Nada se fabrica sin confirmar.
//  POST { action: 'hacer_propuesta', propuesta_id, material?, publicar_el?, publicar_hora?, con_voz?, fondo_id? }
//    Confirma la propuesta y la manda a la fábrica (como 'pieza'). Cuando la pieza está lista se programa sola
//    para su día y llega por Telegram con «No publicar» / «Descartar» (callbacks pz_* en telegram-contenido-webhook).
//  POST { action: 'aprobar_lote', lote }   (JWT o x-cron-secret desde Telegram)
//    «Aprobar todas»: las propuestas del lote que siguen esperando pasan a 'en_cola'.
//  POST { action: 'cola' }   (cron contenido-cola cada 2 minutos)
//    Manda a la fábrica hasta 2 propuestas en cola por corrida, si la VPS no tiene más de 3 piezas armándose.
//    Antes descarta las propuestas que nadie respondió y cuyo día ya pasó.
//  POST { action: 'avisar_pieza', contenido_id, publicar_el?, publicar_hora? }   (solo el sistema)
//    Le reenvía a Marco una pieza terminada en borrador, con Programar / Descartar.
//  POST { action: 'guiones_semana' }   (cron contenido-guiones, sábados 10:30 AR)
//    Dos guiones para que Marco grabe con el celular, por el bot de contenidos (ver _shared/grabaciones.ts). Respondiendo
//    con el video, telegram-contenido-webhook llama a 'iniciar' a su nombre (x-cron-secret + autor_id).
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
import { asignarCostos, conCostoDe, fetchOpenRouter, registrarCosto } from '../_shared/openrouter.ts'
import { cuadrosStoryboard, resumenStoryboard, segundosDeLocucion, CUADROS_POR_PAGINA } from '../_shared/storyboard-core.ts'
import { PDFDocument } from 'https://esm.sh/pdf-lib@1.17.1'
import { APP_URL, tgSendKb, type TgButton } from '../_shared/tareas-telegram.ts'
import { ahoraEnArgentina } from '../_shared/instagram.ts'
import { extraerAudio, transcribirConTiempos } from '../_shared/transcripcion-video.ts'
import {
  buscarFotosParaBanco, buscarVideosStock, candidatosFondo, claveFondo, fondoPorId, fondosUsados, type FondoStock,
  type TipoFondo,
} from '../_shared/stock-videos.ts'
import {
  cloudflareConfigurado, cuentaCloudflare, generarImagenIA, iaImagenesDisponible, probarCloudflare, tipoImagen,
} from '../_shared/ia-imagenes.ts'
import { COLORES_3D, direccionDeToma, esCapituloMartin, ESCENARIO_SYSTEM, leerMundo3d, type Mundo3d, OBJETOS_3D } from '../_shared/escenas3d-core.ts'
import { DESGLOSE_SYSTEM, type EscenaDesglose, leerDesglose, textoDesglose } from '../_shared/desglose3d.ts'
import { bajarAnimacion, estadoAnimacion, iniciarAnimacion } from '../_shared/ia-video.ts'
import { elegirEstilo, ESTILOS_VISUALES, IDS_ESTILOS, type IdEstiloVisual } from '../_shared/estilos-visuales.ts'
import {
  BANCO_BUCKET, BANCO_CARPETA, BANCO_ETIQUETAR_SYSTEM, BANCO_STOCK_SYSTEM, leerEtiquetasBanco, leerRevisionStock, marcarUso,
  urlParaFabrica,
} from '../_shared/banco-propio.ts'
import { guionTexto, validarGuionVideo, VIDEO_SYSTEM, type GuionVideo } from '../_shared/escenas-core.ts'
import { criterioDeCorrecciones, editarAMano, lineasGuion, pedidoDeCambio } from '../_shared/guion-video.ts'
import { continuidadImagen, IDS_UNIVERSOS, reglasGuion, UNIVERSOS, universoDe, type IdUniverso } from '../_shared/universos.ts'
import { elegirMusica } from '../_shared/musica-banco.ts'
import { ARCHIVO_SYSTEM, leerArchivo, resumenArchivo, type TableroArchivo } from '../_shared/archivo-core.ts'
import { ELENCO_STICK, FONDOS_STICK, leerStickman, OBJETOS_STICK, CARAS_STICK, POSES_STICK, resumenStick, segundosStick, STICKMAN_SYSTEM, type PiezaStick } from '../_shared/stickman-core.ts'
import {
  DIAS_VENCE_PROPUESTA, diasDelLote, describirMezcla, diaCorto, type FuentesPropuestas, horaDefecto, MEZCLA_HISTORIAS, MEZCLA_LOTE, mezclaDePlan, type TipoLote, turnoHistoria,
  bloqueTemporada, capitulosDePlan, CONTEXTO_SERIE_MARTIN, pasosDeCapitulo, diasDeTemporada, type PlanLote, planTemporada, FICCION_SERIE_MARTIN, planLote, propuestasMensaje, bloquePedido, leerPedido, pedidoSystem, planDePedido, type PedidoPropuestas, resumenPedido, propuestasSystem, faltanteDelPlan, bloqueReemplazos, numeroDeCapitulo, rankingResultados, textoTelegramPropuesta, validarPropuestas,
} from '../_shared/propuestas-core.ts'
import { type Guion, guionAContenidoRow } from '../_shared/guion-reel-core.ts'
import { contextoDeGuion, DIAS_SIN_REPETIR_FUENTE, GUIONES_POR_SEMANA, hojaDeRodaje, textoGuionParaGrabar } from '../_shared/grabaciones.ts'
import { EJES_SELFIE, ejesDeLaSemana, leerTarjetas, pedidoSelfie, SELFIE_SYSTEM } from '../_shared/selfie-core.ts'
import { facebookSemana } from '../_shared/facebook-diario.ts'
import { ordenarPortadas, urlSiExiste } from '../_shared/portadas.ts'
import { botonesPiezaProgramada, esCapituloPieza, programarPieza } from '../_shared/ritmo-contenidos.ts'
import { avisar, type Aviso, cabecera, codigo, costoPieza, llevaPush, pushDeAviso, pushMarco, teclado, textoAviso, urlPieza } from '../_shared/avisos.ts'
import {
  auditarConCorreccion, auditarPaso, auditoriaActiva, guardarExpediente, guardarManifiesto, revisarCitas, type EstadoAuditoria,
  type ResultadoAuditoria,
} from '../_shared/auditoria-contenidos.ts'
import { manifiestoEscenas, manifiestoPieza } from '../_shared/manifiesto.ts'
import { bloqueReparto, contarPorServicio, cuposDelLote } from '../_shared/servicios-core.ts'
import { bloqueMundos, mundosDeDias, acentoDeLaSemana, lunesDe, type Acento } from '../_shared/mundos-core.ts'
import { aprendizajeParaPropuestas, datosMedicion, informeSemana, pedirVideoMarco } from '../_shared/medicion.ts'
import { ANONIMIZAR_SYSTEM, leerAnonimo, nombresDelCaso, restos, tapar } from '../_shared/caso-anonimo.ts'
import { motivoBloqueo, pideStoryboard, resumenAuditoria, type TextosAuditables } from '../_shared/auditoria-core.ts'
import {
  escribirPieza, esFormato, esVideo, type FormatoPieza, HISTORIAS_BUCKET, leerAvisoPiezas, llevaCaption, NOMBRE_FORMATO, piezaSystem,
  PLANTILLA_HISTORIA, PLANTILLA_PLACA, placasDe, rutasPieza, textoPlaca, type PiezaTextos,
} from '../_shared/historias-core.ts'
import { bloquePreguntas, preguntasDeLaGente } from '../_shared/preguntas-gente.ts'
import { configR2, subidaMedio, urlMedio } from '../_shared/r2-deno.ts'
import { subidaR2, urlFirmada, urlPublicaR2 } from '../_shared/r2.ts'
import {
  avisoAutorizado, leerAviso, leerJsonClips, mensajeUsuario, mmss, REELS_BUCKET,
  REELS_DURACION_DESCARTE, REELS_DURACION_MAX_TOMAS, REELS_SYSTEM, resultadosDelAviso, rutasReel, subtitulosDelClip, sumarInvitacion, tituloDelVideo, ubicarApoyos, urlStorage, validarClips,
  type ClipElegido, type Descartado,
} from '../_shared/reels-core.ts'

const FUNCTION_NAME = 'reels-fabrica'
/** Etiqueta del banco con los fondos del Escenario 3D: las placas y carruseles del feed los usan primero. */
const FONDOS_FEED = 'escenario-3d'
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

/** Reel armado por tomas: el video ya viene unido (armar_tomas → fábrica /unir) y se corta entero, con las de apoyo. */
interface ModoTomas { guion_id: string; apoyos: string[] }

async function iniciar(req: Request, admin: Admin, userId: string, body: { path?: string; contexto?: string; nombre?: string; tomas?: ModoTomas }) {
  const modoTomas = body.tomas && Array.isArray(body.tomas.apoyos) ? body.tomas : null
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
    if (t.duracion < (modoTomas ? REELS_DURACION_DESCARTE : 20)) {
      throw new ErrorVisible(`El video es demasiado corto para sacar reels (mínimo ${modoTomas ? REELS_DURACION_DESCARTE : 20} segundos).`, 422)
    }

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
      let crudos = leerJsonClips(salida)
      if (!crudos) { console.warn(`[${FUNCTION_NAME}] la IA no devolvió JSON (intento ${intento + 1})`); continue }
      // Armado por tomas: un solo reel, el video entero (la IA pone título, texto, efectos y dónde van las de apoyo).
      if (modoTomas && crudos[0] && typeof crudos[0] === 'object') crudos = [{ ...(crudos[0] as object), inicio: 0, fin: t.duracion }]
      ;({ clips, descartados } = validarClips(crudos, { duracion: Math.min(t.duracion, hasta), segmentos: t.segmentos, maxDuracion: modoTomas ? REELS_DURACION_MAX_TOMAS : undefined }))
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
      instagram_formato: 'reel',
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
    // Armado por tomas: las de apoyo que grabó Marco, donde la IA marcó inserciones o repartidas en los huecos.
    if (modoTomas) {
      const c = clips[0]
      const propias = modoTomas.apoyos.filter((p) => p.startsWith(`${userId}/`) && !p.includes('..'))
      const tramos = ubicarApoyos(c.inserciones, propias.length, c.inicio, c.fin, c.efectos?.palabras ?? [])
      const lista: { inicio: number; fin: number; video_url: string }[] = []
      for (let k = 0; k < tramos.length; k++) {
        const { data: f } = await admin.storage.from(REELS_BUCKET).createSignedUrl(propias[k], FIRMA_FUENTE_SEG)
        if (f?.signedUrl) lista.push({ ...tramos[k], video_url: f.signedUrl })
      }
      apoyos.push(lista)
    }
    for (const c of modoTomas ? [] : clips) {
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
        const [v, p, pb] = await Promise.all([
          subidaMedio(admin, REELS_BUCKET, rutas.video).then((signedUrl) => ({ data: { signedUrl }, error: null }),
            (e: Error) => ({ data: null, error: e })),
          admin.storage.from(REELS_BUCKET).createSignedUploadUrl(rutas.portada, { upsert: true }),
          admin.storage.from(REELS_BUCKET).createSignedUploadUrl(rutas.portada_b, { upsert: true }),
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
          // Subtítulos palabra por palabra en la fábrica (vps/fabrica-reels/ritmo.mjs).
          palabras_tiempo: t.palabras.filter((p) => p.fin > c.inicio && p.inicio < c.fin),
          inserciones: apoyos[i],
          efectos: c.efectos,
          subir_video_a: v.data.signedUrl,
          subir_portada_a: p.data.signedUrl,
          subir_portada_b_a: pb.data?.signedUrl,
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
          // Sin `cierre`: la fábrica pega el cierre con el logo animado («Primera consulta virtual sin cargo», el diagnóstico y la web).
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

// ── Armado por tomas ────────────────────────────────────────────────────────
// Marco responde al guion para grabar con cada toma (telegram-contenido-webhook, tabla grabacion_tomas). Con las que
// hablan, armar_tomas pide a la fábrica de reels que las una (/unir: saca los silencios del principio y del final de
// cada una); al volver (aviso tipo 'unido'), 'iniciar' en modo tomas corta el video entero como un solo reel con la
// edición de siempre (efectos, subtítulos, cierre) y las tomas de apoyo de Marco encima.

interface RefUnido { guion_id: string; autor: string; path: string; apoyos: string[] }
interface AvisoUnido { estado?: string; error?: string; duracion?: number; ref?: RefUnido | null }

async function armarTomas(req: Request, admin: Admin, body: { guion_id?: string }) {
  const guionId = String(body.guion_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(guionId)) return json(req, { error: 'Falta guion_id' }, 400)
  const fabricaUrl = (Deno.env.get('FABRICA_REELS_URL') || FABRICA_DEFAULT).replace(/\/$/, '')
  const fabricaToken = Deno.env.get('FABRICA_REELS_TOKEN')
  const secretoAviso = Deno.env.get('FABRICA_REELS_CALLBACK_SECRET')
  if (!fabricaToken || !secretoAviso) return json(req, { error: 'La fábrica de reels no está configurada' }, 500)

  const { data: g } = await admin.from('contenidos').select('id, titulo, cuerpo').eq('id', guionId).maybeSingle()
  if (!g) return json(req, { error: 'Ese guion ya no está' }, 404)
  // Se reserva el armado: si dos tomas terminan juntas, arma una sola vez (una toma repetida vuelve a habilitarlo).
  const { data: tomadas } = await admin.from('grabacion_tomas').update({ armado_at: new Date().toISOString() })
    .eq('guion_id', guionId).is('armado_at', null).neq('path', '').select('id')
  if (!tomadas?.length) return json(req, { ok: true, ya_armado: true })
  const { data: filas } = await admin.from('grabacion_tomas').select('numero, tipo, path')
    .eq('guion_id', guionId).neq('path', '').order('numero')
  const tomas = (filas ?? []) as { numero: number; tipo: string; path: string }[]
  const habladas = tomas.filter((t) => t.tipo !== 'apoyo')
  const liberar = () => admin.from('grabacion_tomas').update({ armado_at: null }).eq('guion_id', guionId)
  if (!habladas.length) { await liberar(); return json(req, { error: 'Todavía no llegó ninguna toma hablada' }, 422) }
  const autor = habladas[0].path.split('/')[0]

  try {
    const urls: { id: string; video_url: string }[] = []
    for (const t of habladas) {
      const { data: f, error } = await admin.storage.from(REELS_BUCKET).createSignedUrl(t.path, FIRMA_FUENTE_SEG)
      if (error || !f?.signedUrl) throw new Error(`no encontré la toma ${t.numero}`)
      urls.push({ id: String(t.numero), video_url: f.signedUrl })
    }
    const path = `${autor}/${crypto.randomUUID()}-tomas.mp4`
    const { data: sub, error: sErr } = await admin.storage.from(REELS_BUCKET).createSignedUploadUrl(path, { upsert: true })
    if (sErr || !sub?.signedUrl) throw new Error(`no se pudo preparar la subida (${sErr?.message ?? 'sin link'})`)
    const ref: RefUnido = { guion_id: guionId, autor, path, apoyos: tomas.filter((t) => t.tipo === 'apoyo').map((t) => t.path) }
    const r = await fetch(`${fabricaUrl}/unir`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fabricaToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tomas: urls, subir_a: sub.signedUrl, ref,
        avisar_a: `${Deno.env.get('SUPABASE_URL')!.replace(/\/$/, '')}/functions/v1/${FUNCTION_NAME}`,
        avisar_secreto: secretoAviso,
      }),
      signal: AbortSignal.timeout(20_000),
    })
    const j = await r.json().catch(() => ({})) as { trabajo?: string; error?: string }
    if (r.status !== 202 || !j.trabajo) throw new Error(`la fábrica rechazó el pedido (${r.status}${j.error ? `: ${j.error}` : ''})`)
    console.log(`[${FUNCTION_NAME}] armar_tomas ${guionId}: ${habladas.length} tomas habladas, ${ref.apoyos.length} de apoyo (trabajo ${j.trabajo})`)
    return json(req, { ok: true, trabajo: j.trabajo, tomas: habladas.length, apoyos: ref.apoyos.length })
  } catch (e) {
    await liberar()
    return json(req, { error: e instanceof Error ? e.message : 'Error interno' }, 502)
  }
}

async function avisoUnido(req: Request, admin: Admin, a: AvisoUnido) {
  const ref = a.ref
  if (!ref?.guion_id || !ref.path || !ref.autor) return json(req, { error: 'Aviso inválido' }, 400)
  const { data: g } = await admin.from('contenidos').select('titulo, cuerpo').eq('id', ref.guion_id).maybeSingle()
  const titulo = (g as { titulo?: string } | null)?.titulo ?? 'Reel por tomas'
  const fallo = async (motivo: string) => {
    await admin.from('grabacion_tomas').update({ armado_at: null }).eq('guion_id', ref.guion_id)
    await avisar({ tipo: 'error', formato: 'reel', titulo, estado: 'No se pudo armar el reel con las tomas',
      lineas: [motivo, 'Las tomas siguen guardadas: mandá de nuevo la que quieras cambiar (con su número) o tocá «Armar el reel».'] },
    { admin, sinVer: true, sinCosto: true, botones: [[{ text: 'Armar el reel', callback_data: `gt_armar:${ref.guion_id}` }]] }).catch(() => null)
  }
  if (a.estado !== 'listo') { await fallo(a.error || 'la fábrica no pudo unir las tomas'); return json(req, { ok: true }) }

  let guion: Record<string, unknown> | null = null
  try { guion = JSON.parse((g as { cuerpo?: string } | null)?.cuerpo ?? '') } catch { guion = null }
  const orden = guion ? hojaDeRodaje(guion as Parameters<typeof hojaDeRodaje>[0]).filter((t) => t.tipo !== 'apoyo').map((t) => `${t.n}. ${t.dice}`).join('\n') : ''
  const contexto = [
    contextoDeGuion(guion as Parameters<typeof contextoDeGuion>[0]),
    'ARMADO POR TOMAS: el video ya está editado en orden (gancho, explicación y cierre). Devolvé UN solo momento, del principio al final, con título, caption, hashtags, efectos e inserciones (las inserciones van donde se nombra algo que se pueda mostrar).',
    orden ? `Tomas:\n${orden}` : '',
  ].filter(Boolean).join('\n').slice(0, 2500)
  const secreto = Deno.env.get('CRON_SECRET') ?? ''
  enSegundoPlano((async () => {
    try {
      const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/${FUNCTION_NAME}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-cron-secret': secreto },
        body: JSON.stringify({ action: 'iniciar', autor_id: ref.autor, path: ref.path, nombre: titulo, contexto,
          tomas: { guion_id: ref.guion_id, apoyos: ref.apoyos ?? [] } }),
      })
      const j = await r.json().catch(() => ({})) as { error?: string }
      if (!r.ok) await fallo(j.error ?? `error ${r.status}`)
    } catch (e) {
      await fallo(e instanceof Error ? e.message : 'error interno')
    }
  })())
  return json(req, { ok: true })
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
  if ((cuerpo as { tipo?: unknown } | null)?.tipo === 'unido') return await avisoUnido(req, admin, cuerpo as AvisoUnido)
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
        video_url: await urlMedio(SUPABASE_URL, REELS_BUCKET, rutas.video),
        imagen_url: urlStorage(SUPABASE_URL, REELS_BUCKET, rutas.portada),
        portada_alt: await urlSiExiste(admin, SUPABASE_URL, rutas.portada_b),
        portada_cara: 'imagen',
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

  // Formato único (_shared/avisos.ts): un aviso del video y uno por reel, con Programar / Publicar ya / Descartar.
  const fallidos = resultados.length - listos
  const resumen: Aviso = listos
    ? {
      tipo: 'pieza', formato: 'Reels de tu video', titulo: trabajo.video_titulo,
      estado: `Para programar · ${listos === 1 ? '1 reel listo' : `${listos} reels listos`}`,
      lineas: [fallidos ? `${fallidos === 1 ? 'Uno no se pudo cortar' : `${fallidos} no se pudieron cortar`}: el error quedó en las notas del borrador.` : null],
    }
    : { tipo: 'error', formato: 'Reels de tu video', titulo: trabajo.video_titulo, estado: 'No se pudieron cortar', lineas: ['El error quedó en las notas de los borradores, en Contenidos.'] }
  const texto = textoAviso(resumen)
  if (botContenidos()) {
    await avisar(resumen, { admin, sinCosto: true, esperaOk: !listos })
    // Cada reel, para verlo en el teléfono y programarlo o descartarlo ahí mismo.
    const ids = resultados.filter((r) => r.listo).map((r) => r.id)
    const { data: cs } = ids.length
      ? await admin.from('contenidos').select('id, titulo, video_url').in('id', ids)
      : { data: [] }
    for (const c of (cs ?? []) as { id: string; titulo: string; video_url: string | null }[]) {
      await avisar({
        tipo: 'pieza', formato: 'reel', id: c.id, titulo: c.titulo,
        estado: 'Para programar (sale el primer día libre del feed a las 19:00)',
      }, {
        admin, esperaOk: true, medio: { video: c.video_url ?? undefined },
        botones: [
          [{ text: 'Programar', callback_data: `pz_prog:${c.id}` }, { text: 'Publicar ahora mismo', callback_data: `pz_ya:${c.id}` }],
          [{ text: 'Descartar', callback_data: `pz_no:${c.id}` }],
        ],
      })
    }
  }
  const { error: alErr } = await admin.from('alertas').insert({
    tipo: 'SISTEMA',
    titulo: `${cabecera(resumen)} ${trabajo.video_titulo}`.slice(0, 200),
    mensaje: texto,
    destinatario_id: trabajo.created_by,
    prioridad: 'MEDIA',
    payload: { origen: 'reels', trabajo: a.trabajo, contenidos: trabajo.contenido_ids, listos, url: urlPieza(''), push: false },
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
  /** La propuesta de la que sale (para el expediente). */
  propuesta_id?: string | null
}

/** Los textos que ve la gente, para la auditoría (el texto propio del equipo no se audita). */
function textosAuditables(h: PiezaTextos, captionPropio: string): TextosAuditables {
  return {
    formato: h.formato,
    titulo: h.titulo,
    textos: [
      { donde: 'placa', texto: [h.eyebrow, h.titulo, h.cuerpo].filter(Boolean).join('\n') },
      ...h.puntos.map((p, i) => ({ donde: `placa ${i + 2}`, texto: `${p.titulo}: ${p.texto}` })),
      { donde: 'cierre', texto: [h.pregunta_cierre, h.texto_cierre].filter(Boolean).join('\n') },
      { donde: 'fuente citada', texto: h.fuente },
      { donde: 'locución', texto: h.locucion },
      { donde: 'texto de la publicación', texto: captionPropio ? '' : h.caption },
    ],
  }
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

  const t0 = Date.now()
  const escribir = (pedido = '') => escribirPieza(formato, (agregado) => {
    logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
    return pedirPieza(apiKey, formato, [mensaje, pedido, agregado].filter(Boolean).join('\n\n'))
  }, () => Date.now() - t0 < REINTENTO_HASTA_MS)
  const v = await escribir()
  if (!v.ok) return json(req, { error: v.motivo }, 422)
  let h = v.h

  // Auditoría independiente (_shared/auditoria-contenidos.ts): otro modelo revisa cada afirmación contra el material
  // y la normativa; con problemas críticos o graves se pide otra versión. Si siguen, la pieza no se fabrica.
  let auditoria: ResultadoAuditoria<PiezaTextos> | null = null
  if (auditoriaActiva()) {
    auditoria = await auditarConCorreccion(admin, apiKey, h, {
      material,
      textos: (x) => textosAuditables(x, captionPropio),
      reescribir: async (pedido) => {
        const otra = await escribir(pedido)
        return otra.ok ? otra.h : null
      },
    })
    h = auditoria.pieza
    const a = auditoria.auditoria
    if (a && a.veredicto !== 'aprobada') {
      await guardarExpediente(admin, {
        propuesta_id: body.propuesta_id, formato, material, resultado: auditoria, textos_finales: textosAuditables(h, captionPropio),
      })
      console.warn(`[${FUNCTION_NAME}] pieza bloqueada por la auditoría: ${motivoBloqueo(a)}`)
      return json(req, { error: motivoBloqueo(a), auditoria: a }, 422)
    }
  }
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
    // En los videos también sirve una foto (la VPS la mueve con un acercamiento lento).
    if (elegido?.id && (elegido.tipo === 'video' || elegido.tipo === 'foto')) {
      fondo = await fondoPorId(admin, elegido.tipo, String(elegido.id), elegido.proveedor)
    }
    if (!fondo) {
      fondo = (await candidatosFondo(admin, {
        tipo: tipoFondo, busqueda: h.busqueda, busquedaEn: h.busqueda_en, cantidad: 1, minDuracion: esVideo(formato) ? 6 : 3,
        conFotos: esVideo(formato), preferirEtiqueta: FONDOS_FEED,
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
    auditoria ? resumenAuditoria(auditoria.auditoria, auditoria.rondas.length) : '',
    estiloDibujo ? `Estilo de dibujo: ${ESTILOS_VISUALES[estiloDibujo].nombre} (${estiloDibujo}).` : '',
    conVoz ? `Voz (Daniela): «${h.locucion}»` : esVideo(formato) && body.con_voz ? 'Se pidió con voz, pero la IA no escribió una locución que sirva: va sin voz.' : '',
    llevaCaption(formato) ? `Texto de las placas:\n${textoPlaca(h)}` : '',
    captionPropio ? 'El texto de la publicación lo escribió el estudio.' : '',
    estiloDibujo ? '' : fondo
      ? `${esVideo(formato) ? (fondo.tipo === 'foto' ? 'Foto de fondo (con movimiento)' : 'Video de fondo') : fondo.tipo === 'foto' ? 'Foto de la primera placa' : 'Foto de la primera placa (cuadro de un video)'}: ${fondo.proveedor === 'estudio' ? `banco del estudio${fondo.pagina ? ` (${fondo.pagina})` : ''}` : `${fondo.autor} en Pixabay (${fondo.pagina})`}.`
      : esVideo(formato) ? 'Sin video de fondo: va el fondo de la marca.' : 'Sin foto: va el fondo de la marca.',
    `Búsqueda del fondo: ${h.busqueda}${h.busqueda_en ? ` / ${h.busqueda_en}` : ''}.`,
  ].filter(Boolean).join('\n\n')
  const { data: fila, error: iErr } = await admin.from('contenidos').insert({
    titulo: h.titulo,
    categoria: 'instagram',
    estado: 'borrador',
    // Historias: el texto de la placa (no llevan texto de publicación). El resto: el texto de la publicación.
    cuerpo: llevaCaption(formato)
      ? (formato === 'carrusel' ? sumarInvitacion(h.caption, 'carrusel', await palabraFeed(admin).catch(() => null)) : h.caption)
      : textoPlaca(h),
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
  await asignarCostos(id)
  if (auditoria) {
    await guardarExpediente(admin, {
      contenido_id: id, propuesta_id: body.propuesta_id, formato, material, resultado: auditoria,
      textos_finales: textosAuditables(h, captionPropio),
    })
  }

  const marcarError = async (motivo: string) => {
    await admin.from('contenidos').update({
      reel_estado: 'error',
      notas_internas: `${notas}\n\nNo se pudo armar ${nombre.articulo} ${nombre.nombre}: ${motivo}`.slice(0, 5000),
    }).eq('id', id)
  }

  try {
    const rutas = rutasPieza(id)
    const subida = (ruta: string) => subidaMedio(admin, HISTORIAS_BUCKET, ruta)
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
      const [video, portada, portadaB] = await Promise.all([subida(rutas.video), subida(rutas.portada), formato === 'historia' ? undefined : subida(rutas.portada_b)])
      piezaVps = {
        id,
        plantilla: PLANTILLA_HISTORIA,
        variables: { eyebrow: h.eyebrow, titulo: h.titulo, cuerpo: h.cuerpo, fuente: h.fuente, cierre: h.cierre, formato },
        fondo_url: fondoUrl,
        fondo_tipo: fondoDibujo || fondo?.tipo === 'foto' ? 'imagen' : undefined,
        voz: conVoz ? { texto: h.locucion } : undefined,
        voz_de: conVoz ? vozVideos() : undefined,
        // Música del banco del universo institucional, debajo de la voz (sin pistas en el banco, sin música).
        musica: await elegirMusica(admin, 'institucional').catch(() => null) ?? undefined,
        subir_video_a: video,
        subir_portada_a: portada,
        subir_portada_b_a: portadaB,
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
    await guardarManifiesto(admin, {
      contenido_id: id, formato, universo: 'institucional', material,
      manifiesto: manifiestoPieza(h, {
        frase_central: auditoria?.auditoria?.frase_central, pista_id: (piezaVps.musica as { id?: string } | undefined)?.id ?? null,
        fondo: fondoDibujo ? `Dibujo: ${h.prompt_imagen}` : fondo ? `${fondo.tipo} de ${fondo.autor ?? 'banco'}` : undefined,
        fuentes: auditoria?.normas.map((n) => `${n.titulo}${n.articulo ? ` art. ${n.articulo}` : ''}`),
      }),
    }).catch(() => {})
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

/**
 * 'avisar_pieza' (solo el sistema): le vuelve a mandar a Marco una pieza terminada que quedó como borrador, con
 * Programar / Descartar. Con publicar_el (y publicar_hora), antes le cambia la fecha sugerida.
 */
async function avisarPieza(req: Request, admin: Admin, b: { contenido_id?: string; publicar_el?: string; publicar_hora?: string }) {
  const id = String(b.contenido_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(req, { error: 'contenido_id inválido' }, 400)
  const { data } = await admin.from('contenidos')
    .select('id, titulo, estado, reel_estado, instagram_formato, publicar_el, publicar_hora, video_url, imagen_url, imagenes')
    .eq('id', id).is('deleted_at', null).maybeSingle()
  const c = data as {
    id: string; titulo: string; estado: string; reel_estado: string | null; instagram_formato: string | null
    publicar_el: string | null; publicar_hora: string | null; video_url: string | null; imagen_url: string | null
    imagenes: string[] | null
  } | null
  if (!c || c.estado !== 'borrador' || c.reel_estado !== 'listo' || !esFormato(c.instagram_formato)) {
    return json(req, { error: 'No es una pieza terminada en borrador' }, 400)
  }
  const formato = c.instagram_formato as FormatoPieza
  if (b.publicar_el) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.publicar_el)) return json(req, { error: 'publicar_el inválido' }, 400)
    const hora = /^\d{2}:\d{2}$/.test(String(b.publicar_hora ?? '')) ? b.publicar_hora! : (c.publicar_hora?.slice(0, 5) ?? horaDefecto(formato))
    const { error } = await admin.from('contenidos').update({ publicar_el: b.publicar_el, publicar_hora: hora }).eq('id', id).eq('estado', 'borrador')
    if (error) return json(req, { error: error.message }, 500)
    c.publicar_el = b.publicar_el
    c.publicar_hora = hora
  }
  const bot = botContenidos()
  if (!bot) return json(req, { error: 'Falta el bot de contenidos' }, 500)
  const cuando = c.publicar_el ? diaCorto(c.publicar_el, (c.publicar_hora ?? '10:00').slice(0, 5)) : null
  const fotos = c.imagenes?.length ? c.imagenes : c.imagen_url ? [c.imagen_url] : []
  await avisar({
    tipo: 'pieza', formato, id, titulo: c.titulo,
    estado: `Para programar${cuando ? ` (sugerida: ${cuando})` : ''}`,
    lineas: ['Mientras no la programes, queda como borrador y no sale.'],
  }, {
    admin, esperaOk: true, medio: esVideo(formato) ? { video: c.video_url ?? undefined } : { fotos },
    botones: [
      [
        { text: cuando ? `Programar ${cuando}` : 'Programar', callback_data: `pz_prog:${id}` },
        { text: 'Publicar ahora mismo', callback_data: `pz_ya:${id}` },
      ],
      [{ text: 'Descartar', callback_data: `pz_no:${id}` }],
    ],
  })
  return json(req, { ok: true, publicar_el: c.publicar_el, publicar_hora: c.publicar_hora })
}

/** Aviso de la fábrica de contenidos: guarda el video o las placas de cada pieza y avisa a Marco con la pieza adjunta. */
async function avisoPiezas(req: Request, admin: Admin, cuerpo: unknown) {
  const a = leerAvisoPiezas(cuerpo)
  if (!a) return json(req, { error: 'Aviso inválido' }, 400)
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const bot = botContenidos()
  let listos = 0

  for (const p of a.piezas) {
    // Storyboard de un video (pieza 'storyboard'): no es la pieza terminada, espera el OK de Marco.
    const { data: sb } = await admin.from('video_storyboards').select(COLS_SB).eq('contenido_id', p.id).eq('estado', 'armando').maybeSingle()
    if (sb) { await avisoStoryboard(admin, sb as FilaStoryboard, p); continue }
    if (p.voz?.proveedor === 'elevenlabs' && p.voz.caracteres > 0) {
      registrarCosto('voz-elevenlabs', p.voz.modelo, { costo_usd: p.voz.caracteres * USD_POR_CARACTER_ELEVENLABS }, undefined, p.id)
    }
    if (p.gpu && p.gpu.segundos > 0) {
      const usd = (p.gpu.segundos + p.gpu.tomas * MODAL_ARRANQUE_SEG) * USD_POR_SEGUNDO_MODAL
      registrarCosto('gpu-modal', 'modal-l4', { costo_usd: Math.round(usd * 10000) / 10000 }, undefined, p.id)
    }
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
    let cambiosVideo: string | null = null
    if (listo) {
      const cambios: Record<string, unknown> = { reel_estado: 'listo', instagram_error: null }
      if (esVideo(formato)) {
        cambios.video_url = cambiosVideo = await urlMedio(SUPABASE_URL, HISTORIAS_BUCKET, rutas.video)
        cambios.imagen_url = urlStorage(SUPABASE_URL, HISTORIAS_BUCKET, rutas.portada)
        if (formato !== 'historia') {
          cambios.portada_alt = await urlSiExiste(admin, SUPABASE_URL, rutas.portada_b)
          cambios.portada_cara = await esCapituloPieza(admin, p.id) ? 'imagen' : 'azul'
        }
      } else {
        cambios.imagen_url = urlStorage(SUPABASE_URL, HISTORIAS_BUCKET, placas[0])
        if (formato === 'carrusel') cambios.imagenes = placas.map((r) => urlStorage(SUPABASE_URL, HISTORIAS_BUCKET, r))
      }
      const { error } = await admin.from('contenidos').update(cambios).eq('id', p.id).eq('reel_estado', 'procesando')
      if (error) { console.error(`[${FUNCTION_NAME}] ${formato} ${p.id}:`, error.message); listo = false }
      else listos++
    }
    // Lo que se crea queda en el banco (06/12/2026, Marco): los cuadros del capítulo sirven de fondo a historias y placas.
    if (listo && p.cuadros.length) {
      const filas = p.cuadros.map((q, i) => ({
        tipo: 'foto', ruta: q.ruta, miniatura: q.miniatura, estado: 'listo', apto: true, ancho: 1080, alto: 1920,
        nombre: `escenario-3d:${p.id.slice(0, 8)}-${q.toma ?? i + 1}`,
        descripcion: `Cuadro del capítulo «${c.titulo}»`.slice(0, 300),
        etiquetas: [FONDOS_FEED, '3d', 'ilustracion', 'capitulo'], subido_por: c.created_by,
      }))
      const { error: bErr } = await admin.from('banco_medios').insert(filas)
      if (bErr) console.error(`[${FUNCTION_NAME}] banco ${p.id}:`, bErr.message)
    }
    if (!listo) {
      await admin.from('contenidos').update({
        reel_estado: 'error',
        notas_internas: `${c.notas_internas ?? ''}\n\nLa fábrica no pudo armar ${nombre.articulo} ${nombre.nombre}: ${p.error ?? 'no se pudo guardar'}`.trim().slice(0, 5000),
      }).eq('id', p.id).eq('reel_estado', 'procesando')
    }

    // Si salió de una propuesta (Marco ya la confirmó), se programa sola para su día; si no, queda para programar.
    const { data: deProp } = await admin.from('contenido_propuestas').select('id, serie')
      .eq('contenido_id', p.id).eq('estado', 'en_fabrica').limit(1)
    // Un capítulo de la serie va siempre martes o sábado.
    const esCap = ((deProp ?? []) as { serie: string | null }[]).some((x) => x.serie === 'martin')
    const programada = listo && (deProp ?? []).length
      ? await programarPieza(admin, p.id, formato, c.publicar_el, c.publicar_hora, esCap).catch((e) => {
        console.error(`[${FUNCTION_NAME}] programar ${p.id}:`, e instanceof Error ? e.message : e)
        return null
      })
      : null

    // Si salió de una propuesta, queda hecha (o con el error).
    await admin.from('contenido_propuestas').update({
      estado: listo ? 'hecha' : 'error', error: listo ? null : (p.error ?? 'no se pudo guardar').slice(0, 500),
      updated_at: new Date().toISOString(),
    }).eq('contenido_id', p.id).eq('estado', 'en_fabrica')

    // Aviso con el formato único (_shared/avisos.ts): cabecera, título, estado, costo y botones en el orden de siempre.
    const cuando = c.publicar_el ? diaCorto(c.publicar_el, (c.publicar_hora ?? '10:00').slice(0, 5)) : null
    const aviso: Aviso = listo
      ? {
        tipo: 'pieza', formato, id: p.id, titulo: c.titulo,
        estado: programada ? `Ya está programada: sale sola el ${diaCorto(programada.fecha, programada.hora)}. No tenés que hacer nada.` : `Para programar${cuando ? ` (sugerida: ${cuando})` : ''}`,
        lineas: [formato === 'carrusel' && placas.length > 1 ? `${placas.length} placas` : null],
      }
      : { tipo: 'error', formato, id: p.id, titulo: c.titulo, estado: 'No se pudo armar', lineas: [p.error ?? 'no se pudo guardar'] }
    // Programada: se puede publicar ya, mover, sacar o descartar. Sin programar: programar, publicar ya o descartar.
    const botones: TgButton[][] = !listo ? [] : programada
      ? botonesPiezaProgramada(p.id, formato)
      : [
        [
          { text: cuando ? `Programar ${cuando}` : 'Programar', callback_data: `pz_prog:${p.id}` },
          { text: 'Publicar ahora mismo', callback_data: `pz_ya:${p.id}` },
        ],
        [{ text: 'Descartar', callback_data: `pz_no:${p.id}` }],
      ]
    const esperaOk = listo && !programada
    const medio: { video?: string; fotos?: string[] } = {}
    if (listo && bot) {
      const firmar = async (ruta: string) =>
        (await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(ruta, 3600)).data?.signedUrl ?? null
      // Un video en R2 ya es público; uno en Supabase va firmado.
      const enR2 = typeof cambiosVideo === 'string' && !cambiosVideo.includes('/storage/v1/object/')
      if (esVideo(formato)) medio.video = enR2 ? cambiosVideo! : (await firmar(rutas.video)) ?? undefined
      else medio.fotos = (await Promise.all(placas.map(firmar))).filter((u): u is string => !!u)
    }
    aviso.costo = await costoPieza(admin, p.id).catch(() => null)
    // Telegram y push salen de avisar(); la alerta de la campana queda con el mismo texto y sin push (no duplica).
    if (bot) await avisar(aviso, { admin, botones, medio, esperaOk })
    else if (llevaPush(aviso.tipo, esperaOk)) await pushMarco(admin, pushDeAviso(aviso, APP_URL))
    const texto = textoAviso(aviso)
    const { error: alErr } = await admin.from('alertas').insert({
      tipo: 'SISTEMA',
      titulo: `${cabecera(aviso)} ${c.titulo}`.slice(0, 200),
      mensaje: texto,
      destinatario_id: c.created_by,
      prioridad: 'MEDIA',
      payload: { origen: 'piezas', formato, trabajo: a.trabajo, contenido: p.id, url: urlPieza('', p.id), push: false },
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
  universo: IdUniverso = 'explicativo',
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
      // Continuidad del universo: la paleta y el personaje con su descripción fija en todas las escenas.
      const pedido = continuidadImagen(universo, g.escenas[i].prompt_imagen || g.escenas[i].busqueda_en || g.escenas[i].locucion)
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

/** Sigue el trabajo después de responder (EdgeRuntime.waitUntil); sin él, espera. */
function enSegundoPlano(tarea: Promise<unknown>) {
  const er = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(tarea)
  else void tarea
}

/**
 * Pasa la etapa siguiente a otra llamada de esta misma function, con sus propios 150 s. La llamada responde enseguida
 * (la etapa corre en segundo plano), así que esta no se queda esperando. false si no se pudo pedir.
 */
async function encadenar(body: Record<string, unknown>): Promise<boolean> {
  const secreto = Deno.env.get('CRON_SECRET')
  if (!secreto) return false
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/${FUNCTION_NAME}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': secreto },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  }).catch((e) => { console.error(`[${FUNCTION_NAME}] encadenar:`, e); return null })
  if (!res?.ok) console.error(`[${FUNCTION_NAME}] encadenar: ${res?.status}`)
  return !!res?.ok
}

/** Borrador del video mientras el guion sigue en revisión (se completa al aprobarse). */
/** Palabra clave del feed (CASO) si está activa y vigente en Contenidos › Palabras clave; si no, null. */
async function palabraFeed(admin: Admin): Promise<string | null> {
  const hoy = ahoraEnArgentina(new Date()).fecha
  const { data } = await admin.from('palabras_clave').select('clave, hasta').eq('clave', PALABRA_FEED).eq('activa', true).limit(1).maybeSingle()
  const p = data as { clave: string; hasta: string | null } | null
  return p && (!p.hasta || p.hasta >= hoy) ? p.clave : null
}
const PALABRA_FEED = 'CASO'

async function borradorVideo(
  admin: Admin, autorId: string, titulo: string, body: { publicar_el?: string | null; publicar_hora?: string | null },
): Promise<string | null> {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.publicar_el ?? '')) ? String(body.publicar_el) : null
  const hora = /^\d{2}:\d{2}/.test(String(body.publicar_hora ?? '')) ? String(body.publicar_hora).slice(0, 5) : null
  const { data } = await admin.from('contenidos').insert({
    titulo, categoria: 'instagram', estado: 'borrador', created_by: autorId, reel_estado: 'procesando',
    instagram_formato: 'reel', publicar_el: fecha, publicar_hora: fecha ? hora : null,
  }).select('id').single()
  const id = (data as { id?: string } | null)?.id ?? null
  if (id) await asignarCostos(id)
  return id
}

// ── Guion antes de producir (06/12/2026) ─────────────────────────────────────
// Marco aprueba el guion (o al menos su objetivo) antes de gastar en voz, 3D y render. Ver _shared/guion-video.ts.

/** El guion espera el OK de Marco salvo GUION_CON_OK=no. */
function guionConOk(): boolean {
  return (Deno.env.get('GUION_CON_OK') ?? '').toLowerCase() !== 'no'
}

interface FilaGuion {
  id: string; contenido_id: string; estado: string; version: number; guion: GuionVideo
  auditoria: ResultadoAuditoria<GuionVideo> | null; pedido: Record<string, unknown>; material: string
  correcciones: { texto: string; manual: boolean; at: string }[]; telegram_msgs: number[] | null
}
const COLS_GUION = 'id, contenido_id, estado, version, guion, auditoria, pedido, material, correcciones, telegram_msgs'

/** Criterio del estudio para el guionista: las correcciones de Marco de los últimos 90 días. */
async function criterioGuiones(admin: Admin): Promise<string> {
  const { data } = await admin.from('video_guiones').select('guion, correcciones')
    .gte('updated_at', new Date(Date.now() - 90 * 86_400_000).toISOString()).neq('correcciones', '[]')
    .order('updated_at', { ascending: false }).limit(30)
  const filas = ((data ?? []) as { guion: GuionVideo; correcciones: FilaGuion['correcciones'] }[])
    .map((f) => ({ titulo: f.guion?.titulo ?? '', correcciones: f.correcciones ?? [] }))
  return criterioDeCorrecciones(filas)
}

async function filaGuion(admin: Admin, id: string): Promise<FilaGuion | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await admin.from('video_guiones').select(COLS_GUION).eq('id', id).maybeSingle()
  return data as FilaGuion | null
}

async function guionParaProducir(admin: Admin, id: string): Promise<FilaGuion | null> {
  const f = await filaGuion(admin, id)
  return f && f.estado === 'aprobado' ? f : null
}

/** Lo que se pidió, para producirlo igual al aprobarlo (sin el material ni lo interno). */
function pedidoDe(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of ['contexto', 'publicar_el', 'publicar_hora', 'estilo', 'animar', 'estilo_visual', 'universo', 'serie']) {
    if (body[k] !== undefined && body[k] !== null) out[k] = body[k]
  }
  return out
}

function botonesGuionVideo(guionId: string): TgButton[][] {
  return [
    [{ text: 'Aprobar y producir', callback_data: `vg_ok:${guionId}` }],
    [{ text: 'Corregir', callback_data: `vg_cor:${guionId}` }, { text: 'Editar yo', callback_data: `vg_yo:${guionId}` }],
    [{ text: 'Descartar', callback_data: `vg_no:${guionId}` }],
  ]
}

/** Manda (o vuelve a mandar) el guion a Marco y anota el mensaje para leer sus respuestas. */
async function avisarGuion(admin: Admin, f: FilaGuion, cambios?: string | null): Promise<void> {
  const formato = f.pedido.serie ? 'serie3d' : f.pedido.universo === 'escenario' ? 'escenario' : 'escenas'
  const mid = await avisar({
    tipo: 'guion', formato, id: f.contenido_id, titulo: f.guion.titulo,
    estado: 'Espera tu OK para producir: todavía no se gastó en voz ni en video',
    lineas: lineasGuion(f.guion, { frase_central: f.auditoria?.auditoria?.frase_central ?? null, version: f.version, cambios }),
  }, { botones: botonesGuionVideo(f.id), esperaOk: true, admin })
  if (mid) {
    await admin.from('video_guiones').update({
      telegram_chat: botContenidos()?.chat ?? null, telegram_msgs: [...(f.telegram_msgs ?? []), mid].slice(-20),
    }).eq('id', f.id)
  }
}

/** El guion auditado queda esperando el OK: borrador con reel_estado 'guion', fila en video_guiones y aviso. */
async function esperarOk(
  req: Request, admin: Admin, autorId: string,
  x: { g: GuionVideo; auditoria: ResultadoAuditoria<GuionVideo> | null; body: Record<string, unknown>; material: string; contenidoId: string | null; cambio: string | null },
) {
  const { g, auditoria, body, material } = x
  const notas = [g.por_que, auditoria ? resumenAuditoria(auditoria.auditoria, auditoria.rondas.length) : '',
    `Guion para aprobar antes de producir:\n${guionTexto(g)}`].filter(Boolean).join('\n\n').slice(0, 5000)
  let id = x.contenidoId
  if (id) {
    const { error } = await admin.from('contenidos').update({ titulo: g.titulo, notas_internas: notas, reel_estado: 'guion' }).eq('id', id)
    if (error) return json(req, { error: `No se pudo guardar el guion: ${error.message}` }, 500)
  } else {
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.publicar_el ?? '')) ? String(body.publicar_el) : null
    const hora = /^\d{2}:\d{2}/.test(String(body.publicar_hora ?? '')) ? String(body.publicar_hora).slice(0, 5) : null
    const { data, error } = await admin.from('contenidos').insert({
      titulo: g.titulo, categoria: 'instagram', estado: 'borrador', created_by: autorId, reel_estado: 'guion',
      instagram_formato: 'reel', publicar_el: fecha, publicar_hora: fecha ? hora : null, notas_internas: notas,
    }).select('id').single()
    if (error || !data) return json(req, { error: `No se pudo guardar el guion: ${error?.message}` }, 500)
    id = (data as { id: string }).id
  }
  await asignarCostos(id)
  const ahora = new Date().toISOString()
  const { data: previa } = await admin.from('video_guiones').select(COLS_GUION).eq('contenido_id', id).maybeSingle()
  const p = previa as FilaGuion | null
  let fila: FilaGuion | null
  if (p) {
    const correcciones = [...(p.correcciones ?? []), ...(x.cambio ? [{ texto: x.cambio.slice(0, 2000), manual: false, at: ahora }] : [])]
    const { data } = await admin.from('video_guiones').update({
      guion: g, auditoria, version: p.version + 1, estado: 'esperando', error: null, correcciones, updated_at: ahora,
    }).eq('id', p.id).select(COLS_GUION).single()
    fila = data as FilaGuion | null
  } else {
    const { data, error } = await admin.from('video_guiones').insert({
      contenido_id: id, guion: g, auditoria, pedido: pedidoDe(body), material: material.slice(0, 10000),
    }).select(COLS_GUION).single()
    if (error) return json(req, { error: `No se pudo guardar el guion: ${error.message}` }, 500)
    fila = data as FilaGuion | null
  }
  if (fila) await avisarGuion(admin, fila, x.cambio ? 'los que pediste' : null)
  console.log(`[${FUNCTION_NAME}] video ${id}: guion v${fila?.version ?? 1} esperando el OK`)
  return json(req, {
    contenido: id, guion: fila?.id ?? null, esperando_ok: true, formato: 'reel',
    textos: { titulo: g.titulo, escenas: g.escenas.length, caption: g.caption },
  })
}

/** 'guion_aprobar': Marco aprobó el guion; se produce con lo que se había pedido. */
async function guionAprobar(req: Request, admin: Admin, autorId: string, body: { guion_id?: string }) {
  const id = String(body.guion_id ?? '')
  const { data } = await admin.from('video_guiones').update({ estado: 'aprobado', decidido_por: autorId, decidido_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id).eq('estado', 'esperando').select(COLS_GUION).maybeSingle()
  const f = data as FilaGuion | null
  if (!f) return json(req, { error: 'Ese guion ya se aprobó, se está corrigiendo o se descartó.' }, 409)
  await admin.from('contenidos').update({ reel_estado: 'procesando' }).eq('id', f.contenido_id)
  const r = await video(req, admin, autorId, { ...(f.pedido as Record<string, never>), texto: f.material, _guion: f.id })
  if (!r.ok) {
    const out = await r.clone().json().catch(() => ({})) as { error?: string }
    await admin.from('video_guiones').update({ estado: 'error', error: (out.error ?? `HTTP ${r.status}`).slice(0, 500) }).eq('id', f.id)
    await admin.from('contenidos').update({ reel_estado: 'error' }).eq('id', f.contenido_id)
  }
  return r
}

/**
 * 'guion_corregir': lo que Marco pide cambiar. «viejo → nuevo» o el texto entero se aplican tal cual (sin IA); lo
 * demás va a la IA con el guion actual y vuelve a pasar por el auditor. En los dos casos le llega la versión nueva.
 */
async function guionCorregir(req: Request, admin: Admin, autorId: string, body: { guion_id?: string; cambio?: string }) {
  const cambio = String(body.cambio ?? '').trim().slice(0, 3000)
  if (cambio.length < 3) return json(req, { error: 'Decime qué cambiar.' }, 400)
  const f = await filaGuion(admin, String(body.guion_id ?? ''))
  if (!f || !['esperando', 'error'].includes(f.estado)) return json(req, { error: 'Ese guion ya no espera cambios.' }, 409)
  const ahora = new Date().toISOString()
  const manual = editarAMano(f.guion, cambio)
  if (manual) {
    if (!manual.resumen) return json(req, { error: `No encontré en el guion: ${manual.noEncontrado.map((t) => `«${t}»`).join(', ')}.` }, 422)
    const g = manual.guion
    const { data } = await admin.from('video_guiones').update({
      guion: g, version: f.version + 1, estado: 'esperando', error: null, updated_at: ahora,
      correcciones: [...(f.correcciones ?? []), { texto: cambio, manual: true, at: ahora }],
    }).eq('id', f.id).select(COLS_GUION).single()
    await admin.from('contenidos').update({ titulo: g.titulo, notas_internas: `Guion para aprobar antes de producir:\n${guionTexto(g)}` }).eq('id', f.contenido_id)
    const nueva = data as FilaGuion | null
    const falto = manual.noEncontrado.length ? `; no encontré ${manual.noEncontrado.map((t) => `«${t}»`).join(', ')}` : ''
    if (nueva) await avisarGuion(admin, nueva, `${manual.resumen}, a mano${falto}`)
    return json(req, { ok: true, manual: true, version: nueva?.version })
  }
  await admin.from('video_guiones').update({ estado: 'corrigiendo', updated_at: ahora }).eq('id', f.id)
  const r = await video(req, admin, autorId, {
    ...(f.pedido as Record<string, never>), texto: f.material,
    _corregir: { guion_id: f.id, contenido_id: f.contenido_id, cambio, actual: f.guion },
  })
  if (!r.ok) await fallaCorreccion(admin, f.id, r)
  return r
}

/** Si la corrección no salió (la IA o el auditor), el guion anterior sigue esperando y Marco se entera del motivo. */
async function fallaCorreccion(admin: Admin, guionId: string, r: Response | string) {
  const motivo = typeof r === 'string' ? r : ((await r.clone().json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`
  const f = await filaGuion(admin, guionId)
  if (!f) return
  await admin.from('video_guiones').update({ estado: 'esperando', error: motivo.slice(0, 500) }).eq('id', f.id)
  await admin.from('contenidos').update({ reel_estado: 'guion' }).eq('id', f.contenido_id)
  await avisar({ tipo: 'error', formato: 'video', id: f.contenido_id, titulo: f.guion.titulo,
    estado: 'No pude aplicar el cambio; sigue esperando la versión anterior', lineas: [motivo] }, { botones: botonesGuionVideo(f.id), admin })
}

/** 'guion_descartar': el video no se hace (borrador archivado y la propuesta, si la había, descartada). */
async function guionDescartar(req: Request, admin: Admin, autorId: string, body: { guion_id?: string }) {
  const { data } = await admin.from('video_guiones').update({ estado: 'descartado', decidido_por: autorId, decidido_at: new Date().toISOString() })
    .eq('id', String(body.guion_id ?? '')).in('estado', ['esperando', 'error']).select('contenido_id').maybeSingle()
  const cid = (data as { contenido_id?: string } | null)?.contenido_id
  if (!cid) return json(req, { error: 'Ese guion ya no está para descartar.' }, 409)
  await admin.from('contenidos').update({ estado: 'archivado', reel_estado: null }).eq('id', cid)
  await admin.from('contenido_propuestas').update({ estado: 'descartada', updated_at: new Date().toISOString() }).eq('contenido_id', cid)
  return json(req, { ok: true, contenido: cid })
}

/** 'video': reel de 45 a 90 s por escenas a partir de un texto. Queda un borrador (formato reel) y la VPS lo arma. */
async function video(
  req: Request, admin: Admin, autorId: string,
  body: {
    texto?: string; contexto?: string; publicar_el?: string | null; publicar_hora?: string | null; estilo?: string
    animar?: boolean; estilo_visual?: string; universo?: string
    /** Serie del capítulo ('martin'): el Escenario la usa para mantener al protagonista igual. */
    serie?: string | null
    /** Interno: la ronda de auditoría que sigue y el borrador ya creado (ver `encadenar`). */
    _auditoria?: EstadoAuditoria<GuionVideo>; _contenido?: string
    /** Interno: guion que Marco aprobó (video_guiones): se produce tal cual. */
    _guion?: string
    /** Interno: cambio que pidió Marco sobre el guion que esperaba su OK. */
    _corregir?: { guion_id: string; contenido_id: string; cambio: string; actual: GuionVideo }
    /**
     * Interno: capítulo que Marco aprobó leyendo sus seis pasos (la propuesta): el guion sigue esos pasos y se produce
     * sin pedir otro OK, salvo que el auditor lo frene (06/12/2026: antes eran dos aprobaciones por capítulo).
     */
    _ok_propuesta?: boolean
  },
) {
  const universo = universoDe('escenas', body.universo)
  // Escenario: cada escena se modela en Blender y se viste con IA (fase 3); no usa los fondos de siempre.
  const escenario = universo === 'escenario'
  // Stickman «¿Es legal si…?»: lo dibuja la VPS con canvas a partir de una toma por escena (stickman-core.ts).
  const stickman = universo === 'stickman'
  // Archivo (collage de época): recortes antiguos hechos con IA sobre un tablero; lo arma la VPS (archivo-core.ts).
  const archivo = universo === 'archivo'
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
  const notaEstilo = [estilo === 'ilustrado' && !escenario && !stickman && !archivo ? `Estilo de dibujo: ${ESTILOS_VISUALES[estiloVisual].nombre} (${estiloVisual}).` : '',
    `Universo: ${UNIVERSOS[universo].nombre}.`].filter(Boolean).join(' ')
  const material = String(body.texto ?? '').trim()
  if (material.length < 40) return json(req, { error: 'Para un video largo hace falta más material: al menos un párrafo.' }, 400)
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  const contenidosUrl = (Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')
  const fabricaToken = Deno.env.get('FABRICA_REELS_TOKEN')
  const secretoAviso = Deno.env.get('FABRICA_REELS_CALLBACK_SECRET')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  if (!fabricaToken || !secretoAviso) return json(req, { error: 'La fábrica no está configurada' }, 500)

  // Lo que Marco corrigió en guiones anteriores (solo al escribir uno: lo aprobado o encadenado no se reescribe).
  const criterio = body._guion || body._auditoria ? '' : await criterioGuiones(admin)
  const mensaje = [`Material:\n\n${material.slice(0, 10000)}`, body.contexto ? `Indicación: ${String(body.contexto).slice(0, 500)}` : '',
    reglasGuion(universo), criterio]
    .filter(Boolean).join('\n\n')
  const inputBytes = estimateBytes(VIDEO_SYSTEM + mensaje)
  // Una ronda que sigue (encadenada) ya pasó el control al empezar.
  const sigue = body._auditoria && body._contenido ? { estado: body._auditoria, id: body._contenido } : null
  // Guion que Marco ya aprobó: se produce tal cual, sin volver a escribirlo ni auditarlo.
  const aprobado = body._guion ? await guionParaProducir(admin, body._guion) : null
  if (body._guion && !aprobado) return json(req, { error: 'Ese guion ya no está aprobado para producir.' }, 409)
  const corrige = body._corregir ?? null
  // El borrador que ya existe (ronda encadenada, corrección o guion aprobado).
  const previo = sigue?.id ?? corrige?.contenido_id ?? aprobado?.contenido_id ?? null
  if (!sigue && !aprobado) {
    const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, inputBytes)
    if (!guard.ok) return json(req, { error: guard.error }, guard.status)
  }
  const pedirGuion = async (texto: string): Promise<string | null> => {
    const res = await fetchOpenRouter(`${FUNCTION_NAME}-video`, OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
      },
      body: JSON.stringify({
        model: MODELO.equilibrado,
        messages: [{ role: 'system', content: VIDEO_SYSTEM }, { role: 'user', content: texto }],
        max_tokens: 4000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
      }),
    })
    if (!res.ok) return null
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    return d.choices?.[0]?.message?.content ?? null
  }
  // Con un cambio pedido por Marco, también las reescrituras del auditor lo llevan.
  const conCambio = corrige ? `${mensaje}\n\n${pedidoDeCambio(corrige.actual, corrige.cambio)}` : mensaje
  let g: GuionVideo
  if (sigue) g = sigue.estado.pieza
  else if (aprobado) g = aprobado.guion
  else {
    const crudo = await pedirGuion(conCambio)
    logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
    if (!crudo) return json(req, { error: 'La IA no respondió. Probá de nuevo en un rato.' }, 502)
    const v = validarGuionVideo(crudo)
    if (!v.ok) return json(req, { error: v.motivo }, 422)
    g = v.g
  }

  // Auditoría independiente, como en las piezas: con críticos o graves se pide otro guion; si siguen, no se fabrica.
  const textosGuion = (x: GuionVideo): TextosAuditables => ({
    formato: 'video por escenas',
    titulo: x.titulo,
    textos: [
      ...x.escenas.map((e, i) => ({ donde: `escena ${i + 1} (voz)`, texto: e.locucion })),
      { donde: 'texto de la publicación', texto: x.caption },
    ],
  })
  // Una ronda por llamada: con correcciones, tres rondas con Opus pasan los 150 s de la function (error 546 y el video
  // nunca se pedía). Si hace falta otra ronda, el borrador queda creado y la ronda sigue en otra llamada.
  let auditoria: ResultadoAuditoria<GuionVideo> | null = aprobado?.auditoria ?? null
  if (auditoriaActiva() && !aprobado) {
    const paso = await auditarPaso(admin, apiKey, sigue?.estado ?? { pieza: g, rondas: [] }, {
      material: body.serie === 'martin' ? `${material}\n\n${FICCION_SERIE_MARTIN}` : material,
      textos: textosGuion,
      reescribir: async (pedido) => {
        const otra = validarGuionVideo(await pedirGuion(`${conCambio}\n\n${pedido}`))
        return otra.ok ? otra.g : null
      },
    })
    if (!paso.fin) {
      const nuevo = paso.estado.pieza
      const id = previo ?? await borradorVideo(admin, autorId, nuevo.titulo, body)
      if (!id) return json(req, { error: 'No se pudo crear el borrador del video.' }, 500)
      await admin.from('contenidos').update({
        notas_internas: `Guion en revisión: ronda ${paso.estado.rondas.length + 1} de la auditoría.`,
      }).eq('id', id)
      const ok = await encadenar({ ...body, action: 'video', autor_id: autorId, _auditoria: paso.estado, _contenido: id })
      if (!ok) {
        await admin.from('contenidos').update({ reel_estado: 'error', notas_internas: 'No se pudo seguir con la auditoría del guion.' }).eq('id', id)
        return json(req, { error: 'No se pudo seguir con la auditoría del guion.', contenido: id }, 502)
      }
      return json(req, {
        contenido: id, trabajo: null, formato: 'reel', armando: true,
        textos: { titulo: nuevo.titulo, escenas: nuevo.escenas.length, caption: nuevo.caption },
      })
    }
    auditoria = paso.resultado
    g = auditoria.pieza
    const a = auditoria.auditoria
    if (a && a.veredicto !== 'aprobada') {
      await guardarExpediente(admin, { contenido_id: previo, formato: 'video', material, resultado: auditoria, textos_finales: textosGuion(g) })
      if (sigue && !corrige) {
        await admin.from('contenidos').update({ reel_estado: 'error', notas_internas: `No se fabricó: ${motivoBloqueo(a)}` }).eq('id', sigue.id)
      }
      return json(req, { error: motivoBloqueo(a), auditoria: a }, 422)
    }
  }
  // Antes de gastar en voz, 3D y render, el guion espera el OK de Marco (06/12/2026). GUION_CON_OK=no lo saltea.
  if (!aprobado && guionConOk() && !body._ok_propuesta) {
    return await esperarOk(req, admin, autorId, { g, auditoria, body, material, contenidoId: previo, cambio: corrige?.cambio ?? null })
  }
  const notaAuditoria = auditoria ? resumenAuditoria(auditoria.auditoria, auditoria.rondas.length) : ''
  const captionBase = g.caption.length >= 60 ? g.caption : `${g.titulo}\n\n${g.escenas.map((e) => e.locucion).join(' ')}`.slice(0, 1800)
  // Capítulo de «Los casos de Martín»: invita a seguir la cuenta y, con la palabra del feed activa, a comentarla.
  const caption = body.serie ? sumarInvitacion(captionBase, 'serie', await palabraFeed(admin).catch(() => null)) : captionBase

  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(body.publicar_el ?? '')) ? String(body.publicar_el) : null
  const hora = /^\d{2}:\d{2}/.test(String(body.publicar_hora ?? '')) ? String(body.publicar_hora).slice(0, 5) : null
  const datos = {
    titulo: g.titulo, cuerpo: caption, hashtags: g.hashtags || null,
    notas_internas: [g.por_que, notaAuditoria, notaEstilo, `Guion (voz ${vozVideos() === 'marco' ? 'de Marco' : 'de Daniela'}):\n${guionTexto(g)}`].filter(Boolean).join('\n\n'),
  }
  let id: string
  if (previo) {
    const { error: uErr } = await admin.from('contenidos').update({ ...datos, reel_estado: 'procesando' }).eq('id', previo)
    if (uErr) return json(req, { error: `No se pudo completar el borrador: ${uErr.message}` }, 500)
    id = previo
  } else {
    const { data: fila, error: iErr } = await admin.from('contenidos').insert({
      ...datos, categoria: 'instagram', estado: 'borrador',
      created_by: autorId, reel_estado: 'procesando', instagram_formato: 'reel',
      publicar_el: fecha, publicar_hora: fecha ? hora : null,
    }).select('id').single()
    if (iErr || !fila) return json(req, { error: `No se pudo crear el borrador: ${iErr?.message}` }, 500)
    id = (fila as { id: string }).id
  }
  await asignarCostos(id)
  if (auditoria) {
    await guardarExpediente(admin, { contenido_id: id, formato: 'video', material, resultado: auditoria, textos_finales: textosGuion(g) })
  }

  if (escenario) {
    // El mundo 3D lo escribe la IA en otra llamada (puede tardar un par de minutos y esta ya gastó parte de sus
    // 150 s); el borrador ya está creado y el video llega por el aviso de la fábrica, como cualquier otro.
    const fuentes = [...new Set((auditoria?.normas ?? []).map((n) => `${n.titulo}${n.articulo ? ` art. ${n.articulo}` : ''}`))].slice(0, 12)
    // Storyboard por excepción: una idea aprobada sin observaciones del auditor se produce sin esperar otro OK.
    const sin_storyboard = !pideStoryboard(auditoria?.auditoria, !!body._ok_propuesta)
    const ok = await encadenar({ action: 'video', autor_id: autorId, _escenario: { id, g, material, fuentes, frase_central: auditoria?.auditoria?.frase_central, serie: body.serie ?? null, sin_storyboard } })
    if (!ok) {
      const tarea = videoEscenario(req, admin, autorId, { id, g, material, apiKey, fuentes, frase_central: auditoria?.auditoria?.frase_central, serie: body.serie ?? null, sin_storyboard })
        .catch((e) => console.error(`[${FUNCTION_NAME}] escenario ${id}:`, e))
      enSegundoPlano(tarea)
    }
    return json(req, {
      contenido: id, trabajo: null, formato: 'reel', armando: true,
      textos: { titulo: g.titulo, escenas: g.escenas.length, caption: g.caption },
      fondos: { escenas: g.escenas.length, estilo: 'escenario' },
    })
  }

  if (archivo) {
    // El director arma el tablero y se dibujan los recortes en otra llamada; el video llega por el aviso.
    const ok = await encadenar({ action: 'video', autor_id: autorId, _archivo: { id, g, material, frase_central: auditoria?.auditoria?.frase_central } })
    if (!ok) {
      enSegundoPlano(videoArchivo(req, admin, autorId, { id, g, material, apiKey, frase_central: auditoria?.auditoria?.frase_central })
        .catch((e) => console.error(`[${FUNCTION_NAME}] archivo ${id}:`, e)))
    }
    return json(req, {
      contenido: id, trabajo: null, formato: 'reel', armando: true,
      textos: { titulo: g.titulo, escenas: g.escenas.length, caption: g.caption },
      fondos: { escenas: g.escenas.length, estilo: 'archivo' },
    })
  }

  if (stickman) {
    // El director escribe las tomas en otra llamada (esta ya gastó parte de sus 150 s); el video llega por el aviso.
    const ok = await encadenar({ action: 'video', autor_id: autorId, _stickman: { id, g, material, frase_central: auditoria?.auditoria?.frase_central } })
    if (!ok) {
      enSegundoPlano(videoStickman(req, admin, autorId, { id, g, material, apiKey, frase_central: auditoria?.auditoria?.frase_central })
        .catch((e) => console.error(`[${FUNCTION_NAME}] stickman ${id}:`, e)))
    }
    return json(req, {
      contenido: id, trabajo: null, formato: 'reel', armando: true,
      textos: { titulo: g.titulo, escenas: g.escenas.length, caption: g.caption },
      fondos: { escenas: g.escenas.length, estilo: 'stickman' },
    })
  }

  try {
    const { visuales, detalle, primerStock, rutasIA } = await fondosDeEscenas(admin, id, g, estilo, estiloVisual, universo)
    const rutas = rutasPieza(id)
    const subida = (ruta: string) => subidaMedio(admin, HISTORIAS_BUCKET, ruta)
    const [subirVideo, subirPortada, subirPortadaB] = await Promise.all([subida(rutas.video), subida(rutas.portada), subida(rutas.portada_b)])
    await admin.from('contenidos').update({
      fondo_stock: primerStock ? claveFondo(primerStock) : null,
      notas_internas: [g.por_que, notaAuditoria, notaEstilo, `Guion (voz ${vozVideos() === 'marco' ? 'de Marco' : 'de Daniela'}):\n${guionTexto(g)}`,
        `Fondos:\n${detalle.map((x, i) => `${i + 1}. ${x}`).join('\n')}`].filter(Boolean).join('\n\n').slice(0, 5000),
    }).eq('id', id)

    const pieza: PiezaEscenas = {
      id, tipo: 'escenas', titulo: g.titulo, subtitulos: 'grandes',
      escenas: g.escenas.map((e, i) => ({ texto: e.locucion, visual: visuales[i] ?? undefined })),
      voz_de: vozVideos(),
      musica: await elegirMusica(admin, universo).catch(() => null) ?? undefined,
      subir_video_a: subirVideo, subir_portada_a: subirPortada, subir_portada_b_a: subirPortadaB,
    }
    const ia = visuales.filter((x) => x?.tipo === 'imagen' && x.url.includes('.supabase.co')).length
    await guardarManifiesto(admin, {
      contenido_id: id, formato: 'video', universo, material,
      manifiesto: manifiestoEscenas(g, {
        universo, frase_central: auditoria?.auditoria?.frase_central, pista_id: (pieza.musica as { id?: string } | undefined)?.id ?? null,
        fondos: detalle, fuentes: auditoria?.normas.map((n) => `${n.titulo}${n.articulo ? ` art. ${n.articulo}` : ''}`),
      }),
    }).catch(() => {})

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

// ── Universo «Escenario»: mundo low-poly renderizado entero en Blender (constitución audiovisual art. 4, fase 3) ──

/**
 * Lo que tiene que verse escena por escena (05/12/2026, Marco: «siempre debe representarse las cosas que dice la
 * historia y fabricarlas»): una IA liviana lo lista antes del director; si falla, el director sigue sin la lista.
 */
async function desglosarHistoria(apiKey: string, g: GuionVideo): Promise<EscenaDesglose[]> {
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-desglose`, OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
    },
    body: JSON.stringify({
      model: MODELO.liviano,
      messages: [
        { role: 'system', content: DESGLOSE_SYSTEM },
        { role: 'user', content: [
          `Tipos de la lista: ${OBJETOS_3D.filter((t) => t !== 'persona' && t !== 'persona_sentada' && t !== 'libre').join(', ')}.`,
          `Colores: ${COLORES_3D.join(', ')}.`,
          ...g.escenas.map((e, i) => `Escena ${i + 1}: «${e.locucion}»`),
        ].join('\n') },
      ],
      max_tokens: 4000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(35_000),
  }).catch(() => null)
  if (!res?.ok) return []
  const d = await res.json().catch(() => null) as { choices?: { message?: { content?: string } }[] } | null
  return leerDesglose(d?.choices?.[0]?.message?.content ?? null, g.escenas.length, OBJETOS_3D, COLORES_3D) ?? []
}

/** La IA describe el mundo 3D y una toma por escena (JSON validado; nunca código). */
async function escribirMundo3d(apiKey: string, g: GuionVideo, material: string, fuentes: string[] = [], extra = ''): Promise<Mundo3d | null> {
  const u = UNIVERSOS.escenario
  const desglose = await desglosarHistoria(apiKey, g)
  const mensaje = [
    `Video: «${g.titulo}». Lugares que vuelven en este universo (preferilos): ${u.lugares.join('; ')}. No entra: ${u.prohibido.join(', ')}.`,
    `Material (para entender el tema, no para copiar cifras): ${material.slice(0, 1500)}`,
    fuentes.length ? `Fuentes (para "fuente", copiadas igual): ${fuentes.join(' | ')}` : 'Fuentes: ninguna (sin "fuente").',
    ...(esCapituloMartin([g.titulo, material, ...g.escenas.map((e) => e.locucion)])
      ? ['Capítulo de «Los casos de Martín»: el protagonista es Martín, con id "martin" en todas las partes y tomas.']
      : []),
    ...g.escenas.map((e, i) => `Escena ${i + 1} (${Math.round(e.locucion.split(/\s+/).length / 2.4)} s): dice «${e.locucion}». Idea visual: ${e.prompt_imagen || e.busqueda_en || e.busqueda}`),
    ...(desglose.length ? [`Lo que tiene que verse (obligatorio):\n${textoDesglose(desglose)}`,
      ...desglose.flatMap((e) => e.objetos.filter((o) => o.piezas).map((o) => `Piezas de «${o.nombre}» (libre): ${JSON.stringify(o.piezas)}`))] : []),
    ...(extra ? [extra] : []),
  ].join('\n')
  const pedir = async (texto: string) => {
    const res = await fetchOpenRouter(`${FUNCTION_NAME}-escenario`, OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
      },
      body: JSON.stringify({
        model: MODELO.equilibrado,
        messages: [{ role: 'system', content: ESCENARIO_SYSTEM }, { role: 'user', content: texto }],
        max_tokens: 16000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(150_000),
    }).catch(() => null)
    if (!res?.ok) return null
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    return leerMundo3d(d.choices?.[0]?.message?.content ?? null, g.escenas.map((e) => e.locucion), fuentes, desglose)
  }
  return await pedir(mensaje) ?? await pedir(`${mensaje}\n\nLa respuesta anterior no se pudo leer: devolvé SOLO el JSON pedido.`)
}

/** Las etiquetas van como gráfico en pantalla (en el 3D flotaban y quedaban cortadas en el borde del cuadro). */
function sinEtiquetas(m: Mundo3d): Mundo3d {
  const { partes: _p, ...resto } = m
  return { ...resto, tomas: m.tomas.map((t) => ({ ...t, etiquetas: [] })) }
}

/** En qué lugar pasa la toma i (con varios lugares, el de su parte). */
function lugarDeToma(m: Mundo3d, i: number): string {
  let desde = 0
  for (const p of m.partes ?? []) {
    if (i < desde + p.tomas.length) return p.lugar
    desde += p.tomas.length
  }
  return m.lugar
}

/**
 * Video del universo Escenario: la IA escribe el mundo y las tomas y la VPS lo hace entero (voz, Blender, armado).
 * Llega por el mismo aviso que cualquier video por escenas.
 */
/** Número del capítulo de «Los casos de Martín»: los capítulos que ya tienen pieza, más este. */
async function capituloMartin(admin: Admin, id: string): Promise<number> {
  const { data } = await admin.from('contenido_propuestas').select('contenido_id, publicar_el, estado')
    .eq('serie', 'martin').neq('estado', 'descartada').limit(500)
  const props = (data ?? []) as { contenido_id: string | null; publicar_el: string | null }[]
  // La fecha que vale es la de la pieza: puede haberse corrido después de la propuesta y el número saldría salteado.
  const { data: piezas } = await admin.from('contenidos').select('id, publicar_el')
    .in('id', props.map((p) => p.contenido_id).filter(Boolean))
  const fecha = new Map(((piezas ?? []) as { id: string; publicar_el: string | null }[]).map((c) => [c.id, c.publicar_el]))
  return numeroDeCapitulo(props.map((p) => ({ ...p, publicar_el: fecha.get(p.contenido_id ?? '') ?? p.publicar_el })), id)
}

async function videoEscenario(
  req: Request, admin: Admin, autorId: string,
  o: {
    id: string; g: GuionVideo; material: string; apiKey: string; fuentes: string[]; frase_central?: string; serie?: string | null
    /** Mundo del storyboard que Marco aprobó: se produce tal cual, sin volver a escribirlo. */
    mundo?: Mundo3d
    /** Corrección de Marco sobre el storyboard anterior (el director rehace el mundo y vuelve a esperar el OK). */
    cambio?: string; anterior?: Mundo3d
    /** Idea aprobada sin observaciones del auditor: no espera el OK del storyboard (pideStoryboard). */
    sin_storyboard?: boolean
  },
) {
  const { id, g, fuentes } = o
  const fallar = async (motivo: string) => {
    if (!o.cambio) await admin.from('contenidos').update({ reel_estado: 'error' }).eq('id', id)
    return json(req, { error: `${motivo} El guion quedó como borrador.`, contenido: id }, 502)
  }
  let mundo = o.mundo ?? null
  if (!mundo) {
    const extra = o.cambio
      ? `CORRECCIÓN DE MARCO SOBRE EL STORYBOARD (los planos se nombran escena.plano; aplicala y dejá todo lo demás como estaba): ${o.cambio}\nMundo anterior (JSON): ${JSON.stringify(o.anterior ?? {}).slice(0, 14000)}`
      : ''
    mundo = await escribirMundo3d(o.apiKey, g, o.material, fuentes, extra)
    logLlmCall(admin, autorId, FUNCTION_NAME, estimateBytes(ESCENARIO_SYSTEM + o.material.slice(0, 1500) + extra))
    if (!mundo) return await fallar('La IA no pudo describir el mundo 3D.')
    // Antes de producir, el storyboard espera el OK de Marco (06/12/2026). STORYBOARD_CON_OK=no lo saltea.
    // Por excepción desde el 10/12/2026: una idea aprobada sin observaciones sigue derecho (STORYBOARD_SIEMPRE=si lo vuelve a pedir siempre).
    const siempre = (Deno.env.get('STORYBOARD_SIEMPRE') ?? '').trim().toLowerCase() === 'si'
    if (storyboardConOk() && (siempre || !o.sin_storyboard || o.cambio)) return await pedirStoryboard(req, admin, autorId, { ...o, mundo })
  }
  try {
    const rutas = rutasPieza(id)
    const subida = (ruta: string) => subidaMedio(admin, HISTORIAS_BUCKET, ruta)
    const [subirVideo, subirPortada, subirPortadaB] = await Promise.all([subida(rutas.video), subida(rutas.portada), subida(rutas.portada_b)])
    // Tres cuadros limpios del capítulo (sin subtítulos ni gráficos) van al banco: fondos 3D para historias y placas.
    const cuadrosBanco = (await Promise.all([0, 1, 2].map(async () => {
      const base = `${BANCO_CARPETA}/${crypto.randomUUID()}`
      const [a, b] = await Promise.all([`${base}.jpg`, `${base}-mini.jpg`].map((r) =>
        admin.storage.from(BANCO_BUCKET).createSignedUploadUrl(r, { upsert: true })))
      if (!a.data?.signedUrl || !b.data?.signedUrl) return null
      return { ruta: `${base}.jpg`, miniatura: `${base}-mini.jpg`, subir_a: a.data.signedUrl, subir_mini_a: b.data.signedUrl }
    }))).filter((x) => x !== null)
    const musica = await elegirMusica(admin, 'escenario').catch(() => null) ?? undefined
    const pieza = {
      id, tipo: 'escenario' as const, titulo: g.titulo, subtitulos: 'grandes' as const,
      // Portada de la serie: «LOS CASOS DE MARTÍN · CAP. N» (N cuenta los capítulos ya hechos desde las propuestas).
      ...(o.serie === 'martin' ? { serie: 'martin', capitulo: await capituloMartin(admin, id) } : {}),
      // Las etiquetas van como gráfico en pantalla (en el 3D flotaban y quedaban cortadas en el borde del cuadro).
      escenas: g.escenas.map((e, i) => ({
        texto: e.locucion, grafico: mundo.tomas[i]?.grafico,
        etiquetas: (mundo.tomas[i]?.etiquetas ?? []).map((x) => ({ texto: x.texto, en: x.en })),
        // Lo que dice un personaje en el momento fuerte (gritar, hablar…): globo en pantalla.
        globos: (mundo.tomas[i]?.acciones ?? []).filter((x) => x.dice).slice(0, 1).map((x) => ({ texto: x.dice, en: x.en })),
      })),
      mundo: {
        ...sinEtiquetas(mundo),
        ...(mundo.partes ? { partes: mundo.partes.map(sinEtiquetas) } : {}),
      }, musica, voz_de: vozVideos(),
      subir_video_a: subirVideo, subir_portada_a: subirPortada, subir_portada_b_a: subirPortadaB, cuadros_banco: cuadrosBanco,
    }
    await guardarManifiesto(admin, {
      contenido_id: id, formato: 'video', universo: 'escenario', material: o.material,
      manifiesto: manifiestoEscenas(g, {
        direcciones: mundo.tomas.map(direccionDeToma),
        universo: 'escenario', frase_central: o.frase_central,
        pista_id: (musica as { id?: string } | undefined)?.id ?? null,
        fondos: mundo.tomas.map((t, i) => `${lugarDeToma(mundo, i)}, toma ${i + 1}: ${t.historia ? `${t.historia}. ` : ''}${t.acciones.map((a) => `${a.id} ${a.accion}`).join(', ') || 'cámara'}${
          t.etiquetas.length ? `; etiquetas: ${t.etiquetas.map((e) => e.texto).join(', ')}` : ''}`),
        fuentes,
      }),
    }).catch(() => {})
    // Lo necesario para volver a producir el capítulo sin escribirlo de nuevo (action 'reproducir', 08/12/2026): con
    // el mundo perdido, corregir un color del capítulo de la heladera obligaba a rehacer guion y storyboard.
    await guardarProduccion(admin, id, {
      version: 1, autor: autorId, g, material: o.material.slice(0, 10000), fuentes, frase_central: o.frase_central ?? null,
      serie: o.serie ?? null, mundo, guardado_at: new Date().toISOString(),
    })
    const r = await mandarEscenas(pieza as unknown as PiezaEscenas)
    const { data: c } = await admin.from('contenidos').select('notas_internas').eq('id', id).maybeSingle()
    await admin.from('contenidos').update({
      notas_internas: `${(c as { notas_internas?: string } | null)?.notas_internas ?? ''}\n\nMundo 3D (Blender, low-poly): ${(mundo.partes ?? [mundo]).map((x) => x.lugar).join(' → ')}, ${
        mundo.objetos.length} objetos, ${mundo.tomas.length} tomas.`.trim().slice(0, 5000),
    }).eq('id', id)
    console.log(`[${FUNCTION_NAME}] video ${id}: escenario ${mundo.lugar} (${mundo.objetos.length} objetos), trabajo ${r.trabajo}`)
    return json(req, {
      contenido: id, trabajo: r.trabajo, formato: 'reel',
      textos: { titulo: g.titulo, escenas: g.escenas.length, caption: g.caption },
      fondos: { escenas: g.escenas.length, estilo: 'escenario', lugar: mundo.lugar, objetos: mundo.objetos.length },
    })
  } catch (e) {
    return await fallar(`No se pudo pedir el video a la fábrica: ${e instanceof Error ? e.message : String(e)}.`)
  }
}

// ── Universo Archivo: collage de época (08/12/2026) ──────────────────────
// El director (MODELO.equilibrado) arma el tablero con archivo-core.ts: una toma por escena, con los recortes que caen
// (descriptos en inglés), fechas, palabras grandes y sellos que dice la voz. Cada recorte se dibuja con IA (estilo
// 'recorte' de ia-imagenes.ts, gratis en Cloudflare o centavos en OpenRouter) y la VPS arma el HTML con GSAP y lo graba
// con Chrome (vps/fabrica-contenidos/archivo). Voz, música y cierre del logo, con el armado de siempre.

async function escribirArchivo(apiKey: string, g: GuionVideo, material: string): Promise<TableroArchivo | null> {
  const locuciones = g.escenas.map((e) => e.locucion)
  const mensaje = [
    `Video: «${g.titulo}».`,
    `Material (para entender el tema, no para copiar cifras): ${material.slice(0, 1500)}`,
    ...g.escenas.map((e, i) => `Escena ${i + 1}${i >= g.escenas.length - 2 ? ' (final)' : ''}: dice «${e.locucion}». Idea visual: ${e.prompt_imagen || e.busqueda_en || e.busqueda || '-'}`),
  ].join('\n')
  const pedir = async (texto: string) => {
    const res = await fetchOpenRouter(`${FUNCTION_NAME}-archivo`, OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
      },
      body: JSON.stringify({
        model: MODELO.equilibrado,
        messages: [{ role: 'system', content: ARCHIVO_SYSTEM }, { role: 'user', content: texto }],
        max_tokens: 6000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(120_000),
    }).catch(() => null)
    if (!res?.ok) return null
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    return leerArchivo(d.choices?.[0]?.message?.content ?? null, locuciones)
  }
  return await pedir(mensaje) ?? await pedir(`${mensaje}\n\nLa respuesta anterior no se pudo leer: devolvé SOLO el JSON pedido, con una toma por escena y al menos 4 recortes.`)
}

/** Dibuja los recortes (de a 4 por vez), los sube y devuelve el tablero con el link de cada uno. Los que fallan, afuera. */
async function recortesArchivo(admin: Admin, id: string, t: TableroArchivo) {
  const lista = t.tomas.flatMap((x, i) => x.piezas.map((p, k) => ({ i, k, p })))
  const urls = new Map<string, string>()
  for (let a = 0; a < lista.length; a += 4) {
    await Promise.all(lista.slice(a, a + 4).map(async ({ i, k, p }) => {
      const img = await generarImagenIA(`${p.tipo}: ${p.prompt}`, 'recorte', undefined, p.forma).catch(() => null)
      if (!img) return
      const { mime, ext } = tipoImagen(img.bytes)
      const ruta = `piezas/${id}/archivo/r${i}-${k}.${ext}`
      const { error } = await admin.storage.from(HISTORIAS_BUCKET).upload(ruta, img.bytes, { contentType: mime, upsert: true })
      if (error) return
      const { data } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(ruta, 6 * 3600)
      if (data?.signedUrl) urls.set(`${i}-${k}`, data.signedUrl)
    }))
  }
  const tomas = t.tomas.map((x, i) => ({
    ...x,
    piezas: x.piezas.map((p, k) => ({ url: urls.get(`${i}-${k}`), forma: p.forma })).filter((p) => p.url),
  }))
  return { tomas, hechas: urls.size, pedidas: lista.length }
}

async function videoArchivo(
  req: Request, admin: Admin, autorId: string,
  o: { id: string; g: GuionVideo; material: string; apiKey: string; frase_central?: string },
) {
  const { id, g } = o
  const fallar = async (motivo: string) => {
    await admin.from('contenidos').update({ reel_estado: 'error', notas_internas: `No se pudo armar el video Archivo: ${motivo}` }).eq('id', id)
    await avisar({ tipo: 'error', formato: 'video', id, titulo: g.titulo, estado: 'No se pudo armar el video Archivo', lineas: [motivo] }, { admin }).catch(() => {})
    return json(req, { error: `${motivo} El guion quedó como borrador.`, contenido: id }, 502)
  }
  const tablero = await escribirArchivo(o.apiKey, g, o.material)
  logLlmCall(admin, autorId, FUNCTION_NAME, estimateBytes(ARCHIVO_SYSTEM + o.material.slice(0, 1500)))
  if (!tablero) return await fallar('La IA no pudo armar el tablero.')
  try {
    const { tomas, hechas, pedidas } = await recortesArchivo(admin, id, tablero)
    if (hechas < Math.min(3, pedidas)) return await fallar(`Se dibujaron ${hechas} de ${pedidas} recortes.`)
    const rutas = rutasPieza(id)
    const subida = (ruta: string) => subidaMedio(admin, HISTORIAS_BUCKET, ruta)
    const [subirVideo, subirPortada, subirPortadaB] = await Promise.all([subida(rutas.video), subida(rutas.portada), subida(rutas.portada_b)])
    const musica = await elegirMusica(admin, 'archivo').catch(() => null) ?? undefined
    const pieza = {
      id, tipo: 'archivo' as const, titulo: g.titulo,
      escenas: g.escenas.map((e) => ({ texto: e.locucion })),
      archivo: { tomas }, musica, voz_de: vozVideos(),
      subir_video_a: subirVideo, subir_portada_a: subirPortada, subir_portada_b_a: subirPortadaB,
    }
    const resumen = resumenArchivo(tablero)
    await guardarManifiesto(admin, {
      contenido_id: id, formato: 'video', universo: 'archivo', material: o.material,
      manifiesto: manifiestoEscenas(g, {
        universo: 'archivo', frase_central: o.frase_central,
        pista_id: (musica as { id?: string } | undefined)?.id ?? null, fondos: resumen,
      }),
    }).catch(() => {})
    const r = await mandarEscenas(pieza as unknown as PiezaEscenas)
    const { data: c } = await admin.from('contenidos').select('notas_internas').eq('id', id).maybeSingle()
    await admin.from('contenidos').update({
      reel_estado: 'procesando',
      notas_internas: `${(c as { notas_internas?: string } | null)?.notas_internas ?? ''}\n\nTablero Archivo (${hechas} de ${pedidas} recortes):\n${resumen.join('\n')}`.trim().slice(0, 5000),
    }).eq('id', id)
    console.log(`[${FUNCTION_NAME}] video ${id}: archivo ${tomas.length} tomas, ${hechas} recortes, trabajo ${r.trabajo}`)
    return json(req, { contenido: id, trabajo: r.trabajo, formato: 'reel', textos: { titulo: g.titulo, escenas: g.escenas.length } })
  } catch (e) {
    return await fallar(`No se pudo pedir el video a la fábrica: ${e instanceof Error ? e.message : String(e)}.`)
  }
}

// ── Universo stickman «¿Es legal si…?» (08/12/2026) ──────────────────────
// El director (MODELO.equilibrado) escribe una toma por escena con las listas cerradas de stickman-core.ts y la VPS la
// dibuja con canvas (vps/fabrica-contenidos/stickman): voz por escena, cada toma dura lo que su voz, música y cierre
// del logo con el armado de siempre. Sin IA de imagen ni placa de video: solo el texto del director y la voz.

async function escribirStickman(apiKey: string, g: GuionVideo, material: string): Promise<PiezaStick | null> {
  const locuciones = g.escenas.map((e) => e.locucion)
  const mensaje = [
    `Video: «${g.titulo}».`,
    `FONDOS: ${FONDOS_STICK.join(', ')}.`,
    `OBJETOS: ${OBJETOS_STICK.join(', ')}.`,
    `CARAS: ${CARAS_STICK.join(', ')}. POSES: ${POSES_STICK.join(', ')}.`,
    `ELENCO (id: quién es):\n${Object.entries(ELENCO_STICK).map(([id, q]) => `- ${id}: ${q}`).join('\n')}`,
    `Material (para entender el caso, no para copiar cifras): ${material.slice(0, 1500)}`,
    ...g.escenas.map((e, i) => `Escena ${i + 1} (${segundosStick(e.locucion).toFixed(1)} s): dice «${e.locucion}». Idea visual: ${e.prompt_imagen || e.busqueda_en || e.busqueda || '-'}`),
  ].join('\n')
  const pedir = async (texto: string) => {
    const res = await fetchOpenRouter(`${FUNCTION_NAME}-stickman`, OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
      },
      body: JSON.stringify({
        model: MODELO.equilibrado,
        messages: [{ role: 'system', content: STICKMAN_SYSTEM }, { role: 'user', content: texto }],
        max_tokens: 8000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(120_000),
    }).catch(() => null)
    if (!res?.ok) return null
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    return leerStickman(d.choices?.[0]?.message?.content ?? null, locuciones)
  }
  return await pedir(mensaje) ?? await pedir(`${mensaje}\n\nLa respuesta anterior no se pudo leer: devolvé SOLO el JSON pedido, con una toma por escena.`)
}

async function videoStickman(
  req: Request, admin: Admin, autorId: string,
  o: { id: string; g: GuionVideo; material: string; apiKey: string; frase_central?: string },
) {
  const { id, g } = o
  const fallar = async (motivo: string) => {
    await admin.from('contenidos').update({ reel_estado: 'error', notas_internas: `No se pudo armar el video stickman: ${motivo}` }).eq('id', id)
    await avisar({ tipo: 'error', formato: 'video', id, titulo: g.titulo, estado: 'No se pudo armar el video stickman', lineas: [motivo] }, { admin }).catch(() => {})
    return json(req, { error: `${motivo} El guion quedó como borrador.`, contenido: id }, 502)
  }
  const tomas = await escribirStickman(o.apiKey, g, o.material)
  logLlmCall(admin, autorId, FUNCTION_NAME, estimateBytes(STICKMAN_SYSTEM + o.material.slice(0, 1500)))
  if (!tomas) return await fallar('La IA no pudo dirigir las tomas.')
  try {
    const rutas = rutasPieza(id)
    const subida = (ruta: string) => subidaMedio(admin, HISTORIAS_BUCKET, ruta)
    const [subirVideo, subirPortada, subirPortadaB] = await Promise.all([subida(rutas.video), subida(rutas.portada), subida(rutas.portada_b)])
    const musica = await elegirMusica(admin, 'stickman').catch(() => null) ?? undefined
    const pieza = {
      id, tipo: 'stickman' as const, titulo: g.titulo,
      escenas: g.escenas.map((e) => ({ texto: e.locucion })),
      stickman: tomas, musica, voz_de: vozVideos(),
      subir_video_a: subirVideo, subir_portada_a: subirPortada, subir_portada_b_a: subirPortadaB,
    }
    const resumen = resumenStick(tomas)
    await guardarManifiesto(admin, {
      contenido_id: id, formato: 'video', universo: 'stickman', material: o.material,
      manifiesto: manifiestoEscenas(g, {
        universo: 'stickman', frase_central: o.frase_central,
        pista_id: (musica as { id?: string } | undefined)?.id ?? null, fondos: resumen,
      }),
    }).catch(() => {})
    const r = await mandarEscenas(pieza as unknown as PiezaEscenas)
    const { data: c } = await admin.from('contenidos').select('notas_internas').eq('id', id).maybeSingle()
    await admin.from('contenidos').update({
      reel_estado: 'procesando',
      notas_internas: `${(c as { notas_internas?: string } | null)?.notas_internas ?? ''}\n\nTomas stickman:\n${resumen.join('\n')}`.trim().slice(0, 5000),
    }).eq('id', id)
    console.log(`[${FUNCTION_NAME}] video ${id}: stickman ${tomas.tomas.length} tomas, trabajo ${r.trabajo}`)
    return json(req, { contenido: id, trabajo: r.trabajo, formato: 'reel', textos: { titulo: g.titulo, escenas: g.escenas.length } })
  } catch (e) {
    return await fallar(`No se pudo pedir el video a la fábrica: ${e instanceof Error ? e.message : String(e)}.`)
  }
}

// ── Storyboard antes de producir (06/12/2026) ──────────────────────────────
// El mundo que escribió el director se manda a la fábrica de contenidos como pieza 'storyboard': un cuadro real por
// plano (Eevee a mitad de resolución en la VPS, gratis) y las páginas con la hoja de Marco. Llega por el bot de
// contenidos con Aprobar y producir (sb_ok), Corregir (sb_cor) y Descartar (sb_no); _shared/storyboard-bot.ts.

function storyboardConOk(): boolean {
  return (Deno.env.get('STORYBOARD_CON_OK') ?? '').trim().toLowerCase() !== 'no'
}

interface DatosStoryboard { g: GuionVideo; material: string; fuentes: string[]; frase_central?: string; serie?: string | null; autor: string }
interface FilaStoryboard {
  id: string; contenido_id: string; version: number; estado: string; datos: DatosStoryboard; mundo: Mundo3d
  cuadros: unknown[]; segundos: number[]; paginas: string[]; pdf: string | null; correcciones: { texto: string; at: string }[]
  telegram_msgs: number[] | null
}
const COLS_SB = 'id, contenido_id, version, estado, datos, mundo, cuadros, segundos, paginas, pdf, correcciones, telegram_msgs'

function botonesStoryboard(id: string) {
  return [
    [{ text: 'Aprobar y producir', callback_data: `sb_ok:${id}` }],
    [{ text: 'Corregir', callback_data: `sb_cor:${id}` }, { text: 'Descartar', callback_data: `sb_no:${id}` }],
  ]
}

async function pedirStoryboard(
  req: Request, admin: Admin, autorId: string,
  o: { id: string; g: GuionVideo; material: string; fuentes: string[]; frase_central?: string; serie?: string | null; mundo: Mundo3d; cambio?: string },
) {
  const { id, g, mundo } = o
  const locuciones = g.escenas.map((e) => e.locucion)
  const segundos = locuciones.map(segundosDeLocucion)
  const musica = await elegirMusica(admin, 'escenario').catch(() => null)
  let nombreMusica: string | null = null
  if (musica?.id) {
    const { data: m } = await admin.from('banco_medios').select('nombre').eq('id', musica.id).maybeSingle()
    nombreMusica = ((m as { nombre?: string } | null)?.nombre ?? '').replace(/\.[a-z0-9]{2,4}$/i, '') || null
  }
  const cuadros = cuadrosStoryboard(mundo, locuciones, segundos, nombreMusica)
  const { data: previa } = await admin.from('video_storyboards').select(COLS_SB).eq('contenido_id', id).maybeSingle()
  const p = previa as FilaStoryboard | null
  const version = p ? p.version + 1 : 1
  const ahora = new Date().toISOString()
  const datos: DatosStoryboard = { g, material: o.material.slice(0, 10000), fuentes: o.fuentes, frase_central: o.frase_central, serie: o.serie ?? null, autor: autorId }
  const { data: fila, error } = await admin.from('video_storyboards').upsert({
    contenido_id: id, version, estado: 'armando', datos, mundo, cuadros, segundos, paginas: [], pdf: null, error: null,
    correcciones: [...(p?.correcciones ?? []), ...(o.cambio ? [{ texto: o.cambio.slice(0, 2000), at: ahora }] : [])],
    updated_at: ahora,
  }, { onConflict: 'contenido_id' }).select('id').single()
  if (error || !fila) return json(req, { error: `No se pudo guardar el storyboard: ${error?.message}` }, 500)
  await admin.from('contenidos').update({ reel_estado: 'storyboard' }).eq('id', id)

  const n = Math.min(10, Math.ceil(cuadros.length / CUADROS_POR_PAGINA) + 1)
  const subidas: string[] = []
  for (let i = 0; i < n; i++) {
    const { data: u } = await admin.storage.from(HISTORIAS_BUCKET).createSignedUploadUrl(`piezas/${id}/storyboard-v${version}-${i + 1}.jpg`, { upsert: true })
    if (u?.signedUrl) subidas.push(u.signedUrl)
  }
  const { fecha } = ahoraEnArgentina(new Date())
  const pieza = {
    id, tipo: 'storyboard', version,
    titulo: o.serie === 'martin' ? `Los casos de Martín · ${g.titulo}` : g.titulo,
    fecha: `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(2, 4)}`,
    escenas: locuciones.map((texto) => ({ texto })), segundos, mundo, cuadros, subir_paginas_a: subidas,
  }
  try {
    const r = await mandarEscenas(pieza as unknown as PiezaEscenas)
    console.log(`[${FUNCTION_NAME}] video ${id}: storyboard v${version} (${cuadros.length} planos), trabajo ${r.trabajo}`)
    return json(req, { contenido: id, storyboard: (fila as { id: string }).id, version, planos: cuadros.length, trabajo: r.trabajo })
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    await admin.from('video_storyboards').update({ estado: 'error', error: motivo.slice(0, 500) }).eq('id', (fila as { id: string }).id)
    await avisar({ tipo: 'error', formato: 'video', id, titulo: g.titulo, estado: 'No se pudo armar el storyboard', lineas: [motivo] }, { admin })
    return json(req, { error: `No se pudo pedir el storyboard: ${motivo}` }, 502)
  }
}

/** La fábrica terminó las páginas: PDF, estado 'esperando' y aviso a Marco con las páginas y los botones. */
async function avisoStoryboard(admin: Admin, f: FilaStoryboard, p: { listo: boolean; error: string | null; paginas?: number | null }) {
  const titulo = f.datos.g.titulo
  if (!p.listo || !p.paginas) {
    await admin.from('video_storyboards').update({ estado: 'error', error: (p.error ?? 'sin páginas').slice(0, 500) }).eq('id', f.id)
    await avisar({ tipo: 'error', formato: 'video', id: f.contenido_id, titulo, estado: 'No se pudo armar el storyboard',
      lineas: [p.error ?? 'La fábrica no devolvió páginas.', 'Podés pedir que lo rehaga con Corregir o descartarlo.'] },
    { admin, botones: botonesStoryboard(f.id) })
    return
  }
  const rutas = Array.from({ length: p.paginas }, (_, i) => `piezas/${f.contenido_id}/storyboard-v${f.version}-${i + 1}.jpg`)
  // PDF con las páginas (como la hoja de Marco), para imprimir o mirar en grande.
  let pdf: string | null = null
  try {
    const doc = await PDFDocument.create()
    for (const r of rutas) {
      const { data } = await admin.storage.from(HISTORIAS_BUCKET).download(r)
      if (!data) continue
      const img = await doc.embedJpg(new Uint8Array(await data.arrayBuffer()))
      doc.addPage([img.width, img.height]).drawImage(img, { x: 0, y: 0, width: img.width, height: img.height })
    }
    const ruta = `piezas/${f.contenido_id}/storyboard-v${f.version}.pdf`
    const { error } = await admin.storage.from(HISTORIAS_BUCKET).upload(ruta, await doc.save(), { contentType: 'application/pdf', upsert: true })
    if (!error) pdf = ruta
  } catch (e) {
    console.warn(`[${FUNCTION_NAME}] storyboard ${f.id}: sin PDF (${e instanceof Error ? e.message : e})`)
  }
  await admin.from('video_storyboards').update({ estado: 'esperando', paginas: rutas, pdf, error: null, updated_at: new Date().toISOString() }).eq('id', f.id)
  const cuadros = f.cuadros as { escena: number }[]
  // El bucket es privado: Telegram baja las páginas y el PDF con links firmados.
  const firmar = async (r: string) => (await admin.storage.from(HISTORIAS_BUCKET).createSignedUrl(r, 6 * 3600)).data?.signedUrl ?? null
  const fotos = (await Promise.all(rutas.map(firmar))).filter((u): u is string => !!u)
  const mid = await avisar({
    tipo: 'storyboard', formato: f.datos.serie === 'martin' ? 'serie3d' : 'video', id: f.contenido_id, titulo,
    estado: 'Espera tu OK para producir',
    lineas: [
      `${resumenStoryboard(cuadros as never, f.segundos)}${f.version > 1 ? ` · versión ${f.version}` : ''}.`,
      'Cada cuadro: escena, plano, duración, acción, diálogo y audio. Los cuadros son de prueba (menor calidad que el video).',
      'Para corregir, tocá Corregir o respondé a este mensaje (por ejemplo «2.1: más cerca de Martín» o «en la escena 4, que el abogado señale la ley»).',
    ],
  }, { medio: { fotos }, botones: botonesStoryboard(f.id), esperaOk: true, admin })
  const msgs = [...(f.telegram_msgs ?? []), ...(mid ? [mid] : [])]
  const bot = botContenidos()
  const pdfUrl = pdf ? await firmar(pdf) : null
  if (bot && pdfUrl) {
    const r = await fetch(`https://api.telegram.org/bot${bot.token}/sendDocument`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: bot.chat, document: pdfUrl, caption: `Storyboard en PDF · «${titulo}»` }),
    }).catch(() => null)
    const j = await r?.json().catch(() => null) as { result?: { message_id?: number } } | null
    if (j?.result?.message_id) msgs.push(j.result.message_id)
  }
  await admin.from('video_storyboards').update({ telegram_chat: bot?.chat ?? null, telegram_msgs: msgs.slice(-20) }).eq('id', f.id)
}

async function filaStoryboard(admin: Admin, id: string): Promise<FilaStoryboard | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await admin.from('video_storyboards').select(COLS_SB).eq('id', id).maybeSingle()
  return data as FilaStoryboard | null
}

/** 'storyboard_aprobar': se produce el mundo del storyboard tal cual (voz, Blender en Modal, armado). */
async function storyboardAprobar(req: Request, admin: Admin, autorId: string, body: { storyboard_id?: string }) {
  const ahora = new Date().toISOString()
  const { data } = await admin.from('video_storyboards').update({ estado: 'aprobado', decidido_por: autorId, decidido_at: ahora, updated_at: ahora })
    .eq('id', String(body.storyboard_id ?? '')).eq('estado', 'esperando').select(COLS_SB).maybeSingle()
  const f = data as FilaStoryboard | null
  if (!f) return json(req, { error: 'Ese storyboard ya se aprobó, se está corrigiendo o se descartó.' }, 409)
  await admin.from('contenidos').update({ reel_estado: 'procesando' }).eq('id', f.contenido_id)
  await asignarCostos(f.contenido_id)
  const d = f.datos
  return await videoEscenario(req, admin, d.autor || autorId, {
    id: f.contenido_id, g: d.g, material: d.material, fuentes: d.fuentes ?? [], frase_central: d.frase_central, serie: d.serie ?? null,
    apiKey: Deno.env.get('OPENROUTER_API_KEY') ?? '', mundo: f.mundo,
  })
}

/** Lo que hace falta para volver a producir un capítulo 3D tal cual (contenido_expedientes.produccion). */
interface Produccion3d {
  version: 1; autor: string; g: GuionVideo; material: string; fuentes: string[]; frase_central: string | null
  serie: string | null; mundo: Mundo3d; guardado_at: string
}

async function guardarProduccion(admin: Admin, contenidoId: string, p: Produccion3d) {
  const { error } = await admin.from('contenido_expedientes').update({ produccion: p }).eq('contenido_id', contenidoId)
  if (error) console.warn(`[${FUNCTION_NAME}] produccion ${contenidoId}:`, error.message)
}

/**
 * 'reproducir' (08/12/2026): vuelve a producir un capítulo 3D con el mismo guion y el mismo mundo (voz, Blender en
 * Modal y armado), sin IA de texto ni storyboard. Sirve cuando cambia la fábrica (colores, gráficos, portada) y un
 * capítulo ya hecho tiene que salir con lo nuevo. Mantiene el estado y la fecha: la fábrica pisa video.mp4 y
 * portada.jpg y avisoPiezas vuelve a apuntar el contenido ahí. Solo el sistema o quien administra la caja (Marco).
 */
async function reproducir(req: Request, admin: Admin, body: { contenido_id?: string }) {
  const id = String(body.contenido_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(req, { error: 'contenido_id inválido' }, 400)
  const { data: e } = await admin.from('contenido_expedientes').select('produccion').eq('contenido_id', id).maybeSingle()
  const p = (e as { produccion?: Produccion3d | null } | null)?.produccion
  if (!p?.mundo || !p.g) return json(req, { error: 'Ese video no tiene guardado el mundo 3D (se produjo antes del 08/12/2026).' }, 409)
  const { data: c } = await admin.from('contenidos').update({ reel_estado: 'procesando' })
    .eq('id', id).neq('reel_estado', 'procesando').is('deleted_at', null).select('id').maybeSingle()
  if (!c) return json(req, { error: 'Ese contenido no existe o ya se está fabricando.' }, 409)
  await asignarCostos(id)
  return await videoEscenario(req, admin, p.autor, {
    id, g: p.g, material: p.material, fuentes: p.fuentes ?? [], frase_central: p.frase_central ?? undefined,
    serie: p.serie, apiKey: Deno.env.get('OPENROUTER_API_KEY') ?? '', mundo: p.mundo,
  })
}

interface PedidoPortadas { contenido_id?: string; seg?: number; titulo?: string; area?: string }
/**
 * 'rehacer_portadas' (24/12/2026, solo el sistema): vuelve a armar las dos portadas de un reel ya hecho con el diseño
 * nuevo, sin tocar el video. `seg`: de qué segundo sale el cuadro (sin cartel arriba). El archivo lleva la hora en el
 * nombre para que ninguna copia vieja quede en caché.
 */
async function rehacerPortadas(req: Request, admin: Admin, b: PedidoPortadas) {
  const id = String(b.contenido_id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(req, { error: 'contenido_id inválido' }, 400)
  const { data } = await admin.from('contenidos').select('titulo, video_url, instagram_media_id, reel_trabajo_id')
    .eq('id', id).eq('instagram_formato', 'reel').is('deleted_at', null).maybeSingle()
  const c = data as { titulo: string; video_url: string | null; instagram_media_id: string | null; reel_trabajo_id: string | null } | null
  if (!c?.video_url || c.instagram_media_id) return json(req, { error: 'No es un reel terminado sin publicar' }, 409)
  const capitulo = await esCapituloPieza(admin, id)
  const natural = capitulo || c.reel_trabajo_id ? 'imagen' : 'azul'
  const base = `piezas/${id}/portada-${Date.now()}`
  const [a, otra] = await Promise.all([`${base}.jpg`, `${base}-b.jpg`].map((r) => subidaMedio(admin, HISTORIAS_BUCKET, r)))
  const r = await fetch(`${(Deno.env.get('FABRICA_CONTENIDOS_URL') || CONTENIDOS_DEFAULT).replace(/\/$/, '')}/portada`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${Deno.env.get('FABRICA_REELS_TOKEN') ?? ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: c.video_url, seg: b.seg, titulo: b.titulo ?? c.titulo, area: b.area,
      ...(capitulo ? { serie: 'martin', capitulo: await capituloMartin(admin, id) } : {}),
      subir_portada_a: a, subir_portada_b_a: capitulo || c.reel_trabajo_id ? otra : undefined,
    }),
    signal: AbortSignal.timeout(90_000),
  })
  if (!r.ok) return json(req, { error: `La fábrica no pudo: ${(await r.text()).slice(0, 200)}` }, 502)
  const URL_SB = Deno.env.get('SUPABASE_URL')!
  const { error } = await admin.from('contenidos').update({
    imagen_url: urlStorage(URL_SB, HISTORIAS_BUCKET, `${base}.jpg`), portada_alt: await urlSiExiste(admin, URL_SB, `${base}-b.jpg`), portada_cara: natural,
  }).eq('id', id).is('instagram_media_id', null)
  if (error) return json(req, { error: error.message }, 500)
  return json(req, { ok: true, cara: natural, orden: await ordenarPortadas(admin) })
}

/** 'storyboard_corregir': el director rehace el mundo con el pedido de Marco y vuelve a llegar el storyboard. */
async function storyboardCorregir(req: Request, admin: Admin, autorId: string, body: { storyboard_id?: string; cambio?: string }) {
  const cambio = String(body.cambio ?? '').trim().slice(0, 3000)
  if (cambio.length < 3) return json(req, { error: 'Decime qué cambiar.' }, 400)
  const { data } = await admin.from('video_storyboards').update({ estado: 'corrigiendo', updated_at: new Date().toISOString() })
    .eq('id', String(body.storyboard_id ?? '')).in('estado', ['esperando', 'error']).select(COLS_SB).maybeSingle()
  const f = data as FilaStoryboard | null
  if (!f) return json(req, { error: 'Ese storyboard ya no espera cambios.' }, 409)
  await asignarCostos(f.contenido_id)
  const d = f.datos
  enSegundoPlano((async () => {
    const r = await videoEscenario(req, admin, d.autor || autorId, {
      id: f.contenido_id, g: d.g, material: d.material, fuentes: d.fuentes ?? [], frase_central: d.frase_central, serie: d.serie ?? null,
      apiKey: Deno.env.get('OPENROUTER_API_KEY') ?? '', cambio, anterior: f.mundo,
    }).catch((e) => json(req, { error: e instanceof Error ? e.message : String(e) }, 500))
    if (!r.ok) {
      const motivo = ((await r.clone().json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`
      await admin.from('video_storyboards').update({ estado: 'esperando', error: motivo.slice(0, 500) }).eq('id', f.id).eq('estado', 'corrigiendo')
      await avisar({ tipo: 'error', formato: 'video', id: f.contenido_id, titulo: d.g.titulo,
        estado: 'No pude aplicar el cambio; sigue esperando el storyboard anterior', lineas: [motivo] }, { botones: botonesStoryboard(f.id), admin })
    }
  })())
  return json(req, { ok: true, corrigiendo: true }, 202)
}

/** 'storyboard_descartar': el video no se hace (borrador archivado y la propuesta, si la había, descartada). */
async function storyboardDescartar(req: Request, admin: Admin, autorId: string, body: { storyboard_id?: string }) {
  const { data } = await admin.from('video_storyboards').update({ estado: 'descartado', decidido_por: autorId, decidido_at: new Date().toISOString() })
    .eq('id', String(body.storyboard_id ?? '')).in('estado', ['esperando', 'error']).select('contenido_id').maybeSingle()
  const cid = (data as { contenido_id?: string } | null)?.contenido_id
  if (!cid) return json(req, { error: 'Ese storyboard ya no está para descartar.' }, 409)
  await admin.from('contenidos').update({ estado: 'archivado', reel_estado: null }).eq('id', cid)
  await admin.from('contenido_propuestas').update({ estado: 'descartada', updated_at: new Date().toISOString() }).eq('contenido_id', cid)
  return json(req, { ok: true, contenido: cid })
}

/**
 * Quién lee los videos: 'marco' (su voz clonada en ElevenLabs, la llama la VPS) o 'daniela' (Piper). Secreto
 * VOZ_VIDEOS; por defecto Marco desde el 04/12/2026.
 */
function vozVideos(): 'marco' | 'daniela' {
  return (Deno.env.get('VOZ_VIDEOS') ?? '').trim().toLowerCase() === 'daniela' ? 'daniela' : 'marco'
}

/** ElevenLabs plan Creator: US$ 22 por 131.000 caracteres (04/12/2026). */
const USD_POR_CARACTER_ELEVENLABS = 22 / 131_000
/**
 * Placa de video en Modal (L4 con su CPU y memoria), estimado: cada toma es un contenedor que arranca, renderiza y
 * queda un rato encendido. Calibrado con la facturación del 05/12/2026 (un video de 8 tomas, unos US$ 1).
 */
const USD_POR_SEGUNDO_MODAL = 0.00034
const MODAL_ARRANQUE_SEG = 90

/** Pedido de un video por escenas para la fábrica de contenidos (pieza tipo 'escenas'). */
interface PiezaEscenas {
  id: string; tipo: 'escenas'; titulo: string; subtitulos: 'grandes'
  escenas: { texto: string; visual?: VisualVps & { sostener?: boolean } }[]
  voz_de?: 'marco' | 'daniela'
  musica?: { url: string; volumen: number }
  subir_video_a: string; subir_portada_a: string; subir_portada_b_a?: string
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
      const st = await conCostoDe(f.contenido_id, () => estadoAnimacion(e.job, 'animar-escena')).catch(() => ({ estado: 'pending' }))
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
  const [art, notas, ideas, cons, recientes, props, res, descP, descC] = await Promise.all([
    admin.from('editorial_articulos').select('titulo, bajada, cuerpo').in('estado', ['aprobado', 'publicado'])
      .order('updated_at', { ascending: false }).limit(5),
    admin.from('web_notas').select('titulo, bajada, cuerpo').eq('estado', 'publicada')
      .order('publicada_at', { ascending: false }).limit(5),
    admin.from('contenidos').select('titulo, cuerpo').eq('categoria', 'instagram').eq('estado', 'borrador')
      .is('deleted_at', null).is('imagen_url', null).is('video_url', null).is('reel_estado', null)
      .not('cuerpo', 'is', null).order('updated_at', { ascending: false }).limit(6),
    admin.from('consultas').select('areas_derecho, tipo_asunto').gte('created_at', hace(30)).limit(500),
    // Lo archivado sin motivo (pruebas del desarrollo) no cuenta como tema ya hecho.
    admin.from('contenidos').select('titulo').eq('categoria', 'instagram').is('deleted_at', null)
      .or('estado.neq.archivado,motivo_descarte.not.is.null')
      .gte('created_at', hace(45)).order('created_at', { ascending: false }).limit(40),
    admin.from('contenido_propuestas').select('titulo').gte('created_at', hace(30)).neq('estado', 'error').limit(40),
    admin.from('redes_resultados')
      .select('tipo, texto, contenido_titulo, vistas, alcance, me_gusta, comentarios, guardados, compartidos')
      .eq('red', 'instagram').gte('publicado_at', hace(120)).order('publicado_at', { ascending: false }).limit(60),
    // Descartes con motivo (si la columna todavía no existe, vuelve vacío y el lote sigue igual).
    admin.from('contenido_propuestas').select('titulo, motivo_descarte').eq('estado', 'descartada')
      .not('motivo_descarte', 'is', null).gte('updated_at', hace(30)).limit(30),
    admin.from('contenidos').select('titulo, motivo_descarte').eq('categoria', 'instagram')
      .not('motivo_descarte', 'is', null).gte('updated_at', hace(30)).limit(30),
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
    // Cómo les fue: el título del contenido si salió de MR System; si no, el comienzo del texto publicado.
    resultados: ((res.data ?? []) as {
      tipo: string | null; texto: string | null; contenido_titulo: string | null; vistas: number | null; alcance: number | null
      me_gusta: number | null; comentarios: number | null; guardados: number | null; compartidos: number | null
    }[]).map((r) => ({ ...r, tema: extracto(r.contenido_titulo || r.texto, 110) })),
    descartes: [...((descP.data ?? []) as { titulo: string; motivo_descarte: string }[]),
      ...((descC.data ?? []) as { titulo: string; motivo_descarte: string }[])]
      .filter((d) => d.titulo).map((d) => ({ titulo: d.titulo, motivo: d.motivo_descarte })),
  }
}

/** Días del lote que ya tienen pieza (aprobada o publicada) o propuesta pendiente, del feed y de historias. */
/** Días del feed y turnos de historia ('2026-12-08 18:00') ya tomados por una pieza o una propuesta pendiente. */
async function diasOcupadosLote(admin: Admin, dias: string[]): Promise<{ feed: Set<string>; historias: Set<string> }> {
  const [cont, props] = await Promise.all([
    admin.from('contenidos').select('publicar_el, publicar_hora, instagram_formato').eq('categoria', 'instagram').is('deleted_at', null)
      .in('estado', ['aprobado', 'publicado']).in('publicar_el', dias),
    admin.from('contenido_propuestas').select('publicar_el, publicar_hora, formato')
      .in('estado', ['propuesta', 'en_cola', 'en_fabrica']).in('publicar_el', dias),
  ])
  const out = { feed: new Set<string>(), historias: new Set<string>() }
  const anotar = (fecha: string | null, hora: string | null, formato: string | null) => {
    if (!fecha) return
    if (formato === 'historia') out.historias.add(`${fecha.slice(0, 10)} ${turnoHistoria(hora)}`)
    else out.feed.add(fecha.slice(0, 10))
  }
  for (const r of (cont.data ?? []) as { publicar_el: string | null; publicar_hora: string | null; instagram_formato: string | null }[]) anotar(r.publicar_el, r.publicar_hora, r.instagram_formato)
  for (const r of (props.data ?? []) as { publicar_el: string | null; publicar_hora: string | null; formato: string | null }[]) anotar(r.publicar_el, r.publicar_hora, r.formato)
  return out
}

interface PropuestaFila {
  id: string; formato: FormatoPieza; titulo: string; material: string; por_que: string | null; fuente: string | null
  con_voz: boolean; publicar_el: string | null; publicar_hora: string | null; fondos: FondoStock[]; fondo: FondoStock | null
  estado: string
  /** Capítulo de «Los casos de Martín»: se fabrica como video 3D del Escenario. */
  serie: string | null
  /** Mundo de color del día: «¿Es legal si…?» (video stickman) o «Archivo» (video collage). */
  mundo?: Acento | null
  /** Lo que la revisión de citas encontró antes del OK (revisarCitas): null si está bien. */
  aviso_juridico?: string | null
}

/**
 * Cada propuesta a Marco por Telegram, con la imagen del primer fondo y los botones Hacer / Descartar, y al final
 * «Aprobar todas» (callback cp_todas:<lote en ms>): las que no descartó van a la cola de la fábrica.
 */
function resumenFeed(filas: PropuestaFila[]): string {
  const caps = filas.filter((f) => f.serie).length
  const resto = describirMezcla(filas.filter((f) => !f.serie).map((f) => f.formato))
  return [caps ? `${caps} ${caps === 1 ? 'capítulo 3D' : 'capítulos 3D'} de «Los casos de Martín»` : '', resto].filter(Boolean).join(', ')
}

async function avisarPropuestas(filas: PropuestaFila[], lote: string, aPedido?: string) {
  const bot = botContenidos()
  if (!bot || !filas.length) return
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const todas = (n: number, que: string): TgButton[][] => [[{ text: `Aprobar ${que} (${n})`, callback_data: `cp_todas:${Date.parse(lote)}` }]]
  // Historias: un solo aviso con la lista (son muchas y cortas) y «Aprobar las N»; se revisan en Contenidos.
  if (filas.every((f) => f.formato === 'historia')) {
    await avisar({
      tipo: 'propuesta', formato: 'Historias de la semana', titulo: aPedido ? `Lo que pediste: ${aPedido}` : null,
      estado: `Espera tu OK · ${filas.length} historias, dos por día (10:00 y 18:00)`,
      lineas: [filas.map((f) => `${codigo(f.id)} ${diaCorto(f.publicar_el, f.publicar_hora)} · ${f.titulo}${f.aviso_juridico ? ' (cita a revisar)' : ''}`).join('\n'),
        ...filas.filter((f) => f.aviso_juridico).map((f) => `${codigo(f.id)} Cita a revisar: ${f.aviso_juridico}`),
        'Aprobadas, se arman de a poco y cada una sale en su turno. Se corrigen en Contenidos › Pendientes.'],
    }, { admin, esperaOk: true, botones: todas(filas.length, 'las historias') })
    return
  }
  // Feed: una cabecera del lote, una propuesta por mensaje (con su fondo) y al final «Aprobar todas».
  await avisar({
    tipo: 'propuesta', formato: 'Feed de la semana', titulo: aPedido ? `Lo que pediste: ${aPedido}` : null,
    estado: `Espera tu OK · ${filas.length} propuestas del ${diaCorto(filas[0]?.publicar_el)} al ${diaCorto(filas[filas.length - 1]?.publicar_el)}`,
    lineas: [resumenFeed(filas), aPedido ? null : 'Si mandás un video tuyo, sale primero y el reel de ese día se corre. El domingo queda libre.',
      'Lo que aprobás se arma y se programa solo; cada pieza te llega antes de salir.'],
  }, { admin, esperaOk: true })
  for (const [i, f] of filas.entries()) {
    const texto = textoTelegramPropuesta({ ...f, id: f.id, por_que: f.por_que ?? '', fuente: f.fuente ?? '', publicar_el: f.publicar_el ?? '', publicar_hora: f.publicar_hora ?? '', aviso_juridico: f.aviso_juridico ?? null }, i + 1, filas.length)
    const kb = teclado(f.id, [[{ text: 'Aprobar', callback_data: `cp_si:${f.id}` }, { text: 'Descartar', callback_data: `cp_no:${f.id}` }]])
    const foto = f.fondos[0]?.vista || f.fondos[0]?.miniatura
    const ok = foto && await fetch(`https://api.telegram.org/bot${bot.token}/sendPhoto`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: bot.chat, photo: foto, caption: texto, reply_markup: { inline_keyboard: kb } }),
    }).then((r) => r.ok).catch(() => false)
    if (!ok) await tgSendKb(bot.token, bot.chat, texto, kb)
  }
  if (filas.length > 1) {
    await avisar({ tipo: 'propuesta', formato: 'Feed de la semana', estado: `Aprobar todas confirma las ${filas.length} que no descartaste` },
      { admin, sinCosto: true, botones: todas(filas.length, 'todas') })
  }
}

/**
 * 'guiones_semana' (cron contenido-guiones, sábados 10:30 AR): GUIONES_POR_SEMANA tarjetas para que Marco se grabe en
 * selfie, una sola toma cada una (selfie-core.ts), una por eje. Cada una llega por el bot de contenidos; respondiendo
 * con el video, se arma el reel. Con { sin_enviar: true } devuelve las tarjetas sin guardarlas ni mandarlas.
 * Con { tarjetas: [...] } (22/12/2026) manda esas, ya escritas, sin pedirle nada a la IA; pasan el mismo control.
 */
async function guionesSemana(req: Request, admin: Admin, autorId: string, sinEnviar = false, escritas?: unknown) {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  const bot = botContenidos()
  if (!bot && !sinEnviar) return json(req, { error: 'Falta el bot de contenidos' }, 500)
  let crudo: unknown = escritas ? { tarjetas: escritas } : null
  if (!escritas) {
    const { fecha: hoy } = ahoraEnArgentina(new Date())
    const f = await juntarFuentes(admin, hoy)
    const { data: previos } = await admin.from('contenidos').select('titulo').eq('categoria', 'video_guion')
      .gte('created_at', new Date(Date.now() - DIAS_SIN_REPETIR_FUENTE * 86_400_000).toISOString())
      .order('created_at', { ascending: false }).limit(60)
    const { mejores } = rankingResultados(f.resultados ?? [])
    const pedido = pedidoSelfie({
      ejes: ejesDeLaSemana(GUIONES_POR_SEMANA, Math.floor(Date.parse(hoy) / (7 * 86_400_000))),
      temas: f.temasConsultas.map((t) => t.tema),
      mejores: mejores.slice(0, 5).map((m) => m.tema),
      repetidos: [...((previos ?? []) as { titulo: string }[]).map((p) => p.titulo), ...f.recientes].slice(0, 50),
    })
    const bytes = estimateBytes(SELFIE_SYSTEM + pedido)
    const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, bytes)
    if (!guard.ok) return json(req, { error: guard.error }, guard.status)
    const res = await fetchOpenRouter(`${FUNCTION_NAME}-selfie`, OPENROUTER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos' },
      body: JSON.stringify({
        model: MODELO.preciso, max_tokens: 4000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: SELFIE_SYSTEM }, { role: 'user', content: pedido }],
      }),
    })
    logLlmCall(admin, autorId, FUNCTION_NAME, bytes)
    const contenido = res.ok ? (await res.json() as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '' : ''
    try { crudo = JSON.parse(contenido.slice(contenido.indexOf('{'), contenido.lastIndexOf('}') + 1)) } catch { crudo = null }
  }
  const tarjetas = leerTarjetas(crudo, GUIONES_POR_SEMANA)

  const hechos: { id: string; guion: Guion & { modo: string; lugar: string } }[] = []
  for (const t of tarjetas) {
    const g = {
      tema: EJES_SELFIE.find((e) => e.id === t.eje)?.nombre ?? '', titulo: t.titulo, duracion_estimada: 'menos de un minuto',
      hooks: t.ganchos, escenas: t.ideas.map((a_camara, i) => ({ n: i + 1, a_camara, visual: '', texto_pantalla: '' })),
      cierre: t.cierre, cta: '', notas_edicion: '', modo: 'selfie', lugar: t.lugar,
    }
    if (sinEnviar) { hechos.push({ id: '', guion: g }); continue }
    const { data: ins, error } = await admin.from('contenidos')
      .insert({ ...guionAContenidoRow(g, autorId, null, ''), notas_internas: `Selfie · ${g.tema}` }).select('id').single()
    if (error || !ins) { console.error(`[${FUNCTION_NAME}] guion:`, error?.message); continue }
    hechos.push({ id: (ins as { id: string }).id, guion: g })
  }
  if (!hechos.length) return json(req, { error: 'La IA no armó guiones que sirvan' }, 502)
  if (sinEnviar || !bot) return json(req, { ok: true, tarjetas: hechos.map((h, i) => textoGuionParaGrabar(h.guion, i + 1, hechos.length)) })

  await avisar({
    tipo: 'guion', estado: `${hechos.length} ideas para grabarte en selfie`,
    lineas: ['Una sola toma cada una, sin trípode. Elegí las que te salgan y grabalas seguidas: con 15 minutos alcanza. Respondé a cada mensaje con su video y te mando el reel armado.'],
  }, { admin, sinCosto: true })
  for (const [i, h] of hechos.entries()) {
    const r = await fetch(`https://api.telegram.org/bot${bot.token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: bot.chat, text: textoGuionParaGrabar(h.guion, i + 1, hechos.length, h.id), disable_web_page_preview: true }),
    }).then((x) => x.json()).catch(() => null) as { ok?: boolean; result?: { message_id: number } } | null
    if (r?.ok && r.result) {
      await admin.from('contenido_telegram').insert({ chat_id: bot.chat, message_id: r.result.message_id, contenido_id: h.id })
    }
  }
  return json(req, { ok: true, guiones: hechos.length, ids: hechos.map((h) => h.id) })
}

/**
 * Descarta las propuestas que nadie respondió: las de más de DIAS_VENCE_PROPUESTA días y las cuyo día ya pasó. Corre
 * al proponer y en cada vuelta de la cola, así no quedan colgadas en la semana.
 */
async function vencerPropuestas(admin: Admin, ahora = new Date()) {
  const { fecha: hoy } = ahoraEnArgentina(ahora)
  await admin.from('contenido_propuestas').update({ estado: 'descartada', error: 'Venció sin respuesta', updated_at: ahora.toISOString() })
    .eq('estado', 'propuesta').lt('created_at', new Date(ahora.getTime() - DIAS_VENCE_PROPUESTA * 86_400_000).toISOString())
  await admin.from('contenido_propuestas').update({ estado: 'descartada', error: 'Pasó su día sin respuesta', updated_at: ahora.toISOString() })
    .eq('estado', 'propuesta').lt('publicar_el', hoy)
  // Las que fallaron ya se avisaron: a la semana de su día dejan de figurar como pendientes (queda el motivo).
  await admin.from('contenido_propuestas').update({ estado: 'descartada', updated_at: ahora.toISOString() })
    .eq('estado', 'error').lt('publicar_el', new Date(Date.parse(hoy) - 7 * 86_400_000).toISOString().slice(0, 10))
}

/**
 * 'proponer': un lote de propuestas (el cron de lunes y jueves, o "Pedir propuestas" en Contenidos). Descarta las
 * que vencieron sin respuesta; el cron no propone si todavía hay un lote entero sin responder.
 */
/** Lee el pedido libre de Marco (fechas, horas, formatos y temas) con un modelo liviano. */
async function leerPedidoIA(apiKey: string, hoy: string, indicaciones: string): Promise<PedidoPropuestas | null> {
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-pedido`, OPENROUTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos' },
    body: JSON.stringify({
      model: MODELO.liviano,
      messages: [{ role: 'system', content: pedidoSystem(hoy) }, { role: 'user', content: indicaciones }],
      max_tokens: 1500,
      reasoning: RAZONAMIENTO_BAJO,
      response_format: { type: 'json_object' },
    }),
  })
  if (!res.ok) return null
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  return leerPedido(d.choices?.[0]?.message?.content ?? null, hoy)
}

/** Días con capítulo de la serie (propuesto, en fabricación o programado) desde hoy, y los títulos de los capítulos. */
async function capitulosOcupados(admin: Admin, hoy: string): Promise<{ dias: Set<string>; titulos: string[] }> {
  const { data } = await admin.from('contenido_propuestas').select('titulo, estado, publicar_el, contenido_id')
    .eq('serie', 'martin').neq('estado', 'descartada').limit(200)
  const filas = (data ?? []) as { titulo: string; estado: string; publicar_el: string | null; contenido_id: string | null }[]
  const dias = new Set<string>()
  for (const f of filas) if (['propuesta', 'en_cola', 'en_fabrica'].includes(f.estado) && f.publicar_el && f.publicar_el >= hoy) dias.add(f.publicar_el.slice(0, 10))
  const ids = filas.map((f) => f.contenido_id).filter(Boolean)
  if (ids.length) {
    const { data: cont } = await admin.from('contenidos').select('publicar_el').in('id', ids)
      .in('estado', ['aprobado', 'publicado']).gte('publicar_el', hoy)
    for (const c of (cont ?? []) as { publicar_el: string }[]) dias.add(c.publicar_el.slice(0, 10))
  }
  return { dias, titulos: [...new Set(filas.map((f) => f.titulo))].slice(0, 60) }
}

async function proponer(
  req: Request, admin: Admin, autorId: string, origen: 'auto' | 'manual', tipo: TipoLote = 'feed', indicaciones?: string,
  temporada?: { cantidad: number; temas?: string },
) {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  const ahora = new Date()
  const { fecha: hoy } = ahoraEnArgentina(ahora)

  await vencerPropuestas(admin, ahora)
  if (origen === 'auto') {
    // El cron no propone si ya hay media semana por delante sin responder (un lote pedido a mano hace poco).
    let q = admin.from('contenido_propuestas').select('id', { count: 'exact', head: true })
      .eq('estado', 'propuesta').gt('publicar_el', hoy)
    q = tipo === 'historias' ? q.eq('formato', 'historia') : q.neq('formato', 'historia')
    const { count } = await q
    if ((count ?? 0) >= Math.ceil((tipo === 'historias' ? MEZCLA_HISTORIAS : MEZCLA_LOTE).length / 2)) {
      console.log(`[${FUNCTION_NAME}] propuestas: hay ${count} sin responder, no se propone`)
      return json(req, { ok: true, lote: null, motivo: 'Hay propuestas sin responder' })
    }
  }

  // A pedido («para el 5, 6 y 7 a las 10 y a las 18, que hablen de…»): los días, horas y temas que pidió Marco, aunque
  // ya haya algo esos días. Si no: el lote del sábado (o pedido el fin de semana) cubre la semana que viene, de lunes a
  // domingo; pedido en la semana, de mañana al domingo. Sin los días que ya tienen pieza o propuesta pendiente.
  let pedido: PedidoPropuestas | null = null
  // Temporada de «Los casos de Martín»: N capítulos, uno por martes y sábado libre.
  const capsHechos = temporada ? await capitulosOcupados(admin, hoy) : null
  if (temporada && capsHechos) {
    const diasT = diasDeTemporada(hoy, temporada.cantidad, capsHechos.dias)
    if (!diasT.length) return json(req, { ok: true, lote: null, propuestas: 0, motivo: 'No hay martes ni viernes libres' })
    const planT = planTemporada(diasT)
    return await proponerConPlan(req, admin, autorId, apiKey, hoy, ahora, origen, diasT, planT,
      bloqueTemporada(capsHechos.titulos, temporada.temas ?? ''), capsHechos.titulos,
      `Temporada de «Los casos de Martín»: ${diasT.length} capítulos, ${diasT.map((d) => diaCorto(d)).join(', ')}`)
  }
  if (indicaciones) {
    pedido = await leerPedidoIA(apiKey, hoy, indicaciones)
    if (!pedido) return json(req, { error: 'No entendí para qué días son. Probá así: «para el 5 y el 6 a las 10 y a las 18, que hablen de despidos».' }, 422)
  }
  const dias = pedido ? [...new Set(pedido.piezas.map((x) => x.fecha))].sort() : diasDelLote(hoy, origen === 'auto')
  const ocupados = pedido ? { feed: new Set<string>(), historias: new Set<string>() } : await diasOcupadosLote(admin, dias)
  // Lo que dicen los números y el mundo de cada día (mundos-core.ts): el acento de color de la semana va con su mundo
  // y los días de la cara de Marco llevan un reel de respaldo, que se corre si manda su video. No en los pedidos a medida.
  const aprendizaje = pedido ? null : await aprendizajeParaPropuestas(admin).catch((e) => {
    console.error(`[${FUNCTION_NAME}] medición:`, e)
    return null
  })
  const mundos = pedido || tipo !== 'feed' ? {} : mundosDeDias(dias, aprendizaje?.rend ?? {})
  const plan = pedido ? planDePedido(pedido) : planLote(dias, ocupados.feed, ocupados.historias, tipo, mundos, true)
  const motivoMundos = dias.length ? acentoDeLaSemana(lunesDe(dias[0]), aprendizaje?.rend ?? {}).motivo : ''
  const extra = pedido && indicaciones ? `\n${bloquePedido(indicaciones, pedido.temas)}`
    : [bloqueMundos(plan.feed, motivoMundos), aprendizaje?.bloque ?? ''].filter(Boolean).map((b) => `\n\n${b}`).join('')
  return await proponerConPlan(req, admin, autorId, apiKey, hoy, ahora, origen, dias, plan, extra, pedido ? [] : null,
    pedido ? resumenPedido(pedido) : undefined)
}

/** El resto de 'proponer' con el plan ya armado: la IA, la validación, los fondos, guardar y avisar. */
/**
 * Cuántas piezas del lote van a cada área (_shared/servicios-core.ts): cuenta lo publicado, lo programado y lo
 * propuesto de los últimos 30 días del mismo tipo (feed o historias) y reparte las piezas nuevas.
 */
async function repartoDelLote(admin: Admin, hoy: string, mezcla: FormatoPieza[]): Promise<string> {
  try {
    const historias = mezcla.every((f) => f === 'historia')
    const desde = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
    const [cont, props] = await Promise.all([
      admin.from('contenidos').select('titulo, cuerpo, instagram_formato, publicar_el, publicado_at')
        .eq('categoria', 'instagram').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
        .or(`publicar_el.gte.${desde},publicado_at.gte.${desde}`).limit(300),
      admin.from('contenido_propuestas').select('titulo, material, formato')
        .in('estado', ['propuesta', 'en_cola', 'en_fabrica']).gte('publicar_el', hoy).limit(100),
    ])
    const esDelTipo = (f: string | null) => historias ? f === 'historia' : f !== 'historia'
    const piezas = [
      ...((cont.data ?? []) as { titulo: string; cuerpo: string | null; instagram_formato: string | null }[])
        .filter((c) => esDelTipo(c.instagram_formato)),
      ...((props.data ?? []) as { titulo: string; material: string | null; formato: string | null }[])
        .filter((p) => esDelTipo(p.formato)).map((p) => ({ titulo: p.titulo, cuerpo: p.material })),
    ]
    const hecho = contarPorServicio(piezas)
    return bloqueReparto(hecho, cuposDelLote(hecho, mezcla.length))
  } catch (e) {
    console.error(`[${FUNCTION_NAME}] reparto por área:`, e)
    return ''
  }
}

async function proponerConPlan(
  req: Request, admin: Admin, autorId: string, apiKey: string, hoy: string, ahora: Date, origen: 'auto' | 'manual',
  dias: string[], plan: PlanLote, extra: string,
  /** Lo que no se repite: null = lo reciente y lo descartado (lote normal); [] = nada (pedido a medida). */
  evitarDado: string[] | null, entendido?: string,
) {
  const mezcla = mezclaDePlan(plan)
  if (!mezcla.length) return json(req, { ok: true, lote: null, propuestas: 0, motivo: 'Esos días ya tienen piezas o propuestas' })
  // Lo que la gente busca en Google esta semana (no en los pedidos a medida, donde el tema lo pone Marco).
  const [fuentes, preguntas] = await Promise.all([
    juntarFuentes(admin, hoy), evitarDado === null ? preguntasDeLaGente(hoy) : Promise.resolve([]),
  ])
  const busquedas = bloquePreguntas(preguntas)
  if (evitarDado === null) console.log(`[${FUNCTION_NAME}] búsquedas de la gente: ${preguntas.reduce((n, p) => n + p.busquedas.length, 0)}`)
  // Reparto por área (no en los pedidos a medida, donde manda lo que pide Marco).
  const reparto = evitarDado === null ? await repartoDelLote(admin, hoy, mezcla) : ''
  // Lo que habla de un tema reciente (o descartado por el tema) se saca; lo que Marco pide a medida, no.
  const evitar = evitarDado ?? [
    ...fuentes.recientes,
    ...(fuentes.descartes ?? []).filter((x) => x.motivo === 'tema' || x.motivo === 'repetido').map((x) => x.titulo),
  ]
  const pedirPiezas = async (parte: PlanLote, sinRepetir: string[], agregado: string) => {
    const system = propuestasSystem(mezclaDePlan(parte), capitulosDePlan(parte), parte.feed.flatMap((x) => x.mundo ? [x.mundo] : []))
    const mensaje = propuestasMensaje(fuentes, dias) + (reparto ? `\n\n${reparto}` : '') + (busquedas ? `\n\n${busquedas}` : '') + extra + agregado
    const inputBytes = estimateBytes(system + mensaje)
    const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, inputBytes)
    if (!guard.ok) return { ok: false as const, motivo: guard.error ?? 'Límite de uso de la IA', status: guard.status ?? 429 }
    const res = await fetchOpenRouter(`${FUNCTION_NAME}-propuestas`, OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
      },
      body: JSON.stringify({
        model: MODELO.equilibrado,
        messages: [{ role: 'system', content: system }, { role: 'user', content: mensaje }],
        max_tokens: 10000,
        reasoning: RAZONAMIENTO_BAJO,
        response_format: { type: 'json_object' },
      }),
    })
    logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
    if (!res.ok) {
      console.error(`[${FUNCTION_NAME}] IA propuestas ${res.status}:`, (await res.text().catch(() => '')).slice(0, 300))
      return { ok: false as const, motivo: 'La IA no respondió. Probá de nuevo en un rato.', status: 502 }
    }
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    const r = validarPropuestas(d.choices?.[0]?.message?.content ?? null, hoy, parte, sinRepetir)
    return r.ok ? r : { ok: false as const, motivo: r.motivo, status: 422 }
  }
  const primera = await pedirPiezas(plan, evitar, '')
  const propuestas = primera.ok ? [...primera.propuestas] : []
  // Si el filtro sacó alguna, una segunda vuelta pide solo los días que faltan (22/12/2026: quedaban vacíos sin aviso).
  let faltan = faltanteDelPlan(plan, propuestas)
  if (evitarDado === null && mezclaDePlan(faltan).length && (primera.ok || primera.status === 422)) {
    const usadosYa = [...evitar, ...propuestas.map((p) => p.titulo)]
    const segunda = await pedirPiezas(faltan, usadosYa, bloqueReemplazos(usadosYa))
      .catch((e) => { console.error(`[${FUNCTION_NAME}] reemplazos:`, e); return null })
    if (segunda?.ok) propuestas.push(...segunda.propuestas)
    faltan = faltanteDelPlan(plan, propuestas)
  }
  propuestas.sort((x, y) => x.publicar_el.localeCompare(y.publicar_el) || x.publicar_hora.localeCompare(y.publicar_hora))
  if (origen === 'auto' && mezclaDePlan(faltan).length) {
    const huecos = [...faltan.feed.map((x) => diaCorto(x.fecha)), ...faltan.historias.map((x) => diaCorto(x.fecha, x.hora))]
    await avisar({
      tipo: 'aviso', estado: `Quedaron ${huecos.length === 1 ? 'un lugar' : `${huecos.length} lugares`} sin propuesta la semana que viene`,
      lineas: [huecos.join(', '), 'Pedí más con /propuestas o desde Contenidos.'],
    }, { admin }).catch((e) => console.error(`[${FUNCTION_NAME}] aviso de huecos:`, e))
  }
  if (!propuestas.length) return json(req, { error: primera.ok ? 'Sin propuestas' : primera.motivo }, primera.ok ? 422 : primera.status)

  // Fondos para elegir: 4 por propuesta, sin repetir entre ellas ni con lo usado en 45 días.
  const usados = await fondosUsados(admin).catch(() => new Set<string>())
  const lote = ahora.toISOString()
  const filas: Record<string, unknown>[] = []
  for (const p of propuestas) {
    // Los capítulos de la serie se renderizan en 3D: no llevan fondo.
    const fondos = p.serie || p.mundo ? [] : await candidatosFondo(admin, {
      tipo: esVideo(p.formato) ? 'video' : 'foto', busqueda: p.busqueda, busquedaEn: p.busqueda_en, cantidad: 4, conFotos: true,
      minDuracion: esVideo(p.formato) ? 6 : 3, usados, preferirEtiqueta: FONDOS_FEED,
    })
    for (const f of fondos.slice(0, 1)) usados.add(claveFondo(f))
    filas.push({
      lote, origen, formato: p.formato, titulo: p.titulo,
      // El arranque va en el material: Marco lo ve y lo corrige en la tarjeta, y la pieza lo usa de gancho.
      material: p.arranque ? `${p.material}\n\nArranque: ${p.arranque}` : p.material,
      por_que: p.por_que || null,
      fuente: p.fuente, con_voz: p.con_voz, publicar_el: p.publicar_el, publicar_hora: p.publicar_hora,
      busqueda: p.serie || p.mundo ? null : `${p.busqueda} / ${p.busqueda_en}`, fondos, serie: p.serie, mundo: p.mundo ?? null,
    })
  }
  const { data: guardadas, error } = await admin.from('contenido_propuestas').insert(filas)
    .select('id, formato, titulo, material, por_que, fuente, con_voz, publicar_el, publicar_hora, fondos, fondo, estado, serie, mundo')
  if (error) return json(req, { error: `No se pudieron guardar las propuestas: ${error.message}` }, 500)
  const lista = (guardadas ?? []) as PropuestaFila[]
  // Las citas se revisan en otra llamada (con sus propios 150 s) y recién ahí sale el aviso, con lo que haya que mirar.
  const encadenado = await encadenar({ action: 'revisar_propuestas', lote, entendido: entendido ?? null })
  if (!encadenado) await avisarPropuestas(lista, lote, entendido)
  console.log(`[${FUNCTION_NAME}] propuestas ${origen}${entendido ? ` (${entendido.slice(0, 60)})` : ''}: ${lista.length} (lote ${lote})`)
  return json(req, { ok: true, lote, propuestas: lista.length, entendido: entendido ?? null })
}

/**
 * 'revisar_propuestas' (encadenada desde proponer): lee las citas de cada propuesta del lote contra la normativa
 * (revisarCitas), anota lo que no cierra en aviso_juridico y manda el aviso del lote. Si la revisión falla, el aviso
 * sale igual.
 */
async function revisarPropuestas(req: Request, admin: Admin, body: { lote?: string; entendido?: string | null }) {
  const lote = String(body.lote ?? '')
  const { data } = await admin.from('contenido_propuestas')
    .select('id, formato, titulo, material, por_que, fuente, con_voz, publicar_el, publicar_hora, fondos, fondo, estado, serie, mundo')
    .eq('lote', lote).eq('estado', 'propuesta').order('publicar_el').order('publicar_hora')
  const lista = (data ?? []) as PropuestaFila[]
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (apiKey && lista.length) {
    const notas = await Promise.all(lista.map((p) => revisarCitas(admin, apiKey, p.titulo, p.material).catch(() => null)))
    for (const [i, nota] of notas.entries()) {
      if (!nota) continue
      lista[i].aviso_juridico = nota
      await admin.from('contenido_propuestas').update({ aviso_juridico: nota }).eq('id', lista[i].id)
    }
    console.log(`[${FUNCTION_NAME}] citas del lote ${lote}: ${notas.filter(Boolean).length}/${lista.length} a revisar`)
  }
  await avisarPropuestas(lista, lote, body.entendido ?? undefined)
  return json(req, { ok: true, revisadas: lista.length, a_revisar: lista.filter((p) => p.aviso_juridico).length })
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
    .eq('id', id).in('estado', ['propuesta', 'en_cola', 'error'])
    .select('id, formato, titulo, material, por_que, fuente, con_voz, publicar_el, publicar_hora, fondos, fondo, estado, serie, mundo').maybeSingle()
  if (error) return json(req, { error: error.message }, 500)
  const p = data as PropuestaFila | null
  if (!p) return json(req, { error: 'La propuesta ya se confirmó o se descartó.' }, 409)

  const fondos = Array.isArray(p.fondos) ? p.fondos : []
  const fondo = (body.fondo_id ? fondos.find((f) => f.id === String(body.fondo_id)) : null) ?? p.fondo ?? fondos[0] ?? null
  // Capítulo de «Los casos de Martín»: video 3D del Escenario (action 'video'). Al terminar, el aviso de la fábrica
  // lo programa para su día como cualquier propuesta.
  const r = p.serie ? await video(req, admin, autorId, {
    texto: p.material, universo: 'escenario', contexto: CONTEXTO_SERIE_MARTIN, serie: p.serie,
    publicar_el: p.publicar_el, publicar_hora: p.publicar_hora,
    // Con los seis pasos, aprobar la propuesta ya es aprobar el capítulo: no se pide el OK del guion.
    _ok_propuesta: !!pasosDeCapitulo(p.material),
  }) : p.mundo ? await video(req, admin, autorId, {
    // Mundo de color del día (mundos-core.ts). «¿Es legal si…?» con sus seis pasos no pide otro OK; «Archivo» sí
    // (orígenes y fechas: el guion se revisa antes de producir).
    texto: p.material, universo: p.mundo === 'eslegal' ? 'stickman' : 'archivo',
    publicar_el: p.publicar_el, publicar_hora: p.publicar_hora,
    _ok_propuesta: p.mundo === 'eslegal' && !!pasosDeCapitulo(p.material),
  }) : await pieza(req, admin, autorId, {
    propuesta_id: p.id,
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

/** «Aprobar todas»: las propuestas del lote que siguen esperando pasan a la cola (el lote llega como ISO o en ms). */
async function aprobarLote(req: Request, admin: Admin, autorId: string, body: { lote?: string | number }) {
  const crudo = String(body.lote ?? '').trim()
  const lote = /^\d{12,}$/.test(crudo) ? new Date(Number(crudo)).toISOString() : crudo
  if (!lote || Number.isNaN(Date.parse(lote))) return json(req, { error: 'Falta el lote' }, 400)
  const ahora = new Date().toISOString()
  const { data, error } = await admin.from('contenido_propuestas')
    .update({ estado: 'en_cola', decidido_por: autorId, decidido_at: ahora, updated_at: ahora, error: null })
    .eq('lote', lote).eq('estado', 'propuesta').select('id')
  if (error) return json(req, { error: error.message }, 500)
  const n = (data ?? []).length
  console.log(`[${FUNCTION_NAME}] aprobar lote ${lote}: ${n} a la cola`)
  return json(req, { ok: true, en_cola: n })
}

const COLA_POR_CORRIDA = 2
const MAX_ARMANDOSE = 3
/** Marca en `error` de la propuesta que ya volvió una vez a la cola (así no se reintenta sin fin). */
const REINTENTO_COLA = 'Reintento automático'

/**
 * 'cola' (cron contenido-cola, cada 2 minutos): manda a la fábrica las propuestas aprobadas en lote, las de fecha más
 * cercana primero, sin cargar la VPS (arma de a una) con más de MAX_ARMANDOSE piezas a la vez.
 */
async function cola(req: Request, admin: Admin) {
  await vencerPropuestas(admin)
  const hace2h = new Date(Date.now() - 2 * 3_600_000).toISOString()
  const { count } = await admin.from('contenidos').select('id', { count: 'exact', head: true })
    .eq('reel_estado', 'procesando').gte('updated_at', hace2h)
  const lugar = MAX_ARMANDOSE - (count ?? 0)
  if (lugar <= 0) return json(req, { ok: true, armandose: count, mandadas: 0 })
  const { data } = await admin.from('contenido_propuestas').select('id, titulo, formato, error, decidido_por, serie, mundo').eq('estado', 'en_cola')
    .order('publicar_el', { ascending: true }).order('publicar_hora', { ascending: true }).limit(Math.min(lugar, COLA_POR_CORRIDA))
  const filas = (data ?? []) as { id: string; titulo: string; formato: FormatoPieza; error: string | null; decidido_por: string | null; serie: string | null; mundo: string | null }[]
  if (!filas.length) return json(req, { ok: true, mandadas: 0 })
  let director: string | null = null
  const out: { id: string; ok: boolean; error?: string }[] = []
  for (const f of filas) {
    if (!f.decidido_por && !director) {
      const { data: dir } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
        .order('created_at', { ascending: true }).limit(1).maybeSingle()
      director = (dir as { id?: string } | null)?.id ?? null
    }
    // Un capítulo 3D usa casi todo el tiempo de la llamada: va solo, en la corrida siguiente si ya se mandó otra.
    if ((f.serie || f.mundo) && out.length) break
    const autor = f.decidido_por ?? director
    if (!autor) { out.push({ id: f.id, ok: false, error: 'sin autor' }); continue }
    const r = await conCostoDe(null, () => hacerPropuesta(req, admin, autor, { propuesta_id: f.id }))
    const j = await r.clone().json().catch(() => ({})) as { error?: string; contenido?: string }
    // Una falla no se pierde en silencio (24/12/2026): vuelve una vez a la cola y, si falla de nuevo, se avisa. Si ya
    // quedó un borrador no se repite, para no duplicar la pieza; el 409 es que otro la tomó antes.
    if (!r.ok && r.status !== 409) {
      const motivo = (j.error ?? `HTTP ${r.status}`).slice(0, 400)
      if (!j.contenido && !f.error?.startsWith(REINTENTO_COLA)) {
        await admin.from('contenido_propuestas')
          .update({ estado: 'en_cola', error: `${REINTENTO_COLA}: ${motivo}`, updated_at: new Date().toISOString() })
          .eq('id', f.id).eq('estado', 'error')
      } else {
        await avisar({
          tipo: 'error', formato: f.formato, titulo: f.titulo, estado: 'No se pudo fabricar una idea aprobada',
          lineas: [motivo, 'Podés cambiar el texto o reintentar en Contenidos › En marcha.'],
        }, { admin }).catch((e) => console.error(`[${FUNCTION_NAME}] aviso de cola:`, e))
      }
    }
    out.push({ id: f.id, ok: r.ok, ...(r.ok ? {} : { error: j.error }) })
    // Un capítulo 3D usa casi todo el tiempo de la llamada (guion, auditoría y director): uno por corrida.
    if (f.serie) break
  }
  console.log(`[${FUNCTION_NAME}] cola: ${out.filter((o) => o.ok).length}/${out.length} a la fábrica`)
  return json(req, { ok: true, mandadas: out })
}

// ── Banco del estudio (videos y fotos propios) ───────────────────────────────

const EXT_BANCO: Record<string, 'video' | 'foto' | 'musica'> = {
  mp4: 'video', mov: 'video', m4v: 'video', webm: 'video', jpg: 'foto', jpeg: 'foto', png: 'foto', webp: 'foto',
  mp3: 'musica', m4a: 'musica', wav: 'musica', ogg: 'musica', aac: 'musica',
}

/** 'banco_subida': crea la fila y el link para subir el archivo a contenidos-media/banco/<id>.<ext>. */
async function bancoSubida(req: Request, admin: Admin, autorId: string, body: { nombre?: string; ext?: string }) {
  const ext = String(body.ext ?? '').toLowerCase().replace(/^\./, '')
  const tipo = EXT_BANCO[ext]
  if (!tipo) return json(req, { error: 'Formato no admitido: videos MP4, MOV o WEBM, fotos JPG, PNG o WEBP, y música MP3, M4A o WAV.' }, 400)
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
  const m = fila as { id: string; tipo: 'video' | 'foto' | 'musica'; ruta: string; nombre: string | null } | null
  if (!m) return json(req, { error: 'No encontré ese archivo del banco' }, 404)
  // Música: no hay imagen que mirar. Queda lista con los universos que nombre el archivo (o los tres) y el equipo los
  // ajusta en el banco; la fábrica la elige por esas etiquetas (universos.ts, ordenarPistas).
  if (m.tipo === 'musica') {
    const nombre = (m.nombre ?? '').toLowerCase()
    const universos = IDS_UNIVERSOS.filter((u) => nombre.includes(u))
    const palabras = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2).slice(0, 6)
    const { error } = await admin.from('banco_medios').update({
      estado: 'listo', apto: true, error: null, descripcion: m.nombre ?? 'Pista de música',
      etiquetas: [...new Set(['musica', ...(universos.length ? universos : IDS_UNIVERSOS), ...palabras])],
      updated_at: new Date().toISOString(),
    }).eq('id', m.id)
    return error ? json(req, { error: error.message }, 500) : json(req, { ok: true, id: m.id, tipo: 'musica' })
  }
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

// ── Banco: fotos libres por tema ─────────────────────────────────────────────

/** Palabras de Pixabay que dejan afuera una foto antes de mirarla (marcas, monedas, fiestas, naturaleza, comida). */
const FUERA_BANCO = new Set([
  'apple', 'iphone', 'macbook', 'logo', 'brand', 'dollar', 'dollars', 'usd', 'euro', 'euros', 'christmas', 'xmas', 'santa',
  'nature', 'landscape', 'flower', 'flowers', 'forest', 'beach', 'sea', 'mountain', 'animal', 'dog', 'cat', 'food',
  'drink', 'wine', 'beer', 'party', 'wedding', 'church', 'religion', 'gun', 'weapon', 'blood', 'war', 'halloween',
])

/**
 * 'banco_importar' (solo el sistema): fotos libres de Pixabay sobre un tema (consulta en inglés). Una IA mira cada una
 * antes de guardarla (BANCO_STOCK_SYSTEM: sirve o no para un estudio jurídico); las que sirven quedan en el banco,
 * listas y aptas, con su descripción y etiquetas en castellano e inglés más las del tema. No repite fotos ya traídas.
 */
async function bancoImportar(
  req: Request, admin: Admin, autorId: string,
  body: { consulta?: string; tema?: string; cantidad?: number; pagina?: number; categoria?: string },
) {
  const consulta = String(body.consulta ?? '').trim().slice(0, 100)
  if (consulta.length < 3) return json(req, { error: 'Falta la consulta (en inglés)' }, 400)
  const tema = String(body.tema ?? '').trim().slice(0, 120)
  const cantidad = Math.min(Math.max(Number(body.cantidad) || 12, 1), 20)
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  const inputBytes = estimateBytes(BANCO_STOCK_SYSTEM) * cantidad
  const guard = await checkLlmGuard(admin, autorId, FUNCTION_NAME, inputBytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)

  const fotos = await buscarFotosParaBanco(consulta, Number(body.pagina) || 1, body.categoria)
  const { data: ya } = await admin.from('banco_medios').select('nombre').like('nombre', 'pixabay:%').limit(5000)
  const traidas = new Set(((ya ?? []) as { nombre: string }[]).map((r) => r.nombre.split(' ')[0]))
  const palabrasDe = (t: string) => t.toLowerCase().split(/[^a-z]+/).filter(Boolean)
  const candidatas = fotos.filter((f) => !traidas.has(`pixabay:${f.id}`) && !palabrasDe(f.etiquetas).some((w) => FUERA_BANCO.has(w)))
  const etiquetasTema = tema.toLowerCase().split(/[,;]/).map((t) => t.trim()).filter((t) => t && t.length <= 40)
  const agregadas: string[] = []
  const descartadas: string[] = []
  const errores: string[] = []

  const revisar = async (f: FondoStock) => {
    const res = await fetchOpenRouter(`${FUNCTION_NAME}-banco-stock`, OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos',
      },
      body: JSON.stringify({
        model: MODELO.liviano,
        messages: [
          { role: 'system', content: BANCO_STOCK_SYSTEM },
          { role: 'user', content: [
            { type: 'text', text: `Foto de Pixabay para el tema «${tema || consulta}». Etiquetas de Pixabay: ${f.etiquetas}.` },
            { type: 'image_url', image_url: { url: f.vista || f.url } },
          ] },
        ],
        max_tokens: 700, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(40_000),
    })
    if (!res.ok) throw new Error(`IA ${res.status}`)
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    return leerRevisionStock(d.choices?.[0]?.message?.content ?? null)
  }
  const guardar = async (f: FondoStock, r: { descripcion: string; etiquetas: string[] }) => {
    const id = crypto.randomUUID()
    const ruta = `${BANCO_CARPETA}/${id}.jpg`
    const rutaMini = `${BANCO_CARPETA}/${id}-mini.jpg`
    const bajar = async (url: string) => {
      const b = await fetch(url, { signal: AbortSignal.timeout(30_000) })
      if (!b.ok) throw new Error(`Pixabay ${b.status}`)
      return new Uint8Array(await b.arrayBuffer())
    }
    const [grande, chica] = await Promise.all([bajar(f.url), bajar(f.vista || f.url)])
    for (const [r2, bytes] of [[ruta, grande], [rutaMini, chica]] as const) {
      const { error } = await admin.storage.from(BANCO_BUCKET).upload(r2, bytes, { contentType: 'image/jpeg', upsert: true })
      if (error) throw new Error(error.message)
    }
    const { error } = await admin.from('banco_medios').insert({
      id, tipo: 'foto', ruta, miniatura: rutaMini, nombre: `pixabay:${f.id} · ${f.autor}`.slice(0, 120),
      descripcion: r.descripcion, etiquetas: [...new Set([...r.etiquetas, ...etiquetasTema])].slice(0, 30),
      apto: true, estado: 'listo', ancho: f.ancho, alto: f.alto, subido_por: autorId,
    })
    if (error) throw new Error(error.message)
  }

  // De a 4 en paralelo, hasta juntar `cantidad` o quedarse sin candidatas.
  for (let i = 0; i < candidatas.length && agregadas.length < cantidad; i += 4) {
    await Promise.all(candidatas.slice(i, i + 4).map(async (f) => {
      try {
        const r = await revisar(f)
        if (!r || !r.apto || !r.etiquetas.length) { descartadas.push(`${f.id}: ${r?.motivo ?? 'sin respuesta'}`); return }
        if (agregadas.length >= cantidad) return
        await guardar(f, r)
        agregadas.push(`${f.id}: ${r.descripcion}`)
      } catch (e) {
        errores.push(`${f.id}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }))
  }
  logLlmCall(admin, autorId, FUNCTION_NAME, inputBytes)
  console.log(`[${FUNCTION_NAME}] banco «${consulta}»: ${agregadas.length} agregadas, ${descartadas.length} descartadas, ${errores.length} errores`)
  return json(req, { ok: true, consulta, candidatas: candidatas.length, agregadas, descartadas, errores })
}

/** 'refrescar_fondos' (solo el sistema): vuelve a elegir los fondos de las propuestas que siguen esperando. */
async function refrescarFondos(req: Request, admin: Admin) {
  const { data } = await admin.from('contenido_propuestas').select('id, formato, busqueda').eq('estado', 'propuesta').limit(40)
  const usados = await fondosUsados(admin).catch(() => new Set<string>())
  let n = 0
  for (const p of (data ?? []) as { id: string; formato: FormatoPieza; busqueda: string | null }[]) {
    const [es, en] = (p.busqueda ?? '').split(' / ')
    const fondos = await candidatosFondo(admin, {
      tipo: esVideo(p.formato) ? 'video' : 'foto', busqueda: es ?? '', busquedaEn: en ?? '', cantidad: 4, conFotos: true,
      minDuracion: esVideo(p.formato) ? 6 : 3, usados, preferirEtiqueta: FONDOS_FEED,
    }).catch(() => [])
    if (!fondos.length) continue
    for (const f of fondos.slice(0, 1)) usados.add(claveFondo(f))
    await admin.from('contenido_propuestas').update({ fondos, fondo: null, updated_at: new Date().toISOString() }).eq('id', p.id)
    n++
  }
  return json(req, { ok: true, actualizadas: n })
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

Deno.serve((req) => conCostoDe(null, () => atender(req)))

async function atender(req: Request): Promise<Response> {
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
    // Prueba de R2 (09/12/2026): sube un archivo chico con una URL firmada y lo lee por el dominio público.
    // Con la clave de servicio, para diagnosticar sin el CRON_SECRET.
    // La clave vale si la API de administración la acepta (solo responde con una clave de servicio).
    const portador = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const conServicio = async () => portador.length > 100 && await createClient(Deno.env.get('SUPABASE_URL')!, portador, {
      auth: { persistSession: false },
    }).auth.admin.listUsers({ perPage: 1 }).then((r) => !r.error, () => false)
    const pideR2 = await req.clone().json().then((b) => b?.action === 'verificar_r2', () => false)
    const pruebaR2 = pideR2 && (esSistema || await conServicio())
    if (pruebaR2) {
      const c = configR2(true)
      if (!c) return json(req, { ok: false, error: 'faltan secretos R2_*' }, 200)
      const ruta = `pruebas/r2-${Date.now()}.mp4`
      // Lectura firmada de algo que no existe: 404 = la credencial lee el bucket; 403 = no lo ve.
      const leer = await fetch(await urlFirmada({
        metodo: 'GET', host: `${c.cuenta}.r2.cloudflarestorage.com`, ruta: `/${c.bucket}/${ruta}`, region: 'auto',
        claveId: c.claveId, secreto: c.secreto, fecha: new Date(), segundos: 600,
      }))
      const lecturaFirmada = { status: leer.status, codigo: (await leer.text()).match(/<Code>([^<]+)/)?.[1] ?? null }
      const put = await fetch(await subidaR2(c, ruta, 600), {
        method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'x-upsert': 'true' }, body: 'prueba',
      })
      const subida = { status: put.status, error: put.ok ? null : (await put.text()).slice(0, 300) }
      const get = put.ok ? await fetch(urlPublicaR2(c, ruta)) : null
      const lectura = get ? { status: get.status, cuerpo: (await get.text()).slice(0, 20) } : null
      return json(req, { ok: put.ok && get?.ok === true, ruta, lecturaFirmada, subida, lectura, url: urlPublicaR2(c, ruta) })
    }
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
    // Contenido desde un caso del estudio: la actuación contada sin datos de nadie, para revisar antes de fabricar.
    if (body?.action === 'caso_anonimo') {
      if (!userId) return json(req, { error: 'Solo desde la app' }, 403)
      return await casoAnonimo(req, admin, userId, body as PedidoCaso)
    }
    // Medición (_shared/medicion.ts): el tablero de Contenidos › Resultados, el informe de los sábados y el pedido
    // proactivo del video de Marco. { sin_enviar: true } muestra lo que mandaría sin mandarlo.
    if (body?.action === 'medicion') {
      const { pubs: _pubs, ...tablero } = await datosMedicion(admin)
      return json(req, tablero)
    }
    if (body?.action === 'informe_semana' || body?.action === 'pedir_video') {
      const sinEnviar = !esSistema || (body as { sin_enviar?: boolean }).sin_enviar === true
      return json(req, body.action === 'informe_semana' ? await informeSemana(admin, { sinEnviar }) : await pedirVideoMarco(admin, { sinEnviar, forzar: esSistema && (body as { forzar?: boolean }).forzar === true }))
    }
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
    if (body?.action === 'facebook_semana' && esSistema) return json(req, await facebookSemana(admin, body as Parameters<typeof facebookSemana>[1]))
    if (body?.action === 'rehacer_portadas' && esSistema) return await rehacerPortadas(req, admin, body as PedidoPortadas)
    if (body?.action === 'cola' && esSistema) return await cola(req, admin)
    if (body?.action === 'revisar_propuestas' && esSistema) {
      enSegundoPlano(revisarPropuestas(req, admin, body as { lote?: string; entendido?: string | null })
        .catch((e) => console.error(`[${FUNCTION_NAME}] revisar_propuestas:`, e)))
      return json(req, { ok: true, en_curso: true }, 202)
    }
    if (body?.action === 'refrescar_fondos' && esSistema) return await refrescarFondos(req, admin)
    if (body?.action === 'armar_tomas' && esSistema) return await armarTomas(req, admin, body as { guion_id?: string })
    if (body?.action === 'avisar_pieza' && esSistema) return await avisarPieza(req, admin, body as { contenido_id?: string; publicar_el?: string; publicar_hora?: string })
    if (body?.action === 'banco_importar' && esSistema) {
      const { data: dir } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
        .order('created_at', { ascending: true }).limit(1).maybeSingle()
      const autor = (dir as { id?: string } | null)?.id
      if (!autor) return json(req, { error: 'No encontré el director' }, 500)
      return await bancoImportar(req, admin, autor, body as { consulta?: string; tema?: string; cantidad?: number; pagina?: number; categoria?: string })
    }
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
    // Diagnóstico del universo Archivo: el director arma el tablero de un guion y se dibujan los recortes, sin producir
    // el video (para probar la VPS con la voz gratis). Solo el sistema. { escenas: string[], titulo?, texto? }
    if (body?.action === 'archivo_tablero' && esSistema) {
      const b = body as { escenas?: unknown; titulo?: string; texto?: string }
      const escenas = Array.isArray(b.escenas) ? (b.escenas as unknown[]).map(String).filter(Boolean).slice(0, 10) : []
      if (escenas.length < 4) return json(req, { error: 'escenas: de 4 a 10 frases' }, 400)
      const g = { titulo: String(b.titulo ?? 'Prueba Archivo'), escenas: escenas.map((locucion) => ({ locucion })) } as unknown as GuionVideo
      const tablero = await escribirArchivo(Deno.env.get('OPENROUTER_API_KEY') ?? '', g, String(b.texto ?? ''))
      if (!tablero) return json(req, { error: 'El director no armó el tablero' }, 502)
      const r = await recortesArchivo(admin, `prueba-archivo-${Date.now()}`, tablero)
      return json(req, { ok: true, tablero, archivo: { tomas: r.tomas }, hechas: r.hechas, pedidas: r.pedidas })
    }
    if (body?.action === 'verificar_cloudflare') {
      // Diagnóstico: ¿el token ve la cuenta y genera un dibujo? (el Account ID no es secreto)
      const r = await probarCloudflare('a lawyer reviewing documents at a desk, warm lamp light')
      return json(req, { ...r, account_id: await cuentaCloudflare() })
    }
    const acciones = ['historia', 'pieza', 'proponer', 'hacer_propuesta', 'aprobar_lote', 'video', 'banco_subida', 'banco_etiquetar', 'guiones_semana',
      'guion_aprobar', 'guion_corregir', 'guion_descartar', 'storyboard_aprobar', 'storyboard_corregir', 'storyboard_descartar', 'reproducir']
    if (body?.action && acciones.includes(body.action)) {
      // El sistema (bot, cron) indica a nombre de quién queda el borrador; tiene que ser un perfil activo. Para
      // 'proponer' sin autor_id (el cron) se usa el director.
      let autor = userId
      if (!autor && esSistema && /^[0-9a-f-]{36}$/i.test(String(body.autor_id ?? ''))) {
        const { data: pa } = await admin.from('profiles').select('id, activo').eq('id', body.autor_id!).maybeSingle()
        if ((pa as { activo?: boolean } | null)?.activo) autor = body.autor_id!
      }
      if (!autor && esSistema && ['proponer', 'aprobar_lote', 'guiones_semana', 'guion_aprobar', 'guion_corregir', 'guion_descartar', 'storyboard_aprobar', 'storyboard_corregir', 'storyboard_descartar', 'reproducir'].includes(body.action)) {
        const { data: dir } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
          .order('created_at', { ascending: true }).limit(1).maybeSingle()
        autor = (dir as { id?: string } | null)?.id ?? null
      }
      if (!autor) return json(req, { error: `${body.action} necesita un usuario (o autor_id de un perfil activo)` }, 400)
      // 'manual' (desde mañana) si lo pide alguien: en la app o con el botón de Telegram ({ manual: true }).
      if (body.action === 'proponer') {
        const tipo: TipoLote = (body as { tipo?: string }).tipo === 'historias' ? 'historias' : 'feed'
        const indicaciones = String((body as { indicaciones?: string }).indicaciones ?? '').trim().slice(0, 3000)
        // { temporada: 8, temas?: '…' }: capítulos de «Los casos de Martín» para los próximos martes y sábado libres.
        const t = Number((body as { temporada?: unknown }).temporada)
        if (t > 0) {
          const temas = String((body as { temas?: string }).temas ?? '').trim().slice(0, 1500)
          return await proponer(req, admin, autor, 'manual', 'feed', undefined, { cantidad: t, temas })
        }
        return await proponer(req, admin, autor, userId || (body as { manual?: boolean }).manual === true || indicaciones ? 'manual' : 'auto', tipo, indicaciones || undefined)
      }
      if (body.action === 'guiones_semana') {
        if (!esSistema) return json(req, { error: 'Solo el sistema' }, 403)
        return await guionesSemana(req, admin, autor, (body as { sin_enviar?: boolean }).sin_enviar === true, (body as { tarjetas?: unknown[] }).tarjetas)
      }
      if (body.action === 'hacer_propuesta') return await hacerPropuesta(req, admin, autor, body)
      if (body.action === 'aprobar_lote') return await aprobarLote(req, admin, autor, body as { lote?: string })
      // Guion de un video antes de producirlo (botones vg_* del bot de contenidos y Contenidos › Para revisar).
      if (body.action === 'guion_aprobar') return await conCostoDe(null, () => guionAprobar(req, admin, autor!, body as { guion_id?: string }))
      if (body.action === 'guion_corregir') return await guionCorregir(req, admin, autor, body as { guion_id?: string; cambio?: string })
      if (body.action === 'guion_descartar') return await guionDescartar(req, admin, autor, body as { guion_id?: string })
      // Storyboard antes de producir (botones sb_* del bot de contenidos).
      if (body.action === 'storyboard_aprobar') return await conCostoDe(null, () => storyboardAprobar(req, admin, autor!, body as { storyboard_id?: string }))
      if (body.action === 'storyboard_corregir') return await storyboardCorregir(req, admin, autor, body as { storyboard_id?: string; cambio?: string })
      if (body.action === 'storyboard_descartar') return await storyboardDescartar(req, admin, autor, body as { storyboard_id?: string })
      if (body.action === 'reproducir') {
        if (!esSistema) {
          const { data: pf } = await admin.from('profiles').select('caja_admin').eq('id', autor).maybeSingle()
          if (!(pf as { caja_admin?: boolean } | null)?.caja_admin) return json(req, { error: 'Solo Marco puede volver a producir un video' }, 403)
        }
        return await conCostoDe(null, () => reproducir(req, admin, body as { contenido_id?: string }))
      }
      if (body.action === 'video') {
        // Etapas encadenadas (encadenar): responden enseguida y siguen en segundo plano con sus propios 150 s.
        const b = body as Record<string, unknown>
        if (esSistema && b._escenario) {
          const e = b._escenario as { id: string; g: GuionVideo; material: string; fuentes: string[]; frase_central?: string; serie?: string | null; sin_storyboard?: boolean }
          await asignarCostos(e.id)
          const apiKey = Deno.env.get('OPENROUTER_API_KEY') ?? ''
          enSegundoPlano(videoEscenario(req, admin, autor, { ...e, apiKey })
            .catch((x) => console.error(`[${FUNCTION_NAME}] escenario ${e.id}:`, x)))
          return json(req, { ok: true, etapa: 'escenario' }, 202)
        }
        if (esSistema && b._archivo) {
          const e = b._archivo as { id: string; g: GuionVideo; material: string; frase_central?: string }
          await asignarCostos(e.id)
          const apiKey = Deno.env.get('OPENROUTER_API_KEY') ?? ''
          enSegundoPlano(videoArchivo(req, admin, autor, { ...e, apiKey })
            .catch((x) => console.error(`[${FUNCTION_NAME}] archivo ${e.id}:`, x)))
          return json(req, { ok: true, etapa: 'archivo' }, 202)
        }
        if (esSistema && b._stickman) {
          const e = b._stickman as { id: string; g: GuionVideo; material: string; frase_central?: string }
          await asignarCostos(e.id)
          const apiKey = Deno.env.get('OPENROUTER_API_KEY') ?? ''
          enSegundoPlano(videoStickman(req, admin, autor, { ...e, apiKey })
            .catch((x) => console.error(`[${FUNCTION_NAME}] stickman ${e.id}:`, x)))
          return json(req, { ok: true, etapa: 'stickman' }, 202)
        }
        if (esSistema && b._auditoria && b._contenido) {
          const id = String(b._contenido)
          await asignarCostos(id)
          enSegundoPlano(video(req, admin, autor, body).then(async (r) => {
            if (r.status >= 400) {
              const d = await r.clone().json().catch(() => ({})) as { error?: string }
              console.error(`[${FUNCTION_NAME}] video ${id}: ${d.error ?? r.status}`)
              // Una corrección del guion que no salió: sigue esperando la versión anterior.
              const corr = (b._corregir as { guion_id?: string } | undefined)?.guion_id
              if (corr) await fallaCorreccion(admin, corr, r)
              else await admin.from('contenidos').update({ reel_estado: 'error' }).eq('id', id).eq('reel_estado', 'procesando')
            }
          }).catch(async (x) => {
            console.error(`[${FUNCTION_NAME}] video ${id}:`, x)
            await admin.from('contenidos').update({ reel_estado: 'error' }).eq('id', id)
          }))
          return json(req, { ok: true, etapa: 'auditoria' }, 202)
        }
        return await video(req, admin, autor, body)
      }
      if (body.action === 'banco_subida') return await bancoSubida(req, admin, autor, body)
      if (body.action === 'banco_etiquetar') return await bancoEtiquetar(req, admin, autor, body)
      return await pieza(req, admin, autor, { ...body, formato: body.action === 'historia' ? 'historia' : body.formato })
    }
    if (body?.action === 'iniciar') {
      // El bot de contenidos (video grabado respondiendo a un guion) llama a nombre de Marco: x-cron-secret + autor_id.
      let autor = userId
      if (!autor && esSistema && /^[0-9a-f-]{36}$/i.test(String(body.autor_id ?? ''))) {
        const { data: pa } = await admin.from('profiles').select('id, activo').eq('id', body.autor_id!).maybeSingle()
        if ((pa as { activo?: boolean } | null)?.activo) autor = body.autor_id!
      }
      if (!autor) return json(req, { error: 'iniciar necesita un usuario' }, 400)
      return await iniciar(req, admin, autor, body)
    }
    return json(req, { error: 'action inválida' }, 400)
  } catch (err) {
    console.error(`[${FUNCTION_NAME}]`, err)
    return json(req, { error: err instanceof Error ? err.message : 'Error interno' }, 500)
  }
}


interface PedidoCaso { expediente_id?: string; movement_id?: string; adjunto_id?: string; texto?: string }

/**
 * 'caso_anonimo': lee una actuación (sae_movements con el texto de sus documentos), un adjunto o un texto pegado, con
 * los permisos de quien lo pide (RLS: solo lo que puede ver en el expediente), la IA lo cuenta sin datos de nadie y un
 * control fijo tapa lo que haya quedado (nombres de la carátula y del cliente, documentos, expedientes, mails).
 * No fabrica nada: devuelve el texto para que Marco lo revise y después lo mande a 'pieza' o 'video'.
 */
async function casoAnonimo(req: Request, admin: Admin, userId: string, b: PedidoCaso) {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) return json(req, { error: 'OPENROUTER_API_KEY no configurada' }, 500)
  const comoUsuario = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const uuid = (x: unknown) => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x) ? x : null
  let expedienteId = uuid(b.expediente_id)
  let texto = String(b.texto ?? '').trim()
  let origen = 'texto pegado'
  if (uuid(b.movement_id)) {
    const { data: m } = await comoUsuario.from('sae_movements').select('id, expediente_id, titulo, cuerpo, fecha')
      .eq('id', b.movement_id!).maybeSingle()
    if (!m) return json(req, { error: 'No encontré esa actuación o no tenés acceso al expediente' }, 404)
    const mv = m as { expediente_id: string; titulo: string | null; cuerpo: string | null }
    const { data: docs } = await comoUsuario.from('sae_documento_textos').select('texto').eq('movement_id', b.movement_id!).eq('estado', 'ok')
    texto = [mv.titulo, mv.cuerpo, ...((docs ?? []) as { texto: string | null }[]).map((d) => d.texto)].filter(Boolean).join('\n\n')
    expedienteId = mv.expediente_id
    origen = `actuación «${(mv.titulo ?? '').slice(0, 80)}»`
  } else if (uuid(b.adjunto_id)) {
    const { data: a } = await comoUsuario.from('adjuntos').select('expediente_id, nombre_archivo, ai_full_text')
      .eq('id', b.adjunto_id!).is('deleted_at', null).maybeSingle()
    if (!a) return json(req, { error: 'No encontré ese documento o no tenés acceso' }, 404)
    const ad = a as { expediente_id: string | null; nombre_archivo: string; ai_full_text: string | null }
    texto = ad.ai_full_text ?? ''
    expedienteId = ad.expediente_id ?? expedienteId
    origen = `documento «${ad.nombre_archivo.slice(0, 80)}»`
  }
  if (texto.length < 80) return json(req, { error: 'La actuación no tiene texto para leer (cargá el texto o pegalo a mano).' }, 400)

  // Nombres a sacar sí o sí: carátula y cliente del expediente (leídos con los permisos del usuario).
  let nombres: string[] = []
  if (expedienteId) {
    const { data: e } = await comoUsuario.from('expedientes').select('caratula, numero, numero_sae, juez, cliente_id').eq('id', expedienteId).maybeSingle()
    if (!e) return json(req, { error: 'No tenés acceso a ese expediente' }, 403)
    const ex = e as { caratula: string | null; numero: string | null; numero_sae: string | null; juez: string | null; cliente_id: string | null }
    let cliente = ''
    if (ex.cliente_id) {
      const { data: c } = await comoUsuario.from('clientes').select('*').eq('id', ex.cliente_id).maybeSingle()
      const cl = (c ?? {}) as Record<string, unknown>
      cliente = ['nombre', 'apellido', 'razon_social', 'nombre_completo'].map((k) => typeof cl[k] === 'string' ? cl[k] : '').join(' ')
    }
    nombres = nombresDelCaso(ex.caratula, cliente, ex.juez)
  }

  const mensaje = `ACTUACIÓN (${origen}):\n\n${texto.slice(0, 40_000)}`
  const inputBytes = estimateBytes(ANONIMIZAR_SYSTEM + mensaje)
  const guard = await checkLlmGuard(admin, userId, FUNCTION_NAME, inputBytes)
  if (!guard.ok) return json(req, { error: guard.error }, guard.status)
  const res = await fetchOpenRouter(`${FUNCTION_NAME}-caso`, OPENROUTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': 'https://app.marcorossi.com.ar', 'X-Title': 'MR Abogado Contenidos' },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [{ role: 'system', content: ANONIMIZAR_SYSTEM }, { role: 'user', content: mensaje }],
      max_tokens: 2000, reasoning: RAZONAMIENTO_BAJO, response_format: { type: 'json_object' },
    }),
  })
  logLlmCall(admin, userId, FUNCTION_NAME, inputBytes)
  if (!res.ok) return json(req, { error: 'La IA no respondió. Probá de nuevo en un rato.' }, 502)
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  const caso = leerAnonimo(d.choices?.[0]?.message?.content)
  if (!caso) return json(req, { error: 'La IA no pudo contar el caso. Probá con otra actuación o pegá el texto.' }, 422)
  const encontrados = restos(caso.material, nombres)
  const material = encontrados.length ? tapar(caso.material, nombres) : caso.material
  return json(req, { ok: true, ...caso, material, alertas: restos(material, nombres), tapados: encontrados, origen })
}
