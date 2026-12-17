import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Eye, EyeOff, Loader2, Star } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/use-auth'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Opiniones sobre el estudio (Contenidos › Resultados). Llegan desde marcorossi.com.ar/opinar por ingesta-web
// (tabla opiniones_estudio) y quedan «nuevas» hasta que Marco las publica u oculta. En la web sale solo lo publicado
// que la persona autorizó, con el nombre de pila y la inicial del apellido. Las ve y las cambia dirección (is_admin).
// ─────────────────────────────────────────────────────────────────────────────

type Estado = 'nueva' | 'publicada' | 'oculta'
interface Opinion {
  id: string
  created_at: string
  origen: string
  estrellas: number
  texto: string | null
  nombre: string
  contacto: string | null
  autoriza_publicar: boolean
  estado: Estado
}

const ORIGEN: Record<string, string> = {
  web: 'Web', presencial: 'Oficina (QR)', herramienta: 'Herramienta gratis', consulta: 'Después de una consulta', curso: 'Curso', otro: 'Otro',
}
const LINK_OPINAR = 'https://www.marcorossi.com.ar/opinar'

function useOpiniones() {
  return useQuery({
    queryKey: ['opiniones-estudio'],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).from('opiniones_estudio')
        .select('id, created_at, origen, estrellas, texto, nombre, contacto, autoriza_publicar, estado')
        .order('created_at', { ascending: false }).limit(100)
      if (error) throw error
      return (data ?? []) as Opinion[]
    },
    staleTime: 60_000,
  })
}

function Estrellas({ n }: { n: number }) {
  return (
    <span className="inline-flex" aria-label={`${n} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={cn('h-3.5 w-3.5', i <= n ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600')} />
      ))}
    </span>
  )
}

export function OpinionesEstudio() {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const { data = [], isLoading, error } = useOpiniones()
  const [verTodas, setVerTodas] = useState(false)

  const cambiar = useMutation({
    mutationFn: async ({ id, estado }: { id: string; estado: Estado }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (createClient() as any).from('opiniones_estudio')
        .update({ estado, revisada_por: profile?.id ?? null, revisada_at: new Date().toISOString() }).eq('id', id)
      if (error) throw error
    },
    onSuccess: (_, v) => {
      qc.invalidateQueries({ queryKey: ['opiniones-estudio'] })
      toast.success(v.estado === 'publicada' ? 'Publicada en la web (aparece en unos minutos).' : 'Listo.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (error) return null // sin permiso (no es dirección): no se muestra

  const nuevas = data.filter((o) => o.estado === 'nueva')
  const publicadas = data.filter((o) => o.estado === 'publicada')
  const promedio = data.length ? data.reduce((a, o) => a + o.estrellas, 0) / data.length : 0
  const lista = verTodas ? data : nuevas

  return (
    <div className="app-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Opiniones sobre el estudio</h3>
          <p className="mt-0.5 text-[11.5px] text-zinc-500">
            {isLoading ? 'Cargando…' : data.length
              ? `${data.length} recibidas · promedio ${promedio.toFixed(1)} · ${publicadas.length} en la web · ${nuevas.length} sin revisar`
              : 'Todavía no llegó ninguna. Pasá el link a quien atendiste o dejá el QR en la oficina.'}
          </p>
        </div>
        <button
          onClick={() => navigator.clipboard.writeText(LINK_OPINAR).then(() => toast.success('Link copiado.'))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[12px] font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/5"
        >
          <Copy className="h-3.5 w-3.5" /> Copiar link para pedir opinión
        </button>
      </div>

      {data.length > 0 && (
        <div className="mt-3 flex items-center gap-3 text-[12px]">
          <button onClick={() => setVerTodas(false)} className={cn('font-semibold', !verTodas ? 'text-zinc-900 dark:text-white' : 'text-zinc-500')}>
            Sin revisar ({nuevas.length})
          </button>
          <button onClick={() => setVerTodas(true)} className={cn('font-semibold', verTodas ? 'text-zinc-900 dark:text-white' : 'text-zinc-500')}>
            Todas ({data.length})
          </button>
        </div>
      )}

      {isLoading && <Loader2 className="mt-3 h-4 w-4 animate-spin text-zinc-400" />}
      <ul className="mt-2 divide-y divide-zinc-100 dark:divide-white/5">
        {lista.map((o) => (
          <li key={o.id} className="py-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
              <Estrellas n={o.estrellas} />
              <span className="font-semibold text-zinc-900 dark:text-white">{o.nombre}</span>
              <span className="text-zinc-500">· {ORIGEN[o.origen] ?? o.origen} · {o.created_at.slice(8, 10)}/{o.created_at.slice(5, 7)}</span>
              {o.contacto && <span className="text-zinc-500">· {o.contacto}</span>}
              <span className={cn('rounded px-1.5 py-0.5 text-[10.5px] font-semibold',
                o.estado === 'publicada' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : o.estado === 'oculta' ? 'bg-zinc-500/10 text-zinc-500' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300')}>
                {o.estado === 'publicada' ? 'En la web' : o.estado === 'oculta' ? 'Oculta' : 'Sin revisar'}
              </span>
            </div>
            {o.texto && <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300">{o.texto}</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {o.autoriza_publicar ? (
                o.estado !== 'publicada' && (
                  <button disabled={cambiar.isPending} onClick={() => cambiar.mutate({ id: o.id, estado: 'publicada' })}
                    className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2 py-1 text-[11.5px] font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900">
                    <Eye className="h-3 w-3" /> Publicar en la web
                  </button>
                )
              ) : (
                <span className="text-[11px] text-zinc-500">No autorizó publicarla: queda solo para el estudio.</span>
              )}
              {o.estado !== 'oculta' && (
                <button disabled={cambiar.isPending} onClick={() => cambiar.mutate({ id: o.id, estado: 'oculta' })}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11.5px] font-semibold text-zinc-600 disabled:opacity-50 dark:border-white/10 dark:text-zinc-300">
                  <EyeOff className="h-3 w-3" /> {o.estado === 'publicada' ? 'Sacar de la web' : 'Archivar'}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!isLoading && data.length > 0 && !lista.length && (
        <p className="mt-2 text-[12px] text-zinc-500">No hay opiniones sin revisar.</p>
      )}
      <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">
        Antes de publicar, fijate que no cuente datos del caso: el secreto profesional también cuida lo que el cliente escribe.
        En la web sale el nombre de pila y la inicial del apellido.
      </p>
    </div>
  )
}
