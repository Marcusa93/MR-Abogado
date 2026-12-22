// Ritmo de Instagram (desde 01/12/2026): una pieza del feed por día y (desde 02/12/2026) dos historias por día, una
// por turno (TURNOS_HISTORIA: mañana y tarde). Lo usan reels-fabrica (cada pieza
// que sale de una propuesta se programa sola para su día), instagram-programados (aviso de día vacío a las 18:00 AR)
// y telegram-contenido-webhook (botones «No publicar» y «Programar mañana»).
//
// Las funciones puras (primerDiaLibre, textoDiaVacio) no tocan Deno: las prueba vitest.

import { ahoraEnArgentina, sumarDias } from './instagram.ts'
import { type BotonTg, botonVer, codigo, textoAviso } from './aviso-core.ts'
import { esFormato, type FormatoPieza, NOMBRE_FORMATO } from './historias-core.ts'
import { diaCorto, diaSemana, esDiaSinFeed, horaDefecto, SEMANA_FEED, TURNOS_HISTORIA, turnoHistoria } from './propuestas-core.ts'

// deno-lint-ignore no-explicit-any
type Admin = any

/** Variables de entorno sin nombrar Deno (el módulo también lo importa vitest desde el frontend). */
const env = (k: string) => (globalThis as unknown as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k)

/** El feed (reel, carrusel, publicación) y las historias llevan cada uno su pieza por día. */
export function esHistoria(formato: string | null | undefined): boolean {
  return formato === 'historia'
}

/** Martes y viernes: los días de «Los casos de Martín» en la semana tipo (SEMANA_FEED). */
export function esDiaDeSerie(fecha: string): boolean {
  const slot = SEMANA_FEED[diaSemana(fecha.slice(0, 10))]
  return !!(slot && slot !== 'grabado' && slot.serie)
}

/**
 * El primer día del feed desde `desde` (incluido si `incluirDesde`) que no está en `ocupados`, hasta 30 días adelante.
 * Salta los días sin feed de la semana tipo (el domingo). Desde el 05/12/2026 respeta la grilla: un capítulo de la
 * serie (`capitulo` true) solo va martes o viernes, y lo demás (false) deja esos días para los capítulos; con null, el
 * primer día libre cualquiera (lo que Marco pide para un día puntual). Si en 30 días no hay lugar así, el primero libre.
 */
export function primerDiaLibre(ocupados: Set<string>, desde: string, incluirDesde = false, capitulo: boolean | null = null): string {
  for (let i = incluirDesde ? 0 : 1; i <= 30 && capitulo !== null; i++) {
    const f = sumarDias(desde, i)
    if (!ocupados.has(f) && !esDiaSinFeed(f) && esDiaDeSerie(f) === capitulo) return f
  }
  for (let i = incluirDesde ? 0 : 1; i <= 30; i++) {
    const f = sumarDias(desde, i)
    if (!ocupados.has(f) && !esDiaSinFeed(f)) return f
  }
  return sumarDias(desde, 1)
}

/** ¿La pieza es un capítulo de «Los casos de Martín»? (salió de una propuesta de la serie) */
export async function esCapituloPieza(admin: Admin, id: string): Promise<boolean> {
  const { data } = await admin.from('contenido_propuestas').select('id').eq('contenido_id', id).eq('serie', 'martin').limit(1)
  return (data ?? []).length > 0
}

/**
 * El primer turno de historia libre (`ocupados`: '2026-12-08 10:00') desde el día y la hora dados (sin incluir ese
 * turno si `despuesDe`), hasta 30 días adelante.
 */
export function primerTurnoLibre(ocupados: Set<string>, desde: string, horaDesde = '00:00', despuesDe = false): { fecha: string; hora: string } {
  for (let i = 0; i <= 30; i++) {
    const f = sumarDias(desde, i)
    for (const t of TURNOS_HISTORIA) {
      if (i === 0 && (despuesDe ? t <= horaDesde : t < horaDesde)) continue
      if (!ocupados.has(`${f} ${t}`)) return { fecha: f, hora: t }
    }
  }
  return { fecha: sumarDias(desde, 1), hora: TURNOS_HISTORIA[0] }
}

/** Turnos de historia (desde `desde`) ya tomados por una historia aprobada o publicada: '2026-12-08 18:00'. */
export async function turnosConHistoria(admin: Admin, desde: string, sinContar?: string): Promise<Set<string>> {
  let q = admin.from('contenidos').select('id, publicar_el, publicar_hora')
    .eq('categoria', 'instagram').eq('instagram_formato', 'historia').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
    .gte('publicar_el', desde).limit(300)
  if (sinContar) q = q.neq('id', sinContar)
  const { data } = await q
  return new Set(((data ?? []) as { publicar_el: string | null; publicar_hora: string | null }[])
    .filter((r) => r.publicar_el).map((r) => `${(r.publicar_el as string).slice(0, 10)} ${turnoHistoria(r.publicar_hora)}`))
}

/** Días (desde `desde`) que ya tienen una pieza de ese tipo aprobada o publicada en Instagram. */
export async function diasConPieza(admin: Admin, historia: boolean, desde: string, sinContar?: string): Promise<Set<string>> {
  let q = admin.from('contenidos').select('id, publicar_el, instagram_formato')
    .eq('categoria', 'instagram').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
    .gte('publicar_el', desde).limit(300)
  if (sinContar) q = q.neq('id', sinContar)
  const { data } = await q
  const out = new Set<string>()
  for (const r of (data ?? []) as { publicar_el: string | null; instagram_formato: string | null }[]) {
    if (r.publicar_el && esHistoria(r.instagram_formato) === historia) out.add(r.publicar_el.slice(0, 10))
  }
  return out
}

/**
 * Si ese día ya tiene otra pieza del mismo tipo (feed o historia) aprobada o publicada, el primer día libre desde ahí,
 * a la hora de su formato; si no, el mismo día y hora. Así dos piezas del feed no salen el mismo día.
 */
export async function diaSinChoque(
  admin: Admin, id: string, formato: string | null | undefined, fecha: string, hora: string, capitulo: boolean | null = null,
): Promise<{ fecha: string; hora: string; movida: boolean }> {
  if (esHistoria(formato)) {
    const turnos = await turnosConHistoria(admin, fecha.slice(0, 10), id)
    if (!turnos.has(`${fecha.slice(0, 10)} ${turnoHistoria(hora)}`)) return { fecha: fecha.slice(0, 10), hora, movida: false }
    return { ...primerTurnoLibre(turnos, fecha.slice(0, 10), turnoHistoria(hora), true), movida: true }
  }
  const ocupados = await diasConPieza(admin, esHistoria(formato), fecha.slice(0, 10), id)
  // Un capítulo, además, tiene que caer martes o viernes.
  if (!ocupados.has(fecha.slice(0, 10)) && (capitulo !== true || esDiaDeSerie(fecha))) return { fecha: fecha.slice(0, 10), hora, movida: false }
  return {
    fecha: primerDiaLibre(ocupados, fecha.slice(0, 10), false, capitulo),
    hora: esFormato(formato) ? horaDefecto(formato) : hora,
    movida: true,
  }
}

/**
 * Programa una pieza terminada para su día y hora. Si su momento ya pasó (o no tenía), va al primer día libre de su
 * tipo desde mañana, a la hora de su formato; si su día ya tiene otra pieza de su tipo, el primer día libre desde ahí.
 * Solo toma borradores (no pisa lo que alguien ya programó o sacó).
 */
export async function programarPieza(
  admin: Admin, id: string, formato: FormatoPieza, fecha: string | null, hora: string | null, capitulo: boolean | null = null,
): Promise<{ fecha: string; hora: string } | null> {
  const ahora = ahoraEnArgentina(new Date())
  let f = fecha?.slice(0, 10) ?? null
  let h = (hora ?? horaDefecto(formato)).slice(0, 5)
  if (!f || `${f} ${h}` <= `${ahora.fecha} ${ahora.hora}`) {
    if (esHistoria(formato)) {
      ;({ fecha: f, hora: h } = primerTurnoLibre(await turnosConHistoria(admin, ahora.fecha, id), ahora.fecha, ahora.hora, true))
    } else {
      f = primerDiaLibre(await diasConPieza(admin, false, ahora.fecha, id), ahora.fecha, false, capitulo)
      h = horaDefecto(formato)
    }
  } else {
    ;({ fecha: f, hora: h } = await diaSinChoque(admin, id, formato, f, h, capitulo))
  }
  const { data, error } = await admin.from('contenidos')
    .update({ estado: 'aprobado', publicar_el: f, publicar_hora: h, instagram_error: null })
    .eq('id', id).eq('estado', 'borrador').select('id')
  if (error || !(data ?? []).length) return null
  return { fecha: f, hora: h }
}

export interface PiezaDelDia { id: string; fecha: string; formato: string | null; deMarco: boolean; serie: boolean; publicada: boolean }

/**
 * Dónde va un video que grabó Marco (lo que más rinde): el primer día desde mañana sin capítulo ni carrusel. Si ese día
 * tiene solo un reel de respaldo sin publicar, el de Marco ocupa su lugar y el otro se corre al primer día libre.
 */
export function lugarDeMarco(piezas: PiezaDelDia[], hoy: string): { fecha: string; mover: { id: string; fecha: string } | null } {
  const ocupados = new Set(piezas.map((p) => p.fecha))
  for (let i = 1; i <= 30; i++) {
    const fecha = sumarDias(hoy, i)
    if (esDiaSinFeed(fecha) || esDiaDeSerie(fecha)) continue
    const delDia = piezas.filter((p) => p.fecha === fecha)
    if (!delDia.length) return { fecha, mover: null }
    const [p] = delDia
    if (delDia.length === 1 && p.formato === 'reel' && !p.deMarco && !p.serie && !p.publicada) {
      return { fecha, mover: { id: p.id, fecha: primerDiaLibre(ocupados, fecha, false, false) } }
    }
  }
  return { fecha: primerDiaLibre(ocupados, hoy, false, false), mover: null }
}

/** Reserva el lugar del video de Marco (y corre el respaldo). null si la pieza no la grabó él. */
export async function reservarLugarDeMarco(admin: Admin, id: string, hoy: string): Promise<string | null> {
  const { data: c } = await admin.from('contenidos').select('reel_trabajo_id, instagram_formato').eq('id', id).maybeSingle()
  if (!c?.reel_trabajo_id || c.instagram_formato !== 'reel') return null
  const { data } = await admin.from('contenidos').select('id, publicar_el, instagram_formato, reel_trabajo_id, estado')
    .eq('categoria', 'instagram').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
    .gte('publicar_el', hoy).neq('id', id).limit(300)
  const filas = ((data ?? []) as { id: string; publicar_el: string | null; instagram_formato: string | null; reel_trabajo_id: string | null; estado: string }[])
    .filter((f) => f.publicar_el && !esHistoria(f.instagram_formato))
  const { data: caps } = filas.length
    ? await admin.from('contenido_propuestas').select('contenido_id').eq('serie', 'martin').in('contenido_id', filas.map((f) => f.id))
    : { data: [] }
  const serie = new Set(((caps ?? []) as { contenido_id: string }[]).map((x) => x.contenido_id))
  const lugar = lugarDeMarco(filas.map((f) => ({
    id: f.id, fecha: (f.publicar_el as string).slice(0, 10), formato: f.instagram_formato, deMarco: !!f.reel_trabajo_id,
    serie: serie.has(f.id), publicada: f.estado === 'publicado',
  })), hoy)
  if (lugar.mover) {
    const { data: movida } = await admin.from('contenidos').update({ publicar_el: lugar.mover.fecha })
      .eq('id', lugar.mover.id).eq('estado', 'aprobado').is('instagram_publicando_at', null).select('id')
    if (!(movida ?? []).length) return null
  }
  return lugar.fecha
}

/** Botones de una pieza ya programada (Telegram): publicarla ya, moverla, sacarla o descartarla. */
export function botonesPiezaProgramada(id: string, formato: string | null | undefined): { text: string; callback_data: string }[][] {
  return [
    [{ text: 'Publicar ya', callback_data: `pz_ya:${id}` }, { text: esHistoria(formato) ? 'Otro turno' : 'Otro día', callback_data: `pz_otro:${id}` }],
    [{ text: 'No publicar', callback_data: `pz_borr:${id}` }, { text: 'Descartar', callback_data: `pz_no:${id}` }],
  ]
}

/** Mensaje de la pieza que quedó programada sola. */
export interface BorradorListo { id: string; titulo: string; formato: FormatoPieza }

export function textoDiaVacio(fecha: string, borradores: BorradorListo[]): string {
  const dia = diaCorto(fecha)
  if (!borradores.length) {
    return textoAviso({ tipo: 'aviso', estado: `Mañana (${dia}) no hay nada del feed`, lineas: ['No quedan piezas listas. Podés pedir propuestas o crear una pieza en Contenidos.'] })
  }
  const lista = borradores.map((b, i) => `${i + 1}. ${NOMBRE_FORMATO[b.formato].nombre} ${codigo(b.id)}: «${b.titulo}»`)
  return textoAviso({ tipo: 'aviso', estado: `Mañana (${dia}) no hay nada del feed`, lineas: ['Piezas listas para programar:', ...lista, 'Tocá la que quieras y sale mañana a la hora de su formato.'] })
}

/**
 * Aviso de día vacío (instagram-programados, en la corrida de las 18:00 AR): si mañana no hay nada del feed aprobado
 * o publicado, le manda a Marco hasta 3 piezas listas (borradores con su video o sus placas) para programar con un
 * clic, o el botón para pedir propuestas.
 */
export async function avisoDiaVacio(admin: Admin, ahora = new Date()): Promise<{ enviado: boolean; fecha: string; motivo?: string }> {
  const { fecha: hoy, hora } = ahoraEnArgentina(ahora)
  const manana = sumarDias(hoy, 1)
  if (hora < '18:00' || hora >= '18:15') return { enviado: false, fecha: manana, motivo: 'fuera de horario' }
  if (esDiaSinFeed(manana)) return { enviado: false, fecha: manana, motivo: 'mañana no lleva feed (semana tipo)' }
  if ((await diasConPieza(admin, false, manana)).has(manana)) return { enviado: false, fecha: manana, motivo: 'mañana tiene pieza' }
  const token = env('TELEGRAM_BOT_TOKEN')
  const chat = Number(env('TELEGRAM_MARCO_CHAT_ID') ?? '')
  if (!token || !chat) return { enviado: false, fecha: manana, motivo: 'sin Telegram' }

  const { data } = await admin.from('contenidos').select('id, titulo, instagram_formato')
    .eq('categoria', 'instagram').eq('estado', 'borrador').eq('reel_estado', 'listo').is('deleted_at', null)
    .neq('instagram_formato', 'historia').or('imagen_url.not.is.null,video_url.not.is.null')
    .order('updated_at', { ascending: false }).limit(3)
  const borradores = ((data ?? []) as { id: string; titulo: string; instagram_formato: string | null }[])
    .filter((b) => esFormato(b.instagram_formato))
    .map((b) => ({ id: b.id, titulo: b.titulo, formato: b.instagram_formato as FormatoPieza }))
  const teclado: BotonTg[][] = borradores.length
    ? borradores.map((b, i) => [{ text: `${i + 1}. Programar mañana`, callback_data: `pz_vacio:${b.id}` }])
    : [[{ text: 'Pedir propuestas', callback_data: 'cp_pedir:lote' }]]
  teclado.push([botonVer((env('APP_URL') ?? 'https://app.marcorossi.com.ar').replace(/\/$/, ''), null)])
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: textoDiaVacio(manana, borradores), reply_markup: { inline_keyboard: teclado } }),
  }).catch(() => null)
  return { enviado: true, fecha: manana }
}
