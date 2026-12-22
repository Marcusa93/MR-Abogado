import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Clock, DollarSign, Factory, Link2, Loader2, Youtube } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Estado del sistema de contenidos (arriba de Resultados): lo que falló en las últimas dos semanas, lo que vence (el
// token de LinkedIn dura 60 días), el cupo de Shorts de Upload-Post, la cola de la fábrica y lo gastado en IA para
// contenidos este mes. Sale de la función contenidos_estado() (llm_costos no se lee directo).
// ─────────────────────────────────────────────────────────────────────────────

interface Estado {
  gasto_mes: number
  gasto_por_grupo: { grupo: string; usd: number; llamadas: number }[]
  gasto_mes_ia_total: number
  piezas_mes: number
  conexiones: { red: string; cuenta: string | null; vence: string | null }[]
  youtube_mes: number
  /** null: sin tope mensual (plan Basic de Upload-Post desde el 22/12/2026). */
  youtube_tope: number | null
  cola: { en_cola: number; en_fabrica: number; trabadas: number; armando: number; armando_viejas: number }
  fallas: { tipo: 'pieza' | 'red' | 'propuesta'; id: string; titulo: string; red?: string; error: string; cuando: string }[]
  metricas_ultima: string | null
  publicadas_semana: number
}

const RED: Record<string, string> = { instagram: 'Instagram', linkedin: 'LinkedIn', youtube: 'YouTube', facebook: 'Facebook', tiktok: 'TikTok' }
const usd = (n: number) => `US$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const diasHasta = (f: string) => Math.ceil((new Date(f).getTime() - Date.now()) / 86_400_000)

export function useEstadoContenidos() {
  return useQuery<Estado>({
    queryKey: ['contenidos-estado'],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).rpc('contenidos_estado')
      if (error) throw error
      return data as Estado
    },
    staleTime: 60_000,
  })
}

function Caja({ icono: Icono, titulo, tono = 'ok', children }: {
  icono: React.ComponentType<{ className?: string }>
  titulo: string
  tono?: 'ok' | 'aviso' | 'mal'
  children: React.ReactNode
}) {
  return (
    <div className={cn('rounded-xl border p-3',
      tono === 'mal' ? 'border-rose-500/30 bg-rose-500/[0.05]' : tono === 'aviso' ? 'border-amber-500/30 bg-amber-500/[0.06]' : 'border-zinc-200 dark:border-white/10')}>
      <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500">
        <Icono className="h-3.5 w-3.5" /> {titulo}
      </p>
      <div className="space-y-1 text-[12.5px] text-zinc-800 dark:text-zinc-200">{children}</div>
    </div>
  )
}

export function EstadoSistema() {
  const { data: e, isLoading, isError } = useEstadoContenidos()
  if (isLoading) return <div className="app-card flex items-center gap-2 p-4 text-[12px] text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Mirando cómo está todo…</div>
  if (isError || !e) return null

  const linkedin = e.conexiones.find((c) => c.red === 'linkedin')
  const venceLi = linkedin?.vence ? diasHasta(linkedin.vence) : null
  const cupoYt = e.youtube_tope == null ? Infinity : e.youtube_tope - e.youtube_mes
  const trabado = e.cola.trabadas + e.cola.armando_viejas
  const metricasViejas = e.metricas_ultima ? Date.now() - new Date(e.metricas_ultima).getTime() > 36 * 3_600_000 : true
  const avisos = e.fallas.length + (venceLi != null && venceLi <= 10 ? 1 : 0) + (cupoYt <= 2 ? 1 : 0) + (trabado ? 1 : 0) + (metricasViejas ? 1 : 0)

  return (
    <section className="app-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-zinc-900 dark:text-white">Cómo está todo</h2>
        <span className={cn('inline-flex items-center gap-1 text-[12px] font-semibold', avisos ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}>
          {avisos ? <AlertTriangle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          {avisos ? `${avisos} ${avisos === 1 ? 'cosa para mirar' : 'cosas para mirar'}` : 'Todo en orden'}
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Caja icono={DollarSign} titulo="IA este mes">
          <p className="text-[18px] font-extrabold tabular-nums text-zinc-900 dark:text-white">{usd(e.gasto_mes)}</p>
          <p className="text-[11.5px] text-zinc-500">
            en contenidos ({e.piezas_mes} piezas{e.piezas_mes ? `, unos ${usd(e.gasto_mes / e.piezas_mes)} cada una` : ''}) · {usd(e.gasto_mes_ia_total)} en todo el sistema
          </p>
          {e.gasto_por_grupo.filter((g) => g.usd > 0).slice(0, 4).map((g) => (
            <p key={g.grupo} className="flex justify-between text-[11.5px]"><span>{g.grupo}</span><span className="tabular-nums">{usd(g.usd)}</span></p>
          ))}
        </Caja>

        <Caja icono={Link2} titulo="Conexiones" tono={venceLi != null && venceLi <= 10 ? 'aviso' : 'ok'}>
          {e.conexiones.map((c) => {
            const d = c.vence ? diasHasta(c.vence) : null
            return (
              <p key={c.red} className="flex justify-between gap-2">
                <span>{RED[c.red] ?? c.red}</span>
                <span className={cn('text-[11.5px]', d != null && d <= 10 ? 'font-bold text-amber-700 dark:text-amber-300' : 'text-zinc-500')}>
                  {d == null ? 'no vence' : d <= 0 ? 'vencida: reconectá' : `vence en ${d} días (${formatDate(c.vence!.slice(0, 10))})`}
                </span>
              </p>
            )
          })}
        </Caja>

        <Caja icono={Youtube} titulo="Shorts del mes" tono={cupoYt <= 2 ? 'aviso' : 'ok'}>
          <p className="text-[18px] font-extrabold tabular-nums text-zinc-900 dark:text-white">{e.youtube_mes}{e.youtube_tope != null && ` de ${e.youtube_tope}`}</p>
          <p className="text-[11.5px] text-zinc-500">
            {cupoYt === Infinity ? 'Sin tope mensual' : cupoYt <= 0 ? 'Se terminó el cupo del mes: los videos siguen en Instagram y TikTok.' : `Quedan ${cupoYt} este mes.`}
          </p>
        </Caja>

        <Caja icono={Factory} titulo="Fábrica" tono={trabado ? 'mal' : 'ok'}>
          <p>{e.cola.en_cola} en cola · {e.cola.en_fabrica + e.cola.armando} armándose</p>
          {trabado > 0 && <p className="text-[11.5px] font-semibold text-rose-700 dark:text-rose-300">{trabado} hace más de 40 minutos: revisá la VPS.</p>}
          <p className="flex items-center gap-1 text-[11.5px] text-zinc-500">
            <Clock className="h-3 w-3" /> Métricas: {e.metricas_ultima ? new Date(e.metricas_ultima).toLocaleString('es-AR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'nunca'}
            {metricasViejas && <span className="font-semibold text-amber-700 dark:text-amber-300"> (atrasadas)</span>}
          </p>
          <p className="text-[11.5px] text-zinc-500">{e.publicadas_semana} publicadas en la última semana</p>
        </Caja>
      </div>

      {e.fallas.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-rose-700 dark:text-rose-300">Qué falló (últimos 14 días)</p>
          <ul className="space-y-1">
            {e.fallas.map((f) => (
              <li key={`${f.tipo}-${f.id}-${f.red ?? ''}`} className="rounded-lg border border-rose-500/25 bg-rose-500/[0.04] px-2.5 py-1.5 text-[12px]">
                <span className="font-semibold text-zinc-900 dark:text-white">{f.titulo}</span>
                <span className="text-zinc-500"> · {f.tipo === 'red' ? `al publicar en ${RED[f.red ?? ''] ?? f.red}` : f.tipo === 'propuesta' ? 'propuesta' : 'pieza'} · {formatDate(f.cuando.slice(0, 10))}</span>
                <span className="block text-rose-700 dark:text-rose-300">{f.error}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/** Franja arriba de Para revisar: lo gastado en IA este mes en contenidos y en todo el sistema. */
export function GastoDelMes({ onVer }: { onVer?: () => void }) {
  const { data: e } = useEstadoContenidos()
  if (!e) return null
  const prom = e.piezas_mes ? e.gasto_mes / e.piezas_mes : null
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-[12.5px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
      <span className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-white">
        <DollarSign className="h-3.5 w-3.5" /> Gasto de IA este mes
      </span>
      <span><b className="tabular-nums text-zinc-900 dark:text-white">{usd(e.gasto_mes)}</b> en contenidos</span>
      <span className="tabular-nums">{e.piezas_mes} piezas{prom != null ? ` · unos ${usd(prom)} cada una` : ''}</span>
      <span className="tabular-nums">{usd(e.gasto_mes_ia_total)} en todo el sistema</span>
      {onVer && (
        <button type="button" onClick={onVer} className="ml-auto font-semibold text-sky-700 hover:underline dark:text-sky-300">
          Ver el detalle
        </button>
      )}
    </div>
  )
}
