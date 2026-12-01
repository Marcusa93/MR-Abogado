// Edge function: instagram-token-refresh (control diario de la conexión con Instagram)
//
// Invocada por pg_cron todos los días a las 06:00 UTC (job instagram-token-refresh). Con el inicio de sesión
// unificado el token es de usuario del sistema y, con la configuración del estudio, no vence: no hay nada que
// renovar. Lo que hace es comprobar que el token siga sirviendo (una lectura de la cuenta). Si Meta lo rechaza
// (se quitó la app del portfolio, se movió la cuenta a otro portfolio, se revocó) o vence en menos de
// AVISO_VENCE_DIAS días, avisa al dueño "Reconectá Instagram en MR System" (como mucho una vez por semana).
// Renovar un token que vence pediría el permiso business_management, que la configuración no tiene.
//
// Body opcional { "dry_run": true }: informa qué haría, sin avisar.
// Body { "verificar_app": true }: solo comprueba que Meta acepte META_APP_ID y META_APP_SECRET (no muestra la clave).
// Body { "verificar_upload_post": true }: comprueba UPLOAD_POST_API_KEY y UPLOAD_POST_USER (sin mostrar la clave) y, si
// el perfil tiene YouTube conectado, lo marca como conectado (social_connections provider 'youtube', sin token).
// Body { "metricas": true }: junta las métricas de las publicaciones y los seguidores (cron redes-metricas,
// _shared/redes-metricas.ts).
// Auth: header x-cron-secret == CRON_SECRET. Deploy con --no-verify-jwt (registrada en supabase/config.toml).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { IgError, leerCuenta, verificarAppMeta } from '../_shared/instagram.ts'
import { type Admin, avisar } from '../_shared/instagram-contenidos.ts'
import { AVISO_RECONECTAR_MENSAJE, AVISO_RECONECTAR_TITULO, completar } from '../_shared/instagram-textos.ts'
import { recolectarMetricas } from '../_shared/redes-metricas.ts'
import { canalYoutube, uploadPostConfig } from '../_shared/redes-uploadpost.ts'

const FN = 'instagram-token-refresh'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''

const DIA_MS = 24 * 3600 * 1000
const AVISO_VENCE_DIAS = 7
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
  account_id: string | null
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

  const body = await req.json().catch(() => ({})) as { dry_run?: boolean; verificar_app?: boolean; metricas?: boolean; verificar_upload_post?: boolean }
  const enSeco = body?.dry_run === true

  if (body?.verificar_upload_post === true) {
    const clave = Deno.env.get('UPLOAD_POST_API_KEY') ?? ''
    const pistas = { largo_clave: clave.trim().length, espacios: clave !== clave.trim() }
    const up = uploadPostConfig()
    if (!up) return json(req, { ok: false, error: 'Faltan UPLOAD_POST_API_KEY o UPLOAD_POST_USER', ...pistas })
    try {
      const { canal, plan } = await canalYoutube(up)
      if (canal) {
        const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
        const { data: dir } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
          .order('created_at', { ascending: true }).limit(1).maybeSingle()
        const { error } = await admin.from('social_connections').upsert({
          user_id: (dir as { id: string } | null)?.id, provider: 'youtube', account_id: up.user, account_name: canal,
          access_token: 'upload-post', refresh_token: null, expires_at: null, scope: 'upload-post',
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id,provider' })
        if (error) return json(req, { ok: false, error: `No se pudo marcar YouTube como conectado: ${error.message}`, ...pistas })
      }
      return json(req, { ok: true, perfil: up.user, canal_youtube: canal, plan, ...pistas })
    } catch (e) {
      return json(req, { ok: false, error: e instanceof Error ? e.message : String(e), ...pistas })
    }
  }

  if (body?.metricas === true) {
    const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    try {
      const r = await recolectarMetricas(admin)
      console.log(`[${FN}] métricas ${r.fecha}: ${r.instagram} de Instagram, ${r.facebook} de Facebook, ${r.youtube} de YouTube; ${r.errores.length} errores`)
      return json(req, { ok: true, ...r })
    } catch (e) {
      console.error(`[${FN}] métricas:`, e instanceof Error ? e.message : e)
      return json(req, { error: 'No se pudieron juntar las métricas' }, 500)
    }
  }

  if (body?.verificar_app === true) {
    const appId = Deno.env.get('META_APP_ID')?.trim() ?? ''
    const appSecret = Deno.env.get('META_APP_SECRET') ?? ''
    if (!appId || !appSecret.trim()) return json(req, { ok: false, error: 'Faltan META_APP_ID o META_APP_SECRET' })
    try {
      const r = await verificarAppMeta(appId, appSecret.trim())
      // Pistas sin mostrar la clave: largo y si traía espacios o saltos de línea alrededor.
      return json(req, {
        ...r, largo_clave: appSecret.trim().length, con_espacios: appSecret !== appSecret.trim(),
        solo_hex: /^[0-9a-f]+$/i.test(appSecret.trim()),
      })
    } catch (e) {
      return json(req, { ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  try {
    const { data, error } = await admin.from('social_connections')
      .select('id, user_id, account_id, account_name, access_token, expires_at, updated_at')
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
      if (!c.account_id) {
        const avisado = enSeco ? false : await avisarReconectar(admin, c)
        resultados.push({ conexion_id: c.id, accion: avisado ? 'sin_cuenta_avisada' : 'sin_cuenta' })
        continue
      }
      try {
        await leerCuenta(c.account_id, c.access_token)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        console.error(`[${FN}] ${c.id}:`, msg)
        // Token rechazado: hay que reconectar. Otros errores (Meta caído, límite) se reintentan mañana.
        if (e instanceof IgError && e.code === 190) {
          const avisado = enSeco ? false : await avisarReconectar(admin, c)
          resultados.push({ conexion_id: c.id, accion: avisado ? 'rechazada_avisada' : 'rechazada' })
        } else {
          resultados.push({ conexion_id: c.id, accion: 'error', error: msg.slice(0, 200) })
        }
        continue
      }
      if (vence !== null && vence - ahora < AVISO_VENCE_DIAS * DIA_MS) {
        const avisado = enSeco ? false : await avisarReconectar(admin, c)
        resultados.push({ conexion_id: c.id, accion: avisado ? 'por_vencer_avisada' : 'por_vencer' })
        continue
      }
      resultados.push({ conexion_id: c.id, accion: 'vigente' })
    }

    console.log(`[${FN}] ${resultados.map((r) => `${r.conexion_id}:${r.accion}`).join(', ') || 'sin conexiones'}`)
    return json(req, { ok: true, dry_run: enSeco, resultados })
  } catch (e) {
    console.error(`[${FN}] error:`, e instanceof Error ? e.message : e)
    return json(req, { error: 'Error interno' }, 500)
  }
})
