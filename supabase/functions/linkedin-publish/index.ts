// LinkedIn: publicar en el perfil personal y el LinkedIn diario de Marco.
//
//   POST { cuerpo, hashtags?, imagen_url?, contenido_id? }   (JWT del usuario) publica ya como el usuario, con el
//        token guardado en social_connections (provider=linkedin). Es el botón de la app.
//   POST { action: 'semana', max? } (x-cron-secret) cron del sábado: arma los posts de la semana que viene, de a uno
//                                   por corrida (max hasta 3), y al final manda «Aprobar los N».
//   POST { action: 'preparar' }     (x-cron-secret) el post de hoy (el cron diario se apagó el 01/12/2026): arma el post del día y se lo
//        manda a Marco por Telegram para aprobar (_shared/linkedin-diario.ts).
//   POST { action: 'programados' }  (x-cron-secret) cron cada 5 min de 9:00 a 13:55 AR: publica lo aprobado.
//   POST { app: 'reescribir', red, cuerpo, instrucciones, hashtags?, contenido_id? } (JWT) Editar con IA desde la app:
//        devuelve { cuerpo, hashtags } sin guardar (LinkedIn con la voz de Marco; el resto, con las reglas del copy).
//   POST { action: 'probar' }       (x-cron-secret) prueba qué versiones de la API acepta LinkedIn, sin publicar.
//
// Deploy con --no-verify-jwt (lo llama el cron sin JWT; el JWT del botón se valida a mano).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { aLittleText, hashtagsDeTexto, type Pilar } from '../_shared/linkedin-core.ts'
import { LI_VERSION, LinkedinError, probarVersion, publicarPost, subirImagen } from '../_shared/linkedin-api.ts'
import { checkLlmGuard, logLlmCall } from '../_shared/llm-guard.ts'
import { aprobarDesdeApp, conexionLinkedin, reescribirConIA, imagenesDePost, urlParaBajar, muestraLinkedin, prepararDelDia, prepararSemana, publicarProgramados } from '../_shared/linkedin-diario.ts'

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405)

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
  const service = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const body = await req.json().catch(() => ({})) as {
    action?: string; cuerpo?: string; hashtags?: string; imagen_url?: string; contenido_id?: string
  }

  try {
    // ── Cron (x-cron-secret) ──────────────────────────────────────────────
    if (body.action) {
      if (!secretoIgual(req.headers.get('x-cron-secret'), Deno.env.get('CRON_SECRET') ?? '')) {
        return json(req, { error: 'No autorizado' }, 401)
      }
      if (body.action === 'preparar') return json(req, await prepararDelDia(service))
      if (body.action === 'semana') return json(req, await prepararSemana(service, Math.min(3, Math.max(1, Number((body as { max?: number }).max ?? 1)))))
      if (body.action === 'muestra') return json(req, await muestraLinkedin(service, ((body as { pilar?: string }).pilar ?? 'ia') as Pilar))
      if (body.action === 'programados') return json(req, await publicarProgramados(service))
      if (body.action === 'probar') {
        const conn = await conexionLinkedin(service)
        if (!conn?.account_id) return json(req, { error: 'LinkedIn no está conectado' }, 400)
        const versiones = [LI_VERSION, '202611', '202609', '202606', '202601', '202412']
        const out = []
        for (const v of [...new Set(versiones)]) out.push(await probarVersion(conn.access_token, conn.account_id, v))
        return json(req, { actual: LI_VERSION, vence: conn.expires_at, versiones: out })
      }
      return json(req, { error: 'Acción desconocida' }, 400)
    }

    // ── Botón de la app (JWT del usuario) ─────────────────────────────────
    const anon = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: { user }, error: authErr } = await anon.auth.getUser()
    if (authErr || !user) return json(req, { error: 'No autorizado' }, 401)

    // Editar con IA (Contenidos, cualquier red): devuelve el texto nuevo para revisarlo; no guarda nada.
    if ((body as { app?: string }).app === 'reescribir') {
      const b = body as { cuerpo?: string; instrucciones?: string; red?: string; hashtags?: string; contenido_id?: string }
      const actual = (b.cuerpo ?? '').trim()
      const instrucciones = (b.instrucciones ?? '').trim()
      if (actual.length < 10) return json(req, { error: 'Escribí o generá primero el texto' }, 400)
      if (instrucciones.length < 3) return json(req, { error: 'Contale a la IA qué cambiar' }, 400)
      const inputBytes = new TextEncoder().encode(actual + instrucciones).length
      const guard = await checkLlmGuard(service, user.id, 'linkedin-publish', inputBytes)
      if (!guard.ok) return json(req, { error: guard.error }, guard.status)
      let material: string | null = null
      if (b.red === 'linkedin' && b.contenido_id) {
        const { data: lp } = await service.from('linkedin_posts').select('material').eq('contenido_id', b.contenido_id).maybeSingle()
        material = (lp as { material?: string } | null)?.material ?? null
      }
      const r = await reescribirConIA(String(b.red ?? 'instagram'), actual, instrucciones, b.hashtags ?? null, material)
      logLlmCall(service, user.id, 'linkedin-publish', inputBytes)
      return json(req, { ok: true, ...r })
    }

    // Aprobar un borrador desde Contenidos › Para revisar (solo quien tiene LinkedIn conectado: Marco).
    if ((body as { app?: string }).app === 'aprobar') {
      const { data: suya } = await service.from('social_connections').select('user_id').eq('provider', 'linkedin').eq('user_id', user.id).maybeSingle()
      if (!suya) return json(req, { error: 'Solo Marco aprueba sus posts de LinkedIn' }, 403)
      const r = await aprobarDesdeApp(service, String(body.contenido_id ?? ''))
      return json(req, r, r.ok ? 200 : 400)
    }

    const cuerpo = (body.cuerpo ?? '').trim()
    if (!cuerpo) return json(req, { error: 'No hay texto para publicar' }, 400)

    const { data: conn } = await service
      .from('social_connections')
      .select('access_token, account_id, expires_at')
      .eq('user_id', user.id)
      .eq('provider', 'linkedin')
      .maybeSingle()
    const c = conn as { access_token: string; account_id: string | null; expires_at: string | null } | null
    if (!c) return json(req, { error: 'Conectá tu cuenta de LinkedIn primero.' }, 400)
    if (!c.account_id) return json(req, { error: 'Falta el id de tu cuenta de LinkedIn. Reconectá.' }, 400)
    if (c.expires_at && new Date(c.expires_at).getTime() < Date.now()) {
      return json(req, { error: 'Tu conexión con LinkedIn venció. Reconectá tu cuenta.' }, 401)
    }

    const urns: string[] = []
    for (const u of imagenesDePost({ imagen_url: body.imagen_url, imagenes: (body as { imagenes?: string[] }).imagenes })) {
      urns.push(await subirImagen(c.access_token, c.account_id, await urlParaBajar(service, u)))
    }
    const r = await publicarPost(c.access_token, c.account_id, aLittleText(cuerpo, hashtagsDeTexto(body.hashtags, 30)), urns)

    if (body.contenido_id) {
      await service.from('contenidos').update({
        estado: 'publicado',
        publicado_at: new Date().toISOString(),
        publicado_url: r.url,
        updated_at: new Date().toISOString(),
      }).eq('id', body.contenido_id)
    }

    return json(req, { ok: true, post_id: r.postId, url: r.url })
  } catch (err) {
    console.error('[linkedin-publish]', err)
    const status = err instanceof LinkedinError ? (err.status === 401 ? 401 : 502) : 500
    return json(req, { error: err instanceof Error ? err.message : 'Error interno' }, status)
  }
})
