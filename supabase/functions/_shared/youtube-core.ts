// Título, descripción y etiquetas de un Short de YouTube (07/12/2026, Marco: «¿qué hago para tener más views?»).
// En YouTube la gente busca: el título va con la pregunta tal como se escribe en el buscador («despido sin causa
// cuánto me corresponde»), la descripción con dos o tres oraciones y las palabras clave, y #Shorts. El texto de
// Instagram queda para Instagram. Sin Deno: lo testea vitest (frontend/src/test/youtube-core.test.ts).

export const YOUTUBE_SYSTEM = `Escribís el título y la descripción de un Short de YouTube del Estudio Jurídico Marco Rossi (Tucumán, Argentina).
En YouTube la gente busca con preguntas y palabras simples. Tu trabajo es que este video aparezca en esas búsquedas.

Devolvé SOLO un JSON: { "titulo": "...", "descripcion": "...", "busquedas": ["...", "..."], "etiquetas": ["...", "..."] }
- titulo: de 35 a 80 caracteres. La pregunta o el problema tal como lo escribiría una persona en el buscador, en castellano argentino («Me despidieron sin causa: ¿cuánto me corresponde?»). Con las palabras clave al principio. Sin emojis, sin mayúsculas de más, sin «#Shorts» (se agrega solo), sin nombrar al estudio.
- descripcion: 2 o 3 oraciones (hasta 400 caracteres) que responden la búsqueda con lo que dice el video. Solo lo que dice el texto que te paso: no agregues plazos, montos, artículos ni requisitos.
- busquedas: de 3 a 5 frases cortas que la gente escribiría para encontrar este video (en minúscula, sin signos).
- etiquetas: de 3 a 6 palabras o frases cortas del tema (derecho laboral, despido, indemnización…), sin #.`

export interface TextoYoutube {
  titulo: string
  descripcion: string
  tags: string[]
}

const SITIO = 'marcorossi.com.ar'
const CTA = `Primera consulta virtual sin cargo, con un diagnóstico de tu caso: ${SITIO}`
const SIN_EMOJIS = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu

const limpiar = (t: string) => t.replace(SIN_EMOJIS, '').replace(/\s+/g, ' ').trim()

/** Hashtags (sin #) de un texto de hashtags de Instagram. */
export function hashtagsDe(texto: string | null | undefined): string[] {
  return [...new Set((texto ?? '').match(/#[\p{L}\p{N}_]+/gu)?.map((h) => h.slice(1)) ?? [])]
}

/** Título final: hasta 100 caracteres (el tope de YouTube) con « #Shorts» al final. */
export function tituloShort(titulo: string): string {
  const base = limpiar(titulo).replace(/\s*#shorts\b/gi, '').replace(/[.\s]+$/, '')
  const max = 100 - ' #Shorts'.length
  const corto = base.length <= max ? base : `${base.slice(0, max - 1).replace(/\s+\S*$/, '')}…`
  return `${corto} #Shorts`
}

/** Descripción: la respuesta, la invitación a la consulta, lo que se busca y los hashtags (#Shorts primero). */
export function descripcionShort(o: { descripcion: string; busquedas?: string[]; hashtags: string[] }): string {
  const tags = ['Shorts', ...o.hashtags.filter((h) => h.toLowerCase() !== 'shorts')].slice(0, 4)
  const busquedas = (o.busquedas ?? []).map(limpiar).filter(Boolean).slice(0, 5)
  return [
    limpiar(o.descripcion),
    CTA,
    busquedas.length ? `Si buscabas: ${busquedas.join(' · ')}` : '',
    tags.map((t) => `#${t}`).join(' '),
  ].filter(Boolean).join('\n\n').slice(0, 4900)
}

/** Lo que devuelve la IA, validado. null si no sirve (se usa el texto de siempre). */
export function leerTextoYoutube(crudo: string, hashtags: string[]): TextoYoutube | null {
  let j: { titulo?: unknown; descripcion?: unknown; busquedas?: unknown; etiquetas?: unknown }
  try {
    j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch {
    return null
  }
  const titulo = typeof j.titulo === 'string' ? limpiar(j.titulo) : ''
  const descripcion = typeof j.descripcion === 'string' ? limpiar(j.descripcion) : ''
  if (titulo.length < 15 || titulo.length > 110 || descripcion.length < 30) return null
  const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(limpiar).filter(Boolean) : [])
  const etiquetas = lista(j.etiquetas).map((e) => e.replace(/^#/, '')).filter((e) => e.length <= 40)
  return {
    titulo: tituloShort(titulo),
    descripcion: descripcionShort({ descripcion: descripcion.slice(0, 500), busquedas: lista(j.busquedas), hashtags }),
    tags: [...new Set(['shorts', ...etiquetas, ...hashtags])].slice(0, 10),
  }
}

/** Sin IA: el título de la pieza con #Shorts y el texto de Instagram como descripción. */
export function textoYoutubeBasico(o: { titulo: string; cuerpo: string | null; hashtags: string | null }): TextoYoutube {
  const hashtags = hashtagsDe(o.hashtags)
  const cuerpo = limpiar((o.cuerpo ?? '').replace(/#[\p{L}\p{N}_]+/gu, '')).slice(0, 1500)
  return {
    titulo: tituloShort(o.titulo),
    descripcion: descripcionShort({ descripcion: cuerpo, hashtags }),
    tags: [...new Set(['shorts', ...hashtags])].slice(0, 10),
  }
}
