// LinkedIn diario de Marco: la parte que toca la base, la IA, Telegram y la API de LinkedIn. Las reglas (voz,
// limpieza, turnos, textos) están en linkedin-core.ts.
//
// Quién lo usa:
//   linkedin-publish { action: 'semana' }       cron del sábado (11:00 a 11:50 AR): arma los posts de la semana que
//                                               viene, uno por corrida, y al final manda «Aprobar los N».
//   linkedin-publish { action: 'preparar' }     el post de hoy (a mano; el cron diario se apagó el 01/12/2026).
//   linkedin-publish { action: 'programados' }  cron cada 5 min de 9:00 a 13:55 AR: publica lo aprobado cuya hora llegó.
//   telegram-contenido-webhook                  botones li_* y mensajes '/linkedin …' o respuestas a un borrador.
//   mcp (estudio_post_linkedin)                 un post que Marco escribió con Claude: queda para aprobar.
//
// Tablas: contenidos (categoria 'linkedin': el post, su estado y su fecha), linkedin_posts (origen, tema, fuente,
// material, intentos) y linkedin_telegram (qué mensaje de Telegram corresponde a qué post).

import { MODELO, RAZONAMIENTO_BAJO } from './modelos-ia.ts'
import { fetchOpenRouter } from './openrouter.ts'
import { extraerDeUrl, transcribeAudio } from './guion-reel-core.ts'
import { extracto, tocaPublicar } from './instagram.ts'
import {
  aLittleText, ahoraEnArgentina, botonAprobarSemana, botonesBorrador, botonesProgramado, correccionManual, cuandoSale,
  DIAS_REPETIR_IDEA, DIAS_VENCE_BORRADOR, diasLoteLinkedin, IDEAS_LINKEDIN, preguntaHumano, diaSemana, HORA_LINKEDIN,
  esHabil, hashtagsDeTexto, HISTORIAS_SISTEMA, leerPost, mensajeCorregir, mensajeOtraVersion, mensajeRedactar,
  pedidoLinkedin, PILAR, pilarDelDia, sumarDias, textoBorrador, type Turno, turnoParaAprobar, vicios, VOZ_MARCO,
  type MaterialPost, type Origen, type Pilar, type PostLinkedin,
} from './linkedin-core.ts'
import { LinkedinError, publicarPost, subirImagen } from './linkedin-api.ts'
import { APP_URL, type Aviso, cabecera, pushDeAviso, pushMarco, textoAviso, textoHecho, textoNoSePudo } from './avisos.ts'

// deno-lint-ignore no-explicit-any
type Admin = any

const TG = 'https://api.telegram.org'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const APP = 'https://app.marcorossi.com.ar'
const USO = 'linkedin-diario'

// ── Telegram ────────────────────────────────────────────────────────────────

type BotonTg = { text: string; callback_data?: string; url?: string }

/** Los posts de LinkedIn para aprobar están en Contenidos › Para revisar. */
const VER: BotonTg[] = [{ text: 'Ver en Contenidos', url: `${APP_URL}/contenidos?tab=revisar` }]

/** Push a Marco (lo que espera su OK y los errores), con el link a Para revisar. */
function push(admin: Admin, a: Aviso, url = '/contenidos?tab=revisar') {
  return pushMarco(admin, { ...pushDeAviso(a, APP_URL), url })
}

export function chatMarco(): number | null {
  const v = Number(Deno.env.get('TELEGRAM_MARCO_CHAT_ID') ?? '')
  return Number.isFinite(v) && v !== 0 ? v : null
}

async function tg(metodo: string, body: Record<string, unknown>): Promise<{ ok?: boolean; result?: { message_id?: number } }> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!token) return {}
  const r = await fetch(`${TG}/bot${token}/${metodo}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null)
  return (await r?.json().catch(() => ({}))) ?? {}
}

/** Manda un mensaje y devuelve su id. `respuesta`: abre la respuesta en el celular con ese texto de guía. */
async function mandar(chatId: number, text: string, opciones: { botones?: BotonTg[][]; respuesta?: string } = {}): Promise<number | null> {
  const markup = opciones.botones
    ? { inline_keyboard: opciones.botones }
    : opciones.respuesta ? { force_reply: true, input_field_placeholder: opciones.respuesta.slice(0, 64) } : undefined
  const r = await tg('sendMessage', { chat_id: chatId, text: text.slice(0, 4096), disable_web_page_preview: true, ...(markup ? { reply_markup: markup } : {}) })
  return r.result?.message_id ?? null
}

async function sinBotones(chatId: number, messageId: number) {
  await tg('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } })
}

async function responderBoton(callbackId: string, text?: string) {
  await tg('answerCallbackQuery', { callback_query_id: callbackId, ...(text ? { text } : {}) })
}

async function anotarMensaje(admin: Admin, messageId: number | null, chatId: number, contenidoId: string | null) {
  if (!messageId) return
  await admin.from('linkedin_telegram').upsert({ message_id: messageId, chat_id: chatId, contenido_id: contenidoId })
}

function enSegundoPlano(p: Promise<unknown>) {
  const tarea = p.catch((e) => console.error(`[${USO}]`, e))
  // deno-lint-ignore no-explicit-any
  const er = (globalThis as any).EdgeRuntime
  if (er?.waitUntil) er.waitUntil(tarea)
}

// ── Conexión ────────────────────────────────────────────────────────────────

interface Conexion { user_id: string; access_token: string; account_id: string | null; expires_at: string | null }

/** La conexión con LinkedIn de Marco (la de TELEGRAM_TARGET_PROFILE_ID si está; si no, la última que se conectó). */
export async function conexionLinkedin(admin: Admin): Promise<Conexion | null> {
  const fijo = Deno.env.get('TELEGRAM_TARGET_PROFILE_ID')
  let q = admin.from('social_connections').select('user_id, access_token, account_id, expires_at').eq('provider', 'linkedin')
  if (fijo) q = q.eq('user_id', fijo)
  const { data } = await q.order('updated_at', { ascending: false }).limit(1).maybeSingle()
  return (data as Conexion | null) ?? null
}

/** Perfil de Marco: dueño de los posts. El que conectó LinkedIn; si no hay conexión, el primer director. */
export async function duenioLinkedin(admin: Admin): Promise<string | null> {
  const fijo = Deno.env.get('TELEGRAM_TARGET_PROFILE_ID')
  if (fijo) return fijo
  const conn = await conexionLinkedin(admin)
  if (conn?.user_id) return conn.user_id
  const { data } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
    .order('created_at', { ascending: true }).limit(1).maybeSingle()
  return (data as { id?: string } | null)?.id ?? null
}

// ── IA ──────────────────────────────────────────────────────────────────────

async function pedirPost(mensaje: string): Promise<PostLinkedin> {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) throw new Error('Falta OPENROUTER_API_KEY.')
  let pedido = mensaje
  let conVicios: PostLinkedin | null = null
  for (let intento = 0; intento < 3; intento++) {
    const res = await fetchOpenRouter(USO, OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': APP, 'X-Title': 'MR Abogado LinkedIn',
      },
      body: JSON.stringify({
        model: MODELO.preciso,
        messages: [{ role: 'system', content: VOZ_MARCO }, { role: 'user', content: pedido }],
        max_tokens: 2500,
        reasoning: RAZONAMIENTO_BAJO,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(90_000),
    })
    if (!res.ok) {
      console.error(`[${USO}] IA ${res.status}:`, (await res.text().catch(() => '')).slice(0, 300))
      continue
    }
    const d = await res.json() as { choices?: { message?: { content?: string } }[] }
    const post = leerPost(d.choices?.[0]?.message?.content)
    if (!post) continue
    const v = vicios(post.cuerpo)
    if (!v.length) return post
    // Se coló una fórmula de posteo automático: otra vuelta marcándola (si vuelve a pasar, va igual).
    conVicios = post
    pedido = `${mensaje}\n\nUna versión anterior tenía ${v.join(', ')}. Evitalo: escribilo como lo contaría Marco en una charla.`
  }
  if (conVicios) return conVicios
  throw new Error('La IA no devolvió un post que sirva. Probá de nuevo en un rato.')
}

async function recientes(admin: Admin): Promise<string[]> {
  const { data } = await admin.from('contenidos').select('titulo, cuerpo').eq('categoria', 'linkedin').is('deleted_at', null)
    .in('estado', ['en_revision', 'aprobado', 'publicado']).order('created_at', { ascending: false }).limit(10)
  return ((data ?? []) as { titulo: string; cuerpo: string | null }[])
    .map((r) => `${r.titulo}: ${extracto((r.cuerpo ?? '').split('\n')[0], 110)}`)
}

// ── Material del día ──────────────────────────────────────────────────────────

const TEMA_CONSULTA: Record<string, string> = {
  laboral_trabajador: 'laboral (trabajadores)', laboral_empleador: 'laboral (empleadores)', previsional: 'previsional',
  civil: 'civil', familia: 'familia', penal: 'penal', sucesiones: 'sucesiones', consumidor: 'consumidor',
}

async function fuentesUsadas(admin: Admin): Promise<Set<string>> {
  const { data } = await admin.from('linkedin_posts').select('fuente, created_at').not('fuente', 'is', null).limit(2000)
  // Las ideas y las historias del sistema pueden volver pasado un tiempo; el resto, nunca.
  const limite = new Date(Date.now() - DIAS_REPETIR_IDEA * 86_400_000).toISOString()
  return new Set(((data ?? []) as { fuente: string; created_at: string }[])
    .filter((r) => r.created_at >= limite || !/^(idea|sistema):/.test(r.fuente)).map((r) => r.fuente))
}

async function candidatos(admin: Admin, pilar: Pilar, hoy: string): Promise<MaterialPost[]> {
  const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString()
  const base = { pilar, origen: 'sistema' as Origen }
  if (pilar === 'actualidad') {
    const [notas, arts] = await Promise.all([
      admin.from('web_notas').select('id, titulo, bajada, cuerpo').eq('estado', 'publicada').gte('publicada_at', hace(120))
        .order('publicada_at', { ascending: false }).limit(8),
      admin.from('editorial_articulos').select('id, titulo, bajada, cuerpo').in('estado', ['aprobado', 'publicado'])
        .order('updated_at', { ascending: false }).limit(8),
    ])
    type Fila = { id: string; titulo: string; bajada: string | null; cuerpo: string | null }
    return [
      ...((notas.data ?? []) as Fila[]).map((n) => ({
        ...base, fuente: `nota:${n.id}`, descripcion: 'una nota publicada en la web del estudio',
        texto: `«${n.titulo}». ${n.bajada ?? ''}\n\n${extracto(n.cuerpo, 3000)}`,
      })),
      ...((arts.data ?? []) as Fila[]).map((a) => ({
        ...base, fuente: `articulo:${a.id}`, descripcion: 'un artículo de Editorial del estudio',
        texto: `«${a.titulo}». ${a.bajada ?? ''}\n\n${extracto(a.cuerpo, 3000)}`,
      })),
    ]
  }
  if (['ia', 'gobiernos', 'productividad', 'humano'].includes(pilar)) {
    // Rota por semana, para que no salgan siempre en el mismo orden.
    const ideas = IDEAS_LINKEDIN.filter((i) => i.pilar === pilar)
    const desde = Math.floor(Date.parse(hoy) / (7 * 86_400_000)) % ideas.length
    return [...ideas.slice(desde), ...ideas.slice(0, desde)].map((i) => ({
      ...base, fuente: `idea:${i.clave}`,
      descripcion: 'una idea para que Marco la desarrolle como opinión. Es un punto de vista, no algo que le pasó: no inventes escenas, conversaciones, clientes, alumnos ni experiencias suyas, ni digas que hizo o vio algo. Bajala a tierra con una situación común contada en general («cuando alguien…»)',
      texto: i.texto,
    }))
  }
  if (pilar === 'sistema') {
    return HISTORIAS_SISTEMA.map((h) => ({
      ...base, fuente: `sistema:${h.clave}`, descripcion: 'un hecho real del sistema del estudio (no le agregues nada)', texto: h.texto,
    }))
  }
  if (pilar === 'derecho') {
    // Lo que el estudio publicó en Instagram, lo más nuevo primero (las historias no: duran un día y dicen poco).
    // No se repite: fuente contenido:<id>.
    const { data } = await admin.from('contenidos').select('id, titulo, cuerpo, instagram_formato').eq('categoria', 'instagram')
      .eq('estado', 'publicado').is('deleted_at', null).gte('publicado_at', hace(150))
      .order('publicado_at', { ascending: false }).limit(20)
    return ((data ?? []) as { id: string; titulo: string; cuerpo: string | null; instagram_formato: string | null }[])
      .filter((c) => c.cuerpo && !c.cuerpo.trim().startsWith('{') && c.instagram_formato !== 'historia')
      .map((c) => ({
        ...base, fuente: `contenido:${c.id}`,
        descripcion: 'una pieza que el estudio publicó en Instagram para el público general. No la describas ni la resumas, ni digas que es un video o una publicación: escribí tu reflexión de abogado sobre ese tema, para colegas y gente de LinkedIn (qué ves en la práctica, qué no sabe la gente, qué cambiarías o qué le dirías a un colega)',
        texto: `«${c.titulo}»\n\n${extracto(c.cuerpo, 2500)}`,
      }))
  }
  if (pilar === 'consultas') {
    const { data } = await admin.from('consultas').select('areas_derecho, tipo_asunto').gte('created_at', hace(14)).limit(500)
    const cuenta = new Map<string, number>()
    for (const c of (data ?? []) as { areas_derecho: string[] | null; tipo_asunto: string | null }[]) {
      for (const a of c.areas_derecho?.length ? c.areas_derecho : c.tipo_asunto ? [c.tipo_asunto] : []) {
        if (!a || a === 'otro') continue
        const tema = TEMA_CONSULTA[a] ?? a.replace(/_/g, ' ')
        cuenta.set(tema, (cuenta.get(tema) ?? 0) + 1)
      }
    }
    const top = [...cuenta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
    if (top.reduce((s, [, n]) => s + n, 0) < 3) return []
    return [{
      ...base, fuente: `consultas:${hoy}`,
      descripcion: 'cuántas consultas hubo por área en las últimas dos semanas; no hay casos ni datos de nadie. Tomá el área que más se repite y contá qué suele no saber la gente sobre eso',
      texto: `Consultas de las últimas dos semanas, por área: ${top.map(([t, n]) => `${t}: ${n}`).join(', ')}.`,
    }]
  }
  if (pilar === 'semana') {
    const lunes = sumarDias(hoy, 1 - diaSemana(hoy))
    const desde = `${lunes}T03:00:00Z`
    const [aud, esc, con] = await Promise.all([
      admin.from('audiencias').select('id', { count: 'exact', head: true }).gte('fecha', lunes).lte('fecha', hoy),
      admin.from('escritos').select('id', { count: 'exact', head: true }).gte('created_at', desde),
      admin.from('consultas').select('id', { count: 'exact', head: true }).gte('created_at', desde),
    ])
    const n = { audiencias: aud.count ?? 0, escritos: esc.count ?? 0, consultas: con.count ?? 0 }
    if (n.audiencias + n.escritos + n.consultas === 0) return []
    return [{
      ...base, fuente: `semana:${lunes}`,
      descripcion: 'las cantidades de la semana en el estudio; no hay casos ni datos de nadie. Usalas como punto de partida para una reflexión sobre el trabajo, sin inventar situaciones',
      texto: `Semana del ${lunes.slice(8, 10)}/${lunes.slice(5, 7)} en el estudio: ${n.audiencias} audiencias, ${n.escritos} escritos y ${n.consultas} consultas nuevas.`,
    }]
  }
  return []
}

/** El material del día: del tema que toca y, si no hay nada nuevo, de los otros. Nunca repite una fuente. */
export async function elegirMaterial(admin: Admin, pilar: Pilar, hoy: string, excluir: string[] = []): Promise<MaterialPost> {
  const usadas = await fuentesUsadas(admin)
  for (const x of excluir) usadas.add(x)
  const orden: Pilar[] = [...new Set<Pilar>([pilar, 'sistema', 'ia', 'productividad', 'gobiernos', 'humano', 'actualidad'])]
  for (const p of orden) {
    const lista = await candidatos(admin, p, hoy).catch((e) => { console.error(`[${USO}] material ${p}`, e); return [] })
    const m = lista.find((c) => !c.fuente || !usadas.has(c.fuente))
    if (m) return m
  }
  throw new Error('No encontré material nuevo para el post de hoy. Mandame un audio o un texto con lo que quieras contar.')
}

// ── Guardar y mandar ──────────────────────────────────────────────────────────

interface FilaPost {
  id: string; titulo: string; cuerpo: string | null; hashtags: string | null; estado: string
  publicar_el: string | null; publicar_hora: string | null; imagen_url: string | null; imagenes?: string[] | null; publicado_url: string | null
  deleted_at: string | null
  lp: { origen: Origen; pilar: Pilar | null; fuente: string | null; material: string | null; telegram_message_id: number | null; intentos: number } | null
}

async function leerFila(admin: Admin, id: string): Promise<FilaPost | null> {
  const [{ data: c }, { data: lp }] = await Promise.all([
    admin.from('contenidos').select('id, titulo, cuerpo, hashtags, estado, publicar_el, publicar_hora, imagen_url, imagenes, publicado_url, deleted_at')
      .eq('id', id).eq('categoria', 'linkedin').maybeSingle(),
    admin.from('linkedin_posts').select('origen, pilar, fuente, material, telegram_message_id, intentos').eq('contenido_id', id).maybeSingle(),
  ])
  return c ? { ...(c as Omit<FilaPost, 'lp'>), lp: (lp as FilaPost['lp']) ?? null } : null
}

/** Fechas que ya tienen un post de LinkedIn (aprobado o publicado), desde `hoy`. */
async function diasOcupados(admin: Admin, hoy: string, sinContar?: string): Promise<Set<string>> {
  let q = admin.from('contenidos').select('id, publicar_el, publicado_at, estado').eq('categoria', 'linkedin').is('deleted_at', null)
    .in('estado', ['aprobado', 'publicado']).or(`publicar_el.gte.${hoy},publicado_at.gte."${hoy}T03:00:00Z"`)
  if (sinContar) q = q.neq('id', sinContar)
  const { data } = await q.limit(200)
  const out = new Set<string>()
  for (const r of (data ?? []) as { publicar_el: string | null; publicado_at: string | null; estado: string }[]) {
    if (r.publicar_el && r.publicar_el >= hoy) out.add(r.publicar_el.slice(0, 10))
    if (r.estado === 'publicado' && r.publicado_at) out.add(ahoraEnArgentina(new Date(r.publicado_at)).fecha)
  }
  return out
}

/**
 * Cuándo sale un borrador si se aprueba: el día que le tocó en el lote semanal (publicar_el, guardado mientras espera)
 * si sigue libre y no pasó; si no, el próximo turno libre.
 */
function turnoDe(f: Pick<FilaPost, 'publicar_el'>, hoy: string, hora: string, ocupados: Set<string>): Turno {
  const propio = f.publicar_el?.slice(0, 10)
  if (propio && !ocupados.has(propio) && (propio > hoy || (propio === hoy && hora < HORA_LINKEDIN))) {
    return { fecha: propio, hora: HORA_LINKEDIN, ya: false }
  }
  return turnoParaAprobar(hoy, hora, ocupados)
}

/** Reglas para reescribir el copy de una publicación que no es de LinkedIn (Instagram, Facebook, TikTok, YouTube). */
const COPY_SYSTEM = `Reescribís el texto de una publicación del Estudio Jurídico Marco Rossi (Tucumán, Argentina) siguiendo la indicación de Marco.
- Castellano argentino (vos), claro, cercano y profesional. Prosa natural, sin fórmulas de posteo automático ni frases hechas.
- Si la indicación es un cambio puntual, cambiá solo eso y dejá el resto igual. Si pide un enfoque (más humano, más corto, más directo), reescribí todo con ese enfoque sin perder lo que dice.
- No inventes datos, plazos, montos ni casos que no estén en el texto o en la indicación. Nada de garantías de resultado.
- Si el texto invita a consultar, mantené que la primera consulta es virtual y sin cargo (con un diagnóstico del caso), y la web marcorossi.com.ar.
- Respetá los saltos de línea y párrafos cortos. Sin emojis salvo que el texto ya los tenga.
Devolvé SOLO un JSON: {"cuerpo": "el texto nuevo", "hashtags": ["sin el numeral", "hasta 8"]}. Si el texto no trae hashtags y la indicación no los pide, devolvé hashtags vacío.`

/**
 * Editar con IA desde la app: el texto actual y la indicación de Marco («más humano: aunque lo procese la IA, lo que
 * tengo en cuenta es…»). LinkedIn usa su voz y sus reglas (VOZ_MARCO, vicios); el resto, COPY_SYSTEM. No guarda nada:
 * devuelve el texto para revisarlo en la pantalla.
 */
export async function reescribirConIA(
  red: string, cuerpo: string, indicaciones: string, hashtags?: string | null, material?: string | null,
): Promise<{ cuerpo: string; hashtags: string[] }> {
  if (red === 'linkedin') {
    const post = await pedirPost(mensajeCorregir(cuerpo, indicaciones, material ?? null))
    return { cuerpo: post.cuerpo, hashtags: post.hashtags }
  }
  const apiKey = Deno.env.get('OPENROUTER_API_KEY')
  if (!apiKey) throw new Error('Falta OPENROUTER_API_KEY.')
  const res = await fetchOpenRouter('copy-reescribir', OPENROUTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': APP, 'X-Title': 'MR Abogado copy' },
    body: JSON.stringify({
      model: MODELO.equilibrado,
      messages: [
        { role: 'system', content: COPY_SYSTEM },
        { role: 'user', content: [`Red: ${red}`, 'Texto actual:', '<<<', cuerpo.slice(0, 6000), '>>>', hashtags ? `Hashtags actuales: ${hashtags}` : '', '', 'Indicación de Marco:', '<<<', indicaciones.slice(0, 3000), '>>>'].filter(Boolean).join('\n') },
      ],
      max_tokens: 3000,
      reasoning: RAZONAMIENTO_BAJO,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(90_000),
  })
  if (!res.ok) throw new Error(`La IA no respondió (${res.status}). Probá de nuevo.`)
  const d = await res.json() as { choices?: { message?: { content?: string } }[] }
  let j: { cuerpo?: unknown; hashtags?: unknown } = {}
  try { j = JSON.parse(d.choices?.[0]?.message?.content ?? '{}') } catch { /* va el error de abajo */ }
  const nuevo = typeof j.cuerpo === 'string' ? j.cuerpo.trim() : ''
  if (nuevo.length < 10) throw new Error('La IA no devolvió el texto. Probá con otra indicación.')
  const tags = Array.isArray(j.hashtags) ? j.hashtags.map((h) => String(h).replace(/^#/, '').trim()).filter(Boolean).slice(0, 8) : []
  return { cuerpo: nuevo, hashtags: tags }
}

/** Las imágenes del post, en orden (las varias o la única), solo links https. */
export function imagenesDePost(f: { imagen_url?: string | null; imagenes?: string[] | null }): string[] {
  const lista = f.imagenes?.length ? f.imagenes : f.imagen_url ? [f.imagen_url] : []
  return lista.filter((u) => typeof u === 'string' && u.startsWith('https://')).slice(0, 20)
}

/** Un link de nuestro Storage (bucket privado) se firma para que se pueda bajar; cualquier otro va tal cual. */
export async function urlParaBajar(admin: Admin, url: string): Promise<string> {
  const base = `${(Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '')}/storage/v1/object/`
  if (!url.startsWith(base)) return url
  const m = url.slice(base.length).split('?')[0].match(/^(?:public|sign|authenticated)\/([^/]+)\/(.+)$/)
  if (!m) return url
  const { data } = await admin.storage.from(m[1]).createSignedUrl(decodeURIComponent(m[2]), 600)
  return data?.signedUrl ?? url
}

/** Aprobar desde la app (Contenidos › Para revisar): mismo turno que el botón de Telegram. */
export async function aprobarDesdeApp(admin: Admin, id: string): Promise<{ ok: boolean; fecha?: string; hora?: string; error?: string }> {
  const f = await leerFila(admin, id)
  if (!f || f.deleted_at) return { ok: false, error: 'No encontré el post' }
  if (f.estado !== 'en_revision' && f.estado !== 'borrador') return { ok: false, error: 'El post ya no está para revisar' }
  const { fecha: hoy, hora } = ahoraEnArgentina(new Date())
  const turno = turnoDe(f, hoy, hora, await diasOcupados(admin, hoy, id))
  await admin.from('contenidos').update({ estado: 'aprobado', publicar_el: turno.fecha, publicar_hora: turno.hora }).eq('id', id)
  await admin.from('linkedin_posts').update({ intentos: 0, error: null }).eq('contenido_id', id)
  const chat = chatMarco()
  if (chat && f.lp?.telegram_message_id) await sinBotones(chat, f.lp.telegram_message_id)
  return { ok: true, fecha: turno.fecha, hora: turno.hora }
}

/** Manda (o vuelve a mandar) el borrador a Telegram con sus botones. Saca los botones del mensaje anterior. */
export async function mandarBorrador(admin: Admin, id: string, conPush = true): Promise<number | null> {
  const chat = chatMarco()
  const f = await leerFila(admin, id)
  if (!chat || !f) return null
  const { fecha: hoy, hora } = ahoraEnArgentina(new Date())
  const turno = turnoDe(f, hoy, hora, await diasOcupados(admin, hoy, id))
  const origen = f.lp?.origen ?? 'app'
  const sale = turno.ya ? 'en el momento' : cuandoSale(turno, hoy)
  const msg = await mandar(chat, textoBorrador({
    cuerpo: f.cuerpo ?? '', hashtags: hashtagsDeTexto(f.hashtags), pilar: f.lp?.pilar ?? 'libre', origen, sale,
    id, titulo: f.titulo,
  }), { botones: [...botonesBorrador(id, origen), VER] })
  if (conPush) await push(admin, { tipo: 'linkedin', formato: 'Post', id, titulo: f.titulo, estado: `Espera tu OK: sale ${sale}` })
  if (f.lp?.telegram_message_id && f.lp.telegram_message_id !== msg) await sinBotones(chat, f.lp.telegram_message_id)
  if (msg) {
    await admin.from('linkedin_posts').update({ telegram_message_id: msg, updated_at: new Date().toISOString() }).eq('contenido_id', id)
    await anotarMensaje(admin, msg, chat, id)
  }
  return msg
}

/** Guarda un post nuevo (para revisar) y se lo manda a Marco por Telegram. */
export async function guardarYMandar(
  admin: Admin, post: PostLinkedin, m: Pick<MaterialPost, 'pilar' | 'origen' | 'fuente' | 'texto'>,
  extra: { enlace?: string | null; fecha?: string } = {},
): Promise<string> {
  const autor = await duenioLinkedin(admin)
  const { data, error } = await admin.from('contenidos').insert({
    titulo: post.titulo, categoria: 'linkedin', estado: 'en_revision', cuerpo: post.cuerpo,
    hashtags: post.hashtags.length ? post.hashtags.map((h) => `#${h}`).join(' ') : null,
    notas_internas: `LinkedIn diario · ${PILAR[m.pilar].nombre} · ${m.origen === 'sistema' ? 'armado por el sistema' : m.origen === 'claude' ? 'escrito con Claude' : 'material de Marco'}`,
    enlace_referencia: extra.enlace ?? null,
    // Del lote semanal: el día que le toca (sigue en revisión hasta que Marco lo apruebe).
    ...(extra.fecha ? { publicar_el: extra.fecha, publicar_hora: HORA_LINKEDIN } : {}),
    created_by: autor,
  }).select('id').single()
  if (error || !data) throw new Error(`No se pudo guardar el post: ${error?.message ?? 'sin detalle'}`)
  const id = (data as { id: string }).id
  const { error: e2 } = await admin.from('linkedin_posts').insert({
    contenido_id: id, origen: m.origen, pilar: m.pilar, fuente: m.fuente, material: m.texto.slice(0, 12000),
  })
  if (e2) throw new Error(`No se pudo guardar el post: ${e2.message}`)
  // Los del lote del sábado no suenan uno por uno: suena el «Aprobar los N» del final.
  await mandarBorrador(admin, id, !extra.fecha)
  return id
}

// ── Cron: el post del día ─────────────────────────────────────────────────────

export async function prepararDelDia(admin: Admin): Promise<Record<string, unknown>> {
  const ahora = new Date()
  const { fecha: hoy } = ahoraEnArgentina(ahora)
  if (!esHabil(hoy)) return { omitido: 'fin de semana' }
  const chat = chatMarco()
  if (!chat) return { error: 'Falta TELEGRAM_MARCO_CHAT_ID.' }

  // Aviso de vencimiento: LinkedIn no renueva el token; hay que reconectar cada 60 días.
  const conn = await conexionLinkedin(admin)
  let aviso: string | null = null
  if (!conn) aviso = 'LinkedIn no está conectado, así que los posts no van a poder salir. Conectalo desde la app: Contenidos › Resultados › LinkedIn.'
  else if (conn.expires_at) {
    const dias = Math.floor((new Date(conn.expires_at).getTime() - ahora.getTime()) / 86_400_000)
    const vence = ahoraEnArgentina(new Date(conn.expires_at)).fecha
    if (dias < 0) aviso = 'La conexión con LinkedIn venció y los posts no pueden salir. Reconectala desde la app: Contenidos › Resultados › LinkedIn › Reconectar.'
    else if (dias <= 7) aviso = `La conexión con LinkedIn vence el ${vence.slice(8, 10)}/${vence.slice(5, 7)}${dias === 0 ? ' (hoy)' : ` (en ${dias} ${dias === 1 ? 'día' : 'días'})`}. LinkedIn obliga a reconectar cada 60 días: Contenidos › Resultados › LinkedIn › Reconectar.`
  }
  if (aviso) {
    const a: Aviso = { tipo: 'linkedin', estado: 'Conexión', lineas: [aviso] }
    await mandar(chat, textoAviso(a), { botones: [[{ text: 'Ver en Contenidos', url: `${APP}/contenidos?tab=resultados` }]] })
    await push(admin, a, '/contenidos?tab=resultados')
  }

  // Borradores del sistema sin respuesta: se archivan solos (los que salen de material de Marco quedan).
  const { data: viejos } = await admin.from('linkedin_posts').select('contenido_id, telegram_message_id, contenidos!inner(estado)')
    .eq('origen', 'sistema').eq('contenidos.estado', 'en_revision')
    .lt('created_at', new Date(ahora.getTime() - DIAS_VENCE_BORRADOR * 86_400_000).toISOString()).limit(20)
  for (const v of (viejos ?? []) as { contenido_id: string; telegram_message_id: number | null }[]) {
    await admin.from('contenidos').update({ estado: 'archivado' }).eq('id', v.contenido_id)
    if (v.telegram_message_id) await sinBotones(chat, v.telegram_message_id)
  }

  if ((await diasOcupados(admin, hoy)).has(hoy)) return { omitido: 'hoy ya tiene post', aviso }
  const { data: pend } = await admin.from('linkedin_posts').select('contenido_id, contenidos!inner(estado)')
    .eq('contenidos.estado', 'en_revision').gte('created_at', new Date(ahora.getTime() - 20 * 3_600_000).toISOString()).limit(1)
  if ((pend ?? []).length) return { omitido: 'hay un borrador reciente sin responder', aviso }

  const pilar = pilarDelDia(hoy) ?? 'ia'
  const material = await elegirMaterial(admin, pilar, hoy)
  const post = await pedirPost(mensajeRedactar(material, await recientes(admin)))
  const id = await guardarYMandar(admin, post, material)
  return { ok: true, contenido_id: id, pilar: material.pilar, fuente: material.fuente, aviso }
}

/** Un post de muestra de un tema: no guarda ni manda nada. */
export async function muestraLinkedin(admin: Admin, pilar: Pilar): Promise<Record<string, unknown>> {
  const { fecha: hoy } = ahoraEnArgentina(new Date())
  const material = await elegirMaterial(admin, pilar, hoy)
  return { pilar: material.pilar, fuente: material.fuente, ...(await pedirPost(mensajeRedactar(material, await recientes(admin)))) }
}

// ── Cron del sábado: los posts de la semana ───────────────────────────────────

/**
 * El lote de la semana (desde 01/12/2026: Marco revisa todo el fin de semana). Cron del sábado cada 10 minutos de 11:00
 * a 11:50 AR: en cada corrida arma hasta `max` posts de los días hábiles que faltan (diasLoteLinkedin), cada uno con el
 * tema de su día, y los manda como borradores con su fecha. Cuando están todos, manda «Aprobar los N».
 * En la semana sirve igual para probar o completar: arma de mañana al viernes.
 */
export async function prepararSemana(admin: Admin, max = 1): Promise<Record<string, unknown>> {
  const ahora = new Date()
  const { fecha: hoy } = ahoraEnArgentina(ahora)
  const chat = chatMarco()
  if (!chat) return { error: 'Falta TELEGRAM_MARCO_CHAT_ID.' }

  // Borradores del sistema que quedaron sin respuesta: los de un día que ya pasó, o sin día y viejos, se archivan.
  const { data: viejos } = await admin.from('linkedin_posts')
    .select('contenido_id, telegram_message_id, contenidos!inner(estado, publicar_el, created_at)')
    .eq('origen', 'sistema').eq('contenidos.estado', 'en_revision').limit(50)
  const limite = new Date(ahora.getTime() - DIAS_VENCE_BORRADOR * 86_400_000).toISOString()
  for (const v of (viejos ?? []) as { contenido_id: string; telegram_message_id: number | null; contenidos: { publicar_el: string | null; created_at: string } }[]) {
    const c = v.contenidos
    if (c.publicar_el ? c.publicar_el.slice(0, 10) >= hoy : c.created_at >= limite) continue
    await admin.from('contenidos').update({ estado: 'archivado' }).eq('id', v.contenido_id)
    if (v.telegram_message_id) await sinBotones(chat, v.telegram_message_id)
  }

  const dias = diasLoteLinkedin(hoy)
  const { data: hay } = await admin.from('contenidos').select('publicar_el').eq('categoria', 'linkedin').is('deleted_at', null)
    .in('estado', ['en_revision', 'aprobado', 'publicado']).in('publicar_el', dias)
  const cubiertos = new Set(((hay ?? []) as { publicar_el: string }[]).map((r) => r.publicar_el.slice(0, 10)))
  const faltan = dias.filter((d) => !cubiertos.has(d))
  const hechos: { fecha: string; contenido_id: string; pilar: Pilar }[] = []
  const errores: string[] = []
  for (const fecha of faltan.slice(0, max)) {
    try {
      const material = await elegirMaterial(admin, pilarDelDia(fecha) ?? 'ia', hoy)
      const post = await pedirPost(mensajeRedactar(material, await recientes(admin)))
      const id = await guardarYMandar(admin, post, material, { fecha })
      hechos.push({ fecha, contenido_id: id, pilar: material.pilar })
      // Lo vivido lo cuenta él: la pregunta queda atada a este borrador y su respuesta (audio o texto) lo reescribe.
      if (material.pilar === 'humano') {
        const m = await mandar(chat, `${cabecera({ tipo: 'linkedin', id })}\nEse post es una idea general. Queda mucho mejor con algo tuyo: ${preguntaHumano(fecha)}\n\nRespondé a este mensaje con un audio de un minuto y lo rehago con lo que cuentes. Si no, sale como está.`, { respuesta: 'Contalo como te salga' })
        await anotarMensaje(admin, m, chat, id)
      }
    } catch (e) {
      errores.push(`${fecha}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const quedan = faltan.length - hechos.length
  // Completo: el botón para aprobar todos los de la semana que siguen esperando.
  if (!quedan && hechos.length) {
    const { data: esperando } = await admin.from('contenidos').select('id').eq('categoria', 'linkedin').eq('estado', 'en_revision')
      .is('deleted_at', null).in('publicar_el', dias)
    const n = (esperando ?? []).length
    if (n > 1) {
      const a: Aviso = {
        tipo: 'linkedin', estado: `Espera tu OK: los ${n} posts de la semana`,
        lineas: ['Uno por día hábil a las 9:00. Si te sirven así, aprobalos todos juntos; cada uno se puede corregir o descartar igual con sus botones.'],
      }
      await mandar(chat, textoAviso(a), { botones: [...botonAprobarSemana(dias[0], n), VER] })
      await push(admin, a)
    }
  }
  return { ok: true, dias, hechos, quedan, errores }
}

/** «Aprobar los N»: los borradores de la semana que empieza en `primerDia` que siguen esperando quedan aprobados para su día. */
async function aprobarSemana(admin: Admin, chatId: number, primerDia: string): Promise<number> {
  const { fecha: hoy, hora } = ahoraEnArgentina(new Date())
  const dias: string[] = []
  for (let f = primerDia; esHabil(f) && dias.length < 5; f = sumarDias(f, 1)) dias.push(f)
  const { data } = await admin.from('contenidos').select('id, publicar_el').eq('categoria', 'linkedin').eq('estado', 'en_revision')
    .is('deleted_at', null).in('publicar_el', dias)
  let n = 0
  for (const c of (data ?? []) as { id: string; publicar_el: string }[]) {
    const f = await leerFila(admin, c.id)
    if (!f) continue
    const turno = turnoDe(f, hoy, hora, await diasOcupados(admin, hoy, c.id))
    await admin.from('contenidos').update({ estado: 'aprobado', publicar_el: turno.fecha, publicar_hora: turno.hora }).eq('id', c.id)
    await admin.from('linkedin_posts').update({ intentos: 0, error: null }).eq('contenido_id', c.id)
    if (f.lp?.telegram_message_id) await sinBotones(chatId, f.lp.telegram_message_id)
    n++
  }
  return n
}

// ── Publicar ────────────────────────────────────────────────────────────────

/** Publica ya un post de LinkedIn (con lock: dos corridas no lo publican dos veces). */
export async function publicar(admin: Admin, id: string): Promise<{ ok: boolean; url?: string | null; error?: string }> {
  const ahora = new Date()
  const { data: lock } = await admin.from('linkedin_posts').update({ publicando_at: ahora.toISOString() })
    .eq('contenido_id', id).or(`publicando_at.is.null,publicando_at.lt."${new Date(ahora.getTime() - 10 * 60_000).toISOString()}"`)
    .select('contenido_id')
  if (!(lock ?? []).length) return { ok: false, error: 'Ya se está publicando.' }
  const f = await leerFila(admin, id)
  const chat = chatMarco()
  if (!f || f.deleted_at) return { ok: false, error: 'Ese post ya no está.' }
  if (f.estado === 'publicado') {
    await admin.from('linkedin_posts').update({ publicando_at: null }).eq('contenido_id', id)
    return { ok: true, url: f.publicado_url }
  }
  try {
    const conn = await conexionLinkedin(admin)
    if (!conn?.account_id) throw new LinkedinError('LinkedIn no está conectado. Conectalo desde Contenidos › Resultados.', 401)
    if (conn.expires_at && new Date(conn.expires_at).getTime() < ahora.getTime()) {
      throw new LinkedinError('La conexión con LinkedIn venció. Reconectala desde Contenidos › Resultados.', 401)
    }
    const urls = imagenesDePost(f)
    const urns: string[] = []
    for (const u of urls) urns.push(await subirImagen(conn.access_token, conn.account_id, await urlParaBajar(admin, u)))
    const r = await publicarPost(conn.access_token, conn.account_id, aLittleText(f.cuerpo ?? '', hashtagsDeTexto(f.hashtags)), urns)
    const { fecha, hora } = ahoraEnArgentina(ahora)
    await admin.from('contenidos').update({
      estado: 'publicado', publicado_at: ahora.toISOString(), publicado_url: r.url,
      publicar_el: f.publicar_el ?? fecha, publicar_hora: f.publicar_hora ?? hora,
    }).eq('id', id)
    await admin.from('linkedin_posts').update({ post_id: r.postId, error: null, publicando_at: null, updated_at: ahora.toISOString() }).eq('contenido_id', id)
    if (chat) {
      await mandar(chat, textoAviso({
        tipo: 'publicada', formato: 'LinkedIn', id, titulo: f.titulo, estado: 'Publicado en LinkedIn',
        lineas: [r.url, 'Lo que más lo hace crecer: contestar los comentarios en la primera hora.'],
      }))
    }
    return { ok: true, url: r.url }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error desconocido'
    const intentos = (f.lp?.intentos ?? 0) + 1
    await admin.from('linkedin_posts').update({ error: msg.slice(0, 500), intentos, publicando_at: null, updated_at: ahora.toISOString() }).eq('contenido_id', id)
    const vencida = e instanceof LinkedinError && e.status === 401
    if (chat && (intentos === 1 || intentos === 3)) {
      const a: Aviso = {
        tipo: 'error', formato: 'LinkedIn', id, titulo: f.titulo, estado: 'No se pudo publicar',
        lineas: [msg, vencida ? `Reconectá LinkedIn: ${APP}/contenidos?tab=resultados` : intentos >= 3 ? 'Lo dejo para revisar en Contenidos.' : 'Lo reintento en unos minutos.'],
      }
      await mandar(chat, textoAviso(a), { botones: [VER] })
      await push(admin, a, vencida ? '/contenidos?tab=resultados' : '/contenidos?tab=revisar')
    }
    if (intentos >= 3 && !vencida) await admin.from('contenidos').update({ estado: 'en_revision' }).eq('id', id)
    return { ok: false, error: msg }
  }
}

/** Cron: publica lo aprobado cuya hora llegó (hasta 2 días para atrás). */
export async function publicarProgramados(admin: Admin): Promise<Record<string, unknown>> {
  const ahora = new Date()
  const { fecha: hoy } = ahoraEnArgentina(ahora)
  const { data } = await admin.from('contenidos')
    .select('id, publicar_el, publicar_hora, linkedin_posts!inner(intentos)')
    .eq('categoria', 'linkedin').eq('estado', 'aprobado').is('deleted_at', null)
    .gte('publicar_el', sumarDias(hoy, -2)).lte('publicar_el', hoy).limit(10)
  const listos = ((data ?? []) as { id: string; publicar_el: string; publicar_hora: string | null; linkedin_posts: { intentos: number } | { intentos: number }[] }[])
    .filter((c) => tocaPublicar(c.publicar_el, c.publicar_hora ?? '09:00', ahora))
    .filter((c) => ((Array.isArray(c.linkedin_posts) ? c.linkedin_posts[0]?.intentos : c.linkedin_posts?.intentos) ?? 0) < 3)
  const resultados: unknown[] = []
  for (const c of listos.slice(0, 3)) resultados.push({ id: c.id, ...(await publicar(admin, c.id)) })
  return { revisados: (data ?? []).length, publicados: resultados }
}

// ── Telegram: botones ─────────────────────────────────────────────────────────

/**
 * Botones de los borradores de LinkedIn:
 *   li_ok      Publicar: lo programa para su turno (o lo publica ya si es la mañana y el día está libre)
 *   li_ya      Publicar ya          li_cancel  Cancelar lo programado (vuelve a borrador)
 *   li_corr    Corregir: pide qué cambiar (audio o texto, respondiendo)
 *   li_edit    Editar yo: manda el texto solo, para copiarlo, corregirlo y devolverlo respondiendo (va tal cual)
 *   li_otro    Otro tema (borrador del sistema) u otra versión (material de Marco)
 *   li_no      Descartar (queda archivado en Contenidos)
 *   li_semana:<AAAAMMDD>  Aprobar los de la semana (lote del sábado) que siguen esperando
 * Devuelve true si el botón era de LinkedIn.
 */
export async function callbackLinkedin(
  admin: Admin, callbackId: string, chatId: number, messageId: number, accion: string, id: string,
): Promise<boolean> {
  if (!accion.startsWith('li_')) return false
  const marco = chatMarco()
  if (marco && chatId !== marco) { await responderBoton(callbackId, 'LinkedIn es solo para Marco'); return true }
  if (accion === 'li_semana') {
    const m = id.match(/^(\d{4})(\d{2})(\d{2})$/)
    if (!m) { await responderBoton(callbackId); return true }
    const n = await aprobarSemana(admin, chatId, `${m[1]}-${m[2]}-${m[3]}`)
    await responderBoton(callbackId, n ? 'Aprobados' : 'No quedaba ninguno')
    await sinBotones(chatId, messageId)
    await mandar(chatId, n
      ? textoHecho(null, `LinkedIn: aprobados ${n}, sale uno por día hábil a las 9:00. Para cambiar alguno antes, respondé a su mensaje con la corrección`)
      : textoHecho(null, 'LinkedIn: no quedaba ninguno por aprobar (ya estaban aprobados, publicados o descartados)'))
    return true
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) { await responderBoton(callbackId); return true }
  const f = await leerFila(admin, id)
  if (!f || f.deleted_at) { await responderBoton(callbackId, 'Ese post ya no está'); await sinBotones(chatId, messageId); return true }
  if (f.estado === 'publicado') {
    await responderBoton(callbackId, 'Ya está publicado')
    await sinBotones(chatId, messageId)
    return true
  }
  if (f.estado === 'archivado' && accion !== 'li_otro') {
    await responderBoton(callbackId, 'Ese post quedó archivado')
    await sinBotones(chatId, messageId)
    return true
  }
  const ahora = new Date()
  const { fecha: hoy, hora } = ahoraEnArgentina(ahora)

  if (accion === 'li_no') {
    await admin.from('contenidos').update({ estado: 'archivado', publicar_el: null, publicar_hora: null }).eq('id', id)
    await responderBoton(callbackId, 'Descartado')
    await sinBotones(chatId, messageId)
    await mandar(chatId, textoHecho(id, `Descartado: «${f.titulo}». Queda archivado en Contenidos`))
    return true
  }

  if (accion === 'li_ok') {
    const turno = turnoDe(f, hoy, hora, await diasOcupados(admin, hoy, id))
    await admin.from('contenidos').update({ estado: 'aprobado', publicar_el: turno.fecha, publicar_hora: turno.hora }).eq('id', id)
    await admin.from('linkedin_posts').update({ intentos: 0, error: null }).eq('contenido_id', id)
    await responderBoton(callbackId, turno.ya ? 'Publicando…' : 'Programado')
    await sinBotones(chatId, messageId)
    if (turno.ya) {
      enSegundoPlano(publicar(admin, id))
    } else {
      const msg = await mandar(chatId, textoHecho(id, `Programado: «${f.titulo}» sale ${cuandoSale(turno, hoy)}`), { botones: [...botonesProgramado(id), VER] })
      await anotarMensaje(admin, msg, chatId, id)
    }
    return true
  }

  if (accion === 'li_ya') {
    await admin.from('contenidos').update({ estado: 'aprobado', publicar_el: hoy, publicar_hora: hora }).eq('id', id)
    await responderBoton(callbackId, 'Publicando…')
    await sinBotones(chatId, messageId)
    enSegundoPlano(publicar(admin, id))
    return true
  }

  if (accion === 'li_cancel') {
    await admin.from('contenidos').update({ estado: 'en_revision', publicar_el: null, publicar_hora: null }).eq('id', id)
    await responderBoton(callbackId, 'Cancelado')
    await sinBotones(chatId, messageId)
    await mandarBorrador(admin, id)
    return true
  }

  if (accion === 'li_corr') {
    await responderBoton(callbackId)
    const msg = await mandar(chatId, `${cabecera({ tipo: 'linkedin', id })}\n«${f.titulo}»\nQué le cambio? Mandame un audio o un texto respondiendo a este mensaje.`, { respuesta: 'Qué cambio' })
    await anotarMensaje(admin, msg, chatId, id)
    return true
  }

  if (accion === 'li_edit') {
    await responderBoton(callbackId)
    const guia = await mandar(chatId, 'Mantené apretado el mensaje de abajo › Copiar. Cambiá lo que quieras y mandámelo respondiendo a ese mensaje: lo pongo tal cual, sin IA. Para un detalle también podés responder solo con «palabra vieja → palabra nueva».')
    await anotarMensaje(admin, guia, chatId, id)
    const texto = await mandar(chatId, f.cuerpo ?? '', { respuesta: 'Pegá el texto corregido' })
    await anotarMensaje(admin, texto, chatId, id)
    return true
  }

  if (accion === 'li_otro') {
    await responderBoton(callbackId, f.lp?.origen === 'sistema' ? 'Buscando otro tema…' : 'Armando otra versión…')
    await sinBotones(chatId, messageId)
    enSegundoPlano((async () => {
      try {
        if (f.lp?.origen === 'sistema' || !f.lp?.material) {
          await admin.from('contenidos').update({ estado: 'archivado' }).eq('id', id)
          const material = await elegirMaterial(admin, f.lp?.pilar && f.lp.pilar !== 'libre' ? f.lp.pilar : (pilarDelDia(hoy) ?? 'ia'), hoy, f.lp?.fuente ? [f.lp.fuente] : [])
          const post = await pedirPost(mensajeRedactar(material, await recientes(admin)))
          await guardarYMandar(admin, post, material)
        } else {
          const post = await pedirPost(mensajeOtraVersion(f.cuerpo ?? '', f.lp.material))
          await actualizarPost(admin, id, post)
          await mandarBorrador(admin, id)
        }
      } catch (e) {
        await mandar(chatId, textoNoSePudo(id, `Armar otro post: ${e instanceof Error ? e.message : 'error interno'}`))
      }
    })())
    return true
  }

  await responderBoton(callbackId)
  return true
}

async function actualizarPost(admin: Admin, id: string, post: PostLinkedin) {
  await admin.from('contenidos').update({
    titulo: post.titulo, cuerpo: post.cuerpo,
    hashtags: post.hashtags.length ? post.hashtags.map((h) => `#${h}`).join(' ') : null,
  }).eq('id', id)
}

// ── Telegram: mensajes ────────────────────────────────────────────────────────

export interface MensajeTg {
  chat: { id: number }
  message_id?: number
  text?: string
  caption?: string
  voice?: { file_id: string }
  audio?: { file_id: string }
  reply_to_message?: { message_id: number }
}

async function bajarAudio(fileId: string): Promise<{ data: ArrayBuffer; mime: string }> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
  const r = await fetch(`${TG}/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`)
  const j = await r.json() as { ok: boolean; result?: { file_path?: string } }
  if (!j.ok || !j.result?.file_path) throw new Error('No se pudo bajar el audio de Telegram.')
  const res = await fetch(`${TG}/file/bot${token}/${j.result.file_path}`)
  if (!res.ok) throw new Error(`No se pudo bajar el audio (${res.status}).`)
  const p = j.result.file_path.toLowerCase()
  const mime = p.endsWith('.m4a') || p.endsWith('.mp4') ? 'audio/mp4' : p.endsWith('.mp3') ? 'audio/mpeg' : 'audio/ogg'
  return { data: await res.arrayBuffer(), mime }
}

/**
 * Mensajes de LinkedIn al bot de contenidos. Lo son: '/linkedin …' o 'linkedin: …' (también como texto de un audio),
 * y cualquier respuesta a un mensaje de LinkedIn del bot (corrige ese post o, si era el pedido, arma uno nuevo).
 * Devuelve true si lo atendió; si no, el webhook sigue con los guiones de reel.
 */
export async function mensajeLinkedin(admin: Admin, msg: MensajeTg): Promise<boolean> {
  const crudo = (msg.text ?? msg.caption ?? '').trim()
  const pedido = pedidoLinkedin(crudo)
  let destino: { contenido_id: string | null } | null = null
  if (msg.reply_to_message?.message_id) {
    const { data } = await admin.from('linkedin_telegram').select('contenido_id').eq('message_id', msg.reply_to_message.message_id)
      .eq('chat_id', msg.chat.id).maybeSingle()
    destino = (data as { contenido_id: string | null } | null) ?? null
  }
  if (!destino && pedido === null) return false

  const chat = msg.chat.id
  const marco = chatMarco()
  if (marco && chat !== marco) { await mandar(chat, 'LinkedIn es solo para Marco.'); return true }
  const audio = msg.voice ?? msg.audio
  const textoMarco = destino ? crudo : (pedido ?? '')

  if (!destino && !textoMarco && !audio) {
    const m = await mandar(chat, 'Contame qué querés publicar en LinkedIn: algo que hiciste, que viste o que pensás. Mandame un audio o un texto respondiendo a este mensaje.', { respuesta: 'Qué querés contar' })
    await anotarMensaje(admin, m, chat, null)
    return true
  }

  const corrige = destino?.contenido_id ?? null

  // Corrección a mano (texto, sin audio): el post entero corregido o cambios literales. Va tal cual, sin IA.
  if (corrige && !audio && textoMarco) {
    const f = await leerFila(admin, corrige)
    const manual = f && !f.deleted_at && f.estado !== 'publicado' ? correccionManual(f.cuerpo ?? '', textoMarco) : null
    if (f && manual) {
      await admin.from('contenidos').update({
        cuerpo: manual.cuerpo,
        ...(manual.hashtags ? { hashtags: manual.hashtags.length ? manual.hashtags.map((h) => `#${h}`).join(' ') : null } : {}),
        ...(f.estado === 'archivado' ? { estado: 'en_revision', publicar_el: null, publicar_hora: null } : {}),
      }).eq('id', corrige)
      // Si ya estaba aprobado, sigue programado: el detalle no obliga a aprobarlo otra vez.
      if (f.estado === 'aprobado' && f.publicar_el) {
        const { fecha: hoy } = ahoraEnArgentina(new Date())
        const msg = await mandar(chat, `${textoHecho(corrige, `${manual.resumen} Sigue programado: sale ${cuandoSale({ fecha: f.publicar_el, hora: (f.publicar_hora ?? '09:00').slice(0, 5) }, hoy)}`)}\n\n${manual.cuerpo}`, { botones: [...botonesProgramado(corrige), VER] })
        await anotarMensaje(admin, msg, chat, corrige)
        return true
      }
      await mandar(chat, textoHecho(corrige, `${manual.resumen} Te lo mando de nuevo para que lo apruebes`))
      await mandarBorrador(admin, corrige, false)
      return true
    }
  }

  await mandar(chat, corrige ? 'Recibido. Lo corrijo y te lo mando.' : 'Recibido. Armo el post y te lo mando.')
  enSegundoPlano((async () => {
    try {
      let texto = textoMarco
      if (audio) {
        const { data, mime } = await bajarAudio(audio.file_id)
        const dicho = (await transcribeAudio(data, mime, Deno.env.get('GROQ_API_KEY'), Deno.env.get('OPENAI_API_KEY'))).trim()
        if (!dicho) throw new Error('No entendí el audio. Probá de nuevo o mandámelo por escrito.')
        texto = [texto, dicho].filter(Boolean).join('\n\n')
      }
      const url = texto.match(/https?:\/\/\S+/i)?.[0] ?? null
      let material = texto
      if (url) {
        const nota = await extraerDeUrl(url).catch(() => '')
        if (nota) material = `${texto}\n\nTexto del enlace:\n${nota.slice(0, 5000)}`
      }

      if (corrige) {
        const f = await leerFila(admin, corrige)
        if (f && !f.deleted_at && f.estado !== 'publicado') {
          const post = await pedirPost(mensajeCorregir(f.cuerpo ?? '', material, f.lp?.material ?? null))
          await actualizarPost(admin, corrige, post)
          if (f.estado === 'aprobado' || f.estado === 'archivado') {
            await admin.from('contenidos').update({ estado: 'en_revision', publicar_el: null, publicar_hora: null }).eq('id', corrige)
          }
          if (f.lp) {
            await admin.from('linkedin_posts').update({
              material: [f.lp.material, `Marco pidió: ${texto}`].filter(Boolean).join('\n\n').slice(0, 12000),
            }).eq('contenido_id', corrige)
          }
          await mandarBorrador(admin, corrige)
          return
        }
        // Ya publicado o borrado: lo que mandó sirve para uno nuevo.
      }
      const m: MaterialPost = { pilar: 'libre', origen: 'telegram', fuente: null, descripcion: '', texto: material }
      const post = await pedirPost(mensajeRedactar(m, await recientes(admin)))
      await guardarYMandar(admin, post, m, { enlace: url })
    } catch (e) {
      await mandar(chat, textoNoSePudo(null, `Armar el post de LinkedIn: ${e instanceof Error ? e.message : 'error interno'}`))
    }
  })())
  return true
}
