// Fondos de stock para las piezas de Instagram (Pixabay; Pexels se suma cuando vuelva a dar claves).
//
//   buscarVideosStock  videos para historias y reels (9:16): verticales primero, después más resolución.
//   buscarFotosStock   fotos verticales para las placas (publicación y carrusel).
//   fondoPorId         vuelve a pedir un fondo ya elegido (los links de las fotos de Pixabay vencen a las 24 h).
//   elegirFondo        el candidato que mejor combina con lo buscado y no se usó en los últimos 45 días.
//
// Reglas de Pixabay (https://pixabay.com/api/docs/): cada búsqueda se guarda 24 h y no se repite en ese lapso
// (tabla stock_busquedas), 100 consultas por minuto, no enlazar las fotos en forma permanente (la VPS las
// descarga) y mostrar de dónde salen cuando se listan resultados (cada candidato trae `autor` y `pagina`).
//
// No hay filtro de orientación en los videos: casi todo viene horizontal y la fábrica recorta el centro a 9:16
// (de un 4K queda nítido). En las fotos sí: se piden verticales.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { claveFondo, ordenarFondos, type FondoStock, type TipoFondo } from './stock-orden.ts'
import { medioPropio, mediosPropios } from './banco-propio.ts'

export { claveFondo, ordenarFondos, type FondoStock, type TipoFondo }

/** Compatibilidad: los videos de antes. */
export type VideoStock = FondoStock

const CACHE_HORAS = 24
/** No se repite un fondo usado en este lapso. */
export const DIAS_SIN_REPETIR = 45
/** Con al menos esta cantidad de medios en el banco, los fondos salen solo del banco (sin Pixabay). */
export const BANCO_LLENO = 40

function claveCache(tipo: TipoFondo, q: string, idioma: string, extra: string | number) {
  const base = `${q.trim().toLowerCase().replace(/\s+/g, ' ')}|${idioma}|${extra}`
  return tipo === 'video' ? base : `foto|${base}`
}

interface HitVideo {
  id: number
  pageURL: string
  tags: string
  duration: number
  user: string
  videos: Record<'large' | 'medium' | 'small' | 'tiny', { url: string; width: number; height: number; size: number; thumbnail: string }>
}

interface HitFoto {
  id: number
  pageURL: string
  tags: string
  user: string
  previewURL: string
  webformatURL: string
  largeImageURL: string
  imageWidth: number
  imageHeight: number
}

async function deCache(admin: SupabaseClient, clave: string): Promise<FondoStock[] | null> {
  const desde = new Date(Date.now() - CACHE_HORAS * 3600_000).toISOString()
  const { data } = await admin.from('stock_busquedas').select('resultado')
    .eq('proveedor', 'pixabay').eq('clave', clave).gte('created_at', desde)
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  return data ? (data as { resultado: FondoStock[] }).resultado : null
}

async function pedirPixabay<T>(ruta: '' | 'videos/', params: Record<string, string>): Promise<T[]> {
  const key = Deno.env.get('PIXABAY_API_KEY')
  if (!key) throw new Error('Falta PIXABAY_API_KEY')
  const res = await fetch(`https://pixabay.com/api/${ruta}?${new URLSearchParams({ key, ...params })}`)
  if (res.status === 429) throw new Error('Pixabay: límite de consultas por minuto. Probá de nuevo en un minuto.')
  if (!res.ok) throw new Error(`Pixabay respondió ${res.status}`)
  return ((await res.json()) as { hits?: T[] }).hits ?? []
}

function deVideo(h: HitVideo): FondoStock {
  // El de mejor resolución que tenga URL (large puede venir vacío)
  const v = [h.videos.large, h.videos.medium, h.videos.small].find((x) => x?.url) ?? h.videos.tiny
  return {
    proveedor: 'pixabay', tipo: 'video', id: String(h.id), url: v.url, ancho: v.width, alto: v.height,
    duracion: h.duration, miniatura: v.thumbnail, vista: v.thumbnail, etiquetas: h.tags, autor: h.user, pagina: h.pageURL,
  }
}

function deFoto(h: HitFoto): FondoStock {
  // largeImageURL: hasta 1280 px del lado mayor (lo máximo sin acceso especial a la API).
  const escala = Math.min(1, 1280 / Math.max(h.imageWidth, h.imageHeight))
  return {
    proveedor: 'pixabay', tipo: 'foto', id: String(h.id), url: h.largeImageURL,
    ancho: Math.round(h.imageWidth * escala), alto: Math.round(h.imageHeight * escala), duracion: 0,
    miniatura: h.previewURL, vista: h.webformatURL, etiquetas: h.tags, autor: h.user, pagina: h.pageURL,
  }
}

/** Busca videos en Pixabay (o los toma de la caché de 24 h). Devuelve hasta `cantidad` candidatos. */
export async function buscarVideosStock(
  admin: SupabaseClient,
  q: string,
  opciones: { idioma?: 'es' | 'en'; minDuracion?: number; cantidad?: number } = {},
): Promise<FondoStock[]> {
  const idioma = opciones.idioma ?? 'es'
  const minDuracion = opciones.minDuracion ?? 8
  const cantidad = Math.min(Math.max(opciones.cantidad ?? 8, 1), 30)
  const clave = claveCache('video', q, idioma, minDuracion)
  const cache = await deCache(admin, clave)
  if (cache) return cache.map((c) => ({ ...c, tipo: c.tipo ?? 'video' })).slice(0, cantidad)

  const hits = await pedirPixabay<HitVideo>('videos/', {
    q: q.slice(0, 100), lang: idioma, video_type: 'film', safesearch: 'true', per_page: '50',
  })
  const candidatos = hits
    .filter((h) => h.duration >= minDuracion)
    .map(deVideo)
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

/** Busca fotos verticales en Pixabay (o las toma de la caché de 24 h) para las placas 4:5. */
export async function buscarFotosStock(
  admin: SupabaseClient,
  q: string,
  opciones: { idioma?: 'es' | 'en'; cantidad?: number } = {},
): Promise<FondoStock[]> {
  const idioma = opciones.idioma ?? 'es'
  const cantidad = Math.min(Math.max(opciones.cantidad ?? 8, 1), 30)
  const clave = claveCache('foto', q, idioma, 'vertical')
  const cache = await deCache(admin, clave)
  if (cache) return cache.slice(0, cantidad)

  const hits = await pedirPixabay<HitFoto>('', {
    q: q.slice(0, 100), lang: idioma, image_type: 'photo', orientation: 'vertical', safesearch: 'true',
    per_page: '50', min_height: '1350',
  })
  const candidatos = hits.map(deFoto).filter((c) => !!c.url)
  await admin.from('stock_busquedas').insert({ proveedor: 'pixabay', clave, resultado: candidatos })
  return candidatos.slice(0, cantidad)
}

const CATEGORIAS_PIXABAY = new Set(['business', 'people', 'computer', 'education', 'buildings', 'industry', 'health', 'places', 'transportation', 'feelings'])

/** Fotos verticales para sumar al banco (banco_importar): una página de 50, sin caché, opcionalmente de una categoría. */
export async function buscarFotosParaBanco(q: string, pagina = 1, categoria?: string): Promise<FondoStock[]> {
  const hits = await pedirPixabay<HitFoto>('', {
    q: q.slice(0, 100), lang: 'en', image_type: 'photo', orientation: 'vertical', safesearch: 'true',
    per_page: '50', page: String(Math.min(Math.max(pagina, 1), 10)), min_height: '1350', order: 'popular',
    ...(categoria && CATEGORIAS_PIXABAY.has(categoria) ? { category: categoria } : {}),
  })
  return hits.map(deFoto).filter((c) => !!c.url)
}

/** Vuelve a pedir un fondo por su id (link fresco). null si Pixabay (o el banco del estudio) ya no lo tiene. */
export async function fondoPorId(admin: SupabaseClient, tipo: TipoFondo, id: string, proveedor?: string): Promise<FondoStock | null> {
  if (proveedor === 'estudio' || /^[0-9a-f-]{36}$/i.test(id)) return medioPropio(admin, id)
  if (!/^\d{1,15}$/.test(id)) return null
  const clave = `id|${tipo}|${id}`
  const cache = await deCache(admin, clave)
  if (cache?.length) return cache[0]
  const f = tipo === 'video'
    ? (await pedirPixabay<HitVideo>('videos/', { id })).map(deVideo)[0]
    : (await pedirPixabay<HitFoto>('', { id })).map(deFoto)[0]
  if (!f?.url) return null
  await admin.from('stock_busquedas').insert({ proveedor: 'pixabay', clave, resultado: [f] })
  return f
}

/** Fondos usados en piezas de los últimos `dias` días (claveFondo). */
export async function fondosUsados(admin: SupabaseClient, dias = DIAS_SIN_REPETIR): Promise<Set<string>> {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString()
  const { data } = await admin.from('contenidos').select('fondo_stock')
    .not('fondo_stock', 'is', null).gte('created_at', desde).limit(500)
  return new Set(((data ?? []) as { fondo_stock: string }[]).map((r) => r.fondo_stock))
}

/**
 * Candidatos de fondo para una pieza: videos (historia, reel) o fotos (placas), buscando en inglés y en
 * castellano, sin los usados hace poco. Si una placa no encuentra fotos, prueba con videos (la fábrica saca un
 * cuadro). Nunca tira error: sin fondo, la pieza sale con el fondo de la marca.
 */
export async function candidatosFondo(
  admin: SupabaseClient,
  p: {
    tipo: TipoFondo; busqueda: string; busquedaEn?: string; cantidad?: number; minDuracion?: number; usados?: Set<string>
    /** Solo candidatos cuyas etiquetas coinciden con la búsqueda (escenas del video largo). */
    estricto?: boolean
    /** Solo el banco del estudio, sin stock (escenas del video largo: el stock no acompaña lo que se dice). */
    soloPropios?: boolean
    /** Para un video que acepta una foto de fondo (la VPS la mueve): si faltan videos del banco, fotos del banco. */
    conFotos?: boolean
    /**
     * Fotos del banco con esta etiqueta primero (las placas y carruseles del feed prefieren los fondos del Escenario 3D,
     * `escenario-3d`, 05/12/2026: feed parejo y sin fotos de stock). Deja el último lugar para lo que coincide con el tema.
     */
    preferirEtiqueta?: string
  },
): Promise<FondoStock[]> {
  const usados = p.usados ?? await fondosUsados(admin).catch(() => new Set<string>())
  // Historias, reels, placas y carruseles con los fondos del Escenario 3D (06/12/2026, Marco: «que las historias
  // también tengan un fondo como los de Martín, así unificamos»). Todos los lugares, no uno menos; primero los que no
  // se usaron en 45 días y, si no alcanzan, los menos usados (el banco 3D es chico y crece con cada capítulo).
  if (p.preferirEtiqueta && (p.tipo === 'foto' || p.conFotos)) {
    const cantidad = p.cantidad ?? 4
    const { preferirEtiqueta, ...resto } = p
    const propias = (await mediosPropios(admin, 'foto').catch(() => [] as FondoStock[]))
      .filter((f) => f.etiquetas.split(', ').includes(preferirEtiqueta))
    const elegidas = [...propias.filter((f) => !usados.has(claveFondo(f))), ...propias.filter((f) => usados.has(claveFondo(f)))]
      .slice(0, cantidad)
    if (elegidas.length >= cantidad) return elegidas
    const vistos = new Set(elegidas.map(claveFondo))
    const otras = (await candidatosFondo(admin, { ...resto, usados, cantidad: cantidad + elegidas.length }))
      .filter((f) => !vistos.has(claveFondo(f)))
    return [...elegidas, ...otras].slice(0, cantidad)
  }
  const buscar = async (tipo: TipoFondo): Promise<FondoStock[]> => {
    // Pixabay en vivo, apagado (06/12/2026, Marco: personas que no parecen argentinas y fotos muy armadas). Solo el
    // banco del estudio; STOCK_PIXABAY=si lo vuelve a prender.
    if ((Deno.env.get('STOCK_PIXABAY') ?? '').toLowerCase() !== 'si') return []
    const pedidos: Promise<FondoStock[]>[] = []
    const q = (s?: string) => (s ?? '').trim()
    for (const [texto, idioma] of [[q(p.busquedaEn), 'en'], [q(p.busqueda), 'es']] as const) {
      if (texto.length < 2) continue
      pedidos.push((tipo === 'video'
        ? buscarVideosStock(admin, texto, { idioma, cantidad: 20, minDuracion: p.minDuracion ?? 6 })
        : buscarFotosStock(admin, texto, { idioma, cantidad: 20 })
      ).catch((e) => { console.warn(`[stock] ${tipo} «${texto}»:`, e instanceof Error ? e.message : e); return [] }))
    }
    return (await Promise.all(pedidos)).flat()
  }
  const busquedas = [p.busqueda, p.busquedaEn ?? '']
  const ordenar = (lista: FondoStock[]) => ordenarFondos(lista, busquedas, usados, { estricto: p.estricto })
  // Primero el banco del estudio, solo lo que coincide con la búsqueda (videos y, si se aceptan, fotos).
  const bancoTipo = await mediosPropios(admin, p.tipo).catch(() => [])
  const bancoFotos = p.tipo === 'video' && p.conFotos ? await mediosPropios(admin, 'foto').catch(() => []) : []
  const curados = (lista: FondoStock[]) => ordenarFondos(lista, busquedas, new Set(), { estricto: true, curados: true })
  const propios = [...curados(bancoTipo), ...curados(bancoFotos)]
  const cantidad = p.cantidad ?? 4
  if (propios.length >= cantidad || p.soloPropios) return propios.slice(0, cantidad)
  // Con el banco lleno, Pixabay no se usa (01/12/2026: traía paisajes y cosas sin relación): se completa con lo
  // menos usado del banco.
  const banco = [...bancoTipo, ...bancoFotos]
  if (banco.length >= BANCO_LLENO) {
    const vistos = new Set(propios.map(claveFondo))
    return [...propios, ...banco.filter((f) => !vistos.has(claveFondo(f)))].slice(0, cantidad)
  }
  let elegidos = ordenar(await buscar(p.tipo))
  if (!elegidos.length && p.tipo === 'foto') elegidos = ordenar(await buscar('video'))
  return [...propios, ...elegidos].slice(0, cantidad)
}
