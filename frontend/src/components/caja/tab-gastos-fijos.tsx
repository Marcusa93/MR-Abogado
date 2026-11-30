import { useState } from 'react'
import { TrendingDown, Loader2, Plus, Pencil, Trash2 } from 'lucide-react'
import {
  useGastosFijos, useToggleGastoFijo, useDeleteGastoFijo, usePersonasEstudio, usePuedeAdministrarCaja, useSocios,
  GASTO_CATEGORIAS, detalleCompartido,
  type GastoFijo, type GastoFijoPendiente,
} from '@/hooks/use-caja'
import { EmptyState } from '@/components/shared/empty-state'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { toast } from '@/stores/toast-store'
import { formatDate, hoyISO } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'
import { fmt, DialogRegistrarFijo } from './caja-dialogs'

const CATEGORIA_GASTO_LABEL: Record<string, string> = Object.fromEntries(GASTO_CATEGORIAS.map(c => [c.value, c.label]))

// ─── GastosFijosCard ──────────────────────────────────────────────────────────

/** "lo paga Marco Rossi · se registra solo el día 6" */
function useDetallePago() {
  const { data: socios = [] } = useSocios()
  return (g: { pagado_por: string | null; automatico: boolean; fecha_inicio: string }) => {
    const partes: string[] = []
    const socio = g.pagado_por ? socios.find(s => s.socio_id === g.pagado_por)?.nombre : null
    if (socio) partes.push(`lo paga ${socio}`)
    if (g.automatico) partes.push(`se registra solo el día ${Math.min(Number(g.fecha_inicio.slice(8, 10)) || 1, 28)}`)
    return partes.length ? partes.join(' · ') : null
  }
}

export function GastosFijosCard({ gastosFijos, onEdit }: { gastosFijos: GastoFijoPendiente[]; onEdit?: (gf: GastoFijo) => void }) {
  const { data: todos = [] } = useGastosFijos()
  const [registrando, setRegistrando] = useState<GastoFijoPendiente | null>(null)
  const pendientes = gastosFijos.filter(g => g.estado === 'pendiente')
  const registrados = gastosFijos.filter(g => g.estado === 'registrado')

  return (
    <div className={cn(
      'rounded-xl border p-4',
      pendientes.length > 0
        ? 'border-orange-500/30 bg-orange-500/[0.04]'
        : 'border-emerald-500/30 bg-emerald-500/[0.04]'
    )}>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          {pendientes.length > 0
            ? <TrendingDown className="h-4 w-4 text-orange-400" />
            : <TrendingDown className="h-4 w-4 text-emerald-400" />
          }
          <h3 className="text-sm font-semibold text-zinc-100">Gastos fijos del mes</h3>
          <span className="text-[10px] text-zinc-500">
            {registrados.length} de {gastosFijos.length} registrados
          </span>
        </div>
        {pendientes.length > 0 && (
          <span className="text-[11px] font-medium text-orange-300">
            {pendientes.length} pendiente{pendientes.length !== 1 ? 's' : ''}
          </span>
        )}
      </div>
      <div className="space-y-1.5">
        {gastosFijos.map((g) => {
          const completo = todos.find(t => t.id === g.gasto_fijo_id)
          return (
            <GastoFijoPendienteRow
              key={g.gasto_fijo_id}
              gasto={g}
              onRegistrar={() => setRegistrando(g)}
              onEdit={onEdit && completo ? () => onEdit(completo) : undefined}
            />
          )
        })}
      </div>
      <p className="mt-2 text-[11px] text-zinc-500">
        Si el monto cambió (aumento de alquiler, una factura distinta), cargalo al registrar: podés dejarlo como el nuevo monto fijo.
      </p>
      {registrando && <DialogRegistrarFijo fijo={registrando} onClose={() => setRegistrando(null)} />}
    </div>
  )
}

// ─── GastoFijoPendienteRow ────────────────────────────────────────────────────

export function GastoFijoPendienteRow({ gasto, onRegistrar, onEdit }: { gasto: GastoFijoPendiente; onRegistrar: () => void; onEdit?: () => void }) {
  const detallePago = useDetallePago()
  const registrado = gasto.estado === 'registrado'
  const distinto = registrado && gasto.monto_registrado != null && Number(gasto.monto_registrado) !== Number(gasto.monto)
  return (
    <div className={cn(
      'flex items-center gap-3 rounded-md border border-white/5 px-3 py-2',
      registrado ? 'opacity-60' : 'bg-white/[0.02]'
    )}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-zinc-100 truncate">{gasto.descripcion}</p>
        <p className="text-[11px] text-zinc-500">
          {CATEGORIA_GASTO_LABEL[gasto.categoria] ?? gasto.categoria}
          {detalleCompartido(gasto) && <> · {detalleCompartido(gasto)}</>}
          {detallePago(gasto) && <> · {detallePago(gasto)}</>}
          {distinto && <> · se registró {fmt(Number(gasto.monto_registrado), gasto.moneda)}</>}
        </p>
      </div>
      <span className="text-sm font-semibold text-zinc-100 tabular-nums shrink-0">
        {fmt(Number(gasto.monto), gasto.moneda)}
      </span>
      {onEdit && (
        <button onClick={onEdit} className="rounded p-1 text-zinc-500 hover:text-cyan-400 shrink-0" title="Editar el gasto fijo">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
      {registrado ? (
        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300 shrink-0">
          ✓ Registrado
        </span>
      ) : (
        <button
          onClick={onRegistrar}
          className="inline-flex items-center gap-1 rounded-md bg-orange-500/15 px-2 py-1 text-[11px] font-medium text-orange-300 hover:bg-orange-500/25 transition-colors shrink-0"
        >
          <Plus className="h-3 w-3" />
          Registrar
        </button>
      )}
    </div>
  )
}

// ─── TabGastosFijos ───────────────────────────────────────────────────────────

export function TabGastosFijos({ onEdit }: { onEdit: (gf: GastoFijo) => void }) {
  const { data: gastosFijos = [], isLoading } = useGastosFijos()
  const { data: personas = [] } = usePersonasEstudio()
  const persona = (id: string | null) => (id ? personas.find(p => p.id === id)?.nombre : null)
  const hoy = hoyISO()
  const vencido = (gf: GastoFijo) => Boolean(gf.fecha_fin && gf.fecha_fin < hoy)
  const esAdmin = usePuedeAdministrarCaja()
  const detallePago = useDetallePago()
  const toggle = useToggleGastoFijo()
  const deleteGastoFijo = useDeleteGastoFijo()
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  if (isLoading) return (
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
    </div>
  )

  if (gastosFijos.length === 0) {
    return (
      <EmptyState
        icon={TrendingDown}
        title="Sin gastos fijos"
        description="Cargá los gastos recurrentes del estudio (alquiler, sueldos, servicios) y el sistema te va a recordar registrarlos cada mes."
      />
    )
  }

  return (
    <>
      {/* Mobile: cards */}
      <div className="md:hidden space-y-2">
        {gastosFijos.map((gf) => (
          <div key={gf.id} className={cn('rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2.5', (!gf.activo || vencido(gf)) && 'opacity-50')}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100 truncate">{gf.descripcion}</p>
                <p className="mt-0.5 text-[11px] text-zinc-500">
                  {CATEGORIA_GASTO_LABEL[gf.categoria] ?? gf.categoria}
                  {persona(gf.beneficiario_id) && <> · {persona(gf.beneficiario_id)}</>}
                  {detalleCompartido(gf) && <> · {detalleCompartido(gf)}</>}
                  {detallePago(gf) && <> · {detallePago(gf)}</>}
                  {' · '}desde {formatDate(gf.fecha_inicio)}
                  {gf.fecha_fin && <> · {vencido(gf) ? 'terminó el' : 'hasta'} {formatDate(gf.fecha_fin)}</>}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <span className="text-sm font-semibold text-zinc-100 tabular-nums">{fmt(Number(gf.monto), gf.moneda )}</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => esAdmin && toggle.mutate({ id: gf.id, activo: !gf.activo })}
                    disabled={!esAdmin}
                    className={cn(
                      'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium disabled:cursor-default',
                      gf.activo ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-500/15 text-zinc-400'
                    )}
                  >
                    {gf.activo ? 'Activo' : 'Inactivo'}
                  </button>
                  {esAdmin && (
                    <>
                      <button onClick={() => onEdit(gf)} className="rounded p-1 text-zinc-500 hover:text-cyan-400">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => setConfirmDelete(gf.id)} className="rounded p-1 text-zinc-500 hover:text-rose-400">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop: table */}
      <div className="hidden md:block rounded-lg border border-white/10 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-white/[0.03] text-[11px] uppercase tracking-wider text-zinc-500">
            <tr>
              <th className="text-left px-3 py-2">Descripción</th>
              <th className="text-left px-3 py-2">Categoría</th>
              <th className="text-right px-3 py-2">Monto</th>
              <th className="text-left px-3 py-2">Vigencia</th>
              <th className="text-center px-3 py-2">Estado</th>
              <th className="w-20"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {gastosFijos.map((gf) => (
              <tr key={gf.id} className={cn('hover:bg-white/[0.02]', (!gf.activo || vencido(gf)) && 'opacity-50')}>
                <td className="px-3 py-2 font-medium text-zinc-100">
                  {gf.descripcion}
                  {persona(gf.beneficiario_id) && <span className="block text-[11px] font-normal text-zinc-500">{persona(gf.beneficiario_id)}</span>}
                  {detalleCompartido(gf) && <span className="block text-[11px] font-normal text-zinc-500">{detalleCompartido(gf)}</span>}
                  {detallePago(gf) && <span className="block text-[11px] font-normal text-zinc-500">{detallePago(gf)}</span>}
                </td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center rounded-full bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                    {CATEGORIA_GASTO_LABEL[gf.categoria] ?? gf.categoria}
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-medium text-zinc-100 tabular-nums">{fmt(Number(gf.monto), gf.moneda )}</td>
                <td className="px-3 py-2 text-zinc-400 text-[11px]">
                  Desde {formatDate(gf.fecha_inicio)}
                  {gf.fecha_fin && <> · {vencido(gf) ? 'terminó el' : 'hasta'} {formatDate(gf.fecha_fin)}</>}
                </td>
                <td className="px-3 py-2 text-center">
                  <button
                    onClick={() => esAdmin && toggle.mutate({ id: gf.id, activo: !gf.activo })}
                    disabled={!esAdmin}
                    className={cn(
                      'inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium disabled:cursor-default',
                      gf.activo ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-500/15 text-zinc-400'
                    )}
                  >
                    {gf.activo ? 'Activo' : 'Inactivo'}
                  </button>
                </td>
                <td className="px-3 py-2">
                  {esAdmin && (
                    <div className="flex items-center gap-1">
                      <button onClick={() => onEdit(gf)} className="rounded p-1 text-zinc-500 hover:text-cyan-400" title="Editar">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => setConfirmDelete(gf.id)} className="rounded p-1 text-zinc-500 hover:text-rose-400" title="Eliminar">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return
          try { await deleteGastoFijo.mutateAsync(confirmDelete); toast.success('Gasto fijo eliminado') }
          catch (e) { toast.error(e instanceof Error ? e.message : 'Error al eliminar') }
          setConfirmDelete(null)
        }}
        title="Eliminar gasto fijo"
        description="¿Seguro que querés eliminar este gasto fijo? Los gastos ya registrados no se modifican."
        confirmLabel="Eliminar"
        variant="danger"
      />
    </>
  )
}
