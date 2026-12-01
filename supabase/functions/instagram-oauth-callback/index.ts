// Conexión de la cuenta de Instagram del estudio (Instagram API con inicio de sesión unificado: se entra con
// Instagram o con Facebook, sin página de Facebook).
//   POST (con Authorization de un DIRECTOR) → devuelve { url } del diálogo de Facebook Login for Business.
//   GET  ?code&state                       → callback: canjea el code por el token de usuario del sistema
//        (no vence: así está la configuración), lee la cuenta compartida (/me/assigned_instagram_accounts),
//        guarda la conexión en social_connections (provider 'instagram'), suscribe la cuenta al webhook
//        (messages, comments) y vuelve a /contenidos?instagram=conectado (o ?instagram_error=…).
//
// El state va firmado con META_APP_SECRET y vence en 15 minutos (no lleva el JWT).
// Endpoints y docs: _shared/instagram.ts.
//
// Deploy con --no-verify-jwt (registrada en supabase/config.toml): el GET del callback no trae JWT.
// Secrets: META_APP_ID y META_APP_SECRET (de la app de Meta, Configuración › Básica; no los de Instagram),
// INSTAGRAM_CONFIG_ID (config_id de "API setup with Unified login"), FRONTEND_URL (opcional).
// En el panel de Meta, la Redirect URL de la configuración es <SUPABASE_URL>/functions/v1/instagram-oauth-callback.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  canjearCode, cuentasAsignadas, firmarState, IgError, IG_SCOPES, leerState, suscribirWebhooks, urlAutorizacion,
} from '../_shared/instagram.ts'
import { elegirPagina, paginasAsignadas } from '../_shared/redes-facebook.ts'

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
  // trim: un espacio o un salto de línea pegado con la clave hace que Meta la rechace.
  const appId = Deno.env.get('META_APP_ID')?.trim()
  const appSecret = Deno.env.get('META_APP_SECRET')?.trim()
  const configId = Deno.env.get('INSTAGRAM_CONFIG_ID')?.trim()
  const redirectUri = `${SUPABASE_URL}/functions/v1/${FN}`
  if (!appId || !appSecret || !configId) {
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
    return json(req, { url: urlAutorizacion({ appId, configId, redirectUri, state: await firmarState(user.id, appSecret) }) })
  }

  if (req.method !== 'GET') return new Response('Método no permitido', { status: 405 })

  // ── CALLBACK: Meta vuelve con code + state ──────────────────────────────────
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

    const token = await canjearCode({ appId, appSecret, redirectUri, code })
    const cuentas = await cuentasAsignadas(token.accessToken)
    if (!cuentas.length) {
      throw new IgError('No se compartió ninguna cuenta de Instagram. Volvé a tocar «Conectar Instagram» y elegí la cuenta del estudio.')
    }
    // El estudio tiene una sola cuenta; si se compartieran varias, se usa la primera y queda en el log.
    const cuenta = cuentas[0]
    if (cuentas.length > 1) console.warn(`[${FN}] ${cuentas.length} cuentas compartidas; se usa @${cuenta.username ?? cuenta.id}`)

    const ahora = new Date()
    const { error: upErr } = await service.from('social_connections').upsert({
      user_id: userId,
      provider: 'instagram',
      account_id: cuenta.id,
      account_name: cuenta.username,
      access_token: token.accessToken,
      refresh_token: null,
      expires_at: token.expiresIn ? new Date(ahora.getTime() + token.expiresIn * 1000).toISOString() : null,
      scope: IG_SCOPES.join(','),
      updated_at: ahora.toISOString(),
    }, { onConflict: 'user_id,provider' })
    if (upErr) throw new Error(`No se pudo guardar la conexión: ${upErr.message}`)

    // Mensajes y comentarios: sin esto Meta no manda los avisos de esta cuenta al webhook.
    // Requiere el webhook configurado en el panel de Meta; si falla, la publicación funciona igual.
    try {
      await suscribirWebhooks(cuenta.id, token.accessToken)
    } catch (e) {
      console.error(`[${FN}] suscripción al webhook:`, e instanceof Error ? e.message : e)
    }

    // Página de Facebook: si la configuración trae permisos de páginas y se compartió una, queda conectada también.
    let pagina: string | null = null
    try {
      const p = elegirPagina(await paginasAsignadas(token.accessToken), cuenta.id)
      if (p) {
        const { error: fbErr } = await service.from('social_connections').upsert({
          user_id: userId,
          provider: 'facebook',
          account_id: p.id,
          account_name: p.nombre,
          access_token: p.token,
          refresh_token: null,
          expires_at: null,
          scope: 'pages_show_list,pages_read_engagement,pages_manage_posts,read_insights',
          updated_at: ahora.toISOString(),
        }, { onConflict: 'user_id,provider' })
        if (fbErr) console.error(`[${FN}] no se pudo guardar la página:`, fbErr.message)
        else pagina = p.nombre ?? p.id
      }
    } catch (e) {
      // Sin permisos de páginas (configuración vieja) o sin página compartida: Instagram queda conectado igual.
      console.log(`[${FN}] sin página de Facebook:`, e instanceof Error ? e.message : e)
    }

    console.log(`[${FN}] conectada @${cuenta.username ?? cuenta.id}${pagina ? ` y la página ${pagina}` : ''} por ${userId}`)
    return volver(pagina ? { instagram: 'conectado', facebook: 'conectado' } : { instagram: 'conectado' })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error desconocido'
    console.error(`[${FN}]`, msg)
    return volver({ instagram_error: msg })
  }
})
