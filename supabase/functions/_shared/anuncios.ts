// Anuncios de Meta (05/12/2026): promocionar en Instagram lo que ya anduvo bien sin pagar.
//
//   proponer   (cron sábados, o «Proponer ahora» en Contenidos › Resultados) elige las publicaciones de las últimas
//              3 semanas con mejor interacción por cuenta alcanzada y las manda a Marco por el bot de contenidos con
//              Promocionar / Con la mitad / No (callbacks an_ok, an_mit, an_no). Nada gasta sin ese OK.
//   aprobar    controla el tope del mes (lo gastado más lo que falta gastar de lo que está corriendo) y crea el
//              anuncio en la cuenta publicitaria (_shared/meta-ads.ts). Solo Marco (can_admin_caja / su chat).
//   control    (cron diario) trae gasto, alcance e interacciones; termina lo vencido; si se llegó al tope, pausa todo;
//              si un anuncio gastó un cuarto de su presupuesto sin que nadie interactúe, lo pausa y avisa.
//              Con el objetivo «consultas» mira los clics, y cuenta las consultas que entraron con su utm_campaign.
//   verificar  revisa credenciales, cuenta, medio de pago, Instagram vinculado y la provincia, sin gastar.
//
// Tablas anuncios y anuncios_config (migración 20261205203756_anuncios_meta.sql). Llaman: instagram-token-refresh
// (cron, x-cron-secret), instagram-publish ({ anuncio: {...} } desde la app) y telegram-contenido-webhook (botones).

import { type Admin, chatMarco, tg } from './guias.ts'
import { APP_URL, type Aviso, pushDeAviso, pushMarco, textoAviso, textoHecho, textoNoSePudo } from './avisos.ts'

/** Contenidos › Resultados, donde está el panel de anuncios. */
const URL_ANUNCIOS = `${APP_URL}/contenidos?tab=resultados`
const BOTON_VER = { text: 'Ver en Contenidos', url: URL_ANUNCIOS }
import {
  type AdsConfig, adsConfig, AdsError, buscarTucuman, campanaDe, crearAnuncio, enlaceConsultas, instagramDeLaCuenta,
  leerCuentaAds, metricasCampana, type Objetivo, PARA_QUE, pausarCampana, permisosToken, pistasCredenciales, reanudarCampana,
} from './meta-ads.ts'

export interface ConfigAnuncios {
  tope_mes: number; presupuesto_diario: number; dias: number; edad_min: number; edad_max: number
  objetivo: Objetivo; propuestas_semana: number; moneda: string; geo_key: string | null; geo_nombre: string | null
  cuenta_nombre: string | null; verificado_at: string | null
}

export interface Anuncio {
  id: string; externo_id: string; contenido_id: string | null; titulo: string | null; url: string | null
  miniatura: string | null; motivo: string | null; objetivo: Objetivo; presupuesto_diario: number; dias: number
  edad_min: number; edad_max: number; estado: string; error: string | null; campaign_id: string | null
  inicio_at: string | null; fin_at: string | null; gasto: number; alcance: number; interacciones: number
  aprobado_at: string | null; created_at: string; telegram_message_id: number | null
}

const COLUMNAS = 'id, externo_id, contenido_id, titulo, url, miniatura, motivo, objetivo, presupuesto_diario, dias, edad_min, edad_max, estado, error, campaign_id, inicio_at, fin_at, gasto, alcance, interacciones, aprobado_at, created_at, telegram_message_id'

/** Ventana de publicaciones candidatas y mínimo de alcance para comparar. */
const DIAS_CANDIDATAS = 21
const ALCANCE_MINIMO = 30

export function plata(n: number, moneda = 'ARS'): string {
  const s = Math.round(n).toLocaleString('es-AR')
  return moneda === 'ARS' ? `$ ${s}` : moneda === 'USD' ? `US$ ${s}` : `${s} ${moneda}`
}

export async function leerConfig(admin: Admin): Promise<ConfigAnuncios> {
  const { data, error } = await admin.from('anuncios_config').select('*').eq('id', 1).single()
  if (error) throw error
  const c = data as Record<string, unknown>
  return {
    tope_mes: Number(c.tope_mes), presupuesto_diario: Number(c.presupuesto_diario), dias: Number(c.dias),
    edad_min: Number(c.edad_min), edad_max: Number(c.edad_max), objetivo: c.objetivo as Objetivo,
    propuestas_semana: Number(c.propuestas_semana), moneda: String(c.moneda ?? 'ARS'),
    geo_key: (c.geo_key as string) ?? null, geo_nombre: (c.geo_nombre as string) ?? null,
    cuenta_nombre: (c.cuenta_nombre as string) ?? null, verificado_at: (c.verificado_at as string) ?? null,
  }
}

/** Primer instante del mes en Argentina (UTC-3, sin horario de verano). */
function inicioMesAr(): string {
  const ar = new Date(Date.now() - 3 * 3600_000)
  return new Date(Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), 1, 3)).toISOString()
}

/** Lo gastado este mes y lo que falta gastar de lo que está corriendo. */
export async function cuentasDelMes(admin: Admin): Promise<{ gastado: number; comprometido: number }> {
  const { data } = await admin.from('anuncios').select('estado, gasto, presupuesto_diario, dias, aprobado_at')
    .not('aprobado_at', 'is', null).gte('aprobado_at', inicioMesAr())
  const { data: corriendo } = await admin.from('anuncios').select('gasto, presupuesto_diario, dias').in('estado', ['creando', 'activo'])
  const gastado = (data ?? []).reduce((s, a) => s + Number((a as { gasto: number }).gasto || 0), 0)
  const comprometido = (corriendo ?? []).reduce((s, a) => {
    const x = a as { gasto: number; presupuesto_diario: number; dias: number }
    return s + Math.max(Number(x.presupuesto_diario) * Number(x.dias) - Number(x.gasto || 0), 0)
  }, 0)
  return { gastado, comprometido }
}

// ── Verificar ───────────────────────────────────────────────────────────────

export async function verificarAnuncios(admin: Admin): Promise<Record<string, unknown>> {
  const pistas = pistasCredenciales()
  const c = adsConfig()
  if (!c) {
    const faltan = [
      !pistas.token_cargado && 'el secreto META_ADS_TOKEN',
      (!pistas.cuenta_cargada || !pistas.cuenta_valida) && 'el id de la cuenta publicitaria (META_AD_ACCOUNT_ID)',
    ].filter(Boolean)
    return { ok: false, listo: false, problemas: [`Falta ${faltan.join(' y ')}.`], ...pistas }
  }
  const problemas: string[] = []
  const r: Record<string, unknown> = { ...pistas }
  try {
    const permisos = await permisosToken(c)
    r.permisos = permisos
    const faltan = ['ads_management', 'ads_read'].filter((p) => !permisos.includes(p))
    if (faltan.length) problemas.push(`Al token le faltan permisos: ${faltan.join(', ')}.`)
  } catch (e) {
    problemas.push(`Meta no acepta el token: ${e instanceof Error ? e.message : e}`)
    return { ok: false, listo: false, problemas, ...r }
  }
  let moneda = 'ARS'
  try {
    const cuenta = await leerCuentaAds(c)
    r.cuenta = cuenta
    moneda = cuenta.moneda
    if (cuenta.estado !== 1) problemas.push(`La cuenta publicitaria está ${cuenta.estado_texto}.`)
    if (!cuenta.tiene_medio_de_pago) problemas.push('La cuenta publicitaria no tiene medio de pago cargado.')
  } catch (e) {
    problemas.push(`No se puede leer la cuenta publicitaria act_${c.cuenta}: ${e instanceof Error ? e.message : e}`)
  }
  const ig = await igUserId(admin)
  const igs = await instagramDeLaCuenta(c).catch(() => [])
  r.instagram_vinculado = igs
  if (!ig) problemas.push('Instagram no está conectado en el sistema.')
  else if (igs.length && !igs.some((x) => x.id === ig)) problemas.push('La cuenta de Instagram del estudio no está entre las cuentas que la cuenta publicitaria puede usar.')
  else if (!igs.length) problemas.push('No se pudo confirmar que la cuenta publicitaria pueda usar el Instagram del estudio (asignalo como activo al usuario del sistema y a la cuenta publicitaria).')
  const geo = await buscarTucuman(c).catch(() => null)
  if (!geo) problemas.push('No se encontró la provincia de Tucumán en la segmentación: los anuncios irían a toda la Argentina.')
  try {
    await crearAnuncio(c, {
      nombre: 'Prueba de validación (no se crea)', igUserId: ig ?? '', mediaId: '', objetivo: (await leerConfig(admin)).objetivo,
      presupuestoDiario: 1000, moneda, dias: 1, edadMin: 25, edadMax: 65, geoKey: geo?.key ?? null, validar: true,
    })
    r.validacion_campana = 'ok'
  } catch (e) {
    problemas.push(`Meta rechaza crear campañas: ${e instanceof Error ? e.message : e}`)
  }
  const cuenta = r.cuenta as { nombre?: string } | undefined
  await admin.from('anuncios_config').update({
    moneda, cuenta_nombre: cuenta?.nombre ?? null, geo_key: geo?.key ?? null, geo_nombre: geo?.nombre ?? null,
    verificado_at: new Date().toISOString(), verificacion: { ...r, problemas },
  }).eq('id', 1)
  return { ok: true, listo: problemas.length === 0, problemas, ...r }
}

async function igUserId(admin: Admin): Promise<string | null> {
  const { data } = await admin.from('social_connections').select('account_id').eq('provider', 'instagram')
    .not('account_id', 'is', null).limit(1).maybeSingle()
  return (data as { account_id?: string } | null)?.account_id ?? null
}

// ── Proponer ────────────────────────────────────────────────────────────────

interface Candidata {
  externo_id: string; contenido_id: string | null; tipo: string; url: string | null; texto: string | null
  miniatura: string | null; contenido_titulo: string | null; fecha: string; alcance: number; vistas: number
  me_gusta: number; comentarios: number; compartidos: number; guardados: number; interacciones: number
}

/** Alcance que se supone cuando Meta no lo informa (falta el permiso de métricas): solo para ordenar. */
const ALCANCE_SUPUESTO = 300

export function puntaje(c: Pick<Candidata, 'alcance' | 'me_gusta' | 'comentarios' | 'compartidos' | 'guardados'>): number {
  const valor = (c.me_gusta ?? 0) + 2 * (c.comentarios ?? 0) + 3 * (c.compartidos ?? 0) + 3 * (c.guardados ?? 0)
  return valor / (c.alcance && c.alcance > 0 ? c.alcance : ALCANCE_SUPUESTO)
}

function motivoDe(c: Candidata): string {
  if (!c.alcance) {
    const partes = [`${c.me_gusta ?? 0} me gusta`, `${c.comentarios ?? 0} comentarios`]
    if (c.guardados) partes.push(`${c.guardados} guardados`)
    if (c.compartidos) partes.push(`${c.compartidos} compartidos`)
    return `${partes.join(', ')} sin pagar`
  }
  const pct = ((c.me_gusta + c.comentarios + c.compartidos + c.guardados) / Math.max(c.alcance, 1)) * 100
  const partes = [`llegó a ${c.alcance.toLocaleString('es-AR')} cuentas sin pagar`,
    `${pct.toLocaleString('es-AR', { maximumFractionDigits: 1 })} % interactuó`]
  if (c.guardados) partes.push(`${c.guardados} la guardaron`)
  if (c.compartidos) partes.push(`${c.compartidos} la compartieron`)
  return partes.join(', ')
}

const tituloDe = (c: Candidata) =>
  (c.contenido_titulo || (c.texto ?? '').split('\n')[0] || `Publicación ${c.externo_id}`).slice(0, 120)

export async function proponerAnuncios(admin: Admin, opciones: { cantidad?: number; manual?: boolean } = {}): Promise<Record<string, unknown>> {
  const cfg = await leerConfig(admin)
  if (!opciones.manual) {
    if (!adsConfig()) {
      // Hasta que se conecte, cada sábado le recuerda a Marco lo que falta (pedido suyo del 05/12/2026).
      await avisar(admin, {
        tipo: 'anuncio', estado: 'Falta conectar la cuenta de Meta Ads: esta semana no hay propuestas',
        lineas: ['Pasos y prompt para el agente en docs/redes/prompt-meta-ads.md: crear la cuenta publicitaria en ' +
          'pesos con tarjeta, conectarle el Instagram, generar el token del usuario del sistema, cargarlo como ' +
          'META_ADS_TOKEN y pasarle a Claude el número act_… de la cuenta.'],
      }, true)
      return { ok: true, propuestas: 0, motivo: 'Todavía no está la cuenta publicitaria (se avisó a Marco).' }
    }
    if (cfg.tope_mes <= 0) return { ok: true, propuestas: 0, motivo: 'El tope del mes está en cero.' }
  }
  const cantidad = Math.max(0, Math.min(opciones.cantidad ?? cfg.propuestas_semana, 7))
  if (!cantidad) return { ok: true, propuestas: 0, motivo: 'Cero propuestas por semana.' }

  const desde = new Date(Date.now() - DIAS_CANDIDATAS * 86_400_000).toISOString()
  const { data, error } = await admin.from('redes_resultados')
    .select('externo_id, contenido_id, tipo, url, texto, miniatura, contenido_titulo, fecha, alcance, vistas, me_gusta, comentarios, compartidos, guardados, interacciones')
    .eq('red', 'instagram').gte('publicado_at', desde).neq('tipo', 'historia')
  if (error) throw error
  const ultima = new Map<string, Candidata>()
  for (const f of (data ?? []) as Candidata[]) {
    const prev = ultima.get(f.externo_id)
    if (!prev || f.fecha > prev.fecha) ultima.set(f.externo_id, f)
  }
  const { data: ya } = await admin.from('anuncios').select('externo_id')
  const usados = new Set((ya ?? []).map((x) => (x as { externo_id: string }).externo_id))
  const elegidas = [...ultima.values()]
    .filter((c) => !usados.has(c.externo_id) &&
      ((c.alcance ?? 0) >= ALCANCE_MINIMO || (!c.alcance && (c.me_gusta ?? 0) + (c.comentarios ?? 0) > 0)))
    .sort((a, b) => puntaje(b) - puntaje(a))
    .slice(0, cantidad)
  if (!elegidas.length) return { ok: true, propuestas: 0, motivo: 'No hay publicaciones nuevas con resultados para comparar.' }

  const filas = elegidas.map((c) => ({
    externo_id: c.externo_id, contenido_id: c.contenido_id, titulo: tituloDe(c), url: c.url, miniatura: c.miniatura,
    motivo: motivoDe(c), objetivo: cfg.objetivo, presupuesto_diario: cfg.presupuesto_diario, dias: cfg.dias,
    edad_min: cfg.edad_min, edad_max: cfg.edad_max,
  }))
  const { data: creadas, error: e2 } = await admin.from('anuncios').insert(filas).select(COLUMNAS)
  if (e2) throw e2
  for (const a of (creadas ?? []) as Anuncio[]) await mandarPropuesta(admin, a, cfg)
  return { ok: true, propuestas: creadas?.length ?? 0 }
}

// ── Telegram ────────────────────────────────────────────────────────────────

function avisoPropuesta(a: Anuncio, cfg: ConfigAnuncios, mes?: { gastado: number; comprometido: number }): Aviso {
  const total = a.presupuesto_diario * a.dias
  const lugar = cfg.geo_nombre ? `Tucumán` : 'toda la Argentina'
  const lineas = [
    a.motivo ? `Por qué: ${a.motivo}.` : '',
    `Propuesta: ${plata(a.presupuesto_diario, cfg.moneda)} por día durante ${a.dias} días (${plata(total, cfg.moneda)} en total), ${lugar}, ${a.edad_min} a ${a.edad_max} años, ${PARA_QUE[a.objetivo]}.`,
    mes && cfg.tope_mes > 0 ? `Del tope del mes (${plata(cfg.tope_mes, cfg.moneda)}) quedan ${plata(Math.max(cfg.tope_mes - mes.gastado - mes.comprometido, 0), cfg.moneda)}.` : '',
    a.url ?? '',
  ]
  return { tipo: 'anuncio', id: a.id, titulo: a.titulo, estado: 'Espera tu OK', lineas }
}

const botonesPropuesta = (id: string) => ({
  inline_keyboard: [
    [{ text: 'Promocionar', callback_data: `an_ok:${id}` }, { text: 'Con la mitad', callback_data: `an_mit:${id}` }],
    [{ text: 'No', callback_data: `an_no:${id}` }],
    [BOTON_VER],
  ],
})

export async function mandarPropuesta(admin: Admin, a: Anuncio, cfg?: ConfigAnuncios) {
  const chat = chatMarco()
  if (!chat) return
  const c = cfg ?? await leerConfig(admin)
  const mes = await cuentasDelMes(admin)
  const aviso = avisoPropuesta(a, c, mes)
  const r = await tg('sendMessage', { chat_id: chat, text: textoAviso(aviso), disable_web_page_preview: false, reply_markup: botonesPropuesta(a.id) })
  const mid = (r.result as { message_id?: number } | undefined)?.message_id
  if (mid) await admin.from('anuncios').update({ telegram_message_id: mid }).eq('id', a.id)
  await pushMarco(admin, { ...pushDeAviso(aviso, APP_URL), url: '/contenidos?tab=resultados' })
}

/** Aviso de anuncios con el formato único; con `push`, también al celular (lo que pide algo a Marco o falló). */
async function avisar(admin: Admin, aviso: Aviso, push = false) {
  const chat = chatMarco()
  if (chat) {
    await tg('sendMessage', {
      chat_id: chat, text: textoAviso(aviso).slice(0, 4096), disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [[BOTON_VER]] },
    })
  }
  if (push) await pushMarco(admin, { ...pushDeAviso(aviso, APP_URL), url: '/contenidos?tab=resultados' })
}

/** Botones an_ok, an_mit, an_no (propuesta) y an_pau (pausar uno que corre). Solo desde el chat de Marco. */
export async function callbackAnuncio(admin: Admin, callbackId: string, chatId: number, messageId: number, accion: string, id: string): Promise<boolean> {
  if (!['an_ok', 'an_mit', 'an_no', 'an_pau'].includes(accion)) return false
  const responder = (text?: string) => tg('answerCallbackQuery', { callback_query_id: callbackId, ...(text ? { text } : {}) })
  const editar = (text: string) => tg('editMessageText', { chat_id: chatId, message_id: messageId, text, disable_web_page_preview: true })
  if (chatId !== chatMarco()) { await responder('Solo Marco aprueba anuncios'); return true }

  if (accion === 'an_no') {
    const r = await descartarAnuncio(admin, id)
    await responder(r.ok ? 'Descartado' : r.error)
    if (r.ok) await editar(textoHecho(id, `No se promociona: «${r.titulo}»`))
    return true
  }
  if (accion === 'an_pau') {
    const r = await pausarAnuncio(admin, id)
    await responder(r.ok ? 'Pausado' : r.error)
    if (r.ok) await editar(textoHecho(id, `Pausado: «${r.titulo}». Se reanuda desde Contenidos › Resultados`))
    return true
  }
  await responder('Creando el anuncio…')
  const r = await aprobarAnuncio(admin, id, { mitad: accion === 'an_mit' })
  if (r.ok) await editar(textoHecho(id, `Promocionando «${r.titulo}»: ${r.resumen}`))
  else await tg('sendMessage', { chat_id: chatId, text: textoNoSePudo(id, `Crear el anuncio: ${r.error}`), disable_web_page_preview: true })
  return true
}

// ── Aprobar, descartar, pausar ──────────────────────────────────────────────

type Resultado = { ok: true; titulo: string; resumen?: string } | { ok: false; error: string; titulo?: string }

export async function aprobarAnuncio(admin: Admin, id: string, o: { usuario?: string; mitad?: boolean; presupuesto_diario?: number; dias?: number } = {}): Promise<Resultado> {
  const c = adsConfig()
  if (!c) return { ok: false, error: 'Todavía no está cargada la cuenta publicitaria de Meta.' }
  const cfg = await leerConfig(admin)
  if (cfg.tope_mes <= 0) return { ok: false, error: 'El tope de gasto del mes está en cero: definilo en Contenidos › Resultados › Anuncios.' }

  const { data } = await admin.from('anuncios').select(COLUMNAS).eq('id', id).maybeSingle()
  const a = data as Anuncio | null
  if (!a) return { ok: false, error: 'Esa propuesta ya no está.' }
  if (!['propuesto', 'error'].includes(a.estado)) return { ok: false, error: `Ya está ${a.estado}.`, titulo: a.titulo ?? '' }

  let diario = o.presupuesto_diario && o.presupuesto_diario > 0 ? o.presupuesto_diario : a.presupuesto_diario
  if (o.mitad) diario = Math.round(diario / 2)
  const dias = o.dias && o.dias > 0 ? Math.min(o.dias, 30) : a.dias
  const total = diario * dias
  const mes = await cuentasDelMes(admin)
  const queda = cfg.tope_mes - mes.gastado - mes.comprometido
  if (total > queda) {
    return { ok: false, titulo: a.titulo ?? '', error: `Se pasa del tope del mes: cuesta ${plata(total, cfg.moneda)} y quedan ${plata(Math.max(queda, 0), cfg.moneda)}.` }
  }
  // Toma la propuesta para que dos toques no creen dos anuncios.
  const { data: tomada } = await admin.from('anuncios')
    .update({ estado: 'creando', error: null, presupuesto_diario: diario, dias, aprobado_por: o.usuario ?? null, aprobado_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id).in('estado', ['propuesto', 'error']).select('id')
  if (!tomada?.length) return { ok: false, error: 'Ya se está creando.', titulo: a.titulo ?? '' }

  const ig = await igUserId(admin)
  try {
    if (!ig) throw new AdsError('Instagram no está conectado en el sistema.')
    const r = await crearAnuncio(c, {
      nombre: `Estudio · ${a.titulo ?? a.externo_id}`, igUserId: ig, mediaId: a.externo_id, objetivo: a.objetivo,
      presupuestoDiario: diario, moneda: cfg.moneda, dias, edadMin: a.edad_min, edadMax: a.edad_max, geoKey: cfg.geo_key,
      ...(a.objetivo === 'consultas' ? { enlace: enlaceConsultas(a.id) } : {}),
    })
    if (!('campaign_id' in r)) throw new AdsError('Meta no devolvió la campaña.')
    await admin.from('anuncios').update({
      estado: 'activo', campaign_id: r.campaign_id, adset_id: r.adset_id, creative_id: r.creative_id, ad_id: r.ad_id,
      inicio_at: r.inicio, fin_at: r.fin, updated_at: new Date().toISOString(),
    }).eq('id', id)
    return { ok: true, titulo: a.titulo ?? '', resumen: `${plata(diario, cfg.moneda)} por día durante ${dias} días (${plata(total, cfg.moneda)})` }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await admin.from('anuncios').update({ estado: 'error', error: msg, aprobado_at: null, updated_at: new Date().toISOString() }).eq('id', id)
    return { ok: false, error: msg, titulo: a.titulo ?? '' }
  }
}

export async function descartarAnuncio(admin: Admin, id: string): Promise<Resultado> {
  const { data } = await admin.from('anuncios').update({ estado: 'descartado', updated_at: new Date().toISOString() })
    .eq('id', id).in('estado', ['propuesto', 'error']).select('titulo')
  const t = (data?.[0] as { titulo?: string } | undefined)?.titulo
  return data?.length ? { ok: true, titulo: t ?? '' } : { ok: false, error: 'Ya no está para descartar.' }
}

export async function pausarAnuncio(admin: Admin, id: string): Promise<Resultado> {
  const c = adsConfig()
  const { data } = await admin.from('anuncios').select('titulo, estado, campaign_id').eq('id', id).maybeSingle()
  const a = data as { titulo: string; estado: string; campaign_id: string | null } | null
  if (!a || a.estado !== 'activo' || !a.campaign_id) return { ok: false, error: 'No está corriendo.' }
  if (!c) return { ok: false, error: 'Falta la cuenta publicitaria.' }
  try { await pausarCampana(c, a.campaign_id) } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) } }
  await admin.from('anuncios').update({ estado: 'pausado', updated_at: new Date().toISOString() }).eq('id', id)
  return { ok: true, titulo: a.titulo }
}

export async function reanudarAnuncio(admin: Admin, id: string): Promise<Resultado> {
  const c = adsConfig()
  const { data } = await admin.from('anuncios').select('titulo, estado, campaign_id, fin_at, gasto, presupuesto_diario, dias').eq('id', id).maybeSingle()
  const a = data as { titulo: string; estado: string; campaign_id: string | null; fin_at: string | null; gasto: number; presupuesto_diario: number; dias: number } | null
  if (!a || a.estado !== 'pausado' || !a.campaign_id) return { ok: false, error: 'No está pausado.' }
  if (a.fin_at && new Date(a.fin_at).getTime() < Date.now()) return { ok: false, error: 'Ya terminó su período.' }
  if (!c) return { ok: false, error: 'Falta la cuenta publicitaria.' }
  const cfg = await leerConfig(admin)
  const mes = await cuentasDelMes(admin)
  const falta = Math.max(a.presupuesto_diario * a.dias - a.gasto, 0)
  if (mes.gastado + mes.comprometido + falta > cfg.tope_mes) return { ok: false, error: 'Reanudarlo pasaría el tope del mes.' }
  try { await reanudarCampana(c, a.campaign_id) } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) } }
  await admin.from('anuncios').update({ estado: 'activo', updated_at: new Date().toISOString() }).eq('id', id)
  return { ok: true, titulo: a.titulo }
}

// ── Control diario ──────────────────────────────────────────────────────────

/** Consultas que entraron a MR System desde este anuncio (utm_campaign que guardó la web). */
async function consultasDe(admin: Admin, id: string): Promise<number> {
  const { count, error } = await admin.from('consultas').select('id', { count: 'exact', head: true })
    .eq('origen_web->>utm_campaign', campanaDe(id))
  if (error) throw error
  return count ?? 0
}

export async function controlAnuncios(admin: Admin): Promise<Record<string, unknown>> {
  const c = adsConfig()
  if (!c) return { ok: true, revisados: 0, motivo: 'Sin cuenta publicitaria.' }
  const cfg = await leerConfig(admin)
  const { data } = await admin.from('anuncios').select(COLUMNAS).in('estado', ['activo', 'pausado'])
  const lista = (data ?? []) as Anuncio[]
  const avisos: string[] = []
  const errores: string[] = []
  for (const a of lista) {
    if (!a.campaign_id) continue
    try {
      const m = await metricasCampana(c, a.campaign_id)
      const paraConsultas = a.objetivo === 'consultas'
      const consultas = paraConsultas ? await consultasDe(admin, a.id) : 0
      const terminado = (a.fin_at && new Date(a.fin_at).getTime() < Date.now()) || ['COMPLETED', 'DELETED', 'ARCHIVED'].includes(m.estado_meta ?? '')
      const cambios: Record<string, unknown> = {
        gasto: m.gasto, alcance: m.alcance, impresiones: m.impresiones, interacciones: m.interacciones,
        visitas_perfil: m.visitas_perfil, clics: m.clics, consultas, metricas: { ...m.crudo, estado_meta: m.estado_meta }, metricas_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      if (terminado) {
        cambios.estado = 'terminado'
        avisos.push(`Terminó «${a.titulo}»: gastó ${plata(m.gasto, cfg.moneda)}, llegó a ${m.alcance.toLocaleString('es-AR')} cuentas y ${paraConsultas
          ? `trajo ${m.clics} clics y ${consultas} consultas${consultas ? ` (${plata(m.gasto / consultas, cfg.moneda)} cada una)` : ''}`
          : `${m.interacciones} interacciones`}.`)
      } else if (a.estado === 'activo' && a.inicio_at && Date.now() - new Date(a.inicio_at).getTime() > 48 * 3600_000 &&
        m.gasto >= 0.25 * a.presupuesto_diario * a.dias && (paraConsultas ? m.clics : m.interacciones) === 0) {
        await pausarCampana(c, a.campaign_id)
        cambios.estado = 'pausado'
        avisos.push(`Pausé «${a.titulo}»: gastó ${plata(m.gasto, cfg.moneda)} y nadie ${paraConsultas ? 'tocó el botón' : 'interactuó'}. Se reanuda desde Contenidos › Resultados.`)
      }
      await admin.from('anuncios').update(cambios).eq('id', a.id)
    } catch (e) {
      errores.push(`${a.titulo}: ${e instanceof Error ? e.message : e}`)
    }
  }
  // Tope del mes: si lo gastado llegó, se pausa todo lo que corre.
  const mes = await cuentasDelMes(admin)
  if (cfg.tope_mes > 0 && mes.gastado >= cfg.tope_mes) {
    const { data: activos } = await admin.from('anuncios').select('id, campaign_id').eq('estado', 'activo')
    for (const x of (activos ?? []) as { id: string; campaign_id: string | null }[]) {
      if (!x.campaign_id) continue
      try { await pausarCampana(c, x.campaign_id); await admin.from('anuncios').update({ estado: 'pausado' }).eq('id', x.id) } catch { /* sigue */ }
    }
    if (activos?.length) avisos.push(`Se llegó al tope del mes (${plata(cfg.tope_mes, cfg.moneda)}): pausé ${activos.length} anuncio(s).`)
  }
  if (avisos.length || errores.length) {
    await avisar(admin, {
      tipo: errores.length ? 'error' : 'anuncio', estado: 'Control de los anuncios de Instagram',
      lineas: [...avisos, ...(errores.length ? ['No pude leer:', ...errores] : [])],
    }, errores.length > 0)
  }
  return { ok: true, revisados: lista.length, avisos, errores, mes }
}
