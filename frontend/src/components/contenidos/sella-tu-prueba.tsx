import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { createClient } from '@/lib/supabase/client'
import { ESTADO_LABEL, type ConsultaEstado } from '@/hooks/use-consultas'

// ─────────────────────────────────────────────────────────────────────────────
// «Sellá tu prueba» en Contenidos › Resultados: cuántos informes salen de la web (/herramientas) y de la extensión de
// Chrome y Edge, cuántos se sellan también en Bitcoin y cuántas consultas trae la extensión y en qué terminan. Sale de
// la función herramientas_resultados(dias). Las instalaciones de la extensión solo las muestran los paneles de las
// tiendas (Chrome Web Store y Edge Add-ons): la extensión no manda estadísticas.
// ─────────────────────────────────────────────────────────────────────────────

interface Datos {
  dias: number
  informes: number
  por_origen: Partial<Record<'web' | 'extension' | 'sin_dato', number>>
  por_tipo: Record<string, number>
  con_bitcoin: number
  bitcoin_confirmados: number
  por_semana: { semana: string; web: number; extension: number; sin_dato: number }[]
  consultas_extension: number
  consultas_con_paquete: number
  consultas_por_estado: Record<string, number>
}

const fmt = (n: number | null | undefined) => (n == null ? '—' : new Intl.NumberFormat('es-AR').format(Math.round(n)))
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : '—')
const semanaCorta = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`

function useHerramientas(dias: number) {
  return useQuery({
    queryKey: ['herramientas-resultados', dias],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).rpc('herramientas_resultados', { dias })
      if (error) throw error
      return data as Datos
    },
    staleTime: 5 * 60_000,
  })
}

interface Contactos { pedidos: number; mails: number; novedades: number; total_mails: number; total_novedades: number; bajas: number }

// Base de contactos (07/12/2026): quienes pidieron el informe por mail. Novedades = casilla aparte y sin marcar.
function useContactos(dias: number) {
  return useQuery({
    queryKey: ['herramientas-contactos', dias],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).rpc('herramientas_contactos_resumen', { dias })
      if (error) throw error
      return data as Contactos
    },
    staleTime: 5 * 60_000,
  })
}

/** Copia los mails que aceptaron novedades y no se dieron de baja (para pegarlos en la herramienta de envío). */
function CopiarNovedades() {
  const [estado, setEstado] = useState('')
  async function copiar() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (createClient() as any).from('herramientas_contactos').select('email, novedades, baja_at')
    if (error) { setEstado('No se pudo leer'); return }
    const filas = (data ?? []) as { email: string; novedades: boolean; baja_at: string | null }[]
    const bajas = new Set(filas.filter((f) => f.baja_at).map((f) => f.email.toLowerCase()))
    const mails = [...new Set(filas.filter((f) => f.novedades && !f.baja_at).map((f) => f.email.toLowerCase()))].filter((m) => !bajas.has(m))
    await navigator.clipboard.writeText(mails.join('\n')).catch(() => undefined)
    setEstado(mails.length ? `${mails.length} copiados` : 'Todavía no hay')
  }
  return (
    <button type="button" onClick={() => void copiar()} className="text-[11.5px] font-semibold text-[var(--brand-accent)] hover:underline">
      {estado || 'Copiar mails con novedades'}
    </button>
  )
}

function Numero({ titulo, valor, detalle }: { titulo: string; valor: string; detalle?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200/70 p-3 dark:border-white/10">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">{titulo}</p>
      <p className="mt-0.5 text-xl font-extrabold tabular-nums text-zinc-900 dark:text-white">{valor}</p>
      {detalle && <p className="text-[11px] text-zinc-500">{detalle}</p>}
    </div>
  )
}

export function SellaTuPrueba({ dias }: { dias: number }) {
  const { data, isLoading, error } = useHerramientas(dias)
  const { data: contactos } = useContactos(dias)
  if (error) return null
  const ext = data?.por_origen.extension ?? 0
  const web = data?.por_origen.web ?? 0
  const sinDato = data?.por_origen.sin_dato ?? 0
  const convertidas = data?.consultas_por_estado.convertida ?? 0
  const estados = Object.entries(data?.consultas_por_estado ?? {}).sort((a, b) => b[1] - a[1])
  const semanas = data?.por_semana ?? []

  return (
    <div className="app-card p-4">
      <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Sellá tu prueba (web y extensión)</h3>
      <p className="mb-3 text-[11.5px] text-zinc-500">
        {isLoading
          ? 'Cargando…'
          : `Informes sellados en ${dias} días.${sinDato ? ` ${fmt(sinDato)} son anteriores al 04/12/2026 y no dicen de dónde salieron.` : ''} Las instalaciones se ven en los paneles de Chrome Web Store y Edge Add-ons.`}
      </p>
      {data && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Numero titulo="Informes" valor={fmt(data.informes)} detalle={`${fmt(web)} web · ${fmt(ext)} extensión`} />
            <Numero
              titulo="Con Bitcoin"
              valor={fmt(data.con_bitcoin)}
              detalle={`${pct(data.con_bitcoin, data.informes)} · ${fmt(data.bitcoin_confirmados)} con bloque`}
            />
            <Numero
              titulo="Consultas desde la extensión"
              valor={fmt(data.consultas_extension)}
              detalle={`${fmt(data.consultas_con_paquete)} con el paquete adjunto`}
            />
            <Numero
              titulo="Pasaron a expediente"
              valor={fmt(convertidas)}
              detalle={`${pct(convertidas, data.consultas_extension)} de las consultas`}
            />
          </div>
          {semanas.length > 1 && (
            <div className="mt-4 h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={semanas} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                  <XAxis dataKey="semana" tickFormatter={semanaCorta} tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip labelFormatter={(s) => `Semana del ${semanaCorta(String(s))}`} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="extension" name="Extensión" stackId="a" fill="#f7931a" />
                  <Bar dataKey="web" name="Web" stackId="a" fill="var(--brand-accent)" />
                  <Bar dataKey="sin_dato" name="Sin dato" stackId="a" fill="#a1a1aa" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          {contactos && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-zinc-500">
              <span>
                Pidieron el informe por mail: <b className="text-zinc-700 dark:text-zinc-200">{fmt(contactos.mails)}</b> en {dias} días
                ({fmt(contactos.novedades)} aceptaron novedades) · en la base: {fmt(contactos.total_mails)} mails,{' '}
                {fmt(contactos.total_novedades)} con novedades{contactos.bajas ? `, ${fmt(contactos.bajas)} bajas` : ''}
              </span>
              <CopiarNovedades />
            </div>
          )}
          {estados.length > 0 && (
            <p className="mt-3 text-[11.5px] text-zinc-500">
              Consultas de la extensión por estado:{' '}
              {estados.map(([e, n]) => `${ESTADO_LABEL[e as ConsultaEstado] ?? e} ${n}`).join(' · ')}
            </p>
          )}
        </>
      )}
    </div>
  )
}
