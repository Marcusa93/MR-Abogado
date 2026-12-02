// Palabras clave de Instagram (palabras_clave): qué se manda por privado cuando alguien comenta una palabra.
// ManyChat le pasa el comentario a instagram-webhook y el sistema responde según esta tabla (_shared/palabras-core.ts).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

export type TipoPalabra = 'guia' | 'nota' | 'link' | 'texto'

export interface PalabraClave {
  id: string
  clave: string
  tipo: TipoPalabra
  guia_id: string | null
  nota_id: string | null
  url: string | null
  titulo: string | null
  mensaje: string | null
  activa: boolean
  hasta: string | null
  created_at: string
  guia: { titulo: string; slug: string; estado: string } | null
  nota: { titulo: string; slug: string; estado: string } | null
  pedidos: number
}

export interface Opcion { id: string; titulo: string; slug: string }

const KEY = ['palabras-clave'] as const
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => createClient() as any

export function usePalabrasClave() {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<PalabraClave[]> => {
      const [{ data, error }, { data: pedidos }] = await Promise.all([
        db().from('palabras_clave')
          .select('id, clave, tipo, guia_id, nota_id, url, titulo, mensaje, activa, hasta, created_at, guia:web_guias(titulo, slug, estado), nota:web_notas(titulo, slug, estado)')
          .order('activa', { ascending: false }).order('created_at', { ascending: false }),
        db().from('guia_pedidos').select('palabra_id').not('palabra_id', 'is', null).limit(10000),
      ])
      if (error) throw error
      const cuenta = new Map<string, number>()
      for (const p of (pedidos ?? []) as { palabra_id: string }[]) cuenta.set(p.palabra_id, (cuenta.get(p.palabra_id) ?? 0) + 1)
      return ((data ?? []) as Omit<PalabraClave, 'pedidos'>[]).map((p) => ({ ...p, pedidos: cuenta.get(p.id) ?? 0 }))
    },
  })
}

/** Guías y notas publicadas, para elegir qué manda una palabra. */
export function useOpcionesPalabra() {
  return useQuery({
    queryKey: ['palabras-clave', 'opciones'],
    staleTime: 60_000,
    queryFn: async (): Promise<{ guias: Opcion[]; notas: Opcion[] }> => {
      const [g, n] = await Promise.all([
        db().from('web_guias').select('id, titulo, slug').eq('estado', 'publicada').order('publicada_at', { ascending: false }).limit(100),
        db().from('web_notas').select('id, titulo, slug').eq('estado', 'publicada').order('publicada_at', { ascending: false }).limit(200),
      ])
      return { guias: (g.data ?? []) as Opcion[], notas: (n.data ?? []) as Opcion[] }
    },
  })
}

/** Lo último que comentó la gente (para ver qué palabras usan). */
export function useUltimosPedidos() {
  return useQuery({
    queryKey: ['palabras-clave', 'pedidos'],
    queryFn: async () => {
      const { data, error } = await db().from('guia_pedidos').select('id, clave, texto, usuario, palabra_id, created_at')
        .order('created_at', { ascending: false }).limit(15)
      if (error) throw error
      return (data ?? []) as { id: string; clave: string; texto: string | null; usuario: string | null; palabra_id: string | null; created_at: string }[]
    },
  })
}

function mensajeError(e: { message?: string; code?: string }): Error {
  if (e.code === '23505') return new Error('Esa palabra ya está activa con otra respuesta: apagá la otra primero.')
  if (e.code === '23514') return new Error('Falta lo que manda la palabra (la guía, la nota, el link o el texto).')
  return new Error(e.message ?? 'No se pudo guardar')
}

export function useGuardarPalabra() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (p: Partial<PalabraClave> & { clave: string; tipo: TipoPalabra }) => {
      const fila = {
        clave: p.clave, tipo: p.tipo, activa: p.activa ?? true, hasta: p.hasta || null,
        guia_id: p.tipo === 'guia' ? p.guia_id : null, nota_id: p.tipo === 'nota' ? p.nota_id : null,
        url: p.tipo === 'link' ? p.url : null, titulo: p.titulo || null, mensaje: p.mensaje || null,
      }
      const { error } = p.id
        ? await db().from('palabras_clave').update(fila).eq('id', p.id)
        : await db().from('palabras_clave').insert(fila)
      if (error) throw mensajeError(error)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useActivarPalabra() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, activa }: { id: string; activa: boolean }) => {
      const { error } = await db().from('palabras_clave').update({ activa }).eq('id', id)
      if (error) throw mensajeError(error)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export function useBorrarPalabra() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db().from('palabras_clave').delete().eq('id', id)
      if (error) throw mensajeError(error)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export interface MetricasPalabras {
  total: number
  respondidos: number
  sinRespuesta: number
  personas: number
  porDia: { dia: string; n: number }[]
  porClave: { clave: string; n: number; respondidos: number }[]
}

/** Lo que llegó de ManyChat en los últimos `dias` días. */
export function useMetricasPalabras(dias = 30) {
  return useQuery({
    queryKey: ['palabras-clave', 'metricas', dias],
    queryFn: async (): Promise<MetricasPalabras> => {
      const desde = new Date(Date.now() - dias * 86_400_000).toISOString()
      const { data, error } = await db().from('guia_pedidos').select('clave, palabra_id, contacto_id, usuario, created_at')
        .gte('created_at', desde).limit(20000)
      if (error) throw error
      const filas = (data ?? []) as { clave: string; palabra_id: string | null; contacto_id: string | null; usuario: string | null; created_at: string }[]
      const dia = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
      const porDia = new Map<string, number>()
      for (let i = dias - 1; i >= 0; i--) porDia.set(dia(new Date(Date.now() - i * 86_400_000).toISOString()), 0)
      const porClave = new Map<string, { n: number; respondidos: number }>()
      for (const f of filas) {
        porDia.set(dia(f.created_at), (porDia.get(dia(f.created_at)) ?? 0) + 1)
        const c = porClave.get(f.clave) ?? { n: 0, respondidos: 0 }
        c.n++; if (f.palabra_id) c.respondidos++
        porClave.set(f.clave, c)
      }
      const respondidos = filas.filter((f) => f.palabra_id).length
      return {
        total: filas.length, respondidos, sinRespuesta: filas.length - respondidos,
        personas: new Set(filas.map((f) => f.contacto_id || f.usuario).filter(Boolean)).size,
        porDia: [...porDia].map(([d, n]) => ({ dia: d, n })),
        porClave: [...porClave].map(([clave, v]) => ({ clave, ...v })).sort((a, b) => b.n - a.n),
      }
    },
  })
}
