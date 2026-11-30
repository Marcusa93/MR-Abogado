// Edge function: pedido-resena
//
// Pide a la persona una reseña en Google después de la reunión (texto en
// _shared/mails-clientes.ts, enlace en el secret GOOGLE_RESENAS_URL). Una sola
// vez por consulta (consultas.resena_pedida_at) y por email. Deja la actividad
// "Se envió el pedido de reseña en Google" en la consulta.
//
// Dos formas de llamarla:
//
// 1. Cron (pg_cron cada hora, job pedido-resena-horario, minuto 45).
//    Header x-cron-secret == CRON_SECRET. Toma las consultas (cualquier canal)
//    con fecha_turno de hace entre 48 y 72 h, en un estado que indica que la
//    reunión se hizo (ESTADOS_REUNION_HECHA: no 'pendiente' ni 'descartada'),
//    sin reseña pedida y con email válido. No manda fuera de 9 a 21 h.
//    Interruptor: PEDIDO_RESENA_ACTIVO. Si no es exactamente 'true', o si falta
//    GOOGLE_RESENAS_URL, corre en seco: registra cuántas y cuáles (ids), sin
//    mandar ni marcar nada. Body opcional { "dry_run": true } fuerza la corrida en seco.
//
// 2. Botón "Pedir reseña" de la consulta (solo DIRECTOR).
//    Authorization: Bearer <JWT del usuario>, body { consulta_id }.
//    Es una decisión de una persona: no depende de PEDIDO_RESENA_ACTIVO ni del
//    horario, pero sí de GOOGLE_RESENAS_URL, de que haya email y de que no se
//    haya pedido antes. → { ok, resena_pedida_at }
//
// Deploy con --no-verify-jwt (registrada en supabase/config.toml): el cron no
// manda JWT y el botón se valida acá con auth.getUser.
// Secrets: CRON_SECRET, RESEND_API_KEY, GOOGLE_RESENAS_URL, PEDIDO_RESENA_ACTIVO,
// WEB_INGEST_OWNER_ID (autor de la actividad en las corridas del cron).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { sendEmail } from '../_shared/resend.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { armarMail, MAIL_PEDIDO_RESENA, REMITENTE, RESPONDER_A } from '../_shared/mails-clientes.ts'
import {
  emailValido, enHorarioDeEnvio, ESTADOS_REUNION_HECHA, MAX_CANDIDATAS, MAX_POR_CORRIDA, motivoSinResena,
  type OtraConsulta, patronIlike, RESENA_DESDE_H, RESENA_HASTA_H, ventana,
} from '../_shared/seguimiento-clientes.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any, any, any>

const FN = 'pedido-resena'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''
const OWNER_ID = Deno.env.get('WEB_INGEST_OWNER_ID') ?? ''

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

/** Enlace de reseñas configurado, o '' si falta o no es https. */
function urlResenas(): string {
  const u = (Deno.env.get('GOOGLE_RESENAS_URL') ?? '').trim()
  return /^https:\/\/\S+$/.test(u) ? u : ''
}

interface ConsultaResena {
  id: string
  nombre: string
  email: string | null
  estado: string
  resena_pedida_at: string | null
}

const COLS = 'id, nombre, email, estado, resena_pedida_at'

async function otrasConsultas(admin: Admin, id: string, email: string): Promise<OtraConsulta[]> {
  const { data, error } = await admin.from('consultas')
    .select('id, estado, fecha_turno, resena_pedida_at')
    .ilike('email', patronIlike(email))
    .neq('id', id)
    .limit(20)
  if (error) throw error
  return (data ?? []) as OtraConsulta[]
}

type Envio = { ok: true; at: string } | { ok: false; motivo: 'ya_pedida' | 'error_envio' }

/** Marca, manda y registra. Si el mail no sale, desmarca para reintentar. */
async function pedir(admin: Admin, c: ConsultaResena, email: string, url: string, autor: string): Promise<Envio> {
  const at = new Date().toISOString()
  const { data, error } = await admin.from('consultas')
    .update({ resena_pedida_at: at })
    .eq('id', c.id)
    .is('resena_pedida_at', null)
    .select('id')
  if (error) throw error
  if (!(data ?? []).length) return { ok: false, motivo: 'ya_pedida' }

  const mail = armarMail(MAIL_PEDIDO_RESENA, { nombre: c.nombre, resenas: url })
  const r = await sendEmail({
    to: email,
    from: REMITENTE,
    replyTo: RESPONDER_A,
    subject: mail.asunto,
    html: mail.html,
    text: mail.texto,
    tags: [{ name: 'tipo', value: 'pedido-resena' }],
  })
  if (!r.ok) {
    console.error(`[${FN}] envío ${c.id}:`, r.error)
    const { error: e2 } = await admin.from('consultas').update({ resena_pedida_at: null }).eq('id', c.id)
    if (e2) console.error(`[${FN}] no se pudo desmarcar ${c.id}:`, e2.message)
    return { ok: false, motivo: 'error_envio' }
  }

  const { error: actErr } = await admin.from('consulta_actividad').insert({
    consulta_id: c.id,
    tipo: 'email',
    descripcion: 'Se envió el pedido de reseña en Google',
    created_by: autor,
  })
  if (actErr) console.error(`[${FN}] actividad ${c.id}:`, actErr.message)
  return { ok: true, at }
}

// ── 1. Cron ────────────────────────────────────────────────────────────────

async function corridaCron(req: Request, admin: Admin): Promise<Response> {
  const body = await req.json().catch(() => ({})) as { dry_run?: boolean }
  const url = urlResenas()
  const activo = Deno.env.get('PEDIDO_RESENA_ACTIVO') === 'true'
  const motivoSeco = !url ? 'GOOGLE_RESENAS_URL sin configurar'
    : !activo ? 'PEDIDO_RESENA_ACTIVO no es true'
    : body?.dry_run === true ? 'dry_run'
    : ''
  const enSeco = motivoSeco !== ''
  if (!enSeco && !OWNER_ID) return json(req, { error: 'WEB_INGEST_OWNER_ID no configurado' }, 500)

  const ahora = new Date()
  if (!enSeco && !enHorarioDeEnvio(ahora)) {
    console.log(`[${FN}] fuera del horario de envío`)
    return json(req, { ok: true, enviados: 0, fuera_de_horario: true })
  }

  const { desde, hasta } = ventana(ahora, RESENA_DESDE_H, RESENA_HASTA_H)
  const { data, error } = await admin.from('consultas')
    .select(COLS)
    .gte('fecha_turno', desde)
    .lte('fecha_turno', hasta)
    .in('estado', ESTADOS_REUNION_HECHA)
    .is('resena_pedida_at', null)
    .not('email', 'is', null)
    .order('fecha_turno', { ascending: true })
    .limit(MAX_CANDIDATAS)
  if (error) throw error
  const candidatas = (data ?? []) as ConsultaResena[]

  const elegibles: { c: ConsultaResena; email: string }[] = []
  const omitidas: { consulta_id: string; motivo: string }[] = []
  const emailsDeEstaCorrida = new Set<string>()
  for (const c of candidatas) {
    const email = emailValido(c.email)
    if (!email) { omitidas.push({ consulta_id: c.id, motivo: 'email inválido' }); continue }
    const motivo = emailsDeEstaCorrida.has(email)
      ? 'ya se le pide por otra consulta'
      : motivoSinResena(await otrasConsultas(admin, c.id, email))
    if (motivo) { omitidas.push({ consulta_id: c.id, motivo }); continue }
    emailsDeEstaCorrida.add(email)
    elegibles.push({ c, email })
  }
  elegibles.splice(MAX_POR_CORRIDA)
  const ids = elegibles.map((e) => e.c.id)

  if (enSeco) {
    console.log(`[${FN}] en seco (${motivoSeco}): ${ids.length} para mandar [${ids.join(', ')}], ${omitidas.length} omitidas`)
    return json(req, { ok: true, dry_run: true, motivo: motivoSeco, para_mandar: ids, omitidas })
  }

  let enviados = 0
  const errores: string[] = []
  for (const { c, email } of elegibles) {
    const r = await pedir(admin, c, email, url, OWNER_ID)
    if (r.ok) enviados++
    else if (r.motivo === 'error_envio') errores.push(c.id)
  }
  console.log(`[${FN}] ${candidatas.length} candidatas, ${enviados} enviados, ${errores.length} errores, ${omitidas.length} omitidas`)
  return json(req, { ok: true, enviados, errores, omitidas })
}

// ── 2. Botón de la consulta (DIRECTOR) ─────────────────────────────────────

async function pedidoManual(req: Request, admin: Admin, authHeader: string): Promise<Response> {
  const caller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data: { user }, error: authErr } = await caller.auth.getUser()
  if (authErr || !user) return json(req, { error: 'Token inválido' }, 401)

  const { data: perfil } = await admin.from('profiles').select('rol, activo').eq('id', user.id).maybeSingle()
  const p = perfil as { rol?: string; activo?: boolean } | null
  if (p?.rol !== 'DIRECTOR' || p.activo === false) {
    return json(req, { error: 'Solo dirección puede pedir reseñas' }, 403)
  }

  const body = await req.json().catch(() => ({})) as { consulta_id?: unknown }
  const id = typeof body.consulta_id === 'string' ? body.consulta_id : ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json(req, { error: 'Falta consulta_id' }, 400)

  const url = urlResenas()
  if (!url) return json(req, { error: 'Falta configurar el enlace de reseñas de Google (GOOGLE_RESENAS_URL)' }, 503)

  const { data, error } = await admin.from('consultas').select(COLS).eq('id', id).maybeSingle()
  if (error) throw error
  const c = data as ConsultaResena | null
  if (!c) return json(req, { error: 'Consulta no encontrada' }, 404)
  if (c.resena_pedida_at) return json(req, { error: 'La reseña ya se pidió para esta consulta' }, 409)
  const email = emailValido(c.email)
  if (!email) return json(req, { error: 'La consulta no tiene un email válido' }, 400)

  const r = await pedir(admin, c, email, url, user.id)
  if (!r.ok) {
    return r.motivo === 'ya_pedida'
      ? json(req, { error: 'La reseña ya se pidió para esta consulta' }, 409)
      : json(req, { error: 'No se pudo mandar el mail. Probá de nuevo en un rato.' }, 502)
  }
  console.log(`[${FN}] pedido manual ${c.id} por ${user.id}`)
  return json(req, { ok: true, resena_pedida_at: r.at })
}

// ── Handler ────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405)

  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  try {
    const cronKey = req.headers.get('x-cron-secret')
    if (cronKey !== null) {
      if (!secretoIgual(cronKey, CRON_SECRET)) return json(req, { error: 'No autorizado' }, 401)
      return await corridaCron(req, admin)
    }
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) return json(req, { error: 'No autorizado' }, 401)
    return await pedidoManual(req, admin, authHeader)
  } catch (e) {
    console.error(`[${FN}] error:`, e instanceof Error ? e.message : e)
    return json(req, { error: 'Error interno' }, 500)
  }
})
