// Medición, informe semanal y pedido del video de Marco (10/12/2026). Junta los datos (redes_resultados, contenidos,
// contenido_expedientes, contenido_propuestas, consultas, redes_seguidores) y usa las reglas puras de medicion-core.ts
// y mundos-core.ts. Lo llaman las actions de reels-fabrica:
//   - `medicion` (app, Contenidos › Resultados › «Qué funciona»): todo el tablero en un JSON.
//   - `informe_semana` (cron contenido-informe, sábados 9:30 AR, antes de las propuestas): cómo anduvo la semana, qué
//     se aprende y los mundos de la semana que viene, por el bot de contenidos.
//   - `pedir_video` (cron contenido-pedir-video, martes a viernes 19:00 AR): si el día de la cara de Marco viene sin
//     video, le manda el guion: «Marco, mandame un video tuyo diciendo más o menos esto». Respondiendo con el video,
//     sigue el camino de siempre (contenido_telegram → telegram-contenido-webhook).
import { ahoraEnArgentina, sumarDias } from './instagram.ts'
import { avisar, botContenidos } from './avisos.ts'
import { cabecera } from './aviso-core.ts'
import { servicioDe, type Servicio } from './servicios-core.ts'
import {
  lunesDe, MUNDOS, mundoDe, mundosDeLaSemana, REGLAS_ESTETICA, type Mundo, type RendMundo,
} from './mundos-core.ts'
import {
  bloqueAprendizaje, type Grupo, lecciones, medibles, porSemana, puntaje, type PubMedida, rendimientoPor, rendPorMundo,
  type Semana, variacion,
} from './medicion-core.ts'
import { textoGuionParaGrabar, type GuionParaGrabar } from './grabaciones.ts'

// deno-lint-ignore no-explicit-any
type Admin = any

const APP = 'https://app.marcorossi.com.ar'
const REDES_CONSULTA = ['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin']
const NOMBRE_DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']

export interface Medicion {
  actualizado: string
  publicaciones: number
  medidas: number
  sin_vistas: boolean
  por_mundo: (Grupo<Mundo> & { nombre: string })[]
  por_tema: Grupo<Servicio>[]
  semanas: Semana[]
  lecciones: string[]
  mejores: { titulo: string; mundo: string; servicio: Servicio; puntaje: number; url: string | null; publicado_at: string | null }[]
  youtube: { n: number; vistas_prom: number }
  rend_mundo: RendMundo
  plan: { lunes: string; dias: { fecha: string; mundo: Mundo; nombre: string }[]; acento: string | null; motivo: string; videos_marco: number }
  reglas: string[]
}

/** Todo lo publicado de 120 días con su mundo y su tema, y el tablero armado. */
export async function datosMedicion(admin: Admin, hoy = ahoraEnArgentina(new Date()).fecha): Promise<Medicion & {
  pubs: PubMedida[]; consultasRedes: string[]; seguidores: { fecha: string; seguidores: number }[]
}> {
  const desde = new Date(Date.now() - 120 * 86_400_000).toISOString()
  const [res, cons, seg] = await Promise.all([
    admin.from('redes_resultados')
      .select('red, externo_id, contenido_id, tipo, url, texto, publicado_at, vistas, alcance, me_gusta, comentarios, compartidos, guardados, interacciones, contenido_titulo')
      .gte('publicado_at', desde).limit(1000),
    admin.from('consultas').select('created_at').in('origen', REDES_CONSULTA).gte('created_at', new Date(Date.now() - 63 * 86_400_000).toISOString()).limit(1000),
    admin.from('redes_seguidores').select('fecha, seguidores').eq('red', 'instagram').gte('fecha', new Date(Date.now() - 63 * 86_400_000).toISOString().slice(0, 10)).limit(200),
  ])
  type Fila = {
    red: string; contenido_id: string | null; tipo: string | null; url: string | null; texto: string | null; publicado_at: string | null
    vistas: number | null; alcance: number | null; me_gusta: number | null; comentarios: number | null; compartidos: number | null
    guardados: number | null; interacciones: number | null; contenido_titulo: string | null
  }
  const filas = (res.data ?? []) as Fila[]
  const ids = [...new Set(filas.map((f) => f.contenido_id).filter((x): x is string => !!x))]
  const [cont, exp, props] = ids.length ? await Promise.all([
    admin.from('contenidos').select('id, titulo, cuerpo, instagram_formato, reel_trabajo_id').in('id', ids),
    admin.from('contenido_expedientes').select('contenido_id, universo').in('contenido_id', ids),
    admin.from('contenido_propuestas').select('contenido_id, serie, mundo').in('contenido_id', ids),
  ]) : [{ data: [] }, { data: [] }, { data: [] }]
  const porId = new Map(((cont.data ?? []) as { id: string; titulo: string; cuerpo: string | null; instagram_formato: string | null; reel_trabajo_id: string | null }[]).map((c) => [c.id, c]))
  const universo = new Map(((exp.data ?? []) as { contenido_id: string; universo: string | null }[]).map((e) => [e.contenido_id, e.universo]))
  const prop = new Map(((props.data ?? []) as { contenido_id: string; serie: string | null; mundo: string | null }[]).map((p) => [p.contenido_id, p]))

  const pubs: PubMedida[] = filas.map((f) => {
    const c = f.contenido_id ? porId.get(f.contenido_id) : undefined
    const titulo = (f.contenido_titulo || c?.titulo || (f.texto ?? '').split('\n')[0] || 'Sin título').slice(0, 120)
    return {
      red: f.red, tipo: f.tipo, publicado_at: f.publicado_at, me_gusta: f.me_gusta, comentarios: f.comentarios,
      compartidos: f.compartidos, guardados: f.guardados, vistas: f.vistas, alcance: f.alcance, interacciones: f.interacciones,
      url: f.url, contenido_id: f.contenido_id, titulo,
      mundo: mundoDe({
        instagram_formato: c?.instagram_formato ?? null, tipo: f.tipo, reel_trabajo_id: c?.reel_trabajo_id ?? null,
        universo: f.contenido_id ? universo.get(f.contenido_id) ?? null : null,
        serie: f.contenido_id ? prop.get(f.contenido_id)?.serie ?? null : null,
        mundo: f.contenido_id ? prop.get(f.contenido_id)?.mundo ?? null : null,
        sinContenido: !f.contenido_id,
      }),
      servicio: servicioDe({ titulo, material: c?.cuerpo ?? f.texto ?? '' }),
    }
  })
  const ms = medibles(pubs)
  const porMundo = rendimientoPor(ms, (p) => p.mundo)
  const porTema = rendimientoPor(ms, (p) => p.servicio)
  const rend = rendPorMundo(ms)
  const yt = pubs.filter((p) => p.red === 'youtube')
  const consultasRedes = ((cons.data ?? []) as { created_at: string }[]).map((c) => c.created_at)
  const seguidores = (seg.data ?? []) as { fecha: string; seguidores: number }[]
  const proxLunes = sumarDias(lunesDe(hoy), 7)
  const plan = mundosDeLaSemana(proxLunes, rend)
  return {
    pubs, consultasRedes, seguidores,
    actualizado: new Date().toISOString(),
    publicaciones: pubs.length,
    medidas: ms.length,
    sin_vistas: ms.every((p) => !p.vistas && !p.alcance),
    por_mundo: porMundo.map((g) => ({ ...g, nombre: MUNDOS[g.clave].nombre })),
    por_tema: porTema,
    semanas: porSemana(ms, consultasRedes, seguidores, hoy),
    lecciones: lecciones(porMundo, porTema),
    mejores: [...ms].sort((a, b) => puntaje(b) - puntaje(a)).slice(0, 5).map((p) => ({
      titulo: p.titulo, mundo: MUNDOS[p.mundo].nombre, servicio: p.servicio, puntaje: puntaje(p), url: p.url ?? null, publicado_at: p.publicado_at,
    })),
    youtube: { n: yt.length, vistas_prom: yt.length ? Math.round(yt.reduce((a, p) => a + (p.vistas ?? 0), 0) / yt.length) : 0 },
    rend_mundo: rend,
    plan: {
      lunes: proxLunes,
      dias: Object.entries(plan.dias).sort().map(([fecha, mundo]) => ({ fecha, mundo, nombre: MUNDOS[mundo].nombre })),
      acento: plan.acento, motivo: plan.motivo, videos_marco: plan.videosMarco,
    },
    reglas: REGLAS_ESTETICA,
  }
}

/** El bloque de aprendizaje para las propuestas (vacío si no hay datos suficientes). */
export async function aprendizajeParaPropuestas(admin: Admin): Promise<{ bloque: string; rend: RendMundo }> {
  const m = await datosMedicion(admin)
  return { bloque: bloqueAprendizaje(m.lecciones), rend: m.rend_mundo }
}

const diaCorto = (f: string) => `${NOMBRE_DIA[new Date(`${f}T12:00:00Z`).getUTCDay()]} ${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}`

/** El informe de los sábados: la semana que terminó contra la anterior, lo que se aprende y los mundos de la que viene. */
export async function informeSemana(admin: Admin, o: { sinEnviar?: boolean } = {}): Promise<{ texto: string[]; enviado: boolean }> {
  const { fecha: hoy } = ahoraEnArgentina(new Date())
  const m = await datosMedicion(admin, hoy)
  // La semana que termina (la de hoy, sábado) contra la anterior, con todo lo publicado en el feed (las de los
  // últimos dos días todavía suman).
  const feed = m.pubs.filter((p) => p.red === 'instagram' && p.tipo !== 'historia')
  const [anterior, actual] = porSemana(feed, m.consultasRedes, m.seguidores, hoy, 2)
  const deLaSemana = feed.filter((p) => p.publicado_at && lunesDe(p.publicado_at) === actual.lunes)
  const orden = [...deLaSemana].sort((a, b) => puntaje(b) - puntaje(a))
  const seg = actual.seguidores && anterior.seguidores ? actual.seguidores - anterior.seguidores : null
  const lineas = [
    `Feed: ${actual.piezas} ${actual.piezas === 1 ? 'pieza' : 'piezas'} · interacción ${actual.puntaje} (${variacion(actual.puntaje, anterior.puntaje)} contra la semana anterior)`,
    actual.seguidores ? `Seguidores: ${actual.seguidores}${seg !== null ? ` (${seg >= 0 ? '+' : ''}${seg})` : ''}` : '',
    `Consultas que llegaron por redes: ${actual.consultas_redes} (la semana anterior, ${anterior.consultas_redes})`,
    orden[0] ? `La que más anduvo: «${orden[0].titulo}» (${MUNDOS[orden[0].mundo].nombre}, ${puntaje(orden[0])} puntos)` : '',
    orden.length > 1 ? `La que menos: «${orden[orden.length - 1].titulo}» (${MUNDOS[orden[orden.length - 1].mundo].nombre})` : '',
    m.lecciones.length ? `Lo que dicen los números:\n- ${m.lecciones.join('\n- ')}` : 'Todavía hay pocas piezas para sacar conclusiones por mundo y por tema.',
    `La semana que viene (${m.plan.motivo}):\n${m.plan.dias.map((d) => `${diaCorto(d.fecha)} ${d.nombre}`).join(' · ')}`,
    m.plan.videos_marco === 2
      ? `Tu cara viene rindiendo más que el resto: esta semana te pido dos videos (${m.plan.dias.filter((d) => d.mundo === 'marco').map((d) => diaCorto(d.fecha)).join(' y ')}). Los guiones llegan a las 10:30.`
      : 'El jueves va tu cara: el guion para grabar llega a las 10:30.',
    m.sin_vistas ? 'Falta conectar las estadísticas de Instagram (vistas y alcance): por ahora se mide con me gusta, comentarios, guardados y compartidos.' : '',
  ].filter(Boolean)
  if (o.sinEnviar) return { texto: lineas, enviado: false }
  const mid = await avisar({ tipo: 'informe', titulo: 'Cómo anduvo la semana', estado: `Semana del ${diaCorto(actual.lunes)}`, lineas }, {
    admin, sinCosto: true, sinVer: true,
    botones: [[{ text: 'Ver en Contenidos', url: `${APP}/contenidos?tab=resultados` }]],
  })
  return { texto: lineas, enviado: mid !== null }
}

/**
 * Pedido proactivo del video de Marco: el día de su cara (jueves, y sábado si la semana lleva dos) que viene en uno o
 * dos días sin video le manda el guion de la semana sin grabar. Un video ya recibido desde el sábado (reel cortado o
 * tomas) cuenta como hecho.
 */
export async function pedirVideoMarco(admin: Admin, o: { sinEnviar?: boolean; forzar?: boolean } = {}): Promise<{ pedido: boolean; motivo: string; dia?: string }> {
  const { fecha: hoy } = ahoraEnArgentina(new Date())
  const rend = (await datosMedicion(admin, hoy).catch(() => null))?.rend_mundo ?? {}
  // { forzar: true } (prueba a mano): el próximo día de Marco de esta semana o la que viene, aunque falten más de 2 días.
  const semanas = o.forzar ? [lunesDe(hoy), sumarDias(lunesDe(hoy), 7)] : [lunesDe(hoy)]
  const dias = semanas.flatMap((l) => Object.entries(mundosDeLaSemana(l, rend).dias)).filter(([, m]) => m === 'marco').map(([f]) => f).sort()
  // El primero de los próximos días de Marco que todavía no tiene pieza programada.
  let proximo: string | undefined
  for (const f of dias.filter((x) => x > hoy && (o.forzar || x <= sumarDias(hoy, 2)))) {
    const { data } = await admin.from('contenidos').select('id').eq('categoria', 'instagram').is('deleted_at', null)
      .in('estado', ['aprobado', 'publicado']).eq('publicar_el', f).neq('instagram_formato', 'historia')
      // Un reel de respaldo no cuenta: el pedido sale igual y su video lo reemplaza.
      .not('reel_trabajo_id', 'is', null).limit(1)
    if (!(data ?? []).length) { proximo = f; break }
  }
  if (!proximo) return { pedido: false, motivo: 'Los próximos días de Marco ya tienen pieza o no hay en los próximos dos días' }
  const lunes = lunesDe(proximo)
  const indice = dias.filter((f) => lunesDe(f) === lunes).indexOf(proximo) + 1
  const sabadoAnterior = sumarDias(lunes, -2)
  const [grabados, tomas] = await Promise.all([
    admin.from('contenidos').select('id', { count: 'exact', head: true }).not('reel_trabajo_id', 'is', null).gte('created_at', `${sabadoAnterior}T03:00:00Z`),
    admin.from('grabacion_tomas').select('guion_id').gte('created_at', `${sabadoAnterior}T03:00:00Z`).limit(50),
  ])
  const guionesGrabados = new Set(((tomas.data ?? []) as { guion_id: string }[]).map((t) => t.guion_id))
  if ((grabados.count ?? 0) + guionesGrabados.size >= indice) return { pedido: false, motivo: 'Ya mandó el video', dia: proximo }

  const { data: gs } = await admin.from('contenidos').select('id, titulo, cuerpo, created_at').eq('categoria', 'video_guion')
    .is('deleted_at', null).gte('created_at', new Date(Date.now() - 14 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(6)
  const guion = ((gs ?? []) as { id: string; titulo: string; cuerpo: string | null }[]).find((g) => !guionesGrabados.has(g.id))
  if (!guion) return { pedido: false, motivo: 'No hay guion de la semana sin grabar', dia: proximo }
  let g: GuionParaGrabar | null = null
  try { g = JSON.parse(guion.cuerpo ?? '') as GuionParaGrabar } catch { g = null }
  if (!g?.escenas?.length) return { pedido: false, motivo: 'El guion no se pudo leer', dia: proximo }
  g.titulo = g.titulo || guion.titulo
  const base = textoGuionParaGrabar(g, undefined, undefined, guion.id).split('\n')
  const intro = `Marco, mandame un video tuyo diciendo más o menos esto: el ${diaCorto(proximo)} va tu cara en el feed y todavía no llegó. Respondé a este mensaje con el video (uno seguido sirve).`
  const texto = [base[0], base[1], intro, ...base.slice(2)].join('\n').slice(0, 4090)
  if (o.sinEnviar) return { pedido: false, motivo: `Se pediría: «${guion.titulo}»`, dia: proximo }
  const bot = botContenidos()
  if (!bot) return { pedido: false, motivo: 'Falta el bot de contenidos' }
  const r = await fetch(`https://api.telegram.org/bot${bot.token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: bot.chat, text: texto, disable_web_page_preview: true }),
  }).then((x) => x.json()).catch(() => null) as { ok?: boolean; result?: { message_id: number } } | null
  if (!r?.ok || !r.result) return { pedido: false, motivo: 'Telegram no lo aceptó', dia: proximo }
  await admin.from('contenido_telegram').insert({ chat_id: bot.chat, message_id: r.result.message_id, contenido_id: guion.id })
  return { pedido: true, motivo: `Pedido: «${guion.titulo}» (${cabecera({ tipo: 'guion', id: guion.id })})`, dia: proximo }
}
