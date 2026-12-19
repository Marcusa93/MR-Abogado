// «¿Qué pasó?»: el resultado de una consulta en dos toques. Sigue (alta del expediente), presupuesto, esperando
// documentos, la retomo más adelante, resuelta o no sigue (con el motivo). Cada opción dice qué pasa después, para que
// descartar no dé miedo: sale del tablero, queda en Descartadas con el motivo, se cierran sus tareas, a la persona no
// se le manda nada y se puede reabrir. Se usa desde la lista, desde la consulta y en «Resolver de a una».
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight, CalendarClock, CheckCircle2, FileClock, FolderPlus, Loader2, MessageCircle, Phone, Receipt, RotateCcw, Star, X, XCircle,
} from 'lucide-react'
import {
  ESTADO_LABEL, MOTIVO_DESCARTE_LABEL, TIPO_ASUNTO_LABEL, useResultadoConsulta, useMarcarOpinionPedida,
  type ConsultaEstado, type ConsultaTipoAsunto, type MotivoDescarte,
} from '@/hooks/use-consultas'
import { DictarBoton } from '@/components/shared/dictar-boton'
import { toast } from '@/stores/toast-store'
import { formatDate, timeAgo } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'
import { enlaceLlamar, enlaceWhatsApp } from '@/lib/utils/telefono'
import { whatsappPedirOpinion } from '@/lib/pedir-opinion'
import { esEncolado } from '@/lib/cola-envios'

export interface ConsultaResultado {
  id: string
  nombre: string
  apellido: string | null
  estado: ConsultaEstado
  tipo_asunto: string
  telefono?: string | null
  notas_libres?: string | null
  estado_notas?: string | null
  estado_changed_at?: string | null
  motivo_descarte?: MotivoDescarte | null
  seguimiento_el?: string | null
  fecha_turno?: string | null
  resena_pedida_at?: string | null
  created_at: string
}

type Opcion = 'sigue' | 'presupuestada' | 'requiere_info' | 'en_proceso' | 'resuelta' | 'descartada' | 'reabrir'

const OPCIONES: { id: Opcion; label: string; icono: React.ComponentType<{ className?: string }>; clase: string; dias?: number; que: string }[] = [
  { id: 'sigue', label: 'Sigue: abrimos el caso', icono: FolderPlus, clase: 'text-emerald-700 dark:text-emerald-300', que: 'Se abre el alta del expediente con los datos de la consulta.' },
  { id: 'presupuestada', label: 'Le pasé presupuesto', icono: Receipt, clase: 'text-cyan-700 dark:text-cyan-300', dias: 5, que: 'Queda en Presupuestada. Ese día te aviso si sigue sin respuesta.' },
  { id: 'requiere_info', label: 'Esperamos documentos', icono: FileClock, clase: 'text-amber-700 dark:text-amber-300', dias: 7, que: 'Queda esperando. Ese día te recuerdo volver a pedírselos.' },
  { id: 'en_proceso', label: 'La retomo más adelante', icono: CalendarClock, clase: 'text-violet-700 dark:text-violet-300', dias: 15, que: 'Sigue abierta y no te la recuerdo hasta ese día.' },
  { id: 'resuelta', label: 'Lo resolví en la consulta', icono: CheckCircle2, clase: 'text-teal-700 dark:text-teal-300', que: 'Se cierra como resuelta: sale del tablero y se cancelan sus tareas pendientes.' },
  { id: 'descartada', label: 'No sigue', icono: XCircle, clase: 'text-zinc-600 dark:text-zinc-300', que: 'Sale del tablero y queda en Descartadas con el motivo. Se cancelan sus tareas pendientes, a la persona no se le manda nada y la podés reabrir cuando quieras.' },
]

const PLAZOS = [{ label: 'En 3 días', dias: 3 }, { label: 'En una semana', dias: 7 }, { label: 'En 15 días', dias: 15 }, { label: 'En un mes', dias: 30 }]

const hoyMas = (dias: number) => {
  const d = new Date(Date.now() + dias * 86_400_000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const terminal = (e: ConsultaEstado) => e === 'descartada' || e === 'resuelta' || e === 'convertida'
export const nombreConsulta = (c: { apellido: string | null; nombre: string }) => [c.apellido, c.nombre].filter(Boolean).join(', ')

/** Lleva al alta del expediente con los datos de la consulta (lo mismo que «Convertir en expediente»). */
export function useAbrirCaso() {
  const navigate = useNavigate()
  return (c: ConsultaResultado) => navigate(
    `/expedientes/nuevo?consulta_id=${c.id}&nombre=${encodeURIComponent(c.nombre)}&apellido=${encodeURIComponent(c.apellido ?? '')}&tipo_asunto=${c.tipo_asunto}`,
  )
}

/** Las opciones y el segundo paso (fecha, motivo, nota). `onListo` se llama al guardar. */
export function ResultadoPanel({ consulta, onListo }: { consulta: ConsultaResultado; onListo: () => void }) {
  const guardar = useResultadoConsulta()
  const abrirCaso = useAbrirCaso()
  const [opcion, setOpcion] = useState<Opcion | null>(null)
  const [fecha, setFecha] = useState('')
  const [motivo, setMotivo] = useState<MotivoDescarte | null>(null)
  const [nota, setNota] = useState('')
  const elegida = OPCIONES.find((o) => o.id === opcion)
  const opciones = terminal(consulta.estado)
    ? [{ id: 'reabrir' as const, label: 'Reabrirla', icono: RotateCcw, clase: 'text-[var(--brand-accent)]', dias: 7, que: 'Vuelve al tablero como En proceso.' }, ...OPCIONES]
    : OPCIONES

  const elegir = (o: (typeof opciones)[number]) => {
    if (o.id === 'sigue') { abrirCaso(consulta); return }
    setOpcion(o.id)
    setFecha(o.dias ? hoyMas(o.dias) : '')
    setMotivo(o.id === 'descartada' ? consulta.motivo_descarte ?? null : null)
  }

  const confirmar = () => {
    if (!opcion) return
    if (opcion === 'descartada' && !motivo) { toast.error('Elegí por qué no sigue'); return }
    if (opcion === 'en_proceso' && !fecha) { toast.error('Elegí cuándo la retomás'); return }
    if (opcion === 'sigue') return
    const estado: ConsultaEstado = opcion === 'reabrir' ? 'en_proceso' : opcion
    guardar.mutate({ consultaId: consulta.id, estado, motivo, nota, seguimientoEl: fecha || null }, {
      onSuccess: (r) => {
        if (esEncolado(r)) { onListo(); return }
        toast.success(estado === 'descartada' ? `No sigue: ${MOTIVO_DESCARTE_LABEL[motivo ?? 'otro']}`
          : fecha && !terminal(estado) ? `${ESTADO_LABEL[estado]}. Te aviso el ${formatDate(fecha)}.` : ESTADO_LABEL[estado])
        onListo()
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'),
    })
  }

  if (!elegida && opcion !== 'reabrir') {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {opciones.map((o) => {
          const Icono = o.icono
          return (
            <button key={o.id} type="button" onClick={() => elegir(o)}
              className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3.5 text-left text-[14px] font-semibold text-zinc-900 transition-colors hover:border-[var(--brand-accent)] dark:border-white/10 dark:bg-white/[0.03] dark:text-white">
              <Icono className={cn('h-5 w-5 shrink-0', o.clase)} />
              <span className="flex-1">{o.label}</span>
              {o.id === 'sigue' && <ArrowRight className="h-4 w-4 text-zinc-400" />}
            </button>
          )
        })}
      </div>
    )
  }

  const actual = opciones.find((o) => o.id === opcion)!
  const IconoActual = actual.icono
  const conFecha = opcion === 'presupuestada' || opcion === 'requiere_info' || opcion === 'en_proceso' || opcion === 'reabrir'
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <IconoActual className={cn('mt-0.5 h-5 w-5 shrink-0', actual.clase)} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-zinc-900 dark:text-white">{actual.label}</p>
          <p className="text-[12.5px] text-zinc-600 dark:text-zinc-400">{actual.que}</p>
        </div>
        <button type="button" onClick={() => setOpcion(null)} className="btn btn-ghost btn-sm">Cambiar</button>
      </div>

      {opcion === 'descartada' && (
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500">Por qué</p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(MOTIVO_DESCARTE_LABEL) as MotivoDescarte[]).map((m) => (
              <button key={m} type="button" onClick={() => setMotivo(m)} aria-pressed={motivo === m} className="chip">
                {MOTIVO_DESCARTE_LABEL[m]}
              </button>
            ))}
          </div>
        </div>
      )}

      {conFecha && (
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500">
            {opcion === 'en_proceso' ? 'La retomo' : 'Avisame'} {opcion === 'reabrir' ? '(opcional)' : ''}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {PLAZOS.map((p) => (
              <button key={p.dias} type="button" onClick={() => setFecha(hoyMas(p.dias))} aria-pressed={fecha === hoyMas(p.dias)} className="chip">{p.label}</button>
            ))}
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="field h-9 w-[9.5rem] py-0 text-[13px]" aria-label="Fecha para volver a contactar" />
            {fecha && opcion !== 'en_proceso' && (
              <button type="button" onClick={() => setFecha('')} className="btn btn-ghost btn-sm" aria-label="Sin fecha"><X className="h-3.5 w-3.5" /></button>
            )}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} className="field w-full"
          placeholder={opcion === 'descartada' ? 'Nota (opcional): qué dijo, a quién la derivamos…' : 'Nota (opcional)'} />
        <div className="flex items-center gap-2">
          <DictarBoton onTexto={(t) => setNota((n) => (n.trim() ? `${n.trim()} ${t}` : t))} disabled={guardar.isPending} />
          <button type="button" onClick={confirmar} disabled={guardar.isPending} className="btn btn-primary ml-auto">
            {guardar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Guardar
          </button>
        </div>
      </div>
    </div>
  )
}

/** Panel abajo (celular) o centrado (compu) con las opciones. */
export function ResultadoSheet({ consulta, onClose }: { consulta: ConsultaResultado; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl border border-zinc-200 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl dark:border-white/10 dark:bg-[var(--popover)]"
        onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500">¿Qué pasó con la consulta?</p>
            <h3 className="truncate text-lg font-extrabold tracking-tight text-zinc-900 dark:text-white">{nombreConsulta(consulta)}</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="btn btn-ghost btn-icon border-transparent"><X className="h-4 w-4" /></button>
        </div>
        <ResultadoPanel consulta={consulta} onListo={onClose} />
      </div>
    </div>
  )
}

/** Las abiertas que piden un resultado: quietas hace más de 7 días, con la fecha de seguimiento cumplida o con el turno pasado. */
export function consultasParaResolver<T extends ConsultaResultado>(cs: T[]): T[] {
  const hoy = hoyMas(0)
  const hace7 = Date.now() - 7 * 86_400_000
  return cs.filter((c) => {
    if (terminal(c.estado)) return false
    if (c.seguimiento_el) return c.seguimiento_el <= hoy
    if (c.fecha_turno && new Date(c.fecha_turno).getTime() < Date.now() && c.estado === 'pendiente') return true
    return new Date(c.estado_changed_at ?? c.created_at).getTime() < hace7
  }).sort((a, b) => (a.estado_changed_at ?? a.created_at).localeCompare(b.estado_changed_at ?? b.created_at))
}

/** «Resolver de a una»: pasa por las consultas abiertas que piden un resultado, una por una. */
export function ResolverEnSerie({ consultas, onClose }: { consultas: ConsultaResultado[]; onClose: () => void }) {
  const lista = useMemo(() => consultas, []) // eslint-disable-line react-hooks/exhaustive-deps -- fija la fila al abrir
  const [i, setI] = useState(0)
  const [hechas, setHechas] = useState(0)
  const marcarOpinion = useMarcarOpinionPedida()
  const [pedidas, setPedidas] = useState<Record<string, string>>({})
  const c = lista[i]
  const siguiente = () => setI((n) => n + 1)
  const tel = c?.telefono?.trim() || null
  const wa = tel ? enlaceWhatsApp(tel) : null
  const dias = c ? Math.floor((Date.now() - new Date(c.estado_changed_at ?? c.created_at).getTime()) / 86_400_000) : 0

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-50/[0.98] backdrop-blur-sm dark:bg-[#0f141b]/[0.98]" role="dialog" aria-modal="true" aria-label="Resolver consultas">
      <header className="border-b border-zinc-200 bg-white px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] dark:border-white/10 dark:bg-[var(--card)]">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-zinc-900 dark:text-white">{c ? `${i + 1} de ${lista.length}` : 'Listo'}</p>
            <p className="text-[11.5px] text-zinc-500">{hechas} con resultado</p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm"><X className="h-4 w-4" /> Cerrar</button>
        </div>
        <div className="mx-auto mt-2 h-1.5 max-w-2xl overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10">
          <div className="h-full bg-[var(--brand-accent)] transition-all" style={{ width: `${(Math.min(i, lista.length) / Math.max(lista.length, 1)) * 100}%` }} />
        </div>
      </header>
      <main className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4">
        <div className="mx-auto max-w-2xl space-y-4">
          {!c ? (
            <div className="app-card flex flex-col items-center gap-3 p-8 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" />
              <h2 className="text-lg font-bold text-zinc-900 dark:text-white">Al día</h2>
              <p className="text-[13px] text-zinc-600 dark:text-zinc-300">Le pusiste resultado a {hechas} {hechas === 1 ? 'consulta' : 'consultas'}.</p>
              <button type="button" onClick={onClose} className="btn btn-primary btn-sm">Cerrar</button>
            </div>
          ) : (
            <>
              <section className="app-card space-y-2 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-white">{nombreConsulta(c)}</h2>
                  <span className="text-[12px] text-zinc-500">Llegó {timeAgo(c.created_at)}</span>
                </div>
                <p className="text-[12.5px] text-zinc-600 dark:text-zinc-400">
                  {TIPO_ASUNTO_LABEL[c.tipo_asunto as ConsultaTipoAsunto] ?? c.tipo_asunto} · {ESTADO_LABEL[c.estado]} hace {dias} {dias === 1 ? 'día' : 'días'}
                  {c.seguimiento_el ? ` · tocaba volver a contactar el ${formatDate(c.seguimiento_el)}` : ''}
                </p>
                {(c.estado_notas || c.notas_libres) && (
                  <p className="line-clamp-4 whitespace-pre-line text-[13px] text-zinc-800 dark:text-zinc-200">{c.estado_notas || c.notas_libres}</p>
                )}
                {tel && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a href={enlaceLlamar(tel)} className="btn btn-ghost btn-sm"><Phone className="h-3.5 w-3.5" /> Llamar</a>
                    {wa && <a href={wa} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm"><MessageCircle className="h-3.5 w-3.5" /> WhatsApp</a>}
                    <a href={whatsappPedirOpinion(tel, c.nombre)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm"
                      onClick={() => { if (!c.resena_pedida_at && !pedidas[c.id]) { setPedidas((p) => ({ ...p, [c.id]: new Date().toISOString() })); marcarOpinion.mutate(c.id) } }}
                      title="Abre WhatsApp con el mensaje para pedirle su opinión sobre el estudio"><Star className="h-3.5 w-3.5" />
                      {c.resena_pedida_at || pedidas[c.id] ? `Opinión pedida el ${formatDate(c.resena_pedida_at || pedidas[c.id])}` : 'Pedir opinión'}</a>
                    <a href={`/consultas/${c.id}`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">Abrir la consulta</a>
                  </div>
                )}
              </section>
              <section className="app-card p-4">
                <ResultadoPanel key={c.id} consulta={c} onListo={() => { setHechas((n) => n + 1); siguiente() }} />
              </section>
              <div className="flex justify-end">
                <button type="button" onClick={siguiente} className="btn btn-ghost btn-sm">Después <ArrowRight className="h-4 w-4" /></button>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
