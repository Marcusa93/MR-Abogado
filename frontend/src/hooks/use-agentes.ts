import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useAuthStore } from '@/stores/auth-store'

// Bandeja de los agentes (function `agentes`, tabla agente_propuestas). Ver la migración 20261219192708_agentes_bandeja.

export type AgenteNombre = 'guardia' | 'tareas' | 'seguimiento' | 'cobranza' | 'informe' | 'recepcion'

export interface PropuestaAgente {
  id: string
  agente: AgenteNombre
  tipo: 'plazo' | 'cerrar_tarea' | 'reprogramar_tarea' | 'reasignar_tarea' | 'mensaje' | 'aviso'
  titulo: string
  detalle: string
  payload: { telefono?: string | null; texto?: string; tarea_id?: string; notif_id?: string; fecha?: string; canal?: string }
  expediente_id: string | null
  consulta_id: string | null
  cliente_id: string | null
  destinatario_id: string | null
  prioridad: number
  estado: string
  created_at: string
  resultado: string | null
}

export interface CorridaAgente { id: number; agente: string; inicio: string; fin: string | null; hecho: Record<string, unknown>; error: string | null }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => createClient() as any

export function usePropuestasAgentes() {
  const userId = useAuthStore((s) => s.user?.id)
  return useQuery({
    queryKey: ['agentes', 'propuestas', userId],
    enabled: !!userId,
    staleTime: 30_000,
    queryFn: async (): Promise<PropuestaAgente[]> => {
      const { data, error } = await db().from('agente_propuestas').select('*')
        .eq('estado', 'pendiente').order('prioridad').order('created_at', { ascending: false }).limit(200)
      if (error) throw error
      return (data ?? []) as PropuestaAgente[]
    },
  })
}

export function useCorridasAgentes() {
  return useQuery({
    queryKey: ['agentes', 'corridas'],
    staleTime: 60_000,
    queryFn: async (): Promise<CorridaAgente[]> => {
      const { data, error } = await db().from('agente_corridas').select('*').order('inicio', { ascending: false }).limit(12)
      if (error) return []
      return (data ?? []) as CorridaAgente[]
    },
  })
}

export function useResolverPropuesta() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, aprobar, texto }: { id: string; aprobar: boolean; texto?: string }) => {
      const { data, error } = await db().rpc('agente_resolver', { p_id: id, p_aprobar: aprobar, p_texto: texto ?? null })
      if (error) throw error
      return data as { ok: boolean; estado: string; resultado?: string }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agentes'] })
      qc.invalidateQueries({ queryKey: ['sidebar-badges'] })
      qc.invalidateQueries({ queryKey: ['tareas'] })
      qc.invalidateQueries({ queryKey: ['plazos-propuestos'] })
    },
  })
}

/** «Cómo va tu causa» para el cliente, armado por el agente de informes. */
export function useInformeCliente() {
  return useMutation({
    mutationFn: async (expedienteId: string) => {
      const { data, error } = await createClient().functions.invoke('agentes', { body: { action: 'informe', expediente_id: expedienteId } })
      if (error) throw error
      if (!data?.ok) throw new Error(data?.error ?? 'No se pudo armar el informe')
      return data as { texto: string; advertencias?: string[]; telefono: string | null; nombre: string }
    },
  })
}
