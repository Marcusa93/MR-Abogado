// Universo «Archivo» (collage de archivo, 08/12/2026, pedido de Marco con su zip estilo-collage-archivo): orígenes de
// institutos del derecho, etimologías, días en que se celebran derechos y códigos, con un gancho a la consulta al
// final. Recortes antiguos hechos con IA (estilo 'recorte' de ia-imagenes.ts) sobre un tablero de papel kraft; la VPS
// arma el HTML con GSAP (vps/fabrica-contenidos/archivo/motor.mjs) y lo graba con Chrome. El director escribe una toma
// por escena con campos cerrados (nunca código) y `leerArchivo` deja pasar solo lo que el motor sabe hacer. Sin APIs
// de Deno: lo testea vitest (frontend/src/test/archivo-core.test.ts).

import { etiquetaFiel } from './escenas3d-core.ts'

export const FORMAS_ARCHIVO = ['horizontal', 'vertical', 'cuadrada'] as const
export const TIPOS_PIEZA = ['grabado', 'foto', 'objeto', 'retrato', 'documento', 'lugar'] as const
export const MAX_PIEZAS_ARCHIVO = 10

export interface PiezaArchivo { prompt: string; forma: typeof FORMAS_ARCHIVO[number]; tipo: typeof TIPOS_PIEZA[number] }
export interface TomaArchivo {
  grupo: number; final?: boolean; destacar: string[]; piezas: PiezaArchivo[]
  fecha?: string; palabra?: string; sello?: string; anotacion?: string
}
export interface TableroArchivo { tomas: TomaArchivo[] }

export const ARCHIVO_SYSTEM = `Sos el director de los videos «Archivo» de un estudio jurídico de Tucumán: collage de recortes antiguos (grabados, fotos viejas, objetos, documentos) sobre un tablero de papel kraft. La cámara va de un grupo de recortes al siguiente; cada frase suma algo que se ve. Para cada escena del guion armás UNA toma.

Devolvé SOLO JSON: { "tomas": [ una por escena, en orden ] }. Cada toma:
{ "grupo": número de 1 a 5 (escenas de la misma idea comparten grupo; cambia cuando cambia la idea o la época),
  "piezas": [ de 0 a 2 recortes NUEVOS: { "prompt": qué muestra, en inglés, concreto y visual (ej. "roman soldiers carrying sacks of salt, antique engraving"), "forma": "horizontal"|"vertical"|"cuadrada", "tipo": "grabado"|"foto"|"objeto"|"retrato"|"documento"|"lugar" } ],
  "fecha": año o fecha grande, SOLO si la voz la dice en esa escena (ej. "1974", "1 de mayo"),
  "palabra": la palabra de origen o la clave en grande, SOLO si la voz la dice (ej. "TRIPALIUM", "SALARIUM"),
  "sello": sello rojo corto (hasta 16 letras: "LEY 20.744", "DEROGADO", "MITO", "1° DE MAYO"), como mucho uno cada tres escenas,
  "anotacion": nota a mano corta (hasta 18 letras: "¿de verdad?", "tres palos"),
  "destacar": 1 o 2 palabras de la frase que van en rojo,
  "final": true solo en las dos últimas escenas (el gancho «¿Tuviste problemas…?» y el cierre del estudio): esas no llevan piezas; la cámara abre el plano a todo el tablero }

REGLAS:
- Entre 6 y 10 recortes en todo el video. Cada grupo termina con 2 a 4. Las piezas son de época: grabados del 1800, fotos antiguas, objetos, sellos, códigos y libros viejos, edificios públicos de Argentina.
- Nada de texto, letras ni números dentro de las imágenes (la IA los dibuja mal): las fechas y palabras van en "fecha", "palabra" o "sello".
- Personas: anónimas o figuras históricas fallecidas hace mucho (un legislador del 1800, un obrero de 1900). Nunca personas vivas, ni Marco, ni marcas o logos.
- Si la voz dice que una historia es dudosa («se suele decir», «es un mito»), un sello "MITO" o una anotación "¿de verdad?" lo marca.`

const txt = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : undefined
}
const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim()

/** Una palabra grande o destacada tiene que decirse en la escena (sin tildes ni mayúsculas). */
function dicha(t: string, locucion: string): boolean {
  const n = normal(t)
  return !!n && ` ${normal(locucion)} `.includes(` ${n} `)
}

/** Se dice en la escena y no trae cifras inventadas. */
function fiel(v: unknown, max: number, locucion: string, exigirDicha: boolean): string | undefined {
  const t = txt(v, max)
  if (!t || !etiquetaFiel(t, locucion)) return undefined
  return !exigirDicha || dicha(t, locucion) ? t : undefined
}

function leerToma(t: Record<string, unknown>, locucion: string, final: boolean, quedan: { n: number }): TomaArchivo {
  const grupo = Math.max(1, Math.min(5, Math.round(Number(t.grupo)) || 1))
  const toma: TomaArchivo = { grupo, destacar: [], piezas: [] }
  if (final) toma.final = true
  const destacar = (Array.isArray(t.destacar) ? t.destacar : []).map((d) => txt(d, 24)).filter((d): d is string => !!d && dicha(d, locucion)).slice(0, 2)
  toma.destacar = destacar
  if (!final) {
    for (const p of Array.isArray(t.piezas) ? t.piezas as Record<string, unknown>[] : []) {
      if (!p || typeof p !== 'object' || toma.piezas.length >= 2 || quedan.n <= 0) continue
      const prompt = txt(p.prompt, 300)
      if (!prompt || prompt.length < 8) continue
      const forma = (FORMAS_ARCHIVO as readonly string[]).includes(String(p.forma)) ? p.forma as PiezaArchivo['forma'] : 'cuadrada'
      const tipo = (TIPOS_PIEZA as readonly string[]).includes(String(p.tipo)) ? p.tipo as PiezaArchivo['tipo'] : 'grabado'
      toma.piezas.push({ prompt, forma, tipo })
      quedan.n--
    }
    const fecha = fiel(t.fecha, 14, locucion, false)
    // La fecha tiene que tener alguna cifra o palabra que dice la voz (sin inventar años).
    if (fecha && (/\d/.test(fecha) ? etiquetaFiel(fecha, locucion) : dicha(fecha, locucion))) toma.fecha = fecha
    const palabra = fiel(t.palabra, 16, locucion, true)
    if (palabra) toma.palabra = palabra.toUpperCase()
    const anotacion = fiel(t.anotacion, 18, locucion, false)
    if (anotacion) toma.anotacion = anotacion
  }
  const sello = fiel(t.sello, 16, locucion, false)
  if (sello) toma.sello = sello.toUpperCase()
  return toma
}

/**
 * Lee lo que devolvió el director: una toma por escena; las dos últimas son el final (gancho y cierre, sin piezas).
 * Sin al menos 4 recortes, null (se le pide de nuevo). Los sellos, como mucho uno cada tres escenas.
 */
export function leerArchivo(crudo: string | null, locuciones: string[]): TableroArchivo | null {
  if (!crudo) return null
  let d: Record<string, unknown>
  try {
    const limpio = crudo.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
    d = JSON.parse(limpio.slice(limpio.indexOf('{'), limpio.lastIndexOf('}') + 1))
  } catch { return null }
  const tomas = Array.isArray(d.tomas) ? d.tomas as Record<string, unknown>[] : []
  if (tomas.length !== locuciones.length || tomas.length < 4) return null
  const quedan = { n: MAX_PIEZAS_ARCHIVO }
  const leidas = tomas.map((t, i) => leerToma(t && typeof t === 'object' ? t : {}, locuciones[i], i >= tomas.length - 2, quedan))
  if (leidas.reduce((n, t) => n + t.piezas.length, 0) < 4) return null
  let ultimoSello = -9
  leidas.forEach((t, i) => {
    if (!t.sello) return
    if (i - ultimoSello < 3) delete t.sello
    else ultimoSello = i
  })
  // El primer grupo arranca con una pieza: si la primera toma no trae, se mueve la primera que aparezca en su grupo.
  return { tomas: leidas }
}

/** Una línea por toma para las notas y el manifiesto. */
export function resumenArchivo(t: TableroArchivo): string[] {
  return t.tomas.map((x, i) => `${i + 1}. ${x.final ? 'final (todo el tablero)' : `grupo ${x.grupo}`}${
    x.piezas.length ? `: ${x.piezas.map((p) => `${p.tipo} «${p.prompt.slice(0, 60)}»`).join(', ')}` : ''}${
    x.fecha ? `; fecha ${x.fecha}` : ''}${x.palabra ? `; palabra ${x.palabra}` : ''}${x.sello ? `; sello ${x.sello}` : ''}`)
}
