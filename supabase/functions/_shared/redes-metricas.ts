// Métricas de las redes: cada publicación de los últimos 60 días de la cuenta (redes_publicaciones, también lo que se
// sube desde el celular), una foto por día de sus números (redes_metricas) y los seguidores (redes_seguidores).
// La corre el control diario de redes (instagram-token-refresh con { "metricas": true }, cron redes-metricas).
//
// Instagram: me gusta y comentarios salen con instagram_basic en la misma lista de publicaciones; vistas, alcance,
// guardados y compartidos piden instagram_manage_insights (la configuración nueva de Meta). Las historias solo dan
// números mientras están (24 h).
// Facebook: me gusta, comentarios y compartidos con pages_read_engagement; vistas y alcance con read_insights.
// Si la primera consulta de métricas avanzadas falla por permisos, no se insiste con las demás.

import type { Admin } from './instagram-contenidos.ts'
import { ahoraEnArgentina, igGraph } from './instagram.ts'
import { fb, leerInsights, seguidoresFacebook } from './redes-facebook.ts'
import { conexionRed, TOKEN_UPLOAD_POST } from './redes-contenidos.ts'
import { cuentaTiktok, numerosYoutube, suscriptoresYoutube, uploadPostConfig } from './redes-uploadpost.ts'

const DIAS = 60
const MAX_PUBLICACIONES = 120
const LOTE = 5

export interface Numeros {
  vistas?: number | null
  alcance?: number | null
  me_gusta?: number | null
  comentarios?: number | null
  compartidos?: number | null
  guardados?: number | null
  interacciones?: number | null
  datos?: Record<string, unknown>
}

interface Publicacion {
  red: 'instagram' | 'facebook' | 'youtube' | 'tiktok'
  externo_id: string
  contenido_id: string | null
  tipo: string
  url: string | null
  texto: string | null
  miniatura: string | null
  publicado_at: string | null
  numeros: Numeros
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function esFaltaDePermiso(e: unknown): boolean {
  const m = e instanceof Error ? e.message : String(e)
  return /permission|permiso|\(#10\)|\(#200\)|does not exist, cannot be loaded due to missing permissions/i.test(m)
}

async function enLotes<T>(items: T[], f: (x: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += LOTE) await Promise.all(items.slice(i, i + LOTE).map(f))
}

/** Métricas avanzadas para una lista; corta si la primera falla por permisos. */
async function conInsights<T>(items: T[], pedir: (x: T) => Promise<void>): Promise<boolean> {
  if (!items.length) return true
  try {
    await pedir(items[0])
  } catch (e) {
    if (esFaltaDePermiso(e)) return false
  }
  await enLotes(items.slice(1), async (x) => { try { await pedir(x) } catch { /* se guarda lo básico */ } })
  return true
}

function tipoInstagram(m: { media_product_type?: string; media_type?: string }): string {
  if (m.media_product_type === 'STORY') return 'historia'
  if (m.media_product_type === 'REELS') return 'reel'
  if (m.media_type === 'CAROUSEL_ALBUM') return 'carrusel'
  if (m.media_type === 'VIDEO') return 'video'
  return 'publicacion'
}

interface MediaIg {
  id: string; caption?: string; media_product_type?: string; media_type?: string; permalink?: string; timestamp?: string
  thumbnail_url?: string; media_url?: string; like_count?: number; comments_count?: number
}

async function publicacionesInstagram(igId: string, token: string, desde: number): Promise<MediaIg[]> {
  const campos = 'id,caption,media_product_type,media_type,permalink,timestamp,thumbnail_url,media_url,like_count,comments_count'
  const out: MediaIg[] = []
  let after: string | undefined
  while (out.length < MAX_PUBLICACIONES) {
    const r = await igGraph<{ data?: MediaIg[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      `${igId}/media`, token, 'la lista de publicaciones', { query: { fields: campos, limit: '50', ...(after ? { after } : {}) } },
    )
    const pagina = r.data ?? []
    out.push(...pagina.filter((m) => !m.timestamp || new Date(m.timestamp).getTime() >= desde))
    const ultima = pagina[pagina.length - 1]
    if (!r.paging?.next || !ultima?.timestamp || new Date(ultima.timestamp).getTime() < desde) break
    after = r.paging.cursors?.after
    if (!after) break
  }
  // Historias activas (24 h).
  try {
    const h = await igGraph<{ data?: MediaIg[] }>(`${igId}/stories`, token, 'las historias', {
      query: { fields: 'id,media_product_type,media_type,permalink,timestamp,thumbnail_url,media_url' },
    })
    out.push(...(h.data ?? []).map((m) => ({ ...m, media_product_type: 'STORY' })))
  } catch { /* sin historias */ }
  return out
}

interface PostFb {
  id: string; message?: string; created_time?: string; permalink_url?: string; full_picture?: string; status_type?: string
  reactions?: { summary?: { total_count?: number } }; comments?: { summary?: { total_count?: number } }; shares?: { count?: number }
}

async function publicacionesFacebook(pageId: string, token: string, desde: number): Promise<PostFb[]> {
  const r = await fb<{ data?: PostFb[] }>(`${pageId}/published_posts`, token, 'la lista de publicaciones', {
    query: {
      fields: 'id,message,created_time,permalink_url,full_picture,status_type,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares',
      limit: '50',
      since: String(Math.floor(desde / 1000)),
    },
  })
  return r.data ?? []
}

const MAX_MINIATURAS = 40

/**
 * Instagram y Facebook no dejan mostrar sus imágenes desde otra página (Cross-Origin-Resource-Policy): la miniatura se
 * copia una vez a contenidos-media/redes/<red>/<id>.jpg y queda la ruta. Hasta MAX_MINIATURAS por corrida.
 */
async function copiarMiniaturas(admin: Admin, pubs: Publicacion[]): Promise<void> {
  const externas = pubs.filter((p) => p.miniatura?.startsWith('http'))
  if (!externas.length) return
  const { data } = await admin.from('redes_publicaciones').select('red, externo_id, miniatura')
    .in('externo_id', externas.map((p) => p.externo_id))
  const ya = new Map(((data ?? []) as { red: string; externo_id: string; miniatura: string | null }[])
    .filter((r) => r.miniatura && !r.miniatura.startsWith('http'))
    .map((r) => [`${r.red}:${r.externo_id}`, r.miniatura as string]))
  const faltan: Publicacion[] = []
  for (const p of externas) {
    const copia = ya.get(`${p.red}:${p.externo_id}`)
    if (copia) p.miniatura = copia
    else faltan.push(p)
  }
  await enLotes(faltan.slice(0, MAX_MINIATURAS), async (p) => {
    try {
      const res = await fetch(p.miniatura!, { signal: AbortSignal.timeout(15_000) })
      if (!res.ok) { p.miniatura = null; return }
      const ruta = `redes/${p.red}/${p.externo_id.replace(/[^\w-]/g, '')}.jpg`
      const { error } = await admin.storage.from('contenidos-media').upload(ruta, new Uint8Array(await res.arrayBuffer()), {
        contentType: res.headers.get('content-type') ?? 'image/jpeg', upsert: true,
      })
      p.miniatura = error ? null : ruta
    } catch {
      p.miniatura = null
    }
  })
  for (const p of faltan.slice(MAX_MINIATURAS)) p.miniatura = null
}

export interface ResumenMetricas {
  fecha: string
  instagram: number
  facebook: number
  youtube: number
  tiktok: number
  seguidores: Record<string, number | null>
  /** Redes donde faltan permisos para vistas y alcance (hay que reconectar con la configuración nueva). */
  sin_insights: string[]
  errores: string[]
}

export async function recolectarMetricas(admin: Admin): Promise<ResumenMetricas> {
  const fecha = ahoraEnArgentina(new Date()).fecha
  const desde = Date.now() - DIAS * 86400_000
  const resumen: ResumenMetricas = { fecha, instagram: 0, facebook: 0, youtube: 0, tiktok: 0, seguidores: {}, sin_insights: [], errores: [] }
  const pubs: Publicacion[] = []

  // ── Instagram ──
  const { data: igc, error: igErr } = await admin.from('social_connections')
    .select('account_id, access_token').eq('provider', 'instagram').not('account_id', 'is', null)
    .order('updated_at', { ascending: false }).limit(1)
  if (igErr) throw igErr
  const ig = ((igc ?? []) as { account_id: string; access_token: string }[])[0]
  if (ig) {
    try {
      const medias = await publicacionesInstagram(ig.account_id, ig.access_token, desde)
      const { data: cs } = await admin.from('contenidos').select('id, instagram_media_id')
        .in('instagram_media_id', medias.map((m) => m.id))
      const porMedia = new Map(((cs ?? []) as { id: string; instagram_media_id: string }[]).map((c) => [c.instagram_media_id, c.id]))
      const propias: Publicacion[] = medias.map((m) => ({
        red: 'instagram', externo_id: m.id, contenido_id: porMedia.get(m.id) ?? null, tipo: tipoInstagram(m),
        url: m.permalink ?? null, texto: m.caption?.slice(0, 500) ?? null, miniatura: m.thumbnail_url ?? m.media_url ?? null,
        publicado_at: m.timestamp ?? null,
        numeros: { me_gusta: num(m.like_count), comentarios: num(m.comments_count), datos: {} },
      }))
      const ok = await conInsights(propias, async (p) => {
        const metric = p.tipo === 'historia' ? 'views,reach,shares,total_interactions,replies' : 'views,reach,saved,shares,total_interactions'
        const m = leerInsights(await igGraph<Parameters<typeof leerInsights>[0]>(`${p.externo_id}/insights`, ig.access_token, 'las métricas', { query: { metric } }))
        Object.assign(p.numeros, {
          vistas: m.views ?? null, alcance: m.reach ?? null, guardados: m.saved ?? null, compartidos: m.shares ?? null,
          interacciones: m.total_interactions ?? null,
        })
        p.numeros.datos = { ...p.numeros.datos, insights: m }
        // Retención (22/12/2026): tiempo medio de visión y cuántos se van en los primeros 3 segundos. Van en un pedido
        // aparte: Meta los marca «en desarrollo» y, si los rechaza, no se pierden los demás números.
        if (p.tipo === 'reel') {
          try {
            const r = leerInsights(await igGraph<Parameters<typeof leerInsights>[0]>(`${p.externo_id}/insights`, ig.access_token, 'la retención', {
              query: { metric: 'ig_reels_avg_watch_time,reels_skip_rate' },
            }))
            p.numeros.datos = { ...p.numeros.datos, retencion: r }
          } catch (e) { console.warn('[redes] retención:', e instanceof Error ? e.message : e) }
        }
      })
      if (!ok) resumen.sin_insights.push('instagram')
      pubs.push(...propias)
    } catch (e) {
      resumen.errores.push(`Instagram: ${e instanceof Error ? e.message : e}`)
    }
    try {
      const r = await igGraph<{ followers_count?: number; media_count?: number; username?: string }>(ig.account_id, ig.access_token, 'los seguidores', {
        query: { fields: 'followers_count,media_count,username' },
      })
      resumen.seguidores.instagram = num(r.followers_count)
      await admin.from('redes_seguidores').upsert({
        red: 'instagram', fecha, cuenta: r.username ?? null, seguidores: num(r.followers_count), publicaciones: num(r.media_count),
      }, { onConflict: 'red,fecha' })
    } catch (e) {
      resumen.errores.push(`seguidores de Instagram: ${e instanceof Error ? e.message : e}`)
    }
  }

  // ── Facebook ──
  const pagina = await conexionRed(admin, 'facebook')
  const paginaUp = pagina?.access_token === TOKEN_UPLOAD_POST ? pagina.account_id : null
  if (pagina?.account_id && !paginaUp) {
    try {
      const posts = await publicacionesFacebook(pagina.account_id, pagina.access_token, desde)
      const { data: cr } = await admin.from('contenido_redes').select('contenido_id, externo_id')
        .eq('red', 'facebook').in('externo_id', posts.map((p) => p.id))
      const porPost = new Map(((cr ?? []) as { contenido_id: string; externo_id: string }[]).map((f) => [f.externo_id, f.contenido_id]))
      const propias: Publicacion[] = posts.map((p) => ({
        red: 'facebook', externo_id: p.id, contenido_id: porPost.get(p.id) ?? null,
        tipo: p.status_type === 'added_video' ? 'video' : 'publicacion',
        url: p.permalink_url ?? null, texto: p.message?.slice(0, 500) ?? null, miniatura: p.full_picture ?? null,
        publicado_at: p.created_time ?? null,
        numeros: {
          me_gusta: num(p.reactions?.summary?.total_count), comentarios: num(p.comments?.summary?.total_count),
          compartidos: num(p.shares?.count) ?? 0, datos: {},
        },
      }))
      const ok = await conInsights(propias, async (p) => {
        const m = leerInsights(await fb<Parameters<typeof leerInsights>[0]>(`${p.externo_id}/insights`, pagina.access_token, 'las vistas', {
          query: { metric: 'post_media_view,post_impressions_unique' },
        }))
        p.numeros.vistas = m.post_media_view ?? null
        p.numeros.alcance = m.post_impressions_unique ?? null
        p.numeros.datos = { ...p.numeros.datos, insights: m }
      })
      if (!ok) resumen.sin_insights.push('facebook')
      for (const p of propias) {
        p.numeros.interacciones ??= (p.numeros.me_gusta ?? 0) + (p.numeros.comentarios ?? 0) + (p.numeros.compartidos ?? 0)
      }
      pubs.push(...propias)
    } catch (e) {
      resumen.errores.push(`Facebook: ${e instanceof Error ? e.message : e}`)
    }
    try {
      const s = await seguidoresFacebook(pagina.account_id, pagina.access_token)
      resumen.seguidores.facebook = s.seguidores
      await admin.from('redes_seguidores').upsert({ red: 'facebook', fecha, cuenta: s.nombre, seguidores: s.seguidores }, { onConflict: 'red,fecha' })
    } catch (e) {
      resumen.errores.push(`seguidores de Facebook: ${e instanceof Error ? e.message : e}`)
    }
  }

  // ── YouTube, TikTok y Facebook (por Upload-Post): solo lo que subió MR System ──
  const up = uploadPostConfig()
  for (const red of up ? (['youtube', 'tiktok', 'facebook'] as const) : []) {
    if (!up) break
    if (red === 'facebook' && !paginaUp) continue
    const { data, error } = await admin.from('contenido_redes')
      .select('contenido_id, externo_id, url, publicado_at, contenidos(titulo)')
      .eq('red', red).eq('estado', 'publicado').not('externo_id', 'is', null)
      .gte('publicado_at', new Date(desde).toISOString()).limit(100)
    if (error) throw error
    const filas = (data ?? []) as unknown as {
      contenido_id: string; externo_id: string; url: string | null; publicado_at: string | null; contenidos: { titulo: string } | null
    }[]
    await enLotes(filas, async (f) => {
      const p: Publicacion = {
        red, externo_id: f.externo_id, contenido_id: f.contenido_id, tipo: 'video', url: f.url,
        texto: f.contenidos?.titulo ?? null, miniatura: null, publicado_at: f.publicado_at, numeros: { datos: {} },
      }
      try {
        const n = await numerosYoutube(up, f.externo_id, red)
        p.numeros = { vistas: n.vistas, me_gusta: n.me_gusta, comentarios: n.comentarios, compartidos: n.compartidos, datos: { upload_post: n.datos } }
      } catch (e) {
        p.numeros.datos = { error: e instanceof Error ? e.message.slice(0, 200) : String(e) }
      }
      pubs.push(p)
    })
    try {
      if (red === 'tiktok' && !(await cuentaTiktok(up))) continue
      const s = await suscriptoresYoutube(up, red, red === 'facebook' ? paginaUp : null)
      resumen.seguidores[red] = s
      if (s != null) await admin.from('redes_seguidores').upsert({ red, fecha, cuenta: up.user, seguidores: s }, { onConflict: 'red,fecha' })
    } catch (e) {
      resumen.errores.push(`seguidores de ${red}: ${e instanceof Error ? e.message : e}`)
    }
  }

  // ── Guardar ──
  await copiarMiniaturas(admin, pubs)
  const ahora = new Date().toISOString()
  for (const p of pubs) {
    if (p.numeros.interacciones == null && (p.numeros.me_gusta != null || p.numeros.comentarios != null)) {
      p.numeros.interacciones = (p.numeros.me_gusta ?? 0) + (p.numeros.comentarios ?? 0)
    }
  }
  for (let i = 0; i < pubs.length; i += 100) {
    const lote = pubs.slice(i, i + 100)
    const { error: e1 } = await admin.from('redes_publicaciones').upsert(lote.map((p) => ({
      red: p.red, externo_id: p.externo_id, contenido_id: p.contenido_id, tipo: p.tipo, url: p.url, texto: p.texto,
      miniatura: p.miniatura, publicado_at: p.publicado_at, updated_at: ahora,
    })), { onConflict: 'red,externo_id' })
    if (e1) { resumen.errores.push(`guardar publicaciones: ${e1.message}`); continue }
    const { error: e2 } = await admin.from('redes_metricas').upsert(lote.map((p) => ({
      red: p.red, externo_id: p.externo_id, fecha,
      vistas: p.numeros.vistas ?? null, alcance: p.numeros.alcance ?? null, me_gusta: p.numeros.me_gusta ?? null,
      comentarios: p.numeros.comentarios ?? null, compartidos: p.numeros.compartidos ?? null,
      guardados: p.numeros.guardados ?? null, interacciones: p.numeros.interacciones ?? null,
      datos: p.numeros.datos ?? {}, updated_at: ahora,
    })), { onConflict: 'red,externo_id,fecha' })
    if (e2) resumen.errores.push(`guardar métricas: ${e2.message}`)
  }
  resumen.instagram = pubs.filter((p) => p.red === 'instagram').length
  resumen.facebook = pubs.filter((p) => p.red === 'facebook').length
  resumen.youtube = pubs.filter((p) => p.red === 'youtube').length
  resumen.tiktok = pubs.filter((p) => p.red === 'tiktok').length
  return resumen
}
