// Tablero de una cartera (o de todas): recupero, mora por antigüedad, estados y gestiones. Lo usan la pantalla del
// estudio y el portal del cliente, con los mismos números.

import { useMemo } from 'react'
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { AlertTriangle, CalendarClock, CheckCircle2, Gavel, HandCoins, Handshake, TrendingUp, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  actividadSemanal, antiguedadMora, calcularKpis, gestionesPorCanal, porEstado, pesos, pesosCorto, recuperoMensual,
  type DeudorSaldo, type EstadoDeudor, type GestionCobro, type PagoCobro,
} from '@/lib/cobros/calculos'

/** Adónde lleva tocar un indicador: la agenda o la lista filtrada por estado. */
export type DestinoTablero = { tab: 'agenda' } | { tab: 'deudores'; estado?: EstadoDeudor | 'activos' }

const TOOLTIP = {
  contentStyle: { background: '#01101e', border: '1px solid rgb(102 172 204 / 30%)', borderRadius: 12, fontSize: 12, color: '#fff' },
  labelStyle: { color: '#a9d2e5', fontWeight: 700 },
  itemStyle: { color: '#fff' },
}

export function TableroCobros({ deudores, pagos, gestiones, titulo, subtitulo, compacto = false, vistaCliente = false, alElegir }: {
  deudores: DeudorSaldo[]
  pagos: PagoCobro[]
  gestiones: GestionCobro[]
  titulo: string
  subtitulo?: string
  compacto?: boolean
  /** En el portal del cliente no se muestra la agenda interna (lo atrasado), sino lo hecho en el mes. */
  vistaCliente?: boolean
  alElegir?: (destino: DestinoTablero) => void
}) {
  const k = useMemo(() => calcularKpis(deudores), [deudores])
  const mensual = useMemo(() => recuperoMensual(pagos, 6), [pagos])
  const mora = useMemo(() => antiguedadMora(deudores), [deudores])
  const estados = useMemo(() => porEstado(deudores), [deudores])
  const canales = useMemo(() => gestionesPorCanal(gestiones, 30), [gestiones])
  const gestiones30 = canales.reduce((s, c) => s + c.cantidad, 0)
  const semanal = useMemo(() => actividadSemanal(gestiones, 8), [gestiones])
  const ir = (d: DestinoTablero) => alElegir ? () => alElegir(d) : undefined
  const pct = Math.round(k.pctRecupero * 100)

  return (
    <div className="space-y-4">
      {/* Encabezado oscuro con el recupero */}
      <section className="dashboard-hero p-5 text-white sm:p-7">
        <div className="relative grid items-center gap-6 lg:grid-cols-[1fr_auto]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#66accc]">{subtitulo ?? `Al ${new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}`}</p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight sm:text-2xl">{titulo}</h2>
            <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              <Dato etiqueta="Recuperado" valor={pesos(k.recuperado)} destacado />
              <Dato etiqueta="Saldo en gestión" valor={pesos(k.saldoActivo)} />
              <Dato etiqueta="Capital asignado" valor={pesos(k.capital)} />
              <Dato etiqueta="Intereses devengados" valor={pesos(k.interes)} />
            </div>
          </div>
          <Medidor pct={pct} />
        </div>
      </section>

      {/* Indicadores */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Indicador icono={Users} etiqueta="Deudores en gestión" valor={k.activos} detalle={`de ${k.deudores} asignados`} onClick={ir({ tab: 'deudores', estado: 'activos' })} />
        {vistaCliente
          ? <Indicador icono={CalendarClock} etiqueta="Gestiones en 30 días" valor={gestiones30} detalle="WhatsApp, llamadas y cartas" />
          : <Indicador icono={CalendarClock} etiqueta="Gestiones para hoy" valor={k.paraHoy} detalle={k.vencidas ? `${k.vencidas} atrasadas` : 'al día'} tono={k.vencidas ? 'mal' : 'ok'} onClick={ir({ tab: 'agenda' })} />}
        <Indicador icono={Handshake} etiqueta="Promesas vigentes" valor={k.promesas.cantidad} detalle={pesos(k.promesas.monto)} tono="aviso" onClick={ir({ tab: 'deudores', estado: 'promesa' })} />
        <Indicador icono={CheckCircle2} etiqueta="Cancelados" valor={k.pagados} detalle="deudas saldadas" tono="ok" onClick={ir({ tab: 'deudores', estado: 'pagado' })} />
        <Indicador icono={Gavel} etiqueta="Derivados a juicio" valor={k.judicial.cantidad} detalle={pesos(k.judicial.saldo)} onClick={ir({ tab: 'deudores', estado: 'judicial' })} />
        <Indicador icono={AlertTriangle} etiqueta="Incobrables" valor={k.incobrables.cantidad} detalle={pesos(k.incobrables.saldo)} tono={k.incobrables.cantidad ? 'mal' : undefined} onClick={ir({ tab: 'deudores', estado: 'incobrable' })} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Tarjeta titulo="Recupero mensual" detalle="Cobrado por mes y acumulado" icono={TrendingUp} className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={compacto ? 220 : 260}>
            <ComposedChart data={mensual} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="cobros-acum" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#66accc" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#66accc" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgb(120 130 140 / 18%)" vertical={false} />
              <XAxis dataKey="mes" fontSize={11} stroke="#8595a6" tickLine={false} axisLine={false} />
              <YAxis fontSize={11} stroke="#8595a6" tickFormatter={pesosCorto} width={64} tickLine={false} axisLine={false} />
              <Tooltip {...TOOLTIP} formatter={(v: number, nombre: string) => [pesos(v), nombre === 'cobrado' ? 'Cobrado en el mes' : 'Acumulado']} />
              <Area type="monotone" dataKey="acumulado" stroke="#66accc" strokeWidth={2} fill="url(#cobros-acum)" />
              <Bar dataKey="cobrado" fill="#577c8e" radius={[6, 6, 0, 0]} maxBarSize={34} />
            </ComposedChart>
          </ResponsiveContainer>
        </Tarjeta>

        <Tarjeta titulo="Cartera por estado" detalle={`${k.deudores} deudores`} icono={HandCoins}>
          {estados.length ? (
            <div className="flex flex-col items-center">
              <ResponsiveContainer width="100%" height={170}>
                <PieChart>
                  <Pie data={estados} dataKey="cantidad" nameKey="label" innerRadius={52} outerRadius={78} paddingAngle={2} stroke="none">
                    {estados.map((e) => <Cell key={e.estado} fill={e.color} />)}
                  </Pie>
                  <Tooltip {...TOOLTIP} formatter={(v: number, n: string) => [`${v} deudores`, n]} />
                </PieChart>
              </ResponsiveContainer>
              <ul className="mt-1 w-full space-y-1.5">
                {estados.map((e) => (
                  <li key={e.estado} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 text-zinc-600 dark:text-zinc-300"><span className="h-2 w-2 rounded-full" style={{ background: e.color }} />{e.label}</span>
                    <span className="tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">{e.cantidad} · {pesosCorto(e.saldo)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : <Vacio />}
        </Tarjeta>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Tarjeta titulo="Antigüedad de la mora" detalle="Saldo de los deudores en gestión" icono={CalendarClock}>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={mora} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgb(120 130 140 / 18%)" horizontal={false} />
              <XAxis type="number" fontSize={11} stroke="#8595a6" tickFormatter={pesosCorto} tickLine={false} axisLine={false} />
              <YAxis type="category" dataKey="tramo" fontSize={11} stroke="#8595a6" width={96} tickLine={false} axisLine={false} />
              <Tooltip {...TOOLTIP} formatter={(v: number, _n: string, p: { payload?: { cantidad: number } }) => [`${pesos(v)} · ${p.payload?.cantidad ?? 0} deudores`, 'Saldo']} />
              <Bar dataKey="saldo" radius={[0, 6, 6, 0]} maxBarSize={22}>
                {mora.map((_, i) => <Cell key={i} fill={['#10b981', '#66accc', '#f59e0b', '#f97316', '#f43f5e'][i]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Tarjeta>

        <Tarjeta titulo="Gestiones por semana" detalle={`${gestiones30} contactos en los últimos 30 días`} icono={Handshake}>
          {semanal.some((f) => f.WhatsApp + f.Llamada + f.Otros > 0) ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={semanal} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgb(120 130 140 / 18%)" vertical={false} />
                <XAxis dataKey="semana" fontSize={11} stroke="#8595a6" tickLine={false} axisLine={false} />
                <YAxis fontSize={11} stroke="#8595a6" allowDecimals={false} tickLine={false} axisLine={false} />
                <Tooltip {...TOOLTIP} cursor={{ fill: 'rgb(120 130 140 / 10%)' }} labelFormatter={(l) => `Semana del ${l}`} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="WhatsApp" stackId="g" fill="#10b981" maxBarSize={30} />
                <Bar dataKey="Llamada" stackId="g" fill="#66accc" maxBarSize={30} />
                <Bar dataKey="Otros" stackId="g" fill="#8b5cf6" radius={[6, 6, 0, 0]} maxBarSize={30} />
              </BarChart>
            </ResponsiveContainer>
          ) : <Vacio texto="Todavía no hay gestiones registradas." />}
        </Tarjeta>
      </div>
    </div>
  )
}

function Dato({ etiqueta, valor, destacado }: { etiqueta: string; valor: string; destacado?: boolean }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50">{etiqueta}</p>
      <p className={cn('mt-0.5 font-extrabold tabular-nums tracking-tight', destacado ? 'text-2xl text-[#a9d2e5] sm:text-3xl' : 'text-lg text-white sm:text-xl')}>{valor}</p>
    </div>
  )
}

/** Anillo con el porcentaje recuperado de lo exigible (capital + intereses). */
function Medidor({ pct }: { pct: number }) {
  const r = 54
  const c = 2 * Math.PI * r
  const valor = Math.max(0, Math.min(100, pct))
  return (
    <div className="relative mx-auto h-36 w-36 shrink-0">
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle cx="64" cy="64" r={r} fill="none" stroke="rgb(255 255 255 / 8%)" strokeWidth="10" />
        <circle cx="64" cy="64" r={r} fill="none" stroke="url(#medidor)" strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - valor / 100)} style={{ transition: 'stroke-dashoffset 900ms ease' }} />
        <defs>
          <linearGradient id="medidor" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#66accc" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-extrabold tabular-nums">{valor}%</span>
        <span className="text-[10px] font-bold uppercase tracking-widest text-white/50">recupero</span>
      </div>
    </div>
  )
}

function Indicador({ icono: Icono, etiqueta, valor, detalle, tono, onClick }: {
  icono: React.ComponentType<{ className?: string }>
  etiqueta: string
  valor: number
  detalle: string
  tono?: 'ok' | 'mal' | 'aviso'
  onClick?: () => void
}) {
  const Caja = onClick ? 'button' : 'div'
  return (
    <Caja type={onClick ? 'button' : undefined} onClick={onClick}
      className={cn('app-card block w-full p-4 text-left', onClick && 'transition hover:-translate-y-0.5 hover:border-[#577c8e]/40 hover:shadow-md')}>
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{etiqueta}</p>
        <Icono className={cn('h-4 w-4', tono === 'mal' ? 'text-rose-500' : tono === 'ok' ? 'text-emerald-500' : tono === 'aviso' ? 'text-amber-500' : 'text-[#577c8e]')} />
      </div>
      <p className="mt-1 text-2xl font-extrabold tabular-nums text-zinc-900 dark:text-zinc-50">{valor.toLocaleString('es-AR')}</p>
      <p className={cn('text-[11px] font-medium', tono === 'mal' ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500')}>{detalle}</p>
    </Caja>
  )
}

export function Tarjeta({ titulo, detalle, icono: Icono, children, className, acciones }: {
  titulo: string
  detalle?: string
  icono?: React.ComponentType<{ className?: string }>
  children: React.ReactNode
  className?: string
  acciones?: React.ReactNode
}) {
  return (
    <section className={cn('app-card p-4 sm:p-5', className)}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {Icono && <span className="dashboard-stat-orb flex h-8 w-8 items-center justify-center rounded-lg"><Icono className="h-4 w-4" /></span>}
          <div>
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{titulo}</h3>
            {detalle && <p className="text-[11px] text-zinc-500">{detalle}</p>}
          </div>
        </div>
        {acciones}
      </div>
      {children}
    </section>
  )
}

function Vacio({ texto = 'Sin datos todavía.' }: { texto?: string }) {
  return <p className="py-10 text-center text-xs text-zinc-500">{texto}</p>
}
