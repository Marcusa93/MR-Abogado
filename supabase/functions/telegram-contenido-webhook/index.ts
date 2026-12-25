// Webhook de Telegram para generar guiones de Reel desde el celular.
//
// Marco le manda al bot: una NOTA DE VOZ, un texto o un link de noticia, y el
// bot genera un guion de Reel estructurado que aparece en Contenidos.
//
// Seguridad (esta function NO usa JWT de Supabase — verify_jwt=false):
//   1. Header X-Telegram-Bot-Api-Secret-Token == TELEGRAM_WEBHOOK_SECRET
//   2. update.message.from.id ∈ TELEGRAM_ALLOWED_USER_IDS (csv)
// El guion se inserta con created_by = TELEGRAM_TARGET_PROFILE_ID (perfil de Marco).
//
// Reusa el motor de _shared/guion-reel-core.ts (mismo prompt que la app).
//
// También atiende los botones de las propuestas y piezas de Instagram que manda reels-fabrica por este bot:
// Hacer / Descartar una propuesta y Programar / Descartar una pieza terminada (callbackInstagram).
//
// Un video (respondiendo a un guion para grabar o suelto) se corta en reels: lo baja, lo sube a contenidos-media y
// llama a reels-fabrica 'iniciar' a nombre de Marco (ver _shared/grabaciones.ts). Cada reel le vuelve con Programar /
// Descartar.
//
// Y el LinkedIn diario de Marco (_shared/linkedin-diario.ts): los botones li_* de los borradores, '/linkedin …' o
// 'linkedin: …' (texto o audio con ese texto) y las respuestas a un mensaje de LinkedIn del bot.
// Y las guías para descargar (_shared/guias-bot.ts): botones gu_*, '/guia …' y las respuestas a una guía.
//
// Secrets necesarios (supabase secrets set ...):
//   TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, TELEGRAM_ALLOWED_USER_IDS,
//   TELEGRAM_TARGET_PROFILE_ID, OPENROUTER_API_KEY, GROQ_API_KEY|OPENAI_API_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { transcribeAudio, extraerDeUrl, generarGuion, guionAContenidoRow, guionACuerpo, materialDeCuerpo } from '../_shared/guion-reel-core.ts'
import { ahoraEnArgentina } from '../_shared/instagram.ts'
import { diaCorto, horaDefecto, proximosHabiles } from '../_shared/propuestas-core.ts'
import { APP_URL as APP_AVISOS, botonVer, sinEmojis, teclado, textoAviso, textoHecho, textoNoSePudo } from '../_shared/avisos.ts'
import { botonesPiezaProgramada, diaSinChoque, diasConPieza, esCapituloPieza, primerDiaLibre, primerTurnoLibre, reservarLugarDeMarco, turnosConHistoria } from '../_shared/ritmo-contenidos.ts'
import { esFormato } from '../_shared/historias-core.ts'
import { REELS_DURACION_MAX_TOMAS } from '../_shared/reels-core.ts'
import { contextoDeGuion, esVideoTelegram, faltanHablar, hojaDeRodaje, MAX_MB_TELEGRAM, numeroDeToma, SEGUNDOS_VIDEO_ENTERO, textoTomaRecibida, textoVideoGrande, tomaQueSigue, type TomaHoja } from '../_shared/grabaciones.ts'
import { callbackLinkedin, mensajeLinkedin } from '../_shared/linkedin-diario.ts'
import { callbackFacebook } from '../_shared/facebook-diario.ts'
import { callbackGuia, mensajeGuia } from '../_shared/guias-bot.ts'
import { callbackAnuncio } from '../_shared/anuncios.ts'
import { callbackGuionVideo, mensajeGuionVideo } from '../_shared/guiones-video-bot.ts'
import { callbackStoryboard, mensajeStoryboard } from '../_shared/storyboard-bot.ts'

const TG_API = 'https://api.telegram.org'

type TgButton = { text: string; callback_data?: string; url?: string }

interface TgUpdate {
  message?: {
    chat: { id: number }
    from?: { id: number; first_name?: string }
    text?: string
    caption?: string
    voice?: { file_id: string; mime_type?: string }
    audio?: { file_id: string; mime_type?: string }
    video?: { file_id: string; mime_type?: string; file_size?: number; duration?: number }
    video_note?: { file_id: string; file_size?: number; duration?: number }
    document?: { file_id: string; mime_type?: string; file_size?: number; file_name?: string }
    entities?: { type: string; offset: number; length: number }[]
    message_id?: number
    reply_to_message?: { message_id: number }
  }
  callback_query?: {
    id: string
    from?: { id: number }
    message?: { chat: { id: number }; message_id: number }
    data?: string
  }
}

async function tgSend(token: string, chatId: number, text: string, keyboard?: TgButton[][]) {
  await fetch(`${TG_API}/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId, text: sinEmojis(text), disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    }),
  }).catch(() => {})
}

async function tgEdit(token: string, chatId: number, messageId: number, text: string, keyboard?: TgButton[][]) {
  await fetch(`${TG_API}/bot${token}/editMessageText`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId, message_id: messageId, text: sinEmojis(text), disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
    }),
  }).catch(() => {})
}

async function tgAnswerCallback(token: string, callbackId: string, text?: string) {
  await fetch(`${TG_API}/bot${token}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackId, ...(text ? { text } : {}) }),
  }).catch(() => {})
}

// Resumen del guion para Telegram: título, duración, hooks. Con botones de acción.
function resumenGuion(id: string, titulo: string, duracion: string, hooks: string[]): string {
  // Formato único (aviso-core.ts): GUION · #A1B2 / título / estado / ganchos.
  return textoAviso({
    tipo: 'guion', id, titulo, estado: `Listo · ${duracion || 'Reel'} · ya está en Contenidos`,
    lineas: [hooks.length ? `Ganchos:\n${hooks.slice(0, 3).map((h, i) => `${i + 1}. ${h}`).join('\n')}` : null],
  })
}

function botonesGuion(id: string): TgButton[][] {
  return teclado(id, [
    [{ text: 'Más corto', callback_data: `short:${id}` }, { text: 'Otra versión', callback_data: `regen:${id}` }],
    [{ text: 'Descartar', callback_data: `del:${id}` }],
  ])
}

async function tgDownload(token: string, fileId: string): Promise<{ data: ArrayBuffer; mime: string }> {
  const r = await fetch(`${TG_API}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`)
  const j = await r.json() as { ok: boolean; result?: { file_path?: string } }
  if (!j.ok || !j.result?.file_path) throw new Error('No se pudo obtener el archivo de Telegram')
  const fileRes = await fetch(`${TG_API}/file/bot${token}/${j.result.file_path}`)
  if (!fileRes.ok) throw new Error(`No se pudo bajar el audio (${fileRes.status})`)
  const path = j.result.file_path.toLowerCase()
  const mime = path.endsWith('.oga') || path.endsWith('.ogg') ? 'audio/ogg'
    : path.endsWith('.m4a') || path.endsWith('.mp4') ? 'audio/mp4'
    : path.endsWith('.mp3') || path.endsWith('.mpeg') ? 'audio/mpeg'
    : 'audio/ogg'
  return { data: await fileRes.arrayBuffer(), mime }
}

function primerUrl(text: string): string | null {
  const m = text.match(/https?:\/\/\S+/i)
  return m ? m[0] : null
}

/** Saca los botones de un mensaje (también de los que son una foto o un video, donde no se puede editar el texto). */
async function tgSinBotones(token: string, chatId: number, messageId: number) {
  await fetch(`${TG_API}/bot${token}/editMessageReplyMarkup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } }),
  }).catch(() => {})
}

// deno-lint-ignore no-explicit-any
async function directorId(admin: any): Promise<string | null> {
  const fijo = Deno.env.get('TELEGRAM_TARGET_PROFILE_ID')
  if (fijo) return fijo
  const { data } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
    .order('created_at', { ascending: true }).limit(1).maybeSingle()
  return (data as { id?: string } | null)?.id ?? null
}

/**
 * Un video grabado: si responde a un guion para grabar (contenido_telegram), lo usa como contexto y como nombre. Lo
 * baja (hasta 20 MB, el tope de Telegram), lo sube a contenidos-media/<autor>/ y llama a reels-fabrica 'iniciar'.
 * El corte tarda: se avisa enseguida y el resto sigue en segundo plano.
 */
// deno-lint-ignore no-explicit-any
async function recibirGrabacion(token: string, admin: any, msg: NonNullable<TgUpdate['message']>) {
  const chatId = msg.chat.id
  const v = msg.video ?? msg.video_note ?? msg.document
  if (!v) return
  const mb = (v.file_size ?? 0) / 1_048_576
  if (mb > MAX_MB_TELEGRAM) { await tgSend(token, chatId, textoVideoGrande(mb)); return }
  const autor = await directorId(admin)
  if (!autor) { await tgSend(token, chatId, 'No encontré el perfil del estudio para guardar el video.'); return }

  let guion: GuionGuardado | null = null
  let guionId: string | null = null
  if (msg.reply_to_message) {
    const { data: m } = await admin.from('contenido_telegram').select('contenido_id')
      .eq('chat_id', chatId).eq('message_id', msg.reply_to_message.message_id).maybeSingle()
    const cid = (m as { contenido_id?: string } | null)?.contenido_id
    if (cid) {
      guionId = cid
      const { data: c } = await admin.from('contenidos').select('titulo, cuerpo').eq('id', cid).maybeSingle()
      try { guion = JSON.parse((c as { cuerpo?: string } | null)?.cuerpo ?? '') } catch { guion = null }
      if (guion && !guion.titulo) guion.titulo = (c as { titulo?: string } | null)?.titulo
    }
  }
  if (guion && guionId && await recibirToma(token, admin, msg, v, autor, guionId, guion)) return
  const { fecha } = ahoraEnArgentina(new Date())
  const nombre = guion?.titulo || `Video de Telegram del ${diaCorto(fecha)}`
  await tgSend(token, chatId, `Recibí el video${guion?.titulo ? ` de «${guion.titulo}»` : ''}. Lo corto en reels con subtítulos y te los mando para programar; tarda unos minutos.`)

  // @ts-ignore EdgeRuntime existe en Supabase Edge Functions
  EdgeRuntime.waitUntil((async () => {
    try {
      const { data } = await tgDownload(token, v.file_id)
      const path = `${autor}/${crypto.randomUUID()}-telegram.mp4`
      const mime = ('mime_type' in v && v.mime_type) || 'video/mp4'
      const { error } = await admin.storage.from('contenidos-media').upload(path, data, { contentType: mime })
      if (error) throw new Error(`no se pudo guardar el video (${error.message})`)
      const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/reels-fabrica`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '' },
        body: JSON.stringify({ action: 'iniciar', autor_id: autor, path, nombre, contexto: contextoDeGuion(guion, msg.caption ?? '') }),
      })
      const j = await r.json().catch(() => ({})) as { error?: string }
      if (!r.ok) await tgSend(token, chatId, `No pude cortar el video: ${j.error ?? `error ${r.status}`}`)
    } catch (e) {
      await tgSend(token, chatId, `No pude procesar el video: ${e instanceof Error ? e.message : 'error interno'}. Probá subirlo en Contenidos › Crear › «Desde algo que grabé».`)
    }
  })())
}

type GuionGuardado = { titulo?: string; hooks?: string[]; escenas?: { a_camara?: string; visual?: string }[]; cierre?: string; cta?: string; modo?: string; lugar?: string }
type VideoTg = NonNullable<NonNullable<TgUpdate['message']>['video'] | NonNullable<TgUpdate['message']>['video_note'] | NonNullable<TgUpdate['message']>['document']>

/** Llama a reels-fabrica 'armar_tomas': une las tomas del guion y corta el reel. */
async function armarTomas(guionId: string): Promise<{ ok: boolean; error?: string }> {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/reels-fabrica`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '' },
    body: JSON.stringify({ action: 'armar_tomas', guion_id: guionId }),
  })
  const j = await r.json().catch(() => ({})) as { error?: string }
  return r.ok ? { ok: true } : { ok: false, error: j.error ?? `error ${r.status}` }
}

/**
 * Armado por tomas (06/12/2026, ver hojaDeRodaje en _shared/grabaciones.ts): un video que responde a un guion es una
 * toma, salvo que sea largo (más de SEGUNDOS_VIDEO_ENTERO), no tenga número y todavía no haya tomas: ese es el video
 * entero de siempre y devuelve false. El número se reserva acá mismo (unique guion_id + numero), así dos tomas que
 * llegan juntas no se pisan; el archivo se baja y se guarda en segundo plano. Con todas las que hablan, arma el reel
 * (con todas, solo; si faltan las de apoyo, botón «Armar el reel», gt_armar).
 */
// deno-lint-ignore no-explicit-any
async function recibirToma(token: string, admin: any, msg: NonNullable<TgUpdate['message']>, v: VideoTg, autor: string, guionId: string, guion: GuionGuardado): Promise<boolean> {
  const chatId = msg.chat.id
  const hoja = hojaDeRodaje(guion)
  if (!hoja.length) return false
  const leer = async () => {
    const { data } = await admin.from('grabacion_tomas').select('numero, path, armado_at').eq('guion_id', guionId)
    return (data ?? []) as { numero: number; path: string; armado_at: string | null }[]
  }
  const previas = await leer()
  const escrita = numeroDeToma(msg.caption)
  const duracion = 'duration' in v ? v.duration : undefined
  // En selfie el video entero es la toma; pasado el tope de un reel, se corta como un crudo.
  const tope = guion.modo === 'selfie' ? REELS_DURACION_MAX_TOMAS : SEGUNDOS_VIDEO_ENTERO
  if (escrita == null && !previas.length && (duracion ?? 0) > tope) return false

  let toma: TomaHoja | null = null
  if (escrita != null) {
    toma = tomaQueSigue(hoja, [], escrita)
    if (!toma) { await tgSend(token, chatId, `El guion tiene ${hoja.length} tomas: no hay toma ${escrita}.`); return true }
    const { error } = await admin.from('grabacion_tomas').upsert(
      { guion_id: guionId, numero: toma.n, tipo: toma.tipo, path: '', segundos: duracion ?? null, armado_at: null },
      { onConflict: 'guion_id,numero' })
    if (error) { await tgSend(token, chatId, `No pude guardar la toma: ${error.message}`); return true }
  } else {
    let recibidas = previas.map((t) => t.numero)
    for (let i = 0; i < hoja.length && !toma; i++) {
      const t = tomaQueSigue(hoja, recibidas, null)
      if (!t) break
      const { error } = await admin.from('grabacion_tomas')
        .insert({ guion_id: guionId, numero: t.n, tipo: t.tipo, path: '', segundos: duracion ?? null })
      if (!error) toma = t
      else if (error.code === '23505') recibidas = [...recibidas, t.n]
      else { await tgSend(token, chatId, `No pude guardar la toma: ${error.message}`); return true }
    }
    if (!toma) {
      await tgSend(token, chatId, 'Ya tengo todas las tomas de este guion. Para cambiar una, mandala de nuevo con su número en el texto (por ejemplo «3»).')
      return true
    }
  }
  const elegida = toma

  // @ts-ignore EdgeRuntime existe en Supabase Edge Functions
  EdgeRuntime.waitUntil((async () => {
    try {
      const { data } = await tgDownload(token, v.file_id)
      const path = `${autor}/${crypto.randomUUID()}-toma${elegida.n}.mp4`
      const mime = ('mime_type' in v && v.mime_type) || 'video/mp4'
      const { error } = await admin.storage.from('contenidos-media').upload(path, data, { contentType: mime })
      if (error) throw new Error(`no se pudo guardar la toma (${error.message})`)
      await admin.from('grabacion_tomas').update({ path, armado_at: null })
        .eq('guion_id', guionId).eq('numero', elegida.n)
      const listas = (await leer()).filter((t) => t.path).map((t) => t.numero)
      const texto = textoTomaRecibida(elegida, hoja, listas)
      const todas = hoja.every((t) => listas.includes(t.n))
      if (todas) {
        await tgSend(token, chatId, texto)
        const r = await armarTomas(guionId)
        if (!r.ok) await tgSend(token, chatId, `No pude armar el reel: ${r.error}`)
      } else if (!faltanHablar(hoja, listas).length) {
        await tgSend(token, chatId, texto, [[{ text: 'Armar el reel', callback_data: `gt_armar:${guionId}` }]])
      } else {
        await tgSend(token, chatId, texto)
      }
    } catch (e) {
      await admin.from('grabacion_tomas').delete().eq('guion_id', guionId).eq('numero', elegida.n).eq('path', '')
      await tgSend(token, chatId, `No pude recibir la toma ${elegida.n}: ${e instanceof Error ? e.message : 'error interno'}. Mandala de nuevo con «${elegida.n}» en el texto.`)
    }
  })())
  return true
}

/**
 * Propuestas y piezas de Instagram (reels-fabrica):
 *   cp_si:<propuesta>  Hacer: la confirma y la manda a la fábrica (action hacer_propuesta)
 *   cp_no:<propuesta>  Descartar la propuesta
 *   pz_prog:<contenido> Programar: la pieza pasa a Aprobado con su fecha (sin fecha o vencida: el primer día libre de
 *                       su tipo, a la hora de su formato; si su día ya tiene otra, el primer día libre desde ahí);
 *                       instagram-programados la publica a su hora
 *   pz_no:<contenido>  Descartar la pieza (queda archivada)
 *   pz_borr:<contenido> No publicar: la pieza que se programó sola vuelve a borrador
 *   pz_ya:<contenido>  Publicar ya: queda aprobada para ahora y instagram-programados la publica en su próxima vuelta
 *   pz_otro:<contenido> Otro día (historias: otro turno): el primer día o turno libre después del que tenía
 *   pz_vacio:<contenido> Programar mañana (aviso de día vacío): al primer día sin feed desde mañana
 *   cp_todas:<lote ms> Aprobar todas: las propuestas del lote que siguen esperando van a la cola de la fábrica
 *   cp_pedir:lote      Pedir propuestas (aviso de día vacío sin piezas listas)
 *   tt_ok:<contenido>  Ya está en TikTok: lo subió a mano (contenido_redes, red tiktok)
 * Devuelve true si el botón era de estos.
 */
/** Propuestas a pedido: reels-fabrica 'proponer' con las indicaciones de Marco (días, horas, formatos y temas). */
// deno-lint-ignore no-explicit-any
async function pedirPropuestas(token: string, admin: any, chatId: number, indicaciones: string) {
  if (indicaciones.length < 8) {
    await tgSend(token, chatId, 'Contame para qué días y horas, y de qué. Por ejemplo:\n/propuestas para el 5, 6 y 7 a las 10 y a las 18, que hablen de despidos, aguinaldo y prueba digital')
    return
  }
  await tgSend(token, chatId, 'Armo las propuestas que pediste. Te llegan acá en un par de minutos.')
  // @ts-ignore EdgeRuntime existe en Supabase Edge Functions
  EdgeRuntime.waitUntil((async () => {
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/reels-fabrica`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '' },
      body: JSON.stringify({ action: 'proponer', indicaciones, manual: true, autor_id: await directorId(admin) }),
    }).catch(() => null)
    const out = await res?.json().catch(() => ({})) as { propuestas?: number; error?: string; motivo?: string } | undefined
    if (!res?.ok) await tgSend(token, chatId, `No pude armarlas: ${out?.error ?? 'la fábrica no respondió'}.`)
    else if (!out?.propuestas) await tgSend(token, chatId, `No salió ninguna propuesta${out?.motivo ? `: ${out.motivo}` : ''}.`)
  })())
}

/** '/temporada 8 temas…': reels-fabrica 'proponer' con { temporada, temas }. Sin número, 8 (un mes). */
// deno-lint-ignore no-explicit-any
async function pedirTemporada(token: string, admin: any, chatId: number, resto: string) {
  const m = resto.match(/^(\d{1,2})\b\s*(.*)$/s)
  const cantidad = Math.min(12, Math.max(1, m ? Number(m[1]) : 8))
  const temas = (m ? m[2] : resto).trim()
  await tgSend(token, chatId, `Armo ${cantidad} capítulos de «Los casos de Martín» para los próximos martes y sábado libres. Te llegan acá en un par de minutos para aprobarlos juntos.`)
  // @ts-ignore EdgeRuntime existe en Supabase Edge Functions
  EdgeRuntime.waitUntil((async () => {
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/reels-fabrica`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '' },
      body: JSON.stringify({ action: 'proponer', temporada: cantidad, temas, autor_id: await directorId(admin) }),
    }).catch(() => null)
    const out = await res?.json().catch(() => ({})) as { propuestas?: number; error?: string; motivo?: string } | undefined
    if (!res?.ok) await tgSend(token, chatId, `No pude armarlos: ${out?.error ?? 'la fábrica no respondió'}.`)
    else if (!out?.propuestas) await tgSend(token, chatId, `No salió ningún capítulo${out?.motivo ? `: ${out.motivo}` : ''}.`)
  })())
}

/** Motivos de descarte en un toque (contenido_propuestas / contenidos.motivo_descarte). Las propuestas nuevas los leen. */
const MOTIVOS_DESCARTE: [string, string][] = [
  ['tema', 'El tema'], ['texto', 'El texto'], ['imagen', 'La imagen'],
  ['repetido', 'Repetido'], ['momento', 'No es el momento'], ['otro', 'Otro'],
]
/** dmp_<motivo>:<propuesta> y dmz_<motivo>:<contenido> (callback_data de hasta 64 bytes). */
function botonesMotivo(tipo: 'p' | 'z', id: string): TgButton[][] {
  const b = MOTIVOS_DESCARTE.map(([m, t]) => ({ text: t, callback_data: `dm${tipo}_${m}:${id}` }))
  return [b.slice(0, 3), b.slice(3)]
}

async function callbackInstagram(token: string, callbackId: string, chatId: number, messageId: number, accion: string, id: string): Promise<boolean> {
  const motivo = /^dm([pz])_([a-z]+)$/.exec(accion)
  if (motivo) {
    if (!/^[0-9a-f-]{36}$/i.test(id) || !MOTIVOS_DESCARTE.some(([m]) => m === motivo[2])) { await tgAnswerCallback(token, callbackId); return true }
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { error } = await admin.from(motivo[1] === 'p' ? 'contenido_propuestas' : 'contenidos')
      .update({ motivo_descarte: motivo[2] }).eq('id', id)
    await tgAnswerCallback(token, callbackId, error ? 'No se pudo anotar' : 'Anotado: las próximas lo tienen en cuenta')
    if (!error) await tgSinBotones(token, chatId, messageId)
    return true
  }
  if (!['cp_si', 'cp_no', 'cp_todas', 'cp_pedir', 'pz_prog', 'pz_no', 'pz_borr', 'pz_ya', 'pz_otro', 'pz_vacio', 'tt_ok'].includes(accion)) return false
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const ahoraIso = new Date().toISOString()
  const fabrica = (cuerpo: Record<string, unknown>) => fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/reels-fabrica`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-cron-secret': Deno.env.get('CRON_SECRET') ?? '' },
    body: JSON.stringify(cuerpo),
  }).catch(() => null)

  // cp_todas: «Aprobar todas» del lote semanal. La fábrica las arma de a poco (cron contenido-cola).
  if (accion === 'cp_todas') {
    if (!/^\d{12,}$/.test(id)) { await tgAnswerCallback(token, callbackId); return true }
    const res = await fabrica({ action: 'aprobar_lote', lote: id, autor_id: await directorId(admin) })
    const out = await res?.json().catch(() => ({})) as { en_cola?: number; error?: string } | undefined
    await tgAnswerCallback(token, callbackId, res?.ok ? 'Aprobadas' : 'No se pudo')
    await tgSinBotones(token, chatId, messageId)
    await tgSend(token, chatId, !res?.ok
      ? textoNoSePudo(null, `Aprobar todas: ${out?.error ?? 'la fábrica no respondió'}. Podés hacerlo desde Contenidos`)
      : out?.en_cola
      ? textoHecho(null, `${out.en_cola} aprobadas. Se arman de a dos y cada pieza te llega antes de salir, programada`)
      : textoHecho(null, 'No quedaba ninguna por aprobar'))
    return true
  }

  // cp_pedir: pedir el lote de propuestas desde el aviso de día vacío.
  if (accion === 'cp_pedir') {
    await tgAnswerCallback(token, callbackId, 'Pidiendo propuestas…')
    await tgSinBotones(token, chatId, messageId)
    // @ts-ignore EdgeRuntime existe en Supabase Edge Functions
    EdgeRuntime.waitUntil((async () => {
      const res = await fabrica({ action: 'proponer', manual: true, autor_id: await directorId(admin) })
      const out = await res?.json().catch(() => ({})) as { propuestas?: number; motivo?: string; error?: string } | undefined
      if (!res?.ok) await tgSend(token, chatId, textoNoSePudo(null, `Pedir propuestas: ${out?.error ?? 'la fábrica no respondió'}`))
      else if (!out?.propuestas) await tgSend(token, chatId, textoHecho(null, `No pedí otro lote: ${out?.motivo ?? 'ya hay propuestas esperando'}`))
    })().catch((e) => console.error('[telegram-webhook] cp_pedir', e)))
    return true
  }

  if (!/^[0-9a-f-]{36}$/i.test(id)) { await tgAnswerCallback(token, callbackId); return true }

  // tt_ok: Marco subió a mano a TikTok el video que le mandó instagram-programados (_shared/redes-contenidos.ts).
  if (accion === 'tt_ok') {
    const { data } = await admin.from('contenido_redes')
      .update({ estado: 'publicado', publicado_at: ahoraIso, error: null, updated_at: ahoraIso })
      .eq('contenido_id', id).eq('red', 'tiktok').neq('estado', 'publicado').select('id')
    await tgAnswerCallback(token, callbackId, (data ?? []).length ? 'Anotado: está en TikTok' : 'Ya estaba anotado')
    await tgSinBotones(token, chatId, messageId)
    if ((data ?? []).length) await tgSend(token, chatId, textoHecho(id, 'Anotado: está en TikTok'))
    return true
  }

  if (accion === 'cp_no') {
    const { data } = await admin.from('contenido_propuestas').update({ estado: 'descartada', updated_at: ahoraIso })
      .eq('id', id).eq('estado', 'propuesta').select('titulo').maybeSingle()
    await tgAnswerCallback(token, callbackId, data ? 'Descartada' : 'Ya estaba confirmada o descartada')
    await tgSinBotones(token, chatId, messageId)
    if (data) await tgSend(token, chatId, textoHecho(id, `Descartada «${(data as { titulo: string }).titulo}». ¿Qué no te gustó?`), botonesMotivo('p', id))
    return true
  }

  if (accion === 'cp_si') {
    await tgAnswerCallback(token, callbackId, 'Mandando a la fábrica…')
    await tgSinBotones(token, chatId, messageId)
    // @ts-ignore EdgeRuntime existe en Supabase Edge Functions
    EdgeRuntime.waitUntil((async () => {
      const res = await fabrica({ action: 'hacer_propuesta', propuesta_id: id, autor_id: await directorId(admin) })
      const out = await res?.json().catch(() => ({})) as { textos?: { titulo?: string }; error?: string } | undefined
      await tgSend(token, chatId, res?.ok
        ? textoHecho(id, `Aprobada «${out?.textos?.titulo ?? 'la pieza'}». Se arma y te llega acá programada para su día`)
        : textoNoSePudo(id, `${out?.error ?? 'la fábrica no respondió'}. Podés reintentarla desde Contenidos`))
    })().catch((e) => console.error('[telegram-webhook] cp_si', e)))
    return true
  }

  const { data: c } = await admin.from('contenidos')
    .select('id, titulo, estado, publicar_el, publicar_hora, instagram_media_id, reel_estado')
    .eq('id', id).is('deleted_at', null).maybeSingle()
  const cont = c as {
    id: string; titulo: string; estado: string; publicar_el: string | null; publicar_hora: string | null
    instagram_media_id: string | null; reel_estado: string | null
  } | null
  if (!cont) { await tgAnswerCallback(token, callbackId, 'Esa pieza ya no está'); return true }
  if (cont.instagram_media_id || cont.estado === 'publicado') {
    await tgAnswerCallback(token, callbackId, 'Ya está publicada')
    await tgSinBotones(token, chatId, messageId)
    return true
  }

  if (accion === 'pz_borr') {
    const { data } = await admin.from('contenidos').update({ estado: 'borrador' }).eq('id', id).eq('estado', 'aprobado').select('id')
    await tgAnswerCallback(token, callbackId, (data ?? []).length ? 'No se publica' : 'Ya no estaba programada')
    await tgSinBotones(token, chatId, messageId)
    if ((data ?? []).length) await tgSend(token, chatId, textoHecho(id, `Saqué del calendario «${cont.titulo}»: no se publica y queda como borrador`),
      [[{ text: 'Programar', callback_data: `pz_prog:${id}` }], [botonVer(APP_AVISOS, id)]])
    return true
  }

  if (accion === 'pz_ya') {
    // Para ahora: el cron de lo programado la toma en su próxima vuelta (la grilla de un día no la frena: es decisión de Marco).
    const ahora = ahoraEnArgentina(new Date())
    const { error } = await admin.from('contenidos').update({
      estado: 'aprobado', publicar_el: ahora.fecha, publicar_hora: ahora.hora.slice(0, 5), instagram_error: null,
    }).eq('id', id)
    await tgAnswerCallback(token, callbackId, error ? 'No se pudo' : 'Sale ya')
    if (error) return true
    await tgSinBotones(token, chatId, messageId)
    await tgSend(token, chatId, textoHecho(id, `«${cont.titulo}» se publica hoy, en los próximos 15 minutos`))
    return true
  }

  if (accion === 'pz_otro') {
    const { data: f } = await admin.from('contenidos').select('instagram_formato').eq('id', id).maybeSingle()
    const formato = (f as { instagram_formato?: string } | null)?.instagram_formato
    const { fecha: hoy, hora: horaAhora } = ahoraEnArgentina(new Date())
    const desde = cont.publicar_el && cont.publicar_el >= hoy ? cont.publicar_el : hoy
    const horaDesde = cont.publicar_el && cont.publicar_el >= hoy ? (cont.publicar_hora ?? '10:00').slice(0, 5) : horaAhora
    let fecha: string, hora: string
    if (formato === 'historia') {
      ;({ fecha, hora } = primerTurnoLibre(await turnosConHistoria(admin, desde, id), desde, horaDesde, true))
    } else {
      fecha = primerDiaLibre(await diasConPieza(admin, false, desde, id), desde, false, (await esCapituloPieza(admin, id)) || null)
      hora = esFormato(formato) ? horaDefecto(formato) : horaDesde
    }
    const { error } = await admin.from('contenidos').update({
      estado: 'aprobado', publicar_el: fecha, publicar_hora: hora, instagram_error: null,
    }).eq('id', id)
    await tgAnswerCallback(token, callbackId, error ? 'No se pudo mover' : 'Movida')
    if (error) return true
    await tgSinBotones(token, chatId, messageId)
    await tgSend(token, chatId, textoHecho(id, `Movida «${cont.titulo}» al ${diaCorto(fecha, hora)}`), teclado(id, botonesPiezaProgramada(id, formato)))
    return true
  }

  if (accion === 'pz_vacio') {
    const { data: f } = await admin.from('contenidos').select('instagram_formato').eq('id', id).maybeSingle()
    const formato = (f as { instagram_formato?: string } | null)?.instagram_formato
    const { fecha: hoy } = ahoraEnArgentina(new Date())
    const fecha = primerDiaLibre(await diasConPieza(admin, false, hoy, id), hoy, false, (await esCapituloPieza(admin, id)) || null)
    const hora = esFormato(formato) ? horaDefecto(formato) : '12:00'
    const { error } = await admin.from('contenidos').update({
      estado: 'aprobado', publicar_el: fecha, publicar_hora: hora, instagram_error: null,
    }).eq('id', id)
    await tgAnswerCallback(token, callbackId, error ? 'No se pudo programar' : 'Programada')
    if (!error) await tgSend(token, chatId, textoHecho(id, `Programada «${cont.titulo}» para el ${diaCorto(fecha, hora)}`), teclado(id, botonesPiezaProgramada(id, formato)))
    return true
  }

  if (accion === 'pz_no') {
    await admin.from('contenidos').update({ estado: 'archivado' }).eq('id', id)
    await tgAnswerCallback(token, callbackId, 'Descartada')
    await tgSinBotones(token, chatId, messageId)
    await tgSend(token, chatId, textoHecho(id, `Descartada «${cont.titulo}» (queda archivada). ¿Qué no te gustó?`), botonesMotivo('z', id))
    return true
  }

  // pz_prog: el cron publica lo aprobado cuya fecha llegó, hasta 2 días para atrás. Sin fecha o más vieja que eso,
  // va al primer día libre de su tipo.
  const { fecha: hoy } = ahoraEnArgentina(new Date())
  const dosDiasAtras = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
  const { data: fmt } = await admin.from('contenidos').select('instagram_formato').eq('id', id).maybeSingle()
  const formato = (fmt as { instagram_formato?: string } | null)?.instagram_formato
  let fecha = cont.publicar_el
  let hora = cont.publicar_hora?.slice(0, 5) ?? null
  const capitulo = await esCapituloPieza(admin, id)
  if (!fecha || fecha < dosDiasAtras) {
    // Sin fecha (p. ej. un reel cortado de un video): el primer día libre de su tipo desde mañana, a la hora de su formato.
    if (formato === 'historia') {
      ;({ fecha, hora } = primerTurnoLibre(await turnosConHistoria(admin, hoy, id), hoy, ahoraEnArgentina(new Date()).hora, true))
    } else if (esFormato(formato)) {
      // Lo que grabó Marco va primero: ocupa el lugar de un reel de respaldo, que se corre.
      fecha = (await reservarLugarDeMarco(admin, id, hoy)) ?? primerDiaLibre(await diasConPieza(admin, false, hoy, id), hoy, false, capitulo)
      hora = horaDefecto(formato)
    } else { fecha = proximosHabiles(hoy, 1)[0]; hora = '10:00' }
  }
  // Si su día ya tiene otra pieza del feed (o, si es historia, otra historia), va al primer día libre desde ahí.
  if (fecha >= hoy) ({ fecha, hora } = await diaSinChoque(admin, id, formato, fecha, hora ?? '10:00', capitulo))
  const { error } = await admin.from('contenidos').update({
    estado: 'aprobado', publicar_el: fecha, publicar_hora: hora, instagram_error: null,
  }).eq('id', id)
  if (error) { await tgAnswerCallback(token, callbackId, 'No se pudo programar'); return true }
  await tgAnswerCallback(token, callbackId, 'Programada')
  await tgSinBotones(token, chatId, messageId)
  const yaToca = `${fecha} ${hora ?? '10:00'}` <= `${hoy} ${ahoraEnArgentina(new Date()).hora}`
  await tgSend(token, chatId, yaToca
    ? textoHecho(id, `Programada «${cont.titulo}»: la fecha ya llegó, se publica en los próximos 15 minutos`)
    : textoHecho(id, `Programada «${cont.titulo}» para el ${diaCorto(fecha, hora ?? '10:00')}`),
    yaToca ? undefined : teclado(id, botonesPiezaProgramada(id, formato)))
  return true
}

// Maneja los botones inline: regenerar más corto / otra versión / descartar.
async function handleCallback(token: string, apiKey: string, callbackId: string, chatId: number, messageId: number, data: string) {
  const [accion, id] = data.split(':')
  if (!id) { await tgAnswerCallback(token, callbackId); return }
  if (await callbackInstagram(token, callbackId, chatId, messageId, accion, id)) return
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  if (await callbackLinkedin(admin, callbackId, chatId, messageId, accion, id)) return
  if (await callbackFacebook(admin, accion, id, {
    responder: (t) => tgAnswerCallback(token, callbackId, t), sinBotones: () => tgSinBotones(token, chatId, messageId),
    decir: (t) => tgSend(token, chatId, t),
  })) return
  if (await callbackGuia(admin, callbackId, chatId, messageId, accion, id)) return
  if (await callbackAnuncio(admin, callbackId, chatId, messageId, accion, id)) return
  if (await callbackGuionVideo(admin, callbackId, chatId, messageId, accion, id)) return
  if (await callbackStoryboard(admin, callbackId, chatId, messageId, accion, id)) return
  if (accion === 'gt_armar') {
    await tgAnswerCallback(token, callbackId, 'Armando el reel…')
    await tgSinBotones(token, chatId, messageId)
    const r = await armarTomas(id)
    await tgSend(token, chatId, r.ok ? 'Armo el reel con las tomas que llegaron y te lo mando para programar; tarda unos minutos.' : `No pude armar el reel: ${r.error}`)
    return
  }

  const { data: cont } = await admin.from('contenidos')
    .select('id, titulo, cuerpo').eq('id', id).is('deleted_at', null).maybeSingle()
  if (!cont) { await tgAnswerCallback(token, callbackId, 'Ese guion ya no está'); return }

  if (accion === 'del') {
    await admin.from('contenidos').update({ deleted_at: new Date().toISOString() }).eq('id', id)
    await tgAnswerCallback(token, callbackId, 'Descartado')
    await tgEdit(token, chatId, messageId, `🗑 Descartado: "${cont.titulo}"`)
    return
  }

  if (accion === 'short' || accion === 'regen') {
    const material = materialDeCuerpo(cont.cuerpo)
    if (!material) { await tgAnswerCallback(token, callbackId, 'No tengo el material original para regenerar'); return }
    await tgAnswerCallback(token, callbackId, accion === 'short' ? 'Acortando…' : 'Generando otra versión…')

    const contexto = accion === 'short'
      ? 'Hacelo MÁS CORTO y ágil: máximo 4 escenas, frases más cortas, más punch. Mismo tema.'
      : 'Dame una versión DISTINTA: otro enfoque, otros hooks y otra estructura. Que no se parezca a la anterior. Mismo tema.'
    const guion = await generarGuion(material, contexto, apiKey)
    if (!guion) { await tgSend(token, chatId, 'No pude regenerar, probá de nuevo en un rato.'); return }

    await admin.from('contenidos').update({
      titulo: guion.titulo || cont.titulo,
      cuerpo: guionACuerpo(guion, material),
      notas_internas: guion.notas_edicion || null,
    }).eq('id', id)

    await tgEdit(token, chatId, messageId, resumenGuion(id, guion.titulo, guion.duracion_estimada, guion.hooks), botonesGuion(id))
    return
  }

  await tgAnswerCallback(token, callbackId)
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok')

  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET')
  const allowed = (Deno.env.get('TELEGRAM_ALLOWED_USER_IDS') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')

  // Verificación del secret de Telegram (si está configurado).
  if (secret && req.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return new Response('forbidden', { status: 403 })
  }
  if (!token || !apiKey) {
    console.error('[telegram-webhook] faltan secrets de configuración')
    return new Response('ok') // 200 para que Telegram no reintente en loop
  }

  const update = await req.json().catch(() => null) as TgUpdate | null

  // ── Botones inline (callback_query) ───────────────────────────────────────
  if (update?.callback_query) {
    const cb = update.callback_query
    const cbChat = cb.message?.chat.id
    const cbMsgId = cb.message?.message_id
    if (cbChat == null || cbMsgId == null) return new Response('ok')
    if (allowed.length > 0 && !allowed.includes(String(cb.from?.id ?? ''))) {
      await tgAnswerCallback(token, cb.id, 'No autorizado')
      return new Response('ok')
    }
    await handleCallback(token, apiKey, cb.id, cbChat, cbMsgId, cb.data ?? '')
    return new Response('ok')
  }

  const msg = update?.message
  if (!msg) return new Response('ok')

  const chatId = msg.chat.id
  const fromId = String(msg.from?.id ?? '')

  // Allowlist de usuarios.
  if (allowed.length > 0 && !allowed.includes(fromId)) {
    await tgSend(token, chatId, 'No estás autorizado para generar contenidos por este bot.')
    return new Response('ok')
  }

  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

    // Un video grabado (suelto o respondiendo a un guion para grabar) se corta en reels.
    if (esVideoTelegram(msg)) { await recibirGrabacion(token, admin, msg); return new Response('ok') }

    // Guion de un video antes de producirlo: la respuesta (texto o audio) a su mensaje es el cambio que pide Marco.
    if (await mensajeGuionVideo(admin, msg)) return new Response('ok')
    if (await mensajeStoryboard(admin, msg)) return new Response('ok')

    const textoPedido = (msg.text ?? '').trim()
    // Temporada de «Los casos de Martín»: '/temporada 8' (o '/temporada 8 despidos, alquileres…'): capítulos para los
    // próximos martes y sábado libres, para aprobar todos juntos.
    if (/^\/?temporada\b/i.test(textoPedido)) {
      await pedirTemporada(token, admin, chatId, textoPedido.replace(/^\/?temporada(@\w+)?/i, '').trim())
      return new Response('ok')
    }
    // Propuestas a pedido: '/propuestas para el 5 y el 6 a las 10 y a las 18, que hablen de …' (o «propuestas para …»).
    if (/^\/?propuestas?\b/i.test(textoPedido)) {
      await pedirPropuestas(token, admin, chatId, textoPedido.replace(/^\/propuestas?(@\w+)?/i, '').trim())
      return new Response('ok')
    }

    // Guías para descargar: '/guia …' o una respuesta a un mensaje de una guía.
    if (await mensajeGuia(admin, msg)) return new Response('ok')

    // LinkedIn diario: '/linkedin …' o una respuesta a un mensaje de LinkedIn del bot.
    if (await mensajeLinkedin(admin, msg)) return new Response('ok')

    // Perfil dueño del guion (created_by). Si no se configuró TELEGRAM_TARGET_PROFILE_ID,
    // se usa el perfil DIRECTOR (Marco).
    let targetProfile = Deno.env.get('TELEGRAM_TARGET_PROFILE_ID') ?? ''
    if (!targetProfile) {
      const { data: dir } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').limit(1).maybeSingle()
      targetProfile = dir?.id ?? ''
    }
    if (!targetProfile) {
      await tgSend(token, chatId, 'No encontré el perfil destino para guardar el guion. Avisale al admin.')
      return new Response('ok')
    }

    const texto = (msg.text ?? msg.caption ?? '').trim()
    let material = ''
    let enlace: string | null = null
    let contexto: string | undefined

    if (msg.voice || msg.audio) {
      await tgSend(token, chatId, '🎙️ Recibí tu audio. Transcribiendo y armando el guion…')
      const fileId = (msg.voice ?? msg.audio)!.file_id
      const { data, mime } = await tgDownload(token, fileId)
      material = await transcribeAudio(data, mime, Deno.env.get('GROQ_API_KEY'), Deno.env.get('OPENAI_API_KEY'))
      if (texto) contexto = texto // caption como ángulo extra
    } else if (texto) {
      const url = primerUrl(texto)
      if (url) {
        await tgSend(token, chatId, '🔗 Recibí el link. Leyendo la nota y armando el guion…')
        enlace = url
        material = await extraerDeUrl(url)
        const resto = texto.replace(url, '').trim()
        if (resto) contexto = resto
      } else {
        await tgSend(token, chatId, '✍️ Recibí el tema. Armando el guion…')
        material = texto
      }
    } else {
      await tgSend(token, chatId, 'Mandame una nota de voz con el tema, un texto, o un link de noticia y te armo el guion del Reel.')
      return new Response('ok')
    }

    material = material.trim()
    // Un audio que arranca con «propuestas…» es un pedido de propuestas, no un tema para un guion.
    if (/^\s*propuestas?\b/i.test(material)) {
      await pedirPropuestas(token, admin, chatId, material)
      return new Response('ok')
    }
    if (!material) {
      await tgSend(token, chatId, 'No pude sacar contenido (¿el audio tenía voz, o el link tenía texto?). Probá de nuevo.')
      return new Response('ok')
    }

    const guion = await generarGuion(material, contexto, apiKey)
    if (!guion) {
      await tgSend(token, chatId, 'No pude armar un guion aprovechable con eso. Probá darme un poco más de contexto.')
      return new Response('ok')
    }

    const { data: inserted, error: insErr } = await admin.from('contenidos')
      .insert(guionAContenidoRow(guion, targetProfile, enlace, material))
      .select('id').single()
    if (insErr || !inserted) {
      await tgSend(token, chatId, `Generé el guion pero no lo pude guardar: ${insErr?.message ?? ''}`)
      return new Response('ok')
    }

    await tgSend(
      token, chatId,
      resumenGuion(inserted.id, guion.titulo, guion.duracion_estimada, guion.hooks),
      botonesGuion(inserted.id),
    )
    return new Response('ok')
  } catch (err) {
    console.error('[telegram-webhook]', err)
    await tgSend(token, chatId, `Uf, algo falló: ${err instanceof Error ? err.message : 'error interno'}. Probá de nuevo en un rato.`)
    return new Response('ok')
  }
})
