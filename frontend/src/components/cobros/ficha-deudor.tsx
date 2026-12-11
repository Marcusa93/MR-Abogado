// Ficha del deudor en un panel lateral: saldo, acciones de un toque (WhatsApp, llamada, pago), historia y cierre
// (incobrable o judicial).

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { Ban, Gavel, HandCoins, MessageCircle, MessageSquarePlus, Pencil, Phone, RotateCcw, X } from 'lucide-react'
import { toast } from '@/stores/toast-store'
import { confirmar } from '@/lib/confirmar'
import { numeroWhatsApp } from '@/lib/utils/telefono'
import { fechaCorta, mensajeDeudor, pesos, sugerirCierre, type Canal } from '@/lib/cobros/calculos'
import { useCambiarEstado, useDeudor, useGestiones, useRegistrarGestion } from '@/hooks/use-cobros'
import { LineaTiempo } from './linea-tiempo'
import { BarraMora, EstadoChip, ProximaGestion } from './ui'
import { DialogoDeudor, DialogoGestion, DialogoJudicial, DialogoPago } from './dialogos'

export function FichaDeudor({ id, cliente, alCerrar }: { id: string | null; cliente: string; alCerrar: () => void }) {
  const { data: d } = useDeudor(id ?? undefined)
  const { data: gestiones = [] } = useGestiones({ deudorId: id ?? undefined, limite: 200 })
  const registrar = useRegistrarGestion()
  const cambiar = useCambiarEstado()
  const [dialogo, setDialogo] = useState<null | 'gestion' | 'pago' | 'judicial' | 'editar'>(null)
  const [canal, setCanal] = useState<Canal>('llamada')

  useEffect(() => {
    if (!id) return
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !dialogo) alCerrar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [id, dialogo, alCerrar])

  if (!id) return null

  async function whatsapp() {
    if (!d?.telefono) return toast.warning('El deudor no tiene teléfono cargado')
    const texto = mensajeDeudor(d, cliente)
    window.open(`https://wa.me/${numeroWhatsApp(d.telefono)}?text=${encodeURIComponent(texto)}`, '_blank')
    try {
      await registrar.mutateAsync({ deudor_id: d.id, canal: 'whatsapp', resultado: 'contactado', detalle: `Mensaje enviado: «${texto}»` })
      toast.success('WhatsApp registrado', 'Si responde, cargá el resultado con «Registrar gestión»')
    } catch { /* el mensaje igual se abrió */ }
  }

  function llamar() {
    if (!d?.telefono) return toast.warning('El deudor no tiene teléfono cargado')
    window.location.href = `tel:${d.telefono.replace(/[^\d+]/g, '')}`
    setCanal('llamada')
    setDialogo('gestion')
  }

  async function incobrable() {
    if (!d) return
    const motivo = window.prompt('Motivo (ej. sin bienes, domicilio desconocido, monto que no justifica el juicio):', '')
    if (motivo === null) return
    await cambiar.mutateAsync({ id: d.id, estado: 'incobrable', motivo_incobrable: motivo.trim() || null })
    toast.success('Marcado como incobrable')
  }

  async function reabrir() {
    if (!d || !(await confirmar({ titulo: 'Reabrir la gestión', descripcion: `${d.nombre} vuelve a la agenda de hoy.`, confirmar: 'Reabrir' }))) return
    await cambiar.mutateAsync({ id: d.id, estado: 'en_gestion', proxima_gestion: new Date().toISOString().slice(0, 10) })
  }

  const cerrado = d && ['pagado', 'incobrable', 'judicial'].includes(d.estado)

  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-[#01101e]/40" onClick={alCerrar} />
      <aside className="relative flex h-full w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl dark:bg-[#141d27] animate-in slide-in-from-right duration-200">
        {!d ? <div className="p-8 text-sm text-zinc-500">Cargando…</div> : (
          <>
            <div className="dashboard-hero rounded-none border-0 p-5 text-white">
              <div className="relative">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#66accc]">{d.cartera_nombre}</p>
                    <h2 className="mt-0.5 truncate text-lg font-extrabold">{d.nombre}</h2>
                    <p className="truncate text-xs text-white/60">{[d.referencia, d.concepto].filter(Boolean).join(' · ') || '—'}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => setDialogo('editar')} className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Editar"><Pencil className="h-4 w-4" /></button>
                    <button type="button" onClick={alCerrar} className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Cerrar"><X className="h-4 w-4" /></button>
                  </div>
                </div>
                <div className="mt-4 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50">Saldo actualizado</p>
                    <p className="text-3xl font-extrabold tabular-nums text-[#a9d2e5]">{pesos(d.saldo)}</p>
                  </div>
                  <EstadoChip estado={d.estado} className="bg-white/90" />
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/10 pt-3 text-xs">
                  <div><p className="text-white/50">Capital</p><p className="font-bold tabular-nums">{pesos(d.capital)}</p></div>
                  <div><p className="text-white/50">Interés ({d.tasa_aplicada ?? 0}% mens.)</p><p className="font-bold tabular-nums">{pesos(d.interes)}</p></div>
                  <div><p className="text-white/50">Pagado</p><p className="font-bold tabular-nums text-emerald-300">{pesos(d.pagado)}</p></div>
                </div>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {!cerrado && (
                <div className="grid grid-cols-4 gap-2">
                  <Accion icono={MessageCircle} texto="WhatsApp" onClick={whatsapp} color="text-emerald-600 dark:text-emerald-400" />
                  <Accion icono={Phone} texto="Llamar" onClick={llamar} color="text-sky-600 dark:text-sky-400" />
                  <Accion icono={MessageSquarePlus} texto="Gestión" onClick={() => { setCanal('llamada'); setDialogo('gestion') }} />
                  <Accion icono={HandCoins} texto="Pago" onClick={() => setDialogo('pago')} color="text-emerald-600 dark:text-emerald-400" />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-zinc-100 p-4 text-xs dark:border-white/[0.07]">
                <Dato rotulo="Próxima gestión"><ProximaGestion fecha={d.proxima_gestion} /></Dato>
                <Dato rotulo="Mora"><BarraMora dias={d.dias_mora} /></Dato>
                <Dato rotulo="Teléfono">{d.telefono ?? '—'}</Dato>
                <Dato rotulo="DNI / CUIT">{d.documento ?? '—'}</Dato>
                <Dato rotulo="En mora desde">{fechaCorta(d.fecha_mora)}</Dato>
                <Dato rotulo="Gestiones">{d.gestiones}{d.ultima_gestion ? ` · última ${fechaCorta(d.ultima_gestion)}` : ''}</Dato>
                {d.estado === 'promesa' && d.promesa_fecha && (
                  <Dato rotulo="Promesa" className="col-span-2">
                    <span className="font-semibold text-amber-600 dark:text-amber-400">{pesos(d.promesa_monto ?? d.saldo)} para el {fechaCorta(d.promesa_fecha)}</span>
                  </Dato>
                )}
                {d.email && <Dato rotulo="Email" className="col-span-2">{d.email}</Dato>}
                {d.domicilio && <Dato rotulo="Domicilio" className="col-span-2">{d.domicilio}</Dato>}
                {d.notas && <Dato rotulo="Notas" className="col-span-2">{d.notas}</Dato>}
                {d.motivo_incobrable && <Dato rotulo="Motivo incobrable" className="col-span-2">{d.motivo_incobrable}</Dato>}
                {d.expediente_id && (
                  <Dato rotulo="Expediente" className="col-span-2"><Link to={`/expedientes/${d.expediente_id}`} className="dashboard-link">Ver el expediente judicial</Link></Dato>
                )}
              </div>

              {sugerirCierre(d) && (
                <div className="rounded-2xl border border-amber-500/30 bg-amber-500/8 p-3 text-xs text-amber-800 dark:text-amber-300">
                  Más de un año de mora, sin pagos y {d.gestiones} gestiones sin resultado: conviene decidir si va a juicio o se da por incobrable.
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-500">Historia</h3>
                <LineaTiempo gestiones={gestiones} />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t border-zinc-100 p-4 dark:border-white/[0.07]">
              {cerrado ? (
                <button type="button" className="btn btn-secondary btn-sm" onClick={reabrir}><RotateCcw className="h-3.5 w-3.5" /> Reabrir gestión</button>
              ) : (
                <>
                  <button type="button" className="btn btn-ghost btn-sm text-rose-600" onClick={incobrable}><Ban className="h-3.5 w-3.5" /> Incobrable</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialogo('judicial')}><Gavel className="h-3.5 w-3.5" /> Pasar a judicial</button>
                </>
              )}
            </div>
          </>
        )}
      </aside>

      <DialogoGestion abierta={dialogo === 'gestion'} alCerrar={() => setDialogo(null)} deudor={d} canalInicial={canal} />
      <DialogoPago abierta={dialogo === 'pago'} alCerrar={() => setDialogo(null)} deudor={d ?? null} />
      <DialogoJudicial abierta={dialogo === 'judicial'} alCerrar={() => setDialogo(null)} deudor={d ?? null} />
      {d && <DialogoDeudor abierta={dialogo === 'editar'} alCerrar={() => setDialogo(null)} carteraId={d.cartera_id} deudor={d} />}
    </div>,
    document.body,
  )
}

function Accion({ icono: I, texto, onClick, color }: { icono: React.ComponentType<{ className?: string }>; texto: string; onClick: () => void; color?: string }) {
  return (
    <button type="button" onClick={onClick}
      className="flex flex-col items-center gap-1.5 rounded-2xl border border-zinc-200 py-3 text-xs font-semibold text-zinc-700 transition hover:-translate-y-0.5 hover:border-[#577c8e]/40 hover:shadow-md dark:border-white/10 dark:text-zinc-200">
      <I className={`h-5 w-5 ${color ?? 'text-[#577c8e] dark:text-[#66accc]'}`} />
      {texto}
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
