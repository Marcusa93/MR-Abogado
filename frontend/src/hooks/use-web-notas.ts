import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

// Notas para la web (marcorossi.com.ar/notas). La IA las redacta (function web-notas), a Marco le
// llegan por Telegram y solo él las publica (trigger en web_notas). La web lee las publicadas.

export type EstadoNota = 'borrador' | 'en_aprobacion' | 'publicada' | 'descartada'

export interface WebNota {
  id: string
  slug: string
  titulo: string
  bajada: string | null
  cuerpo: string
  area: string | null
  meta_title: string | null
  meta_description: string | null
  faqs: { q: string; a: string }[]
  fuentes: { norma: string; articulo: string | null }[]
  tema: string | null
  estado: EstadoNota
  alertas: string[]
  correcciones: { at: string; texto: string }[]
  publicada_at: string | null
  created_at: string
  updated_at: string
}

export const ESTADO_NOTA_LABEL: Record<EstadoNota, string> = {
  borrador: 'Borrador',
  en_aprobacion: 'Espera aprobación',
  publicada: 'Publicada',
  descartada: 'Descartada',
}

export const AREAS_WEB: { value: string; label: string }[] = [
  { value: 'laboral-y-art', label: 'Laboral y ART' },
  { value: 'civil-y-danos', label: 'Civil y daños' },
  { value: 'penal', label: 'Penal' },
  { value: 'previsional', label: 'Previsional' },
  { value: 'salud', label: 'Salud' },
  { value: 'empresas-y-sociedades', label: 'Empresas y sociedades' },
  { value: 'derecho-digital', label: 'Derecho digital' },
]

export const URL_NOTA_WEB = (slug: string) => `https://www.marcorossi.com.ar/notas/${slug}`

const KEY = ['web-notas'] as const

export function useWebNotas() {
  return useQuery<WebNota[]>({
    queryKey: KEY,
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient().from as any)('web_notas').select('*').order('updated_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as WebNota[]
    },
  })
}

export function useGuardarNota() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...patch }: Partial<WebNota> & { id: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (createClient().from as any)('web_notas').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

/** Llama a la function web-notas: generar (tema opcional), corregir (nota_id + instrucciones) o enviar a Telegram. */
export function useNotasIA() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: { modo: 'generar' | 'corregir' | 'enviar'; tema?: string; nota_id?: string; instrucciones?: string }) => {
      const { data, error } = await createClient().functions.invoke('web-notas', { body })
      if (error) {
        const ctx = (error as { context?: unknown }).context
        if (ctx instanceof Response) {
          const msg = await ctx.json().then((j: { error?: string }) => j.error).catch(() => null)
          throw new Error(msg ?? error.message)
        }
        throw new Error('Se cortó la conexión. Si la nota se terminó de redactar, te llega igual por Telegram.')
      }
      return data as { ok?: boolean; mensaje?: string; titulo?: string; enviada?: boolean }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}
