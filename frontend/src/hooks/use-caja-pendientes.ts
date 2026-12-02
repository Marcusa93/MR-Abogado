// Movimientos por validar de cada expediente (caja_pendientes): los cargan sus abogados (cobros, pagos, gastos,
// recordatorios) y Marco los valida en Caja general (RPC caja_validar_pendiente / caja_rechazar_pendiente), que los
// convierte en ingresos o gastos reales.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { MonedaCaja } from './use-caja'

export type TipoPendiente = 'ingreso' | 'gasto'
export type EstadoPendiente = 'pendiente' | 'validado' | 'rechazado'

export interface CajaPendiente {
  id: string
  expediente_id: string
  tipo: TipoPendiente
  monto: number | null
  moneda: MonedaCaja
  fecha: string
  categoria: string | null
  descripcion: string
  recuperable: boolean
  estado: EstadoPendiente
  motivo_rechazo: string | null
  creado_por: string
  validado_at: string | null
  created_at: string
  expediente?: { id: string; caratula: string | null; numero: string | null } | null
  autor?: { nombre: string | null; apellido: string | null } | null
}

const SELECT = 'id, expediente_id, tipo, monto, moneda, fecha, categoria, descripcion, recuperable, estado, motivo_rechazo, creado_por, validado_at, created_at, autor:profiles!caja_pendientes_creado_por_fkey(nombre, apellido)'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => createClient() as any

/** ¿Ve la contabilidad de este expediente? (caja del estudio, dirección o sus abogados) */
export function usePuedeVerCajaExpediente(expedienteId: string | undefined) {
  return useQuery<boolean>({
    queryKey: ['caja-expediente-acceso', expedienteId],
    enabled: Boolean(expedienteId),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await db().rpc('puede_ver_caja_expediente', { p_expediente_id: expedienteId })
      if (error) return false
      return Boolean(data)
    },
  })
}

export function usePendientesExpediente(expedienteId: string | undefined, enabled = true) {
  return useQuery<CajaPendiente[]>({
    queryKey: ['caja-pendientes', 'expediente', expedienteId],
    enabled: Boolean(expedienteId) && enabled,
    queryFn: async () => {
      const { data, error } = await db().from('caja_pendientes').select(SELECT)
        .eq('expediente_id', expedienteId).is('deleted_at', null)
        .order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return (data ?? []) as CajaPendiente[]
    },
  })
}

/** Caja general: lo que espera validación (y lo resuelto en los últimos 30 días). */
export function usePendientesGeneral(enabled = true) {
  return useQuery<CajaPendiente[]>({
    queryKey: ['caja-pendientes', 'general'],
    enabled,
    queryFn: async () => {
      const desde = new Date(Date.now() - 30 * 86_400_000).toISOString()
      const { data, error } = await db().from('caja_pendientes')
        .select(`${SELECT}, expediente:expedientes(id, caratula, numero)`)
        .is('deleted_at', null)
        .or(`estado.eq.pendiente,validado_at.gte.${desde}`)
        .order('fecha', { ascending: true }).limit(300)
      if (error) throw error
      return (data ?? []) as CajaPendiente[]
    },
  })
}

function invalidar(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['caja-pendientes'] })
  qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
  qc.invalidateQueries({ queryKey: ['caja'] })
  qc.invalidateQueries({ queryKey: ['gastos'] })
  qc.invalidateQueries({ queryKey: ['ingresos'] })
}

export interface NuevoPendiente {
  expediente_id: string
  tipo: TipoPendiente
  monto: number | null
  moneda: MonedaCaja
  fecha: string
  categoria: string | null
  descripcion: string
  recuperable: boolean
}

export function useCrearPendiente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: NuevoPendiente) => {
      const { data: { user } } = await createClient().auth.getUser()
      const { error } = await db().from('caja_pendientes').insert({ ...p, creado_por: user?.id })
      if (error) throw error
    },
    onSuccess: () => invalidar(qc),
  })
}

/** Dar de baja un pendiente propio (o Marco cualquiera) mientras no se validó. */
export function useBajaPendiente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db().from('caja_pendientes').update({ deleted_at: new Date().toISOString() }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidar(qc),
  })
}

export function useValidarPendiente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { id: string; monto?: number | null; fecha?: string; categoria?: string | null; descripcion?: string }) => {
      const { error } = await db().rpc('caja_validar_pendiente', {
        p_id: v.id, p_monto: v.monto ?? null, p_fecha: v.fecha ?? null, p_categoria: v.categoria ?? null,
        p_descripcion: v.descripcion ?? null,
      })
      if (error) throw new Error(error.message)
    },
    onSuccess: () => invalidar(qc),
  })
}

export function useRechazarPendiente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: { id: string; motivo?: string }) => {
      const { error } = await db().rpc('caja_rechazar_pendiente', { p_id: v.id, p_motivo: v.motivo ?? null })
      if (error) throw new Error(error.message)
    },
    onSuccess: () => invalidar(qc),
  })
}
