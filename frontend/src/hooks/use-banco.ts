import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

// Banco del estudio (tabla banco_medios; reels-fabrica actions 'banco_subida' y 'banco_etiquetar'): videos y fotos
// propios que la fábrica usa de fondo antes que el stock.

export interface MedioBanco {
  id: string
  tipo: 'video' | 'foto' | 'musica'
  ruta: string
  miniatura: string | null
  nombre: string | null
  descripcion: string | null
  etiquetas: string[]
  apto: boolean
  motivo_no_apto: string | null
  estado: 'subiendo' | 'etiquetando' | 'listo' | 'error'
  error: string | null
  duracion: number | null
  usos: number
  created_at: string
}

const KEY = ['banco-medios']
/** Lo mismo que acepta la VPS para bajar un fondo. */
export const BANCO_MAX_MB = 300

/** Link de Storage del banco (lo firma ImagenFirmada). */
export function urlBanco(ruta: string): string {
  return `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/public/contenidos-media/${ruta}`
}

async function fnErr(error: unknown): Promise<Error> {
  const ctx = (error as { context?: unknown })?.context
  if (ctx instanceof Response) {
    const b = await ctx.json().catch(() => null)
    if (b?.error) return new Error(b.error)
  }
  return error instanceof Error ? error : new Error('Error desconocido')
}

export function useBancoMedios() {
  const supabase = createClient()
  return useQuery<MedioBanco[]>({
    queryKey: KEY,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('banco_medios')
        .select('id, tipo, ruta, miniatura, nombre, descripcion, etiquetas, apto, motivo_no_apto, estado, error, duracion, usos, created_at')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(1000)
      if (error) throw error
      return (data ?? []) as MedioBanco[]
    },
    refetchInterval: (q) => ((q.state.data ?? []).some((m) => m.estado === 'subiendo' || m.estado === 'etiquetando') ? 5_000 : false),
  })
}

/** Etiquetar (o reintentar): la VPS saca la miniatura y la IA lo describe. */
async function etiquetar(supabase: ReturnType<typeof createClient>, id: string) {
  const { data, error } = await supabase.functions.invoke('reels-fabrica', { body: { action: 'banco_etiquetar', id } })
  if (error) throw await fnErr(error)
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
  return data as { apto: boolean; motivo: string | null }
}

/** Sube uno o varios archivos: registra, sube a Storage y manda a etiquetar. Devuelve cuántos quedaron. */
export function useSubirBanco() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ archivos, onAvance }: { archivos: File[]; onAvance?: (hechos: number, total: number) => void }) => {
      let hechos = 0
      const errores: string[] = []
      for (const archivo of archivos) {
        try {
          if (archivo.size > BANCO_MAX_MB * 1024 * 1024) throw new Error(`pesa más de ${BANCO_MAX_MB} MB`)
          const ext = (archivo.name.split('.').pop() ?? '').toLowerCase()
          const { data, error } = await supabase.functions.invoke('reels-fabrica', {
            body: { action: 'banco_subida', nombre: archivo.name.replace(/\.[^.]+$/, ''), ext },
          })
          if (error) throw await fnErr(error)
          const r = data as { id?: string; path?: string; token?: string; error?: string }
          if (r.error || !r.id || !r.path || !r.token) throw new Error(r.error ?? 'no se pudo preparar la subida')
          const up = await supabase.storage.from('contenidos-media').uploadToSignedUrl(r.path, r.token, archivo, {
            contentType: archivo.type || undefined,
          })
          if (up.error) throw new Error(up.error.message)
          qc.invalidateQueries({ queryKey: KEY })
          await etiquetar(supabase, r.id)
          hechos++
        } catch (e) {
          errores.push(`${archivo.name}: ${e instanceof Error ? e.message : 'error'}`)
        }
        onAvance?.(hechos + errores.length, archivos.length)
      }
      return { hechos, errores }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useReetiquetarMedio() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => etiquetar(supabase, id),
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

/** Marcar apto / no apto, o dar de baja. */
export function useActualizarMedio() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...cambios }: { id: string; apto?: boolean; deleted_at?: string; etiquetas?: string[] }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('banco_medios')
        .update({ ...cambios, ...(cambios.apto === true ? { motivo_no_apto: null } : {}), updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
