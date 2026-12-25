// Trae un reel de la cuenta de Instagram que no nació en el sistema (subido desde el celular) y lo deja como pieza
// publicada, para sumarlo a otras redes (25/12/2026: los reels de octubre a YouTube Shorts, uno por día).
// La pieza conserva la fecha real y omite las demás redes: lo de octubre no tiene que salir solo en Facebook ni TikTok.

import type { Admin, ConexionInstagram } from './instagram-contenidos.ts'
import { igGraph } from './instagram.ts'
import { subidaMedio, urlMedio } from './r2-deno.ts'

const BUCKET = 'contenidos-media'

export async function recuperarReel(
  admin: Admin, supabaseUrl: string, conn: ConexionInstagram, autor: string, p: { media_id: string; titulo: string },
): Promise<{ contenido_id: string; video_url: string; ya_estaba?: boolean }> {
  const { data: previa } = await admin.from('contenidos').select('id, video_url')
    .eq('instagram_media_id', p.media_id).is('deleted_at', null).maybeSingle()
  if (previa) return { contenido_id: previa.id, video_url: previa.video_url, ya_estaba: true }

  const m = await igGraph<{ caption?: string; media_url?: string; permalink?: string; timestamp?: string; media_product_type?: string }>(
    p.media_id, conn.access_token, 'el reel', { query: { fields: 'caption,media_url,permalink,timestamp,media_product_type' } },
  )
  if (m.media_product_type !== 'REELS') throw new Error('No es un reel')
  if (!m.media_url) throw new Error('Instagram no da el archivo de este reel (suele ser por la música)')
  const video = await fetch(m.media_url, { signal: AbortSignal.timeout(60_000) })
  if (!video.ok) throw new Error(`No se pudo bajar el video (${video.status})`)
  const ruta = `recuperados/${p.media_id}.mp4`
  const sube = await fetch(await subidaMedio(admin, BUCKET, ruta), {
    method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: await video.arrayBuffer(), signal: AbortSignal.timeout(60_000),
  })
  if (!sube.ok) throw new Error(`No se pudo guardar el video (${sube.status})`)
  const videoUrl = await urlMedio(supabaseUrl, BUCKET, ruta)

  const caption = m.caption ?? ''
  const { data, error } = await admin.from('contenidos').insert({
    titulo: p.titulo, categoria: 'instagram', estado: 'publicado', created_by: autor, instagram_formato: 'reel',
    cuerpo: caption.replace(/#[\p{L}\p{N}_]+/gu, '').trim(), hashtags: (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).join(' ') || null,
    video_url: videoUrl, instagram_media_id: p.media_id, publicado_url: m.permalink ?? null, publicado_at: m.timestamp ?? null,
    publicar_el: m.timestamp?.slice(0, 10) ?? null, redes_omitidas: ['facebook', 'tiktok'],
    notas_internas: 'Reel subido a mano a Instagram, recuperado para YouTube Shorts.',
  }).select('id').single()
  if (error) throw error
  return { contenido_id: data.id, video_url: videoUrl }
}
