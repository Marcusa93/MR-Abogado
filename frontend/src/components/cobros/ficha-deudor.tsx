// Ficha del deudor en un panel lateral: saldo, acciones de un toque (WhatsApp con plantillas, llamada, gestión,
// pago), historia y cierre (incobrable o judicial). Con una cola (agenda del día) se recorre de a uno: al registrar
// una gestión o un pago pasa solo al siguiente. Atajos: W, L, G, P, ← →, Esc.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import {
  Ban, ChevronLeft, ChevronRight, Gavel, HandCoins, MessageCircle, MessageSquarePlus, Pencil, Phone, RotateCcw, Sparkles, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import { confirmar } from '@/lib/confirmar'
import { numeroWhatsApp } from '@/lib/utils/telefono'
import { PLANTILLAS, fechaCorta, hoyISO, pesos, sugerirCierre, type Canal, type DeudorSaldo, type Plantilla } from '@/lib/cobros/calculos'
import { useCambiarEstado, useDeudor, useGestiones, useRegistrarGestion } from '@/hooks/use-cobros'
import { LineaTiempo } from './linea-tiempo'
import { BarraMora, EstadoChip, ProximaGestion } from './ui'
import { DialogoDeudor, DialogoGestion, DialogoIncobrable, DialogoJudicial, DialogoPago } from './dialogos'

type Dialogo = null | 'gestion' | 'pago' | 'judicial' | 'editar' | 'incobrable' | 'whatsapp'

/** La plantilla que conviene según cómo viene el caso. */
function plantillaSugerida(d: DeudorSaldo): string {
  if (d.estado === 'promesa') return 'promesa'
  if (d.gestiones === 0) return 'primer'
  if (d.gestiones >= 5 && d.pagado === 0) return 'intimacion'
  if (d.gestiones >= 3) return 'plan'
  return 'recordatorio'
}

export function FichaDeudor({ id, cliente, alCerrar, cola, alIr }: {
  id: string | null
  cliente: string
  alCerrar: () => void
  /** Ids a recorrer de a uno (la agenda del día). */
  cola?: string[]
  alIr?: (id: string) => void
}) {
  const { data: d } = useDeudor(id ?? undefined)
  const { data: gestiones = [] } = useGestiones({ deudorId: id ?? undefined, limite: 200 })
  const registrar = useRegistrarGestion()
  const cambiar = useCambiarEstado()
  const [dialogo, setDialogo] = useState<Dialogo>(null)
  const [canal, setCanal] = useState<Canal>('llamada')
  const cuerpo = useRef<HTMLDivElement>(null)
  const toque = useRef<{ x: number; y: number } | null>(null)

  const posicion = id && cola ? cola.indexOf(id) : -1
  const anterior = posicion > 0 ? cola![posicion - 1] : null
  const siguiente = posicion >= 0 && posicion < cola!.length - 1 ? cola![posicion + 1] : null
  const enCola = posicion >= 0

  const avanzar = useCallback(() => {
    if (!enCola) return
    if (siguiente) alIr?.(siguiente)
    else { toast.success('Agenda terminada', 'No quedan deudores en la lista de hoy'); alCerrar() }
  }, [enCola, siguiente, alIr, alCerrar])

  useEffect(() => { cuerpo.current?.scrollTo({ top: 0 }) }, [id])

  useEffect(() => {
    if (!id) return
    const tecla = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (dialogo || e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      const k = e.key.toLowerCase()
      if (k === 'escape') alCerrar()
      else if (k === 'arrowright' && siguiente) alIr?.(siguiente)
      else if (k === 'arrowleft' && anterior) alIr?.(anterior)
      else if (!d || ['pagado', 'incobrable', 'judicial'].includes(d.estado)) return
      else if (k === 'w') setDialogo('whatsapp')
      else if (k === 'l') llamar()
      else if (k === 'g') { setCanal('llamada'); setDialogo('gestion') }
      else if (k === 'p') setDialogo('pago')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, dialogo, d, siguiente, anterior, alCerrar, alIr])

  if (!id) return null

  async function enviarWhatsApp(p: Plantilla) {
    if (!d?.telefono) return
    const texto = p.texto(d, cliente)
    window.open(`https://wa.me/${numeroWhatsApp(d.telefono)}?text=${encodeURIComponent(texto)}`, '_blank')
    setDialogo(null)
    try {
      await registrar.mutateAsync({ deudor_id: d.id, canal: 'whatsapp', resultado: 'contactado', detalle: `${p.label}: «${texto}»` })
      toast.success('WhatsApp registrado', 'Cuando responda, cargá el resultado con «Gestión»')
    } catch { /* el mensaje igual se abrió */ }
  }

  function llamar() {
    if (!d?.telefono) return toast.warning('El deudor no tiene teléfono cargado', 'Cargalo con el lápiz de arriba')
    window.location.href = `tel:${d.telefono.replace(/[^\d+]/g, '')}`
    setCanal('llamada')
    setDialogo('gestion')
  }

  async function reabrir() {
    if (!d || !(await confirmar({ titulo: 'Reabrir la gestión', descripcion: `${d.nombre} vuelve a la agenda de hoy.`, confirmar: 'Reabrir' }))) return
    await cambiar.mutateAsync({ id: d.id, estado: 'en_gestion', proxima_gestion: hoyISO() })
    toast.success('Gestión reabierta')
  }

  const cerrado = d && ['pagado', 'incobrable', 'judicial'].includes(d.estado)
  const sugerida = d ? plantillaSugerida(d) : 'primer'

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-[#01101e]/40 backdrop-blur-[1px]" onClick={alCerrar} />
      <aside
        key={id}
        className="cobros-panel relative flex h-full w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl dark:bg-[#141d27]"
        onTouchStart={(e) => { toque.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
        onTouchEnd={(e) => {
          // Deslizar hacia la derecha cierra la ficha, como el gesto de volver del iPhone
          const t = toque.current; toque.current = null
          if (!t || dialogo) return
          const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y
          if (dx > 90 && Math.abs(dy) < 60) alCerrar()
        }}
      >
        {!d ? <div className="p-8 text-sm text-zinc-500">Cargando…</div> : (
          <>
            <div className="dashboard-hero shrink-0 rounded-none border-0 p-5 text-white">
              <div className="relative">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#66accc]">{d.cartera_nombre}</p>
                    <h2 className="mt-0.5 line-clamp-2 text-lg font-extrabold leading-tight">{d.nombre}</h2>
                    <p className="truncate text-xs text-white/60">{[d.referencia, d.concepto].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {enCola && (
                      <div className="mr-1 flex items-center rounded-lg bg-[rgb(255_255_255/0.1)]">
                        <button type="button" disabled={!anterior} onClick={() => anterior && alIr?.(anterior)} className="rounded-lg p-1.5 text-white/70 hover:text-white disabled:opacity-30" aria-label="Anterior"><ChevronLeft className="h-4 w-4" /></button>
                        <span className="px-1 text-[11px] font-bold tabular-nums">{posicion + 1} de {cola!.length}</span>
                        <button type="button" onClick={avanzar} className="rounded-lg p-1.5 text-white/70 hover:text-white" aria-label="Siguiente"><ChevronRight className="h-4 w-4" /></button>
                      </div>
                    )}
                    <button type="button" onClick={() => setDialogo('editar')} className="rounded-lg p-2 text-white/60 hover:bg-[rgb(255_255_255/0.1)] hover:text-white" aria-label="Editar"><Pencil className="h-4 w-4" /></button>
                    <button type="button" onClick={alCerrar} className="-mr-1 rounded-lg bg-[rgb(255_255_255/0.1)] p-2.5 text-white/80 hover:bg-[rgb(255_255_255/0.18)] hover:text-white sm:mr-0 sm:bg-transparent sm:p-2 sm:text-white/60" aria-label="Cerrar"><X className="h-5 w-5 sm:h-4 sm:w-4" /></button>
                  </div>
                </div>
                <div className="mt-4 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Saldo actualizado</p>
                    <p className="text-3xl font-extrabold tabular-nums text-[#a9d2e5]">{pesos(d.saldo)}</p>
                  </div>
                  <EstadoChip estado={d.estado} sobreOscuro />
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/10 pt-3 text-xs">
                  <div><p className="text-white/50">Capital</p><p className="font-bold tabular-nums">{pesos(d.capital)}</p></div>
                  <div><p className="text-white/50">Interés ({d.tasa_aplicada ?? 0} % mensual)</p><p className="font-bold tabular-nums">{pesos(d.interes)}</p></div>
                  <div><p className="text-white/50">Pagado</p><p className="font-bold tabular-nums text-emerald-300">{pesos(d.pagado)}</p></div>
                </div>
              </div>
            </div>

            <div ref={cuerpo} className="flex-1 space-y-4 overflow-y-auto p-5">
              {!cerrado && (
                <div className="grid grid-cols-4 gap-2">
                  <Accion icono={MessageCircle} texto="WhatsApp" tecla="W" onClick={() => d.telefono ? setDialogo('whatsapp') : toast.warning('El deudor no tiene teléfono cargado', 'Cargalo con el lápiz de arriba')} color="text-emerald-600 dark:text-emerald-400" />
                  <Accion icono={Phone} texto="Llamar" tecla="L" onClick={llamar} color="text-sky-600 dark:text-sky-400" />
                  <Accion icono={MessageSquarePlus} texto="Gestión" tecla="G" onClick={() => { setCanal('llamada'); setDialogo('gestion') }} />
                  <Accion icono={HandCoins} texto="Pago" tecla="P" onClick={() => setDialogo('pago')} color="text-emerald-600 dark:text-emerald-400" />
                </div>
              )}

              {d.estado === 'promesa' && d.promesa_fecha && (
                <div className={cn('flex items-center justify-between gap-3 rounded-2xl border p-3 text-sm',
                  d.promesa_fecha < hoyISO() ? 'border-rose-500/30 bg-rose-500/8 text-rose-700 dark:text-rose-300' : 'border-amber-500/30 bg-amber-500/8 text-amber-800 dark:text-amber-300')}>
                  <span>
                    {d.promesa_fecha < hoyISO() ? 'Promesa vencida: ' : d.promesa_fecha === hoyISO() ? 'Promesa que vence hoy: ' : 'Prometió '}
                    <b>{pesos(d.promesa_monto ?? d.saldo)}</b> para el {fechaCorta(d.promesa_fecha)}
                  </span>
                  <button type="button" className="btn btn-sm btn-secondary shrink-0" onClick={() => setDialogo('pago')}>Registrar pago</button>
                </div>
              )}

              {sugerirCierre(d) && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/8 p-3 text-xs text-amber-800 dark:text-amber-300">
                  Más de un año de mora, sin pagos y {d.gestiones} gestiones sin resultado: conviene decidir si va a juicio o se da por incobrable.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-zinc-100 p-4 text-xs dark:border-white/[0.07]">
                <Dato rotulo="Próxima gestión">{cerrado ? '—' : <ProximaGestion fecha={d.proxima_gestion} />}</Dato>
                <Dato rotulo="Mora"><BarraMora dias={d.dias_mora} /></Dato>
                <Dato rotulo="Teléfono">{d.telefono ?? <span className="text-zinc-400">Sin cargar</span>}</Dato>
                <Dato rotulo="DNI / CUIT">{d.documento ?? '—'}</Dato>
                <Dato rotulo="En mora desde">{fechaCorta(d.fecha_mora)}</Dato>
                <Dato rotulo="Gestiones">{d.gestiones}{d.ultima_gestion ? ` · última ${fechaCorta(hoyISO(new Date(d.ultima_gestion)))}` : ''}</Dato>
                {d.email && <Dato rotulo="Email" className="col-span-2">{d.email}</Dato>}
                {d.domicilio && <Dato rotulo="Domicilio" className="col-span-2">{d.domicilio}</Dato>}
                {d.notas && <Dato rotulo="Notas" className="col-span-2">{d.notas}</Dato>}
                {d.motivo_incobrable && <Dato rotulo="Motivo incobrable" className="col-span-2">{d.motivo_incobrable}</Dato>}
                {d.expediente_id && (
                  <Dato rotulo="Expediente" className="col-span-2"><Link to={`/expedientes/${d.expediente_id}`} className="dashboard-link">Ver el expediente judicial</Link></Dato>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-500">Historia</h3>
                <LineaTiempo gestiones={gestiones} vacio="Sin gestiones todavía. Empezá por WhatsApp: el mensaje sale armado." />
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-100 p-4 dark:border-white/[0.07]">
              {enCola && <span className="mr-auto hidden text-[11px] text-zinc-400 sm:block">Al registrar una gestión o un pago pasa al siguiente</span>}
              {cerrado ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={reabrir}><RotateCcw className="h-3.5 w-3.5" /> Reabrir gestión</button>
              ) : (
                <>
                  <button type="button" className="btn btn-ghost btn-sm text-rose-600" onClick={() => setDialogo('incobrable')}><Ban className="h-3.5 w-3.5" /> Incobrable</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialogo('judicial')}><Gavel className="h-3.5 w-3.5" /> Pasar a judicial</button>
                </>
              )}
            </div>
          </>
        )}
      </aside>

      {d && dialogo === 'whatsapp' && (
        <ElegirPlantilla deudor={d} cliente={cliente} sugerida={sugerida} alElegir={enviarWhatsApp} alCerrar={() => setDialogo(null)} />
      )}
      <DialogoGestion abierta={dialogo === 'gestion'} alCerrar={() => setDialogo(null)} deudor={d} canalInicial={canal} alGuardar={avanzar} />
      <DialogoPago abierta={dialogo === 'pago'} alCerrar={() => setDialogo(null)} deudor={d ?? null} alGuardar={avanzar} />
      <DialogoJudicial abierta={dialogo === 'judicial'} alCerrar={() => setDialogo(null)} deudor={d ?? null} />
      <DialogoIncobrable abierta={dialogo === 'incobrable'} alCerrar={() => setDialogo(null)} deudor={d ?? null} alGuardar={avanzar} />
      {d && <DialogoDeudor abierta={dialogo === 'editar'} alCerrar={() => setDialogo(null)} carteraId={d.cartera_id} deudor={d} />}
    </div>,
    document.body,
  )
}

function ElegirPlantilla({ deudor, cliente, sugerida, alElegir, alCerrar }: {
  deudor: DeudorSaldo
  cliente: string
  sugerida: string
  alElegir: (p: Plantilla) => void
  alCerrar: () => void
}) {
  const [elegida, setElegida] = useState(sugerida)
  const p = PLANTILLAS.find((x) => x.id === elegida) ?? PLANTILLAS[0]!
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); alCerrar() }
      if (e.key === 'Enter') { e.preventDefault(); alElegir(p) }
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [p, alElegir, alCerrar])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-[#01101e]/55" onClick={alCerrar} />
      <div className="relative w-full max-w-lg overflow-hidden rounded-t-2xl bg-white shadow-2xl dark:bg-[var(--card)] sm:rounded-2xl sm:border sm:border-white/10">
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3.5 dark:border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600"><MessageCircle className="h-4 w-4" /></span>
            <div>
              <p className="text-sm font-bold">WhatsApp a {deudor.nombre}</p>
              <p className="text-xs text-zinc-500">{deudor.telefono}</p>
            </div>
          </div>
          <button type="button" onClick={alCerrar} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-[rgb(255_255_255/0.1)]" aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 p-5">
          <div className="flex flex-wrap gap-1.5">
            {PLANTILLAS.map((x) => (
              <button key={x.id} type="button" className="chip" aria-pressed={x.id === elegida} data-active={x.id === elegida} onClick={() => setElegida(x.id)} title={x.detalle}>
                {x.id === sugerida && <Sparkles className="h-3 w-3 text-amber-500" />} {x.label}
              </button>
            ))}
          </div>
          <div className="rounded-2xl rounded-tl-sm bg-[#dcf8c6] p-3.5 text-[13px] leading-relaxed text-zinc-800 shadow-sm dark:bg-[#005c4b] dark:text-white">
            {p.texto(deudor, cliente)}
          </div>
          <p className="text-[11px] text-zinc-500">
            {elegida === sugerida ? 'Sugerida según cómo viene el caso. ' : ''}Se abre WhatsApp con el texto; podés corregirlo antes de mandarlo. El envío queda registrado en la historia.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={alCerrar}>Cancelar</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => alElegir(p)}><MessageCircle className="h-3.5 w-3.5" /> Abrir WhatsApp</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Accion({ icono: I, texto, tecla, onClick, color }: { icono: React.ComponentType<{ className?: string }>; texto: string; tecla: string; onClick: () => void; color?: string }) {
  return (
    <button type="button" onClick={onClick} title={`Atajo: ${tecla}`}
      className="group relative flex flex-col items-center gap-1.5 rounded-2xl border border-zinc-200 py-3 text-xs font-semibold text-zinc-700 transition hover:-translate-y-0.5 hover:border-[#577c8e]/40 hover:shadow-md dark:border-white/10 dark:text-zinc-200">
      <I className={`h-5 w-5 ${color ?? 'text-[#577c8e] dark:text-[#66accc]'}`} />
      {texto}
      <kbd className="absolute right-1.5 top-1.5 hidden rounded border border-zinc-200 px-1 text-[9px] font-bold text-zinc-400 group-hover:block dark:border-white/10 sm:block">{tecla}</kbd>
    </button>
  )
}

function Dato({ rotulo, children, className }: { rotulo: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">{rotulo}</p>
      <div className="mt-0.5 text-zinc-800 dark:text-zinc-200">{children}</div>
    </div>
  )
}
