// Expediente LM — columna Operativo: el estado del proceso siempre a la vista.
// Ficha procesal, pendientes, audiencias y escritos en curso. Es lectura: se opera desde el chat.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, CalendarClock, ChevronDown, CircleDot, ListChecks, PenLine, Plus, ScrollText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDate, formatDateWithWeekday } from '@/lib/utils/date-helpers'
import { useFicha } from '@/hooks/use-ficha'
import { useFuentesLm, type FuenteCitada } from '@/hooks/use-expediente-lm'
import { conteoPrueba, ETIQUETA_ESTADO } from '@/lib/expedientes/ficha'
import type { ResultadoEstadoVital } from '@/lib/expediente-lm/estado-vital'

interface TareaOp { id: string; titulo: string; estado: string; fecha_vencimiento: string | null; prioridad: string; asignado?: { nombre: string | null; apellido: string | null } | null }
interface AudienciaOp { id: string; fecha: string; hora: string | null; estado: string; notas: string | null }

interface Props {
  expedienteId: string
  vital: ResultadoEstadoVital
  tareas: TareaOp[]
  audiencias: AudienciaOp[]
  activa: FuenteCitada | null
}

const TONO: Record<ResultadoEstadoVital['estado'], string> = {
  concluido: 'bg-zinc-400',
  pausado: 'bg-zinc-400',
  con_pendientes: 'bg-amber-500',
  sin_movimiento: 'bg-sky-400',
  en_tramite: 'bg-emerald-500',
}

export function LmOperativo({ expedienteId, vital, tareas, audiencias, activa }: Props) {
  const navigate = useNavigate()
  const { data: ficha, isLoading: cargandoFicha } = useFicha(expedienteId)
  const { data: fuentes } = useFuentesLm(expedienteId)
  const [fichaAbierta, setFichaAbierta] = useState(false)

  const hoy = new Date().toISOString().slice(0, 10)
  const abiertas = tareas
    .filter((t) => t.estado === 'PENDIENTE' || t.estado === 'EN_PROGRESO')
    .sort((a, b) => (a.fecha_vencimiento ?? '9999').localeCompare(b.fecha_vencimiento ?? '9999'))
  const proximas = audiencias
    .filter((a) => (a.estado === 'PENDIENTE' || a.estado === 'CONFIRMADA') && a.fecha >= hoy)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
  const escritosEnCurso = (fuentes?.escritos ?? []).filter((e) => !e.presentado_sae_at && !['PRESENTADO', 'ARCHIVADO', 'DESCARTADO'].includes(e.estado.toUpperCase()))
  const prueba = ficha ? conteoPrueba(ficha.prueba) : []
  const ultimasResoluciones = ficha ? [...ficha.resoluciones].slice(-2).reverse() : []
  const fichaResaltada = activa?.tipo === 'ficha'

  return (
    <div className="h-full space-y-5 overflow-y-auto px-4 pb-6 pt-4">
      {/* Estado */}
      <section>
        <Titulo>Estado</Titulo>
        <div className="flex items-start gap-2.5">
          <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', TONO[vital.estado])} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{vital.etiqueta}</p>
            {vital.detalle && <p className="text-xs text-zinc-500 dark:text-zinc-400">{vital.detalle}</p>}
          </div>
        </div>
        {vital.datosViejos && (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[0.72rem] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            La última sincronización con SAE tiene más de un día: puede haber novedades que todavía no se ven.
          </p>
        )}
      </section>

      {/* Ficha procesal */}
      <section className={cn('rounded-xl transition-shadow', fichaResaltada && 'ring-1 ring-[var(--brand-accent)] ring-offset-4 ring-offset-transparent')}>
        <Titulo icono={ScrollText}>Ficha procesal</Titulo>
        {cargandoFicha ? (
          <div className="space-y-1.5"><div className="h-3 w-full animate-pulse rounded bg-zinc-100 dark:bg-white/5" /><div className="h-3 w-2/3 animate-pulse rounded bg-zinc-100 dark:bg-white/5" /></div>
        ) : !ficha ? (
          <p className="text-xs leading-relaxed text-zinc-500">Todavía no hay ficha. Contale al chat de qué se trata el proceso y se arma sola.</p>
        ) : (
          <div className="space-y-3">
            {ficha.proximo_paso && (
              <div className="rounded-lg border-l-2 border-[var(--brand-accent)] bg-[var(--brand-ice)]/30 px-3 py-2 dark:bg-white/5">
                <p className="text-[0.66rem] font-bold uppercase tracking-wider text-[var(--brand-accent)]">Próximo paso</p>
                <p className="mt-0.5 whitespace-pre-line text-[0.8rem] leading-snug text-zinc-800 dark:text-zinc-100">{ficha.proximo_paso}</p>
              </div>
            )}
            {ficha.resumen && (
              <p className={cn('whitespace-pre-line text-[0.8rem] leading-relaxed text-zinc-600 dark:text-zinc-300', !fichaAbierta && 'line-clamp-4')}>{ficha.resumen}</p>
            )}
            {fichaAbierta && (
              <div className="space-y-2.5 text-[0.78rem] leading-relaxed text-zinc-600 dark:text-zinc-300">
                {ficha.demanda && <Campo titulo="Demanda">{ficha.demanda}</Campo>}
                {ficha.contestacion && <Campo titulo="Contestación">{ficha.contestacion}</Campo>}
                {ficha.prueba.length > 0 && (
                  <Campo titulo="Prueba">
                    <ul className="space-y-0.5">
                      {ficha.prueba.map((p) => <li key={p.id}>{p.medio}{p.detalle ? ` — ${p.detalle}` : ''} <span className="text-zinc-400">({ETIQUETA_ESTADO[p.estado].toLowerCase()})</span></li>)}
                    </ul>
                  </Campo>
                )}
                {ficha.resoluciones.length > 0 && (
                  <Campo titulo="Resoluciones">
                    <ul className="space-y-0.5">{ficha.resoluciones.map((r) => <li key={r.id}><span className="tabular-nums text-zinc-400">{r.fecha}</span> {r.texto}</li>)}</ul>
                  </Campo>
                )}
              </div>
            )}
            {!fichaAbierta && (prueba.length > 0 || ultimasResoluciones.length > 0) && (
              <div className="space-y-1.5 text-[0.74rem] text-zinc-500 dark:text-zinc-400">
                {prueba.length > 0 && <p><span className="font-semibold text-zinc-600 dark:text-zinc-300">Prueba:</span> {prueba.map((x) => `${x.n} ${ETIQUETA_ESTADO[x.estado].toLowerCase()}`).join(' · ')}</p>}
                {ultimasResoluciones.map((r) => <p key={r.id} className="line-clamp-2"><span className="tabular-nums">{r.fecha}</span> · {r.texto}</p>)}
              </div>
            )}
            <button type="button" onClick={() => setFichaAbierta((v) => !v)} className="inline-flex items-center gap-1 text-[0.72rem] font-semibold text-[var(--brand-accent)] hover:underline">
              {fichaAbierta ? 'Ver menos' : 'Ver ficha completa'}
              <ChevronDown className={cn('h-3 w-3 transition-transform', fichaAbierta && 'rotate-180')} />
            </button>
            {!ficha.revisada && <p className="text-[0.68rem] text-zinc-400">La armó la IA y nadie la revisó todavía.</p>}
          </div>
        )}
      </section>

      {/* Pendientes */}
      <section>
        <Titulo icono={ListChecks} cantidad={abiertas.length}>Pendientes</Titulo>
        {abiertas.length === 0 ? (
          <p className="text-xs text-zinc-500">Nada pendiente. Pedile al chat lo que haya que agendar.</p>
        ) : (
          <ul className="space-y-1.5">
            {abiertas.slice(0, 8).map((t) => {
              const vencida = !!t.fecha_vencimiento && t.fecha_vencimiento.slice(0, 10) < hoy
              return (
                <li key={t.id} className={cn('flex items-start gap-2 rounded-lg px-1 py-0.5', activa?.id === t.id && 'bg-[var(--brand-ice)]/50 dark:bg-white/10')}>
                  <CircleDot className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', vencida ? 'text-rose-500' : 'text-zinc-300 dark:text-zinc-600')} />
                  <div className="min-w-0">
                    <p className="text-[0.8rem] leading-snug text-zinc-800 dark:text-zinc-100">{t.titulo}</p>
                    <p className={cn('text-[0.68rem] tabular-nums', vencida ? 'font-semibold text-rose-500' : 'text-zinc-400')}>
                      {t.fecha_vencimiento ? `${vencida ? 'Venció' : 'Vence'} ${formatDate(t.fecha_vencimiento)}` : 'Sin fecha'}
                      {t.asignado?.nombre ? ` · ${t.asignado.nombre}` : ''}
                    </p>
                  </div>
                </li>
              )
            })}
            {abiertas.length > 8 && <li className="pl-6 text-[0.7rem] text-zinc-400">y {abiertas.length - 8} más</li>}
          </ul>
        )}
      </section>

      {/* Audiencias */}
      {proximas.length > 0 && (
        <section>
          <Titulo icono={CalendarClock} cantidad={proximas.length}>Audiencias</Titulo>
          <ul className="space-y-1.5">
            {proximas.slice(0, 4).map((a) => (
              <li key={a.id} className={cn('rounded-lg px-1 py-0.5', activa?.id === a.id && 'bg-[var(--brand-ice)]/50 dark:bg-white/10')}>
                <p className="text-[0.8rem] font-medium capitalize text-zinc-800 dark:text-zinc-100">
                  {formatDateWithWeekday(a.fecha)}{a.hora ? ` · ${a.hora.slice(0, 5)}` : ''}
                </p>
                {a.notas && <p className="line-clamp-2 text-[0.72rem] text-zinc-500">{a.notas}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Escritos */}
      <section>
        <Titulo icono={PenLine} cantidad={escritosEnCurso.length}>Escritos en curso</Titulo>
        {escritosEnCurso.length > 0 && (
          <ul className="mb-2 space-y-1">
            {escritosEnCurso.slice(0, 5).map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => navigate(`/escritos/${e.id}`)} className="w-full rounded-lg px-1 py-0.5 text-left hover:bg-zinc-100 dark:hover:bg-white/5">
                  <p className="line-clamp-1 text-[0.8rem] text-zinc-800 dark:text-zinc-100">{e.titulo}</p>
                  <p className="text-[0.68rem] text-zinc-400">{e.estado.toLowerCase()} · {formatDate(e.created_at)}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          onClick={() => navigate(`/escritos?nuevo=1&expediente=${expedienteId}`)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-2.5 py-1.5 text-[0.74rem] font-medium text-zinc-600 transition-colors hover:border-[var(--brand-accent)] hover:text-[var(--brand-navy)] dark:border-white/15 dark:text-zinc-300"
        >
          <Plus className="h-3.5 w-3.5" /> Nuevo escrito
        </button>
      </section>
    </div>
  )
}

function Titulo({ children, icono: Icono, cantidad }: { children: React.ReactNode; icono?: typeof ScrollText; cantidad?: number }) {
  return (
    <h3 className="mb-2 flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
      {Icono && <Icono className="h-3.5 w-3.5" />}
      {children}
      {!!cantidad && <span className="rounded-full bg-zinc-100 px-1.5 text-[0.65rem] tabular-nums tracking-normal dark:bg-white/10">{cantidad}</span>}
    </h3>
  )
}

function Campo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[0.66rem] font-bold uppercase tracking-wider text-zinc-400">{titulo}</p>
      <div className="mt-0.5 whitespace-pre-line">{children}</div>
    </div>
  )
}
