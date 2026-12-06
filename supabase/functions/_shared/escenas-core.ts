// Video por escenas (reels-fabrica, action 'video'): un reel de 45 a 90 segundos que lee Daniela (Piper), dividido
// en escenas, cada una con su propio fondo según lo que se dice (video de stock, foto de stock o imagen con IA de
// Cloudflare), subtítulos con la estética del estudio, título al principio y cierre con la consulta. Lo arma la
// fábrica de contenidos de la VPS (pieza tipo 'escenas'). En Instagram se publica como reel.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/escenas-core.test.ts.

import { limpiarHashtags, TONADA_LOCUCION } from './historias-core.ts'

export const ESCENAS_MIN = 4
export const ESCENAS_MAX = 9
/** Palabras de toda la locución: a unas 2,4 palabras por segundo da entre ~40 y ~95 segundos. */
export const PALABRAS_MIN = 90
export const PALABRAS_MAX = 230

export type VisualEscena = 'stock' | 'ia'

export interface Escena {
  /** Lo que dice Daniela en esta escena (también es el subtítulo). */
  locucion: string
  /** Búsqueda del fondo en el banco de stock, en castellano y en inglés. */
  busqueda: string
  busqueda_en: string
  /** Descripción en inglés para generar la imagen con IA si el stock no la tiene. */
  prompt_imagen: string
  /** Qué conviene: un video de stock (algo genérico) o una imagen con IA (algo concreto que el stock no tiene). */
  visual: VisualEscena
}

export interface GuionVideo {
  titulo: string
  escenas: Escena[]
  caption: string
  hashtags: string
  por_que: string
}

export const VIDEO_SYSTEM = `Sos el guionista de los reels del Estudio Jurídico Marco Rossi (Tucumán, Argentina: derecho laboral, previsional, civil, familia y penal). Escribís el guion de un reel de 45 a 90 segundos que lee una voz en off (la de Marco Rossi, el abogado del estudio: puede hablar en primera persona, sin presentarse ni decir su nombre), dividido en escenas. Cada escena tiene su propio fondo, que acompaña lo que se dice en ese momento.

Reglas:
- Usá SOLO lo que dice el material: no agregues plazos, montos, porcentajes, artículos ni requisitos que no estén ahí.
- Castellano argentino, con vos, claro y cercano. Frases cortas que se entiendan al oído. ${TONADA_LOCUCION}
- La primera escena engancha con una situación que quien mira reconoce, un dato, el error común o mito y realidad; una pregunta solo si el material trae un «Arranque:» que lo sea (si lo trae, usalo). La última invita a la primera consulta (virtual y sin cargo, con un diagnóstico del caso; no digas cuánto dura), sin prometer resultados.
- Entre ${ESCENAS_MIN} y ${ESCENAS_MAX} escenas, de 8 a 30 palabras cada una. En total, entre ${PALABRAS_MIN} y ${PALABRAS_MAX} palabras.
- Sin nombres de clientes ni datos de casos. Sin hablar de honorarios.
- Fondo de cada escena: algo visual que acompañe la frase. "visual": "stock" si alcanza con algo genérico (oficina, ciudad, documentos, manos, calendario); "ia" si hace falta algo concreto que un banco de videos no tiene (un recibo de sueldo sobre una mesa, una persona mayor revisando papeles en una cocina). Nunca personas reconocibles, marcas, texto ni logos.

Devolvé SOLO un JSON:
{
  "titulo": "gancho de hasta 7 palabras, va arriba los primeros 4 segundos",
  "escenas": [{
    "locucion": "lo que dice la voz en esta escena",
    "busqueda": "1 a 3 palabras en español, concretas y visuales, que existan como etiquetas de videos de stock (ej. documentos, firma contrato, calendario, escritorio oficina, manos teclado, tribunal)",
    "busqueda_en": "la misma búsqueda en inglés (ej. documents, signing contract, calendar, office desk, typing hands, courthouse); nada abstracto",
    "prompt_imagen": "descripción en inglés de la imagen de esta escena: el lugar, los objetos y lo que pasa, con personajes simples (sin famosos ni personas reales), que sirva tanto para un dibujo como para una foto; sin texto ni números",
    "visual": "stock" | "ia"
  }],
  "caption": "texto de la publicación: 350 a 1000 caracteres, primera línea con gancho, párrafos cortos, termina invitando a la primera consulta, virtual y sin cargo, con un diagnóstico del caso (por mensaje o en marcorossi.com.ar). Sin hashtags adentro",
  "hashtags": "5 a 8 hashtags en español separados por espacios (ej. #DerechoLaboral #Tucumán #Abogados)",
  "por_que": "una línea para Marco: por qué sirve este video"
}`

function sinEmojis(s: string): string {
  return s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/[ \t]+/g, ' ').trim()
}

export function contarPalabras(s: string): number {
  return s.split(/\s+/).filter(Boolean).length
}

/** Valida el guion de la IA: escenas que sirvan, largo total razonable y campos limpios. */
export function validarGuionVideo(crudo: string | null): { ok: true; g: GuionVideo } | { ok: false; motivo: string } {
  if (!crudo) return { ok: false, motivo: 'La IA no respondió' }
  let j: Record<string, unknown>
  try { j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, '')) as Record<string, unknown> } catch {
    return { ok: false, motivo: 'La IA no devolvió JSON' }
  }
  const escenas: Escena[] = []
  for (const e of Array.isArray(j.escenas) ? j.escenas : []) {
    if (!e || typeof e !== 'object') continue
    const o = e as Record<string, unknown>
    const completa = sinEmojis(String(o.locucion ?? '')).replace(/[[\]{}\\]/g, '')
    const n = contarPalabras(completa)
    if (n < 4 || n > 40 || completa.length > 400) continue
    const locucion = completa
    escenas.push({
      locucion,
      busqueda: sinEmojis(String(o.busqueda ?? '')).slice(0, 60) || 'oficina documentos',
      busqueda_en: sinEmojis(String(o.busqueda_en ?? '')).slice(0, 60) || 'office documents',
      prompt_imagen: sinEmojis(String(o.prompt_imagen ?? '')).slice(0, 400),
      visual: o.visual === 'ia' ? 'ia' : 'stock',
    })
    if (escenas.length === ESCENAS_MAX) break
  }
  if (escenas.length < ESCENAS_MIN) return { ok: false, motivo: 'El material no da para un video por escenas: probá con un reel corto.' }
  const total = escenas.reduce((s, e) => s + contarPalabras(e.locucion), 0)
  if (total < PALABRAS_MIN * 0.7) return { ok: false, motivo: 'El guion quedó demasiado corto para un video largo: probá con un reel.' }
  // Demasiado largo: se recortan escenas del medio (la primera engancha y la última cierra).
  while (escenas.reduce((s, e) => s + contarPalabras(e.locucion), 0) > PALABRAS_MAX && escenas.length > ESCENAS_MIN) {
    escenas.splice(escenas.length - 2, 1)
  }
  const titulo = sinEmojis(String(j.titulo ?? '')).replace(/["«»]/g, '').slice(0, 70) || escenas[0].locucion.split(/[.?!]/)[0].slice(0, 60)
  return {
    ok: true,
    g: {
      titulo,
      escenas,
      caption: sinEmojis(String(j.caption ?? '')).replace(/\n{3,}/g, '\n\n').slice(0, 1800),
      hashtags: limpiarHashtags(String(j.hashtags ?? '')),
      por_que: sinEmojis(String(j.por_que ?? '')).slice(0, 300),
    },
  }
}

/** Guion legible para las notas del borrador. */
export function guionTexto(g: GuionVideo): string {
  return g.escenas.map((e, i) => `${i + 1}. ${e.locucion}`).join('\n')
}
