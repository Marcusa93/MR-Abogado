// Edge function: seguimiento-web ("recuperador de consultas")
//
// Invocada por pg_cron cada hora (job seguimiento-web-horario, minuto 15).
// Busca los mensajes del formulario de contacto del sitio (canal 'web', sin
// reserva de Cal.com) que siguen pendientes entre 24 y 72 h después de llegar,
// y le manda a la persona UN mail: recibimos tu mensaje, el próximo paso es una
// consulta de 20 minutos sin costo (texto en _shared/mails-clientes.ts).
// Después marca consultas.seguimiento_web_enviado_at y deja la actividad
// "Se envió el mail de seguimiento" en la consulta.
//
// No se manda si la consulta tiene turno, si la persona tiene otra consulta
// abierta, un turno reciente o ya es cliente (consulta convertida) con el mismo
// email, si alguien del estudio ya la llamó, le escribió o se reunió
// (consulta_actividad), ni fuera de 9 a 21 h de Argentina.
//
// Interruptor: SEGUIMIENTO_WEB_ACTIVO. Si no es exactamente 'true', corre en
// seco: registra cuántas consultas recibirían el mail y cuáles (ids), sin
// mandar ni marcar nada. Body opcional { "dry_run": true } fuerza la corrida en seco.
//
// Auth: header x-cron-secret == CRON_SECRET. Deploy con --no-verify-jwt
// (registrada en supabase/config.toml).
// Secrets: CRON_SECRET, RESEND_API_KEY, WEB_INGEST_OWNER_ID (autor de la actividad).

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { sendEmail } from '../_shared/resend.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { armarMail, MAIL_SEGUIMIENTO_WEB, REMITENTE, RESPONDER_A } from '../_shared/mails-clientes.ts'
import {
  ACTIVIDAD_CONTACTO, emailValido, enHorarioDeEnvio, MAX_CANDIDATAS, MAX_POR_CORRIDA, motivoSinSeguimiento,
  type OtraConsulta, patronIlike, SEGUIMIENTO_DESDE_H, SEGUIMIENTO_HASTA_H, ventana,
} from '../_shared/seguimiento-clientes.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = SupabaseClient<any, any, any>

const FN = 'seguimiento-web'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''
const OWNER_ID = Deno.env.get('WEB_INGEST_OWNER_ID') ?? ''

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

interface Candidata {
  id: string
  nombre: string
  email: string | null
}

async function otrasConsultas(admin: Admin, c: Candidata, email: string): Promise<OtraConsulta[]> {
  const { data, error } = await admin.from('consultas')
    .select('id, estado, fecha_turno')
    .ilike('email', patronIlike(email))
    .neq('id', c.id)
    .limit(20)
  if (error) throw error
  return (data ?? []) as OtraConsulta[]
}

async function contactosPorConsulta(admin: Admin, ids: string[]): Promise<Map<string, string[]>> {
  const m = new Map<string, string[]>()
  if (!ids.length) return m
  const { data, error } = await admin.from('consulta_actividad')
    .select('consulta_id, tipo')
    .in('consulta_id', ids)
    .in('tipo', ACTIVIDAD_CONTACTO)
  if (error) throw error
  for (const a of (data ?? []) as { consulta_id: string; tipo: string }[]) {
    m.set(a.consulta_id, [...(m.get(a.consulta_id) ?? []), a.tipo])
  }
  return m
}

/** Marca la consulta antes de mandar: si dos corridas se pisan, solo una la toma. */
async function tomar(admin: Admin, id: string): Promise<boolean> {
  const { data, error } = await admin.from('consultas')
    .update({ seguimiento_web_enviado_at: new Date().toISOString() })
    .eq('id', id)
    .is('seguimiento_web_enviado_at', null)
    .select('id')
  if (error) throw error
  return (data ?? []).length > 0
}

async function soltar(admin: Admin, id: string) {
  const { error } = await admin.from('consultas').update({ seguimiento_web_enviado_at: null }).eq('id', id)
  if (error) console.error(`[${FN}] no se pudo desmarcar ${id}:`, error.message)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (!secretoIgual(req.headers.get('x-cron-secret'), CRON_SECRET)) return json(req, { error: 'No autorizado' }, 401)

  const body = await req.json().catch(() => ({})) as { dry_run?: boolean }
  const activo = Deno.env.get('SEGUIMIENTO_WEB_ACTIVO') === 'true'
  const enSeco = !activo || body?.dry_run === true
  const motivoSeco = !activo ? 'SEGUIMIENTO_WEB_ACTIVO no es true' : 'dry_run'
  if (!enSeco && !OWNER_ID) return json(req, { error: 'WEB_INGEST_OWNER_ID no configurado' }, 500)

  const ahora = new Date()
  if (!enSeco && !enHorarioDeEnvio(ahora)) {
    console.log(`[${FN}] fuera del horario de envío`)
    return json(req, { ok: true, enviados: 0, fuera_de_horario: true })
  }

  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  try {
    const { desde, hasta } = ventana(ahora, SEGUIMIENTO_DESDE_H, SEGUIMIENTO_HASTA_H)
    const { data, error } = await admin.from('consultas')
      .select('id, nombre, email')
      .eq('canal', 'web')
      .eq('estado', 'pendiente')
      .is('fecha_turno', null)
      .is('cal_booking_uid', null)
      .is('seguimiento_web_enviado_at', null)
      .not('email', 'is', null)
      .gte('created_at', desde)
      .lte('created_at', hasta)
      .order('created_at', { ascending: true })
      .limit(MAX_CANDIDATAS)
    if (error) throw error
    const candidatas = (data ?? []) as Candidata[]

    const contactos = await contactosPorConsulta(admin, candidatas.map((c) => c.id))
    const elegibles: { c: Candidata; email: string }[] = []
    const omitidas: { consulta_id: string; motivo: string }[] = []
    for (const c of candidatas) {
      const email = emailValido(c.email)
      if (!email) { omitidas.push({ consulta_id: c.id, motivo: 'email inválido' }); continue }
      const motivo = motivoSinSeguimiento(await otrasConsultas(admin, c, email), contactos.get(c.id) ?? [], ahora)
      if (motivo) omitidas.push({ consulta_id: c.id, motivo })
      else elegibles.push({ c, email })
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
      if (!(await tomar(admin, c.id))) continue
      const mail = armarMail(MAIL_SEGUIMIENTO_WEB, { nombre: c.nombre })
      const r = await sendEmail({
        to: email,
        from: REMITENTE,
        replyTo: RESPONDER_A,
        subject: mail.asunto,
        html: mail.html,
        text: mail.texto,
        tags: [{ name: 'tipo', value: 'seguimiento-web' }],
      })
      if (!r.ok) {
        console.error(`[${FN}] envío ${c.id}:`, r.error)
        errores.push(c.id)
        await soltar(admin, c.id) // se reintenta en la próxima corrida, dentro de la ventana
        continue
      }
      enviados++
      const { error: actErr } = await admin.from('consulta_actividad').insert({
        consulta_id: c.id,
        tipo: 'email',
        descripcion: 'Se envió el mail de seguimiento',
        created_by: OWNER_ID,
      })
      if (actErr) console.error(`[${FN}] actividad ${c.id}:`, actErr.message)
    }

    console.log(`[${FN}] ${candidatas.length} candidatas, ${enviados} enviados, ${errores.length} errores, ${omitidas.length} omitidas`)
    return json(req, { ok: true, enviados, errores, omitidas })
  } catch (e) {
    console.error(`[${FN}] error:`, e instanceof Error ? e.message : e)
    return json(req, { error: 'Error interno' }, 500)
  }
})
