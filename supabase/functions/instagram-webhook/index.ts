// Edge function: instagram-webhook (webhooks de la API de Instagram con inicio de sesión unificado)
//
//   GET  verificación de Meta: si hub.mode = subscribe y hub.verify_token = INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
//        devuelve hub.challenge.
//   POST avisos de Meta, firmados en X-Hub-Signature-256 (HMAC-SHA256 del cuerpo con META_APP_SECRET, la clave
//        de la app de Meta; INSTAGRAM_APP_SECRET queda por si vuelve una app con Instagram Login). Se compara en
//        tiempo constante.
//        Campos: messages y comments.
//
// Mensajes directos: cada mensaje recibido crea una alerta para dirección y secretaría (extracto de
//   hasta 200 caracteres y el usuario). Si tiene alguna palabra clave, se responde con
//   AUTORESPUESTA_DM una sola vez por persona cada 24 h.
// Comentarios: si tienen alguna palabra clave, respuesta privada (AUTORESPUESTA_DM) y respuesta
//   pública corta (RESPUESTA_PUBLICA_COMENTARIO), con la misma regla de 24 h, y alerta al equipo.
// Se ignora lo que manda la propia cuenta (is_echo, sus comentarios y respuestas) y los avisos
//   repetidos (instagram_eventos).
// Textos y palabras clave: _shared/instagram-textos.ts.
//
// ManyChat (palabras clave, _shared/palabras-core.ts): POST con header x-manychat-secreto (MANYCHAT_SECRETO) y
//   { texto?, clave?, contacto_id?, usuario?, nombre? }. Una sola automatización en ManyChat manda lo que comentó la
//   persona; el sistema busca la palabra activa en palabras_clave (Contenidos › Palabras clave), anota el pedido en
//   guia_pedidos y devuelve { encontrada, clave, titulo, link, mensaje }. Sin palabra activa, mensaje y link vacíos.
//
// Interruptor: INSTAGRAM_AUTORESPUESTA_ACTIVA. Si no es exactamente 'true', registra y avisa al
// equipo pero nunca responde.
//
// Siempre contesta 200 a un aviso con firma válida (Meta reintenta por 36 h los que fallan).
// Deploy con --no-verify-jwt (registrada en supabase/config.toml).
// En el panel de Meta ("API setup with Unified login" › Configure webhooks): URL
// <SUPABASE_URL>/functions/v1/instagram-webhook, campos messages y comments. Meta solo manda avisos de
// personas ajenas a la app con la app en modo Live; en modo desarrollo, la publicación funciona igual.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { secretoIgual } from '../_shared/secreto.ts'
import {
  enviarMensaje, extracto, firmaWebhookValida, palabrasClaveEn, responderComentario, usernameDe,
} from '../_shared/instagram.ts'
import { type Admin, avisar, equipoInstagram } from '../_shared/instagram-contenidos.ts'
import { normalizarClave } from '../_shared/guias-core.ts'
import { elegirPalabra, type PalabraActiva, respuestaPalabra, SIN_RESPUESTA } from '../_shared/palabras-core.ts'
import {
  ALERTA_COMENTARIO_TITULO, ALERTA_DM_TITULO, ALERTA_NOTA_APAGADA, ALERTA_NOTA_FALLO, ALERTA_NOTA_PALABRAS,
  ALERTA_NOTA_RESPONDIDO, ALERTA_NOTA_YA_RESPONDIDO, AUTORESPUESTA_DM, completar, RESPUESTA_PUBLICA_COMENTARIO,
} from '../_shared/instagram-textos.ts'

const FN = 'instagram-webhook'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
// Unified Login: Meta firma los avisos con la clave de la app de Meta (Configuración › Básica).
const META_APP_SECRET = Deno.env.get('META_APP_SECRET') ?? ''
// Solo para una app con Instagram Login (las apps nuevas ya no lo tienen).
const APP_SECRET = Deno.env.get('INSTAGRAM_APP_SECRET') ?? ''
const VERIFY_TOKEN = Deno.env.get('INSTAGRAM_WEBHOOK_VERIFY_TOKEN') ?? ''

type Accion = 'sin_palabras_clave' | 'solo_alerta' | 'en_seco' | 'autorespuesta' | 'ya_respondido' | 'sin_conexion' | 'error'

interface Mensajeria {
  sender?: { id?: string }
  recipient?: { id?: string }
  timestamp?: number
  message?: {
    mid?: string
    text?: string
    is_echo?: boolean
    is_self?: boolean
    is_deleted?: boolean
    is_unsupported?: boolean
    attachments?: { type?: string }[]
  }
}

interface ValorComentario {
  id?: string
  comment_id?: string
  parent_id?: string
  text?: string
  from?: { id?: string; username?: string }
  media?: { id?: string; media_product_type?: string }
}

interface Entrada {
  id?: string
  time?: number
  messaging?: Mensajeria[]
  changes?: { field?: string; value?: ValorComentario }[]
  field?: string
  value?: ValorComentario
}

interface Conexion {
  access_token: string
  account_id: string | null
  account_name: string | null
}

function texto(body: string, status = 200) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

/** Conexión de la cuenta que recibió el aviso (entry.id = id de la cuenta profesional). */
async function conexionDeCuenta(cuentaId: string): Promise<Conexion | null> {
  const { data, error } = await admin.from('social_connections')
    .select('access_token, account_id, account_name, expires_at')
    .eq('provider', 'instagram').eq('account_id', cuentaId)
    .order('updated_at', { ascending: false }).limit(1)
  if (error) { console.error(`[${FN}] conexión:`, error.message); return null }
  const c = (data ?? [])[0] as (Conexion & { expires_at: string | null }) | undefined
  if (!c || (c.expires_at && new Date(c.expires_at).getTime() < Date.now())) return null
  return c
}

/** Registra el aviso; false si ya se había procesado (Meta repite avisos). */
async function primeraVez(id: string, tipo: 'mensaje' | 'comentario', cuentaId: string, igUserId: string | null): Promise<boolean> {
  const { error } = await admin.from('instagram_eventos').insert({ id, tipo, cuenta_id: cuentaId, ig_user_id: igUserId })
  if (!error) return true
  if (error.code === '23505') return false
  console.error(`[${FN}] instagram_eventos ${id}:`, error.message)
  return true // ante la duda se procesa: peor es perder un mensaje
}

async function cerrarEvento(id: string, cambios: { accion: Accion; username?: string | null; palabras_clave?: string[]; error?: string }) {
  const { error } = await admin.from('instagram_eventos').update(cambios).eq('id', id)
  if (error) console.error(`[${FN}] instagram_eventos ${id}:`, error.message)
}

async function registrarConversacion(cuentaId: string, igUserId: string, username: string | null) {
  const fila: Record<string, unknown> = {
    cuenta_id: cuentaId, ig_user_id: igUserId, ultimo_mensaje_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }
  if (username) fila.username = username
  const { error } = await admin.from('instagram_conversaciones').upsert(fila, { onConflict: 'cuenta_id,ig_user_id' })
  if (error) console.error(`[${FN}] conversación:`, error.message)
}

/** Marca la respuesta automática de las 24 h. true si corresponde responder. */
async function tomarAutorespuesta(cuentaId: string, igUserId: string, username: string | null): Promise<boolean> {
  const { data, error } = await admin.rpc('instagram_tomar_autorespuesta', {
    p_cuenta_id: cuentaId, p_ig_user_id: igUserId, p_username: username,
  })
  if (error) throw new Error(`instagram_tomar_autorespuesta: ${error.message}`)
  return data === true
}

async function soltarAutorespuesta(cuentaId: string, igUserId: string) {
  const { error } = await admin.from('instagram_conversaciones')
    .update({ ultima_autorespuesta_at: null }).eq('cuenta_id', cuentaId).eq('ig_user_id', igUserId)
  if (error) console.error(`[${FN}] soltar autorespuesta:`, error.message)
}

function nota(accion: Accion, palabras: string[]): string {
  const partes: string[] = []
  if (palabras.length) partes.push(completar(ALERTA_NOTA_PALABRAS, { palabras: palabras.join(', ') }))
  if (accion === 'autorespuesta') partes.push(ALERTA_NOTA_RESPONDIDO)
  else if (accion === 'ya_respondido') partes.push(ALERTA_NOTA_YA_RESPONDIDO)
  else if (accion === 'en_seco') partes.push(ALERTA_NOTA_APAGADA)
  else if (accion === 'error' || accion === 'sin_conexion') partes.push(ALERTA_NOTA_FALLO)
  return partes.join(' ')
}

const usuario = (username: string | null) => (username ? `@${username}` : 'alguien')

// ── Mensajes directos ───────────────────────────────────────────────────────

async function procesarMensaje(cuentaId: string, ev: Mensajeria, activa: boolean) {
  const m = ev.message
  const remitente = ev.sender?.id
  if (!m || !remitente) return // reacciones, vistos, etc.
  if (m.is_echo || m.is_self || m.is_deleted || remitente === cuentaId) return
  const eventoId = `mensaje:${m.mid ?? `${remitente}:${ev.timestamp ?? Date.now()}`}`
  if (!(await primeraVez(eventoId, 'mensaje', cuentaId, remitente))) return

  const conn = await conexionDeCuenta(cuentaId)
  const username = conn ? await usernameDe(remitente, conn.access_token) : null
  const adjuntos = (m.attachments ?? []).map((a) => a.type ?? 'archivo')
  const cuerpo = m.text?.trim() || (adjuntos.length ? `[${adjuntos.join(', ')}]` : m.is_unsupported ? '[contenido no soportado]' : '')
  const palabras = palabrasClaveEn(m.text)

  let accion: Accion = 'solo_alerta'
  let error: string | undefined
  if (palabras.length) {
    if (!activa) accion = 'en_seco'
    else if (!conn?.account_id) accion = 'sin_conexion'
    else {
      try {
        if (await tomarAutorespuesta(cuentaId, remitente, username)) {
          try {
            await enviarMensaje(conn.account_id, conn.access_token, { id: remitente }, AUTORESPUESTA_DM)
            accion = 'autorespuesta'
          } catch (e) {
            await soltarAutorespuesta(cuentaId, remitente)
            throw e
          }
        } else accion = 'ya_respondido'
      } catch (e) {
        accion = 'error'
        error = (e instanceof Error ? e.message : String(e)).slice(0, 500)
        console.error(`[${FN}] autorespuesta ${eventoId}:`, error)
      }
    }
  }
  if (accion !== 'autorespuesta' && accion !== 'ya_respondido') await registrarConversacion(cuentaId, remitente, username)
  if (accion === 'en_seco') console.log(`[${FN}] en seco: respondería a ${eventoId} (${palabras.join(', ')})`)

  const detalle = nota(accion, palabras)
  await avisar(admin, await equipoInstagram(admin), {
    tipo: 'SEGUIMIENTO_PENDIENTE',
    titulo: completar(ALERTA_DM_TITULO, { usuario: usuario(username) }),
    mensaje: [`"${extracto(cuerpo, 200)}"`, detalle].filter(Boolean).join(' '),
    prioridad: palabras.length ? 'ALTA' : 'MEDIA',
    payload: { canal: 'instagram_dm', ig_user_id: remitente, username, palabras_clave: palabras, accion },
  })
  await cerrarEvento(eventoId, { accion, username, palabras_clave: palabras, error })
}

// ── Comentarios ─────────────────────────────────────────────────────────────

async function procesarComentario(cuentaId: string, v: ValorComentario, activa: boolean) {
  const comentarioId = v.id ?? v.comment_id
  const autor = v.from?.id
  if (!comentarioId || !autor || autor === cuentaId) return
  const conn = await conexionDeCuenta(cuentaId)
  const username = v.from?.username ?? null
  // Nuestras propias respuestas también llegan como comentarios.
  if (conn && (autor === conn.account_id || (username && username === conn.account_name))) return

  const eventoId = `comentario:${comentarioId}`
  if (!(await primeraVez(eventoId, 'comentario', cuentaId, autor))) return

  const palabras = palabrasClaveEn(v.text)
  if (!palabras.length) {
    await cerrarEvento(eventoId, { accion: 'sin_palabras_clave', username })
    return
  }

  let accion: Accion
  let error: string | undefined
  if (!activa) accion = 'en_seco'
  else if (!conn?.account_id) accion = 'sin_conexion'
  else {
    try {
      if (await tomarAutorespuesta(cuentaId, autor, username)) {
        try {
          // Respuesta privada: una sola por comentario, dentro de los 7 días.
          await enviarMensaje(conn.account_id, conn.access_token, { comment_id: comentarioId }, AUTORESPUESTA_DM)
        } catch (e) {
          await soltarAutorespuesta(cuentaId, autor)
          throw e
        }
        accion = 'autorespuesta'
        try {
          await responderComentario(comentarioId, conn.access_token, RESPUESTA_PUBLICA_COMENTARIO)
        } catch (e) {
          console.error(`[${FN}] respuesta pública ${eventoId}:`, e instanceof Error ? e.message : e)
        }
      } else accion = 'ya_respondido'
    } catch (e) {
      accion = 'error'
      error = (e instanceof Error ? e.message : String(e)).slice(0, 500)
      console.error(`[${FN}] respuesta privada ${eventoId}:`, error)
    }
  }
  if (accion !== 'autorespuesta' && accion !== 'ya_respondido') await registrarConversacion(cuentaId, autor, username)
  if (accion === 'en_seco') console.log(`[${FN}] en seco: respondería al comentario ${eventoId} (${palabras.join(', ')})`)

  await avisar(admin, await equipoInstagram(admin), {
    tipo: 'SEGUIMIENTO_PENDIENTE',
    titulo: completar(ALERTA_COMENTARIO_TITULO, { usuario: usuario(username) }),
    mensaje: [`"${extracto(v.text, 200)}"`, nota(accion, palabras)].filter(Boolean).join(' '),
    prioridad: 'ALTA',
    payload: { canal: 'instagram_comentario', ig_user_id: autor, username, comentario_id: comentarioId, media_id: v.media?.id ?? null, palabras_clave: palabras, accion },
  })
  await cerrarEvento(eventoId, { accion, username, palabras_clave: palabras, error })
}

// ── Handler ────────────────────────────────────────────────────────────────

function jsonManychat(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}

/**
 * ManyChat: una sola automatización manda lo que comentó la persona (`texto`, o `clave` si la automatización la fija).
 * El sistema busca la palabra activa en palabras_clave (Contenidos › Palabras clave) y devuelve el mensaje; sin palabra
 * activa, mensaje y link vacíos (ManyChat no manda nada). Cada pedido queda en guia_pedidos.
 */
async function pedidoManychat(req: Request): Promise<Response> {
  if (!secretoIgual(req.headers.get('x-manychat-secreto'), Deno.env.get('MANYCHAT_SECRETO') ?? '')) {
    return jsonManychat({ error: 'No autorizado' }, 401)
  }
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>
    // ManyChat manda el marcador sin reemplazar ({{first_name}}) cuando el contacto no tiene ese dato: va como vacío.
    const str = (v: unknown, max: number) => {
      const t = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
      return /\{\{.*\}\}/.test(t) ? '' : t.slice(0, max)
    }
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
    const { data } = await admin.from('palabras_clave')
      .select('id, clave, tipo, titulo, mensaje, url, hasta, guia:web_guias(slug, titulo, estado), nota:web_notas(slug, titulo, estado)')
      .eq('activa', true)
    // deno-lint-ignore no-explicit-any
    const activas: PalabraActiva[] = ((data ?? []) as any[])
      .filter((p) => !p.hasta || p.hasta >= hoy)
      .map((p) => ({
        id: p.id, clave: p.clave, tipo: p.tipo, titulo: p.titulo, mensaje: p.mensaje, url: p.url,
        guia: p.guia?.estado === 'publicada' ? { slug: p.guia.slug, titulo: p.guia.titulo } : null,
        nota: p.nota?.estado === 'publicada' ? { slug: p.nota.slug, titulo: p.nota.titulo } : null,
      }))
    const texto = str(b.texto, 300)
    const palabra = elegirPalabra(activas, b.clave, texto)
    const nombre = str(b.nombre, 60) || null
    const r = respuestaPalabra(palabra, nombre)
    const { data: g } = palabra?.guia
      ? await admin.from('web_guias').select('id').eq('slug', palabra.guia.slug).maybeSingle()
      : { data: null }
    await admin.from('guia_pedidos').insert({
      guia_id: (g as { id?: string } | null)?.id ?? null, palabra_id: palabra?.id ?? null,
      clave: palabra?.clave ?? (normalizarClave(b.clave) || '?'), canal: 'manychat', texto: texto || null,
      contacto_id: str(b.contacto_id, 60) || null, usuario: str(b.usuario, 60) || null, nombre,
    })
    return jsonManychat(r)
  } catch (e) {
    console.error(`[${FN}] manychat:`, e instanceof Error ? e.message : e)
    return jsonManychat(SIN_RESPUESTA)
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url)

  if (req.method === 'GET') {
    const challenge = url.searchParams.get('hub.challenge')
    if (
      url.searchParams.get('hub.mode') === 'subscribe' && challenge &&
      secretoIgual(url.searchParams.get('hub.verify_token'), VERIFY_TOKEN)
    ) return texto(challenge)
    return texto('Forbidden', 403)
  }
  if (req.method !== 'POST') return texto('Método no permitido', 405)

  // ManyChat pide el link de una guía (no es un aviso de Meta).
  if (req.headers.has('x-manychat-secreto')) return await pedidoManychat(req)

  const crudo = new Uint8Array(await req.arrayBuffer())
  const firma = req.headers.get('x-hub-signature-256')
  const valida = await firmaWebhookValida(crudo, firma, META_APP_SECRET) ||
    (!!APP_SECRET && await firmaWebhookValida(crudo, firma, APP_SECRET))
  if (!valida) {
    console.error(`[${FN}] firma inválida`)
    return texto('Firma inválida', 401)
  }

  let body: { object?: string; entry?: Entrada[] }
  try {
    body = JSON.parse(new TextDecoder().decode(crudo))
  } catch {
    return texto('JSON inválido', 400)
  }
  if (body.object !== 'instagram') return texto('EVENT_RECEIVED')

  const activa = Deno.env.get('INSTAGRAM_AUTORESPUESTA_ACTIVA') === 'true'
  for (const entry of body.entry ?? []) {
    const cuentaId = entry.id ? String(entry.id) : null
    if (!cuentaId) continue
    for (const ev of entry.messaging ?? []) {
      try { await procesarMensaje(cuentaId, ev, activa) } catch (e) {
        console.error(`[${FN}] mensaje:`, e instanceof Error ? e.message : e)
      }
    }
    // Meta documenta los comentarios dentro de changes[] y, para Instagram Login, también sueltos en la entrada.
    const cambios = [...(entry.changes ?? []), ...(entry.field ? [{ field: entry.field, value: entry.value }] : [])]
    for (const ch of cambios) {
      if (ch.field !== 'comments' || !ch.value) continue
      try { await procesarComentario(cuentaId, ch.value, activa) } catch (e) {
        console.error(`[${FN}] comentario:`, e instanceof Error ? e.message : e)
      }
    }
  }
  return texto('EVENT_RECEIVED')
})
