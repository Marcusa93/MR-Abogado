// Publica ahora en Instagram un contenido (botón "Publicar en Instagram" de Contenidos).
// POST con el JWT del usuario. Body: { contenido_id }.
// Con { contenido_id, red: 'facebook' }: lo publica (o lo reintenta) ahora en esa red; tiene que haber salido en
// Instagram (_shared/redes-contenidos.ts).
//
// Pueden DIRECTOR y SECRETARIA. Usa la conexión de Instagram de quien publica o, si no
// tiene, la de un director (la cuenta del estudio la conecta un director).
//
// Respuestas:
//   { ok, estado: 'publicado', url, media_id }  → contenido en 'publicado' con publicado_at,
//                                                 publicado_url (permalink) e instagram_media_id
//   { ok, estado: 'en_proceso', mensaje }       → video que Instagram sigue procesando
//   { error } (4xx/5xx)                          → también queda en contenidos.instagram_error
//
// Con { anuncio: { accion, id?, presupuesto_diario?, dias?, cantidad? } }: anuncios de Meta (_shared/anuncios.ts).
//   proponer, verificar y descartar: dirección. aprobar, pausar y reanudar gastan plata: solo quien administra la
//   caja (Marco, can_admin_caja).
//
// Secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  COLUMNAS_CONTENIDO, conexionPara, type ContenidoRow, publicarContenido,
} from '../_shared/instagram-contenidos.ts'
import { publicarUnoEnRed, type Red, REDES } from '../_shared/redes-contenidos.ts'
import {
  aprobarAnuncio, descartarAnuncio, pausarAnuncio, proponerAnuncios, reanudarAnuncio, verificarAnuncios,
} from '../_shared/anuncios.ts'

const FN = 'instagram-publish'
const ROLES = ['DIRECTOR', 'SECRETARIA']
/** Espera al procesamiento de un video antes de responder 'en_proceso'. */
const ESPERA_VIDEO_MS = 50_000

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405)

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
    const anon = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    })
    const { data: { user }, error: authErr } = await anon.auth.getUser()
    if (authErr || !user) return json(req, { error: 'No autorizado' }, 401)

    const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const { data: perfil } = await admin.from('profiles').select('rol, activo').eq('id', user.id).maybeSingle()
    const p = perfil as { rol: string; activo: boolean } | null
    if (!p?.activo || !ROLES.includes(p.rol)) {
      return json(req, { error: 'Solo dirección o secretaría pueden publicar en Instagram' }, 403)
    }

    const cuerpo = await req.json().catch(() => ({})) as {
      contenido_id?: string; red?: string
      anuncio?: { accion?: string; id?: string; presupuesto_diario?: number; dias?: number; cantidad?: number }
    }
    if (cuerpo.anuncio) {
      const { accion, id } = cuerpo.anuncio
      if (p.rol !== 'DIRECTOR') return json(req, { error: 'Los anuncios los maneja dirección' }, 403)
      if (['aprobar', 'pausar', 'reanudar'].includes(accion ?? '')) {
        const { data: caja } = await admin.from('profiles').select('caja_admin, tiene_acceso_caja').eq('id', user.id).maybeSingle()
        const c = caja as { caja_admin?: boolean; tiene_acceso_caja?: boolean } | null
        if (!c?.caja_admin || !c?.tiene_acceso_caja) return json(req, { error: 'Aprobar o mover anuncios es solo de Marco' }, 403)
      }
      if (accion === 'proponer') return json(req, await proponerAnuncios(admin, { manual: true, cantidad: cuerpo.anuncio.cantidad }))
      if (accion === 'verificar') return json(req, await verificarAnuncios(admin))
      if (!id) return json(req, { error: 'Falta el id del anuncio' }, 400)
      const r = accion === 'aprobar' ? await aprobarAnuncio(admin, id, { usuario: user.id, presupuesto_diario: cuerpo.anuncio.presupuesto_diario, dias: cuerpo.anuncio.dias })
        : accion === 'descartar' ? await descartarAnuncio(admin, id)
        : accion === 'pausar' ? await pausarAnuncio(admin, id)
        : accion === 'reanudar' ? await reanudarAnuncio(admin, id)
        : null
      if (!r) return json(req, { error: 'Acción desconocida' }, 400)
      console.log(`[${FN}] anuncio ${accion} ${id} por ${user.id}: ${r.ok ? 'ok' : r.error}`)
      return json(req, r, r.ok ? 200 : 422)
    }
    const { contenido_id, red } = cuerpo
    if (!contenido_id) return json(req, { error: 'Falta contenido_id' }, 400)
    if (red !== undefined) {
      if (!(REDES as string[]).includes(red)) return json(req, { error: 'Red desconocida' }, 400)
      const r = await publicarUnoEnRed(admin, SUPABASE_URL, contenido_id, red as Red)
      if (r.estado === 'error') return json(req, { error: r.error }, 502)
      if (r.estado === 'ocupado') return json(req, { error: 'Ya se está publicando en esa red. Esperá un momento.' }, 409)
      return json(req, { ok: true, ...r })
    }

    const { data, error } = await admin.from('contenidos')
      .select(COLUMNAS_CONTENIDO).eq('id', contenido_id).is('deleted_at', null).maybeSingle()
    if (error) throw error
    const c = data as unknown as ContenidoRow | null
    if (!c) return json(req, { error: 'Contenido no encontrado' }, 404)
    if (c.categoria !== 'instagram') return json(req, { error: 'Este contenido no es de Instagram' }, 400)
    if (c.instagram_media_id) return json(req, { error: 'Este contenido ya está publicado en Instagram' }, 409)

    const conn = await conexionPara(admin, [user.id])
    const r = await publicarContenido(admin, SUPABASE_URL, c, conn, ESPERA_VIDEO_MS)
    console.log(`[${FN}] ${c.id} por ${user.id}: ${r.estado}`)

    switch (r.estado) {
      case 'publicado':
        return json(req, { ok: true, estado: 'publicado', url: r.permalink, media_id: r.mediaId })
      case 'en_proceso': {
        const cronActivo = Deno.env.get('INSTAGRAM_PROGRAMADOS_ACTIVO') === 'true'
        return json(req, {
          ok: true,
          estado: 'en_proceso',
          mensaje: cronActivo
            ? 'Instagram está procesando el video. Se publica solo en los próximos 15 minutos.'
            : 'Instagram está procesando el video. Volvé a tocar «Publicar en Instagram» en unos minutos para terminar.',
        })
      }
      case 'ocupado':
        return json(req, { error: 'Este contenido ya se está publicando. Esperá un momento y actualizá.' }, 409)
      case 'error':
        return json(req, { error: r.error }, 502)
    }
  } catch (err) {
    console.error(`[${FN}]`, err instanceof Error ? err.message : err)
    return json(req, { error: 'Error interno' }, 500)
  }
})
