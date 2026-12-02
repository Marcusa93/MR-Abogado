// Movimientos por validar (caja_pendientes). En el expediente, sus abogados cargan cobros, pagos, gastos o
// recordatorios; en Caja general, Marco los valida (se vuelven ingresos o gastos reales) o los rechaza.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, Check, Loader2, Plus, Trash2, X } from 'lucide-react'
import { toast } from '@/stores/toast-store'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'
import { GASTO_CATEGORIAS, INGRESO_TIPOS, usePuedeAdministrarCaja, type MonedaCaja } from '@/hooks/use-caja'
import { useAuth } from '@/hooks/use-auth'
import {
  type CajaPendiente, type TipoPendiente, useBajaPendiente, useCrearPendiente, usePendientesExpediente,
  usePendientesGeneral, useRechazarPendiente, useValidarPendiente,
} from '@/hooks/use-caja-pendientes'

const CATEGORIAS_GASTO_EXP = GASTO_CATEGORIAS.filter((c) => c.grupo === 'Causas' || c.value === 'honorarios_externos' || c.value === 'otro')
const ETIQUETA_CAT: Record<string, string> = Object.fromEntries([
  ...GASTO_CATEGORIAS.map((c) => [c.value, c.label]), ...INGRESO_TIPOS.map((t) => [t.value, t.label]),
])

const fmt = (n: number | null, moneda: MonedaCaja = 'ARS') =>
  n == null ? 'Sin monto' : `${moneda === 'USD' ? 'US$ ' : '$ '}${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(n)}`

const hoyAr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })

const ESTADO_CLASE: Record<CajaPendiente['estado'], string> = {
  pendiente: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  validado: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  rechazado: 'bg-zinc-500/15 text-zinc-600 dark:text-zinc-400',
}

const nombre = (p: CajaPendiente) => [p.autor?.nombre, p.autor?.apellido].filter(Boolean).join(' ') || 'Alguien del estudio'

// ── En el expediente ────────────────────────────────────────────────────────

export function PendientesExpediente({ expedienteId }: { expedienteId: string }) {
  const { data = [], isLoading } = usePendientesExpediente(expedienteId)
  const [abierto, setAbierto] = useState(false)
  const baja = useBajaPendiente()
  const { user } = useAuth()
  const admin = usePuedeAdministrarCaja()
  const pendientes = data.filter((p) => p.estado === 'pendiente')
  const resueltos = data.filter((p) => p.estado !== 'pendiente').slice(0, 8)

  return (
    <div className="app-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-amber-500" />
          <h3 className="text-sm font-bold">Por validar</h3>
          {pendientes.length > 0 && <span className="rounded-full bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">{pendientes.length}</span>}
        </div>
        <button onClick={() => setAbierto(true)} className="btn btn-primary btn-sm"><Plus className="h-3.5 w-3.5" /> Cargar</button>
      </div>
      <p className="mb-3 text-xs text-zinc-500">
        Cobros, pagos del cliente, gastos o recordatorios de algo que vence. Marco los valida en Caja general y ahí
        pasan a la contabilidad del expediente.
      </p>
      {isLoading ? <Loader2 className="h-4 w-4 animate-spin text-zinc-500" /> : data.length === 0 ? (
        <p className="text-xs text-zinc-500">Nada cargado todavía.</p>
      ) : (
        <ul className="space-y-1.5">
          {[...pendientes, ...resueltos].map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-xs dark:border-white/10">
              <span className="w-16 tabular-nums text-zinc-500">{formatDate(p.fecha)}</span>
              <span className={cn('rounded-full px-1.5 text-[10px] font-semibold', p.tipo === 'ingreso' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300')}>
                {p.tipo === 'ingreso' ? 'Cobro' : 'Gasto'}{p.categoria ? ` · ${ETIQUETA_CAT[p.categoria] ?? p.categoria}` : ''}
              </span>
              <span className="min-w-0 flex-1 truncate">{p.descripcion}</span>
              <span className="font-semibold tabular-nums">{fmt(p.monto, p.moneda)}</span>
              <span className={cn('rounded-full px-1.5 text-[10px] font-semibold', ESTADO_CLASE[p.estado])} title={p.motivo_rechazo ?? undefined}>
                {p.estado === 'pendiente' ? 'Pendiente' : p.estado === 'validado' ? 'Validado' : 'Rechazado'}
              </span>
              {p.estado === 'pendiente' && (p.creado_por === user?.id || admin) && (
                <button onClick={() => { if (confirm('¿Dar de baja este movimiento?')) baja.mutate(p.id) }} className="rounded p-1 text-zinc-500 hover:text-rose-500" title="Dar de baja">
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
              {p.estado === 'rechazado' && p.motivo_rechazo && <span className="w-full pl-16 text-[11px] text-zinc-500">Motivo: {p.motivo_rechazo}</span>}
            </li>
          ))}
        </ul>
      )}
      {abierto && <CargarPendienteDialog expedienteId={expedienteId} onClose={() => setAbierto(false)} />}
    </div>
  )
}

function CargarPendienteDialog({ expedienteId, onClose }: { expedienteId: string; onClose: () => void }) {
  const crear = useCrearPendiente()
  const [tipo, setTipo] = useState<TipoPendiente>('gasto')
  const [monto, setMonto] = useState('')
  const [moneda, setMoneda] = useState<MonedaCaja>('ARS')
  const [fecha, setFecha] = useState(hoyAr())
  const [categoria, setCategoria] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [recuperable, setRecuperable] = useState(false)

  const guardar = () => {
    if (!descripcion.trim()) { toast.error('Contá qué es'); return }
    const n = monto.trim() ? Number(monto.replace(/\./g, '').replace(',', '.')) : null
    if (n != null && (!Number.isFinite(n) || n <= 0)) { toast.error('El monto no es válido'); return }
    crear.mutate({
      expediente_id: expedienteId, tipo, monto: n, moneda, fecha, categoria: categoria || null,
      descripcion: descripcion.trim(), recuperable: tipo === 'gasto' && recuperable,
    }, {
      onSuccess: () => { toast.success('Cargado. Queda para que Marco lo valide.'); onClose() },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo cargar'),
    })
  }

  const opciones = tipo === 'gasto' ? CATEGORIAS_GASTO_EXP : INGRESO_TIPOS
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" onClick={onClose}>
      <div className="app-card w-full max-w-md p-5 shadow-2xl max-h-[90vh] !overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold">Cargar para validar</h3>
          <button onClick={onClose} className="rounded p-1 text-zinc-500" aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3">
          <div className="segmented inline-flex">
            <button onClick={() => { setTipo('gasto'); setCategoria('') }} aria-pressed={tipo === 'gasto'} className="px-3 text-xs font-semibold">Gasto</button>
            <button onClick={() => { setTipo('ingreso'); setCategoria('') }} aria-pressed={tipo === 'ingreso'} className="px-3 text-xs font-semibold">Cobro o pago del cliente</button>
          </div>
          <label className="block text-xs font-semibold">Qué es
            <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="field mt-1"
              placeholder={tipo === 'gasto' ? 'Tasa de justicia, pericia, cédulas…' : 'Anticipo de honorarios, cuota 2 de 3…'} />
          </label>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <label className="block text-xs font-semibold">Monto
              <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" className="field mt-1" placeholder="Opcional en un recordatorio" />
            </label>
            <label className="block text-xs font-semibold">Moneda
              <select value={moneda} onChange={(e) => setMoneda(e.target.value as MonedaCaja)} className="field mt-1">
                <option value="ARS">$</option><option value="USD">US$</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-semibold">Fecha o vencimiento
              <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="field mt-1" />
            </label>
            <label className="block text-xs font-semibold">{tipo === 'gasto' ? 'Categoría' : 'Tipo'}
              <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className="field mt-1">
                <option value="">Sin elegir</option>
                {opciones.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          </div>
          {tipo === 'gasto' && (
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={recuperable} onChange={(e) => setRecuperable(e.target.checked)} />
              Se le recupera al cliente
            </label>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn btn-ghost">Cancelar</button>
          <button onClick={guardar} disabled={crear.isPending} className="btn btn-primary">
            {crear.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Cargar
          </button>
        </div>
      </div>
    </div>
  )
}

// ── En Caja general ─────────────────────────────────────────────────────────

export function PendientesGeneral() {
  const { data = [], isLoading } = usePendientesGeneral()
  const admin = usePuedeAdministrarCaja()
  const pendientes = data.filter((p) => p.estado === 'pendiente')
  const resueltos = data.filter((p) => p.estado !== 'pendiente').sort((a, b) => (b.validado_at ?? '').localeCompare(a.validado_at ?? ''))

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-zinc-500" /></div>
  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-1 text-sm font-bold">Para validar ({pendientes.length})</h2>
        <p className="mb-3 text-xs text-zinc-500">
          Lo cargan los abogados en la caja de cada expediente. Al validar se registra el ingreso o el gasto del expediente
          {admin ? '; podés corregir el monto, la fecha o la categoría antes.' : '. Validar es solo de Marco.'}
        </p>
        {pendientes.length === 0 ? <p className="text-sm text-zinc-500">No hay nada esperando.</p> : (
          <div className="space-y-2">{pendientes.map((p) => <FilaValidar key={p.id} p={p} admin={admin} />)}</div>
        )}
      </section>
      {resueltos.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-bold">Resueltos en los últimos 30 días</h2>
          <ul className="space-y-1">
            {resueltos.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <span className={cn('rounded-full px-1.5 text-[10px] font-semibold', ESTADO_CLASE[p.estado])}>{p.estado === 'validado' ? 'Validado' : 'Rechazado'}</span>
                <span className="tabular-nums">{fmt(p.monto, p.moneda)}</span>
                <span className="truncate">{p.descripcion}</span>
                <span className="text-zinc-500">· {p.expediente?.caratula ?? 'Expediente'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function FilaValidar({ p, admin }: { p: CajaPendiente; admin: boolean }) {
  const validar = useValidarPendiente()
  const rechazar = useRechazarPendiente()
  const [monto, setMonto] = useState(p.monto != null ? String(p.monto) : '')
  const [fecha, setFecha] = useState(p.fecha)
  const [categoria, setCategoria] = useState(p.categoria ?? '')
  const vencido = p.fecha < hoyAr()
  const opciones = p.tipo === 'gasto' ? GASTO_CATEGORIAS : INGRESO_TIPOS

  const ok = () => {
    const n = Number(monto.replace(/\./g, '').replace(',', '.'))
    if (!Number.isFinite(n) || n <= 0) { toast.error('Poné el monto para validarlo'); return }
    validar.mutate({ id: p.id, monto: n, fecha, categoria: categoria || null }, {
      onSuccess: () => toast.success(p.tipo === 'gasto' ? 'Gasto registrado en el expediente' : 'Ingreso registrado en el expediente'),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo validar'),
    })
  }
  const no = () => {
    const motivo = window.prompt('¿Por qué lo rechazás? (lo ve quien lo cargó)') ?? undefined
    if (motivo === undefined) return
    rechazar.mutate({ id: p.id, motivo }, {
      onSuccess: () => toast.success('Rechazado'),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo rechazar'),
    })
  }

  return (
    <div className="app-card p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={cn('rounded-full px-1.5 text-[10px] font-semibold', p.tipo === 'ingreso' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300')}>
          {p.tipo === 'ingreso' ? 'Cobro' : 'Gasto'}
        </span>
        <span className="font-semibold">{p.descripcion}</span>
        {p.recuperable && <span className="rounded-full bg-amber-500/10 px-1.5 text-[10px] text-amber-700 dark:text-amber-300">recuperable</span>}
        {vencido && <span className="rounded-full bg-red-500/10 px-1.5 text-[10px] font-semibold text-red-600">venció {formatDate(p.fecha)}</span>}
      </div>
      <p className="mt-1 text-[11px] text-zinc-500">
        <Link to={`/expedientes/${p.expediente_id}?tab=caja`} className="underline-offset-2 hover:underline">{p.expediente?.caratula ?? 'Ver expediente'}</Link>
        {p.expediente?.numero ? ` · ${p.expediente.numero}` : ''} · cargó {nombre(p)} el {formatDate(p.created_at)}
      </p>
      {admin ? (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-[11px] font-semibold">Monto ({p.moneda === 'USD' ? 'US$' : '$'})
            <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" className="field mt-0.5 h-8 w-32" />
          </label>
          <label className="text-[11px] font-semibold">Fecha
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="field mt-0.5 h-8" />
          </label>
          <label className="text-[11px] font-semibold">{p.tipo === 'gasto' ? 'Categoría' : 'Tipo'}
            <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className="field mt-0.5 h-8">
              <option value="">{p.tipo === 'gasto' ? 'Otro' : 'Honorario de expediente'}</option>
              {opciones.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <div className="ml-auto flex gap-2">
            <button onClick={no} disabled={rechazar.isPending} className="btn btn-ghost btn-sm text-red-600"><X className="h-3.5 w-3.5" /> Rechazar</button>
            <button onClick={ok} disabled={validar.isPending} className="btn btn-primary btn-sm">
              {validar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Validar
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-1 text-xs font-semibold tabular-nums">{fmt(p.monto, p.moneda)} · {formatDate(p.fecha)}</p>
      )}
    </div>
  )
}
