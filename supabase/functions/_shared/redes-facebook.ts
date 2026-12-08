// Página de Facebook del estudio: publicar lo mismo que sale en Instagram y leer sus números.
//
// La conexión sale del mismo inicio de sesión de Meta que Instagram (Unified Login, configuración con permisos de
// páginas): el callback lee las páginas asignadas con /me/accounts y guarda el token de la página en
// social_connections (provider 'facebook', account_id = id de la página). Con un token de usuario del sistema que no
// vence, el de la página tampoco vence.
// Sin App Review (la configuración con páginas pide acceso avanzado a public_profile), la página se conecta con un token
// de usuario del sistema del portfolio: instagram-token-refresh { conectar_facebook: true } (docs/redes/prompt-facebook.md).
//
// Formatos (según contenidos.instagram_formato, con elegirMedia de instagram.ts):
//   publicación  POST /{page}/photos {url, message}
//   carrusel     cada foto con published=false y después POST /{page}/feed {message, attached_media}
//   historia     foto: /photos published=false + /photo_stories; video: /video_stories start → subida → finish
//   reel         /video_reels start → subida de los bytes a rupload.facebook.com → finish (PUBLISHED)
// Los videos se suben en bytes (no con file_url): el Storage de Supabase no sirve robots.txt para el rastreador de Meta.
// Docs: developers.facebook.com/docs/video-api/guides/reels-publishing y /docs/page-stories-api (v27.0).

import { armarCaption, elegirMedia, IG_GRAPH, IG_GRAPH_VERSION, IgError, igGraph, type ContenidoInstagram } from './instagram.ts'

export interface PaginaFacebook {
  id: string
  nombre: string | null
  token: string
  igId: string | null
}

export type ResultadoFacebook =
  | { estado: 'publicado'; externoId: string; url: string | null }
  | { estado: 'procesando'; videoId: string; tipo: 'reel' | 'historia' }

/** Llama a Graph y deja el error en castellano con "Facebook" en vez de "Instagram". */
export async function fb<T>(
  path: string, token: string, accion: string,
  opciones: Parameters<typeof igGraph>[3] = {},
): Promise<T> {
  try {
    return await igGraph<T>(path, token, accion, opciones)
  } catch (e) {
    if (e instanceof IgError) {
      const msg = e.code === 190
        ? 'La conexión con la página de Facebook venció o se revocó. Reconectá Instagram y Facebook en MR System.'
        : e.message.replace(/^Instagram rechazó/, 'Facebook rechazó')
      throw new IgError(msg, e.code, e.subcode)
    }
    throw e
  }
}

/** Páginas que el portfolio compartió con la app al conectarse, con su token. */
export async function paginasAsignadas(token: string): Promise<PaginaFacebook[]> {
  const r = await fb<{ data?: { id?: string | number; name?: string; access_token?: string; instagram_business_account?: { id?: string } }[] }>(
    'me/accounts', token, 'la lectura de la página', { query: { fields: 'id,name,access_token,instagram_business_account{id}', limit: '25' } },
  )
  return (r.data ?? [])
    .filter((p) => p.id !== undefined && !!p.access_token)
    .map((p) => ({ id: String(p.id), nombre: p.name ?? null, token: p.access_token!, igId: p.instagram_business_account?.id ?? null }))
}

/** De varias páginas, la vinculada a la cuenta de Instagram; si no, la primera. */
export function elegirPagina(paginas: PaginaFacebook[], igId: string | null): PaginaFacebook | null {
  return paginas.find((p) => igId && p.igId === igId) ?? paginas[0] ?? null
}

export interface OpcionesFacebook {
  /** Link firmado que Meta pueda descargar (fotos). */
  resolverUrl: (url: string) => Promise<string>
  /** Bytes del video (para subirlo a rupload). */
  bajar: (url: string) => Promise<Uint8Array>
}

async function subirFoto(pageId: string, token: string, url: string, publicada: boolean, mensaje?: string) {
  const form: Record<string, string> = { url, published: publicada ? 'true' : 'false' }
  if (mensaje) form.message = mensaje
  return await fb<{ id: string; post_id?: string }>(`${pageId}/photos`, token, 'la foto', { form })
}

async function subirVideo(
  pageId: string, token: string, tipo: 'reel' | 'historia', bytes: Uint8Array,
): Promise<string> {
  const ruta = tipo === 'reel' ? 'video_reels' : 'video_stories'
  const inicio = await fb<{ video_id?: string; upload_url?: string }>(`${pageId}/${ruta}`, token, 'el inicio de la subida del video', {
    form: { upload_phase: 'start' },
  })
  if (!inicio.video_id) throw new IgError('Facebook no devolvió el id del video.')
  const destino = inicio.upload_url ?? `https://rupload.facebook.com/video-upload/${IG_GRAPH_VERSION}/${inicio.video_id}`
  const res = await fetch(destino, {
    method: 'POST',
    headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(bytes.length) },
    body: bytes,
  })
  const j = await res.json().catch(() => ({})) as { success?: boolean; debug_info?: { message?: string }; error?: { message?: string } }
  if (!res.ok || !j.success) {
    throw new IgError(`Facebook no recibió el video: ${(j.error?.message ?? j.debug_info?.message ?? `HTTP ${res.status}`).slice(0, 200)}`)
  }
  return inicio.video_id
}

/** Cierra la subida de un video ya subido: lo publica como reel o historia. */
export async function terminarVideo(
  pageId: string, token: string, videoId: string, tipo: 'reel' | 'historia', descripcion: string,
): Promise<ResultadoFacebook> {
  if (tipo === 'reel') {
    const form: Record<string, string> = { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED' }
    if (descripcion) form.description = descripcion
    await fb(`${pageId}/video_reels`, token, 'la publicación del reel', { form })
    return { estado: 'publicado', externoId: videoId, url: `https://www.facebook.com/reel/${videoId}` }
  }
  const r = await fb<{ post_id?: string }>(`${pageId}/video_stories`, token, 'la publicación de la historia', {
    form: { upload_phase: 'finish', video_id: videoId },
  })
  return { estado: 'publicado', externoId: r.post_id ?? videoId, url: null }
}

/** Errores de "todavía se está procesando" al cerrar un video: se reintenta en la corrida siguiente. */
export function esVideoSinTerminar(e: unknown): boolean {
  const m = e instanceof Error ? e.message.toLowerCase() : ''
  return m.includes('processing') || m.includes('procesando') || m.includes('not ready') || m.includes('still being')
}

/** Publica el contenido en la página. Reels e historias en video pueden quedar 'procesando'. */
export async function publicarEnFacebook(
  pageId: string, token: string, c: ContenidoInstagram & { categoria?: string | null }, op: OpcionesFacebook,
): Promise<ResultadoFacebook> {
  // Los posts de LinkedIn (07/12/2026, Marco: «que se suban todas las cosas»): texto en el muro, con sus imágenes.
  if (c.categoria === 'linkedin') return await publicarTextoEnFacebook(pageId, token, c, op)
  const media = elegirMedia(c)
  const texto = c.instagram_formato === 'historia' ? '' : armarCaption(c.cuerpo, c.hashtags)

  if (media.tipo === 'IMAGE') {
    const r = await subirFoto(pageId, token, await op.resolverUrl(media.url), true, texto || undefined)
    const id = r.post_id ?? r.id
    return { estado: 'publicado', externoId: id, url: `https://www.facebook.com/${id}` }
  }
  if (media.tipo === 'CAROUSEL') {
    const fotos: string[] = []
    for (const u of media.urls ?? [media.url]) fotos.push((await subirFoto(pageId, token, await op.resolverUrl(u), false)).id)
    const r = await fb<{ id: string }>(`${pageId}/feed`, token, 'la publicación de las fotos', {
      json: { message: texto, attached_media: fotos.map((id) => ({ media_fbid: id })) },
    })
    return { estado: 'publicado', externoId: r.id, url: `https://www.facebook.com/${r.id}` }
  }
  if (media.tipo === 'STORIES' && !media.esVideo) {
    const foto = await subirFoto(pageId, token, await op.resolverUrl(media.url), false)
    const r = await fb<{ post_id?: string }>(`${pageId}/photo_stories`, token, 'la historia', { form: { photo_id: foto.id } })
    return { estado: 'publicado', externoId: r.post_id ?? foto.id, url: null }
  }
  // Reel o historia en video.
  const tipo = media.tipo === 'REELS' ? 'reel' : 'historia'
  const videoId = await subirVideo(pageId, token, tipo, await op.bajar(await op.resolverUrl(media.url)))
  try {
    return await terminarVideo(pageId, token, videoId, tipo, texto)
  } catch (e) {
    if (esVideoSinTerminar(e)) return { estado: 'procesando', videoId, tipo }
    throw e
  }
}

/** Un post de texto (LinkedIn) en la página: solo texto, con una foto o con varias. */
async function publicarTextoEnFacebook(
  pageId: string, token: string, c: ContenidoInstagram, op: OpcionesFacebook,
): Promise<ResultadoFacebook> {
  const texto = armarCaption(c.cuerpo, c.hashtags)
  if (!texto.trim()) throw new IgError('El post no tiene texto.')
  const urls = (c.imagenes?.length ? c.imagenes : c.imagen_url ? [c.imagen_url] : [])
    .filter((u): u is string => typeof u === 'string' && u.startsWith('https://')).slice(0, 10)
  if (urls.length === 1) {
    const r = await subirFoto(pageId, token, await op.resolverUrl(urls[0]), true, texto)
    const id = r.post_id ?? r.id
    return { estado: 'publicado', externoId: id, url: `https://www.facebook.com/${id}` }
  }
  const fotos: string[] = []
  for (const u of urls) fotos.push((await subirFoto(pageId, token, await op.resolverUrl(u), false)).id)
  const r = await fb<{ id: string }>(`${pageId}/feed`, token, 'la publicación', {
    json: fotos.length ? { message: texto, attached_media: fotos.map((id) => ({ media_fbid: id })) } : { message: texto },
  })
  return { estado: 'publicado', externoId: r.id, url: `https://www.facebook.com/${r.id}` }
}

// ── Métricas ────────────────────────────────────────────────────────────────

export interface NumerosPublicacion {
  vistas?: number | null
  alcance?: number | null
  me_gusta?: number | null
  comentarios?: number | null
  compartidos?: number | null
  guardados?: number | null
  interacciones?: number | null
  datos?: Record<string, unknown>
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** Valores de /insights ({data:[{name, values:[{value}]}|{total_value:{value}}]}) por nombre. */
export function leerInsights(r: { data?: { name?: string; values?: { value?: unknown }[]; total_value?: { value?: unknown } }[] }): Record<string, number> {
  const out: Record<string, number> = {}
  for (const m of r.data ?? []) {
    const v = num(m.total_value?.value) ?? num(m.values?.[m.values.length - 1]?.value)
    if (m.name && v !== null) out[m.name] = v
  }
  return out
}

/** Seguidores de la página. */
export async function seguidoresFacebook(pageId: string, token: string): Promise<{ seguidores: number | null; nombre: string | null }> {
  const r = await fb<{ followers_count?: number; fan_count?: number; name?: string }>(pageId, token, 'los seguidores', {
    query: { fields: 'followers_count,fan_count,name' },
  })
  return { seguidores: num(r.followers_count) ?? num(r.fan_count), nombre: r.name ?? null }
}

export { IG_GRAPH }
