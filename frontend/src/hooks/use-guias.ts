// Guías para descargar (marcorossi.com.ar/guias): web_guias y sus pedidos por ManyChat (guia_pedidos).
// Todo cambio pasa por la function web-notas (modos guia_*): la tabla solo se lee.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'

export type EstadoGuia = 'armando' | 'en_aprobacion' | 'publicada' | 'descartada' | 'error'

export interface WebGuia {
  id: string
  slug: string
  titulo: string
  bajada: string | null
  publico: 'clientes' | 'colegas'
  palabra_clave: string
  estado: EstadoGuia
  error: string | null
  imagenes: string[]
  /** Las páginas tal como las escribió la IA (tipo y título), en el mismo orden que `imagenes`. */
  paginas: { tipo: string; titulo?: string; titulo_guia?: string }[] | null
  pdf_path: string | null
  contenido_id: string | null
  created_at: string
  publicada_at: string | null
  pedidos: number
}

const KEY = ['guias'] as const
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined ?? '').replace(/\/$/, '')

/** Las páginas y el PDF están en el bucket público web-guias. */
export const urlGuia = (ruta: string) => `${SUPABASE_URL}/storage/v1/object/public/web-guias/${ruta}`
export const webGuia = (slug: string) => `https://www.marcorossi.com.ar/guias/${slug}`

export function useGuias() {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<WebGuia[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = createClient() as any
      const [{ data, error }, { data: pedidos }] = await Promise.all([
        db.from('web_guias')
          .select('id, slug, titulo, bajada, publico, palabra_clave, estado, error, imagenes, paginas, pdf_path, contenido_id, created_at, publicada_at')
          .neq('estado', 'descartada').order('created_at', { ascending: false }).limit(60),
        db.from('guia_pedidos').select('guia_id').not('guia_id', 'is', null).limit(5000),
      ])
      if (error) throw error
      const cuenta = new Map<string, number>()
      for (const p of (pedidos ?? []) as { guia_id: string }[]) cuenta.set(p.guia_id, (cuenta.get(p.guia_id) ?? 0) + 1)
      return ((data ?? []) as Omit<WebGuia, 'pedidos'>[]).map((g) => ({ ...g, pedidos: cuenta.get(g.id) ?? 0 }))
    },
    // Mientras alguna se está armando, se mira cada 20 s.
    refetchInterval: (q) => ((q.state.data as WebGuia[] | undefined)?.some((g) => g.estado === 'armando') ? 20_000 : false),
  })
}

type ModoGuia = 'guia_generar' | 'guia_responder' | 'guia_cancelar' | 'guia_enviar' | 'guia_publicar' | 'guia_descartar' | 'guia_redibujar' | 'guia_corregir'

export type EstadoEntrevista = 'preguntando' | 'redactando' | 'hecha' | 'cancelada' | 'error'

/** La entrevista antes de escribir una guía: las preguntas de la IA a Marco (también le llegan por Telegram). */
export interface EntrevistaGuia {
  id: string
  tema: string
  publico: 'clientes' | 'colegas' | null
  enfoque: 'juridico' | 'legaltech' | 'mixto' | null
  preguntas: string[]
  respuestas: string | null
  estado: EstadoEntrevista
  error: string | null
  created_at: string
}

const KEY_ENTREVISTAS = ['guia-entrevistas'] as const

/** Las que esperan respuesta, se están escribiendo o fallaron (las hechas ya son guías). */
export function useEntrevistasGuia() {
  return useQuery({
    queryKey: KEY_ENTREVISTAS,
    queryFn: async (): Promise<EntrevistaGuia[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).from('guia_entrevistas')
        .select('id, tema, publico, enfoque, preguntas, respuestas, estado, error, created_at')
        .in('estado', ['preguntando', 'redactando', 'error'])
        .gte('created_at', new Date(Date.now() - 14 * 86_400_000).toISOString())
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as EntrevistaGuia[]
    },
    // Mientras se escribe una, se mira cada 15 s (cuando termina pasa a ser una guía «Armándose»).
    refetchInterval: (q) => ((q.state.data as EntrevistaGuia[] | undefined)?.some((e) => e.estado === 'redactando') ? 15_000 : false),
  })
}

export function useGuiaIA() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (body: {
      modo: ModoGuia; guia_id?: string; tema?: string; publico?: 'clientes' | 'colegas'; palabra_clave?: string; instrucciones?: string
      entrevista_id?: string; respuestas?: string; sin_preguntas?: boolean
    }) => {
      const { data, error } = await createClient().functions.invoke('web-notas', { body })
      if (error) {
        const ctx = (error as { context?: unknown }).context
        if (ctx instanceof Response) {
          const msg = await ctx.json().then((j: { error?: string }) => j.error).catch(() => null)
          throw new Error(msg ?? error.message)
        }
        throw new Error('Se cortó la conexión. Si la guía se terminó de redactar, te llega igual por Telegram.')
      }
      return data as {
        ok?: boolean; guia_id?: string; titulo?: string; palabra_clave?: string; enviada?: boolean
        entrevista_id?: string; preguntas?: string[]; escribiendo?: boolean
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: KEY })
      qc.invalidateQueries({ queryKey: KEY_ENTREVISTAS })
    },
  })
}
