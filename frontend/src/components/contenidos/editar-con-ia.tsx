// Editar con IA: Marco escribe qué cambiar («más humano: aunque lo procese la IA, lo que tengo en cuenta es…») o toca un
// atajo, y la IA reescribe el texto (linkedin-publish app 'reescribir'; LinkedIn con la voz de Marco, el resto con las
// reglas del copy). No guarda: el texto nuevo queda en el campo para revisarlo, y «Deshacer» vuelve al anterior.
import { useState } from 'react'
import { Loader2, Sparkles, Undo2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { toast } from '@/stores/toast-store'

const ATAJOS = ['Más humano y personal', 'Más corto', 'Más claro para alguien sin formación jurídica', 'Otro comienzo, que enganche más']

export function EditarConIA({ red, cuerpo, hashtags, contenidoId, onCambio }: {
  red: string
  cuerpo: string
  hashtags?: string | null
  contenidoId?: string | null
  /** El texto nuevo (y los hashtags, si la IA los cambió). */
  onCambio: (cuerpo: string, hashtags: string[] | null) => void
}) {
  const [instrucciones, setInstrucciones] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [anterior, setAnterior] = useState<{ cuerpo: string; hashtags: string | null } | null>(null)

  const pedir = async (texto: string) => {
    if (cuerpo.trim().length < 10) { toast.error('Primero tiene que haber un texto'); return }
    if (texto.trim().length < 3) { toast.error('Contale a la IA qué cambiar'); return }
    setTrabajando(true)
    try {
      const { data, error } = await createClient().functions.invoke('linkedin-publish', {
        body: { app: 'reescribir', red, cuerpo, instrucciones: texto.trim(), hashtags: hashtags ?? undefined, contenido_id: contenidoId ?? undefined },
      })
      if (error) {
        const ctx = (error as { context?: unknown }).context
        const msg = ctx instanceof Response ? await ctx.json().then((j: { error?: string }) => j.error).catch(() => null) : null
        throw new Error(msg ?? error.message)
      }
      const r = data as { cuerpo?: string; hashtags?: string[] }
      if (!r.cuerpo) throw new Error('La IA no devolvió el texto')
      setAnterior({ cuerpo, hashtags: hashtags ?? null })
      onCambio(r.cuerpo, r.hashtags?.length ? r.hashtags : null)
      setInstrucciones('')
      toast.success('Listo: revisalo y guardá si te gusta')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo reescribir')
    } finally {
      setTrabajando(false)
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-cyan-500/25 bg-cyan-500/[0.04] p-3">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-cyan-800 dark:text-cyan-300">
        <Sparkles className="h-3.5 w-3.5" /> Editar con IA
      </div>
      <textarea
        value={instrucciones} onChange={(e) => setInstrucciones(e.target.value)} rows={2} disabled={trabajando}
        placeholder="Qué cambiar o hacia dónde llevarlo. Ej.: más humano; aunque lo procese la IA, lo que tengo en cuenta es el trato con cada cliente…"
        className="field text-[13px]"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {ATAJOS.map((a) => (
          <button key={a} type="button" onClick={() => pedir(a)} disabled={trabajando} className="chip text-[11px] disabled:opacity-50">{a}</button>
        ))}
        <span className="ml-auto flex gap-1.5">
          {anterior && !trabajando && (
            <button type="button" onClick={() => { onCambio(anterior.cuerpo, anterior.hashtags ? anterior.hashtags.split(/\s+/).filter(Boolean) : null); setAnterior(null) }} className="btn btn-ghost btn-sm">
              <Undo2 className="h-3.5 w-3.5" /> Deshacer
            </button>
          )}
          <button type="button" onClick={() => pedir(instrucciones)} disabled={trabajando || instrucciones.trim().length < 3} className="btn btn-primary btn-sm">
            {trabajando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Reescribir
          </button>
        </span>
      </div>
    </div>
  )
}
