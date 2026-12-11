// Cobros y gestiones extrajudiciales: tablero de recupero, deudores, agenda automática, actividad e informe para el
// cliente (con su enlace privado de solo lectura).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Activity, ArrowRight, CalendarCheck2, Copy, ExternalLink, FileSpreadsheet, LayoutDashboard, Link2, MessageCircle, Pencil, Play, Plus,
  Printer, Search, Send, ShieldCheck, Trash2, UserPlus, Users, Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import { PageHeader } from '@/components/shared/page-header'
import {
  ESTADOS, ORDEN_ESTADOS, calcularKpis, fechaCorta, fechaHora, fechaLocal, gestionesPorCanal, hoyISO, pesos, resumenParaCliente, sugerirCierre, urgencia,
  type DeudorSaldo, type EstadoDeudor,
} from '@/lib/cobros/calculos'
import {
  enlacePortal, nombreCliente, useAccesosPortal, useCarteras, useCrearAcceso, useDeudores, useGestiones, usePagos, useRevocarAcceso,
  type Cartera,
} from '@/hooks/use-cobros'
import { numeroWhatsApp } from '@/lib/utils/telefono'
import { TableroCobros, Tarjeta, type DestinoTablero } from '@/components/cobros/tablero'
import { LineaTiempo } from '@/components/cobros/linea-tiempo'
import { FichaDeudor } from '@/components/cobros/ficha-deudor'
import { DialogoCartera, DialogoDeudor, DialogoImportar } from '@/components/cobros/dialogos'
import { BarraMora, EstadoChip, ProximaGestion } from '@/components/cobros/ui'

const PESTANAS = [
  { id: 'tablero', label: 'Tablero', icono: LayoutDashboard },
  { id: 'agenda', label: 'Agenda', icono: CalendarCheck2 },
  { id: 'deudores', label: 'Deudores', icono: Users },
  { id: 'actividad', label: 'Actividad', icono: Activity },
  { id: 'cliente', label: 'Informe al cliente', icono: ShieldCheck },
] as const
type Pestana = (typeof PESTANAS)[number]['id']

export default function CobrosPage() {
  const [params, setParams] = useSearchParams()
  const pestana = (params.get('tab') as Pestana) || 'tablero'
  const deudorAbierto = params.get('deudor')
  const { data: carteras = [], isLoading } = useCarteras()
  const carteraId = params.get('cartera') ?? (carteras.length === 1 ? carteras[0]!.id : null)
  const cartera = carteras.find((c) => c.id === carteraId) ?? null

  const { data: deudores = [] } = useDeudores(carteraId)
  const { data: pagos = [] } = usePagos({ carteraId })
  const { data: gestiones = [] } = useGestiones({ carteraId, limite: 500 })
  const [dialogo, setDialogo] = useState<null | 'cartera' | 'editar-cartera' | 'deudor' | 'importar'>(null)
  const [cola, setCola] = useState<string[] | undefined>()

  const poner = useCallback((cambios: Record<string, string | null>, apilar = false) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(cambios)) { if (v) p.set(k, v); else p.delete(k) }
    setParams(p, { replace: !apilar })
  }, [params, setParams])
  // Abrir la ficha suma un paso al historial: el gesto o el botón «atrás» del celular la cierra
  const fichaApilada = useRef(false)
  useEffect(() => { if (!deudorAbierto) { fichaApilada.current = false; setCola(undefined) } }, [deudorAbierto])
  const abrirDeudor = useCallback((id: string | null) => {
    if (!id) {
      setCola(undefined)
      if (fichaApilada.current) { fichaApilada.current = false; window.history.back(); return }
      poner({ deudor: null })
      return
    }
    const apilar = !deudorAbierto
    if (apilar) fichaApilada.current = true
    poner({ deudor: id }, apilar)
  }, [poner, deudorAbierto])
  const irA = useCallback((id: string) => poner({ deudor: id }), [poner])
  const elegirDesdeTablero = useCallback((d: DestinoTablero) => poner({ tab: d.tab, estado: d.tab === 'deudores' ? d.estado ?? null : null }), [poner])

  const k = useMemo(() => calcularKpis(deudores), [deudores])
  // Lo de hoy, en el orden en que conviene gestionarlo: atrasadas primero y, dentro, mayor saldo
  const deHoy = useMemo(() => {
    const hoy = hoyISO()
    return deudores.filter((d) => ESTADOS[d.estado].activo && d.proxima_gestion && d.proxima_gestion <= hoy)
      .sort((a, b) => (a.proxima_gestion! < hoy ? 0 : 1) - (b.proxima_gestion! < hoy ? 0 : 1) || b.saldo - a.saldo)
      .map((d) => d.id)
  }, [deudores])
  const empezar = useCallback(() => { if (deHoy[0]) { setCola(deHoy); if (!deudorAbierto) fichaApilada.current = true; poner({ deudor: deHoy[0] }, !deudorAbierto) } }, [deHoy, poner, deudorAbierto])
  const clienteNombre = cartera ? nombreCliente(cartera.cliente) : 'el cliente'
  const titulo = cartera ? `${clienteNombre} · ${cartera.nombre}` : 'Todas las carteras'
  const clienteDe = (id: string | null) => {
    const c = carteras.find((x) => x.id === deudores.find((d) => d.id === id)?.cartera_id)
    return c ? nombreCliente(c.cliente) : clienteNombre
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Cobranza extrajudicial"
        title="Cobros y gestiones"
        subtitle="Deudores, gestiones por WhatsApp y llamada, pagos a cuenta y el informe para cada cliente."
        actions={
          <>
            {cartera && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialogo('importar')} title="Importar deudores desde Excel"><FileSpreadsheet className="h-4 w-4" /><span className="hidden sm:inline"> Importar Excel</span></button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialogo('deudor')} title="Cargar un deudor"><UserPlus className="h-4 w-4" /><span className="hidden sm:inline"> Deudor</span></button>
              </>
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialogo('cartera')}><Plus className="h-4 w-4" /> Cartera</button>
          </>
        }
      />

      {/* Carteras */}
      <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {carteras.length > 1 && (
          <button type="button" className="chip" aria-pressed={!carteraId} data-active={!carteraId} onClick={() => poner({ cartera: null })}>Todas</button>
        )}
        {carteras.map((c) => (
          <button key={c.id} type="button" className="chip max-w-[80vw] shrink-0 sm:max-w-none" aria-pressed={c.id === carteraId} data-active={c.id === carteraId} onClick={() => poner({ cartera: c.id })}>
            <span className="font-bold">{nombreCliente(c.cliente)}</span>
            <span className="truncate opacity-60">· {c.nombre}</span>
            {c.es_demo && <span className="rounded bg-amber-500/15 px-1 text-[9px] font-bold uppercase text-amber-700 dark:text-amber-300">demo</span>}
          </button>
        ))}
        {cartera && (
          <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={() => setDialogo('editar-cartera')} title="Editar la cartera"><Pencil className="h-3.5 w-3.5" /><span className="hidden sm:inline"> Editar</span></button>
        )}
      </div>

      {!isLoading && carteras.length === 0 ? (
        <section className="app-card flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="dashboard-stat-orb flex h-12 w-12 items-center justify-center rounded-2xl"><Users className="h-6 w-6" /></span>
          <h2 className="text-base font-bold">Todavía no hay carteras de cobranza</h2>
          <p className="max-w-md text-sm text-zinc-500">Creá una cartera para un cliente (por ejemplo, las cuotas impagas de un colegio), importá los deudores desde Excel y el sistema arma la agenda de gestiones.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialogo('cartera')}><Plus className="h-4 w-4" /> Crear la primera</button>
        </section>
      ) : (
        <>
          <nav className="segmented max-w-full overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {PESTANAS.map((p) => (
              <button key={p.id} type="button" aria-pressed={pestana === p.id} data-active={pestana === p.id} onClick={() => poner({ tab: p.id === 'tablero' ? null : p.id })}>
                <p.icono className="h-3.5 w-3.5" /> {p.label}
                {p.id === 'agenda' && k.paraHoy > 0 && <span className="ml-1 rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">{k.paraHoy}</span>}
              </button>
            ))}
          </nav>

          {cartera && deudores.length === 0 && (
            <section className="app-card flex flex-col items-center gap-3 px-6 py-12 text-center">
              <span className="dashboard-stat-orb flex h-12 w-12 items-center justify-center rounded-2xl"><FileSpreadsheet className="h-6 w-6" /></span>
              <h2 className="text-base font-bold">La cartera está vacía</h2>
              <p className="max-w-md text-sm text-zinc-500">Copiá las filas de la planilla del cliente (nombre, DNI, teléfono, monto, fecha) y pegalas: todos quedan en la agenda de hoy para el primer contacto.</p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setDialogo('importar')}><FileSpreadsheet className="h-4 w-4" /> Importar desde Excel</button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialogo('deudor')}><UserPlus className="h-4 w-4" /> Cargar uno</button>
              </div>
            </section>
          )}

          {pestana === 'tablero' && deudores.length > 0 && (
            <div className="space-y-4">
              {deHoy.length > 0 && <BannerHoy cantidad={deHoy.length} atrasadas={k.vencidas} saldo={deudores.filter((d) => deHoy.includes(d.id)).reduce((s, d) => s + d.saldo, 0)} alEmpezar={empezar} alVer={() => poner({ tab: 'agenda' })} />}
              <TableroCobros deudores={deudores} pagos={pagos} gestiones={gestiones} titulo={titulo} alElegir={elegirDesdeTablero} />
              <div className="grid gap-4 lg:grid-cols-2">
                <Tarjeta titulo="Mayores saldos en gestión" detalle="Dónde rinde más insistir" icono={Users}>
                  <ListaCorta deudores={deudores.filter((d) => ESTADOS[d.estado].activo).slice(0, 6)} alElegir={abrirDeudor} />
                </Tarjeta>
                <Tarjeta titulo="Actividad reciente" detalle="Últimas gestiones y pagos" icono={Activity}>
                  <LineaTiempo gestiones={gestiones.slice(0, 6)} mostrarDeudor alElegirDeudor={abrirDeudor} />
                </Tarjeta>
              </div>
            </div>
          )}
          {pestana === 'agenda' && <Agenda deudores={deudores} alElegir={abrirDeudor} alEmpezar={empezar} cantidadHoy={deHoy.length} />}
          {pestana === 'deudores' && <Deudores deudores={deudores} alElegir={abrirDeudor} mostrarCartera={!carteraId} estado={(params.get('estado') as EstadoDeudor | 'activos' | null) ?? 'todos'} alCambiarEstado={(e) => poner({ estado: e === 'todos' ? null : e })} />}
          {pestana === 'actividad' && (
            <Tarjeta titulo="Todas las gestiones" detalle={`${gestiones.length} registros`} icono={Activity}>
              <LineaTiempo gestiones={gestiones} mostrarDeudor alElegirDeudor={abrirDeudor} />
            </Tarjeta>
          )}
          {pestana === 'cliente' && (cartera
            ? <InformeCliente cartera={cartera} deudores={deudores} gestiones30={gestionesPorCanal(gestiones, 30).reduce((s, c) => s + c.cantidad, 0)} />
            : <section className="app-card p-8 text-center text-sm text-zinc-500">Elegí una cartera para ver su informe y el enlace del cliente.</section>)}
        </>
      )}

      <FichaDeudor id={deudorAbierto} cliente={clienteDe(deudorAbierto)} alCerrar={() => abrirDeudor(null)} cola={cola} alIr={irA} />
      <DialogoCartera abierta={dialogo === 'cartera'} alCerrar={() => setDialogo(null)} alCrear={(id) => poner({ cartera: id })} />
      <DialogoCartera abierta={dialogo === 'editar-cartera'} alCerrar={() => setDialogo(null)} cartera={cartera} />
      {carteraId && <DialogoDeudor abierta={dialogo === 'deudor'} alCerrar={() => setDialogo(null)} carteraId={carteraId} />}
      {carteraId && <DialogoImportar abierta={dialogo === 'importar'} alCerrar={() => setDialogo(null)} carteraId={carteraId} />}
    </div>
  )
}

function BannerHoy({ cantidad, atrasadas, saldo, alEmpezar, alVer }: { cantidad: number; atrasadas: number; saldo: number; alEmpezar: () => void; alVer: () => void }) {
  return (
    <section className="app-card flex flex-col gap-3 border-[#577c8e]/25 bg-gradient-to-r from-[#577c8e]/10 via-transparent to-transparent p-4 sm:flex-row sm:items-center sm:gap-4">
      <span className="hidden h-11 w-11 shrink-0 sm:flex items-center justify-center rounded-2xl bg-[#01101e] text-[#66accc] dark:bg-[#66accc]/15"><Zap className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
          Hoy hay {cantidad} {cantidad === 1 ? 'deudor' : 'deudores'} para gestionar{atrasadas ? `, ${atrasadas} ${atrasadas === 1 ? 'atrasado' : 'atrasados'}` : ''}
        </p>
        <p className="text-xs text-zinc-500">{pesos(saldo)} en juego. De a uno: al registrar cada gestión pasa solo al siguiente.</p>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost btn-sm flex-1 sm:flex-none" onClick={alVer}>Ver agenda</button>
        <button type="button" className="btn btn-primary btn-sm flex-1 sm:flex-none" onClick={alEmpezar}><Play className="h-3.5 w-3.5" /> Empezar</button>
      </div>
    </section>
  )
}

function ListaCorta({ deudores, alElegir }: { deudores: DeudorSaldo[]; alElegir: (id: string) => void }) {
  if (!deudores.length) return <p className="py-6 text-center text-xs text-zinc-500">Sin deudores en gestión.</p>
  const max = Math.max(...deudores.map((d) => d.saldo), 1)
  return (
    <ul className="space-y-2">
      {deudores.map((d) => (
        <li key={d.id}>
          <button type="button" onClick={() => alElegir(d.id)} className="group w-full text-left">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate font-semibold text-zinc-800 group-hover:text-[#31627b] dark:text-zinc-100 dark:group-hover:text-[#a9d2e5]">{d.nombre}</span>
              <span className="shrink-0 font-bold tabular-nums">{pesos(d.saldo)}</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
                <span className="block h-full rounded-full" style={{ width: `${(d.saldo / max) * 100}%`, background: ESTADOS[d.estado].color }} />
              </span>
              <span className="text-[11px] text-zinc-500">{ESTADOS[d.estado].label} · {d.dias_mora} d</span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  )
}

// ─── Agenda ─────────────────────────────────────────────────────────────────
function Agenda({ deudores, alElegir, alEmpezar, cantidadHoy }: { deudores: DeudorSaldo[]; alElegir: (id: string) => void; alEmpezar: () => void; cantidadHoy: number }) {
  const hoy = hoyISO()
  const activos = deudores.filter((d) => ESTADOS[d.estado].activo && d.proxima_gestion)
  const grupos = [
    { id: 'vencida', titulo: 'Atrasadas', detalle: 'Tenían que gestionarse antes de hoy', lista: activos.filter((d) => urgencia(d.proxima_gestion, hoy) === 'vencida') },
    { id: 'hoy', titulo: 'Para hoy', detalle: 'Incluye promesas que vencen hoy', lista: activos.filter((d) => d.proxima_gestion === hoy) },
    { id: 'proxima', titulo: 'Próximos 7 días', detalle: 'Ya agendadas por el sistema', lista: activos.filter((d) => d.proxima_gestion! > hoy && d.proxima_gestion! <= addDias(hoy, 7)) },
  ]
  const revisar = deudores.filter(sugerirCierre)
  return (
    <div className="space-y-4">
      <div className="app-card flex flex-wrap items-center gap-3 p-4">
        <CalendarCheck2 className="h-5 w-5 shrink-0 text-[#577c8e]" />
        <p className="min-w-0 flex-1 text-xs text-zinc-600 dark:text-zinc-300">
          La agenda se arma sola: cada resultado agenda la próxima gestión (no contesta, en 2 días; contactado, en 5; promesa, el día después de la fecha prometida; plan de pago, en 30).
        </p>
        {cantidadHoy > 0 && <button type="button" className="btn btn-primary btn-sm" onClick={alEmpezar}><Play className="h-3.5 w-3.5" /> Gestionar de a uno ({cantidadHoy})</button>}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {grupos.map((g) => (
          <Tarjeta key={g.id} titulo={`${g.titulo} (${g.lista.length})`} detalle={g.detalle}
            className={cn(g.id === 'vencida' && g.lista.length > 0 && 'ring-1 ring-rose-500/30')}>
            {g.lista.length === 0 ? <p className="py-6 text-center text-xs text-zinc-500">Nada pendiente.</p> : (
              <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                {g.lista.sort((a, b) => b.saldo - a.saldo).map((d) => (
                  <li key={d.id}>
                    <button type="button" onClick={() => alElegir(d.id)} className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition hover:bg-[#577c8e]/6">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{d.nombre}</p>
                        <p className="flex items-center gap-2 text-[11px] text-zinc-500">
                          <ProximaGestion fecha={d.proxima_gestion} /> {d.estado === 'promesa' && d.promesa_fecha ? `· prometió ${pesos(d.promesa_monto ?? 0)}` : `· ${d.gestiones} gestiones`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-bold tabular-nums">{pesos(d.saldo)}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-zinc-300" />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Tarjeta>
        ))}
      </div>
      {revisar.length > 0 && (
        <Tarjeta titulo={`Para decidir: juicio o incobrable (${revisar.length})`} detalle="Más de un año de mora, sin pagos y 4 gestiones o más sin resultado">
          <ListaCorta deudores={revisar} alElegir={alElegir} />
        </Tarjeta>
      )}
    </div>
  )
}

const addDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }

// ─── Deudores ───────────────────────────────────────────────────────────────
type Orden = 'saldo' | 'mora' | 'proxima' | 'nombre'
function Deudores({ deudores, alElegir, mostrarCartera, estado, alCambiarEstado }: {
  deudores: DeudorSaldo[]
  alElegir: (id: string) => void
  mostrarCartera: boolean
  estado: EstadoDeudor | 'activos' | 'todos'
  alCambiarEstado: (e: EstadoDeudor | 'activos' | 'todos') => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const setEstado = alCambiarEstado
  const [orden, setOrden] = useState<Orden>('saldo')
  const conteo = useMemo(() => Object.fromEntries(ORDEN_ESTADOS.map((e) => [e, deudores.filter((d) => d.estado === e).length])), [deudores])
  const lista = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return deudores
      .filter((d) => estado === 'todos' || (estado === 'activos' ? ESTADOS[d.estado].activo : d.estado === estado))
      .filter((d) => !q || [d.nombre, d.documento, d.referencia, d.concepto, d.telefono].some((x) => x?.toLowerCase().includes(q)))
      .sort((a, b) => orden === 'saldo' ? b.saldo - a.saldo : orden === 'mora' ? b.dias_mora - a.dias_mora
        : orden === 'nombre' ? a.nombre.localeCompare(b.nombre) : (a.proxima_gestion ?? '9999').localeCompare(b.proxima_gestion ?? '9999'))
  }, [deudores, busqueda, estado, orden])
  const total = lista.reduce((s, d) => s + d.saldo, 0)

  return (
    <section className="app-card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3 dark:border-white/[0.07]">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input className="field dashboard-input pl-9" placeholder="Buscar por nombre, DNI, alumno, teléfono…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        </div>
        <select className="field dashboard-input w-auto" value={orden} onChange={(e) => setOrden(e.target.value as Orden)}>
          <option value="saldo">Mayor saldo</option>
          <option value="mora">Más antigua</option>
          <option value="proxima">Próxima gestión</option>
          <option value="nombre">Nombre</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-100 px-3 py-2 dark:border-white/[0.07]">
        <button type="button" className="chip" aria-pressed={estado === 'todos'} data-active={estado === 'todos'} onClick={() => setEstado('todos')}>Todos {deudores.length}</button>
        <button type="button" className="chip" aria-pressed={estado === 'activos'} data-active={estado === 'activos'} onClick={() => setEstado('activos')}>En curso {deudores.filter((d) => ESTADOS[d.estado].activo).length}</button>
        {ORDEN_ESTADOS.filter((e) => conteo[e]).map((e) => (
          <button key={e} type="button" className="chip" aria-pressed={estado === e} data-active={estado === e} onClick={() => setEstado(e)}>
            <span className="h-2 w-2 rounded-full" style={{ background: ESTADOS[e].color }} /> {ESTADOS[e].label} {conteo[e]}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <th className="px-4 py-2.5">Deudor</th>
              <th className="px-3 py-2.5">Estado</th>
              <th className="hidden px-3 py-2.5 md:table-cell">Mora</th>
              <th className="hidden px-3 py-2.5 text-right lg:table-cell">Capital</th>
              <th className="hidden px-3 py-2.5 text-right lg:table-cell">Pagado</th>
              <th className="px-3 py-2.5 text-right">Saldo</th>
              <th className="px-4 py-2.5">Próxima</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((d) => (
              <tr key={d.id} onClick={() => alElegir(d.id)} className="cursor-pointer border-t border-zinc-100 transition hover:bg-[#577c8e]/5 dark:border-white/[0.05] dark:hover:bg-white/[0.03]">
                <td className="px-4 py-2.5">
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">{d.nombre}</p>
                  <p className="text-[11px] text-zinc-500">{[mostrarCartera ? d.cartera_nombre : null, d.referencia, d.concepto].filter(Boolean).join(' · ')}</p>
                </td>
                <td className="px-3 py-2.5"><EstadoChip estado={d.estado} /></td>
                <td className="hidden px-3 py-2.5 md:table-cell"><BarraMora dias={d.dias_mora} /></td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums text-zinc-500 lg:table-cell">{pesos(d.capital)}</td>
                <td className="hidden px-3 py-2.5 text-right tabular-nums text-emerald-600 lg:table-cell">{d.pagado ? pesos(d.pagado) : '—'}</td>
                <td className="px-3 py-2.5 text-right font-bold tabular-nums">{pesos(d.saldo)}</td>
                <td className="px-4 py-2.5">{ESTADOS[d.estado].activo ? <ProximaGestion fecha={d.proxima_gestion} /> : <span className="text-xs text-zinc-400">—</span>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-zinc-200 text-xs dark:border-white/10">
              <td className="px-4 py-2.5 font-semibold text-zinc-500" colSpan={2}>{lista.length} deudores</td>
              <td className="hidden md:table-cell" />
              <td className="hidden lg:table-cell" colSpan={2} />
              <td className="px-3 py-2.5 text-right font-extrabold tabular-nums">{pesos(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
        {lista.length === 0 && <p className="py-10 text-center text-xs text-zinc-500">No hay deudores con ese filtro.</p>}
      </div>
    </section>
  )
}

// ─── Informe y acceso del cliente ───────────────────────────────────────────
function InformeCliente({ cartera, deudores, gestiones30 }: { cartera: Cartera; deudores: DeudorSaldo[]; gestiones30: number }) {
  const { data: accesos = [] } = useAccesosPortal(cartera.id)
  const crear = useCrearAcceso()
  const revocar = useRevocarAcceso()
  const [nombre, setNombre] = useState('')
  const k = calcularKpis(deudores)
  const cliente = nombreCliente(cartera.cliente)
  const resumen = resumenParaCliente(`${cliente} · ${cartera.nombre}`, k, gestiones30)
  const honorarios = k.recuperado * (Number(cartera.honorarios_pct) / 100)
  const vigentes = accesos.filter((a) => !a.revocado_at)

  async function generar() {
    try {
      const r = await crear.mutateAsync({ cartera_id: cartera.id, nombre: nombre.trim() || null, vence_at: null })
      await navigator.clipboard?.writeText(enlacePortal(r.token)).catch(() => undefined)
      toast.success('Enlace creado y copiado', 'Solo muestra esta cartera, en modo lectura')
      setNombre('')
    } catch (e) { toast.error('No se pudo crear el enlace', String((e as Error).message)) }
  }

  function copiar(token: string) {
    navigator.clipboard?.writeText(enlacePortal(token))
    toast.success('Enlace copiado')
  }

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="space-y-4 lg:col-span-3">
        <Tarjeta titulo="Resumen para el cliente" detalle="Listo para mandar por WhatsApp o mail" icono={Send}
          acciones={
            <div className="flex gap-1.5">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(resumen); toast.success('Resumen copiado') }}><Copy className="h-3.5 w-3.5" /> Copiar</button>
              {cartera.cliente?.telefono && (
                <a className="btn btn-secondary btn-sm" target="_blank" rel="noreferrer"
                  href={`https://wa.me/${numeroWhatsApp(cartera.cliente.telefono)}?text=${encodeURIComponent(resumen + (vigentes[0] ? `\n\nDetalle en línea: ${enlacePortal(vigentes[0].token)}` : ''))}`}>
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </a>
              )}
            </div>
          }>
          <pre className="whitespace-pre-wrap rounded-xl bg-zinc-50 p-4 font-sans text-sm leading-relaxed text-zinc-700 dark:bg-white/[0.04] dark:text-zinc-200">{resumen}</pre>
        </Tarjeta>
        <Tarjeta titulo="Liquidación" detalle={`Honorarios del ${cartera.honorarios_pct} % sobre lo recuperado`}>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt className="text-[11px] text-zinc-500">Recuperado</dt><dd className="font-bold tabular-nums">{pesos(k.recuperado)}</dd></div>
            <div><dt className="text-[11px] text-zinc-500">Honorarios</dt><dd className="font-bold tabular-nums">{pesos(honorarios)}</dd></div>
            <div><dt className="text-[11px] text-zinc-500">Neto al cliente</dt><dd className="font-bold tabular-nums text-emerald-600">{pesos(k.recuperado - honorarios)}</dd></div>
            <div><dt className="text-[11px] text-zinc-500">Por recuperar</dt><dd className="font-bold tabular-nums">{pesos(k.saldoActivo)}</dd></div>
          </dl>
        </Tarjeta>
      </div>

      <div className="space-y-4 lg:col-span-2">
        <Tarjeta titulo="Acceso del cliente" detalle="Ve solo esta cartera, sin cuenta y sin poder modificar nada" icono={Link2}>
          <div className="flex gap-2">
            <input className="field dashboard-input" placeholder="Para quién (ej. Representante legal)" value={nombre} onChange={(e) => setNombre(e.target.value)} />
            <button type="button" className="btn btn-primary btn-sm shrink-0" onClick={generar} disabled={crear.isPending}>Crear enlace</button>
          </div>
          <ul className="mt-3 space-y-2">
            {accesos.map((a) => (
              <li key={a.id} className={cn('rounded-xl border border-zinc-100 p-3 text-xs dark:border-white/[0.07]', a.revocado_at && 'opacity-50')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{a.nombre || 'Sin nombre'}</span>
                  {a.revocado_at ? <span className="dashboard-chip dashboard-chip-danger">Revocado</span> : (
                    <div className="flex gap-1">
                      <a href={enlacePortal(a.token)} target="_blank" rel="noreferrer" className="btn btn-icon btn-ghost btn-sm" aria-label="Abrir"><ExternalLink className="h-3.5 w-3.5" /></a>
                      <button type="button" className="btn btn-icon btn-ghost btn-sm" onClick={() => copiar(a.token)} aria-label="Copiar"><Copy className="h-3.5 w-3.5" /></button>
                      <button type="button" className="btn btn-icon btn-ghost btn-sm text-rose-600" onClick={() => revocar.mutate(a.id)} aria-label="Revocar"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  )}
                </div>
                <p className="mt-1 text-zinc-500">
                  Creado {fechaCorta(fechaLocal(a.created_at))} · {a.accesos} {a.accesos === 1 ? 'visita' : 'visitas'}{a.ultimo_acceso_at ? ` · última ${fechaHora(a.ultimo_acceso_at)}` : ''}
                </p>
              </li>
            ))}
            {accesos.length === 0 && <li className="py-3 text-center text-xs text-zinc-500">Todavía no hay enlaces.</li>}
          </ul>
        </Tarjeta>
        {vigentes[0] && (
          <a href={`${enlacePortal(vigentes[0].token)}?imprimir=1`} target="_blank" rel="noreferrer" className="btn btn-secondary w-full">
            <Printer className="h-4 w-4" /> Informe para imprimir o guardar en PDF
          </a>
        )}
      </div>
    </div>
  )
}
