// Publicación de un contenido en Instagram con registro en la base: lo usan
// instagram-publish (botón) e instagram-programados (cron).
//
// Estados de un contenido (columnas instagram_* de contenidos):
//   libre        instagram_media_id, instagram_container_id e instagram_publicando_at en null
//   publicando   instagram_publicando_at = inicio del intento (marca para no publicar dos veces;
//                se considera abandonada después de MARCA_VENCIDA_MIN)
//   video en     instagram_container_id cargado: Instagram está procesando el video; el botón
//   proceso      o el cron lo terminan con continuarContenido
//   publicado    instagram_media_id + estado 'publicado' + publicado_url (permalink)
//   error        instagram_error cargado (el cron no reintenta hasta que se guarde el contenido)
//
// Los links de Storage (bucket privado) se firman por 6 horas para que Instagram los descargue.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  coautoresDe, CONTENEDOR_MAX_MIN, errorDeContenedor, estadoContenedor, IgError, publicarContenedor, publicarEnInstagram,
  type ResultadoInstagram,
} from './instagram.ts'
import { avisar as avisarMarco } from './avisos.ts'
import { controlEstetico } from './estetica.ts'
import { textoFreno } from './estetica-core.ts'
import { ERROR_CONEXION_VENCIDA, ERROR_SIN_CONEXION } from './instagram-textos.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Admin = SupabaseClient<any, any, any>

const MARCA_VENCIDA_MIN = 10
/** Cada cuánto se vuelve a mirar un video que Instagram está procesando. */
const INTERVALO_VIDEO_MS = 10_000
const FIRMA_SEGUNDOS = 6 * 3600

export const COLUMNAS_CONTENIDO =
  'id, titulo, categoria, estado, cuerpo, hashtags, imagen_url, video_url, publicar_el, publicar_hora, ' +
  'publicado_at, created_by, asignado_a, instagram_media_id, instagram_error, instagram_container_id, instagram_publicando_at, ' +
  'instagram_formato, imagenes, reel_trabajo_id'

export interface ContenidoRow {
  id: string
  titulo: string
  categoria: string
  estado: string
  cuerpo: string | null
  hashtags: string | null
  imagen_url: string | null
  video_url: string | null
  publicar_el: string | null
  publicar_hora: string | null
  publicado_at: string | null
  created_by: string
  asignado_a: string | null
  instagram_media_id: string | null
  instagram_error: string | null
  instagram_container_id: string | null
  instagram_publicando_at: string | null
  instagram_formato: string | null
  /** Placas del carrusel, en orden (instagram_formato 'carrusel'). */
  imagenes: string[] | null
  reel_trabajo_id: string | null
}

export interface ConexionInstagram {
  user_id: string
  access_token: string
  account_id: string | null
  account_name: string | null
  expires_at: string | null
}

export type Resultado =
  | { estado: 'publicado'; mediaId: string; permalink: string | null }
  | { estado: 'en_proceso'; containerId: string }
  | { estado: 'ocupado' }
  | { estado: 'error'; error: string }

/** Conexión de alguno de estos usuarios (en orden) o, si no hay, la de un director activo. */
export async function conexionPara(admin: Admin, preferidos: (string | null | undefined)[]): Promise<ConexionInstagram | null> {
  const { data, error } = await admin.from('social_connections')
    .select('user_id, access_token, account_id, account_name, expires_at, updated_at')
    .eq('provider', 'instagram')
    .order('updated_at', { ascending: false })
  if (error) throw error
  const conns = (data ?? []) as (ConexionInstagram & { updated_at: string })[]
  for (const id of preferidos) {
    const c = id ? conns.find((x) => x.user_id === id) : undefined
    if (c) return c
  }
  if (!conns.length) return null
  const { data: dirs, error: dErr } = await admin.from('profiles')
    .select('id').eq('rol', 'DIRECTOR').eq('activo', true)
    .in('id', conns.map((c) => c.user_id))
  if (dErr) throw dErr
  const ids = new Set(((dirs ?? []) as { id: string }[]).map((d) => d.id))
  return conns.find((c) => ids.has(c.user_id)) ?? null
}

/** Si el link es de nuestro Storage, devuelve uno firmado; si no, el mismo. */
export function resolverUrlStorage(admin: Admin, supabaseUrl: string) {
  return async (url: string): Promise<string> => {
    const base = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/`
    if (!url.startsWith(base)) return url
    const m = url.slice(base.length).split('?')[0].match(/^(?:public|sign|authenticated)\/([^/]+)\/(.+)$/)
    if (!m) return url
    const [, bucket, path] = m
    const { data, error } = await admin.storage.from(bucket).createSignedUrl(decodeURIComponent(path), FIRMA_SEGUNDOS)
    if (error || !data?.signedUrl) throw new IgError(`No se pudo preparar el archivo para Instagram: ${error?.message ?? 'sin link'}`)
    return data.signedUrl
  }
}

function mensaje(e: unknown): string {
  if (e instanceof IgError) return e.message
  console.error('[instagram] error inesperado:', e instanceof Error ? e.message : e)
  return 'Error inesperado al publicar en Instagram. Probá de nuevo en unos minutos.'
}

export async function guardarError(admin: Admin, id: string, error: string) {
  const { error: e } = await admin.from('contenidos').update({
    instagram_error: error.slice(0, 1000),
    instagram_container_id: null,
    instagram_publicando_at: null,
  }).eq('id', id)
  if (e) console.error(`[instagram] no se pudo guardar el error de ${id}:`, e.message)
}

async function guardarResultado(admin: Admin, id: string, r: ResultadoInstagram) {
  const cambios = r.estado === 'publicado'
    ? {
      estado: 'publicado',
      publicado_at: new Date().toISOString(),
      publicado_url: r.permalink,
      instagram_media_id: r.mediaId,
      instagram_error: null,
      instagram_container_id: null,
      instagram_publicando_at: null,
    }
    : { instagram_container_id: r.containerId, instagram_error: null }
  const { error } = await admin.from('contenidos').update(cambios).eq('id', id)
  if (error) {
    // Ya está en Instagram (o en proceso): que quede en el log para cargarlo a mano.
    console.error(`[instagram] ${id} quedó ${r.estado} pero no se pudo guardar:`, error.message, JSON.stringify(r))
  }
}

/** Instagram no siempre avisa la invitación de coautor: se le manda a Marco el link para aceptarla. Nunca corta la publicación. */
async function avisarColaboracion(admin: Admin, c: ContenidoRow, r: ResultadoInstagram) {
  if (r.estado !== 'publicado') return
  const coautores = coautoresDe(c, Deno.env.get('IG_COAUTORES'))
  if (!coautores.length) return
  try {
    await avisarMarco({
      tipo: 'publicada', formato: 'reel', id: c.id, titulo: c.titulo, estado: 'Publicado en Instagram',
      lineas: [`Para que salga también en ${coautores.map((u) => `@${u}`).join(' y ')}, abrí el reel desde esa cuenta y aceptá la invitación.`, r.permalink ?? ''],
    }, { admin, sinCosto: true })
  } catch (e) {
    console.error('[instagram] aviso de colaboración:', e instanceof Error ? e.message : e)
  }
}

/** Marca "publicando". false si ya se publicó, hay un video en proceso u otro intento en curso. */
async function tomar(admin: Admin, id: string): Promise<boolean> {
  const vencida = new Date(Date.now() - MARCA_VENCIDA_MIN * 60_000).toISOString()
  const { data, error } = await admin.from('contenidos')
    .update({ instagram_publicando_at: new Date().toISOString(), instagram_error: null })
    .eq('id', id)
    .is('instagram_media_id', null)
    .is('instagram_container_id', null)
    .or(`instagram_publicando_at.is.null,instagram_publicando_at.lt.${vencida}`)
    .select('id')
  if (error) throw error
  return (data ?? []).length > 0
}

function validarConexion(conn: ConexionInstagram | null): string | null {
  if (!conn || !conn.account_id) return ERROR_SIN_CONEXION
  if (conn.expires_at && new Date(conn.expires_at).getTime() < Date.now()) return ERROR_CONEXION_VENCIDA
  return null
}

/** Publica ahora. Si es un video que Instagram sigue procesando, queda 'en_proceso'. */
export async function publicarContenido(
  admin: Admin, supabaseUrl: string, c: ContenidoRow, conn: ConexionInstagram | null, esperarMs: number,
): Promise<Resultado> {
  if (c.instagram_container_id) return continuarContenido(admin, c, conn, esperarMs)
  const errConn = validarConexion(conn)
  if (errConn) {
    await guardarError(admin, c.id, errConn)
    return { estado: 'error', error: errConn }
  }
  // Control estético (estetica.ts): sin la portada del estudio, con la oferta vieja o con algo grave en la imagen de
  // la grilla, no sale. El motivo queda en instagram_error y le llega a Marco.
  const estetica = await controlEstetico(admin, c, resolverUrlStorage(admin, supabaseUrl))
  if (!estetica.ok) {
    const msg = textoFreno(estetica.problemas)
    await guardarError(admin, c.id, msg)
    return { estado: 'error', error: msg }
  }
  if (!(await tomar(admin, c.id))) return { estado: 'ocupado' }
  try {
    const r = await publicarEnInstagram(c, conn!.access_token, conn!.account_id!, {
      resolverUrl: resolverUrlStorage(admin, supabaseUrl),
      esperarMs,
      coautores: coautoresDe(c, Deno.env.get('IG_COAUTORES')),
    })
    await guardarResultado(admin, c.id, r)
    await avisarColaboracion(admin, c, r)
    return r
  } catch (e) {
    const msg = mensaje(e)
    await guardarError(admin, c.id, msg)
    return { estado: 'error', error: msg }
  }
}

/**
 * Revisa un video en proceso y lo publica si Instagram ya lo tiene listo. Con esperarMs (el botón) vuelve a
 * mirar cada 10 s hasta ese tiempo; el cron lo llama sin espera y lo retoma en la corrida siguiente.
 */
export async function continuarContenido(
  admin: Admin, c: ContenidoRow, conn: ConexionInstagram | null, esperarMs = 0,
): Promise<Resultado> {
  const containerId = c.instagram_container_id
  if (!containerId) return { estado: 'error', error: 'No hay un video en proceso.' }
  const errConn = validarConexion(conn)
  if (errConn) {
    await guardarError(admin, c.id, errConn)
    return { estado: 'error', error: errConn }
  }
  const igId = conn!.account_id!
  const token = conn!.access_token
  try {
    const hasta = Date.now() + esperarMs
    let st = await estadoContenedor(containerId, token)
    while ((st.status_code === 'IN_PROGRESS' || !st.status_code) && Date.now() + INTERVALO_VIDEO_MS <= hasta) {
      await new Promise((r) => setTimeout(r, INTERVALO_VIDEO_MS))
      st = await estadoContenedor(containerId, token)
    }
    if (st.status_code === 'IN_PROGRESS' || !st.status_code) {
      const inicio = c.instagram_publicando_at ? new Date(c.instagram_publicando_at).getTime() : Date.now()
      if (Date.now() - inicio > CONTENEDOR_MAX_MIN * 60_000) {
        const msg = `Instagram no terminó de procesar el video en ${CONTENEDOR_MAX_MIN} minutos. Revisá el formato (MP4 o MOV, H.264, hasta 15 minutos) y volvé a publicarlo.`
        await guardarError(admin, c.id, msg)
        return { estado: 'error', error: msg }
      }
      return { estado: 'en_proceso', containerId }
    }
    if (st.status_code !== 'FINISHED') throw errorDeContenedor(st)

    // Se suelta el contenedor antes de publicarlo: si el botón y el cron llegan juntos, publica uno solo.
    const { data, error } = await admin.from('contenidos')
      .update({ instagram_container_id: null })
      .eq('id', c.id).eq('instagram_container_id', containerId)
      .select('id')
    if (error) throw error
    if (!(data ?? []).length) return { estado: 'ocupado' }
    const r = await publicarContenedor(igId, token, containerId)
    await guardarResultado(admin, c.id, r)
    await avisarColaboracion(admin, c, r)
    return r
  } catch (e) {
    const msg = mensaje(e)
    await guardarError(admin, c.id, msg)
    return { estado: 'error', error: msg }
  }
}

// ── Avisos al equipo ────────────────────────────────────────────────────────

export interface Aviso {
  titulo: string
  mensaje: string
  tipo?: 'SISTEMA' | 'SEGUIMIENTO_PENDIENTE'
  prioridad?: 'BAJA' | 'MEDIA' | 'ALTA' | 'URGENTE'
  payload?: Record<string, unknown>
}

/** Crea una alerta por destinatario; el trigger alertas_dispatch_notification manda push/mail. */
export async function avisar(admin: Admin, destinatarios: (string | null | undefined)[], a: Aviso) {
  const ids = [...new Set(destinatarios.filter((x): x is string => !!x))]
  if (!ids.length) return
  const { error } = await admin.from('alertas').insert(ids.map((id) => ({
    tipo: a.tipo ?? 'SISTEMA',
    titulo: a.titulo.slice(0, 200),
    mensaje: a.mensaje,
    destinatario_id: id,
    prioridad: a.prioridad ?? 'MEDIA',
    payload: { origen: 'instagram', ...(a.payload ?? {}) },
  })))
  if (error) console.error('[instagram] alerta:', error.message)
}

/** Dirección y secretaría activas. */
export async function equipoInstagram(admin: Admin): Promise<string[]> {
  const { data, error } = await admin.from('profiles').select('id').in('rol', ['DIRECTOR', 'SECRETARIA']).eq('activo', true)
  if (error) { console.error('[instagram] perfiles:', error.message); return [] }
  return ((data ?? []) as { id: string }[]).map((p) => p.id)
}
