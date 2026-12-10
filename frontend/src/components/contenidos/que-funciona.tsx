// «Qué funciona» (10/12/2026, Marco: «quiero terminar con la intuición, que se mida el resultado de interacciones,
// temática, tipo de contenido, así afinamos para la semana que sigue»). Lee `reels-fabrica` action `medicion`
// (_shared/medicion.ts): cada mundo y cada tema contra lo normal de la cuenta, las últimas semanas, lo que se aprende y
// los mundos de la semana que viene con las reglas de estética del feed. Lo mismo llega los sábados por Telegram y va
// a las propuestas.
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Camera, Lightbulb, Loader2, Palette } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { fnErr } from '@/hooks/use-contenidos'
import { cn } from '@/lib/utils'

type Mundo = 'marco' | 'martin' | 'eslegal' | 'archivo' | 'reel' | 'carrusel' | 'publicacion' | 'historia'
interface Grupo { clave: string; n: number; promedio: number; indice: number; mejor: string | null; nombre?: string }
interface Semana { lunes: string; piezas: number; puntaje: number; promedio: number; consultas_redes: number; seguidores: number | null }
export interface Medicion {
  publicaciones: number
  medidas: number
  sin_vistas: boolean
  por_mundo: Grupo[]
  por_tema: Grupo[]
  semanas: Semana[]
  lecciones: string[]
  mejores: { titulo: string; mundo: string; servicio: string; puntaje: number; url: string | null }[]
  youtube: { n: number; vistas_prom: number }
  plan: { lunes: string; dias: { fecha: string; mundo: Mundo; nombre: string }[]; acento: string | null; motivo: string; videos_marco: number }
  reglas: string[]
}

/** Color de cada mundo (el mismo en todos lados): navy los del estudio, celeste la cara de Marco, los de color con el suyo. */
export const COLOR_MUNDO: Record<Mundo, string> = {
  marco: 'bg-cyan-500',
  martin: 'bg-indigo-600',
  eslegal: 'bg-amber-400',
  archivo: 'bg-[#b08a5a]',
  reel: 'bg-sky-700',
  carrusel: 'bg-teal-600',
  publicacion: 'bg-slate-500',
  historia: 'bg-zinc-400',
}
const TEMA: Record<string, string> = { laboral: 'Laboral', civil: 'Civil', previsional: 'Previsional', familia: 'Familia', penal: 'Penal', estudio: 'El estudio' }
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const diaCorto = (f: string) => `${DIA[new Date(`${f}T12:00:00Z`).getUTCDay()]} ${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}`
const veces = (x: number) => `${x.toFixed(1).replace('.', ',')}×`

export function useMedicion() {
  const supabase = createClient()
  return useQuery({
    queryKey: ['contenidos-medicion'],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('reels-fabrica', { body: { action: 'medicion' } })
      if (error) throw await fnErr(error)
      return data as Medicion
    },
    staleTime: 10 * 60_000,
  })
}

/** Barras de índice: la línea marca lo normal de la cuenta (1×); verde lo que rinde más, ámbar lo que rinde menos. */
function Indices({ titulo, grupos, nombre, color }: {
  titulo: string; grupos: Grupo[]; nombre: (g: Grupo) => string; color?: (g: Grupo) => string
}) {
  if (!grupos.length) return null
  const max = Math.max(2, ...grupos.map((g) => g.indice))
  return (
    <div className="app-card p-4">
      <h3 className="mb-1 text-sm font-bold text-zinc-900 dark:text-white">{titulo}</h3>
      <p className="mb-3 text-[11px] text-zinc-500">La línea es lo normal de la cuenta. Entre paréntesis, cuántas piezas se midieron.</p>
      <ul className="space-y-2.5">
        {grupos.map((g) => {
          const poco = g.n < 2
          const tono = poco ? 'bg-zinc-300 dark:bg-zinc-600' : g.indice >= 1.2 ? 'bg-emerald-500' : g.indice <= 0.7 ? 'bg-amber-500' : 'bg-cyan-600'
          return (
            <li key={g.clave}>
              <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="flex min-w-0 items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200">
                  {color && <span aria-hidden className={cn('h-2.5 w-2.5 shrink-0 rounded-full', color(g))} />}
                  <span className="truncate">{nombre(g)}</span>
                  <span className="font-normal text-zinc-500">({g.n})</span>
                </span>
                <span className={cn('flex shrink-0 items-center gap-0.5 font-bold tabular-nums',
                  poco ? 'text-zinc-400' : g.indice >= 1.2 ? 'text-emerald-600 dark:text-emerald-400' : g.indice <= 0.7 ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-600 dark:text-zinc-300')}>
                  {!poco && g.indice >= 1.2 && <ArrowUp className="h-3 w-3" />}
                  {!poco && g.indice <= 0.7 && <ArrowDown className="h-3 w-3" />}
                  {veces(g.indice)}{poco && <span className="ml-1 font-normal">· pocas</span>}
                </span>
              </div>
              <div className="relative mt-1 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.06]">
                <div className={cn('h-full rounded-full', tono)} style={{ width: `${Math.min(100, (g.indice / max) * 100)}%` }} />
                <span aria-hidden className="absolute inset-y-0 w-px bg-zinc-900/50 dark:bg-white/60" style={{ left: `${(1 / max) * 100}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Semanas({ semanas }: { semanas: Semana[] }) {
  const max = Math.max(1, ...semanas.map((s) => s.puntaje))
  return (
    <div className="app-card p-4">
      <h3 className="mb-1 text-sm font-bold text-zinc-900 dark:text-white">Semana a semana</h3>
      <p className="mb-3 text-[11px] text-zinc-500">Interacción del feed, consultas que llegaron por redes y seguidores al cierre de cada semana.</p>
      <div className="flex h-28 items-end gap-1.5" role="img" aria-label="Interacción por semana">
        {semanas.map((s) => (
          <div key={s.lunes} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${diaCorto(s.lunes)}: ${s.piezas} piezas, ${s.puntaje} puntos`}>
            <span className="text-[10px] font-bold tabular-nums text-zinc-600 dark:text-zinc-300">{s.puntaje || ''}</span>
            <div className="w-full rounded-t bg-cyan-600" style={{ height: `${Math.max(2, (s.puntaje / max) * 80)}px` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 grid gap-1.5 text-center text-[10px] text-zinc-500" style={{ gridTemplateColumns: `repeat(${semanas.length}, minmax(0, 1fr))` }}>
        {semanas.map((s) => (
          <div key={s.lunes} className="leading-tight">
            <div className="font-semibold text-zinc-700 dark:text-zinc-300">{Number(s.lunes.slice(8, 10))}/{Number(s.lunes.slice(5, 7))}</div>
            <div>{s.piezas} pz</div>
            <div title="Consultas por redes">{s.consultas_redes} cons.</div>
            <div>{s.seguidores ?? '—'}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Los mundos de la semana que viene, en la tira de días, con el motivo y las reglas que cuidan el feed. */
export function PlanMundos({ plan, reglas }: { plan: Medicion['plan']; reglas: string[] }) {
  return (
    <div className="app-card p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-zinc-900 dark:text-white"><Palette className="h-4 w-4 text-cyan-600" /> Mundos de la semana que viene</h3>
      <p className="mb-3 text-[11px] text-zinc-500">Por qué: {plan.motivo}.</p>
      <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {plan.dias.map((d) => (
          <li key={d.fecha} className="overflow-hidden rounded-lg border border-zinc-200 dark:border-white/10">
            <div className={cn('h-1.5', COLOR_MUNDO[d.mundo])} />
            <div className="p-2">
              <p className="text-[10.5px] font-bold uppercase tracking-wide text-zinc-500">{diaCorto(d.fecha)}</p>
              <p className="mt-0.5 flex items-center gap-1 text-[12px] font-semibold leading-tight text-zinc-900 dark:text-white">
                {d.mundo === 'marco' && <Camera className="h-3.5 w-3.5 shrink-0 text-cyan-600" />}{d.nombre}
              </p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[12px] text-zinc-600 dark:text-zinc-400">
        {plan.videos_marco === 2
          ? 'Tu cara viene rindiendo más que el resto: esta semana el sistema te pide dos videos.'
          : 'El sistema te pide un video tuyo para el jueves; si el martes no llegó, te lo recuerda con el guion.'}
      </p>
      <details className="mt-2 text-[12px] text-zinc-600 dark:text-zinc-400">
        <summary className="cursor-pointer font-semibold text-zinc-700 dark:text-zinc-300">Reglas que cuidan el feed</summary>
        <ul className="mt-1.5 list-disc space-y-1 pl-4">{reglas.map((r) => <li key={r}>{r}</li>)}</ul>
      </details>
    </div>
  )
}

export function QueFunciona() {
  const { data: m, isLoading, error } = useMedicion()
  if (isLoading) return <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Midiendo lo publicado…</p>
  if (error || !m) return <p className="text-xs text-amber-700">No se pudo medir: {(error as Error | null)?.message ?? 'sin datos'}</p>
  return (
    <section aria-labelledby="que-funciona" className="space-y-3">
      <div>
        <h2 id="que-funciona" className="text-base font-bold text-zinc-900 dark:text-white">Qué funciona</h2>
        <p className="text-[12px] text-zinc-500">
          {m.medidas} de {m.publicaciones} publicaciones medidas (120 días). Puntaje: guardar y compartir valen 3, comentar 2 y el me gusta 1;
          cada pieza se mide a los 2 días.{m.sin_vistas ? ' Instagram todavía no manda vistas ni alcance.' : ''}
          {m.youtube.n ? ` YouTube: ${m.youtube.n} videos, ${m.youtube.vistas_prom} vistas en promedio.` : ''}
        </p>
      </div>
      <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/[0.06] p-3.5">
        <p className="flex items-center gap-1.5 text-[13px] font-bold text-cyan-900 dark:text-cyan-100"><Lightbulb className="h-4 w-4" /> Lo que se aprende para la semana que viene</p>
        {m.lecciones.length ? (
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-zinc-800 dark:text-zinc-200">{m.lecciones.map((l) => <li key={l}>{l}</li>)}</ul>
        ) : (
          <p className="mt-1 text-[13px] text-zinc-700 dark:text-zinc-300">Todavía hay pocas piezas medidas por mundo y por tema; con dos o más de cada uno aparecen las conclusiones.</p>
        )}
        <p className="mt-2 text-[11.5px] text-zinc-600 dark:text-zinc-400">Las propuestas de los sábados lo usan para elegir enfoques, y la rotación de mundos para darle más lugar a lo que rinde.</p>
      </div>
      <PlanMundos plan={m.plan} reglas={m.reglas} />
      <div className="grid gap-3 lg:grid-cols-2">
        <Indices titulo="Por mundo" grupos={m.por_mundo} nombre={(g) => g.nombre ?? g.clave} color={(g) => COLOR_MUNDO[g.clave as Mundo] ?? 'bg-zinc-400'} />
        <Indices titulo="Por tema" grupos={m.por_tema} nombre={(g) => TEMA[g.clave] ?? g.clave} />
      </div>
      <Semanas semanas={m.semanas} />
    </section>
  )
}
