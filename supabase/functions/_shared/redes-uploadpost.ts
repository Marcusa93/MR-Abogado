// YouTube Shorts y TikTok por Upload-Post (upload-post.com): un servicio con las apps ya auditadas, así los videos salen
// públicos (una app propia sin auditar los deja bloqueados como privados). Plan Basic desde el 22/12/2026: sin tope
// mensual; por cuenta y por día, 30 en YouTube y 15 en TikTok. TikTok no está en el plan gratis.
//
// Secretos: UPLOAD_POST_API_KEY (la carga Marco) y UPLOAD_POST_USER (el nombre del perfil en Upload-Post, no es secreto).
// Docs: https://docs.upload-post.com/api/upload-video, /api/upload-status y /api/get-analytics.
//   POST /api/upload  multipart: user, platform[]=youtube, video (archivo o URL), title, youtube_description,
//                     privacyStatus, tags[], categoryId, async_upload=true → { request_id }
//   GET  /api/uploadposts/status?request_id=…  → status pending|queued|processing|in_progress|completed|failed
//   GET  /api/uploadposts/post-analytics/{request_id}?platform=youtube → views, likes, comments
//   GET  /api/analytics/{user}?platforms=youtube → followers (suscriptores)

const API = 'https://api.upload-post.com/api'

export interface UploadPost {
  key: string
  user: string
}

/** Variables de entorno sin nombrar Deno (el módulo también lo prueba vitest desde el frontend). */
const env = (k: string) => (globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k)

export function uploadPostConfig(): UploadPost | null {
  const key = env('UPLOAD_POST_API_KEY')?.trim()
  const user = env('UPLOAD_POST_USER')?.trim()
  return key && user ? { key, user } : null
}

export class UploadPostError extends Error {}

async function llamar<T>(cfg: UploadPost, ruta: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${ruta}`, {
    ...init,
    headers: { Authorization: `Apikey ${cfg.key}`, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(60_000),
  })
  const t = await res.text()
  let j: Record<string, unknown> = {}
  try { j = t ? JSON.parse(t) : {} } catch { j = { message: t.slice(0, 200) } }
  if (!res.ok || j.success === false) {
    const msg = String(j.message ?? j.error ?? `HTTP ${res.status}`).slice(0, 300)
    throw new UploadPostError(res.status === 401 ? 'Upload-Post rechazó la clave (UPLOAD_POST_API_KEY).' : `Upload-Post: ${msg}`)
  }
  return j as T
}

export interface PedidoYoutube {
  videoUrl: string
  titulo: string
  descripcion: string
  tags: string[]
}

/** Pide la subida (asíncrona). Devuelve el request_id para seguirla. */
export async function subirAYoutube(cfg: UploadPost, p: PedidoYoutube): Promise<string> {
  const f = new FormData()
  f.append('user', cfg.user)
  f.append('platform[]', 'youtube')
  f.append('video', p.videoUrl)
  f.append('title', p.titulo.slice(0, 100))
  f.append('youtube_description', p.descripcion.slice(0, 4900))
  f.append('privacyStatus', 'public')
  f.append('categoryId', '27')
  f.append('selfDeclaredMadeForKids', 'false')
  for (const t of p.tags.slice(0, 10)) f.append('tags[]', t)
  f.append('async_upload', 'true')
  const r = await llamar<{ request_id?: string; results?: unknown }>(cfg, '/upload', { method: 'POST', body: f })
  if (!r.request_id) throw new UploadPostError('Upload-Post no devolvió el número de pedido.')
  return r.request_id
}

export interface PedidoTiktok {
  videoUrl: string
  /** El texto entero del video, con los hashtags. */
  texto: string
  /** Lo armó la fábrica (dibujos, 3D o voz generada): TikTok pide avisarlo. */
  hechoConIa: boolean
}

export function formTiktok(cfg: UploadPost, p: PedidoTiktok): FormData {
  const f = new FormData()
  f.append('user', cfg.user)
  f.append('platform[]', 'tiktok')
  f.append('video', p.videoUrl)
  f.append('title', Array.from(p.texto).slice(0, 2200).join(''))
  f.append('post_mode', 'DIRECT_POST')
  // Sin esto, si TikTok llega a su tope de cuentas activas el video queda en borradores y figura como publicado.
  f.append('disable_inbox_fallback', 'true')
  f.append('is_aigc', String(p.hechoConIa))
  f.append('async_upload', 'true')
  return f
}

/** Pide la subida a TikTok (asíncrona). Devuelve el request_id para seguirla. */
export async function subirATiktok(cfg: UploadPost, p: PedidoTiktok): Promise<string> {
  const r = await llamar<{ request_id?: string }>(cfg, '/upload', { method: 'POST', body: formTiktok(cfg, p) })
  if (!r.request_id) throw new UploadPostError('Upload-Post no devolvió el número de pedido.')
  return r.request_id
}

/** Redes que salen por Upload-Post. */
export type RedUp = 'youtube' | 'tiktok'
const NOMBRE_UP: Record<RedUp, string> = { youtube: 'YouTube', tiktok: 'TikTok' }

export type EstadoYoutube =
  | { estado: 'procesando' }
  | { estado: 'publicado'; url: string | null; videoId: string | null }
  | { estado: 'error'; error: string }

/** Busca, en cualquier nivel del objeto, el primer valor con alguna de estas claves. */
export function buscar(obj: unknown, claves: string[], tipo: 'string' | 'number'): string | number | null {
  const pila: unknown[] = [obj]
  while (pila.length) {
    const o = pila.shift()
    if (!o || typeof o !== 'object') continue
    for (const k of claves) {
      const v = (o as Record<string, unknown>)[k]
      if (typeof v === tipo && v !== '') return v as string | number
    }
    pila.push(...Object.values(o as Record<string, unknown>))
  }
  return null
}

/** La parte de una red en una respuesta (results: [{platform:'youtube'…}] o { youtube: … }); si no, toda. */
export function parteYoutube(r: unknown, red: RedUp = 'youtube'): unknown {
  const o = r as { results?: unknown; youtube?: unknown; tiktok?: unknown } | null
  if (o?.[red]) return o[red]
  const lista = Array.isArray(o?.results) ? o.results : o?.results && typeof o.results === 'object' ? Object.values(o.results) : []
  return (lista as { platform?: string }[]).find((x) => x?.platform === red) ?? r
}

export function leerEstado(r: { status?: string; message?: string; results?: unknown }, red: RedUp = 'youtube'): EstadoYoutube {
  const yt = parteYoutube(r, red) as { status?: string; success?: boolean; message?: string } | null
  const st = yt?.status ?? r.status
  if (st === 'failed' || yt?.success === false) {
    return { estado: 'error', error: `${NOMBRE_UP[red]} no lo aceptó: ${String(buscar(yt, ['message', 'error_message', 'error', 'error_code', 'reason'], 'string') ?? r.message ?? 'sin detalle').slice(0, 300)}` }
  }
  if (st === 'completed' || r.status === 'completed') {
    const url = buscar(yt, ['post_url', 'url', 'video_url'], 'string') as string | null
    const videoId = (buscar(yt, ['platform_post_id', 'video_id', 'post_id'], 'string') as string | null)
      ?? url?.match(/(?:shorts\/|v=|youtu\.be\/)([\w-]{6,})/)?.[1] ?? null
    if (red === 'tiktok') return { estado: 'publicado', url, videoId }
    return { estado: 'publicado', url: url ?? (videoId ? `https://www.youtube.com/shorts/${videoId}` : null), videoId }
  }
  return { estado: 'procesando' }
}

export async function estadoSubida(cfg: UploadPost, requestId: string, red: RedUp = 'youtube'): Promise<EstadoYoutube> {
  const r = await llamar<{ status?: string; message?: string; results?: unknown }>(
    cfg, `/uploadposts/status?request_id=${encodeURIComponent(requestId)}`,
  )
  return leerEstado(r, red)
}

export interface NumerosYoutube { vistas: number | null; me_gusta: number | null; comentarios: number | null; compartidos: number | null; datos: unknown }

export async function numerosYoutube(cfg: UploadPost, requestId: string, red: RedUp = 'youtube'): Promise<NumerosYoutube> {
  const r = await llamar<unknown>(cfg, `/uploadposts/post-analytics/${encodeURIComponent(requestId)}?platform=${red}`)
  const yt = parteYoutube(r, red)
  return {
    vistas: buscar(yt, ['views', 'view_count', 'viewCount'], 'number') as number | null,
    me_gusta: buscar(yt, ['likes', 'like_count', 'likeCount'], 'number') as number | null,
    comentarios: buscar(yt, ['comments', 'comment_count', 'commentCount'], 'number') as number | null,
    compartidos: buscar(yt, ['shares', 'share_count', 'shareCount'], 'number') as number | null,
    datos: yt,
  }
}

/** Comprueba la clave y el perfil: devuelve el canal de YouTube conectado en Upload-Post, o null si falta conectarlo. */
export async function canalYoutube(cfg: UploadPost): Promise<{ canal: string | null; plan: string | null }> {
  const r = await llamar<{ profile?: { social_accounts?: Record<string, unknown> }; plan?: string }>(
    cfg, `/uploadposts/users/${encodeURIComponent(cfg.user)}`,
  )
  const yt = r.profile?.social_accounts?.youtube as { display_name?: string; username?: string; handle?: string } | string | null | undefined
  const canal = yt && typeof yt === 'object' ? (yt.display_name ?? yt.handle ?? yt.username ?? 'YouTube') : null
  return { canal, plan: typeof r.plan === 'string' ? r.plan : null }
}

/** La cuenta de TikTok conectada en el perfil de Upload-Post, o null si falta conectarla. */
export async function cuentaTiktok(cfg: UploadPost): Promise<string | null> {
  const r = await llamar<{ profile?: { social_accounts?: Record<string, unknown> } }>(
    cfg, `/uploadposts/users/${encodeURIComponent(cfg.user)}`,
  )
  return nombreRed(r.profile?.social_accounts?.tiktok)
}

/** Nombre visible de una red conectada en social_accounts (null o "" = agregada pero sin conectar). */
function nombreRed(v: unknown): string | null {
  if (!v || typeof v !== 'object') return null
  const o = v as { display_name?: string; handle?: string; username?: string }
  return o.display_name ?? o.handle ?? o.username ?? 'conectada'
}

/** Todos los perfiles de la cuenta con sus redes conectadas y el plan (para diagnosticar un perfil mal elegido). */
export async function perfilesUploadPost(cfg: UploadPost): Promise<{ plan: string | null; perfiles: { perfil: string; redes: Record<string, string> }[] }> {
  const r = await llamar<{ plan?: string; profiles?: { username?: string; social_accounts?: Record<string, unknown> }[] }>(cfg, '/uploadposts/users')
  const perfiles = (r.profiles ?? []).map((p) => {
    const redes: Record<string, string> = {}
    for (const [red, v] of Object.entries(p.social_accounts ?? {})) {
      const n = nombreRed(v)
      if (n) redes[red] = n
    }
    return { perfil: p.username ?? '', redes }
  })
  return { plan: typeof r.plan === 'string' ? r.plan : null, perfiles }
}

export async function suscriptoresYoutube(cfg: UploadPost, red: RedUp = 'youtube'): Promise<number | null> {
  const r = await llamar<unknown>(cfg, `/analytics/${encodeURIComponent(cfg.user)}?platforms=${red}`)
  return buscar(parteYoutube(r, red), ['followers', 'subscribers', 'subscriberCount'], 'number') as number | null
}
