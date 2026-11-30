// Edge function: instagram-token-refresh
//
// Invocada por pg_cron todos los días a las 06:00 UTC (job instagram-token-refresh). Renueva por
// 60 días los tokens de Instagram que vencen en menos de RENOVAR_DIAS días (Meta exige que el
// token tenga al menos 24 h y siga vigente; social_connections.updated_at marca cuándo se emitió).
// Si un token ya venció, o Meta lo rechaza, no hay forma de renovarlo: se avisa al dueño
// "Reconectá Instagram en MR System" (como mucho una vez por semana).
//
// Body opcional { "dry_run": true }: informa qué renovaría, sin tocar nada.
// Auth: header x-cron-secret == CRON_SECRET. Deploy con --no-verify-jwt (registrada en supabase/config.toml).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { IgError, refrescarToken } from '../_shared/instagram.ts'
import { type Admin, avisar } from '../_shared/instagram-contenidos.ts'
import { AVISO_RECONECTAR_MENSAJE, AVISO_RECONECTAR_TITULO, completar } from '../_shared/instagram-textos.ts'

const FN = 'instagram-token-refresh'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''

const DIA_MS = 24 * 3600 * 1000
const RENOVAR_DIAS = 15
const AVISO_CADA_DIAS = 7

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

interface Conexion {
  id: string
  user_id: string
  account_name: string | null
  access_token: string
  expires_at: string | null
  updated_at: string
}

async function avisarReconectar(admin: Admin, c: Conexion) {
  const desde = new Date(Date.now() - AVISO_CADA_DIAS * DIA_MS).toISOString()
  const { data, error } = await admin.from('alertas')
    .select('id')
    .eq('destinatario_id', c.user_id)
    .contains('payload', { origen: 'instagram', motivo: 'reconectar' })
    .gte('created_at', desde)
    .limit(1)
  if (error) console.error(`[${FN}] alertas previas:`, error.message)
  if ((data ?? []).length) return false
  await avisar(admin, [c.user_id], {
    titulo: AVISO_RECONECTAR_TITULO,
    mensaje: completar(AVISO_RECONECTAR_MENSAJE, { cuenta: c.account_name ? `@${c.account_name}` : 'de Instagram' }),
    prioridad: 'ALTA',
    payload: { motivo: 'reconectar', conexion_id: c.id },
  })
  return true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (!secretoIgual(req.headers.get('x-cron-secret'), CRON_SECRET)) return json(req, { error: 'No autorizado' }, 401)

  const body = await req.json().catch(() => ({})) as { dry_run?: boolean }
  const enSeco = body?.dry_run === true
  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  try {
    const { data, error } = await admin.from('social_connections')
      .select('id, user_id, account_name, access_token, expires_at, updated_at')
      .eq('provider', 'instagram')
    if (error) throw error
    const ahora = Date.now()
    const resultados: { conexion_id: string; accion: string; error?: string }[] = []

    for (const c of (data ?? []) as Conexion[]) {
      const vence = c.expires_at ? new Date(c.expires_at).getTime() : null
      if (vence !== null && vence <= ahora) {
        const avisado = enSeco ? false : await avisarReconectar(admin, c)
        resultados.push({ conexion_id: c.id, accion: avisado ? 'vencida_avisada' : 'vencida' })
        continue
      }
      if (vence !== null && vence - ahora > RENOVAR_DIAS * DIA_MS) {
        resultados.push({ conexion_id: c.id, accion: 'vigente' })
        continue
      }
      if (ahora - new Date(c.updated_at).getTime() < DIA_MS) {
        resultados.push({ conexion_id: c.id, accion: 'muy_nueva' }) // Meta no renueva tokens de menos de 24 h
        continue
      }
      if (enSeco) {
        resultados.push({ conexion_id: c.id, accion: 'renovaria' })
        continue
      }
      try {
        const t = await refrescarToken(c.access_token)
        const { error: upErr } = await admin.from('social_connections').update({
          access_token: t.accessToken,
          expires_at: new Date(Date.now() + t.expiresIn * 1000).toISOString(),
          updated_at: new Date().toISOString(),
        }).eq('id', c.id)
        if (upErr) throw new Error(`no se pudo guardar: ${upErr.message}`)
        resultados.push({ conexion_id: c.id, accion: 'renovada' })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        console.error(`[${FN}] ${c.id}:`, msg)
        // Token rechazado (revocado, contraseña cambiada) o a punto de vencer: hay que reconectar.
        const rechazado = e instanceof IgError && e.code === 190
        const porVencer = vence !== null && vence - ahora < 3 * DIA_MS
        if (rechazado || porVencer) await avisarReconectar(admin, c)
        resultados.push({ conexion_id: c.id, accion: 'error', error: msg.slice(0, 200) })
      }
    }

    console.log(`[${FN}] ${resultados.map((r) => `${r.conexion_id}:${r.accion}`).join(', ') || 'sin conexiones'}`)
    return json(req, { ok: true, dry_run: enSeco, resultados })
  } catch (e) {
    console.error(`[${FN}] error:`, e instanceof Error ? e.message : e)
    return json(req, { error: 'Error interno' }, 500)
  }
})
