import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { FormatoPieza } from '@/hooks/use-contenidos'

// Propuestas de piezas de Instagram (tabla contenido_propuestas; reels-fabrica actions 'proponer' y
// 'hacer_propuesta'). Como en Editorial: el sistema propone y nada se fabrica hasta confirmar.

export type EstadoPropuesta = 'propuesta' | 'en_fabrica' | 'hecha' | 'descartada' | 'error'

export interface FondoPropuesta {
  /** 'estudio': banco propio (miniatura y url son links de Storage que firma ImagenFirmada). */
  proveedor: 'pixabay' | 'estudio'
  tipo: 'video' | 'foto'
  id: string
  url: string
  miniatura: string
  vista?: string
  pagina: string
  autor: string
  etiquetas: string
}

export interface PropuestaContenido {
  id: string
  lote: string
  origen: 'auto' | 'manual'
  formato: FormatoPieza
  titulo: string
  material: string
  por_que: string | null
  fuente: string | null
  con_voz: boolean
  publicar_el: string | null
  publicar_hora: string | null
  fondos: FondoPropuesta[]
  fondo: FondoPropuesta | null
  estado: EstadoPropuesta
  contenido_id: string | null
  error: string | null
  created_at: string
}

const KEY = ['contenido-propuestas']

async function fnErr(error: unknown): Promise<Error> {
  const ctx = (error as { context?: unknown })?.context
  if (ctx instanceof Response) {
    const b = await ctx.json().catch(() => null)
    if (b?.error) return new Error(b.error)
  }
  return error instanceof Error ? error : new Error('Error desconocido')
}

/** Propuestas pendientes, en la fábrica o con error (las hechas ya están en Contenidos). */
export function usePropuestasContenido() {
  const supabase = createClient()
  return useQuery<PropuestaContenido[]>({
    queryKey: KEY,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('contenido_propuestas')
        .select('id, lote, origen, formato, titulo, material, por_que, fuente, con_voz, publicar_el, publicar_hora, fondos, fondo, estado, contenido_id, error, created_at')
        .in('estado', ['propuesta', 'en_fabrica', 'error'])
        .order('publicar_el', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(30)
      if (error) throw error
      return (data ?? []) as PropuestaContenido[]
    },
    // Mientras alguna está en la fábrica, se vuelve a mirar sola.
    refetchInterval: (q) => ((q.state.data ?? []).some((p) => p.estado === 'en_fabrica') ? 20_000 : false),
  })
}

/** Corregir material, fecha, hora, voz o fondo, o descartar (solo mientras es propuesta). */
export function useActualizarPropuesta() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...cambios }: { id: string } & Partial<Pick<PropuestaContenido,
      'material' | 'publicar_el' | 'publicar_hora' | 'con_voz' | 'fondo' | 'estado'>>) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('contenido_propuestas')
        .update({ ...cambios, updated_at: new Date().toISOString() }).eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

/** Confirmar ("Hacer"): la fábrica arma la pieza con lo que quedó en la tarjeta. */
export function useHacerPropuesta() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: {
      propuesta_id: string; material?: string; publicar_el?: string | null; publicar_hora?: string | null
      con_voz?: boolean; fondo_id?: string | null
    }) => {
      const { data, error } = await supabase.functions.invoke('reels-fabrica', {
        body: { action: 'hacer_propuesta', ...p, fondo_id: p.fondo_id ?? undefined },
      })
      if (error) throw await fnErr(error)
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as { contenido: string; textos: { titulo: string } }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: ['contenidos'] })
    },
  })
}

/** "Pedir propuestas": un lote nuevo ahora (además de los de lunes y jueves). */
export function usePedirPropuestas() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke('reels-fabrica', { body: { action: 'proponer' } })
      if (error) throw await fnErr(error)
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as { propuestas: number }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
