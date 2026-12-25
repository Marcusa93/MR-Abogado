// Publicar en las otras redes lo que ya salió en Instagram.
//
//   facebook  la página del estudio. Por Upload-Post si la fila de social_connections dice access_token 'upload-post'
//             (22/12/2026; account_id = la página elegida); si no, directo con Meta (redes-facebook.ts).
//   tiktok    automático por Upload-Post si la cuenta está conectada en el perfil (22/12/2026). Si no lo está, a mano:
//             el video le llega a Marco por el bot de contenidos con el texto listo para pegar y un botón «Ya está en
//             TikTok» (callback tt_ok en telegram-contenido-webhook); la fila queda 'pendiente' hasta que lo toca.
//   youtube   Shorts por Upload-Post (redes-uploadpost.ts). UPLOAD_POST_MAX_MES pone un tope mensual (0 = sin tope).
//             Se cargan de 05:15 a 09:00 AR y salen a las 19:00 (turnoYoutube: el cupo de Upload-Post es compartido).
// TikTok y YouTube reciben solo los videos (reels y video largo), no historias ni placas.
//
// instagram-programados lo corre después de publicar en Instagram: toma lo publicado en Instagram en las últimas 48
// horas (y después de conectar la red), sin la red en contenidos.redes_omitidas ni fila en contenido_redes. Los videos
// que la red sigue procesando quedan 'procesando' y se cierran en la corrida siguiente. Un error queda en
// contenido_redes.error y avisa al equipo; no se reintenta solo (el botón de la app sí, con publicarUnoEnRed).
//
// Interruptor: REDES_PUBLICAR_ACTIVO = 'true' (todas) o la lista de redes que salen solas, p. ej. 'tiktok,youtube'.

import {
  type Admin, avisar, COLUMNAS_CONTENIDO, type ContenidoRow, equipoInstagram, resolverUrlStorage,
} from './instagram-contenidos.ts'
import { ahoraEnArgentina, armarCaption, elegirMedia, IgError } from './instagram.ts'
import { avisar as avisarMarco, botonVer, codigo, textoAviso } from './avisos.ts'
import { esVideoSinTerminar, publicarEnFacebook, terminarVideo } from './redes-facebook.ts'
import { cuentaTiktok, estadoSubida, type PedidoFacebook, subirAFacebook, subirATiktok, subirAYoutube, turnoYoutube, type UploadPost, uploadPostConfig, UploadPostError } from './redes-uploadpost.ts'
import { textoParaYoutube, videoSinCierre } from './youtube-textos.ts'

export type Red = 'facebook' | 'tiktok' | 'youtube'
export const REDES: Red[] = ['facebook', 'tiktok', 'youtube']
export const NOMBRE_RED: Record<Red, string> = { facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube' }

const VENTANA_HORAS = 48
const MAX_POR_CORRIDA = 5
/** Un video que la red no termina en tantas corridas (de 15 min) pasa a error. */
const MAX_INTENTOS_VIDEO = 16
const APP_URL = Deno.env.get('FRONTEND_URL') ?? 'https://app.marcorossi.com.ar'

/** Redes que salen solas según REDES_PUBLICAR_ACTIVO. */
export function redesActivas(valor = Deno.env.get('REDES_PUBLICAR_ACTIVO') ?? ''): Set<Red> {
  const v = valor.trim().toLowerCase()
  if (v === 'true') return new Set(REDES)
  return new Set(v.split(/[\s,]+/).filter((x): x is Red => (REDES as string[]).includes(x)))
}

export interface ConexionRed {
  user_id: string
  account_id: string | null
  account_name: string | null
  access_token: string
  created_at: string
}

export async function conexionRed(admin: Admin, red: 'facebook'): Promise<ConexionRed | null> {
  const { data, error } = await admin.from('social_connections')
    .select('user_id, account_id, account_name, access_token, created_at')
    .eq('provider', red).not('account_id', 'is', null)
    .order('updated_at', { ascending: false }).limit(1)
  if (error) throw error
  return ((data ?? []) as ConexionRed[])[0] ?? null
}

/** access_token de las redes que salen por Upload-Post: no hay token propio que guardar. */
export const TOKEN_UPLOAD_POST = 'upload-post'

// ── Destinos ────────────────────────────────────────────────────────────────

type Publicado =
  | { estado: 'publicado'; externoId: string | null; url: string | null }
  | { estado: 'procesando'; procesoId: string }
  | { estado: 'a_mano' }
  | { estado: 'omitido'; motivo: string }

interface Bot { token: string; chat: number }

type Contexto =
  | { red: 'facebook'; conn: ConexionRed; up: UploadPost | null }
  | { red: 'tiktok'; bot: Bot | null; up: UploadPost | null }
  | { red: 'youtube'; up: UploadPost }

/** Lo que hace falta para publicar en la red, o null si no está disponible. */
async function contexto(admin: Admin, red: Red): Promise<Contexto | null> {
  if (red === 'facebook') {
    const conn = await conexionRed(admin, 'facebook')
    if (!conn?.account_id) return null
    if (conn.access_token !== TOKEN_UPLOAD_POST) return { red, conn, up: null }
    const up = uploadPostConfig()
    return up ? { red, conn, up } : null
  }
  if (red === 'tiktok') {
    const chat = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '')
    const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
    const bot = chat && token ? { token, chat } : null
    const up = uploadPostConfig()
    return bot || up ? { red, bot, up } : null
  }
  const up = uploadPostConfig()
  return up ? { red, up } : null
}

/** Desde cuándo tomar contenidos: la conexión de Facebook o, en las otras, las últimas 48 horas. */
function desdeDe(ctx: Contexto): number {
  const ventana = Date.now() - VENTANA_HORAS * 3600_000
  return ctx.red === 'facebook' ? Math.max(new Date(ctx.conn.created_at).getTime(), ventana) : ventana
}

/** TikTok y YouTube: solo videos que no sean historias. */
export function aceptaFormato(red: Red, c: { video_url?: string | null; instagram_formato?: string | null }): boolean {
  if (red === 'facebook') return true
  return !!c.video_url?.trim() && c.instagram_formato !== 'historia'
}

async function bajar(url: string): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new IgError(`No se pudo leer el video para subirlo (${res.status}).`)
  return new Uint8Array(await res.arrayBuffer())
}

async function tg(bot: Bot, metodo: string, cuerpo: unknown): Promise<boolean> {
  const r = await fetch(`https://api.telegram.org/bot${bot.token}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  }).catch(() => null)
  return !!r?.ok
}

/** TikTok a mano: el video, el texto aparte (para copiarlo entero) y el botón para anotarlo como publicado. */
async function mandarParaTikTok(bot: Bot, c: ContenidoRow, videoUrl: string): Promise<void> {
  const texto = armarCaption(c.cuerpo, c.hashtags).slice(0, 2200)
  // Formato único (aviso-core.ts): PUBLICADA · TikTok · #A1B2, el título y qué hacer.
  const aviso = textoAviso({
    tipo: 'publicada', formato: 'tiktok', id: c.id, titulo: c.titulo,
    estado: 'Salió en Instagram; a TikTok va a mano.',
    lineas: ['Guardá el video, subilo desde TikTok y pegá el texto del mensaje de abajo.'],
  })
  const teclado = { inline_keyboard: [[{ text: 'Ya está en TikTok', callback_data: `tt_ok:${c.id}` }], [botonVer(APP_URL, c.id)]] }
  const conVideo = await tg(bot, 'sendVideo', { chat_id: bot.chat, video: videoUrl, caption: aviso, supports_streaming: true })
  if (!conVideo) {
    // Telegram baja por link hasta 20 MB: si no pudo, va el link para descargarlo.
    await tg(bot, 'sendMessage', { chat_id: bot.chat, text: `${aviso}\n\nVideo (el link vence en 6 horas): ${videoUrl}`, disable_web_page_preview: true })
  }
  const ok = await tg(bot, 'sendMessage', { chat_id: bot.chat, text: `${codigo(c.id)} Texto para TikTok:\n\n${texto || c.titulo}`, reply_markup: teclado })
  if (!ok) throw new IgError('No se pudo mandar el video por Telegram.')
}

/** Qué se le pide a Upload-Post para la página, con los links listos para bajar. */
async function piezaFacebook(pagina: string, c: ContenidoRow, firmar: (u: string) => Promise<string>): Promise<PedidoFacebook> {
  const base = { pagina, titulo: c.titulo, texto: armarCaption(c.cuerpo, c.hashtags) }
  if (c.categoria === 'linkedin' || c.categoria === 'facebook') {
    const urls = (c.imagenes?.length ? c.imagenes : c.imagen_url ? [c.imagen_url] : [])
      .filter((u): u is string => typeof u === 'string' && u.startsWith('https://')).slice(0, 10)
    if (urls.length) return { ...base, tipo: 'fotos', fotos: await Promise.all(urls.map(firmar)) }
    if (!base.texto.trim()) throw new IgError('El post no tiene texto.')
    return { ...base, tipo: 'texto' }
  }
  const media = elegirMedia(c)
  const hechoConIa = !c.reel_trabajo_id
  if (media.tipo === 'REELS') return { ...base, tipo: 'reel', videoUrl: await firmar(media.url), hechoConIa }
  if (media.tipo === 'STORIES') {
    const url = await firmar(media.url)
    return media.esVideo ? { ...base, tipo: 'historia', videoUrl: url, hechoConIa } : { ...base, tipo: 'historia', fotos: [url] }
  }
  return { ...base, tipo: 'fotos', fotos: await Promise.all((media.urls ?? [media.url]).map(firmar)) }
}

async function publicarEn(admin: Admin, supabaseUrl: string, ctx: Contexto, c: ContenidoRow, publicarEl?: string): Promise<Publicado> {
  const firmar = resolverUrlStorage(admin, supabaseUrl)
  if (ctx.red === 'facebook') {
    if (ctx.up) {
      return { estado: 'procesando', procesoId: await subirAFacebook(ctx.up, await piezaFacebook(ctx.conn.account_id!, c, firmar)) }
    }
    const r = await publicarEnFacebook(ctx.conn.account_id!, ctx.conn.access_token, c, { resolverUrl: firmar, bajar })
    return r.estado === 'publicado'
      ? { estado: 'publicado', externoId: r.externoId, url: r.url }
      : { estado: 'procesando', procesoId: `${r.tipo}:${r.videoId}` }
  }
  const video = await firmar(c.video_url!.trim())
  if (ctx.red === 'tiktok') {
    // Si no se puede saber si la cuenta está conectada, falla y avisa: mandarlo a mano podría duplicarlo.
    if (ctx.up && await cuentaTiktok(ctx.up)) {
      const requestId = await subirATiktok(ctx.up, {
        videoUrl: video, texto: armarCaption(c.cuerpo, c.hashtags) || c.titulo,
        // reel_trabajo_id = grabación real de Marco o del estudio; el resto lo arma la fábrica.
        hechoConIa: !c.reel_trabajo_id,
      })
      return { estado: 'procesando', procesoId: requestId }
    }
    if (!ctx.bot) throw new UploadPostError('TikTok no está conectado en Upload-Post.')
    await mandarParaTikTok(ctx.bot, c, video)
    return { estado: 'a_mano' }
  }
  // YouTube: tope mensual opcional (con el plan gratis eran 10; el Basic no tiene).
  const tope = Number(Deno.env.get('UPLOAD_POST_MAX_MES') ?? '0') || Infinity
  const inicioMes = new Date(new Date().toISOString().slice(0, 7) + '-01T03:00:00Z').toISOString()
  const { count } = await admin.from('contenido_redes').select('id', { count: 'exact', head: true })
    .eq('red', 'youtube').in('estado', ['publicado', 'procesando']).gte('created_at', inicioMes)
  if ((count ?? 0) >= tope) {
    return { estado: 'omitido', motivo: `Ya se subieron ${tope} videos este mes, el tope de UPLOAD_POST_MAX_MES.` }
  }
  // Los capítulos de «Los casos de Martín» van primero (05/12/2026): un video que no es capítulo solo usa el cupo que
  // sobra después de reservar los capítulos programados que faltan este mes.
  const reserva = tope === Infinity ? null : await capitulosPorSubir(admin, c.id)
  if (reserva !== null && (count ?? 0) + reserva >= tope) {
    return { estado: 'omitido', motivo: `El cupo de Shorts del mes queda para los ${reserva} capítulos de Los casos de Martín que faltan.` }
  }
  // Para YouTube (07/12/2026): título y descripción para el buscador, con #Shorts, y el video sin el cierre del logo
  // (en Shorts resta: la gente se va antes y el video no vuelve a empezar). youtube-textos.ts.
  const [texto, sinCierre] = await Promise.all([textoParaYoutube(c), videoSinCierre(admin, c.id, video)])
  const requestId = await subirAYoutube(ctx.up, {
    videoUrl: sinCierre ?? video, titulo: texto.titulo, descripcion: texto.descripcion, tags: texto.tags, publicarEl,
  })
  return { estado: 'procesando', procesoId: requestId }
}

/**
 * Capítulos de la serie que faltan subir a YouTube este mes (programados o publicados en Instagram, sin fila en
 * contenido_redes). null si `id` es un capítulo: ese va sin reserva.
 */
async function capitulosPorSubir(admin: Admin, id: string): Promise<number | null> {
  const { data: caps } = await admin.from('contenido_propuestas').select('contenido_id')
    .eq('serie', 'martin').not('contenido_id', 'is', null).limit(300)
  const ids = ((caps ?? []) as { contenido_id: string }[]).map((x) => x.contenido_id)
  if (ids.includes(id)) return null
  if (!ids.length) return 0
  const hoy = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10)
  const finMes = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 0)).toISOString().slice(0, 10)
  const { data: delMes } = await admin.from('contenidos').select('id').in('id', ids)
    .in('estado', ['aprobado', 'publicado']).gte('publicar_el', `${hoy.slice(0, 7)}-01`).lte('publicar_el', finMes)
  const delMesIds = ((delMes ?? []) as { id: string }[]).map((x) => x.id)
  if (!delMesIds.length) return 0
  const { data: subidos } = await admin.from('contenido_redes').select('contenido_id')
    .eq('red', 'youtube').in('contenido_id', delMesIds).in('estado', ['publicado', 'procesando'])
  return delMesIds.length - new Set(((subidos ?? []) as { contenido_id: string }[]).map((x) => x.contenido_id)).size
}

/** Revisa un video en proceso: null si sigue. */
async function terminarEn(ctx: Contexto, procesoId: string, f: FilaProceso): Promise<Publicado | 'diferido' | 'sin_cupo' | null> {
  if (ctx.red === 'facebook' && !ctx.up) {
    const [tipo, videoId] = procesoId.includes(':') ? procesoId.split(':') as ['reel' | 'historia', string] : ['reel', procesoId] as const
    const descripcion = tipo === 'reel' ? [f.contenidos?.cuerpo, f.contenidos?.hashtags].filter(Boolean).join('\n\n') : ''
    try {
      const r = await terminarVideo(ctx.conn.account_id!, ctx.conn.access_token, videoId, tipo, descripcion)
      return r.estado === 'publicado' ? { estado: 'publicado', externoId: r.externoId, url: r.url } : null
    } catch (e) {
      if (esVideoSinTerminar(e)) return null
      throw e
    }
  }
  if (ctx.up) {
    const st = await estadoSubida(ctx.up, procesoId, ctx.red)
    // Reprogramado por Upload-Post («job:»): espera hasta el día siguiente, no cuenta para el límite de 4 horas.
    if (st.estado === 'procesando') return procesoId.startsWith('job:') ? 'diferido' : null
    if (st.estado === 'diferido') {
      // Upload-Post lo sube solo a esa hora. Si pasaron seis horas y sigue igual, que lo mire una persona.
      if (Date.now() < new Date(st.hasta).getTime() + 6 * 3600_000) return 'diferido'
      throw new UploadPostError(`${NOMBRE_RED[ctx.red]} lo había reprogramado y no confirmó la subida. Mirá el canal antes de reintentar, para no repetirlo.`)
    }
    if (st.estado === 'sin_cupo') return 'sin_cupo'
    if (st.estado === 'error') throw new UploadPostError(st.error)
    // externo_id = el pedido de Upload-Post: con él se piden después las métricas.
    return { estado: 'publicado', externoId: procesoId.startsWith('job:') ? null : procesoId, url: st.url }
  }
  return null
}

// ── Registro en contenido_redes ─────────────────────────────────────────────

export interface ResultadoRed {
  contenido_id: string
  red: Red
  estado: 'publicado' | 'procesando' | 'pendiente' | 'omitido' | 'error' | 'ocupado'
  url?: string | null
  error?: string
}

function texto(e: unknown, red: Red): string {
  if (e instanceof IgError || e instanceof UploadPostError) return e.message
  console.error(`[redes] ${red}:`, e instanceof Error ? e.message : e)
  return `Error inesperado al publicar en ${NOMBRE_RED[red]}. Probá de nuevo en unos minutos.`
}

async function guardar(admin: Admin, contenidoId: string, red: Red, cambios: Record<string, unknown>) {
  const { error } = await admin.from('contenido_redes')
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq('contenido_id', contenidoId).eq('red', red)
  if (error) console.error(`[redes] no se pudo guardar ${red} de ${contenidoId}:`, error.message)
}

async function guardarResultado(admin: Admin, contenidoId: string, red: Red, r: Publicado): Promise<ResultadoRed> {
  if (r.estado === 'publicado') {
    await guardar(admin, contenidoId, red, {
      estado: 'publicado', externo_id: r.externoId, url: r.url, error: null, proceso_id: null,
      publicado_at: new Date().toISOString(),
    })
    return { contenido_id: contenidoId, red, estado: 'publicado', url: r.url }
  }
  if (r.estado === 'procesando') {
    await guardar(admin, contenidoId, red, { estado: 'procesando', proceso_id: r.procesoId, error: null })
    return { contenido_id: contenidoId, red, estado: 'procesando' }
  }
  if (r.estado === 'a_mano') {
    await guardar(admin, contenidoId, red, { estado: 'pendiente', proceso_id: null, error: null })
    return { contenido_id: contenidoId, red, estado: 'pendiente' }
  }
  await guardar(admin, contenidoId, red, { estado: 'omitido', proceso_id: null, error: r.motivo })
  return { contenido_id: contenidoId, red, estado: 'omitido', error: r.motivo }
}

async function guardarError(admin: Admin, c: { id: string; titulo: string }, red: Red, msg: string): Promise<ResultadoRed> {
  await guardar(admin, c.id, red, { estado: 'error', error: msg.slice(0, 1000), proceso_id: null })
  // A Marco, con el formato único (Telegram y push: los errores siempre).
  await avisarMarco({
    tipo: 'error', formato: red, id: c.id, titulo: c.titulo,
    estado: `${NOMBRE_RED[red]} no lo tomó.`, lineas: [msg.slice(0, 300)],
  }, { admin, sinCosto: true }).catch(() => null)
  await avisar(admin, await equipoInstagram(admin), {
    titulo: `No salió en ${NOMBRE_RED[red]}: ${c.titulo}`.slice(0, 200),
    mensaje: `${NOMBRE_RED[red]} no lo tomó: ${msg}`,
    prioridad: 'MEDIA',
    payload: { contenido_id: c.id, red, url: `${APP_URL}/contenidos` },
  })
  return { contenido_id: c.id, red, estado: 'error', error: msg }
}

/** Toma la fila (contenido, red): true si la tomó esta corrida. Con `reintentar`, también una con error o pendiente. */
async function tomar(admin: Admin, contenidoId: string, red: Red, reintentar: boolean): Promise<boolean> {
  const ahora = new Date().toISOString()
  const { data, error } = await admin.from('contenido_redes')
    .upsert({ contenido_id: contenidoId, red, estado: 'procesando', tomado_at: ahora }, { onConflict: 'contenido_id,red', ignoreDuplicates: true })
    .select('id')
  if (error) throw error
  if ((data ?? []).length) return true
  if (!reintentar) return false
  const { data: d2, error: e2 } = await admin.from('contenido_redes')
    .update({ estado: 'procesando', tomado_at: ahora, error: null, intentos: 0, updated_at: ahora })
    .eq('contenido_id', contenidoId).eq('red', red).in('estado', ['error', 'pendiente', 'omitido'])
    .select('id')
  if (e2) throw e2
  return (d2 ?? []).length > 0
}

async function publicarTomado(admin: Admin, supabaseUrl: string, ctx: Contexto, c: ContenidoRow, publicarEl?: string): Promise<ResultadoRed> {
  try {
    return await guardarResultado(admin, c.id, ctx.red, await publicarEn(admin, supabaseUrl, ctx, c, publicarEl))
  } catch (e) {
    return await guardarError(admin, c, ctx.red, texto(e, ctx.red))
  }
}

interface FilaProceso {
  contenido_id: string
  proceso_id: string
  intentos: number
  programado_para: string | null
  contenidos: { titulo: string; cuerpo: string | null; hashtags: string | null } | null
}

async function terminarPendientes(admin: Admin, ctx: Contexto, hasta: number): Promise<ResultadoRed[]> {
  const { data, error } = await admin.from('contenido_redes')
    .select('contenido_id, proceso_id, intentos, programado_para, contenidos(titulo, cuerpo, hashtags)')
    .eq('red', ctx.red).eq('estado', 'procesando').not('proceso_id', 'is', null).limit(10)
  if (error) throw error
  const out: ResultadoRed[] = []
  for (const f of (data ?? []) as unknown as FilaProceso[]) {
    if (Date.now() > hasta) break
    const c = { id: f.contenido_id, titulo: f.contenidos?.titulo ?? 'Contenido' }
    try {
      const r = await terminarEn(ctx, f.proceso_id, f)
      if (r === 'diferido') { out.push({ contenido_id: c.id, red: ctx.red, estado: 'procesando' }); continue }
      if (r === 'sin_cupo') {
        // De la cola de Shorts: vuelve a la cola, sale en el próximo turno de la madrugada.
        if (f.programado_para) {
          await guardar(admin, c.id, ctx.red, { estado: 'pendiente', proceso_id: null, tomado_at: null })
          out.push({ contenido_id: c.id, red: ctx.red, estado: 'pendiente' })
          continue
        }
        if (turnoYoutube(new Date()).abierto) throw new UploadPostError('YouTube no tiene cupo hoy en Upload-Post. Reintentalo mañana a la mañana.')
        // Sin la fila, el próximo turno de la madrugada lo manda de nuevo (si salió en las últimas 48 horas).
        await admin.from('contenido_redes').delete().eq('contenido_id', c.id).eq('red', ctx.red).eq('estado', 'procesando')
        out.push({ contenido_id: c.id, red: ctx.red, estado: 'pendiente' })
        continue
      }
      if (r) { out.push(await guardarResultado(admin, c.id, ctx.red, r)); continue }
      if (f.intentos + 1 >= MAX_INTENTOS_VIDEO) {
        out.push(await guardarError(admin, c, ctx.red, `${NOMBRE_RED[ctx.red]} no terminó de procesar el video en 4 horas.`))
        continue
      }
      await guardar(admin, c.id, ctx.red, { intentos: f.intentos + 1 })
      out.push({ contenido_id: c.id, red: ctx.red, estado: 'procesando' })
    } catch (e) {
      out.push(await guardarError(admin, c, ctx.red, texto(e, ctx.red)))
    }
  }
  return out
}

/**
 * Cola de Shorts (25/12/2026): filas 'pendiente' de YouTube con programado_para. Sale una por día aunque haya
 * atrasadas; la carga el turno de la madrugada y YouTube la publica a las 19:00.
 */
async function siguienteDeLaCola(admin: Admin): Promise<ContenidoRow | null> {
  const hoy = ahoraEnArgentina(new Date()).fecha
  const { count, error: e1 } = await admin.from('contenido_redes').select('id', { count: 'exact', head: true })
    .eq('red', 'youtube').not('programado_para', 'is', null).in('estado', ['procesando', 'publicado', 'error'])
    .gte('tomado_at', `${hoy}T00:00:00-03:00`)
  if (e1) throw e1
  if (count) return null
  const { data, error } = await admin.from('contenido_redes').select('contenido_id')
    .eq('red', 'youtube').eq('estado', 'pendiente').lte('programado_para', hoy)
    .order('programado_para', { ascending: true }).limit(1).maybeSingle()
  if (error) throw error
  if (!data) return null
  const { data: c, error: e2 } = await admin.from('contenidos').select(COLUMNAS_CONTENIDO)
    .eq('id', (data as { contenido_id: string }).contenido_id).is('deleted_at', null).maybeSingle()
  if (e2) throw e2
  return c as unknown as ContenidoRow | null
}

/** Lo que corre instagram-programados: termina videos y publica lo nuevo de Instagram en las redes activas. */
export async function publicarOtrasRedes(admin: Admin, supabaseUrl: string, hasta: number, activas = redesActivas()): Promise<ResultadoRed[]> {
  const out: ResultadoRed[] = []
  for (const red of REDES) {
    const ctx = await contexto(admin, red)
    if (!ctx) continue
    // Lo que ya está en proceso se termina aunque la red se haya apagado.
    out.push(...await terminarPendientes(admin, ctx, hasta))
    if (!activas.has(red)) continue
    // YouTube: solo a la madrugada, cuando hay cupo, y sale a las 19:00 (turnoYoutube).
    const turno = red === 'youtube' ? turnoYoutube(new Date()) : null
    if (turno && !turno.abierto) continue
    if (turno && Date.now() < hasta) {
      const deLaCola = await siguienteDeLaCola(admin)
      if (deLaCola && await tomar(admin, deLaCola.id, red, true)) {
        out.push(await publicarTomado(admin, supabaseUrl, ctx, deLaCola, turno.publicarEl))
      }
    }

    // Solo lo publicado en Instagram. Los posts de LinkedIn no van a la página del estudio (22/12/2026, Marco pidió
    // separar los públicos: LinkedIn es su perfil personal); a mano, con el botón, se puede.
    const q = admin.from('contenidos').select(`${COLUMNAS_CONTENIDO}, redes_omitidas`).not('instagram_media_id', 'is', null)
    const { data, error } = await q
      .gte('publicado_at', new Date(desdeDe(ctx)).toISOString())
      .is('deleted_at', null)
      .order('publicado_at', { ascending: true })
      .limit(20)
    if (error) throw error
    const cands = ((data ?? []) as unknown as (ContenidoRow & { redes_omitidas: string[] | null })[])
      .filter((c) => !(c.redes_omitidas ?? []).includes(red) && aceptaFormato(red, c))
    if (!cands.length) continue
    const { data: ya, error: yErr } = await admin.from('contenido_redes')
      .select('contenido_id').eq('red', red).in('contenido_id', cands.map((c) => c.id))
    if (yErr) throw yErr
    const hechos = new Set(((ya ?? []) as { contenido_id: string }[]).map((f) => f.contenido_id))
    let n = 0
    for (const c of cands) {
      if (hechos.has(c.id) || n >= MAX_POR_CORRIDA || Date.now() > hasta) continue
      if (!(await tomar(admin, c.id, red, false))) continue
      n++
      out.push(await publicarTomado(admin, supabaseUrl, ctx, c, turno?.publicarEl))
    }
  }
  return out
}

/** El botón: publica (o reintenta, o vuelve a mandar por Telegram) un contenido en una red ahora. */
export async function publicarUnoEnRed(admin: Admin, supabaseUrl: string, contenidoId: string, red: Red): Promise<ResultadoRed> {
  const ctx = await contexto(admin, red)
  if (!ctx) {
    const que = red === 'youtube' ? 'Falta conectar Upload-Post (UPLOAD_POST_API_KEY y UPLOAD_POST_USER).'
      : red === 'tiktok' ? 'Falta conectar TikTok en Upload-Post (o el bot de Telegram para mandarlo a mano).' : 'Facebook no está conectado. Conectalo desde Contenidos › Resultados.'
    return { contenido_id: contenidoId, red, estado: 'error', error: que }
  }
  const { data, error } = await admin.from('contenidos').select(COLUMNAS_CONTENIDO).eq('id', contenidoId).maybeSingle()
  if (error) throw error
  const c = data as unknown as ContenidoRow | null
  if (!c) return { contenido_id: contenidoId, red, estado: 'error', error: 'No encontré el contenido.' }
  if (!aceptaFormato(red, c)) {
    return { contenido_id: contenidoId, red, estado: 'error', error: `${NOMBRE_RED[red]} recibe solo videos (reels y video largo).` }
  }
  if (!(await tomar(admin, c.id, red, true))) return { contenido_id: contenidoId, red, estado: 'ocupado' }
  return await publicarTomado(admin, supabaseUrl, ctx, c)
}
