// Portal del cliente: lo que ve el colegio (o cualquier cliente con cartera de cobranza) desde su enlace privado.
// Sin cuenta ni acceso al resto del sistema: todo sale de la RPC cobros_portal(token), solo lectura.

import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Printer, Search, ShieldCheck } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { ESTADOS, ORDEN_ESTADOS, fechaCorta, fechaLocal, pesos, type DeudorSaldo, type EstadoDeudor, type GestionCobro, type PagoCobro } from '@/lib/cobros/calculos'
import { TableroCobros, Tarjeta } from '@/components/cobros/tablero'
import { LineaTiempo } from '@/components/cobros/linea-tiempo'
import { BarraMora, EstadoChip } from '@/components/cobros/ui'

interface Portal {
  cartera: { id: string; nombre: string; descripcion: string | null; cliente: string; tasa_interes_mensual: number; honorarios_pct: number; desde: string }
  acceso: { nombre: string | null; vence_at: string | null }
  generado_at: string
  deudores: (DeudorSaldo & { judicial: boolean })[]
  pagos: PagoCobro[]
  gestiones: GestionCobro[]
}

export default function PortalCobrosPage() {
  const { token } = useParams<{ token: string }>()
  const [params] = useSearchParams()
  const imprimir = params.get('imprimir') === '1'
  const { data, isLoading } = useQuery<Portal | null>({
    queryKey: ['cobros-portal', token],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).rpc('cobros_portal', { p_token: token })
      if (error) throw error
      return data as Portal | null
    },
    refetchInterval: 5 * 60_000,
  })
  const [busqueda, setBusqueda] = useState('')
  const [estado, setEstado] = useState<EstadoDeudor | 'todos'>('todos')
  const [deudorId, setDeudorId] = useState<string | null>(null)

  useEffect(() => { document.title = data ? `${data.cartera.cliente} · Informe de cobranza` : 'Informe de cobranza' }, [data])
  useEffect(() => { if (imprimir && data) setTimeout(() => window.print(), 800) }, [imprimir, data])

  const lista = useMemo(() => {
    if (!data) return []
    const q = busqueda.trim().toLowerCase()
    return data.deudores
      .filter((d) => estado === 'todos' || d.estado === estado)
      .filter((d) => !q || [d.nombre, d.referencia, d.concepto].some((x) => x?.toLowerCase().includes(q)))
  }, [data, busqueda, estado])

  if (isLoading) return <Pantalla><p className="text-sm text-zinc-500">Cargando el informe…</p></Pantalla>
  if (!data) return (
    <Pantalla>
      <ShieldCheck className="mx-auto h-10 w-10 text-zinc-300" />
      <h1 className="mt-3 text-lg font-bold">Enlace no disponible</h1>
      <p className="mt-1 text-sm text-zinc-500">El enlace venció o fue dado de baja. Pedile uno nuevo al estudio.</p>
    </Pantalla>
  )

  const deudor = data.deudores.find((d) => d.id === deudorId)
  const gestionesDeudor = deudorId ? data.gestiones.filter((g) => g.deudor_id === deudorId) : []

  return (
    <div className="cobros-imprimir min-h-screen bg-[#f4f6f8] text-zinc-900 dark:bg-[#0e151d] dark:text-zinc-100 print:bg-white">
      <header className="border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-white/10 dark:bg-[#141d27]/80 print:border-0">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <img src="/mr-logo-azul.png" alt="" className="h-8 w-auto dark:hidden" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
            <div>
              <p className="text-sm font-extrabold tracking-tight">Estudio Jurídico Marco Rossi</p>
              <p className="text-[11px] text-zinc-500">Informe de cobranza extrajudicial · {data.cartera.cliente}</p>
            </div>
          </div>
          <button type="button" onClick={() => window.print()} className="btn btn-secondary btn-sm print:hidden"><Printer className="h-4 w-4" /> Imprimir / PDF</button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
        <TableroCobros deudores={data.deudores} pagos={data.pagos} gestiones={data.gestiones} compacto vistaCliente
          titulo={data.cartera.nombre} subtitulo={`${data.cartera.cliente} · actualizado ${new Date(data.generado_at).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' })}`} />

        <section className="app-card overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3 dark:border-white/[0.07] print:hidden">
            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input className="field dashboard-input pl-9" placeholder="Buscar deudor o alumno…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="chip" aria-pressed={estado === 'todos'} data-active={estado === 'todos'} onClick={() => setEstado('todos')}>Todos</button>
              {ORDEN_ESTADOS.filter((e) => data.deudores.some((d) => d.estado === e)).map((e) => (
                <button key={e} type="button" className="chip" aria-pressed={estado === e} data-active={estado === e} onClick={() => setEstado(e)}>{ESTADOS[e].label}</button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-2.5">Deudor</th><th className="px-3 py-2.5">Estado</th><th className="hidden px-3 py-2.5 sm:table-cell">Mora</th>
                  <th className="px-3 py-2.5 text-right">Pagado</th><th className="px-3 py-2.5 text-right">Saldo</th><th className="hidden px-4 py-2.5 md:table-cell">Última gestión</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((d) => (
                  <tr key={d.id} onClick={() => setDeudorId(d.id === deudorId ? null : d.id)} className="cursor-pointer border-t border-zinc-100 hover:bg-[#577c8e]/5 dark:border-white/[0.05]">
                    <td className="px-4 py-2.5"><p className="font-semibold">{d.nombre}</p><p className="text-[11px] text-zinc-500">{[d.referencia, d.concepto].filter(Boolean).join(' · ')}</p></td>
                    <td className="px-3 py-2.5"><EstadoChip estado={d.estado} /></td>
                    <td className="hidden px-3 py-2.5 sm:table-cell"><BarraMora dias={d.dias_mora} /></td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600">{d.pagado ? pesos(d.pagado) : '—'}</td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums">{pesos(d.saldo)}</td>
                    <td className="hidden px-4 py-2.5 text-xs text-zinc-500 md:table-cell">{d.ultima_gestion ? fechaCorta(fechaLocal(d.ultima_gestion)) : '—'} · {d.gestiones}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          {deudor && (
            <Tarjeta titulo={`Gestiones con ${deudor.nombre}`} detalle={`Saldo ${pesos(deudor.saldo)} · ${ESTADOS[deudor.estado].label}`}>
              <LineaTiempo gestiones={gestionesDeudor} />
            </Tarjeta>
          )}
          <Tarjeta titulo="Gestiones realizadas" detalle="WhatsApp, llamadas, cartas documento y pagos, en orden" className={deudor ? '' : 'lg:col-span-2'}>
            <LineaTiempo gestiones={data.gestiones.slice(0, 60)} mostrarDeudor alElegirDeudor={setDeudorId} />
          </Tarjeta>
        </div>

        <p className="pb-6 text-center text-[11px] text-zinc-400">
          Informe de solo lectura generado por el sistema del estudio. Interés de {data.cartera.tasa_interes_mensual}% mensual simple desde la mora.
        </p>
      </main>
    </div>
  )
}

function Pantalla({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center bg-[#f4f6f8] p-6 text-center dark:bg-[#0e151d]"><div>{children}</div></div>
}
