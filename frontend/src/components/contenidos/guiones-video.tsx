import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, FileText, Loader2, Pencil, Trash2, Wand2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { CodigoPieza } from '@/components/contenidos/costo-pieza'
import { confirmar } from '@/lib/confirmar'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// Guion de un video antes de producirlo (06/12/2026): reels-fabrica lo escribe y lo audita, y recién con el OK de Marco
// gasta en voz, 3D y render. Lo mismo que los botones vg_* del bot de contenidos (_shared/guion-video.ts).

interface GuionVideo {
  id: string
  contenido_id: string
  estado: 'esperando' | 'corrigiendo' | 'aprobado' | 'descartado' | 'error'
  version: number
  guion: { titulo: string; escenas: { locucion: string }[]; caption: string; por_que: string }
  auditoria: { auditoria?: { frase_central?: string } } | null
  error: string | null
}

export function useGuionesVideo() {
  return useQuery({
    queryKey: ['video-guiones'],
    queryFn: async () => {
      const { data, error } = await createClient().from('video_guiones' as never)
        .select('id, contenido_id, estado, version, guion, auditoria, error')
        .in('estado', ['esperando', 'corrigiendo', 'error']).order('created_at')
      if (error) throw error
      return (data ?? []) as unknown as GuionVideo[]
    },
    refetchInterval: (q) => ((q.state.data as GuionVideo[] | undefined)?.some((g) => g.estado === 'corrigiendo') ? 10_000 : 60_000),
  })
}

async function accion(action: string, body: Record<string, unknown>) {
  const { data, error } = await createClient().functions.invoke('reels-fabrica', { body: { action, ...body } })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const det = ctx ? ((await ctx.json().catch(() => ({}))) as { error?: string }).error : null
    throw new Error(det ?? error.message)
  }
  return data as Record<string, unknown>
}

const segundos = (g: GuionVideo['guion']) =>
  Math.round(g.escenas.map((e) => e.locucion.trim().split(/\s+/).filter(Boolean).length).reduce((a, b) => a + b, 0) / 2.6)

function TarjetaGuion({ g }: { g: GuionVideo }) {
  const qc = useQueryClient()
  const [modo, setModo] = useState<null | 'ia' | 'mano'>(null)
  const [texto, setTexto] = useState('')
  const [trabajando, setTrabajando] = useState<string | null>(null)
  const ocupado = !!trabajando || g.estado === 'corrigiendo'
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['video-guiones'] }); qc.invalidateQueries({ queryKey: ['contenidos'] }) }

  const correr = async (nombre: string, fn: () => Promise<void>) => {
    setTrabajando(nombre)
    try { await fn() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo') } finally { setTrabajando(null); refrescar() }
  }
  const aprobar = () => correr('ok', async () => {
    // La producción sigue en la fábrica aunque se cierre la pantalla.
    void accion('guion_aprobar', { guion_id: g.id }).catch((e) => toast.error(e instanceof Error ? e.message : 'No se pudo producir'))
    await new Promise((r) => setTimeout(r, 1500))
    toast.success('Aprobado. Se produce y te llega por Telegram cuando esté listo.')
  })
  const corregir = () => correr('cor', async () => {
    const cambio = modo === 'mano' ? texto : texto.trim()
    if (cambio.trim().length < 3) throw new Error('Escribí qué cambiar.')
    const r = await accion('guion_corregir', { guion_id: g.id, cambio })
    setModo(null); setTexto('')
    toast.success(r.manual ? 'Cambios aplicados.' : 'Corrigiendo con IA; la versión nueva aparece acá y te llega por Telegram.')
  })
  const descartar = async () => {
    if (!(await confirmar({ titulo: 'Descartar el guion', descripcion: `«${g.guion.titulo}» no se produce.`, confirmar: 'Descartar', variante: 'danger' }))) return
    await correr('no', async () => { await accion('guion_descartar', { guion_id: g.id }); toast.success('Descartado.') })
  }
  const textoEditable = () => [`Título: ${g.guion.titulo}`, ...g.guion.escenas.map((e, i) => `${i + 1}. ${e.locucion.trim()}`)].join('\n')

  return (
    <li className="rounded-xl border border-zinc-200 p-3 dark:border-white/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-zinc-900 dark:text-white">{g.guion.titulo} <CodigoPieza id={g.contenido_id} /></p>
        <span className="text-[11px] text-zinc-500">{g.guion.escenas.length} escenas · unos {segundos(g.guion)} s{g.version > 1 ? ` · versión ${g.version}` : ''}</span>
      </div>
      {g.guion.por_que && <p className="mt-1 text-[12px] text-zinc-600 dark:text-zinc-300"><b>Objetivo:</b> {g.guion.por_que}</p>}
      {g.auditoria?.auditoria?.frase_central && <p className="text-[12px] text-zinc-600 dark:text-zinc-300"><b>Frase central:</b> {g.auditoria.auditoria.frase_central}</p>}
      <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-[12.5px] text-zinc-800 dark:text-zinc-200">
        {g.guion.escenas.map((e, i) => <li key={i}>{e.locucion}</li>)}
      </ol>
      {g.error && <p className="mt-2 text-[11.5px] text-rose-700 dark:text-rose-300">{g.error}</p>}
      {g.estado === 'corrigiendo' && <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-zinc-500"><Loader2 className="h-3 w-3 animate-spin" /> Corrigiendo con IA…</p>}

      {modo && (
        <div className="mt-2 space-y-1.5">
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={modo === 'mano' ? Math.min(14, g.guion.escenas.length + 3) : 3}
            placeholder={modo === 'ia' ? 'Qué cambiar. Ej.: al final, que diga que si Defensa del Consumidor no funciona, iniciamos un juicio por daños y perjuicios.' : ''}
            className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[12.5px] dark:border-white/15 dark:bg-zinc-900" />
          <div className="flex gap-2">
            <button type="button" onClick={corregir} disabled={ocupado} className="btn btn-primary btn-sm">
              {trabajando === 'cor' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              {modo === 'ia' ? 'Pedir el cambio' : 'Guardar mi versión'}
            </button>
            <button type="button" onClick={() => { setModo(null); setTexto('') }} className="btn btn-ghost btn-sm">Cancelar</button>
          </div>
        </div>
      )}

      {!modo && (
        <div className={cn('mt-2.5 flex flex-wrap gap-2', ocupado && 'opacity-70')}>
          <button type="button" onClick={aprobar} disabled={ocupado} className="btn btn-primary btn-sm">
            {trabajando === 'ok' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Aprobar y producir
          </button>
          <button type="button" onClick={() => setModo('ia')} disabled={ocupado} className="btn btn-secondary btn-sm"><Wand2 className="h-3.5 w-3.5" /> Corregir con IA</button>
          <button type="button" onClick={() => { setModo('mano'); setTexto(textoEditable()) }} disabled={ocupado} className="btn btn-secondary btn-sm"><Pencil className="h-3.5 w-3.5" /> Editar yo</button>
          <button type="button" onClick={descartar} disabled={ocupado} className="btn btn-ghost btn-sm"><Trash2 className="h-3.5 w-3.5" /> Descartar</button>
        </div>
      )}
    </li>
  )
}

/** «Guiones para aprobar»: nada se produce (voz, 3D, render) sin el OK del guion. */
export function GuionesParaAprobar() {
  const { data: guiones = [] } = useGuionesVideo()
  if (!guiones.length) return null
  return (
    <section id="paso-guiones" className="space-y-2">
      <div>
        <h3 className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-zinc-900 dark:text-white">
          <FileText className="h-4 w-4" /> Guiones para aprobar ({guiones.length})
        </h3>
        <p className="text-[12px] text-zinc-500">Todavía no se gastó en voz ni video. Aprobalo, pedí cambios (con IA o a mano) o descartalo.</p>
      </div>
      <ul className="space-y-2">{guiones.map((g) => <TarjetaGuion key={g.id} g={g} />)}</ul>
    </section>
  )
}
