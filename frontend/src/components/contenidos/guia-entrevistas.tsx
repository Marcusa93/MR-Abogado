import { confirmar } from '@/lib/confirmar'
// Entrevista antes de escribir una guía: la IA le hace a Marco de 3 a 5 preguntas para que la guía salga con su mirada
// (las mismas le llegan por Telegram; lo que conteste primero, ahí o acá, es lo que vale). Con las respuestas, o sin
// ellas, web-notas la escribe con el modelo más fuerte y la manda a dibujar.
import { useState } from 'react'
import { Loader2, MessageCircleQuestion, PenLine, X } from 'lucide-react'
import { toast } from '@/stores/toast-store'
import { DictarBoton } from '@/components/shared/dictar-boton'
import { type EntrevistaGuia, useEntrevistasGuia, useGuiaIA } from '@/hooks/use-guias'

const ENFOQUE: Record<string, string> = { juridico: 'Jurídica', legaltech: 'Legaltech', mixto: 'Jurídica y legaltech' }

function Tarjeta({ e }: { e: EntrevistaGuia }) {
  const ia = useGuiaIA()
  const [respuestas, setRespuestas] = useState(e.respuestas ?? '')

  const escribir = (conRespuestas: boolean) => {
    if (conRespuestas && respuestas.trim().length < 5) { toast.error('Contestá algo, o elegí «Escribila sin responder»'); return }
    ia.mutate({ modo: 'guia_responder', entrevista_id: e.id, respuestas: conRespuestas ? respuestas.trim() : '' }, {
      onSuccess: () => toast.success('La escribo. Aparece abajo como «Armándose» y te llega por Telegram para revisar.'),
      onError: (err) => toast.error(err instanceof Error ? err.message : 'No se pudo'),
    })
  }
  const cancelar = async () => {
    if (!(await confirmar({ descripcion: `¿Cancelar la guía sobre «${e.tema.slice(0, 80)}»?`, confirmar: 'Cancelar la guía', cancelar: 'Volver' }))) return
    ia.mutate({ modo: 'guia_cancelar', entrevista_id: e.id }, {
      onSuccess: () => toast.success('Cancelada'),
      onError: (err) => toast.error(err instanceof Error ? err.message : 'No se pudo'),
    })
  }

  return (
    <article className="app-card space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500">
            {e.enfoque ? ENFOQUE[e.enfoque] : 'Guía'}{e.publico ? ` · para ${e.publico}` : ''}
          </p>
          <h3 className="text-sm font-bold leading-snug">{e.tema}</h3>
        </div>
        {e.estado !== 'redactando' && (
          <button onClick={cancelar} disabled={ia.isPending} className="btn btn-ghost btn-sm" title="Cancelar">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {e.estado === 'redactando' ? (
        <p className="flex items-center gap-2 text-[12.5px] text-zinc-600 dark:text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Escribiéndola{e.respuestas ? ' con tus respuestas' : ''}. Tarda uno o dos minutos.
        </p>
      ) : (
        <>
          {e.estado === 'error' && e.error && <p className="text-xs text-red-600">No se pudo escribir: {e.error}</p>}
          {e.preguntas.length > 0 && (
            <ol className="list-decimal space-y-1 pl-5 text-[13px] text-zinc-800 dark:text-zinc-200">
              {e.preguntas.map((p, i) => <li key={i}>{p}</li>)}
            </ol>
          )}
          <textarea
            value={respuestas} onChange={(ev) => setRespuestas(ev.target.value)} rows={5} className="field w-full"
            placeholder="Contestá todas juntas y como te salga: tu experiencia, cómo lo hacés vos, el prompt que usás, el error que más ves. Las que no quieras, salteálas."
          />
          <div className="flex flex-wrap items-center gap-2">
            <DictarBoton onTexto={(t) => setRespuestas((r) => (r.trim() ? `${r.trim()}\n\n${t}` : t))} disabled={ia.isPending} />
            <div className="ml-auto flex flex-wrap gap-2">
              <button onClick={() => escribir(false)} disabled={ia.isPending} className="btn btn-ghost btn-sm">
                Escribila sin responder
              </button>
              <button onClick={() => escribir(true)} disabled={ia.isPending} className="btn btn-primary btn-sm">
                {ia.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PenLine className="h-3.5 w-3.5" />} Escribir la guía
              </button>
            </div>
          </div>
        </>
      )}
    </article>
  )
}

export function EntrevistasGuia() {
  const { data: entrevistas = [] } = useEntrevistasGuia()
  if (!entrevistas.length) return null
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <MessageCircleQuestion className="h-5 w-5 text-[var(--brand-accent)]" />
        <h2 className="text-sm font-bold">Preguntas antes de escribir</h2>
        <span className="text-xs text-zinc-500">También te llegaron por Telegram: respondé donde te quede cómodo.</span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {entrevistas.map((e) => <Tarjeta key={e.id} e={e} />)}
      </div>
    </section>
  )
}
