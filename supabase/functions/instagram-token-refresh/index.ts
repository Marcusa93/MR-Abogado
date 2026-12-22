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
// Body { "conectar_facebook": true }: con el token de usuario del sistema que Marco cargó en FACEBOOK_SYSTEM_TOKEN, lee
// la página asignada y la deja conectada (social_connections provider 'facebook'); informa permisos y vencimiento.
// Body { "metricas": true }: junta las métricas de las publicaciones y los seguidores (cron redes-metricas,
// _shared/redes-metricas.ts).
// Body { "anuncios": "proponer" | "control" | "verificar" }: anuncios de Meta (_shared/anuncios.ts; crons
// anuncios-proponer y anuncios-control).
// Auth: header x-cron-secret == CRON_SECRET. Deploy con --no-verify-jwt (registrada en supabase/config.toml).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { IgError, leerCuenta, verificarAppMeta } from '../_shared/instagram.ts'
import { type Admin, avisar } from '../_shared/instagram-contenidos.ts'
import { AVISO_RECONECTAR_MENSAJE, AVISO_RECONECTAR_TITULO, completar } from '../_shared/instagram-textos.ts'
import { recolectarMetricas } from '../_shared/redes-metricas.ts'
import { canalYoutube, cuentaTiktok, paginasFacebook, perfilesUploadPost, subidasRecientes, uploadPostConfig } from '../_shared/redes-uploadpost.ts'
import { elegirPagina, fb, paginasAsignadas } from '../_shared/redes-facebook.ts'
import { controlAnuncios, proponerAnuncios, verificarAnuncios } from '../_shared/anuncios.ts'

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

// Página de Facebook con un token de usuario del sistema del portfolio (Configuración del negocio › Usuarios del
// sistema › Generar token). Es el camino sin App Review: crear una configuración de Facebook Login for Business pide
// acceso avanzado a public_profile, y eso pide verificar el negocio. Marco carga el token en FACEBOOK_SYSTEM_TOKEN;
// acá se lee la página asignada (/me/accounts) y se guarda su token, que tampoco vence.
const PERMISOS_PAGINA = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts']
const PERMISOS_METRICAS = ['read_insights']

async function conectarFacebookSistema(admin: Admin, sistema: string) {
  // Permisos y vencimiento del token (debug_token con el token de la app; no muestra el token).
  let permisos: string[] | null = null
  let vence: string | null = null
  let tipo: string | null = null
  const appId = Deno.env.get('META_APP_ID')?.trim() ?? ''
  const appSecret = Deno.env.get('META_APP_SECRET')?.trim() ?? ''
  if (appId && appSecret) {
    const d = await fb<{ data?: { type?: string; app_id?: string; is_valid?: boolean; expires_at?: number; scopes?: string[] } }>(
      'debug_token', `${appId}|${appSecret}`, 'la lectura del token', { query: { input_token: sistema } },
    )
    if (d.data?.is_valid === false) return { ok: false, error: 'Meta dice que el token no es válido (¿se copió entero?).' }
    if (d.data?.app_id && d.data.app_id !== appId) {
      return { ok: false, error: `El token es de otra app (${d.data.app_id}), no de MR Abogado Contenidos (${appId}).` }
    }
    permisos = d.data?.scopes ?? []
    tipo = d.data?.type ?? null
    vence = !d.data?.expires_at ? 'nunca' : new Date(d.data.expires_at * 1000).toISOString()
  }
  const faltan = permisos ? PERMISOS_PAGINA.filter((p) => !permisos!.includes(p)) : []
  const faltanMetricas = permisos ? PERMISOS_METRICAS.filter((p) => !permisos!.includes(p)) : []
  if (faltan.length) return { ok: false, error: `Al token le faltan permisos: ${faltan.join(', ')}.`, tipo, vence, permisos }

  const { data: ig } = await admin.from('social_connections').select('user_id, account_id')
    .eq('provider', 'instagram').order('updated_at', { ascending: false }).limit(1).maybeSingle()
  const conexionIg = ig as { user_id: string; account_id: string | null } | null
  if (!conexionIg) return { ok: false, error: 'Instagram no está conectado: la página se guarda a nombre del mismo dueño.' }

  const paginas = await paginasAsignadas(sistema)
  if (!paginas.length) {
    return { ok: false, error: 'El usuario del sistema no tiene páginas asignadas (Activos asignados › Páginas).', tipo, vence, permisos }
  }
  const p = elegirPagina(paginas, conexionIg.account_id)!
  const { error } = await admin.from('social_connections').upsert({
    user_id: conexionIg.user_id,
    provider: 'facebook',
    account_id: p.id,
    account_name: p.nombre,
    access_token: p.token,
    refresh_token: null,
    expires_at: null,
    scope: (permisos ?? PERMISOS_PAGINA).join(','),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,provider' })
  if (error) return { ok: false, error: `No se pudo guardar la página: ${error.message}` }
  return {
    ok: true,
    pagina: { id: p.id, nombre: p.nombre, vinculada_a_instagram: !!conexionIg.account_id && p.igId === conexionIg.account_id },
    otras_paginas: paginas.filter((x) => x.id !== p.id).map((x) => ({ id: x.id, nombre: x.nombre })),
    tipo, vence, permisos, faltan_para_metricas: faltanMetricas,
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (!secretoIgual(req.headers.get('x-cron-secret'), CRON_SECRET)) return json(req, { error: 'No autorizado' }, 401)

  const body = await req.json().catch(() => ({})) as {
    dry_run?: boolean; verificar_app?: boolean; metricas?: boolean; verificar_upload_post?: boolean; pagina_facebook?: string; subidas_upload_post?: boolean; conectar_facebook?: boolean
    anuncios?: 'proponer' | 'control' | 'verificar'
  }
  const enSeco = body?.dry_run === true

  if (body?.conectar_facebook === true) {
    const crudo = Deno.env.get('FACEBOOK_SYSTEM_TOKEN') ?? ''
    const sistema = crudo.trim()
    // Pistas sin mostrar el token: largo y si traía espacios o saltos de línea alrededor.
    const pistas = { largo_token: sistema.length, con_espacios: crudo !== sistema }
    if (!sistema) return json(req, { ok: false, error: 'Falta el secreto FACEBOOK_SYSTEM_TOKEN', ...pistas })
    const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    try {
      return json(req, { ...(await conectarFacebookSistema(admin, sistema)), ...pistas })
    } catch (e) {
      return json(req, { ok: false, error: e instanceof Error ? e.message : String(e), ...pistas })
    }
  }

  // Qué pasó con las últimas subidas a YouTube y qué quedó reprogramado en Upload-Post.
  if (body?.subidas_upload_post === true) {
    const up = uploadPostConfig()
    if (!up) return json(req, { ok: false, error: 'Faltan UPLOAD_POST_API_KEY o UPLOAD_POST_USER' })
    try {
      return json(req, { ok: true, ...(await subidasRecientes(up)) })
    } catch (e) {
      return json(req, { ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }

  if (body?.verificar_upload_post === true) {
    const clave = Deno.env.get('UPLOAD_POST_API_KEY') ?? ''
    // Pistas sin mostrar la clave: forma (las de Upload-Post son JWT de 3 partes que empiezan con "eyJ"), si quedó
    // pegada más de una vez y si trae caracteres que no van en un JWT.
    const limpia = clave.trim()
    const pistas = {
      largo_clave: limpia.length, espacios: clave !== limpia, partes: limpia ? limpia.split('.').length : 0,
      empieza_como_jwt: limpia.startsWith('eyJ'), pegada_mas_de_una_vez: limpia.length > 60 && limpia.indexOf(limpia.slice(0, 30), 1) !== -1,
      caracteres_raros: /[^A-Za-z0-9._-]/.test(limpia),
    }
    const up = uploadPostConfig()
    if (!up) return json(req, { ok: false, error: 'Faltan UPLOAD_POST_API_KEY o UPLOAD_POST_USER', ...pistas })
    try {
      const { canal } = await canalYoutube(up)
      // Todos los perfiles con sus redes: si YouTube quedó en otro perfil, se ve acá (solo nombres, nada secreto).
      const { plan, perfiles } = await perfilesUploadPost(up).catch(() => ({ plan: null, perfiles: [] }))
      const tiktok = await cuentaTiktok(up)
      // Facebook: solo se marca con la página elegida a mano ({ pagina_facebook: id }); la cuenta puede administrar varias.
      const paginas = await paginasFacebook(up).catch((e) => String(e instanceof Error ? e.message : e))
      const elegida = Array.isArray(paginas) ? paginas.find((p) => p.id === String(body.pagina_facebook ?? '')) : undefined
      if (body.pagina_facebook && !elegida) return json(req, { ok: false, error: 'Esa página no está entre las de la cuenta conectada', paginas_facebook: paginas })
      const conectadas = [['youtube', canal, up.user], ['tiktok', tiktok, up.user], ['facebook', elegida?.nombre, elegida?.id]]
        .filter((x): x is [string, string, string] => !!x[1] && !!x[2])
      if (conectadas.length) {
        const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
        const { data: dir } = await admin.from('profiles').select('id').eq('rol', 'DIRECTOR').eq('activo', true)
          .order('created_at', { ascending: true }).limit(1).maybeSingle()
        const { error } = await admin.from('social_connections').upsert(conectadas.map(([red, cuenta, id]) => ({
          user_id: (dir as { id: string } | null)?.id, provider: red, account_id: id, account_name: cuenta,
          access_token: 'upload-post', refresh_token: null, expires_at: null, scope: 'upload-post',
          updated_at: new Date().toISOString(),
        })), { onConflict: 'user_id,provider' })
        if (error) return json(req, { ok: false, error: `No se pudieron marcar las redes como conectadas: ${error.message}`, ...pistas })
      }
      return json(req, { ok: true, perfil: up.user, canal_youtube: canal, cuenta_tiktok: tiktok, paginas_facebook: paginas, plan, perfiles, ...pistas })
    } catch (e) {
      return json(req, { ok: false, error: e instanceof Error ? e.message : String(e), ...pistas })
    }
  }

  // Anuncios de Meta (_shared/anuncios.ts): cron semanal de propuestas, control diario y verificación de la cuenta.
  if (body?.anuncios) {
    const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })
    try {
      const r = body.anuncios === 'proponer' ? await proponerAnuncios(admin)
        : body.anuncios === 'control' ? await controlAnuncios(admin)
        : body.anuncios === 'verificar' ? await verificarAnuncios(admin)
        : { ok: false, error: 'anuncios: proponer, control o verificar' }
      console.log(`[${FN}] anuncios ${body.anuncios}:`, JSON.stringify(r).slice(0, 400))
      return json(req, r)
    } catch (e) {
      console.error(`[${FN}] anuncios:`, e instanceof Error ? e.message : e)
      return json(req, { ok: false, error: e instanceof Error ? e.message : String(e) }, 500)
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
