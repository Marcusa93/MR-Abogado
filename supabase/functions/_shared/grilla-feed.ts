// Control de la grilla del perfil (05/12/2026). La semana tipo tiene 6 publicaciones del feed (lunes a sábado) y el
// perfil 3 columnas: cada semana ocupa dos filas justas y los capítulos de «Los casos de Martín» (martes y viernes)
// caen siempre en la columna del medio. Una pieza de más o de menos corre todo un lugar desde ahí para atrás. Este
// módulo revisa la semana contra la plantilla (SEMANA_FEED) y le avisa a Marco por Telegram con cómo arreglarlo.
//
// revisarSemana es pura (la prueba vitest); avisoGrilla corre en instagram-programados a las 18:00 AR:
//   - todos los días, lo que rompe la grilla hoy (algo subido fuera del plan) o mañana (una pieza de más, en domingo
//     o un capítulo fuera de su día), con «No publicar» para lo programado;
//   - los domingos, la semana que viene entera (días vacíos, días con dos piezas, capítulos).
// A mano: instagram-programados con { "grilla": "semana" | "dia", "sin_enviar": true } (no publica nada).

import { ahoraEnArgentina, sumarDias } from './instagram.ts'
import { NOMBRE_FORMATO, esFormato } from './historias-core.ts'
import { diaCorto, diaSemana, SEMANA_FEED } from './propuestas-core.ts'
import { type Aviso, type BotonTg, botonVer, codigo, textoAviso } from './aviso-core.ts'

// deno-lint-ignore no-explicit-any
type Admin = any
const env = (k: string) => (globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k)

export interface PiezaGrilla {
  id?: string
  fecha: string
  formato: string
  titulo?: string
  serie?: string | null
  /** Ya salió (publicada, desde el sistema o subida desde el celular). */
  publicada?: boolean
  /** Subida desde el celular, fuera del sistema. */
  fuera?: boolean
  /** Propuesta que todavía no es pieza (espera el OK de Marco o se está fabricando): ocupa su día. */
  propuesta?: boolean
}
export type TipoProblema = 'falta' | 'sobra' | 'domingo' | 'capitulo_fuera' | 'sin_capitulo'
export interface ProblemaGrilla { tipo: TipoProblema; fecha: string; texto: string; pieza?: PiezaGrilla }

const nombre = (p: PiezaGrilla) => {
  const n = esFormato(p.formato) ? NOMBRE_FORMATO[p.formato].nombre : 'publicación'
  const cod = codigo(p.id)
  return `${n[0].toUpperCase()}${n.slice(1)}${p.propuesta ? ' (propuesta)' : ''}${p.titulo ? ` «${p.titulo}»` : ''}${cod ? ` ${cod}` : ''}`
}

/** El lunes de la semana de esa fecha. */
export function lunesDe(fecha: string): string {
  const d = diaSemana(fecha)
  return sumarDias(fecha, d === 0 ? -6 : 1 - d)
}

/**
 * Revisa una semana (de lunes a domingo) contra la plantilla. Con dos piezas el mismo día, se queda la que encaja con
 * el día (el capítulo en martes y viernes; lo publicado antes que lo programado) y la otra es la que sobra.
 */
export function revisarSemana(lunes: string, piezas: PiezaGrilla[]): ProblemaGrilla[] {
  const problemas: ProblemaGrilla[] = []
  for (let i = 0; i < 7; i++) {
    const fecha = sumarDias(lunes, i)
    const slot = SEMANA_FEED[diaSemana(fecha)]
    const delDia = piezas.filter((p) => p.fecha.slice(0, 10) === fecha)
    const esSerie = !!(slot && slot !== 'grabado' && slot.serie)
    if (slot === null) {
      for (const p of delDia) problemas.push({ tipo: 'domingo', fecha, pieza: p, texto: `${diaCorto(fecha)}: ${nombre(p)} sale en domingo, que no lleva feed.` })
      continue
    }
    if (!delDia.length) {
      problemas.push({ tipo: 'falta', fecha, texto: `${diaCorto(fecha)}: no hay nada del feed${esSerie ? ' (va un capítulo de Martín)' : ''}.` })
      continue
    }
    const encaja = (p: PiezaGrilla) => (esSerie ? p.serie === 'martin' : p.serie !== 'martin')
    const peso = (p: PiezaGrilla) => (encaja(p) ? 4 : 0) + (p.publicada ? 2 : 0) + (p.propuesta ? 0 : 1)
    const orden = [...delDia].sort((a, b) => peso(b) - peso(a))
    const [queda, ...sobran] = orden
    for (const p of sobran) problemas.push({ tipo: 'sobra', fecha, pieza: p, texto: `${diaCorto(fecha)}: ${nombre(p)} es una segunda pieza del feed ese día.` })
    if (esSerie && queda.serie !== 'martin') {
      problemas.push({ tipo: 'sin_capitulo', fecha, texto: `${diaCorto(fecha)}: va ${nombre(queda)} en lugar de un capítulo de Martín (la columna del medio queda sin la serie).` })
    }
    if (!esSerie && queda.serie === 'martin') {
      problemas.push({ tipo: 'capitulo_fuera', fecha, pieza: queda, texto: `${diaCorto(fecha)}: el capítulo ${nombre(queda)} sale fuera de martes y viernes (no cae en la columna del medio).` })
    }
  }
  return problemas
}

/** Lo que corre la grilla: piezas de más o de menos (el capítulo fuera de día solo cambia de columna). */
export function corrimiento(problemas: ProblemaGrilla[]): number {
  return problemas.filter((p) => p.tipo === 'sobra' || p.tipo === 'domingo').length - problemas.filter((p) => p.tipo === 'falta').length
}

export function textoGrilla(titulo: string, problemas: ProblemaGrilla[]): string {
  return textoAviso(avisoDeGrilla(titulo, problemas))
}

/** El aviso de la grilla con el formato único (aviso-core.ts): AVISO · Grilla, el estado, un problema por línea y el consejo. */
export function avisoDeGrilla(titulo: string, problemas: ProblemaGrilla[]): Aviso {
  const lista = problemas.map((p) => `- ${p.texto}`)
  const corre = corrimiento(problemas)
  const publicadas = problemas.some((p) => p.pieza?.publicada && (p.tipo === 'sobra' || p.tipo === 'domingo'))
  const consejo = [
    corre !== 0 ? `Así la grilla se corre ${Math.abs(corre)} lugar${Math.abs(corre) === 1 ? '' : 'es'} y Martín deja de caer en la columna del medio.` : '',
    problemas.some((p) => p.pieza?.id && !p.pieza.publicada && (p.tipo === 'sobra' || p.tipo === 'domingo' || p.tipo === 'capitulo_fuera'))
      ? 'Con «No publicar» la pieza vuelve a borrador y la grilla queda como estaba.' : '',
    publicadas ? 'Lo que ya salió no se puede sacar: para volver al ritmo, sumá dos piezas más antes del próximo capítulo (por ejemplo, el lunes) o dejalo así; desde la semana siguiente vuelve a quedar todo en su lugar para los capítulos nuevos.' : '',
    problemas.some((p) => p.pieza?.propuesta) ? 'Lo marcado como propuesta todavía no está aprobado: descartala o cambiale el día en Contenidos.' : '',
    problemas.some((p) => p.tipo === 'falta') ? 'Para un día vacío podés pedir propuestas o programar una pieza lista.' : '',
  ].filter(Boolean).join(' ')
  return { tipo: 'aviso', formato: 'grilla', estado: titulo, lineas: [...lista, consejo] }
}

/** Las piezas del feed de una semana: lo programado o publicado desde el sistema y lo subido desde el celular. */
export async function piezasDeSemana(admin: Admin, lunes: string): Promise<PiezaGrilla[]> {
  const domingo = sumarDias(lunes, 6)
  const { data } = await admin.from('contenidos').select('id, titulo, instagram_formato, publicar_el, estado')
    .eq('categoria', 'instagram').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
    .neq('instagram_formato', 'historia').gte('publicar_el', lunes).lte('publicar_el', `${domingo}T23:59:59`).limit(100)
  const filas = (data ?? []) as { id: string; titulo: string; instagram_formato: string | null; publicar_el: string; estado: string }[]
  const ids = filas.map((f) => f.id)
  const { data: series } = ids.length
    ? await admin.from('contenido_propuestas').select('contenido_id, serie').in('contenido_id', ids).not('serie', 'is', null)
    : { data: [] }
  const serieDe = new Map(((series ?? []) as { contenido_id: string; serie: string }[]).map((s) => [s.contenido_id, s.serie]))
  const piezas: PiezaGrilla[] = filas.map((f) => ({
    id: f.id, fecha: f.publicar_el.slice(0, 10), formato: f.instagram_formato ?? 'reel', titulo: f.titulo,
    serie: serieDe.get(f.id) ?? null, publicada: f.estado === 'publicado',
  }))
  // Las propuestas que todavía no son pieza ya tienen su día: cuentan para no avisar de un día vacío que está en camino.
  const { data: props } = await admin.from('contenido_propuestas').select('id, titulo, formato, serie, publicar_el')
    .is('contenido_id', null).in('estado', ['propuesta', 'en_cola', 'en_fabrica']).neq('formato', 'historia')
    .gte('publicar_el', lunes).lte('publicar_el', domingo).limit(50)
  for (const p of (props ?? []) as { titulo: string | null; formato: string; serie: string | null; publicar_el: string }[]) {
    piezas.push({ fecha: p.publicar_el.slice(0, 10), formato: p.formato, titulo: p.titulo ?? undefined, serie: p.serie, propuesta: true })
  }
  // Lo subido desde el celular (sin contenido del sistema): el control diario de métricas lo trae a redes_publicaciones.
  const desde = new Date(`${lunes}T03:00:00Z`).toISOString()
  const hasta = new Date(`${sumarDias(lunes, 7)}T03:00:00Z`).toISOString()
  const { data: afuera } = await admin.from('redes_publicaciones').select('externo_id, tipo, texto, publicado_at')
    .eq('red', 'instagram').is('contenido_id', null).neq('tipo', 'historia').gte('publicado_at', desde).lt('publicado_at', hasta).limit(50)
  for (const r of (afuera ?? []) as { tipo: string; texto: string | null; publicado_at: string }[]) {
    piezas.push({
      fecha: ahoraEnArgentina(new Date(r.publicado_at)).fecha, formato: r.tipo, publicada: true, fuera: true,
      titulo: (r.texto ?? '').split('\n')[0].slice(0, 50) || 'subida desde el celular',
    })
  }
  return piezas
}

/**
 * Aviso de la grilla (instagram-programados, corrida de las 18:00 AR). Todos los días: lo que rompe la grilla hoy o
 * mañana. Los domingos: la semana que viene entera. Solo manda si hay algo.
 */
export async function avisoGrilla(
  admin: Admin, ahora = new Date(), opciones: {
    modo?: 'dia' | 'semana'; sinEnviar?: boolean
    /** avisar() de avisos.ts: se pasa desde la function para que este módulo siga sin APIs de Deno (lo testea vitest). */
    // deno-lint-ignore no-explicit-any
    avisar?: (a: any, o: any) => Promise<unknown>
  } = {},
): Promise<{ enviado: boolean; problemas: number; motivo?: string; texto?: string }> {
  const { fecha: hoy, hora } = ahoraEnArgentina(ahora)
  if (!opciones.modo && (hora < '18:00' || hora >= '18:15')) return { enviado: false, problemas: 0, motivo: 'fuera de horario' }
  const manana = sumarDias(hoy, 1)
  const domingo = opciones.modo ? opciones.modo === 'semana' : diaSemana(hoy) === 0
  let titulo: string
  let problemas: ProblemaGrilla[]
  if (domingo) {
    const lunes = lunesDe(sumarDias(hoy, 7))
    problemas = revisarSemana(lunes, await piezasDeSemana(admin, lunes))
    titulo = `Grilla de Instagram de la semana que viene (${diaCorto(lunes)} a ${diaCorto(sumarDias(lunes, 5))}):`
  } else {
    const semanas = [...new Set([lunesDe(hoy), lunesDe(manana)])]
    problemas = []
    for (const l of semanas) problemas.push(...revisarSemana(l, await piezasDeSemana(admin, l)))
    problemas = problemas.filter((p) => (p.fecha === hoy && p.pieza?.publicada) || (p.fecha === manana && p.tipo !== 'falta'))
    titulo = 'La grilla de Instagram se corre:'
  }
  if (!problemas.length) return { enviado: false, problemas: 0, motivo: 'grilla en orden' }
  const texto = textoGrilla(titulo, problemas)
  if (opciones.sinEnviar) return { enviado: false, problemas: problemas.length, motivo: 'sin enviar', texto }
  const token = env('TELEGRAM_BOT_TOKEN')
  const chat = Number(env('TELEGRAM_MARCO_CHAT_ID') ?? '')
  if (!token || !chat) return { enviado: false, problemas: problemas.length, motivo: 'sin Telegram' }
  // Botones en el orden único: la acción principal (pedir propuestas), después sacar (No publicar) y al final
  // «Ver en Contenidos» (con la pieza, si el aviso es de una sola).
  const teclado: BotonTg[][] = []
  if (problemas.some((p) => p.tipo === 'falta')) teclado.push([{ text: 'Pedir propuestas', callback_data: 'cp_pedir:lote' }])
  teclado.push(...problemas
    .filter((p) => p.pieza?.id && !p.pieza.publicada && (p.tipo === 'sobra' || p.tipo === 'domingo' || p.tipo === 'capitulo_fuera'))
    .slice(0, 4)
    .map((p) => [{ text: `No publicar «${(p.pieza!.titulo ?? '').slice(0, 24)}» ${codigo(p.pieza!.id)}`.trim(), callback_data: `pz_borr:${p.pieza!.id}` }]))
  const ids = [...new Set(problemas.map((p) => p.pieza?.id).filter((x): x is string => !!x))]
  const app = (env('APP_URL') ?? 'https://app.marcorossi.com.ar').replace(/\/$/, '')
  teclado.push([botonVer(app, ids.length === 1 ? ids[0] : null)])
  // Push solo si espera una decisión de Marco: algo que choca o falta mañana (o, el domingo, en la semana que viene).
  const esperaOk = problemas.some((p) => p.fecha >= manana)
  if (!opciones.avisar) return { enviado: false, problemas: problemas.length, motivo: 'sin avisar()', texto }
  await opciones.avisar(avisoDeGrilla(titulo, problemas), {
    admin, bot: { token, chat }, botones: teclado, sinVer: true, esperaOk, sinCosto: true,
  }).catch(() => null)
  return { enviado: true, problemas: problemas.length, texto }
}
