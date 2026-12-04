import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { parseMentions } from '@/lib/utils/mentions'
import { useAuthStore } from '@/stores/auth-store'
import { enviarOEncolar, esEncolado, registrarEjecutor } from '@/lib/cola-envios'
import type { Tables } from '@/types/database.types'

export type NotaWithAuthor = Tables<'expediente_notas'> & {
  author: Pick<Tables<'profiles'>, 'id' | 'nombre' | 'apellido' | 'rol'> | null
}

export const notasKeys = {
  all: ['notas'] as const,
  list: (expedienteId: string) => ['notas', expedienteId] as const,
}

export function useNotas(expedienteId: string) {
  const supabase = createClient()

  return useQuery({
    queryKey: notasKeys.list(expedienteId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('expediente_notas')
        .select('*, author:profiles!expediente_notas_created_by_fkey(id, nombre, apellido, rol)')
        .eq('expediente_id', expedienteId)
        .order('created_at', { ascending: false })

      if (error) throw error
      return (data ?? []) as unknown as NotaWithAuthor[]
    },
    staleTime: 30_000,
    enabled: !!expedienteId,
  })
}

export function useDeleteNota() {
  const supabase = createClient()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ notaId, expedienteId }: { notaId: string; expedienteId: string }) => {
      const { error } = await supabase
        .from('expediente_notas')
        .update({ eliminada: true, eliminada_at: new Date().toISOString() })
        .eq('id', notaId)

      if (error) throw error
      return { expedienteId }
    },
    onSuccess: ({ expedienteId }) => {
      queryClient.invalidateQueries({ queryKey: notasKeys.list(expedienteId) })
      queryClient.invalidateQueries({
        queryKey: ['expedientes', 'detail', expedienteId],
      })
    },
  })
}

interface CreateNotaInput {
  expediente_id: string
  contenido: string
  es_privada?: boolean
}

type AutorNota = { id: string; nombre: string | null; apellido: string | null } | null

// Alta de una nota: lo mismo con señal y al enviar lo que quedó pendiente sin señal (lib/cola-envios).
async function insertarNota(input: CreateNotaInput & { id: string }, autor: AutorNota) {
  const { data, error } = await createClient()
    .from('expediente_notas')
    .insert({
      id: input.id,
      expediente_id: input.expediente_id,
      contenido: input.contenido,
      es_privada: input.es_privada ?? false,
      created_by: autor?.id ?? '',
    })
    .select()
    .single()
  if (error) throw error
  return data
}

/** Alertas a los mencionados con @ (el trigger de alertas manda push y mail). */
async function avisarMenciones(data: Tables<'expediente_notas'>, autor: AutorNota): Promise<boolean> {
  const mentions = parseMentions(data.contenido).filter((m) => m.userId !== autor?.id)
  if (!mentions.length) return false
  const authorName = autor ? `${autor.nombre} ${autor.apellido}` : 'Alguien'
  await createClient().from('alertas').insert(mentions.map((m) => ({
    tipo: 'MENCION' as const,
    titulo: `${authorName} te mencionó en una nota`,
    mensaje: data.contenido.substring(0, 200),
    expediente_id: data.expediente_id,
    usuario_id: m.userId,
    link: `/expedientes/${data.expediente_id}`,
    payload: { nota_id: data.id },
  })) as never)
  return true
}

registrarEjecutor('crear-nota', async (p) => {
  const { input, autor } = p as { input: CreateNotaInput & { id: string }; autor: AutorNota }
  await avisarMenciones(await insertarNota(input, autor), autor)
})

export function useCreateNota() {
  const queryClient = useQueryClient()
  const profile = useAuthStore((s) => s.profile)
  const autor: AutorNota = profile ? { id: profile.id, nombre: profile.nombre, apellido: profile.apellido } : null

  return useMutation({
    networkMode: 'always',
    mutationFn: async (datos: CreateNotaInput) => {
      const input = { ...datos, id: crypto.randomUUID() }
      return enviarOEncolar('crear-nota', 'Nota del expediente', { input, autor }, () => insertarNota(input, autor))
    },
    onSuccess: async (data) => {
      if (esEncolado(data)) return
      queryClient.invalidateQueries({ queryKey: notasKeys.list(data.expediente_id) })
      queryClient.invalidateQueries({ queryKey: ['expedientes', 'detail', data.expediente_id] })
      if (await avisarMenciones(data, autor)) queryClient.invalidateQueries({ queryKey: ['alertas'] })
    },
  })
}
