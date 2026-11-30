// OAuth de Instagram (API con Instagram Login: cuenta profesional, sin página de Facebook).
//   POST (con Authorization de un DIRECTOR) → devuelve { url } para iniciar el flujo.
//   GET  ?code&state                       → callback: canjea el code por el token corto, lo
//        cambia por el largo (60 días), lee la cuenta (/me: user_id y username), guarda la
//        conexión en social_connections (provider 'instagram'), suscribe la cuenta al webhook
//        (messages, comments) y vuelve a /contenidos?instagram=conectado (o ?instagram_error=…).
//
// El state va firmado con INSTAGRAM_APP_SECRET y vence en 15 minutos (no lleva el JWT).
// Endpoints y docs: _shared/instagram.ts.
//
// Deploy con --no-verify-jwt (registrada en supabase/config.toml): el GET del callback no trae JWT.
// Secrets: INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET, FRONTEND_URL (opcional).
// En el panel de Meta, la URL de redirección es <SUPABASE_URL>/functions/v1/instagram-oauth-callback.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  canjearCode, firmarState, IgError, IG_SCOPES, leerMe, leerState, suscribirWebhooks, tokenLargo, urlAutorizacion,
} from '../_shared/instagram.ts'

const FN = 'instagram-oauth-callback'
const FRONTEND_URL = Deno.env.get('FRONTEND_URL') ?? 'https://app.marcorossi.com.ar'

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}
function volver(params: Record<string, string>) {
  const u = new URL(`${FRONTEND_URL}/contenidos`)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v.slice(0, 200))
  return new Response('', { status: 302, headers: { Location: u.toString() } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
  const appId = Deno.env.get('INSTAGRAM_APP_ID')
  const appSecret = Deno.env.get('INSTAGRAM_APP_SECRET')
  const redirectUri = `${SUPABASE_URL}/functions/v1/${FN}`
  if (!appId || !appSecret) {
    return req.method === 'POST'
      ? json(req, { error: 'Instagram no está configurado en el servidor' }, 500)
      : volver({ instagram_error: 'Instagram no está configurado en el servidor' })
  }
  const service = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  async function esDirector(userId: string): Promise<boolean> {
    const { data } = await service.from('profiles').select('rol, activo').eq('id', userId).maybeSingle()
    const p = data as { rol: string; activo: boolean } | null
    return !!p && p.activo && p.rol === 'DIRECTOR'
  }

  // ── START: el frontend pide la URL de autorización ──────────────────────────
  if (req.method === 'POST') {
    const authHeader = req.headers.get('Authorization') ?? ''
    if (!authHeader) return json(req, { error: 'No autorizado' }, 401)
    const anon = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: authHeader } } })
    const { data: { user } } = await anon.auth.getUser()
    if (!user) return json(req, { error: 'Sesión inválida' }, 401)
    if (!(await esDirector(user.id))) return json(req, { error: 'Solo un director puede conectar la cuenta de Instagram del estudio' }, 403)
    return json(req, { url: urlAutorizacion(appId, redirectUri, await firmarState(user.id, appSecret)) })
  }

  if (req.method !== 'GET') return new Response('Método no permitido', { status: 405 })

  // ── CALLBACK: Instagram vuelve con code + state ─────────────────────────────
  const url = new URL(req.url)
  const error = url.searchParams.get('error')
  if (error) {
    const motivo = url.searchParams.get('error_reason') === 'user_denied'
      ? 'Se canceló la conexión con Instagram'
      : (url.searchParams.get('error_description') ?? error)
    return volver({ instagram_error: motivo })
  }
  const code = url.searchParams.get('code')
  const userId = await leerState(url.searchParams.get('state'), appSecret)
  if (!code) return volver({ instagram_error: 'Instagram no devolvió el código de autorización' })
  if (!userId) return volver({ instagram_error: 'El pedido de conexión venció. Volvé a tocar «Conectar Instagram».' })

  try {
    if (!(await esDirector(userId))) return volver({ instagram_error: 'Solo un director puede conectar la cuenta de Instagram del estudio' })

    const corto = await canjearCode({ appId, appSecret, redirectUri, code })
    const largo = await tokenLargo(appSecret, corto.accessToken)
    const me = await leerMe(largo.accessToken)
    if (!me.user_id) throw new IgError('Instagram no devolvió el id de la cuenta profesional')

    const ahora = new Date()
    const { error: upErr } = await service.from('social_connections').upsert({
      user_id: userId,
      provider: 'instagram',
      account_id: String(me.user_id),
      account_name: me.username ?? null,
      access_token: largo.accessToken,
      refresh_token: null,
      expires_at: new Date(ahora.getTime() + largo.expiresIn * 1000).toISOString(),
      scope: corto.permisos ?? IG_SCOPES.join(','),
      updated_at: ahora.toISOString(), // también marca cuándo se emitió el token (para renovarlo)
    }, { onConflict: 'user_id,provider' })
    if (upErr) throw new Error(`No se pudo guardar la conexión: ${upErr.message}`)

    // Mensajes y comentarios: sin esto Meta no manda los avisos de esta cuenta al webhook.
    // Requiere el webhook configurado en el panel de Meta; si falla, la publicación funciona igual.
    try {
      await suscribirWebhooks(largo.accessToken)
    } catch (e) {
      console.error(`[${FN}] suscripción al webhook:`, e instanceof Error ? e.message : e)
    }

    console.log(`[${FN}] conectada @${me.username ?? me.user_id} por ${userId}`)
    return volver({ instagram: 'conectado' })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error desconocido'
    console.error(`[${FN}]`, msg)
    return volver({ instagram_error: msg })
  }
})
