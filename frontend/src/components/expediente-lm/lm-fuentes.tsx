// Expediente LM — columna Fuentes: todo lo que el motor lee, en orden cronológico.
// Al tocar una cita en la conversación, la fuente se resalta acá y se abre.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, BookOpenCheck, Check, FileText, Gavel, Loader2, Paperclip, PenLine, RefreshCw, Search, Star, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate, timeAgo } from '@/lib/utils/date-helpers'
import { useSaeDocument, useSaeMovements, useSaeSyncEnCurso, useTriggerSaeSync, type SaeMovement } from '@/hooks/use-sae'
import { useFuentesLm, useLecturaPdfs, type FuenteCitada } from '@/hooks/use-expediente-lm'
import { extractAttachments, type SaeAttachment } from '@/components/expedientes/tab-actuaciones'
import { SaePdfViewerDialog } from '@/components/expedientes/sae-pdf-viewer-dialog'
import { abrirAdjunto } from '@/hooks/use-documentacion'
import { toast } from '@/stores/toast-store'

type Filtro = 'todo' | 'actuacion' | 'notificacion' | 'escrito' | 'documento'
const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'todo', label: 'Todo' },
  { id: 'actuacion', label: 'Actuaciones' },
  { id: 'notificacion', label: 'Notificaciones' },
  { id: 'escrito', label: 'Escritos' },
  { id: 'documento', label: 'Documentos' },
]

interface Item {
  tipo: Exclude<Filtro, 'todo'>
  id: string
  fecha: string | null
  titulo: string
  resumen: string | null
  marcas: string[]
  movimiento?: SaeMovement
  adjuntos?: SaeAttachment[]
  storagePath?: string
  sinLeer?: boolean
  /** null: sin PDF · true: PDF leído por la IA · false: PDF sin leer */
  pdfLeido?: boolean | null
}

const ICONO = { actuacion: Gavel, notificacion: Bell, escrito: PenLine, documento: Paperclip } as const

interface Props {
  expedienteId: string
  tieneSae: boolean
  ultimaSync: string | null
  activa: FuenteCitada | null
  seleccion: string[]
  onSeleccion: (ids: string[]) => void
}

export function LmFuentes({ expedienteId, tieneSae, ultimaSync, activa, seleccion, onSeleccion }: Props) {
  const navigate = useNavigate()
  const { data: movimientos = [], isLoading } = useSaeMovements(expedienteId)
  const { data: otras } = useFuentesLm(expedienteId)
  const sync = useTriggerSaeSync()
  const sincronizando = useSaeSyncEnCurso(expedienteId)
  const [filtro, setFiltro] = useState<Filtro>('todo')
  const [busqueda, setBusqueda] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)

  const items = useMemo<Item[]>(() => {
    const out: Item[] = movimientos.map((m) => ({
      tipo: 'actuacion', id: m.id, fecha: m.fecha, titulo: m.titulo,
      resumen: m.ai_summary ?? (m.cuerpo ? m.cuerpo.slice(0, 400) : null),
      marcas: [m.is_key ? 'clave' : '', m.is_audiencia ? 'audiencia' : ''].filter(Boolean),
      movimiento: m, adjuntos: extractAttachments(m),
      pdfLeido: m.tiene_documentos ? !!m.docs_leidos_at : null,
    }))
    for (const n of otras?.notificaciones ?? []) {
      out.push({ tipo: 'notificacion', id: n.id, fecha: n.fecha_emision, titulo: n.titulo ?? n.tipo ?? 'Notificación', resumen: n.ia_resumen, marcas: n.oficina ? [n.oficina] : [], sinLeer: !n.leida })
    }
    for (const e of otras?.escritos ?? []) {
      out.push({ tipo: 'escrito', id: e.id, fecha: e.presentado_sae_at ?? e.created_at, titulo: e.titulo, resumen: null, marcas: [e.presentado_sae_at ? 'presentado' : e.estado.toLowerCase()] })
    }
    for (const d of otras?.documentos ?? []) {
      out.push({ tipo: 'documento', id: d.id, fecha: d.created_at, titulo: d.nombre_archivo, resumen: d.descripcion, marcas: d.categoria ? [d.categoria] : [], storagePath: d.storage_path })
    }
    return out.sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''))
  }, [movimientos, otras])

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return items.filter((i) =>
      (filtro === 'todo' || i.tipo === filtro) &&
      (!q || i.titulo.toLowerCase().includes(q) || (i.resumen ?? '').toLowerCase().includes(q)))
  }, [items, filtro, busqueda])

  const conPdf = movimientos.filter((m) => m.tiene_documentos)
  const pdfSinLeer = conPdf.filter((m) => !m.docs_leidos_at).length
  const lectura = useLecturaPdfs(expedienteId, isLoading ? 0 : pdfSinLeer)
  const pendientesPdf = lectura.pendientes ?? pdfSinLeer
  const leidosPdf = lectura.leidas ?? conPdf.length - pdfSinLeer

  const conteo = (f: Filtro) => (f === 'todo' ? items.length : items.filter((i) => i.tipo === f).length)

  // Cita tocada: limpiar filtros que la oculten, abrirla y llevarla a la vista.
  const refs = useRef<Record<string, HTMLDivElement | null>>({})
  useEffect(() => {
    if (!activa) return
    const existe = items.some((i) => i.id === activa.id)
    if (!existe) return
    setFiltro('todo')
    setBusqueda('')
    setAbierta(activa.id)
    const t = setTimeout(() => refs.current[activa.id]?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60)
    return () => clearTimeout(t)
  }, [activa, items])

  // ── PDF ────────────────────────────────────────────────────────────────────
  const saeDocument = useSaeDocument()
  const [visor, setVisor] = useState<{ open: boolean; item: Item | null; index: number; url: string | null; error: string | null }>(
    { open: false, item: null, index: 0, url: null, error: null })

  const bajar = (item: Item, index: number) => {
    const m = item.movimiento
    const att = item.adjuntos?.[index]
    if (!m || !att) return
    const rp = m.raw_payload as Record<string, unknown> | null
    const jurisdictionId = typeof rp?.jurisdiction_id === 'number' ? rp.jurisdiction_id : null
    if (!jurisdictionId || !m.sae_case_id || !m.external_id) {
      setVisor((v) => ({ ...v, error: 'Falta información de la actuación para bajar el archivo.' }))
      return
    }
    saeDocument.mutate(
      { movementId: m.id, procid: m.sae_case_id, jurisdictionId, histid: m.external_id, fileName: att.fileName },
      {
        onSuccess: ({ objectUrl }) => setVisor((v) => ({ ...v, url: objectUrl, error: null })),
        onError: (e) => setVisor((v) => ({ ...v, error: e instanceof Error ? e.message : 'No se pudo bajar el archivo.' })),
      },
    )
  }
  const abrirPdf = (item: Item, index = 0) => {
    if (visor.url) URL.revokeObjectURL(visor.url)
    setVisor({ open: true, item, index, url: null, error: null })
    bajar(item, index)
  }
  const moverPdf = (delta: -1 | 1) => {
    if (!visor.item) return
    const next = visor.index + delta
    if (visor.url) URL.revokeObjectURL(visor.url)
    setVisor((v) => ({ ...v, index: next, url: null, error: null }))
    bajar(visor.item, next)
  }
  const cerrarPdf = () => {
    if (visor.url) URL.revokeObjectURL(visor.url)
    setVisor({ open: false, item: null, index: 0, url: null, error: null })
  }

  const alternarSeleccion = (id: string) =>
    onSeleccion(seleccion.includes(id) ? seleccion.filter((x) => x !== id) : [...seleccion, id].slice(-8))

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Estado de la sincronización */}
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
        <h2 className="text-[0.7rem] font-bold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Fuentes</h2>
        {tieneSae && (
          <button
            type="button"
            onClick={() => sync.mutate({ expedienteId }, { onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo sincronizar') })}
            disabled={sincronizando}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[0.7rem] text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-60 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
            title="Traer novedades del SAE"
          >
            <RefreshCw className={cn('h-3 w-3', sincronizando && 'animate-spin')} />
            {sincronizando ? 'Sincronizando…' : ultimaSync ? `SAE ${timeAgo(ultimaSync)}` : 'Sin sincronizar'}
          </button>
        )}
      </div>

      <div className="space-y-2 px-4 pb-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar en las fuentes"
            className="h-8 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-7 text-xs text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-[var(--brand-accent)] dark:border-white/10 dark:bg-white/5 dark:text-zinc-100"
          />
          {busqueda && (
            <button type="button" onClick={() => setBusqueda('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700" aria-label="Limpiar búsqueda">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
          {FILTROS.filter((f) => f.id === 'todo' || conteo(f.id) > 0).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFiltro(f.id)}
              className={cn(
                'shrink-0 rounded-full px-2.5 py-1 text-[0.7rem] font-medium transition-colors',
                filtro === f.id
                  ? 'bg-[var(--brand-navy)] text-white dark:bg-[var(--brand-accent)]'
                  : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-white/5 dark:text-zinc-300 dark:hover:bg-white/10',
              )}
            >
              {f.label} <span className="tabular-nums opacity-70">{conteo(f.id)}</span>
            </button>
          ))}
        </div>
        {conPdf.length > 0 && (
          <div className="rounded-lg border border-zinc-200/80 px-2.5 py-2 text-[0.7rem] dark:border-white/10">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
                {lectura.leyendo ? <Loader2 className="h-3 w-3 animate-spin text-[var(--brand-accent)]" /> : <BookOpenCheck className="h-3 w-3 text-[var(--brand-accent)]" />}
                {lectura.leyendo ? 'Leyendo PDF…' : 'PDF leídos'} <span className="font-semibold tabular-nums">{leidosPdf} de {leidosPdf + pendientesPdf}</span>
              </span>
              {pendientesPdf > 0 && (lectura.leyendo
                ? <button type="button" onClick={lectura.detener} className="font-semibold text-zinc-500 hover:underline">Pausar</button>
                : <button type="button" onClick={lectura.leerTodo} className="font-semibold text-[var(--brand-accent)] hover:underline">Leer los {pendientesPdf} restantes</button>)}
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
              <div className="h-full rounded-full bg-[var(--brand-accent)] transition-all" style={{ width: `${Math.round((leidosPdf / Math.max(leidosPdf + pendientesPdf, 1)) * 100)}%` }} />
            </div>
            {lectura.error && <p className="mt-1 text-rose-500">{lectura.error}</p>}
          </div>
        )}
        {seleccion.length > 0 && (
          <div className="flex items-center justify-between rounded-lg bg-[var(--brand-ice)]/40 px-2.5 py-1.5 text-[0.7rem] text-[var(--brand-medium)] dark:bg-white/5 dark:text-[var(--brand-ice)]">
            <span>Preguntando sobre {seleccion.length} {seleccion.length === 1 ? 'actuación' : 'actuaciones'}</span>
            <button type="button" onClick={() => onSeleccion([])} className="font-semibold hover:underline">Quitar</button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {isLoading && (
          <div className="flex items-center gap-2 px-3 py-6 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando fuentes…</div>
        )}
        {!isLoading && visibles.length === 0 && (
          <p className="px-3 py-6 text-xs text-zinc-500">{busqueda ? 'Nada coincide con la búsqueda.' : 'Todavía no hay fuentes en este expediente.'}</p>
        )}
        <div className="space-y-0.5">
          {visibles.map((i) => {
            const Icono = ICONO[i.tipo]
            const resaltada = activa?.id === i.id
            const expandida = abierta === i.id
            const marcada = seleccion.includes(i.id)
            return (
              <div
                key={`${i.tipo}-${i.id}`}
                ref={(el) => { refs.current[i.id] = el }}
                className={cn(
                  'group rounded-lg px-2.5 py-2 transition-colors',
                  resaltada ? 'bg-[var(--brand-ice)]/55 ring-1 ring-[var(--brand-accent)] dark:bg-white/10' : 'hover:bg-zinc-100/80 dark:hover:bg-white/5',
                )}
              >
                <div className="flex items-start gap-2">
                  {i.tipo === 'actuacion' ? (
                    <button
                      type="button"
                      onClick={() => alternarSeleccion(i.id)}
                      className={cn(
                        'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                        marcada ? 'border-[var(--brand-accent)] bg-[var(--brand-accent)] text-white' : 'border-zinc-300 text-transparent hover:border-[var(--brand-accent)] dark:border-white/20',
                      )}
                      title={marcada ? 'Quitar de la pregunta' : 'Preguntar sobre esta actuación'}
                      aria-pressed={marcada}
                    >
                      <Check className="h-3 w-3" />
                    </button>
                  ) : (
                    <Icono className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
                  )}
                  <button type="button" onClick={() => setAbierta(expandida ? null : i.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-baseline gap-2">
                      <span className="shrink-0 text-[0.68rem] font-semibold tabular-nums text-zinc-400">{i.fecha ? formatDate(i.fecha) : 's/f'}</span>
                      {i.sinLeer && <span className="h-1.5 w-1.5 shrink-0 self-center rounded-full bg-[var(--brand-accent)]" title="Sin leer" />}
                      {i.marcas.includes('clave') && <Star className="h-3 w-3 shrink-0 self-center fill-amber-400 text-amber-400" />}
                      {i.pdfLeido != null && (
                        <span
                          className={cn('shrink-0 self-center rounded px-1 text-[0.6rem] font-semibold', i.pdfLeido ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-zinc-100 text-zinc-400 dark:bg-white/5')}
                          title={i.pdfLeido ? 'La IA ya leyó el PDF: el resumen y el texto están guardados' : 'PDF todavía sin leer'}
                        >
                          PDF{i.pdfLeido ? ' ✓' : ''}
                        </span>
                      )}
                    </div>
                    <p className={cn('mt-0.5 text-[0.8rem] font-medium leading-snug text-zinc-800 dark:text-zinc-100', !expandida && 'line-clamp-2')}>{i.titulo}</p>
                    {i.resumen && (
                      <p className={cn('mt-1 text-[0.74rem] leading-relaxed text-zinc-500 dark:text-zinc-400', !expandida && 'line-clamp-2')}>{i.resumen}</p>
                    )}
                  </button>
                </div>
                {expandida && (
                  <div className="mt-2 flex flex-wrap gap-1.5 pl-6">
                    {i.tipo === 'actuacion' && (i.adjuntos?.length ?? 0) > 0 && (
                      <BotonFuente onClick={() => abrirPdf(i)} icono={FileText}>
                        {i.adjuntos!.length === 1 ? 'Abrir PDF' : `Abrir ${i.adjuntos!.length} archivos`}
                      </BotonFuente>
                    )}
                    {i.tipo === 'documento' && i.storagePath && (
                      <BotonFuente onClick={() => abrirAdjunto(i.storagePath!).catch((e) => toast.error(e.message))} icono={FileText}>Abrir</BotonFuente>
                    )}
                    {i.tipo === 'escrito' && (
                      <BotonFuente onClick={() => navigate(`/escritos/${i.id}`)} icono={PenLine}>Abrir escrito</BotonFuente>
                    )}
                    {i.marcas.filter((x) => x !== 'clave').map((x) => (
                      <span key={x} className="rounded bg-zinc-100 px-1.5 py-0.5 text-[0.66rem] text-zinc-500 dark:bg-white/5 dark:text-zinc-400">{x}</span>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <SaePdfViewerDialog
        open={visor.open}
        onClose={cerrarPdf}
        fileName={visor.item?.adjuntos?.[visor.index]?.fileName ?? ''}
        isLoading={saeDocument.isPending}
        objectUrl={visor.url}
        error={visor.error}
        totalFiles={visor.item?.adjuntos?.length ?? 1}
        currentIndex={visor.index}
        onPrev={() => moverPdf(-1)}
        onNext={() => moverPdf(1)}
      />
    </div>
  )
}

function BotonFuente({ onClick, icono: Icono, children }: { onClick: () => void; icono: typeof FileText; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[0.7rem] font-medium text-zinc-700 transition-colors hover:border-[var(--brand-accent)] hover:text-[var(--brand-navy)] dark:border-white/10 dark:bg-white/5 dark:text-zinc-200"
    >
      <Icono className="h-3 w-3" /> {children}
    </button>
  )
}
