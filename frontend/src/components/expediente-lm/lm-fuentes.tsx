// Expediente LM — columna Fuentes: todo lo que el motor lee, en orden cronológico.
// Cada fuente se tilda o no, como en NotebookLM: la conversación responde solo con las tildadas.
// Tocar una fuente (o una cita en la conversación) la abre en el lector: título grande,
// resumen de la IA, texto sin el encabezado repetido del SAE y el texto del PDF si ya se leyó.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Bell, BookOpenCheck, Check, ChevronDown, Crosshair, FileText, Gavel, Loader2, Minus, Paperclip,
  PenLine, RefreshCw, Search, Sparkles, Star, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate, formatDateLong, timeAgo } from '@/lib/utils/date-helpers'
import { useSaeDocument, useSaeMovements, useSaeSyncEnCurso, useTriggerSaeSync, type SaeMovement } from '@/hooks/use-sae'
import { useFuentesLm, useLecturaPdfs, useLeerPdfAhora, useTextosPdf, type FuenteCitada } from '@/hooks/use-expediente-lm'
import { extractAttachments, type SaeAttachment } from '@/components/expedientes/tab-actuaciones'
import { SaePdfViewerDialog } from '@/components/expedientes/sae-pdf-viewer-dialog'
import { abrirAdjunto } from '@/hooks/use-documentacion'
import { limpiarTextoSae, vistaPrevia } from '@/lib/expediente-lm/texto-sae'
import { cambiarFoco, contarIncluidas, estaIncluida, type Foco } from '@/lib/expediente-lm/foco'
import { toast } from '@/stores/toast-store'

type Filtro = 'todo' | 'actuacion' | 'notificacion' | 'escrito' | 'documento'
const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'todo', label: 'Todo' },
  { id: 'actuacion', label: 'Actuaciones' },
  { id: 'notificacion', label: 'Notificaciones' },
  { id: 'escrito', label: 'Escritos' },
  { id: 'documento', label: 'Documentos' },
]
const TIPO_LABEL = { actuacion: 'Actuación', notificacion: 'Notificación', escrito: 'Escrito del estudio', documento: 'Documento' } as const

interface Item {
  tipo: Exclude<Filtro, 'todo'>
  id: string
  fecha: string | null
  titulo: string
  resumen: string | null
  texto: string | null
  marcas: string[]
  movimiento?: SaeMovement
  adjuntos?: SaeAttachment[]
  storagePath?: string
  sinLeer?: boolean
  /** null: sin PDF · true: PDF leído por la IA · false: PDF sin leer */
  pdfLeido?: boolean | null
  /** Tiene audio o video (grabación de audiencia). */
  media?: boolean
}

const RE_MEDIA = /\.(webm|mp4|mp3|m4a|wav|ogg|opus|mov|avi|mkv|aac|flac)$/i

const ICONO = { actuacion: Gavel, notificacion: Bell, escrito: PenLine, documento: Paperclip } as const

interface Props {
  expedienteId: string
  tieneSae: boolean
  ultimaSync: string | null
  activa: FuenteCitada | null
  /** Fuentes tildadas. */
  foco: Foco
  onFoco: (f: Foco) => void
  /** Ids de todas las fuentes que se pueden tildar. */
  universo: string[]
  /** Avisa si el lector está abierto, para ensanchar la columna. */
  onLector?: (abierto: boolean) => void
}

export function LmFuentes({ expedienteId, tieneSae, ultimaSync, activa, foco, onFoco, universo, onLector }: Props) {
  const navigate = useNavigate()
  const { data: movimientos = [], isLoading } = useSaeMovements(expedienteId)
  const { data: otras } = useFuentesLm(expedienteId)
  const sync = useTriggerSaeSync()
  const sincronizando = useSaeSyncEnCurso(expedienteId)
  const [filtro, setFiltro] = useState<Filtro>('todo')
  const [busqueda, setBusqueda] = useState('')
  const [lectorId, setLectorId] = useState<string | null>(null)
  const scrollLista = useRef(0)
  const listaRef = useRef<HTMLDivElement>(null)

  const items = useMemo<Item[]>(() => {
    const out: Item[] = movimientos.map((m) => ({
      tipo: 'actuacion', id: m.id, fecha: m.fecha, titulo: m.titulo,
      resumen: m.ai_summary ?? null, texto: m.cuerpo,
      marcas: [m.is_key ? 'clave' : '', m.is_audiencia ? 'audiencia' : ''].filter(Boolean),
      movimiento: m, adjuntos: extractAttachments(m),
      pdfLeido: m.tiene_documentos ? !!m.docs_leidos_at : null,
      media: extractAttachments(m).some((a) => RE_MEDIA.test(a.fileName)),
    }))
    for (const n of otras?.notificaciones ?? []) {
      out.push({ tipo: 'notificacion', id: n.id, fecha: n.fecha_emision?.slice(0, 10) ?? null, titulo: n.titulo ?? n.tipo ?? 'Notificación', resumen: n.ia_resumen, texto: null, marcas: n.oficina ? [n.oficina] : [], sinLeer: !n.leida })
    }
    for (const e of otras?.escritos ?? []) {
      out.push({ tipo: 'escrito', id: e.id, fecha: e.presentado_sae_at ?? e.created_at, titulo: e.titulo, resumen: null, texto: null, marcas: [e.presentado_sae_at ? 'presentado' : e.estado.toLowerCase()] })
    }
    for (const d of otras?.documentos ?? []) {
      out.push({ tipo: 'documento', id: d.id, fecha: d.created_at, titulo: d.nombre_archivo, resumen: d.descripcion, texto: null, marcas: d.categoria ? [d.categoria] : [], storagePath: d.storage_path })
    }
    return out.sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''))
  }, [movimientos, otras])

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return items.filter((i) =>
      (filtro === 'todo' || i.tipo === filtro) &&
      (!q || i.titulo.toLowerCase().includes(q) || (i.resumen ?? '').toLowerCase().includes(q) || (i.texto ?? '').toLowerCase().includes(q)))
  }, [items, filtro, busqueda])

  const conteo = (f: Filtro) => (f === 'todo' ? items.length : items.filter((i) => i.tipo === f).length)

  // PDF: lectura en segundo plano.
  const conPdf = movimientos.filter((m) => m.tiene_documentos)
  const pdfSinLeer = conPdf.filter((m) => !m.docs_leidos_at).length
  const lectura = useLecturaPdfs(expedienteId, isLoading ? 0 : pdfSinLeer)
  const pendientesPdf = lectura.pendientes ?? pdfSinLeer
  const leidosPdf = lectura.leidas ?? conPdf.length - pdfSinLeer

  const abrirLector = (id: string) => {
    scrollLista.current = listaRef.current?.scrollTop ?? 0
    setLectorId(id)
  }
  const cerrarLector = () => {
    setLectorId(null)
    requestAnimationFrame(() => { if (listaRef.current) listaRef.current.scrollTop = scrollLista.current })
  }
  useEffect(() => { onLector?.(!!lectorId) }, [lectorId, onLector])

  // Cita tocada en la conversación: abrir esa fuente en el lector (una vez por toque, aunque
  // la lista se recargue después).
  const atendida = useRef<FuenteCitada | null>(null)
  useEffect(() => {
    if (!activa || atendida.current === activa) return
    if (!items.some((i) => i.id === activa.id)) return
    atendida.current = activa
    abrirLector(activa.id)
  }, [activa, items]) // eslint-disable-line react-hooks/exhaustive-deps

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

  // ── Fuentes tildadas ───────────────────────────────────────────────────────
  const idsFoco = useMemo(() => new Set(foco.ids), [foco.ids])
  const incl = (id: string) => estaIncluida(foco, idsFoco, id)
  const alternar = (id: string) => onFoco(cambiarFoco(foco, [id], !incl(id), universo))
  const incluidas = contarIncluidas(foco, universo)
  const enFoco = universo.length > 0 && incluidas < universo.length
  const filtrando = filtro !== 'todo' || !!busqueda.trim()
  const visiblesIncluidas = visibles.filter((i) => incl(i.id)).length
  const estadoVisibles: 'todas' | 'algunas' | 'ninguna' =
    visibles.length && visiblesIncluidas === visibles.length ? 'todas' : visiblesIncluidas ? 'algunas' : 'ninguna'
  const alternarVisibles = () => onFoco(cambiarFoco(foco, visibles.map((i) => i.id), estadoVisibles !== 'todas', universo))
  // PDF sin leer entre las tildadas (solo cuando hay foco): leerlos para que LM los tenga completos.
  const pdfSinLeerEnFoco = enFoco ? movimientos.filter((m) => m.tiene_documentos && !m.docs_leidos_at && incl(m.id)).map((m) => m.id) : []

  const enLector = lectorId ? items.find((i) => i.id === lectorId) ?? null : null

  return (
    <div className="flex h-full min-h-0 flex-col">
      {enLector ? (
        <Lector
          item={enLector}
          expedienteId={expedienteId}
          incluida={incl(enLector.id)}
          onVolver={cerrarLector}
          onAlternar={() => alternar(enLector.id)}
          onSoloEsta={() => onFoco({ modo: 'solo', ids: [enLector.id] })}
          onAbrirPdf={(i) => abrirPdf(enLector, i)}
          onAbrirEscrito={() => navigate(`/escritos/${enLector.id}`)}
        />
      ) : (
        <>
          {/* Encabezado */}
          <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
            <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-zinc-600 dark:text-zinc-300">Fuentes</h2>
            {tieneSae && (
              <button
                type="button"
                onClick={() => sync.mutate({ expedienteId }, { onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo sincronizar') })}
                disabled={sincronizando}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-60 dark:text-zinc-300 dark:hover:bg-white/5 dark:hover:text-white"
                title="Traer novedades del SAE"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', sincronizando && 'animate-spin')} />
                {sincronizando ? 'Sincronizando…' : ultimaSync ? `SAE ${timeAgo(ultimaSync)}` : 'Sin sincronizar'}
              </button>
            )}
          </div>

          <div className="space-y-2.5 px-4 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar en las fuentes"
                className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-8 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-[var(--brand-accent)] dark:border-white/10 dark:bg-white/5 dark:text-zinc-50"
              />
              {busqueda && (
                <button type="button" onClick={() => setBusqueda('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700" aria-label="Limpiar búsqueda">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
              {FILTROS.filter((f) => f.id === 'todo' || conteo(f.id) > 0).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFiltro(f.id)}
                  className={cn(
                    'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors',
                    filtro === f.id
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-white/5 dark:text-zinc-300 dark:hover:bg-white/10',
                  )}
                >
                  {f.label} <span className="tabular-nums opacity-60">{conteo(f.id)}</span>
                </button>
              ))}
            </div>
            {conPdf.length > 0 && (
              <div className="rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-white/[0.04]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200">
                    {lectura.leyendo ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--brand-accent)]" /> : <BookOpenCheck className="h-3.5 w-3.5 text-emerald-500" />}
                    {lectura.leyendo ? 'Leyendo PDF…' : 'PDF leídos'} <span className="font-semibold tabular-nums">{leidosPdf} de {leidosPdf + pendientesPdf}</span>
                  </span>
                  {pendientesPdf > 0 && (lectura.leyendo
                    ? <button type="button" onClick={lectura.detener} className="font-semibold text-zinc-500 hover:underline">Pausar</button>
                    : pdfSinLeerEnFoco.length > 0
                      ? <button type="button" onClick={() => lectura.leerEstas(pdfSinLeerEnFoco)} className="font-semibold text-[var(--brand-accent)] hover:underline" title="Leer los PDF de las fuentes tildadas">
                          Leer {pdfSinLeerEnFoco.length === 1 ? 'el de la tildada' : `los ${pdfSinLeerEnFoco.length} de las tildadas`}
                        </button>
                      : <button type="button" onClick={lectura.leerTodo} className="font-semibold text-[var(--brand-accent)] hover:underline">Leer los {pendientesPdf} restantes</button>)}
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round((leidosPdf / Math.max(leidosPdf + pendientesPdf, 1)) * 100)}%` }} />
                </div>
                {lectura.error && <p className="mt-1 text-rose-500">{lectura.error}</p>}
              </div>
            )}
          </div>

          {/* Tildar todas (o las visibles, si hay filtro o búsqueda) */}
          {visibles.length > 0 && (
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-5 pb-2 dark:border-white/[0.06]">
              <button type="button" onClick={alternarVisibles} className="flex items-center gap-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white">
                <Casilla estado={estadoVisibles} />
                {filtrando ? `Seleccionar las ${visibles.length} visibles` : 'Seleccionar todas'}
              </button>
              {enFoco
                ? <button type="button" onClick={() => onFoco({ modo: 'todas', ids: [] })} className="text-xs font-semibold tabular-nums text-[var(--brand-accent)] hover:underline" title="Volver a usar todas las fuentes">
                    {incluidas} de {universo.length} · usar todas
                  </button>
                : <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">{incluidas} de {universo.length}</span>}
            </div>
          )}

          {/* Lista */}
          <div ref={listaRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            {isLoading && (
              <div className="flex items-center gap-2 px-3 py-6 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando fuentes…</div>
            )}
            {!isLoading && visibles.length === 0 && (
              <p className="px-3 py-6 text-sm text-zinc-500">{busqueda ? 'Nada coincide con la búsqueda.' : 'Todavía no hay fuentes en este expediente.'}</p>
            )}
            <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {visibles.map((i) => {
                const Icono = ICONO[i.tipo]
                const dentro = incl(i.id)
                const previa = vistaPrevia(i.resumen, i.texto, 220)
                return (
                  <li key={`${i.tipo}-${i.id}`} className="relative">
                    <button type="button" onClick={() => abrirLector(i.id)} className={cn('block w-full rounded-lg px-3 py-3 pr-11 text-left transition-[background-color,opacity] hover:bg-zinc-50 dark:hover:bg-white/[0.04]', !dentro && 'opacity-50 hover:opacity-80')}>
                      <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <Icono className="h-3.5 w-3.5 shrink-0" />
                        <span className="font-medium tabular-nums">{i.fecha ? formatDate(i.fecha) : 's/f'}</span>
                        {i.sinLeer && <span className="h-1.5 w-1.5 rounded-full bg-[var(--brand-accent)]" title="Sin leer" />}
                        {i.marcas.includes('clave') && <Star className="h-3 w-3 fill-amber-400 text-amber-400" />}
                        {i.pdfLeido != null && <EtiquetaPdf leido={i.pdfLeido} audio={i.media} />}
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-50">{i.titulo}</p>
                      {previa && <p className="mt-1 line-clamp-2 text-[0.8rem] leading-relaxed text-zinc-600 dark:text-zinc-300">{previa}</p>}
                    </button>
                    <button
                      type="button"
                      onClick={() => alternar(i.id)}
                      className="absolute right-2 top-2.5 rounded-md p-1.5 hover:bg-zinc-100 dark:hover:bg-white/5"
                      title={dentro ? 'Dejarla fuera de la conversación' : 'Usarla en la conversación'}
                      aria-label={dentro ? `Dejar fuera: ${i.titulo}` : `Usar: ${i.titulo}`}
                      aria-pressed={dentro}
                    >
                      <Casilla estado={dentro ? 'todas' : 'ninguna'} />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        </>
      )}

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

// ── Lector ──────────────────────────────────────────────────────────────────

function Lector({ item, expedienteId, incluida, onVolver, onAlternar, onSoloEsta, onAbrirPdf, onAbrirEscrito }: {
  item: Item
  expedienteId: string
  incluida: boolean
  onVolver: () => void
  onAlternar: () => void
  onSoloEsta: () => void
  onAbrirPdf: (index: number) => void
  onAbrirEscrito: () => void
}) {
  const esActuacion = item.tipo === 'actuacion'
  const tienePdf = esActuacion && (item.adjuntos?.length ?? 0) > 0
  const { data: textosPdf = [], isLoading: cargandoPdf } = useTextosPdf(tienePdf ? item.id : null)
  const leerAhora = useLeerPdfAhora(expedienteId)
  const texto = parrafos(limpiarTextoSae(item.texto))
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }) }, [item.id])

  // Audio de audiencia: la transcripción tarda 1 a 3 minutos; se vuelve a consultar hasta que esté.
  const soloMedia = !!item.media && !(item.adjuntos ?? []).some((a) => !RE_MEDIA.test(a.fileName))
  const [esperando, setEsperando] = useState(false)
  useEffect(() => { setEsperando(false) }, [item.id])
  const leer = () => leerAhora.mutate(item.id, {
    onSuccess: (r) => setEsperando(r.resultados[0]?.estado === 'transcribiendo'),
    onError: (e) => { setEsperando(false); toast.error(e.message) },
  })
  useEffect(() => {
    if (!esperando) return
    const t = setInterval(() => { if (!leerAhora.isPending) leer() }, 20_000)
    return () => clearInterval(t)
  }, [esperando, leerAhora.isPending]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-zinc-200/70 px-3 py-2.5 dark:border-white/[0.06]">
        <button type="button" onClick={onVolver} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/5 dark:hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Fuentes
        </button>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onSoloEsta}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-white/5 dark:hover:text-white"
          title="Que la conversación responda solo con esta fuente"
        >
          <Crosshair className="h-3.5 w-3.5" /> Solo esta
        </button>
        <button
          type="button"
          onClick={onAlternar}
          className="inline-flex items-center gap-2 rounded-md px-2 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/5"
          aria-pressed={incluida}
        >
          <Casilla estado={incluida ? 'todas' : 'ninguna'} /> {incluida ? 'En la conversación' : 'Fuera de la conversación'}
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-5">
        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
          {TIPO_LABEL[item.tipo]}{item.fecha ? ` · ${formatDateLong(item.fecha)}` : ''}
        </p>
        <h3 className="mt-1.5 text-lg font-semibold leading-snug text-zinc-900 dark:text-white">{item.titulo}</h3>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {item.marcas.includes('clave') && <Chip><Star className="h-3 w-3 fill-amber-400 text-amber-400" /> Clave</Chip>}
          {item.marcas.filter((m) => m !== 'clave').map((m) => <Chip key={m}>{m}</Chip>)}
          {item.pdfLeido != null && <EtiquetaPdf leido={item.pdfLeido} audio={item.media} grande />}
        </div>

        {(tienePdf || (item.tipo === 'documento' && item.storagePath) || item.tipo === 'escrito') && (
          <div className="mt-4 flex flex-wrap gap-2">
            {tienePdf && (
              <BotonLector onClick={() => onAbrirPdf(0)} icono={FileText}>
                {item.adjuntos!.length > 1 ? `Ver los ${item.adjuntos!.length} archivos` : soloMedia ? 'Ver el archivo' : 'Ver el PDF'}
              </BotonLector>
            )}
            {item.tipo === 'documento' && item.storagePath && (
              <BotonLector onClick={() => abrirAdjunto(item.storagePath!).catch((e) => toast.error(e.message))} icono={FileText}>Abrir el documento</BotonLector>
            )}
            {item.tipo === 'escrito' && <BotonLector onClick={onAbrirEscrito} icono={PenLine}>Abrir el escrito</BotonLector>}
          </div>
        )}

        {item.resumen && (
          <section className="mt-5 rounded-xl bg-zinc-50 p-4 dark:bg-white/[0.04]">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              <Sparkles className="h-3.5 w-3.5 text-[var(--brand-accent)]" /> {item.tipo === 'documento' ? 'Descripción' : 'Resumen de la IA'}
            </p>
            <p className="mt-1.5 text-[0.95rem] leading-7 text-zinc-800 dark:text-zinc-100">{item.resumen}</p>
          </section>
        )}

        {texto.length > 0 && (
          <section className="mt-6">
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">Texto de la actuación</p>
            <div className="mt-2 space-y-3 text-[0.95rem] leading-7 text-zinc-700 dark:text-zinc-200">
              {texto.map((p, i) => <p key={i}>{p}</p>)}
            </div>
          </section>
        )}

        {tienePdf && (
          <section className="mt-6">
            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">{soloMedia ? 'Transcripción de la audiencia' : item.media ? 'Texto de los archivos' : 'Texto del PDF'}</p>
            {cargandoPdf ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
            ) : textosPdf.some((t) => t.estado === 'ok') ? (
              textosPdf.filter((t) => t.estado === 'ok').map((t) => <TextoArchivo key={t.file_name} t={t} varios={textosPdf.length > 1} />)
            ) : (
              <div className="mt-2 rounded-xl border border-dashed border-zinc-300 p-4 text-sm text-zinc-600 dark:border-white/15 dark:text-zinc-300">
                {textosPdf.length && textosPdf.every((t) => t.estado !== 'error')
                  ? <p>{textosPdf[0]?.error ?? 'El PDF no tiene texto legible.'}</p>
                  : <p>{soloMedia ? 'La audiencia todavía no se transcribió.' : 'La IA todavía no leyó este PDF.'}</p>}
                {(!textosPdf.length || textosPdf.some((t) => t.estado === 'error')) && (
                  <button
                    type="button"
                    onClick={leer}
                    disabled={leerAhora.isPending || esperando}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-zinc-900"
                  >
                    {leerAhora.isPending || esperando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BookOpenCheck className="h-3.5 w-3.5" />}
                    {esperando ? 'Transcribiendo… (1 a 3 minutos)'
                      : leerAhora.isPending ? (item.media ? 'Preparando…' : 'Leyendo… (puede tardar un minuto si es escaneado)')
                      : item.media ? 'Transcribirla ahora' : 'Leerlo ahora'}
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {!item.resumen && !texto.length && !tienePdf && item.tipo === 'actuacion' && (
          <p className="mt-6 text-sm text-zinc-500">Esta actuación no tiene texto cargado en el SAE.</p>
        )}
      </div>
    </div>
  )
}

function TextoArchivo({ t, varios }: { t: { file_name: string; metodo: string | null; texto: string | null; paginas: number | null }; varios: boolean }) {
  const [completo, setCompleto] = useState(false)
  const texto = t.texto ?? ''
  const largo = texto.length > 2500
  const visible = completo || !largo ? texto : `${texto.slice(0, 2500).trimEnd()}…`
  return (
    <div className="mt-2">
      {(varios || t.metodo === 'ocr' || t.metodo === 'audio') && (
        <p className="mb-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          {varios ? t.file_name : ''}{varios && (t.metodo === 'ocr' || t.metodo === 'audio') ? ' · ' : ''}
          {t.metodo === 'ocr' ? `Escaneado: lo transcribió la IA${t.paginas ? ` (${t.paginas} páginas)` : ''}. Puede tener errores de lectura.` : ''}
          {t.metodo === 'audio' ? 'Transcripción automática de la grabación. Puede tener errores y no indica quién habla.' : ''}
        </p>
      )}
      <div className="whitespace-pre-line text-[0.95rem] leading-7 text-zinc-700 dark:text-zinc-200">{visible}</div>
      {largo && (
        <button type="button" onClick={() => setCompleto((v) => !v)} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-[var(--brand-accent)] hover:underline">
          {completo ? 'Ver menos' : 'Leer todo'} <ChevronDown className={cn('h-4 w-4 transition-transform', completo && 'rotate-180')} />
        </button>
      )}
    </div>
  )
}

/** Corta el texto corrido del SAE en párrafos: antes de cada "1)", "2)" y de las fórmulas usuales. */
function parrafos(t: string): string[] {
  if (!t) return []
  return t
    .replace(/\s+(?=\d{1,2}\)\s)/g, '\n')
    .replace(/\s+(?=(?:CONSIDERANDO|RESUELVO|RESULTA|VISTO|HAGO SABER|NOTIF[IÍ]QUESE|PROVEYENDO)\b)/g, '\n')
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean)
}

function EtiquetaPdf({ leido, grande, audio }: { leido: boolean; grande?: boolean; audio?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded font-semibold',
        grande ? 'px-1.5 py-0.5 text-xs' : 'px-1 text-[0.65rem]',
        leido ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-zinc-100 text-zinc-500 dark:bg-white/5 dark:text-zinc-400',
      )}
      title={audio
        ? (leido ? 'La grabación ya está transcripta y resumida' : 'Grabación todavía sin transcribir')
        : (leido ? 'La IA ya leyó el PDF: el resumen y el texto están guardados' : 'PDF todavía sin leer')}
    >
      {audio ? 'Audio' : 'PDF'}{leido ? ' ✓' : ''}{grande ? (leido ? (audio ? ' transcripto' : ' leído') : (audio ? ' sin transcribir' : ' sin leer')) : ''}
    </span>
  )
}

function Casilla({ estado }: { estado: 'todas' | 'algunas' | 'ninguna' }) {
  return (
    <span
      className={cn(
        'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors',
        estado === 'ninguna'
          ? 'border-zinc-300 bg-white dark:border-white/25 dark:bg-transparent'
          : 'border-[var(--brand-navy)] bg-[var(--brand-navy)] text-white dark:border-[var(--brand-accent)] dark:bg-[var(--brand-accent)]',
      )}
      aria-hidden
    >
      {estado === 'todas' && <Check className="h-3 w-3" strokeWidth={3} />}
      {estado === 'algunas' && <Minus className="h-3 w-3" strokeWidth={3} />}
    </span>
  )
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600 dark:bg-white/5 dark:text-zinc-300">{children}</span>
}

function BotonLector({ onClick, icono: Icono, children }: { onClick: () => void; icono: typeof FileText; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 transition-colors hover:border-[var(--brand-accent)] dark:border-white/10 dark:bg-white/5 dark:text-zinc-100"
    >
      <Icono className="h-4 w-4" /> {children}
    </button>
  )
}
