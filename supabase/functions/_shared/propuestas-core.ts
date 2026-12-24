// Propuestas de piezas de Instagram (reels-fabrica, action 'proponer'): qué se le pide a la IA, con qué material,
// y cómo se valida lo que devuelve. Nada se fabrica hasta que alguien confirma la propuesta.
//
// Material de las propuestas (lo junta reels-fabrica): artículos aprobados de Editorial y notas publicadas de la
// web (los datos concretos salen solo de ahí), temas de las consultas de los últimos 30 días (solo las áreas, sin
// datos de nadie), ideas del equipo cargadas en Contenidos y lo publicado o propuesto hace poco (para no repetir).
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/propuestas-core.test.ts.

import { esFormato, esVideo, NOMBRE_FORMATO, type FormatoPieza } from './historias-core.ts'
import { textoAviso } from './aviso-core.ts'
import { MUNDOS, type Acento, type Mundo } from './mundos-core.ts'

/** Serie del feed: «Los casos de Martín», capítulos en video 3D del Escenario (desde 05/12/2026). */
export type Serie = 'martin'
export const SERIE_MARTIN = 'Los casos de Martín'
/** Lo que va al guionista del video 3D en cada capítulo (reels-fabrica, action 'video' con universo 'escenario'). */
export const CONTEXTO_SERIE_MARTIN = `Capítulo de la serie «${SERIE_MARTIN}». El protagonista es siempre Martín, un tucumano de unos 40 años, ` +
  'con trabajo, familia y padres grandes: cada capítulo le pasa algo distinto (trabajo, familia, alquiler, jubilación ' +
  'de su mamá, un choque). Contalo con los seis pasos del capítulo, en ese orden. El cierre invita a seguir la cuenta ' +
  'para ver el próximo caso. Martín es un personaje de ficción: nunca digas que es un caso real ni un cliente del estudio.'

/**
 * Los seis pasos de un capítulo (06/12/2026, sacados de la corrección de Marco al capítulo del alquiler: el guion iba
 * del problema a la explicación y a un final de victoria; le faltaban la duda, el paso práctico y el matiz).
 */
export const PASOS_CAPITULO = [
  'Lo que le pasa a Martín, concreto: dónde, con quién y qué le dicen o le hacen.',
  'Lo que se lo complica: le piden algo (firmar un papel, aceptar, pagar, ir solo) o le dicen algo que lo confunde.',
  'La duda: qué siente o qué teme (no quiere quedar mal, tiene miedo de perder el trabajo, no sabe a quién creerle). Todavía no hace nada.',
  'Va al estudio: el abogado le pide la documentación, analiza su caso y le indica un paso práctico (pedirlo por escrito, no firmar, guardar los mensajes).',
  'La regla y su matiz: qué dice la norma, con los datos de la fuente, y la recomendación realista (el diálogo, un acuerdo, cuidar la relación, los plazos). Sin prometer resultados.',
  'Cierre: «Si te pasa algo parecido a Martín…» y la invitación a la primera consulta.',
] as const

/** Los pasos numerados de un material («1- …», «2) …», «3. …»), si tiene al menos cinco en orden; si no, null. */
export function pasosDeCapitulo(material: string): string[] | null {
  const pasos: string[] = []
  for (const linea of material.split('\n')) {
    const m = /^\s*(\d{1,2})\s*[-.)–:]\s*(.+)$/.exec(linea)
    if (m && Number(m[1]) === pasos.length + 1 && m[2].trim().length >= 8) pasos.push(m[2].trim())
  }
  return pasos.length >= 5 ? pasos : null
}

/** Texto de los pasos para la IA (el que propone y el guionista). */
export function reglaPasosCapitulo(): string {
  return PASOS_CAPITULO.map((p, i) => `${i + 1}- ${p}`).join('\n')
}

/**
 * Para el auditor (05/12/2026: frenó el primer capítulo por «reconstrucción inventada presentada como caso real»):
 * la serie es ficción declarada, como un ejemplo.
 */
export const FICCION_SERIE_MARTIN = `NOTA PARA LA AUDITORÍA: la pieza es un capítulo de la serie de ficción «${SERIE_MARTIN}». ` +
  'Martín es un personaje inventado que se presenta como tal (no es un cliente ni un caso real del estudio). Que ' +
  'consulte al estudio y haga lo que la norma le permite es parte del ejemplo, no un hecho que el material tenga que registrar.'

/** Un día de la semana tipo: una pieza del feed (y si es de la serie), el reel que graba Marco o nada. */
export type SlotFeed = { formato: FormatoPieza; serie?: Serie } | 'grabado' | null
/**
 * Semana tipo (05/12/2026, decidida por Marco para crecer con un feed prolijo), por día de la semana (0 = domingo):
 * lunes y viernes reel corto con su voz, martes y sábado un capítulo 3D de «Los casos de Martín», miércoles carrusel para
 * guardar, jueves el reel que graba Marco con el guion del sábado (no se propone), sábado reel corto y domingo libre.
 */
export const SEMANA_FEED: Record<number, SlotFeed> = {
  1: { formato: 'reel' },
  2: { formato: 'reel', serie: 'martin' },
  3: { formato: 'carrusel' },
  4: 'grabado',
  5: { formato: 'reel' },
  6: { formato: 'reel', serie: 'martin' },
  0: null,
}
/** Días de la semana sin feed (domingo): no se propone, no se programa solo y no avisa el control de día vacío. */
export function esDiaSinFeed(fecha: string): boolean {
  return SEMANA_FEED[diaSemana(fecha.slice(0, 10))] === null
}
/** Formatos para las propuestas a pedido que no dicen cuál (en orden). */
export const ORDEN_FEED: FormatoPieza[] = ['reel', 'carrusel', 'reel', 'publicacion', 'reel', 'carrusel', 'reel']
/**
 * Historias (desde 02/12/2026): un generador aparte, dos por día en dos turnos (mañana y tarde), con su propio lote
 * semanal (cron contenido-historias, action 'proponer' con tipo 'historias'). Solo Instagram (y Facebook cuando esté):
 * a TikTok y YouTube van solo los videos del feed.
 */
export const TURNOS_HISTORIA = ['10:00', '18:00'] as const
/** El turno de una hora (para saber si la mañana o la tarde de un día ya tiene historia). */
export function turnoHistoria(hora: string | null | undefined): string {
  return (hora ?? '10:00').slice(0, 5) < '14:00' ? TURNOS_HISTORIA[0] : TURNOS_HISTORIA[1]
}
export type TipoLote = 'feed' | 'historias'
/** Mezcla del lote semanal del feed (los días de la semana tipo que llevan propuesta). */
export const MEZCLA_LOTE: FormatoPieza[] = [1, 2, 3, 5, 6].map((d) => (SEMANA_FEED[d] as { formato: FormatoPieza }).formato)
/** Mezcla del lote semanal de historias: dos por día. */
export const MEZCLA_HISTORIAS: FormatoPieza[] = Array<FormatoPieza>(7 * TURNOS_HISTORIA.length).fill('historia')
/** Días que cubre un lote: 7 seguidos, fines de semana incluidos (el del sábado, de lunes a domingo). */
export const DIAS_LOTE = 7
/** Una propuesta sin respuesta en este lapso se descarta sola (también cuando su día ya pasó). */
export const DIAS_VENCE_PROPUESTA = 10
const HORA_DEFECTO: Record<FormatoPieza, string> = { carrusel: '12:00', reel: '19:00', publicacion: '12:00', historia: '10:00' }
/** Hora de cada formato cuando no hay otra: historias a la mañana, placas al mediodía, reels a la tarde. */
export function horaDefecto(f: FormatoPieza): string { return HORA_DEFECTO[f] }
const PLURAL: Record<FormatoPieza, string> = { carrusel: 'carruseles', reel: 'reels', publicacion: 'publicaciones', historia: 'historias' }

/** '4 reels, 2 carruseles, 1 publicación y 7 historias' */
export function describirMezcla(mezcla: FormatoPieza[]): string {
  const cuenta = new Map<FormatoPieza, number>()
  for (const f of mezcla) cuenta.set(f, (cuenta.get(f) ?? 0) + 1)
  const partes = [...cuenta.entries()].map(([f, n]) => `${n} ${n === 1 ? NOMBRE_FORMATO[f].nombre : PLURAL[f]}`)
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : (partes[0] ?? '')
}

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
  /** Cómo les fue a las publicaciones de Instagram (vista redes_resultados), para inclinar los temas. */
  resultados?: ResultadoPublicacion[]
  /** Lo que Marco descartó en los últimos 30 días con su motivo (contenido_propuestas / contenidos.motivo_descarte). */
  descartes?: { titulo: string; motivo: string }[]
}

/**
 * Formas de arrancar una pieza (el gancho de los primeros segundos o de la portada). Hasta diciembre de 2026 casi todo
 * abría con una pregunta («¿Te despidieron?»): el lote reparte estas formas y no repite ninguna en el feed salvo que
 * haya más piezas que formas; la pregunta, como mucho una vez por lote.
 */
export const GANCHOS: Record<string, string> = {
  dato: 'un dato concreto que sorprende, dicho en afirmativo (solo si el dato está en la fuente)',
  error: 'el error común que hace perder plata o un derecho',
  mito: 'mito y realidad: lo que cree la mayoría y lo que pasa de verdad',
  caso: 'una situación típica contada en tercera persona, sin nombres ni datos de nadie',
  lista: 'una cantidad concreta de cosas: «3 cosas que…», «2 papeles que…»',
  primero: 'qué hacer primero, en orden, cuando pasa algo',
  contraste: 'antes y después, o lo que conviene y lo que no',
  aviso: 'un aviso con fecha o urgencia, sin alarmar',
  pregunta: 'una pregunta directa a quien le pasa (como mucho una por lote)',
}
export type Gancho = keyof typeof GANCHOS

/** Motivos de descarte y qué hacer con cada uno en el lote siguiente. */
const LECTURA_MOTIVO: Record<string, string> = {
  tema: 'no quiso el tema: no lo propongas',
  repetido: 'le pareció repetido: no vuelvas sobre ese tema',
  texto: 'el tema servía pero no el texto: si lo retomás, con otro enfoque y otro arranque',
  imagen: 'no le gustó la imagen (no es por el tema)',
  momento: 'no era el momento (el tema puede volver más adelante)',
  otro: 'lo descartó',
}

const VACIAS = new Set(('a al ante con de del el en es la las lo los mas mi no o para por que se si sin su sus te tu un una y ya ' +
  'vos tenes tengo como cuando cual qué cómo cuándo esto eso este esta tus').split(' '))

/** Raíces (6 letras) de las palabras con peso de un título, sin acentos, signos ni palabras vacías: despido y despidieron cuentan igual. */
export function palabrasTema(t: string): Set<string> {
  return new Set(t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ')
    .split(/\s+/).filter((w) => w.length > 2 && !VACIAS.has(w)).map((w) => w.slice(0, 6)))
}

/** Dos temas cortos («mediación», «despido sin causa») son el mismo si las palabras de uno están en el otro. */
export function mismoTemaCorto(a: string, b: string): boolean {
  const x = palabrasTema(a), y = palabrasTema(b)
  if (x.size === 0 || y.size === 0) return false
  const [chico, grande] = x.size <= y.size ? [x, y] : [y, x]
  return [...chico].every((w) => grande.has(w))
}

/** Relleno: una pieza que solo recuerda que pueden escribir o consultar, sin nada concreto. */
export function esRelleno(material: string): boolean {
  const t = material.toLowerCase()
  return /^\s*(te recordamos|record(á|a)\s+que|no te olvides)/.test(t) && /escrib|consult|mensaje/.test(t) && t.length < 260
}

/** Dos títulos hablan de lo mismo si comparten la mitad o más de sus palabras con peso (al menos dos). */
export function mismoTema(a: string, b: string): boolean {
  const x = palabrasTema(a), y = palabrasTema(b)
  if (x.size === 0 || y.size === 0) return false
  let comunes = 0
  for (const w of x) if (y.has(w)) comunes++
  return comunes >= 2 && comunes / Math.min(x.size, y.size) >= 0.5
}

/** Una publicación con sus números (los que haya: sin el permiso de métricas, solo me gusta y comentarios). */
export interface ResultadoPublicacion {
  tema: string
  tipo: string | null
  vistas: number | null
  alcance: number | null
  me_gusta: number | null
  comentarios: number | null
  guardados: number | null
  compartidos: number | null
}

/**
 * Puntaje para comparar publicaciones: con alcance, el alcance más los guardados y compartidos (lo que más hace crecer
 * la cuenta); sin él, me gusta y comentarios.
 */
export function puntajeResultado(r: ResultadoPublicacion): number {
  if (r.alcance != null || r.vistas != null) {
    return (r.alcance ?? r.vistas ?? 0) + 10 * ((r.guardados ?? 0) + (r.compartidos ?? 0)) + 3 * (r.comentarios ?? 0)
  }
  return (r.me_gusta ?? 0) + 3 * (r.comentarios ?? 0)
}

/** Las mejores y las peores (sin historias, que no se comparan con el feed). Con menos de 4, no hay comparación. */
export function rankingResultados(rs: ResultadoPublicacion[], mejores = 5, peores = 3): { mejores: ResultadoPublicacion[]; peores: ResultadoPublicacion[] } {
  const feed = rs.filter((r) => r.tipo !== 'historia' && r.tema.trim() && (r.me_gusta != null || r.alcance != null || r.vistas != null))
  if (feed.length < 4) return { mejores: [], peores: [] }
  const orden = [...feed].sort((a, b) => puntajeResultado(b) - puntajeResultado(a))
  const m = orden.slice(0, Math.min(mejores, Math.ceil(orden.length / 2)))
  const p = orden.slice(m.length).slice(-peores)
  return { mejores: m, peores: p }
}

function lineaResultado(r: ResultadoPublicacion): string {
  const nums = r.alcance != null || r.vistas != null
    ? [`alcance ${r.alcance ?? r.vistas}`, r.guardados != null ? `${r.guardados} guardados` : '', r.compartidos != null ? `${r.compartidos} compartidos` : '']
    : [`${r.me_gusta ?? 0} me gusta`, r.comentarios ? `${r.comentarios} comentarios` : '']
  return `${r.tipo ?? 'publicación'}: «${r.tema.slice(0, 110)}» (${nums.filter(Boolean).join(', ')})`
}

export interface PropuestaIA {
  formato: FormatoPieza
  titulo: string
  material: string
  por_que: string
  fuente: string
  con_voz: boolean
  /** Capítulo de la serie (formato reel, se fabrica como video 3D del Escenario). */
  serie: Serie | null
  /** Mundo de color del día («¿Es legal si…?» o «Archivo»): formato reel, se fabrica como video de ese universo. */
  mundo?: Acento | null
  publicar_el: string
  publicar_hora: string
  busqueda: string
  busqueda_en: string
  /** Cómo arranca la pieza (GANCHOS) y la frase de arranque sugerida; van al final del material. */
  gancho: Gancho | null
  arranque: string
}

const NOMBRES_DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

export function diaSemana(fecha: string): number {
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

/** Los próximos `cantidad` días corridos desde mañana (fines de semana incluidos). */
export function proximosDias(hoy: string, cantidad: number): string[] {
  return diasDesde(sumarDias(hoy, 1), cantidad)
}

/** `cantidad` días corridos desde `inicio` (incluido). */
export function diasDesde(inicio: string, cantidad: number): string[] {
  return Array.from({ length: cantidad }, (_, i) => sumarDias(inicio, i))
}

/**
 * Temporada de «Los casos de Martín» (05/12/2026): varios capítulos de una vez, uno por cada martes y sábado libre
 * desde mañana (`conCapitulo`: días que ya tienen capítulo programado o propuesto). Se aprueban juntos y la cola los
 * fabrica y los programa solos para su día.
 */
export const TEMPORADA_MAX = 12
export function diasDeTemporada(hoy: string, cantidad: number, conCapitulo: Set<string> = new Set()): string[] {
  const n = Math.max(1, Math.min(TEMPORADA_MAX, Math.floor(cantidad) || 1))
  const out: string[] = []
  for (let i = 1; i <= 120 && out.length < n; i++) {
    const f = sumarDias(hoy, i)
    const slot = SEMANA_FEED[diaSemana(f)]
    if (slot && slot !== 'grabado' && slot.serie && !conCapitulo.has(f)) out.push(f)
  }
  return out
}
export function planTemporada(dias: string[]): PlanLote {
  return { feed: dias.map((fecha) => ({ fecha, formato: 'reel' as FormatoPieza, serie: 'martin' as Serie })), historias: [] }
}
/**
 * El número de capítulo por su día de salida (22/12/2026: contaba los ya creados, y una temporada aprobada junta salía
 * entera como «CAP. 8»).
 */
export function numeroDeCapitulo(filas: { contenido_id: string | null; publicar_el: string | null }[], id: string): number {
  const mia = filas.find((f) => f.contenido_id === id)
  if (!mia?.publicar_el) return filas.filter((f) => f.contenido_id !== id && f.publicar_el).length + 1
  return filas.filter((f) => f.contenido_id !== id && f.publicar_el && f.publicar_el < mia.publicar_el!).length + 1
}
/** Lo que se agrega al mensaje de la IA en una temporada. */
export function bloqueTemporada(capitulosHechos: string[], temas = ''): string {
  return ['', `TEMPORADA DE «${SERIE_MARTIN}»: todas las piezas son capítulos (formato "serie3d"), uno por día de la lista.`,
    'Cada capítulo, un problema distinto de Martín y de áreas variadas (laboral, previsional, familia con sus hijos y sus padres grandes, consumidor, alquileres, tránsito, sucesiones, penal). Que se entiendan en cualquier orden y sin repetir los temas de los capítulos ya hechos.',
    capitulosHechos.length ? `Capítulos ya hechos o propuestos (no repetir):\n${capitulosHechos.map((t) => `- ${t}`).join('\n')}` : '',
    temas ? `Temas que pidió Marco (respetalos primero):\n${temas}` : '',
  ].filter(Boolean).join('\n')
}

/**
 * Días del lote. El del fin de semana (cron del sábado, o pedido un sábado o domingo) cubre la semana que viene, de
 * lunes a domingo, así Marco revisa todo junto el fin de semana. Pedido en la semana, de mañana al domingo.
 */
export function diasDelLote(hoy: string, semanaQueViene: boolean): string[] {
  const d = diaSemana(hoy)
  if (semanaQueViene || d === 6 || d === 0) return diasDesde(sumarDias(hoy, d === 0 ? 1 : 8 - d), DIAS_LOTE)
  return diasDesde(sumarDias(hoy, 1), 7 - d)
}

/** Qué va en el lote: una pieza del feed por día (con el formato que le toca en ORDEN_FEED) o dos historias por día. */
export interface PlanLote {
  /** `hora`: cuando Marco la pidió (propuestas a pedido); si no, la que proponga la IA o la del formato. */
  feed: { fecha: string; formato: FormatoPieza; hora?: string; serie?: Serie; mundo?: Acento }[]
  historias: { fecha: string; hora: string }[]
}

/**
 * El plan sin lo que ya está ocupado (aprobado, publicado o propuesta pendiente): días del feed y turnos de historia
 * ('2026-12-08 10:00'). `tipo` arma solo el feed o solo las historias.
 */
export function planLote(
  dias: string[], ocupadosFeed: Set<string> = new Set(), ocupadosHistorias: Set<string> = new Set(), tipo: TipoLote = 'feed',
  /** El mundo de cada día (mundos-core.ts, mundosDeDias): los de color van con su mundo y el de Marco no se propone. */
  mundos: Record<string, Mundo> = {},
  /** Los días de Marco llevan un reel de respaldo (22/12/2026: sin su video quedaban vacíos); si manda el suyo, lo corre. */
  respaldoMarco = false,
): PlanLote {
  return {
    feed: tipo !== 'feed' ? [] : dias.flatMap((fecha) => {
      const slot = SEMANA_FEED[diaSemana(fecha)]
      if (!slot || ocupadosFeed.has(fecha)) return []
      if (slot === 'grabado' || mundos[fecha] === 'marco') return respaldoMarco ? [{ fecha, formato: 'reel' as FormatoPieza }] : []
      const m = mundos[fecha]
      return [{ fecha, ...slot, ...(!slot.serie && (m === 'eslegal' || m === 'archivo') ? { mundo: m } : {}) }]
    }),
    historias: tipo !== 'historias' ? [] : dias.flatMap((fecha) => TURNOS_HISTORIA.map((hora) => ({ fecha, hora })))
      .filter((x) => !ocupadosHistorias.has(`${x.fecha} ${x.hora}`)),
  }
}

/** Cuántos capítulos de la serie lleva el plan. */
export function capitulosDePlan(plan: PlanLote): number {
  return plan.feed.filter((x) => x.serie).length
}

export function mezclaDePlan(plan: PlanLote): FormatoPieza[] {
  return [...plan.feed.map((x) => x.formato), ...plan.historias.map((): FormatoPieza => 'historia')]
}

/** 'jue 4/12 10:00' */
export function diaCorto(fecha: string | null | undefined, hora?: string | null): string {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}/.test(fecha)) return 'sin fecha'
  const [, m, d] = fecha.slice(0, 10).split('-').map(Number)
  return `${NOMBRES_DIA[diaSemana(fecha.slice(0, 10))]} ${d}/${m}${hora ? ` ${hora.slice(0, 5)}` : ''}`
}

export function propuestasSystem(mezcla: FormatoPieza[] = MEZCLA_LOTE, capitulos = 0, acentos: Acento[] = []): string {
  const reelsSueltos = [...mezcla]
  for (let i = 0; i < capitulos + acentos.length; i++) reelsSueltos.splice(reelsSueltos.indexOf('reel'), 1)
  const lista = [capitulos ? `${capitulos} ${capitulos === 1 ? 'capítulo' : 'capítulos'} de «${SERIE_MARTIN}» (formato "serie3d")` : '',
    ...acentos.map((a) => `1 «${MUNDOS[a].nombre}» (formato "${a}")`),
    describirMezcla(reelsSueltos)].filter(Boolean).join(', ')
  return `Sos el responsable de contenidos de Instagram del Estudio Jurídico Marco Rossi (Tucumán, Argentina: derecho laboral, previsional, civil, familia y penal). Proponés ${mezcla.length} piezas para los días que indica el mensaje: ${mezcla.every((f) => f === 'historia') ? 'solo historias, dos por día (una a la mañana y otra a la tarde), distintas entre sí' : 'una del feed por día'}, para que la cuenta crezca. Ninguna se hace hasta que Marco la confirma, así que cada propuesta tiene que dejar claro qué se va a publicar.

Formatos:
- carrusel: un tema con 2 a 5 puntos distintos (portada, una placa por punto, cierre).
- reel: un dato o aviso corto en video vertical; con voz si una locución suma.
- publicacion: una placa con un solo dato o aviso.
- historia: aviso corto, recordatorio o servicio del estudio; dura 24 horas.
- serie3d: capítulo de la serie «${SERIE_MARTIN}», video 3D de 45 a 90 segundos con voz. Martín es siempre el mismo: un tucumano de unos 40 años con trabajo, familia y padres grandes, y en cada capítulo le pasa algo distinto. El "material" es el capítulo en SEIS PASOS NUMERADOS, uno por línea («1- …» a «6- …»), en 400 a 850 caracteres, con esta estructura:\n${reglaPasosCapitulo()}\nMarco aprueba el capítulo leyendo esos pasos y el video se hace con ellos sin otra aprobación: que cada paso diga exactamente lo que va a pasar y decir, con los datos de la fuente copiados tal cual en el paso 5. Es la pieza más vista de la semana: elegí temas que le pasan a mucha gente y se entienden con una historia. "busqueda" no se usa.
- eslegal: video «¿Es legal si…?» con muñequitos de palito, de 30 a 60 segundos con voz. Una situación de todos los días que la gente se pregunta (en el súper, el trabajo, el alquiler, la calle, internet). El "material" va en SEIS PASOS NUMERADOS, uno por línea: 1- la pregunta «¿Es legal si…?»; 2- el caso concreto; 3- las dudas que tiene la persona; 4- «Depende…» y de qué depende, con los datos de la fuente tal cual; 5- «consultá a un abogado» y por qué; 6- el estudio puede ayudar. "busqueda" no se usa.
- archivo: video «Archivo», collage de época de 45 a 75 segundos con voz: el origen de una institución o un derecho, de dónde viene una palabra jurídica (salario, testamento, abogado) o la fecha de un derecho o un código. Solo hechos conocidos; lo discutido va como «se suele decir». Cierra con una pregunta a quien mira que lo lleve a su propio caso. "material": de 300 a 700 caracteres con lo que cuenta, en orden. "busqueda" no se usa.

Este lote lleva: ${lista}.

Reglas:
- Los datos concretos (plazos, montos, porcentajes, artículos, requisitos) salen SOLO de los artículos aprobados y de las notas de la web que vienen en el mensaje: copialos tal cual en "material". Si una propuesta sale de los temas de las consultas, de una idea del equipo sin respaldo o de una fecha, no pongas cifras, plazos ni artículos: que sea de orientación (qué hacer, qué juntar, cuándo consultar) o de servicio del estudio.
- No repitas temas de la lista de publicaciones recientes ni entre las propuestas del lote, ni con otras palabras: si el tema es el mismo (despido sin causa, indemnización por despido), es repetido. Variá las áreas a lo largo de la semana.
- Si el mensaje trae lo que Marco descartó, hacé lo que dice cada motivo.
- Cada propuesta arranca de una forma distinta (campo "gancho"). Formas: ${Object.entries(GANCHOS).map(([k, v]) => `${k} (${v})`).join('; ')}. En el feed no repitas una forma mientras queden otras sin usar; "pregunta", como mucho una vez en todo el lote. En "arranque" escribí la primera frase de la pieza con esa forma (hasta 10 palabras), que no repita el título.
- Cada propuesta habla de una situación que le pasa a una persona (la despidieron, le llegó una citación, le aumentaron el alquiler), no de una institución o una doctrina: nada de temas abstractos o técnicos (tutela urgente, medidas cautelares en general, plazos procesales, doctrina); eso va a LinkedIn, no a Instagram.
- Un tema, una sola pieza: en el lote, cada tema aparece una vez (dos historias sobre mediación, o una historia y un reel sobre despido, son el mismo tema). El campo "tema" lo nombra en 1 a 3 palabras ("mediación", "despido sin causa", "alquiler").
- Nada de relleno: ninguna pieza que solo recuerde que pueden escribirnos o pedir una consulta. Una historia de servicio del estudio, como mucho una por lote y con algo concreto (cómo es la primera consulta, qué traer, los días de la feria).
- Los reels y los carruseles son los que llegan a gente nueva: que den ganas de mandárselos a alguien ("esto le sirve a quien lo despidieron"). Las historias acompañan a quien ya sigue la cuenta: avisos cortos, recordatorios, un dato útil, servicio del estudio, detrás de escena o una pregunta para la caja de preguntas. Las de la mañana, más informativas; las de la tarde, más cercanas (pregunta, recordatorio, servicio).
- Nada de casos de clientes ni datos de personas. Tono claro, cercano y profesional, en castellano argentino (vos).
- Usá el calendario argentino cuando venga al caso (aguinaldo, vacaciones, feria judicial de enero, fin de año, aumentos de jubilaciones), sin inventar fechas exactas que no estén en el material.
- Si el mensaje trae cómo les fue a las publicaciones, inclinate por los temas y enfoques de las que mejor anduvieron: al menos la mitad de los reels y carruseles van por ahí, con otro ángulo o un tema vecino (no el mismo). Evitá los enfoques de las que peor anduvieron.
- con_voz: true solo en reels o historias donde una voz que lo lea suma (en serie3d, siempre true).
- Los carruseles son para guardar: una guía, checklist, plazos o pasos que alguien quiera tener a mano; el cierre invita a guardarlo o mandárselo a quien lo necesite.
- Si el lote lleva dos capítulos de la serie, que sean de áreas distintas entre sí y con el resto del lote.

Devolvé SOLO un JSON: {"propuestas": [{
  "formato": "carrusel" | "reel" | "publicacion" | "historia" | "serie3d" | "eslegal" | "archivo",
  "titulo": "el tema en hasta 8 palabras",
  "tema": "el tema en 1 a 3 palabras, para no repetirlo en el lote",
  "material": "40 a 700 caracteres (en serie3d, los seis pasos numerados): lo que tiene que decir la pieza, con los datos de la fuente. En un carrusel, un punto por línea",
  "por_que": "una línea para Marco: por qué conviene publicarla ahora",
  "fuente": "Artículo: <título>" | "Nota web: <título>" | "Consultas: <tema>" | "Búsquedas: <la búsqueda>" | "Idea del equipo: <título>" | "Fecha: <cuál>" | "Servicio del estudio",
  "con_voz": true | false,
  "publicar_hora": "HH:MM entre 09:00 y 20:00 (el día lo reparte el sistema)",
  "busqueda": "2 a 4 palabras en español para el fondo de stock: algo visual y neutro, sin personas reconocibles ni marcas",
  "busqueda_en": "la misma búsqueda en inglés",
  "gancho": "${Object.keys(GANCHOS).join('" | "')}",
  "arranque": "la primera frase de la pieza, hasta 10 palabras"
}]}`
}

function bloque(titulo: string, items: MaterialFuente[]): string {
  if (!items.length) return `${titulo}: (ninguno)`
  return `${titulo}:\n${items.map((m, i) => `${i + 1}. ${m.titulo}\n${m.texto}`).join('\n\n')}`
}

/**
 * Los días y turnos del plan que quedaron sin propuesta (22/12/2026: el filtro de temas repetidos sacaba una pieza y el
 * día quedaba vacío sin que nadie se enterara). Con eso 'proponer' le pide a la IA reemplazos una vez más.
 */
export function faltanteDelPlan(plan: PlanLote, propuestas: { formato: string; publicar_el: string; publicar_hora: string }[]): PlanLote {
  const feed = new Set(propuestas.filter((p) => p.formato !== 'historia').map((p) => p.publicar_el))
  const historias = new Set(propuestas.filter((p) => p.formato === 'historia').map((p) => `${p.publicar_el} ${p.publicar_hora}`))
  return {
    feed: plan.feed.filter((x) => !feed.has(x.fecha)),
    historias: plan.historias.filter((x) => !historias.has(`${x.fecha} ${x.hora}`)),
  }
}
/** Lo que se agrega al mensaje de la IA cuando se piden reemplazos. */
export function bloqueReemplazos(evitar: string[]): string {
  return `\n\nREEMPLAZOS: faltan piezas porque las anteriores repetían un tema. Proponé temas de otra área, distintos de todos estos:\n${evitar.map((t) => `- ${t}`).join('\n')}`
}

export function propuestasMensaje(f: FuentesPropuestas, dias?: string[]): string {
  const lista = dias?.length ? dias : proximosDias(f.hoy, DIAS_LOTE)
  return [
    `Hoy es ${diaCorto(f.hoy)} (${f.hoy}). El lote cubre del ${diaCorto(lista[0])} al ${diaCorto(lista[lista.length - 1])}.`,
    bloque('Artículos aprobados de Editorial (fuente de datos)', f.articulos),
    bloque('Notas publicadas en la web (fuente de datos)', f.notas),
    bloque('Ideas del equipo cargadas en Contenidos (sin verificar)', f.ideas),
    f.temasConsultas.length
      ? `Temas de las consultas de los últimos 30 días: ${f.temasConsultas.map((t) => `${t.tema} (${t.n})`).join(', ')}.`
      : 'Temas de las consultas: (sin datos)',
    f.recientes.length ? `Publicado o propuesto hace poco (no repetir):\n- ${f.recientes.join('\n- ')}` : '',
    bloqueResultados(f.resultados ?? []),
    bloqueDescartes(f.descartes ?? []),
  ].filter(Boolean).join('\n\n')
}

function bloqueDescartes(ds: { titulo: string; motivo: string }[]): string {
  if (!ds.length) return ''
  return `Lo que Marco descartó en los últimos 30 días:\n- ${ds.slice(0, 25)
    .map((d) => `«${d.titulo.slice(0, 100)}»: ${LECTURA_MOTIVO[d.motivo] ?? LECTURA_MOTIVO.otro}`).join('\n- ')}`
}

function bloqueResultados(rs: ResultadoPublicacion[]): string {
  const { mejores, peores } = rankingResultados(rs)
  if (!mejores.length) return ''
  return [
    'Cómo les fue a las publicaciones de Instagram (para elegir temas y enfoques):',
    `Las que mejor anduvieron:\n- ${mejores.map(lineaResultado).join('\n- ')}`,
    peores.length ? `Las que peor anduvieron:\n- ${peores.map(lineaResultado).join('\n- ')}` : '',
  ].filter(Boolean).join('\n')
}

function sinEmojis(s: string): string {
  return s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/[ \t]+/g, ' ').trim()
}

/**
 * Valida lo que devolvió la IA (formatos conocidos, material que alcance, sin títulos repetidos) y reparte los días
 * según el plan (por defecto, 7 desde mañana): una del feed por día con el formato que le toca (si la IA trae otra
 * mezcla, la que haya) y una historia por día. La hora es la que pidió la IA si cae entre 09:00 y 20:00; si no, la de cada formato.
 */
export function validarPropuestas(
  crudo: string | null, hoy: string, plan: PlanLote = planLote(proximosDias(hoy, DIAS_LOTE)),
  /** Títulos publicados o propuestos hace poco, y descartados por tema o repetidos: lo que hable de lo mismo se saca. */
  evitar: string[] = [],
): { ok: true; propuestas: PropuestaIA[] } | { ok: false; motivo: string } {
  const mezcla = mezclaDePlan(plan)
  if (!crudo) return { ok: false, motivo: 'La IA no respondió' }
  let j: unknown
  try { j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return { ok: false, motivo: 'La IA no devolvió JSON' } }
  const lista = Array.isArray((j as { propuestas?: unknown })?.propuestas) ? (j as { propuestas: unknown[] }).propuestas : []
  const maxCapitulos = capitulosDePlan(plan)
  const maxAcentos = plan.feed.filter((x) => x.mundo).length
  const maxFeed = mezcla.filter((f) => f !== 'historia').length - maxCapitulos - maxAcentos
  const maxHistorias = mezcla.length - maxFeed - maxCapitulos
  const capitulos: Omit<PropuestaIA, 'publicar_el'>[] = []
  const acentos: Omit<PropuestaIA, 'publicar_el'>[] = []
  const titulos = new Set<string>()
  const temas: string[] = []
  const feed: Omit<PropuestaIA, 'publicar_el'>[] = []
  const historias: Omit<PropuestaIA, 'publicar_el'>[] = []

  for (const crudoP of lista) {
    if (!crudoP || typeof crudoP !== 'object') continue
    const o = crudoP as Record<string, unknown>
    const crudoFormato = String(o.formato ?? '').toLowerCase().replace('publicación', 'publicacion').replace(/[^a-z0-9]/g, '')
    const serie: Serie | null = crudoFormato === 'serie3d' || crudoFormato === 'serie' ? 'martin' : null
    const mundo: Acento | null = crudoFormato === 'eslegal' || crudoFormato === 'archivo' ? crudoFormato : null
    const formato = serie || mundo ? 'reel' : crudoFormato
    if (!esFormato(formato)) continue
    const destino = serie ? capitulos : mundo ? acentos : formato === 'historia' ? historias : feed
    if (destino.length >= (serie ? maxCapitulos : mundo ? maxAcentos : formato === 'historia' ? maxHistorias : maxFeed)) continue
    const titulo = sinEmojis(String(o.titulo ?? '')).slice(0, 80)
    const material = sinEmojis(String(o.material ?? '').replace(/\r/g, '')).slice(0, 900)
    if (!titulo || material.length < 40) continue
    const clave = titulo.toLowerCase()
    if (titulos.has(clave)) continue
    if ([...titulos, ...evitar].some((t) => mismoTema(titulo, t))) continue
    if (esRelleno(material)) continue
    // Un tema, una pieza (06/12/2026: dos historias sobre mediación y dos sobre medidas urgentes en el mismo lote).
    const tema = sinEmojis(String(o.tema ?? '')).slice(0, 40)
    if (tema && temas.some((t) => mismoTemaCorto(tema, t))) continue
    if (tema) temas.push(tema)
    titulos.add(clave)
    const ganchoCrudo = String(o.gancho ?? '').toLowerCase().trim()
    const gancho = (ganchoCrudo in GANCHOS ? ganchoCrudo : null) as Gancho | null
    const arranque = sinEmojis(String(o.arranque ?? '')).replace(/\s+/g, ' ').slice(0, 120)
    const horaCruda = String(o.publicar_hora ?? '').slice(0, 5)
    const hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(horaCruda) && horaCruda >= '09:00' && horaCruda <= '20:00'
      ? horaCruda
      : HORA_DEFECTO[formato]
    destino.push({
      formato,
      titulo,
      material,
      por_que: sinEmojis(String(o.por_que ?? '')).slice(0, 300),
      fuente: sinEmojis(String(o.fuente ?? '')).slice(0, 160) || 'Servicio del estudio',
      con_voz: serie || mundo ? true : esVideo(formato) && o.con_voz === true,
      serie,
      mundo,
      publicar_hora: hora,
      busqueda: sinEmojis(String(o.busqueda ?? '')).slice(0, 60) || 'oficina documentos',
      busqueda_en: sinEmojis(String(o.busqueda_en ?? '')).slice(0, 60) || 'office documents',
      gancho,
      arranque,
    })
  }
  if (!feed.length && !historias.length && !capitulos.length && !acentos.length) return { ok: false, motivo: 'La IA no devolvió propuestas que sirvan' }

  // Feed: cada día lleva el formato que le toca en el plan si la IA trajo uno; si no, el que quede.
  const out: PropuestaIA[] = []
  const libres = [...feed]
  // Los días de la serie llevan un capítulo (si la IA no trajo, un reel suelto); los demás, lo que no es de la serie.
  for (const slot of plan.feed) {
    const k = slot.mundo ? acentos.findIndex((x) => x.mundo === slot.mundo) : -1
    const p = slot.serie && capitulos.length ? capitulos.shift()! : k >= 0 ? acentos.splice(k, 1)[0] : (() => {
      if (!libres.length) return null
      const k = libres.findIndex((x) => x.formato === slot.formato)
      return libres.splice(k >= 0 ? k : 0, 1)[0]
    })()
    if (!p) continue
    out.push({ ...p, publicar_el: slot.fecha, ...(slot.hora ? { publicar_hora: slot.hora } : {}) })
  }
  for (const [i, p] of historias.entries()) {
    if (i >= plan.historias.length) break
    out.push({ ...p, publicar_el: plan.historias[i].fecha, publicar_hora: plan.historias[i].hora })
  }
  // Por día, primero la historia (sale a la mañana) y después el feed.
  out.sort((x, y) => x.publicar_el.localeCompare(y.publicar_el) || x.publicar_hora.localeCompare(y.publicar_hora))
  return { ok: true, propuestas: out }
}

/** Texto de una propuesta para Telegram (cabe en el pie de una foto: hasta 1024 caracteres). */
export function textoTelegramPropuesta(
  p: Pick<PropuestaIA, 'formato' | 'titulo' | 'material' | 'por_que' | 'fuente' | 'con_voz' | 'publicar_el' | 'publicar_hora'> & { serie?: string | null; mundo?: string | null; id?: string | null; aviso_juridico?: string | null },
  i: number, total: number,
): string {
  // Formato único de los avisos (aviso-core.ts): PROPUESTA · Reel · #A1B2 / título / estado / detalle.
  const formato = p.serie ? `Capítulo 3D de «${SERIE_MARTIN}»` : p.mundo === 'eslegal' || p.mundo === 'archivo' ? `Video «${MUNDOS[p.mundo].nombre}»` : `${NOMBRE_FORMATO[p.formato].nombre[0].toUpperCase()}${NOMBRE_FORMATO[p.formato].nombre.slice(1)}${p.con_voz ? ' con voz' : ''}`
  const cuerpo = textoAviso({
    tipo: 'propuesta', formato, id: p.id, titulo: p.titulo,
    estado: `Espera tu OK · ${i}/${total} · para el ${diaCorto(p.publicar_el, p.publicar_hora)}`,
    lineas: [p.aviso_juridico ? `CITA A REVISAR: ${p.aviso_juridico}` : '', p.material, p.por_que ? `Por qué: ${p.por_que}` : '', `Fuente: ${p.fuente}`],
  })
  return cuerpo.length <= 1000 ? cuerpo : `${cuerpo.slice(0, 997)}…`
}

// ── Propuestas a pedido (02/12/2026): «hacé propuestas para el 5, 6 y 7 a las 10 y a las 18, que hablen de…» ─────

/** Lo que se entendió del pedido libre de Marco (por Telegram con /propuestas o en Contenidos). */
export interface PedidoPropuestas {
  piezas: { fecha: string; hora: string | null; formato: FormatoPieza | null }[]
  temas: string
}

export const PEDIDO_MAX_PIEZAS = 21

/** Instrucciones para leer el pedido (fechas, horas, formatos y temas) con un modelo liviano. */
export function pedidoSystem(hoy: string): string {
  return `Leés un pedido de Marco para armar propuestas de publicaciones de Instagram y devolvés qué piezas pide.
Hoy es ${diaCorto(hoy)} (${hoy}, zona horaria de Argentina). Una fecha sin mes ("el 5") es la próxima con ese día desde hoy (si ya pasó este mes, la del mes que viene). "Mañana", "el lunes", "la semana que viene" se cuentan desde hoy. Nunca una fecha anterior a hoy.
- Si da días y horas, va una pieza por cada día y cada hora ("el 5 y el 6 a las 10 y a las 18" = 4 piezas).
- Si da días sin hora, una pieza por día con hora null. Si pide una cantidad ("tres reels para el viernes"), esa cantidad.
- formato: "reel", "carrusel", "publicacion" o "historia" si lo dice; si no, null.
- temas: lo que quiere que traten, con sus palabras (una línea por tema si son varios). Si no dice, cadena vacía.
- Como máximo ${PEDIDO_MAX_PIEZAS} piezas.
Devolvé SOLO un JSON: {"piezas": [{"fecha": "YYYY-MM-DD", "hora": "HH:MM" o null, "formato": ... o null}], "temas": "..."}`
}

/** Valida lo que devolvió la IA al leer el pedido. */
export function leerPedido(crudo: string | null, hoy: string): PedidoPropuestas | null {
  if (!crudo) return null
  let j: { piezas?: unknown; temas?: unknown }
  try { j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return null }
  const piezas = (Array.isArray(j.piezas) ? j.piezas : []).flatMap((x) => {
    const o = (x ?? {}) as { fecha?: unknown; hora?: unknown; formato?: unknown }
    const fecha = String(o.fecha ?? '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha < hoy) return []
    const h = String(o.hora ?? '')
    const hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(h) ? h : null
    const f = String(o.formato ?? '').toLowerCase().replace('publicación', 'publicacion')
    return [{ fecha, hora, formato: esFormato(f) ? f as FormatoPieza : null }]
  }).slice(0, PEDIDO_MAX_PIEZAS)
  if (!piezas.length) return null
  return { piezas, temas: String(j.temas ?? '').trim().slice(0, 2000) }
}

/** El plan del pedido: lo que dice historia va como historia (sin hora, al turno de la mañana); el resto, al feed. */
export function planDePedido(p: PedidoPropuestas): PlanLote {
  const feed: PlanLote['feed'] = []
  const historias: PlanLote['historias'] = []
  for (const [i, x] of p.piezas.entries()) {
    if (x.formato === 'historia') historias.push({ fecha: x.fecha, hora: x.hora ?? TURNOS_HISTORIA[0] })
    else feed.push({ fecha: x.fecha, formato: x.formato ?? ORDEN_FEED[i % ORDEN_FEED.length], ...(x.hora ? { hora: x.hora } : {}) })
  }
  return { feed, historias }
}

/** Lo que se agrega al mensaje de la IA para que priorice lo que pidió Marco. */
export function bloquePedido(pedido: string, temas: string): string {
  return ['', 'PEDIDO DE MARCO (manda sobre todo lo demás: respetá los temas y el enfoque que pide):', '<<<', pedido.slice(0, 3000), '>>>',
    temas ? `Temas pedidos:\n${temas}` : ''].filter(Boolean).join('\n')
}

/** Resumen para confirmar lo que se entendió: «4 piezas: vie 5/12 10:00, vie 5/12 18:00…». */
export function resumenPedido(p: PedidoPropuestas): string {
  const lista = p.piezas.map((x) => `${diaCorto(x.fecha, x.hora)}${x.formato ? ` (${NOMBRE_FORMATO[x.formato].nombre})` : ''}`)
  return `${p.piezas.length} ${p.piezas.length === 1 ? 'pieza' : 'piezas'}: ${lista.join(', ')}${p.temas ? `. Temas: ${p.temas.replace(/\n/g, '; ')}` : ''}`
}
