// Marketing API de Meta para promocionar en Instagram publicaciones que ya salieron (05/12/2026).
// La usa _shared/anuncios.ts. Sin APIs de Deno (lee el entorno por globalThis): lo testea vitest desde
// frontend/src/test/meta-ads.test.ts.
//
// Credenciales (no salen del servidor):
//   META_ADS_TOKEN       token de un usuario del sistema del portfolio «Marco Rossi Abogado», con ads_management y
//                        ads_read, y con la cuenta publicitaria y la cuenta de Instagram asignadas como activos.
//                        Es aparte del token de publicación (ese no tiene permisos de anuncios).
//   META_AD_ACCOUNT_ID   id de la cuenta publicitaria (con o sin «act_»). No es secreto.
//
// Cada anuncio es una campaña propia (campaña → conjunto → creativo → anuncio) que se crea en pausa y se prende al
// final; si algo falla en el medio, se borra lo creado. Documentación revisada el 05/12/2026 (v27.0):
//   https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group
//   https://developers.facebook.com/docs/marketing-api/reference/ad-campaign
//   https://developers.facebook.com/docs/marketing-api/reference/ad-creative  (source_instagram_media_id, instagram_user_id)
//   https://developers.facebook.com/docs/marketing-api/audiences/reference/targeting-search
//   https://developers.facebook.com/docs/marketing-api/insights

/** Variable de entorno de Deno, sin nombrar Deno (el frontend también compila este archivo para el test). */
const env = (k: string): string =>
  (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k) ?? ''

export const ADS_GRAPH = 'https://graph.facebook.com/v27.0'

/** Monedas que Meta maneja sin centavos (los presupuestos van en la unidad menor de la moneda). */
const SIN_CENTAVOS = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'])
export const unidadMenor = (monto: number, moneda: string) => Math.round(monto * (SIN_CENTAVOS.has(moneda) ? 1 : 100))

export type Objetivo = 'alcance' | 'interaccion' | 'consultas'

/** Para qué es cada objetivo, como se le cuenta a Marco. */
export const PARA_QUE: Record<Objetivo, string> = {
  alcance: 'para que la vea más gente',
  interaccion: 'para que más gente interactúe',
  consultas: 'con un botón a «Contanos tu caso», para que te consulten',
}

/** Página de destino del objetivo «consultas» (recepción de la web; con www, así no pasa por la redirección). */
const URL_CONSULTAS = 'https://www.marcorossi.com.ar/contanos-tu-caso'

/** utm_campaign de un anuncio: con esto se cuentan las consultas que trajo (consultas.origen_web). */
export const campanaDe = (anuncioId: string) => `anuncio-${anuncioId}`

export function enlaceConsultas(anuncioId: string): string {
  const q = new URLSearchParams({ utm_source: 'instagram', utm_medium: 'paid', utm_campaign: campanaDe(anuncioId) })
  return `${URL_CONSULTAS}?${q}`
}

export class AdsError extends Error {
  code?: number
  subcode?: number
  constructor(m: string, code?: number, subcode?: number) { super(m); this.name = 'AdsError'; this.code = code; this.subcode = subcode }
}

export interface AdsConfig { token: string; cuenta: string }

/** Las credenciales, o null si todavía no están cargadas. */
export function adsConfig(): AdsConfig | null {
  const token = env('META_ADS_TOKEN').trim()
  const cuenta = env('META_AD_ACCOUNT_ID').trim().replace(/^act_/, '')
  if (!token || !/^\d+$/.test(cuenta)) return null
  return { token, cuenta }
}

/** Pistas para diagnosticar las credenciales sin mostrarlas. */
export function pistasCredenciales() {
  const crudo = env('META_ADS_TOKEN')
  const cuenta = env('META_AD_ACCOUNT_ID').trim()
  return {
    token_cargado: crudo.trim().length > 0,
    largo_token: crudo.trim().length,
    token_con_espacios: crudo !== crudo.trim(),
    cuenta_cargada: cuenta.length > 0,
    cuenta_valida: /^(act_)?\d+$/.test(cuenta),
  }
}

function errorDe(d: { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string; error_user_title?: string } }): AdsError {
  const e = d.error ?? {}
  const msg = e.error_user_msg || e.error_user_title || e.message || 'Error de Meta'
  return new AdsError(`${msg}${e.code ? ` (código ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ''})` : ''}`, e.code, e.error_subcode)
}

export async function adsGet<T = Record<string, unknown>>(c: AdsConfig, ruta: string, params: Record<string, string> = {}): Promise<T> {
  const u = new URL(`${ADS_GRAPH}/${ruta.replace(/^\//, '')}`)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  u.searchParams.set('access_token', c.token)
  const r = await fetch(u)
  const d = await r.json().catch(() => ({}))
  if (!r.ok || d.error) throw errorDe(d)
  return d as T
}

export async function adsPost<T = Record<string, unknown>>(c: AdsConfig, ruta: string, campos: Record<string, unknown>): Promise<T> {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(campos)) {
    if (v === undefined || v === null) continue
    body.set(k, typeof v === 'string' ? v : JSON.stringify(v))
  }
  body.set('access_token', c.token)
  const r = await fetch(`${ADS_GRAPH}/${ruta.replace(/^\//, '')}`, { method: 'POST', body })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || d.error) throw errorDe(d)
  return d as T
}

async function adsDelete(c: AdsConfig, id: string) {
  const u = new URL(`${ADS_GRAPH}/${id}`)
  u.searchParams.set('access_token', c.token)
  await fetch(u, { method: 'DELETE' }).catch(() => {})
}

// ── Cuenta ──────────────────────────────────────────────────────────────────

export interface CuentaAds {
  nombre: string
  estado: number                // 1 = activa; 2 = deshabilitada; 3 = con deuda; 7/8/9 = en revisión o cierre…
  estado_texto: string
  moneda: string
  zona: string
  tiene_medio_de_pago: boolean
  tope_cuenta: number | null    // spend_cap de la cuenta, en la moneda
}

const ESTADOS: Record<number, string> = {
  1: 'activa', 2: 'deshabilitada', 3: 'con un pago pendiente', 7: 'en revisión de riesgo', 8: 'con una liquidación pendiente',
  9: 'en período de gracia', 100: 'por cerrarse', 101: 'cerrada', 201: 'activa (cualquiera)', 202: 'cerrada (cualquiera)',
}

export async function leerCuentaAds(c: AdsConfig): Promise<CuentaAds> {
  const d = await adsGet<{ name?: string; account_status?: number; currency?: string; timezone_name?: string; funding_source?: string; funding_source_details?: unknown; spend_cap?: string }>(
    c, `act_${c.cuenta}`, { fields: 'name,account_status,currency,timezone_name,funding_source,funding_source_details,spend_cap' },
  )
  const moneda = d.currency ?? 'ARS'
  const cap = Number(d.spend_cap ?? 0)
  return {
    nombre: d.name ?? '',
    estado: d.account_status ?? 0,
    estado_texto: ESTADOS[d.account_status ?? 0] ?? `estado ${d.account_status}`,
    moneda,
    zona: d.timezone_name ?? '',
    tiene_medio_de_pago: Boolean(d.funding_source || d.funding_source_details),
    tope_cuenta: cap > 0 ? cap / (SIN_CENTAVOS.has(moneda) ? 1 : 100) : null,
  }
}

/** Permisos del token (los que dio por buenos). */
export async function permisosToken(c: AdsConfig): Promise<string[]> {
  const d = await adsGet<{ data?: { permission: string; status: string }[] }>(c, 'me/permissions')
  return (d.data ?? []).filter((p) => p.status === 'granted').map((p) => p.permission)
}

/** Cuentas de Instagram que la cuenta publicitaria puede usar en anuncios. */
export async function instagramDeLaCuenta(c: AdsConfig): Promise<{ id: string; usuario: string }[]> {
  for (const edge of ['instagram_accounts', 'connected_instagram_accounts']) {
    try {
      const d = await adsGet<{ data?: { id: string; username?: string }[] }>(c, `act_${c.cuenta}/${edge}`, { fields: 'id,username' })
      if (d.data?.length) return d.data.map((x) => ({ id: x.id, usuario: x.username ?? '' }))
    } catch { /* el otro edge */ }
  }
  return []
}

/** Clave de la provincia de Tucumán para la segmentación. */
export async function buscarTucuman(c: AdsConfig): Promise<{ key: string; nombre: string } | null> {
  for (const q of ['Tucumán', 'Tucuman']) {
    const d = await adsGet<{ data?: { key: string; name: string; type: string; country_code: string }[] }>(c, 'search', {
      type: 'adgeolocation', q, location_types: '["region"]', country_code: 'AR',
    })
    const r = (d.data ?? []).find((x) => x.country_code === 'AR' && x.type === 'region')
    if (r) return { key: r.key, nombre: r.name }
  }
  return null
}

// ── Crear, pausar y medir ───────────────────────────────────────────────────

export interface PedidoAnuncio {
  nombre: string
  igUserId: string
  mediaId: string
  objetivo: Objetivo
  presupuestoDiario: number    // en la moneda de la cuenta
  moneda: string
  dias: number
  edadMin: number
  edadMax: number
  geoKey: string | null        // sin clave: toda la Argentina
  enlace?: string              // destino del botón; obligatorio con el objetivo «consultas»
  validar?: boolean            // solo valida la campaña (no crea nada)
}

export interface AnuncioCreado { campaign_id: string; adset_id: string; creative_id: string; ad_id: string; inicio: string; fin: string }

const ESPEC: Record<Objetivo, { objective: string; optimization_goal: string; billing_event: string; destination_type?: string }> = {
  alcance: { objective: 'OUTCOME_AWARENESS', optimization_goal: 'REACH', billing_event: 'IMPRESSIONS' },
  interaccion: { objective: 'OUTCOME_ENGAGEMENT', optimization_goal: 'POST_ENGAGEMENT', billing_event: 'IMPRESSIONS', destination_type: 'ON_POST' },
  consultas: { objective: 'OUTCOME_TRAFFIC', optimization_goal: 'LINK_CLICKS', billing_event: 'IMPRESSIONS', destination_type: 'WEBSITE' },
}

export function segmentacion(p: Pick<PedidoAnuncio, 'geoKey' | 'edadMin' | 'edadMax'>) {
  return {
    geo_locations: p.geoKey ? { regions: [{ key: p.geoKey }] } : { countries: ['AR'] },
    age_min: p.edadMin,
    age_max: p.edadMax,
    publisher_platforms: ['instagram'],
    instagram_positions: ['stream', 'story', 'reels', 'explore'],
  }
}

/** El creativo: la publicación tal cual y, para «consultas», el botón «Más información» al sitio. */
export function creativo(p: Pick<PedidoAnuncio, 'nombre' | 'igUserId' | 'mediaId' | 'objetivo' | 'enlace'>) {
  if (p.objetivo === 'consultas' && !p.enlace) throw new AdsError('Falta el enlace del anuncio para recibir consultas.')
  return {
    name: `${p.nombre.slice(0, 360)} · creativo`,
    instagram_user_id: p.igUserId,
    source_instagram_media_id: p.mediaId,
    ...(p.objetivo === 'consultas' ? { call_to_action: { type: 'LEARN_MORE', value: { link: p.enlace } } } : {}),
  }
}

/**
 * Crea el anuncio entero en pausa y lo prende al final. Si algo falla, borra la campaña (con todo lo de adentro) y
 * tira el error de Meta. Con `validar`, solo pasa la campaña por las reglas de Meta (execution_options validate_only).
 */
export async function crearAnuncio(c: AdsConfig, p: PedidoAnuncio): Promise<AnuncioCreado | { validado: true }> {
  const e = ESPEC[p.objetivo]
  const campana = {
    name: p.nombre.slice(0, 380),
    objective: e.objective,
    status: 'PAUSED',
    special_ad_categories: [],
    is_adset_budget_sharing_enabled: false,
  }
  if (p.validar) {
    await adsPost(c, `act_${c.cuenta}/campaigns`, { ...campana, execution_options: ['validate_only'] })
    return { validado: true }
  }
  const inicio = new Date(Date.now() + 5 * 60_000)
  const fin = new Date(inicio.getTime() + p.dias * 86_400_000)
  let campaignId = ''
  try {
    campaignId = (await adsPost<{ id: string }>(c, `act_${c.cuenta}/campaigns`, campana)).id
    const adset = await adsPost<{ id: string }>(c, `act_${c.cuenta}/adsets`, {
      name: `${p.nombre.slice(0, 360)} · conjunto`,
      campaign_id: campaignId,
      status: 'PAUSED',
      daily_budget: unidadMenor(p.presupuestoDiario, p.moneda),
      start_time: inicio.toISOString(),
      end_time: fin.toISOString(),
      optimization_goal: e.optimization_goal,
      billing_event: e.billing_event,
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      ...(e.destination_type ? { destination_type: e.destination_type } : {}),
      targeting: segmentacion(p),
    })
    const creado = await adsPost<{ id: string }>(c, `act_${c.cuenta}/adcreatives`, creativo(p))
    const ad = await adsPost<{ id: string }>(c, `act_${c.cuenta}/ads`, {
      name: p.nombre.slice(0, 380),
      adset_id: adset.id,
      creative: { creative_id: creado.id },
      status: 'ACTIVE',
    })
    await adsPost(c, adset.id, { status: 'ACTIVE' })
    await adsPost(c, campaignId, { status: 'ACTIVE' })
    return { campaign_id: campaignId, adset_id: adset.id, creative_id: creado.id, ad_id: ad.id, inicio: inicio.toISOString(), fin: fin.toISOString() }
  } catch (err) {
    if (campaignId) await adsDelete(c, campaignId)
    throw err
  }
}

export async function pausarCampana(c: AdsConfig, campaignId: string) {
  await adsPost(c, campaignId, { status: 'PAUSED' })
}
export async function reanudarCampana(c: AdsConfig, campaignId: string) {
  await adsPost(c, campaignId, { status: 'ACTIVE' })
}

export interface MetricasAnuncio {
  gasto: number; alcance: number; impresiones: number; interacciones: number; visitas_perfil: number
  clics: number                 // toques en el enlace del anuncio
  estado_meta: string | null; crudo: Record<string, unknown>
}

type Accion = { action_type: string; value: string }
const sumar = (acciones: Accion[] | undefined, tipos: string[]) =>
  (acciones ?? []).filter((a) => tipos.includes(a.action_type)).reduce((s, a) => s + Number(a.value || 0), 0)

export async function metricasCampana(c: AdsConfig, campaignId: string): Promise<MetricasAnuncio> {
  const [ins, camp] = await Promise.all([
    adsGet<{ data?: Record<string, unknown>[] }>(c, `${campaignId}/insights`, { fields: 'spend,reach,impressions,actions', date_preset: 'maximum' }),
    adsGet<{ effective_status?: string }>(c, campaignId, { fields: 'effective_status' }).catch(() => ({ effective_status: undefined })),
  ])
  const f = (ins.data ?? [])[0] ?? {}
  const acciones = f.actions as Accion[] | undefined
  return {
    gasto: Number(f.spend ?? 0),
    alcance: Number(f.reach ?? 0),
    impresiones: Number(f.impressions ?? 0),
    // post_engagement ya suma me gusta, comentarios y guardados; si Meta no lo trae, se suman sueltos.
    interacciones: sumar(acciones, ['post_engagement']) ||
      sumar(acciones, ['like', 'comment', 'post', 'post_reaction', 'onsite_conversion.post_save']),
    visitas_perfil: sumar(acciones, ['ig_profile_visit', 'profile_visit', 'instagram_profile_visit']),
    clics: sumar(acciones, ['link_click']),
    estado_meta: camp.effective_status ?? null,
    crudo: f,
  }
}
