// Medición de lo publicado (10/12/2026, Marco: «quiero terminar con la intuición, que se mida el resultado de
// interacciones, temática, tipo de contenido, así afinamos para la semana que sigue»).
// Cada publicación del feed recibe un puntaje de interacción; se compara con la mediana de la cuenta (índice 1 = lo
// normal) por mundo, por tema (servicio del estudio) y por semana. Lo que sale va a la app (Contenidos › Resultados),
// al informe de los sábados por Telegram, a las propuestas y a la rotación de mundos (mundos-core.ts).
// Puro, sin Deno: lo testea vitest (frontend/src/test/medicion-core.test.ts).
import { MUNDOS, type Mundo, type RendMundo } from './mundos-core.ts'
import type { Servicio } from './servicios-core.ts'

export interface PubMedida {
  red: string
  tipo: string | null
  publicado_at: string | null
  me_gusta: number | null
  comentarios: number | null
  compartidos: number | null
  guardados: number | null
  vistas: number | null
  alcance: number | null
  interacciones: number | null
  mundo: Mundo
  servicio: Servicio
  titulo: string
  url?: string | null
  contenido_id?: string | null
}

/** Una publicación se mide recién a los 2 días: antes sigue sumando y compararla la castiga. */
export const DIAS_MADURA = 2
/** Con menos piezas que esto, un grupo se muestra pero no saca conclusiones. */
export const MUESTRA_MINIMA = 2

/**
 * Puntaje de interacción: guardar y compartir valen 3 (es lo que hace crecer la cuenta), comentar 2 y el me gusta 1.
 * Sin el detalle, las interacciones que informa la red.
 */
export function puntaje(p: Pick<PubMedida, 'me_gusta' | 'comentarios' | 'compartidos' | 'guardados' | 'interacciones'>): number {
  const partes = [p.me_gusta, p.comentarios, p.compartidos, p.guardados]
  if (partes.every((x) => x == null)) return p.interacciones ?? 0
  return (p.me_gusta ?? 0) + 2 * (p.comentarios ?? 0) + 3 * ((p.compartidos ?? 0) + (p.guardados ?? 0))
}

/** Lo que entra en la comparación: feed de Instagram ya maduro (las historias van aparte y no informan interacción). */
export function medibles(pubs: PubMedida[], ahora = new Date()): PubMedida[] {
  const limite = ahora.getTime() - DIAS_MADURA * 86_400_000
  return pubs.filter((p) => p.red === 'instagram' && p.tipo !== 'historia' && p.publicado_at && Date.parse(p.publicado_at) <= limite)
}

function mediana(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface Grupo<K extends string> { clave: K; n: number; promedio: number; indice: number; mejor: string | null }

/** Rendimiento por grupo: piezas, puntaje promedio e índice contra la mediana de la cuenta (1 = lo normal). */
export function rendimientoPor<K extends string>(pubs: PubMedida[], clave: (p: PubMedida) => K): Grupo<K>[] {
  const base = mediana(pubs.map(puntaje)) || (pubs.reduce((a, p) => a + puntaje(p), 0) / (pubs.length || 1)) || 1
  const grupos = new Map<K, PubMedida[]>()
  for (const p of pubs) grupos.set(clave(p), [...(grupos.get(clave(p)) ?? []), p])
  return [...grupos.entries()].map(([k, ps]) => {
    const promedio = ps.reduce((a, p) => a + puntaje(p), 0) / ps.length
    const mejor = [...ps].sort((a, b) => puntaje(b) - puntaje(a))[0]
    return { clave: k, n: ps.length, promedio: Math.round(promedio * 10) / 10, indice: Math.round((promedio / base) * 100) / 100, mejor: mejor?.titulo ?? null }
  }).sort((a, b) => b.indice - a.indice || b.n - a.n)
}

export function rendPorMundo(pubs: PubMedida[]): RendMundo {
  return Object.fromEntries(rendimientoPor(pubs, (p) => p.mundo).map((g) => [g.clave, { n: g.n, indice: g.indice }]))
}

export interface Semana { lunes: string; piezas: number; puntaje: number; promedio: number; consultas_redes: number; seguidores: number | null }

/** Las últimas `cuantas` semanas (lunes a domingo): piezas, puntaje, consultas que llegaron por redes y seguidores. */
export function porSemana(
  pubs: PubMedida[], consultasRedes: string[], seguidores: { fecha: string; seguidores: number }[], hoy: string, cuantas = 8,
): Semana[] {
  const lunesDe = (f: string) => {
    const d = new Date(`${f.slice(0, 10)}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    return d.toISOString().slice(0, 10)
  }
  const out: Semana[] = []
  const actual = lunesDe(hoy)
  for (let i = cuantas - 1; i >= 0; i--) {
    const d = new Date(`${actual}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 7 * i)
    const lunes = d.toISOString().slice(0, 10)
    const de = pubs.filter((p) => p.publicado_at && lunesDe(p.publicado_at) === lunes)
    const total = de.reduce((a, p) => a + puntaje(p), 0)
    const seg = seguidores.filter((s) => lunesDe(s.fecha) === lunes).sort((a, b) => b.fecha.localeCompare(a.fecha))[0]
    out.push({
      lunes, piezas: de.length, puntaje: total, promedio: de.length ? Math.round((total / de.length) * 10) / 10 : 0,
      consultas_redes: consultasRedes.filter((c) => lunesDe(c) === lunes).length, seguidores: seg?.seguidores ?? null,
    })
  }
  return out
}

const veces = (x: number) => `${x.toFixed(1).replace('.', ',')} veces`

/** Lo que dicen los números, en frases cortas (lo mejor y lo peor por mundo y por tema, con muestra suficiente). */
export function lecciones(porMundo: Grupo<Mundo>[], porTema: Grupo<Servicio>[]): string[] {
  const out: string[] = []
  const con = <K extends string>(gs: Grupo<K>[]) => gs.filter((g) => g.n >= MUESTRA_MINIMA)
  const nombreTema = (s: string) => s === 'estudio' ? 'el estudio' : s
  const m = con(porMundo)
  if (m.length) {
    const [a, z] = [m[0], m.length >= 2 ? m[m.length - 1] : { ...m[0], indice: 1 }]
    if (a.indice >= 1.2) out.push(`«${MUNDOS[a.clave].nombre}» rinde ${veces(a.indice)} lo normal (${a.n} piezas): hay que darle más lugar.`)
    if (z.indice <= 0.7) out.push(`«${MUNDOS[z.clave].nombre}» rinde ${veces(z.indice)} lo normal (${z.n} piezas): cambiar el enfoque o darle menos lugar.`)
  }
  const t = con(porTema)
  if (t.length) {
    const [a, z] = [t[0], t.length >= 2 ? t[t.length - 1] : { ...t[0], indice: 1 }]
    if (a.indice >= 1.2) out.push(`Los temas de ${nombreTema(a.clave)} rinden ${veces(a.indice)} lo normal${a.mejor ? ` (la mejor: «${a.mejor}»)` : ''}.`)
    if (z.indice <= 0.7) out.push(`Los temas de ${nombreTema(z.clave)} rinden ${veces(z.indice)} lo normal: probar otro ángulo (una historia de una persona, un error frecuente).`)
  }
  return out
}

/** Para la IA de propuestas: qué mundos y temas rinden, así el lote se inclina por ahí sin perder variedad. */
export function bloqueAprendizaje(ls: string[]): string {
  if (!ls.length) return ''
  return ['LO QUE DICEN LOS NÚMEROS (interacción de las publicaciones del feed, comparada con lo normal de la cuenta):',
    ...ls.map((l) => `- ${l}`),
    'Usalo para elegir enfoques y temas; el reparto por área y los mundos de cada día se respetan igual.'].join('\n')
}

/** Variación entre dos números, en texto: «+35 %», «−20 %» o «igual». */
export function variacion(actual: number, anterior: number): string {
  if (!anterior) return actual ? 'nuevo' : 'igual'
  const v = Math.round(((actual - anterior) / anterior) * 100)
  return v === 0 ? 'igual' : `${v > 0 ? '+' : '−'}${Math.abs(v)} %`
}
