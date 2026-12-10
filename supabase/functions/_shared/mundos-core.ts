// Mundos del feed y cuándo va cada uno (10/12/2026, Marco: «ordená los criterios para que se usen los mundos que
// tenemos. Quiero variedad en el contenido pero sin perder el sentido estético del feed»).
// La semana tipo (SEMANA_FEED de propuestas-core.ts) fija el formato de cada día; acá se decide qué mundo lleva cada
// día con reglas de estética fijas y lo que dicen los resultados (medicion-core.ts). Puro, sin Deno: lo testea vitest
// (frontend/src/test/mundos-core.test.ts) y la app lo muestra en Calendario y Resultados (vía la action `medicion`).

export type Mundo = 'marco' | 'martin' | 'eslegal' | 'archivo' | 'reel' | 'carrusel' | 'publicacion' | 'historia'
/** Los mundos de color propio: van como acento, de a uno por semana, para que la grilla siga siendo navy. */
export type Acento = 'eslegal' | 'archivo'
export const ACENTOS: Acento[] = ['eslegal', 'archivo']

export const MUNDOS: Record<Mundo, { nombre: string; que: string; paleta: 'navy' | 'cara' | 'amarillo' | 'kraft' }> = {
  marco: { nombre: 'Marco a cámara', que: 'Marco explica un tema con su cara y su voz (lo graba con el celular)', paleta: 'cara' },
  martin: { nombre: 'Los casos de Martín', que: 'capítulo 3D: a Martín le pasa algo y consulta al estudio', paleta: 'navy' },
  eslegal: { nombre: '¿Es legal si…?', que: 'muñequitos de palito: una pregunta de todos los días, «depende» y cuándo consultar', paleta: 'amarillo' },
  archivo: { nombre: 'Archivo', que: 'collage de época: el origen de una institución, una palabra o un derecho', paleta: 'kraft' },
  reel: { nombre: 'Reel corto', que: 'un dato o aviso corto con la voz de Marco', paleta: 'navy' },
  carrusel: { nombre: 'Carrusel para guardar', que: 'pasos, plazos o checklist para tener a mano', paleta: 'navy' },
  publicacion: { nombre: 'Placa', que: 'un solo dato o aviso', paleta: 'navy' },
  historia: { nombre: 'Historia', que: 'aviso, recordatorio o servicio del estudio (24 horas)', paleta: 'navy' },
}

/** Las reglas que sostienen la estética del perfil (se muestran en la app y van en el informe). */
export const REGLAS_ESTETICA = [
  'La grilla es navy con el logo: todas las portadas salen con el diseño del estudio, sea cual sea el mundo.',
  'Un solo mundo de color por semana: «¿Es legal si…?» (amarillo) el lunes o «Archivo» (kraft) el sábado, nunca los dos.',
  'Martín martes y viernes (la columna del medio de la grilla), carrusel el miércoles y la cara de Marco el jueves.',
  'Nunca el mismo mundo dos días seguidos; el domingo no hay feed.',
]

/** Lo que se sabe de cada mundo por los resultados (medicion-core.ts): piezas medidas y cuánto rinden contra la cuenta. */
export type RendMundo = Partial<Record<Mundo, { n: number; indice: number }>>

/** Número de semana (lunes a domingo) contado desde el 5/1/1970, un lunes: sirve para alternar. */
export function numeroSemana(fecha: string): number {
  const d = Date.parse(`${fecha.slice(0, 10)}T12:00:00Z`)
  return Math.floor((d - Date.parse('1970-01-05T12:00:00Z')) / (7 * 86_400_000))
}

const conDatos = (r: RendMundo, m: Mundo, n = 2) => (r[m]?.n ?? 0) >= n

/**
 * El acento de la semana. Por defecto se alternan (semanas pares «¿Es legal si…?», impares «Archivo»). Con datos de
 * los dos, el que rinde un 30 % más se queda con dos de cada tres semanas. Uno que rinde menos de la mitad de la
 * cuenta (con 3 piezas o más) se pausa: esa semana va un reel corto.
 */
export function acentoDeLaSemana(lunes: string, rend: RendMundo = {}): { acento: Acento | null; motivo: string } {
  const n = numeroSemana(lunes)
  const flojo = (m: Acento) => conDatos(rend, m, 3) && (rend[m]?.indice ?? 1) < 0.5
  let acento: Acento = n % 2 === 0 ? 'eslegal' : 'archivo'
  let motivo = 'se alternan semana por medio'
  if (conDatos(rend, 'eslegal') && conDatos(rend, 'archivo')) {
    const a = rend.eslegal!.indice
    const b = rend.archivo!.indice
    const ganador: Acento | null = a >= b * 1.3 ? 'eslegal' : b >= a * 1.3 ? 'archivo' : null
    if (ganador) {
      acento = n % 3 === 0 ? (ganador === 'eslegal' ? 'archivo' : 'eslegal') : ganador
      motivo = `«${MUNDOS[ganador].nombre}» rinde más: va dos semanas de cada tres`
    }
  }
  if (flojo(acento)) {
    const otro: Acento = acento === 'eslegal' ? 'archivo' : 'eslegal'
    if (!flojo(otro)) return { acento: otro, motivo: `«${MUNDOS[acento].nombre}» viene rindiendo poco: esta semana va «${MUNDOS[otro].nombre}»` }
    return { acento: null, motivo: 'los dos mundos de color vienen rindiendo poco: esta semana van reels cortos' }
  }
  return { acento, motivo }
}

/** Cuántos videos le pide el sistema a Marco esta semana: uno; dos si su cara rinde un 30 % más que la cuenta. */
export function videosDeMarco(rend: RendMundo = {}): 1 | 2 {
  return conDatos(rend, 'marco') && (rend.marco?.indice ?? 0) >= 1.3 ? 2 : 1
}

/**
 * El mundo de cada día de la semana que empieza el lunes `lunes` (fecha → mundo; el domingo no va). Lunes reel o
 * «¿Es legal si…?», martes Martín, miércoles carrusel, jueves Marco, viernes Martín, sábado reel o «Archivo». Si la
 * cara de Marco rinde mucho, el día de reel sin acento pasa a ser suyo también.
 */
export function mundosDeLaSemana(lunes: string, rend: RendMundo = {}): { dias: Record<string, Mundo>; acento: Acento | null; motivo: string; videosMarco: 1 | 2 } {
  const dia = (i: number) => {
    const d = new Date(`${lunes.slice(0, 10)}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() + i)
    return d.toISOString().slice(0, 10)
  }
  const { acento, motivo } = acentoDeLaSemana(lunes, rend)
  const videosMarco = videosDeMarco(rend)
  // El segundo video de Marco (si su cara rinde) va al día de reel que no lleva el acento: sábado, o lunes si el
  // acento es «Archivo».
  const segundo = videosMarco === 2 ? (acento === 'archivo' ? 0 : 5) : -1
  const dias: Record<string, Mundo> = {
    [dia(0)]: acento === 'eslegal' ? 'eslegal' : segundo === 0 ? 'marco' : 'reel',
    [dia(1)]: 'martin',
    [dia(2)]: 'carrusel',
    [dia(3)]: 'marco',
    [dia(4)]: 'martin',
    [dia(5)]: acento === 'archivo' ? 'archivo' : segundo === 5 ? 'marco' : 'reel',
  }
  return { dias, acento, motivo, videosMarco }
}

/** El lunes de la semana de una fecha. */
export function lunesDe(fecha: string): string {
  const d = new Date(`${fecha.slice(0, 10)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/** El mundo de todos los días entre las fechas (por semanas). */
export function mundosDeDias(fechas: string[], rend: RendMundo = {}): Record<string, Mundo> {
  const out: Record<string, Mundo> = {}
  for (const l of new Set(fechas.map(lunesDe))) Object.assign(out, mundosDeLaSemana(l, rend).dias)
  return out
}

/** De qué mundo es una pieza ya hecha. Lo subido desde el celular sin pasar por el sistema cuenta como Marco. */
export function mundoDe(p: {
  instagram_formato?: string | null; tipo?: string | null; reel_trabajo_id?: string | null; universo?: string | null
  serie?: string | null; mundo?: string | null; sinContenido?: boolean
}): Mundo {
  const formato = p.instagram_formato ?? p.tipo ?? null
  if (formato === 'historia') return 'historia'
  if (p.reel_trabajo_id) return 'marco'
  if (p.serie === 'martin' || p.universo === 'escenario') return 'martin'
  if (p.mundo === 'eslegal' || p.universo === 'stickman') return 'eslegal'
  if (p.mundo === 'archivo' || p.universo === 'archivo') return 'archivo'
  if (formato === 'carrusel') return 'carrusel'
  if (formato === 'publicacion') return 'publicacion'
  if (p.sinContenido && (formato === 'reel' || formato === 'video')) return 'marco'
  return 'reel'
}

/** Qué le dice a la IA de propuestas sobre los mundos de color del lote. */
export function bloqueMundos(slots: { fecha: string; mundo?: Acento }[], motivo: string): string {
  const conMundo = slots.filter((s) => s.mundo)
  if (!conMundo.length) return ''
  return [
    `MUNDOS DE ESTA SEMANA (${motivo}):`,
    ...conMundo.map((s) => `- ${s.fecha}: formato "${s.mundo}" (${MUNDOS[s.mundo!].nombre}: ${MUNDOS[s.mundo!].que}).`),
  ].join('\n')
}
