// Búsqueda de videos de stock para historias y reels (Pixabay; Pexels se suma cuando vuelva a dar claves).
//
// Reglas de Pixabay (https://pixabay.com/api/docs/): cada búsqueda se guarda 24 h y no se repite en ese
// lapso (tabla stock_busquedas), 100 consultas por minuto, y mostrar de dónde salen los videos cuando se
// listan resultados (cada candidato trae `autor` y `pagina`).
//
// No hay filtro de orientación: casi todo viene horizontal. Se ordenan primero los verticales y después
// los de mayor resolución, porque la fábrica recorta el centro a 9:16 (de un 4K queda nítido).

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

export interface VideoStock {
  proveedor: 'pixabay'
  id: string
  url: string           // mp4 directo (el de mejor resolución disponible)
  ancho: number
  alto: number
  duracion: number      // segundos
  miniatura: string
  etiquetas: string
  autor: string
  pagina: string        // página del video en Pixabay (atribución)
}

const CACHE_HORAS = 24

function claveCache(q: string, idioma: string, minDuracion: number) {
  return `${q.trim().toLowerCase().replace(/\s+/g, ' ')}|${idioma}|${minDuracion}`
}

interface HitPixabay {
  id: number
  pageURL: string
  tags: string
  duration: number
  user: string
  videos: Record<'large' | 'medium' | 'small' | 'tiny', { url: string; width: number; height: number; size: number; thumbnail: string }>
}

/** Busca videos en Pixabay (o los toma de la caché de 24 h). Devuelve hasta `cantidad` candidatos. */
export async function buscarVideosStock(
  admin: SupabaseClient,
  q: string,
  opciones: { idioma?: 'es' | 'en'; minDuracion?: number; cantidad?: number } = {},
): Promise<VideoStock[]> {
  const idioma = opciones.idioma ?? 'es'
  const minDuracion = opciones.minDuracion ?? 8
  const cantidad = Math.min(Math.max(opciones.cantidad ?? 8, 1), 30)
  const clave = claveCache(q, idioma, minDuracion)

  const desde = new Date(Date.now() - CACHE_HORAS * 3600_000).toISOString()
  const { data: cache } = await admin.from('stock_busquedas').select('resultado')
    .eq('proveedor', 'pixabay').eq('clave', clave).gte('created_at', desde)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (cache) return ((cache as { resultado: VideoStock[] }).resultado).slice(0, cantidad)

  const key = Deno.env.get('PIXABAY_API_KEY')
  if (!key) throw new Error('Falta PIXABAY_API_KEY')
  const params = new URLSearchParams({
    key, q: q.slice(0, 100), lang: idioma, video_type: 'film', safesearch: 'true', per_page: '50',
  })
  const res = await fetch(`https://pixabay.com/api/videos/?${params}`)
  if (res.status === 429) throw new Error('Pixabay: límite de consultas por minuto. Probá de nuevo en un minuto.')
  if (!res.ok) throw new Error(`Pixabay respondió ${res.status}`)
  const json = await res.json() as { hits?: HitPixabay[] }

  const candidatos: VideoStock[] = (json.hits ?? [])
    .filter((h) => h.duration >= minDuracion)
    .map((h) => {
      // El de mejor resolución que tenga URL (large puede venir vacío)
      const v = [h.videos.large, h.videos.medium, h.videos.small].find((x) => x?.url) ?? h.videos.tiny
      return {
        proveedor: 'pixabay' as const,
        id: String(h.id),
        url: v.url,
        ancho: v.width,
        alto: v.height,
        duracion: h.duration,
        miniatura: v.thumbnail,
        etiquetas: h.tags,
        autor: h.user,
        pagina: h.pageURL,
      }
    })
    .filter((c) => !!c.url && c.alto >= 1080)
    .sort((a, b) => {
      const va = a.alto > a.ancho ? 1 : 0
      const vb = b.alto > b.ancho ? 1 : 0
      if (va !== vb) return vb - va                      // verticales primero
      return Math.min(b.alto, b.ancho) - Math.min(a.alto, a.ancho)  // después, más resolución
    })

  await admin.from('stock_busquedas').insert({ proveedor: 'pixabay', clave, resultado: candidatos })
  return candidatos.slice(0, cantidad)
}
