import type { Contenido } from '@/hooks/use-contenidos'
import { useContenidoRedes, type PublicacionEnRed } from '@/hooks/use-redes'
import { cn } from '@/lib/utils'

// Cuadritos por red de una pieza (informe de flujos de Contenidos, 10/12/2026: «qué salió dónde» sin abrir el editor).
// Instagram sale de las columnas de `contenidos`; Facebook, TikTok y YouTube, de `contenido_redes`. TikTok y YouTube
// reciben solo videos del feed (las historias van solo a Instagram y Facebook). LinkedIn es su propia pieza.

export type EstadoRed = 'publicado' | 'programado' | 'en_curso' | 'pendiente' | 'error' | 'falta' | 'omitido'

export interface CuadritoRed { red: string; corto: string; estado: EstadoRed; url?: string | null; detalle: string }

const NOMBRE: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn' }
const CORTO: Record<string, string> = { instagram: 'IG', facebook: 'FB', tiktok: 'TT', youtube: 'YT', linkedin: 'IN' }

const TEXTO: Record<EstadoRed, string> = {
  publicado: 'publicado', programado: 'programado', en_curso: 'procesando', pendiente: 'pendiente de subir a mano',
  error: 'falló', falta: 'todavía no salió', omitido: 'no va',
}

/** Estado de una pieza en cada red, puro (testeado en redes-pieza.test.ts). */
export function cuadritosDe(c: Pick<Contenido, 'categoria' | 'estado' | 'publicar_el' | 'publicado_url' | 'instagram_media_id' | 'instagram_error' | 'instagram_formato' | 'video_url'> & { redes_omitidas?: string[] | null },
  filas: Pick<PublicacionEnRed, 'red' | 'estado' | 'url' | 'error'>[] = []): CuadritoRed[] {
  const hacer = (red: string, estado: EstadoRed, url?: string | null, error?: string | null): CuadritoRed =>
    ({ red, corto: CORTO[red], estado, url, detalle: `${NOMBRE[red]}: ${error || TEXTO[estado]}` })
  if (c.categoria === 'linkedin') {
    const est: EstadoRed = c.estado === 'publicado' ? 'publicado' : c.estado === 'aprobado' && c.publicar_el ? 'programado' : 'falta'
    return [hacer('linkedin', est, c.publicado_url)]
  }
  if (c.categoria === 'facebook') {
    const f = filas.find((x) => x.red === 'facebook')
    const est: EstadoRed = f ? (f.estado === 'procesando' ? 'en_curso' : f.estado) : c.estado === 'aprobado' && c.publicar_el ? 'programado' : 'falta'
    return [hacer('facebook', est, f?.url, f?.error)]
  }
  const enIg = !!c.instagram_media_id || c.estado === 'publicado'
  const ig: EstadoRed = enIg ? 'publicado' : c.instagram_error ? 'error' : c.estado === 'aprobado' && c.publicar_el ? 'programado' : 'falta'
  const lista = [hacer('instagram', ig, c.publicado_url, c.instagram_error)]
  const esVideo = !!c.video_url && c.instagram_formato !== 'historia'
  const omitidas = new Set(c.redes_omitidas ?? [])
  for (const red of ['facebook', 'tiktok', 'youtube'] as const) {
    if (red !== 'facebook' && !esVideo) continue
    const f = filas.find((x) => x.red === red)
    let est: EstadoRed
    if (omitidas.has(red)) est = 'omitido'
    else if (!f) est = ig === 'programado' ? 'programado' : 'falta'
    else est = f.estado === 'procesando' ? 'en_curso' : f.estado === 'omitido' ? 'omitido' : red === 'youtube' && f.estado === 'pendiente' ? 'programado' : f.estado
    lista.push(hacer(red, est, f?.url, f?.error))
  }
  return lista
}

const COLOR: Record<EstadoRed, string> = {
  publicado: 'bg-emerald-600 text-white border-emerald-600',
  programado: 'bg-sky-600 text-white border-sky-600',
  en_curso: 'bg-sky-600/60 text-white border-sky-600',
  pendiente: 'bg-amber-500 text-white border-amber-500',
  error: 'bg-rose-600 text-white border-rose-600',
  falta: 'bg-transparent text-zinc-400 border-dashed border-zinc-300 dark:border-white/20 dark:text-zinc-500',
  omitido: 'bg-transparent text-zinc-300 border-zinc-200 line-through dark:border-white/10 dark:text-zinc-600',
}

export function RedesPieza({ c, filas, className }: { c: Parameters<typeof cuadritosDe>[0]; filas?: PublicacionEnRed[]; className?: string }) {
  const cuadritos = cuadritosDe(c, filas)
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1', className)} aria-label={cuadritos.map((q) => q.detalle).join(' · ')}>
      {cuadritos.map((q) => {
        const caja = (
          <span title={q.detalle} className={cn('inline-grid h-5 min-w-[22px] place-items-center rounded-md border px-1 text-[9.5px] font-bold leading-none', COLOR[q.estado])}>{q.corto}</span>
        )
        return q.url && q.estado === 'publicado'
          ? <a key={q.red} href={q.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{caja}</a>
          : <span key={q.red}>{caja}</span>
      })}
    </span>
  )
}

/** Referencia de colores para poner una vez arriba de una lista. */
export function LeyendaRedes() {
  const items: [EstadoRed, string][] = [['publicado', 'publicado'], ['programado', 'programado'], ['pendiente', 'a mano'], ['error', 'falló'], ['falta', 'todavía no']]
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
      {items.map(([e, t]) => <span key={e} className="inline-flex items-center gap-1"><span className={cn('h-3 w-3 rounded border', COLOR[e])} />{t}</span>)}
    </span>
  )
}

/** En el editor de una pieza: dónde sale, de un vistazo, con el link de lo publicado en cada red. */
export function DondeSale({ c }: { c: Parameters<typeof cuadritosDe>[0] & { id: string } }) {
  const { data: filas = [] } = useContenidoRedes(c.id)
  const cuadritos = cuadritosDe(c, filas)
  return (
    <div className="rounded-lg border border-zinc-200 px-2.5 py-2 dark:border-white/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-zinc-700 dark:text-zinc-200">Dónde sale</span>
        <RedesPieza c={c} filas={filas} />
      </div>
      <ul className="mt-1.5 space-y-0.5 text-[11.5px] text-zinc-600 dark:text-zinc-400">
        {cuadritos.map((q) => (
          <li key={q.red} className="flex flex-wrap items-center gap-1.5">
            <span>{q.detalle}</span>
            {q.url && q.estado === 'publicado' && <a href={q.url} target="_blank" rel="noreferrer" className="font-semibold text-cyan-700 hover:underline dark:text-cyan-300">Ver</a>}
          </li>
        ))}
      </ul>
    </div>
  )
}
