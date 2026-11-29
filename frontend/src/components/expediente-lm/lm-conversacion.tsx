// Expediente LM — columna Conversación: el chat con el proceso.
// Arriba, la apertura armada con los datos (sin modelo): última actuación, última notificación y lo
// próximo. Debajo, el hilo compartido del expediente y la caja para escribir.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Bell, CalendarCheck, CheckCircle2, Gavel, ListChecks, ListPlus, Loader2, RotateCcw, ScrollText, Square, X, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate, timeAgo } from '@/lib/utils/date-helpers'
import {
  etiquetaPaso, useDeshacerLm, useEnviarLm, useHiloLm,
  type AccionLm, type FuenteCitada, type MensajeLm,
} from '@/hooks/use-expediente-lm'
import { useAuthStore } from '@/stores/auth-store'
import { toast } from '@/stores/toast-store'
import type { Foco } from '@/lib/expediente-lm/foco'
import { LmTexto } from './lm-texto'

export interface Apertura {
  ultimaActuacion: { id: string; fecha: string; titulo: string; resumen: string | null } | null
  ultimaNotificacion: { id: string; fecha: string | null; titulo: string; leida: boolean } | null
  proximo: { texto: string; fecha: string | null } | null
}

interface Props {
  expedienteId: string
  apertura: Apertura
  sugeridas: string[]
  /** Fuentes tildadas, tal como viajan al motor (undefined: todas). */
  foco: Foco | undefined
  incluidas: number
  total: number
  onUsarTodas: () => void
  onVerFuentes: () => void
  activaRef: string | null
  onCita: (ref: string | null, fuente: FuenteCitada) => void
}

const ICONO_ACCION: Record<AccionLm['tipo'], typeof ListPlus> = {
  crear_tarea: ListPlus,
  completar_tarea: CheckCircle2,
  agendar_audiencia: CalendarCheck,
  anotar_ficha: ScrollText,
}

export function LmConversacion({ expedienteId, apertura, sugeridas, foco, incluidas, total, onUsarTodas, onVerFuentes, activaRef, onCita }: Props) {
  const { data: hilo = [], isLoading } = useHiloLm(expedienteId)
  const { enviar, cancelar, enCurso, error, limpiarError } = useEnviarLm(expedienteId)
  const deshacer = useDeshacerLm(expedienteId)
  const userId = useAuthStore((s) => s.user?.id)
  const [texto, setTexto] = useState('')
  const finalRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const sinFuentes = total > 0 && incluidas === 0

  // Siempre al final cuando entra algo nuevo o se escribe la respuesta.
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [hilo.length, enCurso?.texto, enCurso?.pasos.length, enCurso?.acciones.length])

  // Alto del textarea según el contenido.
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [texto])

  const mandar = (t?: string) => {
    const msg = (t ?? texto).trim()
    if (!msg || enCurso || sinFuentes) return
    setTexto('')
    void enviar(msg, foco)
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[46rem] space-y-6 px-4 pb-6 pt-5 sm:px-6">
          <AperturaCard apertura={apertura} onCita={onCita} />

          {isLoading && <div className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando la conversación…</div>}

          {hilo.map((m) => (
            <Mensaje
              key={m.id}
              m={m}
              propio={m.autor_id === userId}
              activaRef={activaRef}
              onCita={onCita}
              onDeshacer={(i) => deshacer.mutate({ mensajeId: m.id, indice: i }, { onError: (e) => toast.error(e.message) })}
              deshaciendo={deshacer.isPending}
            />
          ))}

          {enCurso && (
            <div className="flex gap-3">
              <Avatar />
              <div className="min-w-0 flex-1 space-y-2.5 pt-0.5">
                {enCurso.texto
                  ? <LmTexto texto={enCurso.texto} citas={{}} />
                  : !enCurso.pasos.length && <Pensando />}
                {enCurso.pasos.length > 0 && !enCurso.acciones.length && (
                  <p className="flex items-center gap-1.5 text-xs text-zinc-500"><Loader2 className="h-3 w-3 animate-spin" /> {etiquetaPaso(enCurso.pasos[enCurso.pasos.length - 1]!)}…</p>
                )}
                {enCurso.acciones.map((a, i) => <TarjetaAccion key={i} a={a} />)}
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="flex-1">{error}</p>
              <button type="button" onClick={limpiarError} aria-label="Cerrar"><X className="h-4 w-4" /></button>
            </div>
          )}
          <div ref={finalRef} />
        </div>
      </div>

      {/* Caja de texto */}
      <div className="border-t border-zinc-200/70 bg-[var(--layout-bg)]/80 px-3 pb-3 pt-2 backdrop-blur dark:border-white/5 sm:px-6">
        <div className="mx-auto w-full max-w-[46rem]">
          {!isLoading && !hilo.length && !enCurso && sugeridas.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {sugeridas.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => mandar(s)}
                  className="rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-700 transition-colors hover:border-[var(--brand-accent)] hover:text-[var(--brand-navy)] dark:border-white/10 dark:bg-white/5 dark:text-zinc-200"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {foco && (
            <div className={cn(
              'mb-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.75rem]',
              sinFuentes ? 'text-amber-700 dark:text-amber-400' : 'text-[var(--brand-medium)] dark:text-[var(--brand-ice)]',
            )}>
              <ListChecks className="h-3.5 w-3.5" />
              {sinFuentes
                ? <span>No hay ninguna fuente tildada. Elegí al menos una para preguntar.</span>
                : <span>Responde solo con <button type="button" onClick={onVerFuentes} className="font-semibold underline-offset-2 hover:underline">{incluidas} de {total} fuentes</button></span>}
              <span className="text-zinc-400">·</span>
              <button type="button" onClick={onUsarTodas} className="font-semibold hover:underline">usar todas</button>
            </div>
          )}
          <div className="flex items-end gap-2 rounded-2xl border border-zinc-200 bg-white p-1.5 pl-3.5 shadow-sm transition-colors focus-within:border-[var(--brand-accent)] dark:border-white/10 dark:bg-white/5">
            <textarea
              ref={inputRef}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); mandar() }
              }}
              rows={1}
              placeholder="Preguntá o contá qué pasó en el expediente…"
              className="max-h-[180px] min-h-[2.25rem] flex-1 resize-none bg-transparent py-2 text-[0.9rem] text-zinc-900 outline-none placeholder:text-zinc-400 dark:text-zinc-50"
            />
            {enCurso ? (
              <button type="button" onClick={cancelar} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-200 text-zinc-700 dark:bg-white/10 dark:text-zinc-200" aria-label="Detener">
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => mandar()}
                disabled={!texto.trim() || sinFuentes}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-navy)] text-white transition-opacity disabled:opacity-30 dark:bg-[var(--brand-accent)]"
                aria-label="Enviar"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="mt-1.5 hidden text-center text-[0.66rem] text-zinc-400 sm:block">
            Responde con lo que figura en el expediente y cita cada fuente. No presenta, no firma y no calcula plazos.
          </p>
        </div>
      </div>
    </div>
  )
}

// ── Piezas ───────────────────────────────────────────────────────────────────

function AperturaCard({ apertura, onCita }: { apertura: Apertura; onCita: Props['onCita'] }) {
  const { ultimaActuacion: a, ultimaNotificacion: n, proximo: p } = apertura
  if (!a && !n && !p) return null
  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white/70 dark:border-white/10 dark:bg-white/[0.03]">
      {a && (
        <button type="button" onClick={() => onCita(null, { tipo: 'actuacion', id: a.id })} className="block w-full px-4 py-3 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5">
          <Rotulo icono={Gavel}>Última actuación · {formatDate(a.fecha)} <span className="font-normal normal-case tracking-normal text-zinc-400">({timeAgo(a.fecha)})</span></Rotulo>
          <p className="mt-1 text-sm font-semibold leading-snug text-zinc-900 dark:text-zinc-50">{a.titulo}</p>
          {a.resumen && <p className="mt-1 line-clamp-3 text-[0.8rem] leading-relaxed text-zinc-600 dark:text-zinc-300">{a.resumen}</p>}
        </button>
      )}
      {(n || p) && (
        <div className={cn('grid divide-zinc-200/80 dark:divide-white/10 sm:grid-cols-2 sm:divide-x', a && 'border-t border-zinc-200/80 dark:border-white/10')}>
          {n && (
            <button type="button" onClick={() => onCita(null, { tipo: 'notificacion', id: n.id })} className="px-4 py-2.5 text-left transition-colors hover:bg-zinc-50 dark:hover:bg-white/5">
              <Rotulo icono={Bell}>Última notificación{n.fecha ? ` · ${formatDate(n.fecha)}` : ''}{!n.leida && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--brand-accent)]" />}</Rotulo>
              <p className="mt-0.5 line-clamp-2 text-[0.8rem] text-zinc-700 dark:text-zinc-200">{n.titulo}</p>
            </button>
          )}
          {p && (
            <div className="px-4 py-2.5">
              <Rotulo icono={CalendarCheck}>Lo próximo{p.fecha ? ` · ${formatDate(p.fecha)}` : ''}</Rotulo>
              <p className="mt-0.5 line-clamp-2 text-[0.8rem] text-zinc-700 dark:text-zinc-200">{p.texto}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Rotulo({ icono: Icono, children }: { icono: typeof Gavel; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-1.5 text-[0.66rem] font-bold uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
      <Icono className="h-3 w-3" /> {children}
    </p>
  )
}

function Mensaje({ m, propio, activaRef, onCita, onDeshacer, deshaciendo }: {
  m: MensajeLm; propio: boolean; activaRef: string | null
  onCita: Props['onCita']; onDeshacer: (i: number) => void; deshaciendo: boolean
}) {
  if (m.rol === 'usuario') {
    const autor = [m.autor?.nombre, m.autor?.apellido].filter(Boolean).join(' ')
    return (
      <div className="flex flex-col items-end">
        {!propio && autor && <p className="mb-1 mr-1 text-[0.68rem] font-medium text-zinc-500">{autor}</p>}
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[var(--brand-navy)] px-3.5 py-2 text-[0.88rem] leading-relaxed text-white dark:bg-[var(--brand-medium)]">
          {m.contenido}
        </div>
        <p className="mr-1 mt-1 text-[0.64rem] tabular-nums text-zinc-400">{hora(m.created_at)}</p>
      </div>
    )
  }
  return (
    <div className="flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1 space-y-2.5 pt-0.5">
        <LmTexto texto={m.contenido} citas={m.citas ?? {}} activa={activaRef} onCita={(r, f) => onCita(r, f)} />
        {(m.acciones ?? []).map((a, i) => (
          <TarjetaAccion key={i} a={a} onDeshacer={a.estado === 'hecha' ? () => onDeshacer(i) : undefined} deshaciendo={deshaciendo} />
        ))}
        <p className="text-[0.64rem] tabular-nums text-zinc-400">{hora(m.created_at)}</p>
      </div>
    </div>
  )
}

function TarjetaAccion({ a, onDeshacer, deshaciendo }: { a: AccionLm; onDeshacer?: () => void; deshaciendo?: boolean }) {
  const Icono = ICONO_ACCION[a.tipo] ?? ListPlus
  return (
    <div className={cn(
      'flex items-center gap-2.5 rounded-xl border px-3 py-2 text-[0.8rem]',
      a.estado === 'error' ? 'border-rose-200 bg-rose-50/70 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300'
        : a.estado === 'deshecha' ? 'border-zinc-200 bg-zinc-50 text-zinc-400 line-through dark:border-white/5 dark:bg-white/[0.02]'
          : 'border-emerald-200/80 bg-emerald-50/60 text-zinc-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-zinc-100',
    )}>
      <Icono className={cn('h-4 w-4 shrink-0', a.estado === 'hecha' && 'text-emerald-600 dark:text-emerald-400')} />
      <p className="min-w-0 flex-1 leading-snug">
        {a.resumen}
        {a.estado === 'error' && a.error && <span className="block text-[0.72rem] no-underline opacity-80">No se pudo: {a.error}</span>}
      </p>
      {a.estado === 'deshecha' && <span className="shrink-0 text-[0.7rem] no-underline">Deshecha</span>}
      {onDeshacer && (
        <button
          type="button"
          onClick={onDeshacer}
          disabled={deshaciendo}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.72rem] font-semibold text-zinc-500 transition-colors hover:bg-white hover:text-zinc-900 disabled:opacity-50 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <RotateCcw className="h-3 w-3" /> Deshacer
        </button>
      )}
    </div>
  )
}

function Avatar() {
  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-navy)] text-[0.6rem] font-bold tracking-wide text-white dark:bg-[var(--brand-accent)]" aria-hidden>
      LM
    </div>
  )
}

function Pensando() {
  return (
    <div className="flex h-6 items-center gap-1" aria-label="Pensando">
      {[0, 150, 300].map((d) => (
        <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" style={{ animationDelay: `${d}ms` }} />
      ))}
    </div>
  )
}

function hora(iso: string): string {
  const d = new Date(iso)
  const hoy = new Date()
  const mismoDia = d.toDateString() === hoy.toDateString()
  const hh = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
  return mismoDia ? hh : `${d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })} ${hh}`
}
