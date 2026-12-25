// «Recepción de la web»: lo que la persona contó en marcorossi.com.ar/contanos-tu-caso (tabla recepciones_web).
// El WhatsApp lo escribió la persona: queda «sin confirmar» hasta que llega el código desde ese número y alguien del
// equipo lo marca. Los audios están en Documentos adjuntos.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, ChevronDown, Loader2, MessagesSquare } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

interface RecepcionWeb {
  id: string
  created_at: string
  codigo: string
  nombre: string
  telefono: string
  mensajes: { role: 'user' | 'assistant'; content: string }[]
  completa_at: string | null
  confirmado_at: string | null
}

export function RecepcionesWeb({ consultaId }: { consultaId: string }) {
  const supabase = createClient()
  const { data: recepciones = [] } = useQuery({
    queryKey: ['recepciones-web', consultaId],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).from('recepciones_web')
        .select('id, created_at, codigo, nombre, telefono, mensajes, completa_at, confirmado_at')
        .eq('consulta_id', consultaId).order('created_at', { ascending: false })
      if (error) throw error
      return data as RecepcionWeb[]
    },
  })
  return <>{recepciones.map((r) => <Recepcion key={r.id} r={r} consultaId={consultaId} />)}</>
}

function Recepcion({ r, consultaId }: { r: RecepcionWeb; consultaId: string }) {
  const supabase = createClient()
  const qc = useQueryClient()
  const [abierta, setAbierta] = useState(false)
  const confirmar = useMutation({
    mutationFn: async (si: boolean) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc('recepcion_confirmar', { p_id: r.id, p_confirmar: si })
      if (error) throw error
    },
    onSuccess: (_d, si) => {
      toast.success(si ? 'Número confirmado' : 'Quedó sin confirmar')
      void qc.invalidateQueries({ queryKey: ['recepciones-web', consultaId] })
    },
    onError: () => toast.error('No se pudo guardar'),
  })

  return (
    <div className="app-card space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <MessagesSquare className="h-4 w-4 shrink-0" /> Recepción de la web
          </h2>
          <p className="mt-1 text-[13px] text-zinc-600 dark:text-zinc-400">
            {r.nombre} · <span className="tabular-nums">{r.telefono}</span>
            {!r.completa_at && ' · No terminó la conversación'}
          </p>
        </div>
        {r.confirmado_at ? (
          <button type="button" onClick={() => confirmar.mutate(false)} disabled={confirmar.isPending} title="Tocá para volver a «sin confirmar»"
            className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700 dark:text-emerald-400">
            <BadgeCheck className="h-4 w-4" /> Número confirmado
          </button>
        ) : (
          <button type="button" onClick={() => confirmar.mutate(true)} disabled={confirmar.isPending} className="btn btn-secondary">
            {confirmar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />} Marcar confirmado
          </button>
        )}
      </div>
      {!r.confirmado_at && (
        <p className="text-[13px] text-zinc-600 dark:text-zinc-400">
          Número sin confirmar. Marcalo cuando llegue al WhatsApp del estudio el código <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{r.codigo}</strong> desde ese mismo número.
        </p>
      )}
      <button type="button" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}
        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-cyan-700 dark:text-cyan-400">
        <ChevronDown className={cn('h-4 w-4 transition-transform', abierta && 'rotate-180')} /> {abierta ? 'Ocultar' : 'Ver'} la conversación
      </button>
      {abierta && (
        <div className="space-y-3 border-t border-zinc-200/70 pt-3 text-[13.5px] dark:border-white/[0.06]">
          {r.mensajes.map((m, i) => (
            <div key={i}>
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{m.role === 'user' ? r.nombre : 'Asistente'}</p>
              <p className="whitespace-pre-line break-words text-zinc-800 dark:text-zinc-200">{m.content}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
