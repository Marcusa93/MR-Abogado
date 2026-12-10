import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Clapperboard, FileDown, Loader2, Trash2, Wand2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { CodigoPieza } from '@/components/contenidos/costo-pieza'
import { confirmar } from '@/lib/confirmar'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// Storyboard de un capítulo 3D antes de producirlo (10/12/2026, informe de flujos: hasta hoy solo se aprobaba por
// Telegram y la app no lo mostraba). Mismas acciones que los botones sb_* del bot (reels-fabrica storyboard_*).

interface Storyboard {
  id: string
  contenido_id: string
  estado: 'armando' | 'esperando' | 'corrigiendo' | 'aprobado' | 'descartado' | 'error'
  version: number
  paginas: string[]
  pdf: string | null
  error: string | null
  datos: { g?: { titulo?: string } } | null
}

export function useStoryboards() {
  return useQuery({
    queryKey: ['video-storyboards'],
    queryFn: async () => {
      const { data, error } = await createClient().from('video_storyboards' as never)
        .select('id, contenido_id, estado, version, paginas, pdf, error, datos')
        .in('estado', ['esperando', 'corrigiendo', 'error']).order('created_at')
      if (error) throw error
      return (data ?? []) as unknown as Storyboard[]
    },
    refetchInterval: (q) => ((q.state.data as Storyboard[] | undefined)?.some((s) => s.estado === 'corrigiendo') ? 15_000 : 60_000),
  })
}

// El depósito contenidos-media es privado: las páginas y el PDF van con links firmados por una hora.
function useLinksFirmados(rutas: string[]) {
  return useQuery({
    queryKey: ['storyboard-links', rutas.join('|')],
    enabled: rutas.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await createClient().storage.from('contenidos-media').createSignedUrls(rutas, 3600)
      if (error) throw error
      return Object.fromEntries((data ?? []).map((d) => [d.path ?? '', d.signedUrl])) as Record<string, string>
    },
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

function TarjetaStoryboard({ s }: { s: Storyboard }) {
  const qc = useQueryClient()
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [texto, setTexto] = useState('')
  const [trabajando, setTrabajando] = useState<string | null>(null)
  const ocupado = !!trabajando || s.estado === 'corrigiendo'
  const titulo = s.datos?.g?.titulo || 'Capítulo 3D'
  const { data: links = {} } = useLinksFirmados([...s.paginas, ...(s.pdf ? [s.pdf] : [])])
  const refrescar = () => { qc.invalidateQueries({ queryKey: ['video-storyboards'] }); qc.invalidateQueries({ queryKey: ['contenidos'] }) }

  const correr = async (nombre: string, fn: () => Promise<void>) => {
    setTrabajando(nombre)
    try { await fn() } catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo') } finally { setTrabajando(null); refrescar() }
  }
  const aprobar = () => correr('ok', async () => {
    // La producción sigue en la fábrica aunque se cierre la pantalla.
    void accion('storyboard_aprobar', { storyboard_id: s.id }).catch((e) => toast.error(e instanceof Error ? e.message : 'No se pudo producir'))
    await new Promise((r) => setTimeout(r, 1500))
    toast.success('Aprobado. Se produce y te llega por Telegram cuando esté listo.')
  })
  const corregir = () => correr('cor', async () => {
    if (texto.trim().length < 3) throw new Error('Escribí qué cambiar.')
    void accion('storyboard_corregir', { storyboard_id: s.id, cambio: texto.trim() }).catch((e) => toast.error(e instanceof Error ? e.message : 'No se pudo corregir'))
    await new Promise((r) => setTimeout(r, 1500))
    setCorrigiendo(false); setTexto('')
    toast.success('El director rehace las tomas; el storyboard nuevo aparece acá en unos minutos.')
  })
  const descartar = async () => {
    if (!(await confirmar({ titulo: 'Descartar el capítulo', descripcion: `«${titulo}» no se produce.`, confirmar: 'Descartar', variante: 'danger' }))) return
    await correr('no', async () => { await accion('storyboard_descartar', { storyboard_id: s.id }); toast.success('Descartado.') })
  }

  return (
    <li className="rounded-xl border border-zinc-200 p-3 dark:border-white/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-zinc-900 dark:text-white">{titulo} <CodigoPieza id={s.contenido_id} /></p>
        <span className="text-[11px] text-zinc-500">{s.paginas.length} páginas{s.version > 1 ? ` · versión ${s.version}` : ''}</span>
      </div>
      {s.paginas.length > 0 && (
        <div className="mt-2 flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1">
          {s.paginas.map((p, i) => (
            <a key={p} href={links[p]} target="_blank" rel="noreferrer" className="w-[46%] max-w-[220px] flex-none snap-start">
              <img src={links[p]} alt={`Página ${i + 1} del storyboard`} loading="lazy"
                className="aspect-[1/1.414] w-full rounded-lg border border-zinc-200 bg-white object-cover dark:border-white/10" />
            </a>
          ))}
        </div>
      )}
      {s.error && <p className="mt-2 text-[11.5px] text-rose-700 dark:text-rose-300">{s.error}</p>}
      {s.estado === 'corrigiendo' && <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-zinc-500"><Loader2 className="h-3 w-3 animate-spin" /> Rehaciendo las tomas…</p>}

      {corrigiendo ? (
        <div className="mt-2 space-y-1.5">
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3}
            placeholder="Qué cambiar. Ej.: en la toma 4 que se vea la cara de Martín; la heladera más cerca de la puerta."
            className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[12.5px] dark:border-white/15 dark:bg-zinc-900" />
          <div className="flex gap-2">
            <button type="button" onClick={corregir} disabled={ocupado} className="btn btn-primary btn-sm">
              {trabajando === 'cor' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Pedir el cambio
            </button>
            <button type="button" onClick={() => { setCorrigiendo(false); setTexto('') }} className="btn btn-ghost btn-sm">Cancelar</button>
          </div>
        </div>
      ) : (
        <div className={cn('mt-2.5 flex flex-wrap gap-2', ocupado && 'opacity-70')}>
          <button type="button" onClick={aprobar} disabled={ocupado || s.estado === 'error'} className="btn btn-primary btn-sm">
            {trabajando === 'ok' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Aprobar y producir
          </button>
          <button type="button" onClick={() => setCorrigiendo(true)} disabled={ocupado} className="btn btn-secondary btn-sm"><Wand2 className="h-3.5 w-3.5" /> Corregir</button>
          {s.pdf && links[s.pdf] && <a href={links[s.pdf]} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm"><FileDown className="h-3.5 w-3.5" /> PDF</a>}
          <button type="button" onClick={descartar} disabled={ocupado} className="btn btn-ghost btn-sm"><Trash2 className="h-3.5 w-3.5" /> Descartar</button>
        </div>
      )}
    </li>
  )
}

/** «Storyboards para aprobar»: el capítulo 3D se renderiza recién con este OK. */
export function StoryboardsParaAprobar() {
  const { data: storyboards = [] } = useStoryboards()
  if (!storyboards.length) return null
  return (
    <section id="paso-storyboards" className="space-y-2">
      <div>
        <h3 className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-zinc-900 dark:text-white">
          <Clapperboard className="h-4 w-4" /> Storyboards para aprobar ({storyboards.length})
        </h3>
        <p className="text-[12px] text-zinc-500">Un cuadro por plano, sin gastar en voz ni render. Tocá una página para verla grande.</p>
      </div>
      <ul className="space-y-2">{storyboards.map((s) => <TarjetaStoryboard key={s.id} s={s} />)}</ul>
    </section>
  )
}
