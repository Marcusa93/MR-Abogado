import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

// Redes del estudio fuera del editor de cada contenido: qué está conectado, dónde salió cada contenido
// (contenido_redes) y los números de cada publicación (vista redes_resultados) y de seguidores (redes_seguidores).
// Las tablas son nuevas y todavía no están en database.types.ts: se leen con `from as any`.

export type RedSocial = 'instagram' | 'facebook' | 'linkedin' | 'tiktok' | 'youtube'

export interface EstadoRed {
  provider: RedSocial
  account_name: string | null
  expires_at: string | null
  vencida: boolean
}

export function useRedesEstado() {
  const supabase = createClient()
  return useQuery({
    queryKey: ['redes-estado'],
    staleTime: 60_000,
    queryFn: async (): Promise<Partial<Record<RedSocial, EstadoRed>>> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('redes_conexiones_estado')
      if (error) throw error
      const out: Partial<Record<RedSocial, EstadoRed>> = {}
      for (const r of (data ?? []) as Omit<EstadoRed, 'vencida'>[]) {
        out[r.provider] = { ...r, vencida: !!r.expires_at && new Date(r.expires_at).getTime() < Date.now() }
      }
      return out
    },
  })
}

export interface Resultado {
  red: RedSocial
  externo_id: string
  contenido_id: string | null
  tipo: string | null
  url: string | null
  texto: string | null
  miniatura: string | null
  /** Portada propia de la pieza (contenidos.imagen_url), para lo que no trae miniatura. */
  portada?: string | null
  publicado_at: string | null
  fecha: string | null
  vistas: number | null
  alcance: number | null
  me_gusta: number | null
  comentarios: number | null
  compartidos: number | null
  guardados: number | null
  interacciones: number | null
  contenido_titulo: string | null
  contenido_notas: string | null
}

export function useResultados(dias: number) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['redes-resultados', dias],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Resultado[]> => {
      const desde = new Date(Date.now() - dias * 86400_000).toISOString()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('redes_resultados')
        .select('*').gte('publicado_at', desde).order('publicado_at', { ascending: false }).limit(500)
      if (error) throw error
      const filas = (data ?? []) as Resultado[]
      // Sin miniatura guardada (YouTube): la portada propia de la pieza del estudio.
      const ids = [...new Set(filas.filter((f) => !f.miniatura && f.contenido_id).map((f) => f.contenido_id as string))]
      if (ids.length) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: cs } = await (supabase.from as any)('contenidos').select('id, imagen_url').in('id', ids)
        const portada = new Map(((cs ?? []) as { id: string; imagen_url: string | null }[]).map((c) => [c.id, c.imagen_url]))
        for (const f of filas) if (!f.miniatura && f.contenido_id) f.portada = portada.get(f.contenido_id) ?? null
      }
      return filas
    },
  })
}

/** Consultas del período por «cómo nos conoció» (consultas.origen; null = sin dato). Lo que deja ver la RLS. */
export interface EmbudoOrigen {
  origen: string | null
  consultas: number
  con_turno: number
  clientes: number
  pagaron: number
  cobrado_ars: number
}

/**
 * Embudo de las consultas por cómo nos conocieron (RPC `embudo_consultas`): consultas, con turno, clientes y cuántas
 * pagaron. Sin acceso a caja, «pagaron» y el monto dan 0 (RLS de ingresos).
 */
export function useEmbudoConsultas(dias: number) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['consultas', 'embudo', dias],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<EmbudoOrigen[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('embudo_consultas', { p_dias: dias })
      if (error) throw error
      return ((data ?? []) as EmbudoOrigen[]).map((r) => ({ ...r, cobrado_ars: Number(r.cobrado_ars) || 0 }))
    },
  })
}

export interface Seguidores {
  red: RedSocial
  fecha: string
  seguidores: number | null
}

export function useSeguidores(dias: number) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['redes-seguidores', dias],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Seguidores[]> => {
      const desde = new Date(Date.now() - dias * 86400_000).toISOString().slice(0, 10)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('redes_seguidores')
        .select('red, fecha, seguidores').gte('fecha', desde).order('fecha', { ascending: true })
      if (error) throw error
      return (data ?? []) as Seguidores[]
    },
  })
}

export interface PublicacionEnRed {
  red: 'facebook' | 'tiktok' | 'youtube'
  estado: 'pendiente' | 'procesando' | 'publicado' | 'error' | 'omitido'
  url: string | null
  error: string | null
  publicado_at: string | null
}

export function useContenidoRedes(contenidoId: string | null | undefined) {
  const supabase = createClient()
  return useQuery({
    queryKey: ['contenido-redes', contenidoId],
    enabled: !!contenidoId,
    staleTime: 30_000,
    queryFn: async (): Promise<PublicacionEnRed[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('contenido_redes')
        .select('red, estado, url, error, publicado_at').eq('contenido_id', contenidoId)
      if (error) throw error
      return (data ?? []) as PublicacionEnRed[]
    },
  })
}

/** Publica (o reintenta) ahora un contenido ya publicado en Instagram en otra red. */
export function usePublicarEnRed() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ contenidoId, red }: { contenidoId: string; red: PublicacionEnRed['red'] }) => {
      const { data, error } = await supabase.functions.invoke('instagram-publish', { body: { contenido_id: contenidoId, red } })
      if (error) {
        const ctx = (error as { context?: Response }).context
        const b = ctx instanceof Response ? await ctx.json().catch(() => null) : null
        throw new Error(b?.error || error.message || 'No se pudo publicar')
      }
      return data as { estado: 'publicado' | 'procesando' | 'pendiente' | 'omitido'; url?: string | null }
    },
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: ['contenido-redes', v.contenidoId] })
    },
  })
}

/** Estado en Facebook, TikTok y YouTube de varias piezas a la vez (los cuadritos por red de las listas). */
export function useRedesDePiezas(ids: string[]) {
  const supabase = createClient()
  const clave = [...ids].sort().join(',')
  return useQuery({
    queryKey: ['contenido-redes', 'lote', clave],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Record<string, PublicacionEnRed[]>> => {
      const mapa: Record<string, PublicacionEnRed[]> = {}
      for (let i = 0; i < ids.length; i += 150) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (supabase.from as any)('contenido_redes')
          .select('contenido_id, red, estado, url, error, publicado_at').in('contenido_id', ids.slice(i, i + 150))
        if (error) throw error
        for (const f of (data ?? []) as (PublicacionEnRed & { contenido_id: string })[]) (mapa[f.contenido_id] ??= []).push(f)
      }
      return mapa
    },
  })
}
