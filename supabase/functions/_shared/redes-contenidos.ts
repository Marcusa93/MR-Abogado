// Publicar en las otras redes lo que ya salió en Instagram (por ahora, la página de Facebook).
//
// instagram-programados lo corre después de publicar en Instagram: toma los contenidos publicados en Instagram en las
// últimas 48 horas (y después de conectar la red), que no tengan la red en contenidos.redes_omitidas ni una fila en
// contenido_redes, y los publica. Los videos que Facebook sigue procesando quedan 'procesando' y se cierran en la
// corrida siguiente. Un error queda en contenido_redes.error y avisa al equipo; no se reintenta solo
// (el botón «Reintentar» de la app vuelve a pedirlo con publicarUnoEnRed).
//
// Interruptor: REDES_PUBLICAR_ACTIVO. Si no es exactamente 'true', las otras redes no se publican solas (el botón sí).

import {
  type Admin, avisar, COLUMNAS_CONTENIDO, type ContenidoRow, equipoInstagram, resolverUrlStorage,
} from './instagram-contenidos.ts'
import { IgError } from './instagram.ts'
import { esVideoSinTerminar, publicarEnFacebook, type ResultadoFacebook, terminarVideo } from './redes-facebook.ts'

export type Red = 'facebook'
export const REDES: Red[] = ['facebook']
export const NOMBRE_RED: Record<Red, string> = { facebook: 'Facebook' }

const VENTANA_HORAS = 48
const MAX_POR_CORRIDA = 5
/** Un video que Facebook no termina en tantas corridas (de 15 min) pasa a error. */
const MAX_INTENTOS_VIDEO = 16

export interface ConexionRed {
  user_id: string
  account_id: string | null
  account_name: string | null
  access_token: string
  created_at: string
}

export async function conexionRed(admin: Admin, red: Red): Promise<ConexionRed | null> {
  const { data, error } = await admin.from('social_connections')
    .select('user_id, account_id, account_name, access_token, created_at')
    .eq('provider', red).not('account_id', 'is', null)
    .order('updated_at', { ascending: false }).limit(1)
  if (error) throw error
  return ((data ?? []) as ConexionRed[])[0] ?? null
}

export interface ResultadoRed {
  contenido_id: string
  red: Red
  estado: 'publicado' | 'procesando' | 'error' | 'ocupado'
  url?: string | null
  error?: string
}

function texto(e: unknown, red: Red): string {
  if (e instanceof IgError) return e.message
  console.error(`[redes] ${red}:`, e instanceof Error ? e.message : e)
  return `Error inesperado al publicar en ${NOMBRE_RED[red]}. Probá de nuevo en unos minutos.`
}

async function bajar(url: string): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new IgError(`No se pudo leer el video para subirlo (${res.status}).`)
  return new Uint8Array(await res.arrayBuffer())
}

async function guardar(admin: Admin, contenidoId: string, red: Red, cambios: Record<string, unknown>) {
  const { error } = await admin.from('contenido_redes')
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq('contenido_id', contenidoId).eq('red', red)
  if (error) console.error(`[redes] no se pudo guardar ${red} de ${contenidoId}:`, error.message)
}

async function guardarResultado(admin: Admin, c: { id: string; titulo?: string }, red: Red, r: ResultadoFacebook): Promise<ResultadoRed> {
  if (r.estado === 'publicado') {
    await guardar(admin, c.id, red, {
      estado: 'publicado', externo_id: r.externoId, url: r.url, error: null, proceso_id: null,
      publicado_at: new Date().toISOString(),
    })
    return { contenido_id: c.id, red, estado: 'publicado', url: r.url }
  }
  await guardar(admin, c.id, red, { estado: 'procesando', proceso_id: r.videoId, error: null })
  return { contenido_id: c.id, red, estado: 'procesando' }
}

async function guardarError(admin: Admin, c: { id: string; titulo: string }, red: Red, msg: string): Promise<ResultadoRed> {
  await guardar(admin, c.id, red, { estado: 'error', error: msg.slice(0, 1000), proceso_id: null })
  await avisar(admin, await equipoInstagram(admin), {
    titulo: `No salió en ${NOMBRE_RED[red]}: ${c.titulo}`.slice(0, 200),
    mensaje: `Salió en Instagram pero ${NOMBRE_RED[red]} lo rechazó: ${msg}`,
    prioridad: 'MEDIA',
    payload: { contenido_id: c.id, red },
  })
  return { contenido_id: c.id, red, estado: 'error', error: msg }
}

/** Publica un contenido en una red. La fila de contenido_redes ya tiene que estar tomada ('procesando'). */
async function publicarTomado(admin: Admin, supabaseUrl: string, c: ContenidoRow, red: Red, conn: ConexionRed): Promise<ResultadoRed> {
  try {
    const r = await publicarEnFacebook(conn.account_id!, conn.access_token, c, {
      resolverUrl: resolverUrlStorage(admin, supabaseUrl),
      bajar,
    })
    return await guardarResultado(admin, c, red, r)
  } catch (e) {
    return await guardarError(admin, c, red, texto(e, red))
  }
}

/** Toma la fila (contenido, red): true si la tomó esta corrida. Con `reintentar`, también una que quedó con error. */
async function tomar(admin: Admin, contenidoId: string, red: Red, reintentar: boolean): Promise<boolean> {
  const ahora = new Date().toISOString()
  const { data, error } = await admin.from('contenido_redes')
    .upsert({ contenido_id: contenidoId, red, estado: 'procesando', tomado_at: ahora }, { onConflict: 'contenido_id,red', ignoreDuplicates: true })
    .select('id')
  if (error) throw error
  if ((data ?? []).length) return true
  if (!reintentar) return false
  const { data: d2, error: e2 } = await admin.from('contenido_redes')
    .update({ estado: 'procesando', tomado_at: ahora, error: null, intentos: 0, updated_at: ahora })
    .eq('contenido_id', contenidoId).eq('red', red).in('estado', ['error', 'pendiente', 'omitido'])
    .select('id')
  if (e2) throw e2
  return (d2 ?? []).length > 0
}

/** Cierra los videos que Facebook estaba procesando. */
async function terminarPendientes(admin: Admin, red: Red, conn: ConexionRed, hasta: number): Promise<ResultadoRed[]> {
  const { data, error } = await admin.from('contenido_redes')
    .select('contenido_id, proceso_id, intentos, contenidos(titulo, cuerpo, hashtags, instagram_formato)')
    .eq('red', red).eq('estado', 'procesando').not('proceso_id', 'is', null).limit(10)
  if (error) throw error
  const out: ResultadoRed[] = []
  for (const f of (data ?? []) as unknown as {
    contenido_id: string; proceso_id: string; intentos: number
    contenidos: { titulo: string; cuerpo: string | null; hashtags: string | null; instagram_formato: string | null } | null
  }[]) {
    if (Date.now() > hasta) break
    const c = { id: f.contenido_id, titulo: f.contenidos?.titulo ?? 'Contenido' }
    const tipo = f.contenidos?.instagram_formato === 'historia' ? 'historia' : 'reel'
    const descripcion = tipo === 'reel' ? [f.contenidos?.cuerpo, f.contenidos?.hashtags].filter(Boolean).join('\n\n') : ''
    try {
      out.push(await guardarResultado(admin, c, red, await terminarVideo(conn.account_id!, conn.access_token, f.proceso_id, tipo, descripcion)))
    } catch (e) {
      if (esVideoSinTerminar(e) && f.intentos + 1 < MAX_INTENTOS_VIDEO) {
        await guardar(admin, c.id, red, { intentos: f.intentos + 1 })
        out.push({ contenido_id: c.id, red, estado: 'procesando' })
      } else {
        out.push(await guardarError(admin, c, red, texto(e, red)))
      }
    }
  }
  return out
}

/** Lo que corre instagram-programados: termina videos y publica lo nuevo de Instagram en las otras redes. */
export async function publicarOtrasRedes(admin: Admin, supabaseUrl: string, hasta: number): Promise<ResultadoRed[]> {
  const out: ResultadoRed[] = []
  for (const red of REDES) {
    const conn = await conexionRed(admin, red)
    if (!conn?.account_id) continue
    out.push(...await terminarPendientes(admin, red, conn, hasta))

    const desde = new Date(Math.max(new Date(conn.created_at).getTime(), Date.now() - VENTANA_HORAS * 3600_000)).toISOString()
    const { data, error } = await admin.from('contenidos')
      .select(`${COLUMNAS_CONTENIDO}, redes_omitidas`)
      .not('instagram_media_id', 'is', null)
      .gte('publicado_at', desde)
      .is('deleted_at', null)
      .order('publicado_at', { ascending: true })
      .limit(20)
    if (error) throw error
    const cands = ((data ?? []) as unknown as (ContenidoRow & { redes_omitidas: string[] | null })[])
      .filter((c) => !(c.redes_omitidas ?? []).includes(red))
    if (!cands.length) continue
    const { data: ya, error: yErr } = await admin.from('contenido_redes')
      .select('contenido_id').eq('red', red).in('contenido_id', cands.map((c) => c.id))
    if (yErr) throw yErr
    const hechos = new Set(((ya ?? []) as { contenido_id: string }[]).map((f) => f.contenido_id))
    let n = 0
    for (const c of cands) {
      if (hechos.has(c.id) || n >= MAX_POR_CORRIDA || Date.now() > hasta) continue
      if (!(await tomar(admin, c.id, red, false))) continue
      n++
      out.push(await publicarTomado(admin, supabaseUrl, c, red, conn))
    }
  }
  return out
}

/** El botón: publica (o reintenta) un contenido en una red ahora. */
export async function publicarUnoEnRed(admin: Admin, supabaseUrl: string, contenidoId: string, red: Red): Promise<ResultadoRed> {
  const conn = await conexionRed(admin, red)
  if (!conn?.account_id) {
    return { contenido_id: contenidoId, red, estado: 'error', error: `${NOMBRE_RED[red]} no está conectado. Conectalo desde Contenidos › Resultados.` }
  }
  const { data, error } = await admin.from('contenidos').select(COLUMNAS_CONTENIDO).eq('id', contenidoId).maybeSingle()
  if (error) throw error
  const c = data as unknown as ContenidoRow | null
  if (!c) return { contenido_id: contenidoId, red, estado: 'error', error: 'No encontré el contenido.' }
  if (!(await tomar(admin, c.id, red, true))) return { contenido_id: contenidoId, red, estado: 'ocupado' }
  return await publicarTomado(admin, supabaseUrl, c, red, conn)
}
