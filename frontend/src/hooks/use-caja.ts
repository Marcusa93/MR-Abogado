import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type MonedaCaja = 'ARS' | 'USD'

export const GASTO_CATEGORIAS = [
  { value: 'timbrado', label: 'Timbrado', grupo: 'Causas' },
  { value: 'tasas_bonos', label: 'Tasas, bonos y aportes', grupo: 'Causas' },
  { value: 'oficios', label: 'Oficios', grupo: 'Causas' },
  { value: 'pericia', label: 'Pericia', grupo: 'Causas' },
  { value: 'cedulas', label: 'Cédulas / Notificaciones', grupo: 'Causas' },
  { value: 'cartas_documento', label: 'Cartas documento', grupo: 'Causas' },
  { value: 'viaticos', label: 'Movilidad y envíos', grupo: 'Causas' },
  { value: 'fotocopias', label: 'Fotocopias', grupo: 'Causas' },
  { value: 'estacionamiento', label: 'Estacionamiento', grupo: 'Causas' },
  { value: 'alquiler', label: 'Alquiler y expensas', grupo: 'Estudio' },
  { value: 'servicios', label: 'Servicios (luz, internet)', grupo: 'Estudio' },
  { value: 'impuestos', label: 'Impuestos', grupo: 'Estudio' },
  { value: 'software', label: 'Software', grupo: 'Estudio' },
  { value: 'libreria_insumos', label: 'Librería e insumos', grupo: 'Estudio' },
  { value: 'cafeteria_limpieza', label: 'Cafetería y limpieza', grupo: 'Estudio' },
  { value: 'mantenimiento', label: 'Mantenimiento y reparaciones', grupo: 'Estudio' },
  { value: 'equipamiento', label: 'Equipamiento (muebles, computadoras)', grupo: 'Estudio' },
  { value: 'comidas_eventos', label: 'Comidas y eventos', grupo: 'Estudio' },
  { value: 'libros_bibliografia', label: 'Libros / Bibliografía', grupo: 'Estudio' },
  { value: 'sueldos', label: 'Sueldos del personal', grupo: 'Personas' },
  { value: 'pagos_abogados', label: 'Pagos a abogados del estudio', grupo: 'Personas' },
  { value: 'honorarios_externos', label: 'Honorarios externos', grupo: 'Personas' },
  { value: 'otro', label: 'Otro', grupo: 'Otro' },
] as const

/** Categorías en las que se pide a quién se le pagó. */
export const CATEGORIAS_CON_BENEFICIARIO = new Set(['sueldos', 'pagos_abogados', 'honorarios_externos'])

export const INGRESO_TIPOS = [
  { value: 'abono_mensual', label: 'Abono mensual' },
  { value: 'honorario_expediente', label: 'Honorario de expediente' },
  { value: 'anticipo', label: 'Anticipo' },
  { value: 'consulta', label: 'Consulta' },
  { value: 'pacto_quota_litis', label: 'Pacto de cuota litis' },
  { value: 'otro', label: 'Otro' },
] as const

export interface Gasto {
  id: string
  fecha: string
  monto: number
  moneda: MonedaCaja
  categoria: string
  expediente_id: string | null
  gasto_fijo_id: string | null
  descripcion: string | null
  comprobante_path: string | null
  recuperable: boolean
  recuperado_at: string | null
  beneficiario_id: string | null
  cargado_por: string
  created_at: string
}

export interface GastoFijo {
  id: string
  descripcion: string
  monto: number
  moneda: MonedaCaja
  categoria: string
  fecha_inicio: string
  fecha_fin: string | null
  activo: boolean
  notas: string | null
  beneficiario_id: string | null
  /** Si se comparte (ej. con BruCa): total de la factura; monto = la parte del estudio. */
  monto_total: number | null
  porcentaje_estudio: number
  compartido_con: string | null
  /** Socio que lo paga de su bolsillo: al registrarlo se le anota un aporte. */
  pagado_por: string | null
  /** Se registra solo cada mes, el día de fecha_inicio. */
  automatico: boolean
  created_by: string
  created_at: string
}

export interface GastoFijoPendiente {
  gasto_fijo_id: string
  descripcion: string
  monto: number
  moneda: MonedaCaja
  categoria: string
  notas: string | null
  beneficiario_id: string | null
  monto_total: number | null
  porcentaje_estudio: number
  compartido_con: string | null
  pagado_por: string | null
  automatico: boolean
  fecha_inicio: string
  estado: 'registrado' | 'pendiente'
  /** Suma de lo registrado este mes para este gasto fijo (null si está pendiente). */
  monto_registrado: number | null
}

/** Un gasto fijo cuenta para el mes si está activo y su vigencia lo incluye. */
export function gastoFijoVigente(g: Pick<GastoFijo, 'activo' | 'fecha_inicio' | 'fecha_fin'>, year: number, month: number) {
  const inicio = `${year}-${String(month).padStart(2, '0')}-01`
  const fin = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
  return g.activo && g.fecha_inicio < fin && (!g.fecha_fin || g.fecha_fin >= inicio)
}

export interface Ingreso {
  id: string
  fecha: string
  monto: number
  moneda: MonedaCaja
  tipo: string
  categoria: string | null
  cliente_id: string | null
  expediente_id: string | null
  abono_id: string | null
  periodo_year: number | null
  periodo_month: number | null
  descripcion: string | null
  comprobante_path: string | null
  cargado_por: string
  created_at: string
}

export interface AbonoMensual {
  id: string
  cliente_id: string
  monto: number
  moneda: MonedaCaja
  dia_de_cobro: number
  fecha_inicio: string
  fecha_fin: string | null
  activo: boolean
  notas: string | null
  created_by: string
  created_at: string
  /** Nombre para mostrar: razón social o "apellido, nombre". */
  cliente_label?: string
}

/** Nombre de un cliente para mostrar: empresas por razón social, personas "Apellido, Nombre". */
export function etiquetaCliente(c: { nombre?: string | null; apellido?: string | null; razon_social?: string | null } | null | undefined) {
  if (!c) return 'Cliente'
  if (c.razon_social?.trim()) return c.razon_social.trim()
  return [c.apellido?.trim(), c.nombre?.trim()].filter(Boolean).join(', ') || 'Cliente'
}

export interface PagoPendiente {
  abono_id: string
  cliente_id: string
  cliente_nombre: string
  cliente_apellido: string
  monto: number
  moneda: MonedaCaja
  dia_de_cobro: number
  vence_el: string
  dias_atraso: number
  estado: 'pagado' | 'por_vencer' | 'pendiente' | 'atrasado'
  ultimo_pago: string | null
  cliente_label: string
  notas: string | null
}

export interface ExpedienteLite {
  id: string
  caratula: string
  numero_expediente: string | null
}

export interface CajaResumen {
  periodo: { year: number; month: number }
  mes_actual: {
    ingresos_ars: number
    ingresos_usd: number
    gastos_ars: number
    gastos_usd: number
  }
  anio_actual: { ingresos_ars: number; gastos_ars: number }
  gastos_por_categoria_mes: { categoria: string; monto: number }[]
  gastos_por_categoria_mes_usd: { categoria: string; monto: number }[]
  ingresos_por_tipo_mes: { tipo: string; monto: number }[]
  abonos_activos: number
  abonos_total_mensual_ars: number
  pagos_pendientes_count: number
  pagos_atrasados_count: number
}

// ---------------------------------------------------------------------------
// Acceso
// ---------------------------------------------------------------------------

export function useTieneAccesoCaja() {
  const supabase = createClient()
  return useQuery<boolean>({
    queryKey: ['caja-acceso'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('can_access_caja')
      if (error) return false
      return Boolean(data)
    },
  })
}

/** Solo el administrador de caja (Marco) modifica o borra; el resto de quienes tienen acceso solo carga. */
export function usePuedeAdministrarCaja() {
  const supabase = createClient()
  const { data } = useQuery<boolean>({
    queryKey: ['caja-admin'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('can_admin_caja')
      if (error) return false
      return Boolean(data)
    },
  })
  return data === true
}

/** "50 % de $ 1.128.000 · BruCa paga el resto" para un gasto fijo compartido. */
export function detalleCompartido(g: { monto_total: number | null; porcentaje_estudio: number; compartido_con: string | null; moneda: MonedaCaja }) {
  if (!g.monto_total || Number(g.porcentaje_estudio) >= 100) return null
  const total = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Number(g.monto_total))
  const pct = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(Number(g.porcentaje_estudio))
  return `${pct} % de ${g.moneda === 'USD' ? 'US$ ' : '$ '}${total}${g.compartido_con ? ` · el resto lo paga ${g.compartido_con}` : ''}`
}

// ---------------------------------------------------------------------------
// Resumen + Pagos pendientes
// ---------------------------------------------------------------------------

export function useCajaResumen() {
  const supabase = createClient()
  return useQuery<CajaResumen>({
    queryKey: ['caja-resumen'],
    staleTime: 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('caja_resumen')
      if (error) throw error
      return data as CajaResumen
    },
  })
}

export function usePagosPendientes(year?: number, month?: number) {
  const supabase = createClient()
  return useQuery<PagoPendiente[]>({
    queryKey: ['caja-pagos-pendientes', year ?? 'now', month ?? 'now'],
    staleTime: 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('caja_pagos_pendientes_mes', {
        p_year: year ?? null, p_month: month ?? null,
      })
      if (error) throw error
      return (data ?? []) as PagoPendiente[]
    },
  })
}

// ---------------------------------------------------------------------------
// Listados
// ---------------------------------------------------------------------------

export type GastoFilter =
  | { year: number; month: number }
  | { year: number; month?: undefined }
  | undefined

export function useGastos(filter?: GastoFilter) {
  const supabase = createClient()
  return useQuery<Gasto[]>({
    queryKey: filter == null
      ? ['gastos', 'todo']
      : filter.month != null
        ? ['gastos', 'mes', filter.year, filter.month]
        : ['gastos', 'anio', filter.year],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q = (supabase.from as any)('gastos').select('*').is('deleted_at', null).order('fecha', { ascending: false })
      if (filter != null) {
        if (filter.month != null) {
          const start = `${filter.year}-${String(filter.month).padStart(2, '0')}-01`
          const nextM = filter.month === 12 ? 1 : filter.month + 1
          const nextY = filter.month === 12 ? filter.year + 1 : filter.year
          const end = `${nextY}-${String(nextM).padStart(2, '0')}-01`
          q = q.gte('fecha', start).lt('fecha', end)
        } else {
          q = q.gte('fecha', `${filter.year}-01-01`).lt('fecha', `${filter.year + 1}-01-01`)
        }
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as Gasto[]
    },
  })
}

export function useIngresos(month?: { year: number; month: number }) {
  const supabase = createClient()
  return useQuery<Ingreso[]>({
    queryKey: ['ingresos', month ?? 'all'],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q = (supabase.from as any)('ingresos').select('*').is('deleted_at', null).order('fecha', { ascending: false })
      if (month) {
        const start = `${month.year}-${String(month.month).padStart(2, '0')}-01`
        const nextM = month.month === 12 ? 1 : month.month + 1
        const nextY = month.month === 12 ? month.year + 1 : month.year
        const end = `${nextY}-${String(nextM).padStart(2, '0')}-01`
        q = q.gte('fecha', start).lt('fecha', end)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as Ingreso[]
    },
  })
}

export function useAbonos() {
  const supabase = createClient()
  return useQuery<AbonoMensual[]>({
    queryKey: ['abonos'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('clientes_abono_mensual')
        .select('*, cliente:clientes(nombre, apellido, razon_social)')
        .order('activo', { ascending: false })
        .order('dia_de_cobro', { ascending: true })
      if (error) throw error
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((data ?? []) as any[]).map(({ cliente, ...a }) => ({ ...a, cliente_label: etiquetaCliente(cliente) })) as AbonoMensual[]
    },
  })
}

// ---------------------------------------------------------------------------
// Mutations: alta/edición/baja
// ---------------------------------------------------------------------------

export function useCreateGasto() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: Omit<Gasto, 'id' | 'created_at' | 'cargado_por' | 'recuperado_at' | 'gasto_fijo_id' | 'beneficiario_id'> & { cargado_por: string; gasto_fijo_id?: string | null; beneficiario_id?: string | null }): Promise<string> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('gastos').insert(input).select('id').single()
      if (error) throw error
      return (data as { id: string }).id
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
      qc.invalidateQueries({ queryKey: ['gastos-fijos-pendientes'] })
    },
  })
}

export function useCreateIngreso() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: Omit<Ingreso, 'id' | 'created_at'>): Promise<string> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('ingresos').insert(input).select('id').single()
      if (error) throw error
      return (data as { id: string }).id
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ingresos'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-pagos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useCreateAbono() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: Omit<AbonoMensual, 'id' | 'created_at' | 'created_by'> & { created_by: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('clientes_abono_mensual').insert(input).select().single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['abonos'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-pagos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useUpdateGasto() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string; fecha?: string; monto?: number; moneda?: MonedaCaja; categoria?: string; descripcion?: string | null; recuperable?: boolean; expediente_id?: string | null; gasto_fijo_id?: string | null; beneficiario_id?: string | null }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('gastos').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos'] })
      qc.invalidateQueries({ queryKey: ['gastos-fijos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useUpdateIngreso() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string; fecha?: string; monto?: number; moneda?: MonedaCaja; tipo?: string; cliente_id?: string | null; expediente_id?: string | null; descripcion?: string | null }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('ingresos').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ingresos'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-pagos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useUpdateAbono() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: {
      id: string; cliente_id?: string; monto?: number; moneda?: MonedaCaja; dia_de_cobro?: number
      fecha_inicio?: string; fecha_fin?: string | null; activo?: boolean; notas?: string | null
    }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('clientes_abono_mensual').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['abonos'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-pagos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useToggleAbono() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, activo }: { id: string; activo: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('clientes_abono_mensual').update({ activo }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['abonos'] })
      qc.invalidateQueries({ queryKey: ['caja-pagos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useDeleteGasto() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.rpc as any)('soft_delete_gasto', { p_id: id })
      if (error) throw error
      // Si un socio lo había pagado de su bolsillo, el aporte se va con el gasto
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase.from as any)('caja_movimientos_socios').update({ deleted_at: new Date().toISOString() }).eq('gasto_id', id).is('deleted_at', null)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos'] })
      qc.invalidateQueries({ queryKey: ['gastos-fijos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['caja-socios-movimientos'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useDeleteIngreso() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.rpc as any)('soft_delete_ingreso', { p_id: id })
      if (error) throw error
      // Si un socio se había quedado con el cobro, ese retiro se va con el ingreso
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase.from as any)('caja_movimientos_socios').update({ deleted_at: new Date().toISOString() }).eq('ingreso_id', id).is('deleted_at', null)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ingresos'] })
      qc.invalidateQueries({ queryKey: ['caja-socios-movimientos'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-pagos-pendientes'] })
      qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Gastos fijos
// ---------------------------------------------------------------------------

export function useGastosFijos() {
  const supabase = createClient()
  return useQuery<GastoFijo[]>({
    queryKey: ['gastos-fijos'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('gastos_fijos')
        .select('*')
        .order('activo', { ascending: false })
        .order('descripcion', { ascending: true })
      if (error) throw error
      return (data ?? []) as GastoFijo[]
    },
  })
}

export function useGastosFijosPendientes(year?: number, month?: number) {
  const supabase = createClient()
  return useQuery<GastoFijoPendiente[]>({
    queryKey: ['gastos-fijos-pendientes', year ?? 'now', month ?? 'now'],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.rpc as any)('gastos_fijos_pendientes_mes', {
        p_year: year ?? null, p_month: month ?? null,
      })
      if (error) throw error
      return (data ?? []) as GastoFijoPendiente[]
    },
  })
}

export function useCreateGastoFijo() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: Omit<GastoFijo, 'id' | 'created_at' | 'created_by'> & { created_by: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('gastos_fijos').insert(input).select().single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos-fijos'] })
      qc.invalidateQueries({ queryKey: ['gastos-fijos-pendientes'] })
    },
  })
}

export function useUpdateGastoFijo() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: {
      id: string
      descripcion?: string
      monto?: number
      moneda?: MonedaCaja
      categoria?: string
      fecha_inicio?: string
      fecha_fin?: string | null
      notas?: string | null
      activo?: boolean
      beneficiario_id?: string | null
      monto_total?: number | null
      porcentaje_estudio?: number
      compartido_con?: string | null
      pagado_por?: string | null
      automatico?: boolean
    }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('gastos_fijos').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos-fijos'] })
      qc.invalidateQueries({ queryKey: ['gastos-fijos-pendientes'] })
    },
  })
}

export function useToggleGastoFijo() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, activo }: { id: string; activo: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('gastos_fijos').update({ activo }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos-fijos'] })
      qc.invalidateQueries({ queryKey: ['gastos-fijos-pendientes'] })
    },
  })
}

export function useDeleteGastoFijo() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('gastos_fijos').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos-fijos'] })
      qc.invalidateQueries({ queryKey: ['gastos-fijos-pendientes'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Gastos recuperables pendientes
// ---------------------------------------------------------------------------

export function useGastosRecuperablesPendientes() {
  const supabase = createClient()
  return useQuery<Gasto[]>({
    queryKey: ['gastos-recuperables-pendientes'],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('gastos')
        .select('*')
        .is('deleted_at', null)
        .eq('recuperable', true)
        .is('recuperado_at', null)
        .order('fecha', { ascending: false })
      if (error) throw error
      return (data ?? []) as Gasto[]
    },
  })
}

export function useExpedientesLista() {
  const supabase = createClient()
  return useQuery<ExpedienteLite[]>({
    queryKey: ['expedientes-lista-caja'],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('expedientes')
        .select('id, caratula, numero_expediente')
        .is('deleted_at', null)
        .order('caratula', { ascending: true })
        .limit(500)
      if (error) throw error
      return (data ?? []) as ExpedienteLite[]
    },
  })
}

export function useMarcarGastoRecuperado() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('gastos')
        .update({ recuperado_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['gastos'] })
      qc.invalidateQueries({ queryKey: ['gastos-recuperables-pendientes'] })
      qc.invalidateQueries({ queryKey: ['caja-resumen'] })
      qc.invalidateQueries({ queryKey: ['caja-por-expediente'] })
      qc.invalidateQueries({ queryKey: ['cuenta-corriente'] })
    },
  })
}

export function useEnviarResumenTelegram() {
  const supabase = createClient()
  return useMutation({
    mutationFn: async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('No autenticado')
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/caja-resumen-telegram`
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string }
        throw new Error(err.error ?? `Error ${res.status}`)
      }
      return res.json()
    },
  })
}

// ---------------------------------------------------------------------------
// Socios: participación, retiros y aportes
// ---------------------------------------------------------------------------
//
// Los retiros no son gastos del estudio: el socio se lleva parte del resultado.
// Saldo de cada socio (por moneda) = porcentaje × (ingresos − gastos) − retiros + aportes.
// Un retiro puede salir de un cobro que el socio se quedó (ingreso_id); un aporte puede ser
// un gasto del estudio que el socio pagó de su bolsillo (gasto_id).

export interface Socio {
  socio_id: string
  porcentaje: number
  activo: boolean
  nombre: string
}

export type TipoMovimientoSocio = 'retiro' | 'aporte'

export interface MovimientoSocio {
  id: string
  socio_id: string
  tipo: TipoMovimientoSocio
  fecha: string
  monto: number
  moneda: MonedaCaja
  descripcion: string | null
  gasto_id: string | null
  ingreso_id: string | null
  gasto_origen_id: string | null
  cargado_por: string
  created_at: string
}

export interface PersonaEstudio {
  id: string
  nombre: string
  rol: string
  activo: boolean
}

const nombrePropio = (s: string) => s.trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
export const nombreCompleto = (p: { nombre?: string | null; apellido?: string | null }) =>
  nombrePropio(`${p.nombre ?? ''} ${p.apellido ?? ''}`)

export function useSocios() {
  const supabase = createClient()
  return useQuery<Socio[]>({
    queryKey: ['caja-socios'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('caja_socios')
        .select('socio_id, porcentaje, activo, perfil:profiles!caja_socios_socio_id_fkey(nombre, apellido)')
      if (error) throw error
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((data ?? []) as any[])
        .map((s) => ({ socio_id: s.socio_id, porcentaje: Number(s.porcentaje), activo: s.activo, nombre: nombreCompleto(s.perfil ?? {}) }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre))
    },
  })
}

/** Personas del estudio a las que se les puede pagar (abogados y personal), activas o no. */
export function usePersonasEstudio() {
  const supabase = createClient()
  return useQuery<PersonaEstudio[]>({
    queryKey: ['caja-personas-estudio'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('id, nombre, apellido, rol, activo').order('nombre')
      if (error) throw error
      return (data ?? []).map((p) => ({ id: p.id, nombre: nombreCompleto(p), rol: p.rol, activo: p.activo }))
    },
  })
}

export function useMovimientosSocios() {
  const supabase = createClient()
  return useQuery<MovimientoSocio[]>({
    queryKey: ['caja-socios-movimientos'],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('caja_movimientos_socios')
        .select('*').is('deleted_at', null).order('fecha', { ascending: false }).order('created_at', { ascending: false })
      if (error) throw error
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((data ?? []) as any[]).map((m) => ({ ...m, monto: Number(m.monto) })) as MovimientoSocio[]
    },
  })
}

function invalidarSocios(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['caja-socios-movimientos'] })
}

export interface MovimientoSocioInput {
  socio_id: string
  tipo: TipoMovimientoSocio
  fecha: string
  monto: number
  moneda: MonedaCaja
  descripcion: string | null
}

export function useGuardarMovimientoSocio() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, cargado_por, ...input }: MovimientoSocioInput & { id?: string; cargado_por: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tabla = (supabase.from as any)('caja_movimientos_socios')
      const { error } = id
        ? await tabla.update(input).eq('id', id)
        : await tabla.insert({ ...input, cargado_por })
      if (error) throw error
    },
    onSuccess: () => invalidarSocios(qc),
  })
}

export function useBorrarMovimientoSocio() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('caja_movimientos_socios')
        .update({ deleted_at: new Date().toISOString() }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => invalidarSocios(qc),
  })
}

/** El retiro o aporte atado a un cobro o a un gasto (para mostrarlo al editar). */
export function useMovimientoVinculado(campo: 'gasto_id' | 'ingreso_id', id: string | undefined) {
  const supabase = createClient()
  return useQuery<MovimientoSocio | null>({
    queryKey: ['caja-socios-movimientos', 'vinculado', campo, id],
    enabled: Boolean(id),
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('caja_movimientos_socios')
        .select('*').eq(campo, id).is('deleted_at', null).maybeSingle()
      if (error) throw error
      return (data as MovimientoSocio | null) ?? null
    },
  })
}

/**
 * Deja el aporte (gasto pagado por un socio) o el retiro (cobro que se quedó un socio) atado a un
 * gasto o ingreso según lo elegido: socio_id null = la plata es de la caja del estudio.
 */
export function useSincronizarVinculoSocio() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (v: {
      campo: 'gasto_id' | 'ingreso_id'
      id: string
      socio_id: string | null
      fecha: string
      monto: number
      moneda: MonedaCaja
      descripcion: string | null
      cargado_por: string
    }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tabla = () => (supabase.from as any)('caja_movimientos_socios')
      const { data: actual, error: e1 } = await tabla().select('id').eq(v.campo, v.id).is('deleted_at', null).maybeSingle()
      if (e1) throw e1
      if (!v.socio_id) {
        if (actual) {
          const { error } = await tabla().update({ deleted_at: new Date().toISOString() }).eq('id', actual.id)
          if (error) throw error
        }
        return
      }
      const fila = {
        socio_id: v.socio_id,
        tipo: v.campo === 'gasto_id' ? 'aporte' : 'retiro',
        fecha: v.fecha, monto: v.monto, moneda: v.moneda, descripcion: v.descripcion,
      }
      const { error } = actual
        ? await tabla().update(fila).eq('id', actual.id)
        : await tabla().insert({ ...fila, [v.campo]: v.id, cargado_por: v.cargado_por })
      if (error) throw error
    },
    onSuccess: () => invalidarSocios(qc),
  })
}

// ─── Cambios de moneda ──────────────────────────────────────────────────────
// Vender o comprar dólares no es ingreso ni gasto: mueve plata de una moneda a la otra.

export type SentidoCambio = 'usd_a_ars' | 'ars_a_usd'

export interface CambioMoneda {
  id: string
  fecha: string
  sentido: SentidoCambio
  monto_usd: number
  monto_ars: number
  descripcion: string | null
  ingreso_origen_id: string | null
  gasto_origen_id: string | null
  cargado_por: string
  created_at: string
}

export function useCambiosMoneda() {
  const supabase = createClient()
  return useQuery<CambioMoneda[]>({
    queryKey: ['caja-cambios-moneda'],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase.from as any)('caja_cambios_moneda')
        .select('*').is('deleted_at', null).order('fecha', { ascending: false })
      if (error) throw error
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return ((data ?? []) as any[]).map((c) => ({ ...c, monto_usd: Number(c.monto_usd), monto_ars: Number(c.monto_ars) })) as CambioMoneda[]
    },
  })
}

export function useGuardarCambioMoneda() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, cargado_por, ...input }: {
      id?: string; cargado_por: string; fecha: string; sentido: SentidoCambio
      monto_usd: number; monto_ars: number; descripcion: string | null
    }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tabla = (supabase.from as any)('caja_cambios_moneda')
      const { error } = id ? await tabla.update(input).eq('id', id) : await tabla.insert({ ...input, cargado_por })
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['caja-cambios-moneda'] }),
  })
}

export function useBorrarCambioMoneda() {
  const supabase = createClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase.from as any)('caja_cambios_moneda').update({ deleted_at: new Date().toISOString() }).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['caja-cambios-moneda'] }),
  })
}

// ─── Cuenta de socios ───────────────────────────────────────────────────────

export interface CuentaSocioMoneda {
  parte: number
  retiros: number
  aportes: number
  saldo: number
}

export interface CuentaSocios {
  ingresos: Record<MonedaCaja, number>
  gastos: Record<MonedaCaja, number>
  /** Efecto neto de los cambios de moneda (vender US$ resta dólares y suma pesos). */
  cambios: Record<MonedaCaja, number>
  /** A repartir: ingresos − gastos ± cambios de moneda. */
  resultado: Record<MonedaCaja, number>
  retiros: Record<MonedaCaja, number>
  aportes: Record<MonedaCaja, number>
  /** Lo que tendría que haber en la caja según lo cargado: resultado − retiros + aportes. */
  enCaja: Record<MonedaCaja, number>
  porSocio: { socio: Socio; ARS: CuentaSocioMoneda; USD: CuentaSocioMoneda }[]
}

type Mov = { fecha: string; monto: number | string; moneda: MonedaCaja }

/** desde/hasta en AAAA-MM-DD (hasta exclusivo). Sin límites = toda la historia. */
export function calcularCuentaSocios(
  socios: Socio[], ingresos: Mov[], gastos: Mov[], movimientos: MovimientoSocio[], cambiosMoneda: CambioMoneda[],
  desde?: string, hasta?: string,
): CuentaSocios {
  const enPeriodo = (f: string) => (!desde || f >= desde) && (!hasta || f < hasta)
  const sumar = (xs: Mov[], m: MonedaCaja) => xs.reduce((a, x) => (x.moneda === m && enPeriodo(x.fecha) ? a + Number(x.monto) : a), 0)
  const cero = (): Record<MonedaCaja, number> => ({ ARS: 0, USD: 0 })
  const ing = cero(), gas = cero(), cam = cero(), res = cero(), ret = cero(), apo = cero(), caja = cero()
  for (const c of cambiosMoneda) {
    if (!enPeriodo(c.fecha)) continue
    const signo = c.sentido === 'usd_a_ars' ? 1 : -1
    cam.ARS += signo * c.monto_ars
    cam.USD -= signo * c.monto_usd
  }
  for (const m of ['ARS', 'USD'] as const) {
    ing[m] = sumar(ingresos, m)
    gas[m] = sumar(gastos, m)
    res[m] = ing[m] - gas[m] + cam[m]
    ret[m] = sumar(movimientos.filter((x) => x.tipo === 'retiro'), m)
    apo[m] = sumar(movimientos.filter((x) => x.tipo === 'aporte'), m)
    caja[m] = res[m] - ret[m] + apo[m]
  }
  const porSocio = socios.filter((s) => s.activo).map((socio) => {
    const propios = movimientos.filter((x) => x.socio_id === socio.socio_id)
    const cuenta = (m: MonedaCaja): CuentaSocioMoneda => {
      const parte = res[m] * socio.porcentaje / 100
      const retiros = sumar(propios.filter((x) => x.tipo === 'retiro'), m)
      const aportes = sumar(propios.filter((x) => x.tipo === 'aporte'), m)
      return { parte, retiros, aportes, saldo: parte - retiros + aportes }
    }
    return { socio, ARS: cuenta('ARS'), USD: cuenta('USD') }
  })
  return { ingresos: ing, gastos: gas, cambios: cam, resultado: res, retiros: ret, aportes: apo, enCaja: caja, porSocio }
}
