// Contenido desde un caso del estudio (10/12/2026, pedido de Marco). Tres pasos a la vista: 1 elegís el expediente y
// la actuación (o pegás el texto), 2 la IA la cuenta sin datos de nadie y vos la revisás, 3 se arma la pieza con el
// diálogo de siempre (HacerPiezaDialog). La lectura respeta los permisos del expediente (reels-fabrica `caso_anonimo`,
// _shared/caso-anonimo.ts). Desde una actuación se llega con /contenidos?tab=crear&actuacion=<id>.
import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Check, FileText, FolderOpen, Loader2, Search, ShieldCheck, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useExpedientes } from '@/hooks/use-expedientes'
import { fnErr } from '@/hooks/use-contenidos'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

interface Fuente { tipo: 'movimiento' | 'adjunto'; id: string; titulo: string; fecha: string | null; detalle: string }
interface Respuesta { material: string; area: string; titulo: string; quitados: string[]; alertas: string[]; tapados: string[]; origen: string }

/** El texto que va al diálogo de la pieza: el caso sin datos y el pedido de Marco. */
export function textoDelCaso(material: string, pedido: string): string {
  const p = pedido.trim()
  return `Caso real del estudio, contado sin datos de nadie (no lo presentes como inventado ni agregues datos):\n\n${material.trim()}` +
    (p ? `\n\nLo que pido para esta pieza: ${p}` : '')
}

function useFuentes(expedienteId: string | null) {
  return useQuery({
    queryKey: ['caso-fuentes', expedienteId],
    enabled: !!expedienteId,
    queryFn: async (): Promise<Fuente[]> => {
      const db = createClient()
      const [m, a] = await Promise.all([
        db.from('sae_movements').select('id, fecha, titulo, tipo_movimiento, cuerpo, tiene_documentos')
          .eq('expediente_id', expedienteId!).order('fecha', { ascending: false }).limit(40),
        db.from('adjuntos').select('id, nombre_archivo, created_at')
          .eq('expediente_id', expedienteId!).is('deleted_at', null).not('ai_full_text' as 'id', 'is', null)
          .order('created_at', { ascending: false }).limit(20),
      ])
      const movs = ((m.data ?? []) as { id: string; fecha: string | null; titulo: string | null; tipo_movimiento: string | null; cuerpo: string | null; tiene_documentos: boolean | null }[])
        .filter((x) => (x.cuerpo?.trim().length ?? 0) > 80 || x.tiene_documentos)
        .map((x): Fuente => ({ tipo: 'movimiento', id: x.id, titulo: x.titulo || 'Actuación', fecha: x.fecha, detalle: x.tipo_movimiento ?? 'actuación' }))
      const adj = ((a.data ?? []) as { id: string; nombre_archivo: string; created_at: string }[])
        .map((x): Fuente => ({ tipo: 'adjunto', id: x.id, titulo: x.nombre_archivo, fecha: x.created_at, detalle: 'documento' }))
      return [...movs, ...adj]
    },
  })
}

/** Para el link desde una actuación: con qué expediente y título arrancar. */
function useActuacion(id: string | null) {
  return useQuery({
    queryKey: ['caso-actuacion', id],
    enabled: !!id,
    queryFn: async () => {
      const db = createClient()
      const { data } = await db.from('sae_movements').select('id, expediente_id, titulo, fecha, tipo_movimiento').eq('id', id!).maybeSingle()
      const m = data as { id: string; expediente_id: string; titulo: string | null; fecha: string | null; tipo_movimiento: string | null } | null
      if (!m) return null
      const { data: e } = await db.from('expedientes').select('caratula').eq('id', m.expediente_id).maybeSingle()
      return { ...m, caratula: (e as { caratula: string | null } | null)?.caratula ?? '' }
    },
  })
}

const fecha = (f: string | null) => f ? new Date(f.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export function DesdeUnCasoDialog({ actuacionInicial, onListo, onClose }: {
  actuacionInicial?: string | null
  /** Con el texto revisado: el padre abre el diálogo de la pieza. */
  onListo: (texto: string) => void
  onClose: () => void
}) {
  const [buscar, setBuscar] = useState('')
  const [expediente, setExpediente] = useState<{ id: string; caratula: string } | null>(null)
  const [fuente, setFuente] = useState<Fuente | null>(null)
  const [pegado, setPegado] = useState('')
  const [pegar, setPegar] = useState(false)
  const [pedido, setPedido] = useState('')
  const [resultado, setResultado] = useState<Respuesta | null>(null)
  const [material, setMaterial] = useState('')

  const inicial = useActuacion(actuacionInicial ?? null)
  useEffect(() => {
    const a = inicial.data
    if (!a || expediente) return
    setExpediente({ id: a.expediente_id, caratula: a.caratula })
    setFuente({ tipo: 'movimiento', id: a.id, titulo: a.titulo || 'Actuación', fecha: a.fecha, detalle: a.tipo_movimiento ?? 'actuación' })
  }, [inicial.data, expediente])

  const lista = useExpedientes({ search: buscar.trim() || null, pageSize: 6, sortBy: 'updated_at', sortOrder: 'desc' })
  const fuentes = useFuentes(expediente?.id ?? null)

  const contar = useMutation({
    mutationFn: async () => {
      const body = pegar
        ? { action: 'caso_anonimo', texto: pegado, expediente_id: expediente?.id }
        : fuente?.tipo === 'adjunto'
          ? { action: 'caso_anonimo', adjunto_id: fuente.id }
          : { action: 'caso_anonimo', movement_id: fuente?.id }
      const { data, error } = await createClient().functions.invoke('reels-fabrica', { body })
      if (error) throw await fnErr(error)
      if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
      return data as Respuesta
    },
    onSuccess: (r) => { setResultado(r); setMaterial(r.material) },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo leer la actuación'),
  })

  const paso = resultado ? 2 : 1
  const puedeContar = pegar ? pegado.trim().length >= 80 : !!fuente

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Contenido desde un caso del estudio">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl dark:bg-[#0f1a2b]">
        <header className="flex items-start justify-between gap-3 border-b border-zinc-200 p-4 dark:border-white/10">
          <div>
            <h2 className="text-base font-bold text-zinc-900 dark:text-white">Desde un caso del estudio</h2>
            <ol className="mt-2 flex flex-wrap gap-1.5 text-[11.5px] font-semibold">
              {['Elegí la actuación', 'Revisá el caso sin datos', 'Armá la pieza'].map((t, i) => (
                <li key={t} className={cn('rounded-full px-2.5 py-0.5',
                  i + 1 === paso ? 'bg-cyan-500 text-white' : i + 1 < paso ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-zinc-100 text-zinc-500 dark:bg-white/5')}>
                  {i + 1 < paso && <Check className="-mt-0.5 mr-1 inline h-3 w-3" />}{i + 1}. {t}
                </li>
              ))}
            </ol>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-1.5 hover:bg-zinc-100 dark:hover:bg-white/10"><X className="h-5 w-5" /></button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {paso === 1 && (
            <>
              {!expediente ? (
                <section className="space-y-2">
                  <label className="text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-300" htmlFor="caso-buscar">Expediente</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-400" />
                    <input id="caso-buscar" value={buscar} onChange={(e) => setBuscar(e.target.value)} autoFocus
                      placeholder="Carátula o número" className="w-full rounded-lg border border-zinc-300 bg-transparent py-2 pl-8 pr-3 text-sm dark:border-white/15" />
                  </div>
                  <ul className="space-y-1">
                    {(lista.data?.data ?? []).map((e) => (
                      <li key={e.id}>
                        <button type="button" onClick={() => setExpediente({ id: e.id, caratula: e.caratula ?? e.numero ?? '' })}
                          className="flex w-full items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-left text-[13px] hover:border-cyan-500/60 dark:border-white/10">
                          <FolderOpen className="h-4 w-4 flex-none text-cyan-600" />
                          <span className="min-w-0 flex-1 truncate">{e.caratula ?? e.numero}</span>
                          {e.fuero && <span className="text-[11px] text-zinc-500">{e.fuero}</span>}
                        </button>
                      </li>
                    ))}
                    {lista.isLoading && <li className="text-xs text-zinc-500">Buscando…</li>}
                  </ul>
                  <button type="button" onClick={() => { setPegar(true); setExpediente({ id: '', caratula: 'Texto pegado' }) }}
                    className="text-[12.5px] font-semibold text-cyan-700 hover:underline dark:text-cyan-300">O pegar el texto de una demanda, sentencia o escrito</button>
                </section>
              ) : (
                <section className="space-y-2">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => { setExpediente(null); setFuente(null); setPegar(false) }}
                      className="inline-flex items-center gap-1 text-[12px] text-zinc-500 hover:underline"><ArrowLeft className="h-3.5 w-3.5" /> Otro expediente</button>
                    {expediente.caratula && <span className="min-w-0 truncate text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-200">{expediente.caratula}</span>}
                  </div>
                  {pegar ? (
                    <textarea value={pegado} onChange={(e) => setPegado(e.target.value)} rows={8} aria-label="Texto de la actuación"
                      placeholder="Pegá la demanda, la sentencia o el escrito. Los datos de las personas se sacan en el paso siguiente."
                      className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-[13px] dark:border-white/15" />
                  ) : (
                    <ul className="max-h-72 space-y-1 overflow-y-auto pr-1" role="radiogroup" aria-label="Actuación">
                      {(fuentes.data ?? (fuente ? [fuente] : [])).map((f) => (
                        <li key={f.id}>
                          <button type="button" role="radio" aria-checked={fuente?.id === f.id} onClick={() => setFuente(f)}
                            className={cn('flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px]',
                              fuente?.id === f.id ? 'border-cyan-500 bg-cyan-500/10' : 'border-zinc-200 hover:border-cyan-500/50 dark:border-white/10')}>
                            <FileText className="h-4 w-4 flex-none text-zinc-500" />
                            <span className="min-w-0 flex-1 truncate">{f.titulo}</span>
                            <span className="flex-none text-[11px] text-zinc-500">{f.detalle} · {fecha(f.fecha)}</span>
                          </button>
                        </li>
                      ))}
                      {fuentes.isLoading && <li className="text-xs text-zinc-500">Cargando las actuaciones…</li>}
                      {fuentes.data?.length === 0 && <li className="text-xs text-zinc-500">Este expediente no tiene actuaciones con texto. Pegá el texto a mano.</li>}
                    </ul>
                  )}
                  {!pegar && (
                    <button type="button" onClick={() => setPegar(true)} className="text-[12.5px] font-semibold text-cyan-700 hover:underline dark:text-cyan-300">Pegar el texto a mano</button>
                  )}
                </section>
              )}
              <section className="space-y-1">
                <label htmlFor="caso-pedido" className="text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-300">Tu pedido (opcional)</label>
                <textarea id="caso-pedido" value={pedido} onChange={(e) => setPedido(e.target.value)} rows={2}
                  placeholder="Ej.: carrusel para trabajadores que tuvieron un accidente; remarcá el plazo para reclamar"
                  className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-[13px] dark:border-white/15" />
              </section>
            </>
          )}

          {paso === 2 && resultado && (
            <>
              <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3 text-[12.5px] text-emerald-900 dark:text-emerald-200">
                <ShieldCheck className="mt-0.5 h-4 w-4 flex-none" />
                <div>
                  <p className="font-semibold">Se sacaron los datos de las personas</p>
                  {resultado.quitados.length > 0 && <p className="mt-0.5">{resultado.quitados.join(' · ')}</p>}
                  {resultado.tapados.length > 0 && <p className="mt-0.5">El control tapó con […]: {resultado.tapados.join(', ')}.</p>}
                </div>
              </div>
              {resultado.alertas.length > 0 && (
                <p className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[12.5px] text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />Revisá antes de seguir: todavía puede quedar {resultado.alertas.join(', ')}.
                </p>
              )}
              <label htmlFor="caso-material" className="block text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-300">
                El caso sin datos · área {resultado.area}{resultado.titulo ? ` · «${resultado.titulo}»` : ''}
              </label>
              <textarea id="caso-material" value={material} onChange={(e) => setMaterial(e.target.value)} rows={12}
                className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-[13px] leading-relaxed dark:border-white/15" />
              <label htmlFor="caso-pedido2" className="block text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-300">Tu pedido (opcional)</label>
              <textarea id="caso-pedido2" value={pedido} onChange={(e) => setPedido(e.target.value)} rows={2}
                className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-[13px] dark:border-white/15" />
            </>
          )}
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-zinc-200 p-3 dark:border-white/10">
          {paso === 2
            ? <button type="button" onClick={() => setResultado(null)} className="btn btn-ghost btn-sm"><ArrowLeft className="h-4 w-4" /> Otra actuación</button>
            : <span className="text-[11.5px] text-zinc-500">Solo ves los expedientes a los que tenés acceso.</span>}
          {paso === 1 ? (
            <button type="button" onClick={() => contar.mutate()} disabled={!puedeContar || contar.isPending} className="btn btn-primary btn-sm">
              {contar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {contar.isPending ? 'Sacando los datos…' : 'Contar sin datos'}
            </button>
          ) : (
            <button type="button" onClick={() => onListo(textoDelCaso(material, pedido))} disabled={material.trim().length < 40} className="btn btn-primary btn-sm">
              Armar la pieza
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
