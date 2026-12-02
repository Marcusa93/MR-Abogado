import { useMemo } from 'react'
import { AlertTriangle, Archive, CalendarCheck, CheckCircle2, Edit2, Loader2 } from 'lucide-react'
import { useUpdateContenido, type Contenido } from '@/hooks/use-contenidos'
import { createClient } from '@/lib/supabase/client'
import { MediaContenido } from '@/components/contenidos/reels'
import { toast } from '@/stores/toast-store'
import { formatDate } from '@/lib/utils/date-helpers'

// ─────────────────────────────────────────────────────────────────────────────
// "Para revisar" (primera pestaña de Contenidos): lo que espera una decisión. Las propuestas van arriba (su propio
// panel); acá, las piezas que armó la fábrica y esperan que alguien las mire y programe, las que se están armando y
// las que fallaron. Programar = Aprobado con su fecha (sin fecha o vencida: el próximo día hábil a las 10:00);
// instagram-programados la publica a su hora.
// ─────────────────────────────────────────────────────────────────────────────

const FORMATO: Record<string, string> = { historia: 'Historia', reel: 'Reel', publicacion: 'Publicación', carrusel: 'Carrusel' }

function hoyAR(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
}

function proximoHabil(desde: string): string {
  const d = new Date(`${desde}T12:00:00Z`)
  do {
    d.setUTCDate(d.getUTCDate() + 1)
  } while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  return d.toISOString().slice(0, 10)
}

const HORA_FORMATO: Record<string, string> = { historia: '10:00', reel: '19:00', publicacion: '12:00', carrusel: '12:00' }

function sumarDia(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Una pieza del feed por día y una historia por día: si ese día ya tiene otra de su tipo aprobada o publicada, el
 * primer día libre desde ahí, a la hora de su formato (lo mismo que hace diaSinChoque en las functions).
 */
async function diaSinChoque(c: Contenido, dia: string, hora: string | null): Promise<{ dia: string; hora: string | null }> {
  const historia = c.instagram_formato === 'historia'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (createClient() as any).from('contenidos').select('publicar_el, instagram_formato')
    .eq('categoria', 'instagram').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
    .gte('publicar_el', dia).neq('id', c.id).limit(300)
  const ocupados = new Set(((data ?? []) as { publicar_el: string | null; instagram_formato: string | null }[])
    .filter((r) => r.publicar_el && (r.instagram_formato === 'historia') === historia)
    .map((r) => (r.publicar_el as string).slice(0, 10)))
  if (!ocupados.has(dia)) return { dia, hora }
  let d = dia
  for (let i = 0; i < 30 && ocupados.has(d); i++) d = sumarDia(d)
  return { dia: d, hora: HORA_FORMATO[c.instagram_formato ?? ''] ?? hora }
}

function Tarjeta({ c, onAbrir }: { c: Contenido; onAbrir: (c: Contenido) => void }) {
  const actualizar = useUpdateContenido()
  const fecha = c.publicar_el && c.publicar_el >= hoyAR() ? c.publicar_el : null
  const programar = async () => {
    const { dia, hora } = await diaSinChoque(c, fecha ?? proximoHabil(hoyAR()), fecha ? (c.publicar_hora ?? null) : '10:00')
    actualizar.mutate({ id: c.id, estado: 'aprobado', publicar_el: dia, publicar_hora: hora, instagram_error: null }, {
      onSuccess: () => toast.success(`Programada para el ${formatDate(dia)}${hora ? ` a las ${hora.slice(0, 5)}` : ' a las 10:00'}. Se publica sola.`),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo programar'),
    })
  }
  const descartar = () => actualizar.mutate({ id: c.id, estado: 'archivado' }, {
    onSuccess: () => toast.info('Descartada: queda archivada'),
  })
  return (
    <li className="app-card flex flex-col p-3">
      <MediaContenido c={c} />
      <div className="mb-1 flex items-center gap-1.5">
        {c.instagram_formato && (
          <span className="rounded-full border border-pink-500/30 bg-pink-500/10 px-2 text-[10.5px] font-semibold text-pink-700 dark:text-pink-300">
            {FORMATO[c.instagram_formato] ?? c.instagram_formato}
          </span>
        )}
        <span className="text-[11px] text-zinc-500">{fecha ? `Sugerida: ${formatDate(fecha)}` : 'Sin fecha'}</span>
      </div>
      <h3 className="mb-2 line-clamp-2 text-[13.5px] font-bold leading-snug text-zinc-900 dark:text-white">{c.titulo}</h3>
      <div className="mt-auto flex flex-wrap gap-1.5">
        <button type="button" onClick={programar} disabled={actualizar.isPending} className="btn btn-primary btn-sm">
          {actualizar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarCheck className="h-3.5 w-3.5" />} Programar
        </button>
        <button type="button" onClick={() => onAbrir(c)} className="btn btn-ghost btn-sm border-transparent">
          <Edit2 className="h-3.5 w-3.5" /> Editar
        </button>
        <button type="button" onClick={descartar} disabled={actualizar.isPending} className="btn btn-ghost btn-sm border-transparent">
          <Archive className="h-3.5 w-3.5" /> Descartar
        </button>
      </div>
    </li>
  )
}

function Seccion({ titulo, detalle, children }: { titulo: string; detalle?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className="text-sm font-bold text-zinc-900 dark:text-white">{titulo}</h2>
        {detalle && <p className="text-[11.5px] text-zinc-500">{detalle}</p>}
      </div>
      {children}
    </section>
  )
}

export function ParaRevisar({ contenidos, onAbrir }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void }) {
  const { listas, armando, conError } = useMemo(() => {
    const vivos = contenidos.filter((c) => c.estado !== 'archivado' && c.estado !== 'publicado' && !c.instagram_media_id)
    return {
      listas: vivos.filter((c) => c.reel_estado === 'listo' && (c.estado === 'borrador' || c.estado === 'en_revision')),
      armando: vivos.filter((c) => c.reel_estado === 'procesando'),
      conError: vivos.filter((c) => c.reel_estado === 'error' || !!c.instagram_error),
    }
  }, [contenidos])

  const nada = !listas.length && !armando.length && !conError.length
  return (
    <div className="space-y-6">
      {conError.length > 0 && (
        <Seccion titulo={`Con problemas (${conError.length})`} detalle="No se pudieron armar o publicar. Abrilas para ver qué pasó.">
          <ul className="space-y-1.5">
            {conError.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onAbrir(c)}
                  className="flex w-full items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/[0.05] px-3 py-2 text-left hover:bg-rose-500/[0.09]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-zinc-900 dark:text-white">{c.titulo}</span>
                    <span className="line-clamp-2 text-[11.5px] text-rose-700 dark:text-rose-300">
                      {c.instagram_error ?? 'La fábrica no pudo armarla.'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {listas.length > 0 && (
        <Seccion titulo={`Listas para revisar (${listas.length})`} detalle="Miralas con «Ver» y programalas: se publican solas en la fecha sugerida.">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {listas.map((c) => <Tarjeta key={c.id} c={c} onAbrir={onAbrir} />)}
          </ul>
        </Seccion>
      )}

      {armando.length > 0 && (
        <Seccion titulo={`Armándose (${armando.length})`} detalle="La fábrica las está haciendo; aparecen arriba cuando estén.">
          <ul className="flex flex-wrap gap-2">
            {armando.map((c) => (
              <li key={c.id} className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 px-3 py-1 text-[12px] text-zinc-600 dark:border-white/10 dark:text-zinc-300">
                <Loader2 className="h-3 w-3 animate-spin" /> {c.titulo}
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {nada && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] px-4 py-3 text-[13px] text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" /> No hay piezas esperando revisión.
        </p>
      )}
    </div>
  )
}
