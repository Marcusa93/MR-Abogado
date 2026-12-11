// Cobros y gestiones extrajudiciales: carteras, deudores con saldo, pagos, gestiones y enlaces del portal del cliente.
// Todo lo que cambia algo invalida ['cobros'] entero: son pocas filas y así el tablero queda siempre al día.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import type { Canal, DeudorSaldo, EstadoDeudor, GestionCobro, NuevoDeudor, PagoCobro, Resultado } from '@/lib/cobros/calculos'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => createClient() as any

export interface Cartera {
  id: string
  cliente_id: string
  nombre: string
  descripcion: string | null
  tasa_interes_mensual: number
  honorarios_pct: number
  estado: 'activa' | 'pausada' | 'cerrada'
  es_demo: boolean
  created_at: string
  cliente: { id: string; nombre: string | null; apellido: string | null; razon_social: string | null; telefono: string | null } | null
}

export interface AccesoPortal {
  id: string
  token: string
  nombre: string | null
  vence_at: string | null
  revocado_at: string | null
  ultimo_acceso_at: string | null
  accesos: number
  created_at: string
}

export const nombreCliente = (c: Cartera['cliente'] | null | undefined) =>
  c ? (c.razon_social?.trim() || [c.nombre, c.apellido].filter(Boolean).join(' ') || 'Cliente') : 'Cliente'

const CLAVE = ['cobros'] as const

export function useCarteras() {
  return useQuery<Cartera[]>({
    queryKey: [...CLAVE, 'carteras'],
    queryFn: async () => {
      const { data, error } = await db().from('cobros_carteras')
        .select('id, cliente_id, nombre, descripcion, tasa_interes_mensual, honorarios_pct, estado, es_demo, created_at, cliente:clientes(id, nombre, apellido, razon_social, telefono)')
        .is('deleted_at', null).order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as Cartera[]
    },
  })
}

export function useDeudores(carteraId: string | null) {
  return useQuery<DeudorSaldo[]>({
    queryKey: [...CLAVE, 'deudores', carteraId ?? 'todas'],
    queryFn: async () => {
      let q = db().from('cobros_deudores_saldos').select('*').order('saldo', { ascending: false }).limit(5000)
      if (carteraId) q = q.eq('cartera_id', carteraId)
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as DeudorSaldo[]
    },
  })
}

export function useDeudor(id: string | undefined) {
  return useQuery<DeudorSaldo | null>({
    queryKey: [...CLAVE, 'deudor', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const { data, error } = await db().from('cobros_deudores_saldos').select('*').eq('id', id).maybeSingle()
      if (error) throw error
      return data as DeudorSaldo | null
    },
  })
}

export function usePagos(opts: { carteraId?: string | null; deudorId?: string }) {
  return useQuery<(PagoCobro & { id: string; nota: string | null; deudor: { nombre: string; cartera_id: string } | null })[]>({
    queryKey: [...CLAVE, 'pagos', opts.carteraId ?? 'todas', opts.deudorId ?? ''],
    queryFn: async () => {
      let q = db().from('cobros_pagos')
        .select('id, deudor_id, fecha, monto, medio, nota, deudor:cobros_deudores!inner(nombre, cartera_id)')
        .is('deleted_at', null).order('fecha', { ascending: true }).limit(10000)
      if (opts.deudorId) q = q.eq('deudor_id', opts.deudorId)
      else if (opts.carteraId) q = q.eq('deudor.cartera_id', opts.carteraId)
      const { data, error } = await q
      if (error) throw error
      return data ?? []
    },
  })
}

export function useGestiones(opts: { carteraId?: string | null; deudorId?: string; clienteId?: string; limite?: number }) {
  return useQuery<GestionCobro[]>({
    queryKey: [...CLAVE, 'gestiones', opts.carteraId ?? '', opts.deudorId ?? '', opts.clienteId ?? '', opts.limite ?? 300],
    queryFn: async () => {
      let q = db().from('cobros_gestiones')
        .select('id, deudor_id, cartera_id, expediente_id, canal, resultado, detalle, fecha, proxima_fecha, monto_prometido, visible_cliente, deudor:cobros_deudores(nombre), autor:profiles!cobros_gestiones_created_by_fkey(nombre, apellido)')
        .is('deleted_at', null).order('fecha', { ascending: false }).limit(opts.limite ?? 300)
      if (opts.deudorId) q = q.eq('deudor_id', opts.deudorId)
      else if (opts.carteraId) q = q.eq('cartera_id', opts.carteraId)
      if (opts.clienteId) q = q.eq('cliente_id', opts.clienteId)
      const { data, error } = await q
      if (error) throw error
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((g: any) => ({
        ...g,
        deudor: g.deudor?.nombre ?? null,
        autor: g.autor ? [g.autor.nombre, g.autor.apellido].filter(Boolean).join(' ') : null,
      })) as GestionCobro[]
    },
  })
}

export function useAccesosPortal(carteraId: string | null) {
  return useQuery<AccesoPortal[]>({
    queryKey: [...CLAVE, 'accesos', carteraId],
    enabled: Boolean(carteraId),
    queryFn: async () => {
      const { data, error } = await db().from('cobros_portal_accesos')
        .select('id, token, nombre, vence_at, revocado_at, ultimo_acceso_at, accesos, created_at')
        .eq('cartera_id', carteraId).order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as AccesoPortal[]
    },
  })
}

function useCambio<T, R = void>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: CLAVE }),
  })
}

export function useGuardarCartera() {
  return useCambio(async (v: Partial<Cartera> & { cliente_id: string; nombre: string }) => {
    const { cliente: _c, ...fila } = v as Cartera
    const { data, error } = v.id
      ? await db().from('cobros_carteras').update(fila).eq('id', v.id).select('id').single()
      : await db().from('cobros_carteras').insert(fila).select('id').single()
    if (error) throw error
    return data as { id: string }
  })
}

export function useGuardarDeudor() {
  return useCambio(async (v: Partial<NuevoDeudor> & { id?: string; cartera_id: string; tasa_interes_mensual?: number | null }) => {
    const { error } = v.id
      ? await db().from('cobros_deudores').update(v).eq('id', v.id)
      : await db().from('cobros_deudores').insert(v)
    if (error) throw error
  })
}

export function useImportarDeudores() {
  return useCambio(async ({ carteraId, filas }: { carteraId: string; filas: NuevoDeudor[] }) => {
    for (let i = 0; i < filas.length; i += 500) {
      const { error } = await db().from('cobros_deudores').insert(filas.slice(i, i + 500).map((f) => ({ ...f, cartera_id: carteraId })))
      if (error) throw error
    }
  })
}

export interface NuevaGestion {
  cliente_id?: string
  cartera_id?: string
  deudor_id?: string
  expediente_id?: string | null
  canal: Canal
  resultado: Resultado | null
  detalle: string | null
  fecha?: string
  proxima_fecha?: string | null
  monto_prometido?: number | null
  visible_cliente?: boolean
}

export function useRegistrarGestion() {
  return useCambio(async (g: NuevaGestion) => {
    const { error } = await db().from('cobros_gestiones').insert(g)
    if (error) throw error
  })
}

export function useRegistrarPago() {
  return useCambio(async (p: { deudor_id: string; monto: number; fecha: string; medio: string | null; nota: string | null }) => {
    const { error } = await db().from('cobros_pagos').insert(p)
    if (error) throw error
  })
}

export function useCambiarEstado() {
  return useCambio(async (v: { id: string; estado: EstadoDeudor; motivo_incobrable?: string | null; expediente_id?: string | null; proxima_gestion?: string | null }) => {
    const { id, ...cambios } = v
    const { error } = await db().from('cobros_deudores').update(cambios).eq('id', id)
    if (error) throw error
  })
}

export function useCrearAcceso() {
  return useCambio(async (v: { cartera_id: string; nombre: string | null; vence_at: string | null }) => {
    const { data, error } = await db().from('cobros_portal_accesos').insert(v).select('token').single()
    if (error) throw error
    return data as { token: string }
  })
}

export function useRevocarAcceso() {
  return useCambio(async (id: string) => {
    const { error } = await db().from('cobros_portal_accesos').update({ revocado_at: new Date().toISOString() }).eq('id', id)
    if (error) throw error
  })
}

export const enlacePortal = (token: string) => `${window.location.origin}/portal/cobros/${token}`
