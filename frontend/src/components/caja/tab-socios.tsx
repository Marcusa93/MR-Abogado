import { useMemo, useState } from 'react'
import { ArrowLeftRight, ChevronLeft, ChevronRight, Handshake, Loader2, Pencil, Trash2, Users } from 'lucide-react'
import {
  useSocios, useMovimientosSocios, useBorrarMovimientoSocio, useGastos, useIngresos, usePersonasEstudio,
  usePuedeAdministrarCaja, useCambiosMoneda, useBorrarCambioMoneda,
  calcularCuentaSocios, CATEGORIAS_CON_BENEFICIARIO, GASTO_CATEGORIAS,
  type MonedaCaja, type MovimientoSocio, type Gasto, type CuentaSocioMoneda,
} from '@/hooks/use-caja'
import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { toast } from '@/stores/toast-store'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'
import { fmt } from './caja-dialogs'

// Cuenta de socios: cada socio tiene su porcentaje del resultado (ingresos − gastos).
// Lo que se lleva es un retiro; lo que pone, un aporte. Saldo = parte − retiros + aportes.

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
const CATEGORIA_LABEL: Record<string, string> = Object.fromEntries(GASTO_CATEGORIAS.map(c => [c.value, c.label]))
const TAG = 'inline-flex shrink-0 items-center rounded-full border px-2 py-px text-[10.5px] font-semibold'
const PANEL = 'rounded-xl border border-white/10 bg-white/[0.02]'

type Modo = 'todo' | 'anio' | 'mes'
const dosDig = (n: number) => String(n).padStart(2, '0')

function rango(modo: Modo, anio: number, mes: number): { desde?: string; hasta?: string; etiqueta: string } {
  if (modo === 'todo') return { etiqueta: 'Desde que se lleva la caja' }
  if (modo === 'anio') return { desde: `${anio}-01-01`, hasta: `${anio + 1}-01-01`, etiqueta: String(anio) }
  const sig = mes === 12 ? `${anio + 1}-01-01` : `${anio}-${dosDig(mes + 1)}-01`
  return { desde: `${anio}-${dosDig(mes)}-01`, hasta: sig, etiqueta: `${MESES[mes - 1]} ${anio}` }
}

const signo = (n: number, moneda: MonedaCaja) => `${n < 0 ? '−' : ''}${fmt(Math.round(Math.abs(n)), moneda)}`

/** Resumen compacto para la pestaña Resumen: saldo acumulado de cada socio. */
export function SociosResumenCard({ onVer }: { onVer: () => void }) {
  const { data: socios = [] } = useSocios()
  const { data: movimientos = [] } = useMovimientosSocios()
  const { data: gastos = [] } = useGastos(undefined)
  const { data: ingresos = [] } = useIngresos()
  const { data: cambios = [] } = useCambiosMoneda()
  const cuenta = useMemo(() => calcularCuentaSocios(socios, ingresos, gastos, movimientos, cambios), [socios, ingresos, gastos, movimientos, cambios])
  const hoy = new Date()
  const r = rango('mes', hoy.getFullYear(), hoy.getMonth() + 1)
  const delMes = movimientos.filter(m => m.tipo === 'retiro' && m.fecha >= r.desde! && m.fecha < r.hasta!)
  if (socios.length === 0) return null
  return (
    <button onClick={onVer} className="app-card w-full p-4 text-left">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Handshake className="h-4 w-4 text-cyan-400" />
          <h3 className="text-[15px] font-bold tracking-tight text-white">Socios</h3>
        </div>
        <span className="text-[11px] text-zinc-500">Saldo acumulado · ver detalle</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {cuenta.porSocio.map(({ socio, ARS }) => {
          const retirosMes = delMes.filter(m => m.socio_id === socio.socio_id && m.moneda === 'ARS').reduce((a, m) => a + m.monto, 0)
          return (
            <div key={socio.socio_id} className="rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2">
              <p className="text-sm font-semibold text-zinc-100">{socio.nombre} <span className="text-[11px] font-normal text-zinc-500">{socio.porcentaje} %</span></p>
              <p className={cn('text-lg font-extrabold tabular-nums', ARS.saldo >= 0 ? 'text-emerald-300' : 'text-amber-300')}>
                {ARS.saldo >= 0 ? 'Puede retirar ' : 'Retiró de más '}{fmt(Math.round(Math.abs(ARS.saldo)))}
              </p>
              <p className="text-[11px] text-zinc-500 tabular-nums">Retiros este mes: {fmt(retirosMes)}</p>
            </div>
          )
        })}
      </div>
    </button>
  )
}

export function TabSocios({ onEditar }: { onEditar: (m: MovimientoSocio) => void }) {
  const hoy = new Date()
  const [modo, setModo] = useState<Modo>('todo')
  const [anio, setAnio] = useState(hoy.getFullYear())
  const [mes, setMes] = useState(hoy.getMonth() + 1)
  const { data: socios = [], isLoading: ls } = useSocios()
  const { data: movimientos = [], isLoading: lm } = useMovimientosSocios()
  const { data: gastos = [], isLoading: lg } = useGastos(undefined)
  const { data: ingresos = [], isLoading: li } = useIngresos()
  const { data: personas = [] } = usePersonasEstudio()
  const { data: cambios = [], isLoading: lc } = useCambiosMoneda()
  const borrarCambio = useBorrarCambioMoneda()
  const [confirmarCambio, setConfirmarCambio] = useState<string | null>(null)
  const borrar = useBorrarMovimientoSocio()
  const esAdmin = usePuedeAdministrarCaja()
  const [confirmar, setConfirmar] = useState<string | null>(null)

  const r = rango(modo, anio, mes)
  const enPeriodo = (f: string) => (!r.desde || f >= r.desde) && (!r.hasta || f < r.hasta)
  const cuenta = useMemo(
    () => calcularCuentaSocios(socios, ingresos, gastos, movimientos, cambios, r.desde, r.hasta),
    [socios, ingresos, gastos, movimientos, cambios, r.desde, r.hasta],
  )
  const hayUSD = cuenta.ingresos.USD !== 0 || cuenta.gastos.USD !== 0 || cuenta.cambios.USD !== 0 || cuenta.retiros.USD !== 0 || cuenta.aportes.USD !== 0
  const cambiosPeriodo = cambios.filter(c => enPeriodo(c.fecha))
  const nombreSocio = (id: string) => socios.find(s => s.socio_id === id)?.nombre ?? 'Socio'
  const movsPeriodo = movimientos.filter(m => enPeriodo(m.fecha))

  // Retiros por mes (para ver el ritmo de cada socio)
  const porMes = useMemo(() => {
    const mapa = new Map<string, { resultado: number; retiros: Record<string, number> }>()
    const fila = (k: string) => mapa.get(k) ?? (mapa.set(k, { resultado: 0, retiros: {} }), mapa.get(k)!)
    for (const i of ingresos) if (i.moneda === 'ARS' && enPeriodo(i.fecha)) fila(i.fecha.slice(0, 7)).resultado += Number(i.monto)
    for (const g of gastos) if (g.moneda === 'ARS' && enPeriodo(g.fecha)) fila(g.fecha.slice(0, 7)).resultado -= Number(g.monto)
    for (const m of movimientos) {
      if (m.tipo !== 'retiro' || m.moneda !== 'ARS' || !enPeriodo(m.fecha)) continue
      const f = fila(m.fecha.slice(0, 7))
      f.retiros[m.socio_id] = (f.retiros[m.socio_id] ?? 0) + m.monto
    }
    return [...mapa.entries()].sort((a, b) => b[0].localeCompare(a[0]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ingresos, gastos, movimientos, r.desde, r.hasta])

  // Pagos a abogados y personal (gastos con persona o de categorías de personas)
  const pagos = useMemo(() => {
    const grupos = new Map<string, Gasto[]>()
    for (const g of gastos) {
      if (!enPeriodo(g.fecha)) continue
      if (!g.beneficiario_id && !CATEGORIAS_CON_BENEFICIARIO.has(g.categoria)) continue
      const k = g.beneficiario_id ?? 'sin'
      grupos.set(k, [...(grupos.get(k) ?? []), g])
    }
    return [...grupos.entries()].map(([k, items]) => ({
      id: k,
      nombre: k === 'sin' ? 'Sin persona indicada' : personas.find(p => p.id === k)?.nombre ?? 'Persona',
      activo: k === 'sin' ? true : personas.find(p => p.id === k)?.activo ?? true,
      totalARS: items.filter(g => g.moneda === 'ARS').reduce((a, g) => a + Number(g.monto), 0),
      totalUSD: items.filter(g => g.moneda === 'USD').reduce((a, g) => a + Number(g.monto), 0),
      items: items.sort((a, b) => b.fecha.localeCompare(a.fecha)),
    })).sort((a, b) => (a.id === 'sin' ? 1 : b.id === 'sin' ? -1 : b.totalARS - a.totalARS))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gastos, personas, r.desde, r.hasta])
  const [abierto, setAbierto] = useState<string | null>(null)

  if (ls || lm || lg || li || lc) return <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-zinc-500" /></div>
  if (socios.length === 0) return <EmptyState icon={Users} title="Sin socios cargados" description="La participación de cada socio se configura en la base (caja_socios)." />

  const mover = (d: number) => {
    if (modo === 'anio') setAnio(anio + d)
    if (modo === 'mes') {
      let m = mes + d, y = anio
      if (m === 0) { m = 12; y -= 1 }
      if (m === 13) { m = 1; y += 1 }
      setMes(m); setAnio(y)
    }
  }

  return (
    <div className="space-y-5">
      {/* Período */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="segmented" role="group" aria-label="Período">
          {(['todo', 'anio', 'mes'] as const).map(m => (
            <button key={m} onClick={() => setModo(m)} aria-pressed={modo === m} className="px-3 text-xs font-semibold">
              {m === 'todo' ? 'Todo' : m === 'anio' ? 'Año' : 'Mes'}
            </button>
          ))}
        </div>
        {modo !== 'todo' && (
          <div className="flex items-center gap-1">
            <button onClick={() => mover(-1)} className="btn btn-ghost btn-icon h-7 w-7"><ChevronLeft className="h-4 w-4" /></button>
            <span className="min-w-[8rem] text-center text-sm font-semibold text-zinc-200">{r.etiqueta}</span>
            <button onClick={() => mover(1)} className="btn btn-ghost btn-icon h-7 w-7"><ChevronRight className="h-4 w-4" /></button>
          </div>
        )}
        {modo === 'todo' && <span className="text-xs text-zinc-500">{r.etiqueta}</span>}
      </div>

      {/* Resultado y caja */}
      <div className={cn(PANEL, 'grid grid-cols-2 gap-3 p-4 md:grid-cols-5')}>
        <Cifra titulo="Ingresos" valor={cuenta.ingresos} hayUSD={hayUSD} color="text-emerald-300" />
        <Cifra titulo="Gastos" valor={cuenta.gastos} hayUSD={hayUSD} color="text-rose-300" />
        <Cifra titulo="Cambios de moneda" valor={cuenta.cambios} hayUSD={hayUSD} color="text-sky-300" conSigno />
        <Cifra titulo="Resultado a repartir" valor={cuenta.resultado} hayUSD={hayUSD} color="text-zinc-100"
          nota={cuenta.cambios.ARS !== 0 || cuenta.cambios.USD !== 0 ? 'Ingresos − gastos ± cambios' : undefined} />
        <Cifra titulo="Debería haber en caja" valor={cuenta.enCaja} hayUSD={hayUSD} color="text-cyan-300"
          nota={modo === 'todo' ? 'Resultado − retiros + aportes' : 'Movimiento del período'} />
      </div>

      {/* Cuenta de cada socio */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {cuenta.porSocio.map(({ socio, ARS, USD }) => (
          <div key={socio.socio_id} className={cn(PANEL, 'p-4')}>
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h3 className="text-[15px] font-bold text-white">{socio.nombre}</h3>
              <span className={cn(TAG, 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300')}>{socio.porcentaje} % del resultado</span>
            </div>
            <LineasSocio c={ARS} moneda="ARS" porcentaje={socio.porcentaje} />
            {hayUSD && <div className="mt-3 border-t border-white/5 pt-3"><LineasSocio c={USD} moneda="USD" porcentaje={socio.porcentaje} /></div>}
          </div>
        ))}
      </div>
      <p className="-mt-2 text-[11px] text-zinc-500">
        Saldo = {cuenta.porSocio[0]?.socio.porcentaje ?? 50} % de (ingresos − gastos ± cambios de moneda) − retiros + aportes. Los retiros no son gastos del estudio; pesos y dólares se cuentan por separado.
      </p>

      {/* Retiros por mes */}
      {porMes.length > 1 && (
        <div className={cn(PANEL, 'overflow-x-auto')}>
          <table className="w-full text-sm">
            <thead className="bg-white/[0.03] text-[10.5px] font-bold uppercase tracking-[0.12em] text-zinc-400">
              <tr>
                <th className="px-3 py-2 text-left">Mes</th>
                <th className="px-3 py-2 text-right">Resultado (ARS)</th>
                {cuenta.porSocio.map(({ socio }) => <th key={socio.socio_id} className="px-3 py-2 text-right">Retiró {socio.nombre.split(' ')[0]}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {porMes.map(([k, f]) => (
                <tr key={k}>
                  <td className="px-3 py-1.5 text-zinc-300">{MESES[Number(k.slice(5, 7)) - 1].slice(0, 3)} {k.slice(0, 4)}</td>
                  <td className={cn('px-3 py-1.5 text-right tabular-nums', f.resultado >= 0 ? 'text-zinc-200' : 'text-rose-300')}>{signo(f.resultado, 'ARS')}</td>
                  {cuenta.porSocio.map(({ socio }) => (
                    <td key={socio.socio_id} className="px-3 py-1.5 text-right tabular-nums text-amber-200">
                      {f.retiros[socio.socio_id] ? fmt(f.retiros[socio.socio_id]) : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Movimientos */}
      <div>
        <h3 className="mb-2 text-sm font-semibold text-zinc-100">Retiros y aportes <span className="font-normal text-zinc-500">· {movsPeriodo.length}</span></h3>
        {movsPeriodo.length === 0 ? (
          <p className={cn(PANEL, 'px-3 py-3 text-xs text-zinc-500')}>Sin retiros ni aportes en este período.</p>
        ) : (
          <div className={cn(PANEL, 'divide-y divide-white/5')}>
            {movsPeriodo.map(m => (
              <div key={m.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-20 shrink-0 text-[11px] tabular-nums text-zinc-500">{formatDate(m.fecha)}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium text-zinc-100">{nombreSocio(m.socio_id)}</span>
                    <span className={cn(TAG, m.tipo === 'retiro' ? 'border-amber-500/30 bg-amber-500/10 text-amber-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300')}>
                      {m.tipo === 'retiro' ? 'retiro' : 'aporte'}
                    </span>
                    {m.ingreso_id && <span className={cn(TAG, 'border-white/10 text-zinc-400')}>se quedó un cobro</span>}
                    {m.gasto_id && <span className={cn(TAG, 'border-white/10 text-zinc-400')}>pagó un gasto</span>}
                  </div>
                  {m.descripcion && <p className="truncate text-xs text-zinc-500">{m.descripcion}</p>}
                </div>
                <span className={cn('shrink-0 text-sm font-bold tabular-nums', m.tipo === 'retiro' ? 'text-amber-200' : 'text-emerald-300')}>
                  {m.tipo === 'retiro' ? '−' : '+'}{fmt(m.monto, m.moneda)}
                </span>
                {esAdmin && (
                  <>
                    <button onClick={() => onEditar(m)} className="rounded p-1 text-zinc-500 hover:text-cyan-400" title="Editar"><Pencil className="h-3.5 w-3.5" /></button>
                    <button onClick={() => setConfirmar(m.id)} className="rounded p-1 text-zinc-500 hover:text-rose-400" title="Eliminar"><Trash2 className="h-3.5 w-3.5" /></button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cambios de moneda */}
      <div>
        <h3 className="mb-1 text-sm font-semibold text-zinc-100">Cambios de moneda <span className="font-normal text-zinc-500">· {cambiosPeriodo.length}</span></h3>
        <p className="mb-2 text-[11px] text-zinc-500">Vender o comprar dólares no es ingreso ni gasto: pasa plata de una moneda a la otra. Registralo con “Cambio de moneda”.</p>
        {cambiosPeriodo.length === 0 ? (
          <p className={cn(PANEL, 'px-3 py-3 text-xs text-zinc-500')}>Sin cambios de moneda en este período.</p>
        ) : (
          <div className={cn(PANEL, 'divide-y divide-white/5')}>
            {cambiosPeriodo.map(c => (
              <div key={c.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-20 shrink-0 text-[11px] tabular-nums text-zinc-500">{formatDate(c.fecha)}</span>
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-zinc-100 tabular-nums">
                    {c.sentido === 'usd_a_ars'
                      ? <>{fmt(c.monto_usd, 'USD')} → {fmt(c.monto_ars)}</>
                      : <>{fmt(c.monto_ars)} → {fmt(c.monto_usd, 'USD')}</>}
                    <span className="ml-2 text-[11px] text-zinc-500">a {fmt(Math.round(c.monto_ars / c.monto_usd))} por dólar</span>
                  </p>
                  {c.descripcion && <p className="truncate text-xs text-zinc-500">{c.descripcion}</p>}
                </div>
                {esAdmin && (
                  <button onClick={() => setConfirmarCambio(c.id)} className="rounded p-1 text-zinc-500 hover:text-rose-400" title="Eliminar"><Trash2 className="h-3.5 w-3.5" /></button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pagos a abogados y personal */}
      <div>
        <h3 className="mb-1 text-sm font-semibold text-zinc-100">Pagos a abogados y personal</h3>
        <p className="mb-2 text-[11px] text-zinc-500">
          Son gastos del estudio (se reparten entre los socios). Para que un pago aparezca con nombre, al cargar el gasto elegí “¿A quién se le pagó?”.
        </p>
        {pagos.length === 0 ? (
          <p className={cn(PANEL, 'px-3 py-3 text-xs text-zinc-500')}>Sin pagos en este período.</p>
        ) : (
          <div className={cn(PANEL, 'divide-y divide-white/5')}>
            {pagos.map(p => (
              <div key={p.id}>
                <button onClick={() => setAbierto(abierto === p.id ? null : p.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-white/[0.02]">
                  <span className={cn('min-w-0 flex-1 truncate text-sm font-medium', p.id === 'sin' ? 'text-zinc-400' : 'text-zinc-100')}>
                    {p.nombre}{!p.activo && <span className="ml-1.5 text-[11px] font-normal text-zinc-500">(ya no está)</span>}
                  </span>
                  <span className="text-[11px] text-zinc-500">{p.items.length} pago{p.items.length !== 1 ? 's' : ''}</span>
                  <span className="text-sm font-bold tabular-nums text-rose-200">
                    {fmt(p.totalARS)}{p.totalUSD > 0 && <> + {fmt(p.totalUSD, 'USD')}</>}
                  </span>
                </button>
                {abierto === p.id && (
                  <div className="space-y-1 px-3 pb-2">
                    {p.items.map(g => (
                      <div key={g.id} className="flex items-center gap-3 rounded-md bg-white/[0.02] px-2 py-1 text-xs">
                        <span className="w-20 shrink-0 tabular-nums text-zinc-500">{formatDate(g.fecha)}</span>
                        <span className="min-w-0 flex-1 truncate text-zinc-300">{g.descripcion || '—'}</span>
                        <span className="text-zinc-500">{CATEGORIA_LABEL[g.categoria] ?? g.categoria}</span>
                        <span className="tabular-nums text-zinc-200">{fmt(Number(g.monto), g.moneda)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!confirmarCambio}
        onClose={() => setConfirmarCambio(null)}
        onConfirm={async () => {
          if (!confirmarCambio) return
          try { await borrarCambio.mutateAsync(confirmarCambio); toast.success('Cambio eliminado') }
          catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo eliminar') }
          setConfirmarCambio(null)
        }}
        title="Eliminar cambio de moneda"
        description="¿Seguro que querés eliminar este cambio de moneda?"
        confirmLabel="Eliminar"
        variant="danger"
      />
      <ConfirmDialog
        open={!!confirmar}
        onClose={() => setConfirmar(null)}
        onConfirm={async () => {
          if (!confirmar) return
          try { await borrar.mutateAsync(confirmar); toast.success('Movimiento eliminado') }
          catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo eliminar') }
          setConfirmar(null)
        }}
        title="Eliminar movimiento"
        description="¿Seguro que querés eliminar este retiro o aporte? Si estaba atado a un gasto o un cobro, esos quedan como están."
        confirmLabel="Eliminar"
        variant="danger"
      />
    </div>
  )
}

function Cifra({ titulo, valor, hayUSD, color, nota, conSigno }: { titulo: string; valor: Record<MonedaCaja, number>; hayUSD: boolean; color: string; nota?: string; conSigno?: boolean }) {
  return (
    <div>
      <p className="text-[11px] text-zinc-500">{titulo}</p>
      <p className={cn('text-lg font-extrabold tracking-tight tabular-nums', color)}>{conSigno && valor.ARS > 0 ? '+' : ''}{signo(valor.ARS, 'ARS')}</p>
      {hayUSD && valor.USD !== 0 && <p className={cn('text-xs tabular-nums opacity-80', color)}>{valor.USD > 0 ? '+ ' : ''}{signo(valor.USD, 'USD')}</p>}
      {nota && <p className="text-[10.5px] text-zinc-600">{nota}</p>}
    </div>
  )
}

function LineasSocio({ c, moneda, porcentaje }: { c: CuentaSocioMoneda; moneda: MonedaCaja; porcentaje: number }) {
  return (
    <div className="space-y-1 text-sm">
      <Linea label={`Le corresponde (${porcentaje} %)`} valor={signo(c.parte, moneda)} />
      <Linea label="Retiró" valor={c.retiros ? `−${fmt(Math.round(c.retiros), moneda)}` : '—'} className="text-amber-200" />
      {c.aportes > 0 && <Linea label="Aportó" valor={`+${fmt(Math.round(c.aportes), moneda)}`} className="text-emerald-300" />}
      <div className="flex items-baseline justify-between border-t border-white/5 pt-1.5">
        <span className="text-xs font-semibold text-zinc-300">{c.saldo >= 0 ? 'Puede retirar' : 'Retiró de más'}</span>
        <span className={cn('text-base font-extrabold tabular-nums', c.saldo >= 0 ? 'text-emerald-300' : 'text-amber-300')}>
          {fmt(Math.round(Math.abs(c.saldo)), moneda)}
        </span>
      </div>
    </div>
  )
}

function Linea({ label, valor, className }: { label: string; valor: string; className?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-xs text-zinc-500">{label}</span>
      <span className={cn('tabular-nums text-zinc-200', className)}>{valor}</span>
    </div>
  )
}
