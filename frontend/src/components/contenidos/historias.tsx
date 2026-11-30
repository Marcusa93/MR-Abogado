import { useState } from 'react'
import { Loader2, Mic, Smartphone, X } from 'lucide-react'
import { useHacerHistoria } from '@/hooks/use-contenidos'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// "Historia": de un texto corto a una historia de Instagram con la marca del estudio.
// La IA escribe la placa (y la locución si va con voz), Pixabay pone el video de fondo y la
// fábrica de contenidos de la VPS arma el video. Edge function: reels-fabrica (action 'historia').
// ─────────────────────────────────────────────────────────────────────────────

const EJEMPLOS = [
  'Subí una historia diciendo que somos especialistas en jubilaciones y pensiones.',
  'Actualizamos honorarios profesionales: consulta verbal $ 400.000, consulta escrita $ 800.000.',
  'Si te despidieron, tenés 2 años para reclamar la indemnización (art. 256, Ley de Contrato de Trabajo).',
]

export function HacerHistoriaDialog({ onClose }: { onClose: () => void }) {
  const hacer = useHacerHistoria()
  const [texto, setTexto] = useState('')
  const [conVoz, setConVoz] = useState(false)
  const busy = hacer.isPending

  const crear = () => {
    const t = texto.trim()
    if (t.length < 15) { toast.error('Escribí al menos una frase con lo que querés decir.'); return }
    hacer.mutate({ texto: t, conVoz }, {
      onSuccess: (r) => {
        toast.success(`«${r.textos.titulo}»: la fábrica la está armando. En un par de minutos te llega por Telegram y queda en Contenidos.`)
        onClose()
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo crear la historia'),
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm sm:items-center sm:p-4" onClick={busy ? undefined : onClose}>
      <div className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[var(--popover)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-[var(--brand-accent)]" />
            <h2 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-white">Crear historia</h2>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="Cerrar" className="btn btn-ghost btn-icon border-transparent">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
            Escribí qué querés contar: un dato jurídico o un aviso del estudio. La IA arma la placa con la marca del
            estudio sobre un video de fondo. Queda como borrador para revisar y te llega por Telegram.
          </p>

          <div className="space-y-1.5">
            <label htmlFor="historia-texto" className="block text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
              Qué querés decir
            </label>
            <textarea
              id="historia-texto"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={4}
              maxLength={2000}
              disabled={busy}
              className="field"
              placeholder="Por ejemplo: actualizamos honorarios, consulta verbal $ 400.000 y escrita $ 800.000"
            />
            <div className="flex flex-wrap gap-1.5">
              {EJEMPLOS.map((e) => (
                <button
                  key={e}
                  type="button"
                  disabled={busy}
                  onClick={() => setTexto(e)}
                  className="rounded-full border border-zinc-200 px-2.5 py-1 text-left text-[11px] text-zinc-600 hover:bg-zinc-50 disabled:opacity-60 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.04]"
                >
                  {e.length > 48 ? `${e.slice(0, 46)}…` : e}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500">La IA usa solo lo que escribas: no agrega plazos, montos ni artículos.</p>
          </div>

          <label className={cn(
            'flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 transition-colors',
            conVoz ? 'border-cyan-500/40 bg-cyan-500/10' : 'border-zinc-200 hover:bg-zinc-50 dark:border-white/10 dark:hover:bg-white/[0.04]',
          )}>
            <input type="checkbox" checked={conVoz} onChange={(e) => setConVoz(e.target.checked)} disabled={busy} className="h-4 w-4 accent-cyan-600" />
            <Mic className={cn('h-4 w-4 shrink-0', conVoz ? 'text-cyan-700 dark:text-cyan-300' : 'text-zinc-500')} />
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-zinc-900 dark:text-white">Con voz</p>
              <p className="text-[11px] text-zinc-500">La lee Daniela, voz argentina. La historia dura lo que dure la locución.</p>
            </div>
          </label>
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-200 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/[0.08] sm:pb-4">
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-ghost border-transparent">Cancelar</button>
          <button type="button" onClick={crear} disabled={busy || texto.trim().length < 15} className="btn btn-primary">
            {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Escribiendo…</> : <><Smartphone className="h-4 w-4" /> Crear historia</>}
          </button>
        </div>
      </div>
    </div>
  )
}
