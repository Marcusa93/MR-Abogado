// Edge function: instagram-programados
//
// Invocada por pg_cron cada 15 minutos (job instagram-programados). Publica en Instagram los
// contenidos de categoría 'instagram' en estado 'aprobado' cuya fecha y hora (de Argentina;
// sin hora, 10:00) ya llegaron, que no se publicaron, tienen imagen o video y no tienen un
// error pendiente. Solo toma fechas de hasta DIAS_ATRAS días atrás: un contenido viejo que
// quedó aprobado no sale de golpe al prender el cron.
//
// Antes termina los videos que Instagram estaba procesando (de una corrida anterior o del botón).
//
// Usa la conexión de quien creó el contenido o, si no tiene, la de un director. Si falla, guarda
// contenidos.instagram_error y avisa una sola vez a quien lo tiene asignado y a quien lo creó:
// mientras el error esté cargado no se reintenta; guardar el contenido desde la app lo limpia.
//
// Después publica en las otras redes conectadas (la página de Facebook) lo que ya salió en Instagram
// (_shared/redes-contenidos.ts), con su propio interruptor: REDES_PUBLICAR_ACTIVO ('true' o la lista de redes).
//
// En la corrida de las 18:00 AR avisa por Telegram si mañana no hay nada del feed programado (ritmo de una pieza
// por día, _shared/ritmo-contenidos.ts), con las piezas listas para programar con un clic.
//
// Interruptor: INSTAGRAM_PROGRAMADOS_ACTIVO. Si no es exactamente 'true', corre en seco: registra
// qué publicaría, sin publicar ni marcar nada. Body opcional { "dry_run": true } fuerza la corrida en seco.
// Body { "publicar_en_red": { "contenido_id", "red" } }: publica (o reintenta) una sola pieza en esa red ahora.
// Body { "recuperar_reel": { "media_id", "titulo" } }: trae un reel subido a mano a Instagram (_shared/recuperar-reel.ts).
//
// Auth: header x-cron-secret == CRON_SECRET. Deploy con --no-verify-jwt (registrada en supabase/config.toml).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { secretoIgual } from '../_shared/secreto.ts'
import { ahoraEnArgentina, sumarDias, tocaPublicar } from '../_shared/instagram.ts'
import {
  type Admin, avisar, COLUMNAS_CONTENIDO, conexionPara, type ContenidoRow, continuarContenido, publicarContenido,
  type Resultado, resolverUrlStorage,
} from '../_shared/instagram-contenidos.ts'
import { publicarOtrasRedes, publicarUnoEnRed, type Red, REDES, type ResultadoRed } from '../_shared/redes-contenidos.ts'
import { recuperarReel } from '../_shared/recuperar-reel.ts'
import { avisoDiaVacio } from '../_shared/ritmo-contenidos.ts'
import { ordenarPortadas } from '../_shared/portadas.ts'
import { publicarFacebookDiario } from '../_shared/facebook-diario.ts'
import { avisoGrilla } from '../_shared/grilla-feed.ts'
import { avisoEsteticaManana } from '../_shared/estetica.ts'
import { AVISO_ERROR_PROGRAMADO_MENSAJE, AVISO_ERROR_PROGRAMADO_TITULO, completar } from '../_shared/instagram-textos.ts'
import { avisar as avisarMarco } from '../_shared/avisos.ts'

const FN = 'instagram-programados'
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''

const DIAS_ATRAS = 2
const MAX_POR_CORRIDA = 5
/** Espera por video dentro de la corrida; si no alcanza, lo termina la corrida siguiente. */
const ESPERA_VIDEO_MS = 20_000
/** Tiempo total de la corrida (el límite de la edge function es 150 s). */
const PRESUPUESTO_MS = 100_000

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

async function avisarError(admin: Admin, c: ContenidoRow, error: string) {
  // A Marco por el bot de contenidos y push, con el formato único (ERROR · Formato · #A1B2).
  await avisarMarco({
    tipo: 'error', formato: c.instagram_formato, id: c.id, titulo: c.titulo,
    estado: 'No se pudo publicar en Instagram.', lineas: [error.slice(0, 300)],
  }, { admin, sinCosto: true }).catch(() => null)
  await avisar(admin, [c.asignado_a, c.created_by], {
    titulo: completar(AVISO_ERROR_PROGRAMADO_TITULO, { titulo: c.titulo }),
    mensaje: completar(AVISO_ERROR_PROGRAMADO_MENSAJE, { error }),
    prioridad: 'ALTA',
    payload: { contenido_id: c.id },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (!secretoIgual(req.headers.get('x-cron-secret'), CRON_SECRET)) return json(req, { error: 'No autorizado' }, 401)

  const body = await req.json().catch(() => ({})) as { dry_run?: boolean; grilla?: 'dia' | 'semana'; sin_enviar?: boolean; publicar_en_red?: { contenido_id?: string; red?: string }; recuperar_reel?: { media_id?: string; titulo?: string } }
  const activo = Deno.env.get('INSTAGRAM_PROGRAMADOS_ACTIVO') === 'true'
  const enSeco = !activo || body?.dry_run === true
  const motivoSeco = !activo ? 'INSTAGRAM_PROGRAMADOS_ACTIVO no es true' : 'dry_run'
  const inicio = Date.now()
  const ahora = new Date()
  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } })

  // Una pieza en una red, ahora (lo mismo que el botón de la app, sin sesión): para lo que quedó afuera de la ventana.
  if (body?.publicar_en_red) {
    const { contenido_id, red } = body.publicar_en_red
    if (!contenido_id || !(REDES as string[]).includes(red ?? '')) return json(req, { error: 'Falta contenido_id o la red' }, 400)
    if (enSeco) return json(req, { ok: true, en_seco: motivoSeco })
    try {
      const { data } = await admin.from('contenidos').select('instagram_media_id, deleted_at').eq('id', contenido_id).maybeSingle()
      const c = data as { instagram_media_id: string | null; deleted_at: string | null } | null
      if (!c?.instagram_media_id || c.deleted_at) return json(req, { error: 'Primero tiene que haber salido en Instagram' }, 409)
      return json(req, { ok: true, ...(await publicarUnoEnRed(admin, SUPABASE_URL, contenido_id, red as Red)) })
    } catch (e) {
      console.error(`[${FN}] publicar_en_red:`, e instanceof Error ? e.message : e)
      return json(req, { error: 'Error interno' }, 500)
    }
  }

  // Un reel subido a mano a Instagram pasa a ser pieza del sistema (no publica nada).
  if (body?.recuperar_reel) {
    const { media_id, titulo } = body.recuperar_reel
    if (!/^\d+$/.test(media_id ?? '') || !titulo?.trim()) return json(req, { error: 'Falta media_id o titulo' }, 400)
    try {
      const conn = await conexionPara(admin, [])
      if (!conn) return json(req, { error: 'Instagram no está conectado' }, 409)
      return json(req, { ok: true, ...(await recuperarReel(admin, SUPABASE_URL, conn, conn.user_id, { media_id: media_id!, titulo: titulo.trim() })) })
    } catch (e) {
      const m = e instanceof Error ? e.message : JSON.stringify(e)
      console.error(`[${FN}] recuperar_reel:`, m)
      return json(req, { error: m }, 500)
    }
  }

  // Control de la grilla a mano (no publica nada).
  if (body?.grilla === 'dia' || body?.grilla === 'semana') {
    try {
      return json(req, { ok: true, grilla: await avisoGrilla(admin, ahora, { modo: body.grilla, sinEnviar: body.sin_enviar === true, avisar: avisarMarco }) })
    } catch (e) {
      console.error(`[${FN}] grilla:`, e instanceof Error ? e.message : e)
      return json(req, { error: 'Error interno' }, 500)
    }
  }

  try {
    // 1. Videos en proceso
    const { data: pend, error: pErr } = await admin.from('contenidos')
      .select(COLUMNAS_CONTENIDO)
      .not('instagram_container_id', 'is', null)
      .is('instagram_media_id', null)
      .is('deleted_at', null)
      .limit(20)
    if (pErr) throw pErr
    const enProceso = (pend ?? []) as unknown as ContenidoRow[]

    // Las portadas de lo programado, alternadas (antes de publicar: la que sale contrasta con la última).
    if (!enSeco) await ordenarPortadas(admin).catch((e) => console.error(`[${FN}] portadas:`, e instanceof Error ? e.message : e))

    // 2. Programados que ya tocan
    const hoy = ahoraEnArgentina(ahora).fecha
    const { data: cand, error: cErr } = await admin.from('contenidos')
      .select(COLUMNAS_CONTENIDO)
      .eq('categoria', 'instagram')
      .eq('estado', 'aprobado')
      .is('deleted_at', null)
      .is('publicado_at', null)
      .is('instagram_media_id', null)
      .is('instagram_container_id', null)
      .is('instagram_error', null)
      .gte('publicar_el', sumarDias(hoy, -DIAS_ATRAS))
      .lte('publicar_el', hoy)
      .or('imagen_url.not.is.null,video_url.not.is.null')
      .order('publicar_el', { ascending: true })
      .order('publicar_hora', { ascending: true, nullsFirst: false })
      .limit(50)
    if (cErr) throw cErr
    const listos = ((cand ?? []) as unknown as ContenidoRow[])
      .filter((c) => tocaPublicar(c.publicar_el, c.publicar_hora, ahora))
      .slice(0, MAX_POR_CORRIDA)

    if (enSeco) {
      console.log(`[${FN}] en seco (${motivoSeco}): publicaría [${listos.map((c) => c.id).join(', ')}]; videos en proceso [${enProceso.map((c) => c.id).join(', ')}]`)
      return json(req, {
        ok: true, dry_run: true, motivo: motivoSeco,
        para_publicar: listos.map((c) => ({ id: c.id, titulo: c.titulo, publicar_el: c.publicar_el, publicar_hora: c.publicar_hora })),
        en_proceso: enProceso.map((c) => c.id),
      })
    }

    const resultados: { id: string; estado: Resultado['estado']; error?: string }[] = []
    const registrar = async (c: ContenidoRow, r: Resultado) => {
      resultados.push({ id: c.id, estado: r.estado, ...(r.estado === 'error' ? { error: r.error } : {}) })
      if (r.estado === 'error') await avisarError(admin, c, r.error)
    }

    for (const c of enProceso) {
      if (Date.now() - inicio > PRESUPUESTO_MS) break
      await registrar(c, await continuarContenido(admin, c, await conexionPara(admin, [c.created_by])))
    }
    for (const c of listos) {
      if (Date.now() - inicio > PRESUPUESTO_MS) break
      const conn = await conexionPara(admin, [c.created_by])
      await registrar(c, await publicarContenido(admin, SUPABASE_URL, c, conn, ESPERA_VIDEO_MS))
    }

    // 3. Otras redes: lo que ya salió en Instagram (incluido lo publicado con el botón).
    let otrasRedes: ResultadoRed[] = []
    if (Date.now() - inicio < PRESUPUESTO_MS) {
      try {
        otrasRedes = await publicarOtrasRedes(admin, SUPABASE_URL, inicio + PRESUPUESTO_MS)
      } catch (e) {
        console.error(`[${FN}] otras redes:`, e instanceof Error ? e.message : e)
      }
    }

    // La publicación propia de Facebook de hoy (_shared/facebook-diario.ts).
    if (Date.now() - inicio < PRESUPUESTO_MS) {
      try {
        otrasRedes.push(...await publicarFacebookDiario(admin, SUPABASE_URL))
      } catch (e) {
        console.error(`[${FN}] Facebook diario:`, e instanceof Error ? e.message : e)
      }
    }

    // 4. Aviso de día vacío (solo en la corrida de las 18:00 AR): si mañana no hay nada del feed programado, le ofrece
    // a Marco las piezas listas para programar con un clic (_shared/ritmo-contenidos.ts).
    let diaVacio: unknown = null
    try {
      diaVacio = await avisoDiaVacio(admin, ahora)
    } catch (e) {
      console.error(`[${FN}] día vacío:`, e instanceof Error ? e.message : e)
    }

    // 5. Control de la grilla (18:00 AR): lo que corre la grilla hoy o mañana; los domingos, la semana que viene
    // (_shared/grilla-feed.ts).
    let grilla: unknown = null
    try {
      grilla = await avisoGrilla(admin, ahora, { avisar: avisarMarco })
    } catch (e) {
      console.error(`[${FN}] grilla:`, e instanceof Error ? e.message : e)
    }

    // 6. Control estético de mañana (18:00 AR): lo que no pasaría el control, a Marco, para corregirlo a tiempo.
    let estetica: unknown = null
    if (Date.now() - inicio < PRESUPUESTO_MS) {
      try {
        estetica = await avisoEsteticaManana(admin, ahora, resolverUrlStorage(admin, SUPABASE_URL), avisarMarco, COLUMNAS_CONTENIDO,
          (d) => {
            const { fecha, hora } = ahoraEnArgentina(d)
            return hora >= '18:00' && hora < '18:15' ? { manana: sumarDias(fecha, 1) } : null
          })
      } catch (e) {
        console.error(`[${FN}] estética:`, e instanceof Error ? e.message : e)
      }
    }

    const cuenta = (e: string) => resultados.filter((r) => r.estado === e).length
    console.log(`[${FN}] ${cuenta('publicado')} publicados, ${cuenta('en_proceso')} en proceso, ${cuenta('error')} con error, ${cuenta('ocupado')} ocupados; otras redes: ${otrasRedes.length}`)
    return json(req, { ok: true, resultados, otras_redes: otrasRedes, dia_vacio: diaVacio, grilla, estetica })
  } catch (e) {
    console.error(`[${FN}] error:`, e instanceof Error ? e.message : e)
    return json(req, { error: 'Error interno' }, 500)
  }
})
