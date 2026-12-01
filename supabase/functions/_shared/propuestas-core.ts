// Propuestas de piezas de Instagram (reels-fabrica, action 'proponer'): qué se le pide a la IA, con qué material,
// y cómo se valida lo que devuelve. Nada se fabrica hasta que alguien confirma la propuesta.
//
// Material de las propuestas (lo junta reels-fabrica): artículos aprobados de Editorial y notas publicadas de la
// web (los datos concretos salen solo de ahí), temas de las consultas de los últimos 30 días (solo las áreas, sin
// datos de nadie), ideas del equipo cargadas en Contenidos y lo publicado o propuesto hace poco (para no repetir).
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/propuestas-core.test.ts.

import { esFormato, esVideo, NOMBRE_FORMATO, type FormatoPieza } from './historias-core.ts'

/** Mezcla de cada lote (lunes y jueves): un carrusel, un reel, una publicación y dos historias. */
export const MEZCLA_LOTE: FormatoPieza[] = ['carrusel', 'reel', 'publicacion', 'historia', 'historia']
/** Una propuesta sin respuesta en este lapso se descarta sola. */
export const DIAS_VENCE_PROPUESTA = 10
const HORA_DEFECTO: Record<FormatoPieza, string> = { carrusel: '12:00', reel: '19:00', publicacion: '12:00', historia: '10:00' }

export interface MaterialFuente {
  titulo: string
  /** Bajada y un extracto del cuerpo. */
  texto: string
}

export interface FuentesPropuestas {
  /** Fecha de hoy en Argentina, YYYY-MM-DD. */
  hoy: string
  articulos: MaterialFuente[]
  notas: MaterialFuente[]
  ideas: MaterialFuente[]
  temasConsultas: { tema: string; n: number }[]
  recientes: string[]
}

export interface PropuestaIA {
  formato: FormatoPieza
  titulo: string
  material: string
  por_que: string
  fuente: string
  con_voz: boolean
  publicar_el: string
  publicar_hora: string
  busqueda: string
  busqueda_en: string
}

const NOMBRES_DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

function diaSemana(fecha: string): number {
  return new Date(`${fecha}T12:00:00Z`).getUTCDay()
}

/** Próximos días hábiles (lunes a viernes) desde mañana. */
export function proximosHabiles(hoy: string, cantidad: number): string[] {
  const out: string[] = []
  for (let i = 1; out.length < cantidad && i < 30; i++) {
    const f = sumarDias(hoy, i)
    const d = diaSemana(f)
    if (d !== 0 && d !== 6) out.push(f)
  }
  return out
}

/** 'jue 4/12 10:00' */
export function diaCorto(fecha: string | null | undefined, hora?: string | null): string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}/.test(fecha)) return 'sin fecha'
  const [, m, d] = fecha.slice(0, 10).split('-').map(Number)
  return `${NOMBRES_DIA[diaSemana(fecha.slice(0, 10))]} ${d}/${m}${hora ? ` ${hora.slice(0, 5)}` : ''}`
}

export function propuestasSystem(mezcla: FormatoPieza[] = MEZCLA_LOTE): string {
  const lista = mezcla.map((f) => NOMBRE_FORMATO[f].nombre).join(', ')
  return `Sos el responsable de contenidos de Instagram del Estudio Jurídico Marco Rossi (Tucumán, Argentina: derecho laboral, previsional, civil, familia y penal). Proponés ${mezcla.length} piezas para los próximos 7 días. Ninguna se hace hasta que Marco la confirma, así que cada propuesta tiene que dejar claro qué se va a publicar.

Formatos:
- carrusel: un tema con 2 a 5 puntos distintos (portada, una placa por punto, cierre).
- reel: un dato o aviso corto en video vertical; con voz si una locución suma.
- publicacion: una placa con un solo dato o aviso.
- historia: aviso corto, recordatorio o servicio del estudio; dura 24 horas.

Este lote lleva: ${lista}.

Reglas:
- Los datos concretos (plazos, montos, porcentajes, artículos, requisitos) salen SOLO de los artículos aprobados y de las notas de la web que vienen en el mensaje: copialos tal cual en "material". Si una propuesta sale de los temas de las consultas, de una idea del equipo sin respaldo o de una fecha, no pongas cifras, plazos ni artículos: que sea de orientación (qué hacer, qué juntar, cuándo consultar) o de servicio del estudio.
- No repitas temas de la lista de publicaciones recientes ni entre las propuestas del lote.
- Nada de casos de clientes ni datos de personas. Tono claro, cercano y profesional, en castellano argentino (vos).
- Usá el calendario argentino cuando venga al caso (aguinaldo, vacaciones, feria judicial de enero, fin de año, aumentos de jubilaciones), sin inventar fechas exactas que no estén en el material.
- con_voz: true solo en reels o historias donde una voz que lo lea suma.

Devolvé SOLO un JSON: {"propuestas": [{
  "formato": "carrusel" | "reel" | "publicacion" | "historia",
  "titulo": "el tema en hasta 8 palabras",
  "material": "40 a 700 caracteres: lo que tiene que decir la pieza, con los datos de la fuente. En un carrusel, un punto por línea",
  "por_que": "una línea para Marco: por qué conviene publicarla ahora",
  "fuente": "Artículo: <título>" | "Nota web: <título>" | "Consultas: <tema>" | "Idea del equipo: <título>" | "Fecha: <cuál>" | "Servicio del estudio",
  "con_voz": true | false,
  "publicar_el": "YYYY-MM-DD entre mañana y 7 días, de lunes a viernes, un día distinto para cada una si se puede",
  "publicar_hora": "HH:MM entre 09:00 y 20:00",
  "busqueda": "2 a 4 palabras en español para el fondo de stock: algo visual y neutro, sin personas reconocibles ni marcas",
  "busqueda_en": "la misma búsqueda en inglés"
}]}`
}

function bloque(titulo: string, items: MaterialFuente[]): string {
  if (!items.length) return `${titulo}: (ninguno)`
  return `${titulo}:\n${items.map((m, i) => `${i + 1}. ${m.titulo}\n${m.texto}`).join('\n\n')}`
}

export function propuestasMensaje(f: FuentesPropuestas): string {
  return [
    `Hoy es ${diaCorto(f.hoy)} (${f.hoy}).`,
    bloque('Artículos aprobados de Editorial (fuente de datos)', f.articulos),
    bloque('Notas publicadas en la web (fuente de datos)', f.notas),
    bloque('Ideas del equipo cargadas en Contenidos (sin verificar)', f.ideas),
    f.temasConsultas.length
      ? `Temas de las consultas de los últimos 30 días: ${f.temasConsultas.map((t) => `${t.tema} (${t.n})`).join(', ')}.`
      : 'Temas de las consultas: (sin datos)',
    f.recientes.length ? `Publicado o propuesto hace poco (no repetir):\n- ${f.recientes.join('\n- ')}` : '',
  ].filter(Boolean).join('\n\n')
}

function sinEmojis(s: string): string {
  return s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/[ \t]+/g, ' ').trim()
}

/**
 * Valida lo que devolvió la IA: formatos conocidos, material que alcance, fechas entre mañana y 7 días en día
 * hábil (si no, la próxima libre) y hora entre 09:00 y 20:00 (si no, la de cada formato).
 */
export function validarPropuestas(
  crudo: string | null, hoy: string, mezcla: FormatoPieza[] = MEZCLA_LOTE,
): { ok: true; propuestas: PropuestaIA[] } | { ok: false; motivo: string } {
  if (!crudo) return { ok: false, motivo: 'La IA no respondió' }
  let j: unknown
  try { j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return { ok: false, motivo: 'La IA no devolvió JSON' } }
  const lista = Array.isArray((j as { propuestas?: unknown })?.propuestas) ? (j as { propuestas: unknown[] }).propuestas : []
  const habiles = proximosHabiles(hoy, 7)
  const limite = sumarDias(hoy, 7)
  const usados = new Set<string>()
  const titulos = new Set<string>()
  const out: PropuestaIA[] = []

  for (const crudoP of lista) {
    if (!crudoP || typeof crudoP !== 'object') continue
    const o = crudoP as Record<string, unknown>
    const formato = String(o.formato ?? '').toLowerCase().replace('publicación', 'publicacion')
    if (!esFormato(formato)) continue
    const titulo = sinEmojis(String(o.titulo ?? '')).slice(0, 80)
    const material = sinEmojis(String(o.material ?? '').replace(/\r/g, '')).slice(0, 900)
    if (!titulo || material.length < 40) continue
    const clave = titulo.toLowerCase()
    if (titulos.has(clave)) continue
    titulos.add(clave)

    let fecha = String(o.publicar_el ?? '').slice(0, 10)
    const fechaValida = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha > hoy && fecha <= limite && ![0, 6].includes(diaSemana(fecha))
    if (!fechaValida || usados.has(fecha)) fecha = habiles.find((d) => !usados.has(d)) ?? habiles[0]
    usados.add(fecha)
    const horaCruda = String(o.publicar_hora ?? '')
    const hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(horaCruda.slice(0, 5)) && horaCruda.slice(0, 5) >= '09:00' && horaCruda.slice(0, 5) <= '20:00'
      ? horaCruda.slice(0, 5)
      : HORA_DEFECTO[formato]

    out.push({
      formato,
      titulo,
      material,
      por_que: sinEmojis(String(o.por_que ?? '')).slice(0, 300),
      fuente: sinEmojis(String(o.fuente ?? '')).slice(0, 160) || 'Servicio del estudio',
      con_voz: esVideo(formato) && o.con_voz === true,
      publicar_el: fecha,
      publicar_hora: hora,
      busqueda: sinEmojis(String(o.busqueda ?? '')).slice(0, 60) || 'oficina documentos',
      busqueda_en: sinEmojis(String(o.busqueda_en ?? '')).slice(0, 60) || 'office documents',
    })
    if (out.length === mezcla.length + 2) break
  }
  if (!out.length) return { ok: false, motivo: 'La IA no devolvió propuestas que sirvan' }
  return { ok: true, propuestas: out }
}

/** Texto de una propuesta para Telegram (cabe en el pie de una foto: hasta 1024 caracteres). */
export function textoTelegramPropuesta(
  p: Pick<PropuestaIA, 'formato' | 'titulo' | 'material' | 'por_que' | 'fuente' | 'con_voz' | 'publicar_el' | 'publicar_hora'>,
  i: number, total: number,
): string {
  const nombre = NOMBRE_FORMATO[p.formato].nombre
  const cab = `Propuesta ${i}/${total} · ${nombre[0].toUpperCase()}${nombre.slice(1)}${p.con_voz ? ' con voz' : ''} · ${diaCorto(p.publicar_el, p.publicar_hora)}`
  const cuerpo = [cab, `«${p.titulo}»`, p.material, p.por_que ? `Por qué: ${p.por_que}` : '', `Fuente: ${p.fuente}`]
    .filter(Boolean).join('\n\n')
  return cuerpo.length <= 1000 ? cuerpo : `${cuerpo.slice(0, 997)}…`
}
