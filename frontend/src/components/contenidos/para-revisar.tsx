import { confirmar } from '@/lib/confirmar'
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Archive, CalendarCheck, CalendarRange, CheckCircle2, Edit2, Loader2 } from 'lucide-react'
import { useUpdateContenido, type Contenido } from '@/hooks/use-contenidos'
import { createClient } from '@/lib/supabase/client'
import { MediaContenido } from '@/components/contenidos/reels'
import { toast } from '@/stores/toast-store'
import { pedirMotivoDescarte } from '@/lib/contenidos/motivo-descarte'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// "Para revisar" (primera pestaña de Contenidos): lo que espera una decisión. Arriba, la semana de un vistazo (feed,
// historia y LinkedIn por día). Las propuestas van en su propio panel; acá, las piezas que armó la fábrica y esperan
// que alguien las mire y programe (de a una o todas juntas en los días libres), los posts de LinkedIn para aprobar,
// las que se están armando y las que fallaron. Programar = Aprobado con su fecha; instagram-programados la publica.
// Una pieza del feed y una historia por día (lo mismo que diaSinChoque en las functions).
// ─────────────────────────────────────────────────────────────────────────────

const FORMATO: Record<string, string> = { historia: 'Historia', reel: 'Reel', publicacion: 'Publicación', carrusel: 'Carrusel' }
const HORA_FORMATO: Record<string, string> = { historia: '10:00', reel: '19:00', publicacion: '12:00', carrusel: '12:00' }
/** Historias: dos por día, una por turno (TURNOS_HISTORIA en _shared/propuestas-core.ts). */
const TURNOS_HISTORIA = ['10:00', '18:00']
const turnoHistoria = (h: string | null | undefined) => ((h ?? '10:00').slice(0, 5) < '14:00' ? TURNOS_HISTORIA[0] : TURNOS_HISTORIA[1])
const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

export function hoyAR(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())
}

function sumarDia(fecha: string, n = 1): string {
  const d = new Date(`${fecha}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function proximoHabil(desde: string): string {
  let d = sumarDia(desde)
  while ([0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) d = sumarDia(d)
  return d
}

export const esHistoria = (c: { instagram_formato?: string | null }) => c.instagram_formato === 'historia'
export const tipoDe = (c: { instagram_formato?: string | null }) => (esHistoria(c) ? 'historia' : 'feed')

/** Ocupados (aprobado o publicado) desde `desde`: días del feed y turnos de historia ('2026-12-08 18:00'). */
export async function ocupadosDesde(desde: string): Promise<{ feed: Set<string>; historia: Set<string> }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (createClient() as any).from('contenidos').select('id, publicar_el, publicar_hora, instagram_formato')
    .eq('categoria', 'instagram').is('deleted_at', null).in('estado', ['aprobado', 'publicado'])
    .gte('publicar_el', desde).limit(500)
  const out = { feed: new Set<string>(), historia: new Set<string>() }
  for (const r of (data ?? []) as { publicar_el: string | null; publicar_hora: string | null; instagram_formato: string | null }[]) {
    if (!r.publicar_el) continue
    if (esHistoria(r)) out.historia.add(`${r.publicar_el.slice(0, 10)} ${turnoHistoria(r.publicar_hora)}`)
    else out.feed.add(r.publicar_el.slice(0, 10))
  }
  return out
}

/** El día para una pieza: su fecha sugerida (o el próximo hábil) y, si ese día ya tiene otra de su tipo, el primero libre. */
export function diaPara(c: Contenido, ocupados: Set<string>): { dia: string; hora: string } {
  const sugerida = c.publicar_el && c.publicar_el >= hoyAR() ? c.publicar_el.slice(0, 10) : null
  if (esHistoria(c)) {
    // Historias: el primer turno libre (mañana o tarde) desde su fecha y hora sugeridas.
    let dia = sugerida ?? sumarDia(hoyAR())
    let t = sugerida ? turnoHistoria(c.publicar_hora) : TURNOS_HISTORIA[0]
    for (let i = 0; i < 120 && ocupados.has(`${dia} ${t}`); i++) {
      if (t === TURNOS_HISTORIA[0]) t = TURNOS_HISTORIA[1]
      else { dia = sumarDia(dia); t = TURNOS_HISTORIA[0] }
    }
    return { dia, hora: t }
  }
  let dia = sugerida ?? proximoHabil(hoyAR())
  const hora = (sugerida && c.publicar_hora ? c.publicar_hora.slice(0, 5) : null) ?? HORA_FORMATO[c.instagram_formato ?? ''] ?? '10:00'
  if (!ocupados.has(dia)) return { dia, hora }
  for (let i = 0; i < 60 && ocupados.has(dia); i++) dia = sumarDia(dia)
  return { dia, hora: HORA_FORMATO[c.instagram_formato ?? ''] ?? hora }
}

/** Aprueba un post de LinkedIn (linkedin-publish app 'aprobar'): sale a las 9:00 del próximo día hábil libre. */
export async function aprobarLinkedin(id: string): Promise<{ fecha?: string; hora?: string }> {
  const { data, error } = await createClient().functions.invoke('linkedin-publish', { body: { app: 'aprobar', contenido_id: id } })
  if (error) {
    const ctx = (error as { context?: unknown }).context
    const msg = ctx instanceof Response ? await ctx.json().then((j: { error?: string }) => j.error).catch(() => null) : null
    throw new Error(msg ?? error.message)
  }
  return data as { fecha?: string; hora?: string }
}

// ── La semana de un vistazo ─────────────────────────────────────────────────

type Casillero = { estado: 'programado' | 'esperando' | 'vacio' | 'no_aplica'; titulo?: string; cuenta?: string }

function SemanaVistazo({ contenidos }: { contenidos: Contenido[] }) {
  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => sumarDia(hoyAR(), i)), [])
  const fila = (pred: (c: Contenido) => boolean, soloHabiles = false, porDia = 1) => dias.map((d): Casillero => {
    if (soloHabiles && [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) return { estado: 'no_aplica' }
    const delDia = contenidos.filter((c) => pred(c) && c.publicar_el?.slice(0, 10) === d && c.estado !== 'archivado')
    const progs = delDia.filter((c) => c.estado === 'aprobado' || c.estado === 'publicado')
    const prog = progs[0]
    if (porDia > 1 && progs.length > 0 && progs.length < porDia) {
      return { estado: 'esperando', titulo: progs.map((c) => c.titulo).join(' · '), cuenta: `${progs.length}/${porDia}` }
    }
    if (prog) return { estado: 'programado', titulo: progs.map((c) => c.titulo).join(' · '), cuenta: porDia > 1 ? `${progs.length}/${porDia}` : undefined }
    const esp = delDia.find((c) => c.estado === 'borrador' || c.estado === 'en_revision')
    return esp ? { estado: 'esperando', titulo: esp.titulo } : { estado: 'vacio' }
  })
  const filas = [
    { label: 'Feed', corto: 'Feed', celdas: fila((c) => c.categoria === 'instagram' && !esHistoria(c)) },
    { label: 'Historias', corto: 'Hist.', celdas: fila((c) => c.categoria === 'instagram' && esHistoria(c), false, TURNOS_HISTORIA.length) },
    { label: 'LinkedIn', corto: 'In', celdas: fila((c) => c.categoria === 'linkedin', true) },
  ]
  const huecos = filas.reduce((n, f) => n + f.celdas.filter((c) => c.estado === 'vacio').length, 0)
  const clase: Record<Casillero['estado'], string> = {
    programado: 'bg-emerald-500/80 dark:bg-emerald-500/70',
    esperando: 'bg-amber-400/80 dark:bg-amber-400/70',
    vacio: 'border border-dashed border-zinc-300 bg-transparent dark:border-white/15',
    no_aplica: 'bg-zinc-100 dark:bg-white/[0.03]',
  }
  return (
    <section className="app-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
          <CalendarRange className="h-4 w-4 text-[var(--brand-accent)]" /> La semana
        </h2>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Programado</span>
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Esperando tu OK</span>
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm border border-dashed border-zinc-400" /> Vacío</span>
          {huecos > 0 && <span className="font-semibold text-amber-700 dark:text-amber-300">{huecos} {huecos === 1 ? 'hueco' : 'huecos'}</span>}
        </div>
      </div>
      <div>
        <table className="w-full table-fixed border-separate border-spacing-0.5 text-[11px] sm:border-spacing-1">
          <thead>
            <tr>
              <th className="w-11 sm:w-20" />
              {dias.map((d, i) => {
                const f = new Date(`${d}T12:00:00Z`)
                return (
                  <th key={d} className={cn('font-semibold leading-tight text-zinc-500', i === 0 && 'text-zinc-900 dark:text-white')}>
                    <span className="block sm:inline">{i === 0 ? 'Hoy' : DIAS[f.getUTCDay()]}</span> {f.getUTCDate()}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.label}>
                <td className="truncate pr-1 text-right font-semibold text-zinc-600 dark:text-zinc-300 sm:pr-2">
                  <span className="sm:hidden">{f.corto}</span><span className="hidden sm:inline">{f.label}</span>
                </td>
                {f.celdas.map((c, i) => (
                  <td key={i}>
                    <div className={cn('flex h-7 items-center justify-center rounded-md text-[10px] font-bold text-white', clase[c.estado])} title={c.titulo ?? (c.estado === 'vacio' ? 'Vacío' : c.estado === 'no_aplica' ? 'LinkedIn sale de lunes a viernes' : '')}>
                      {c.cuenta}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// ── Tarjetas ────────────────────────────────────────────────────────────────

function Tarjeta({ c, onAbrir }: { c: Contenido; onAbrir: (c: Contenido) => void }) {
  const actualizar = useUpdateContenido()
  const fecha = c.publicar_el && c.publicar_el >= hoyAR() ? c.publicar_el : null
  const programar = async () => {
    const ocupados = await ocupadosDesde(hoyAR())
    const { dia, hora } = diaPara(c, ocupados[tipoDe(c)])
    actualizar.mutate({ id: c.id, estado: 'aprobado', publicar_el: dia, publicar_hora: hora, instagram_error: null }, {
      onSuccess: () => toast.success(`Programada para el ${formatDate(dia)} a las ${hora}. Se publica sola.`),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo programar'),
    })
  }
  const descartar = () => actualizar.mutate({ id: c.id, estado: 'archivado' }, {
    onSuccess: () => pedirMotivoDescarte('contenidos', c.id, 'Descartada: queda archivada'),
  })
  return (
    <li className="app-card flex flex-col p-3">
      <MediaContenido c={c} grande />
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

function TarjetaLinkedin({ c, onAbrir }: { c: Contenido; onAbrir: (c: Contenido) => void }) {
  const qc = useQueryClient()
  const actualizar = useUpdateContenido()
  const [aprobando, setAprobando] = useState(false)
  const aprobar = async () => {
    setAprobando(true)
    try {
      const r = await aprobarLinkedin(c.id)
      toast.success(`Aprobado: sale el ${r.fecha ? formatDate(r.fecha) : 'próximo día hábil'} a las ${r.hora ?? '09:00'}.`)
      qc.invalidateQueries({ queryKey: ['contenidos'] })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo aprobar')
    } finally {
      setAprobando(false)
    }
  }
  const descartar = () => actualizar.mutate({ id: c.id, estado: 'archivado' }, { onSuccess: () => pedirMotivoDescarte('contenidos', c.id, 'Descartado: queda archivado') })
  return (
    <li className="app-card flex flex-col p-3">
      <div className="mb-1 flex items-center gap-1.5">
        <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 text-[10.5px] font-semibold text-sky-700 dark:text-sky-300">LinkedIn</span>
        <span className="text-[11px] text-zinc-500">{c.publicar_el ? `Para el ${formatDate(c.publicar_el)}` : 'Sin día'}</span>
      </div>
      <p className="mb-3 line-clamp-[10] whitespace-pre-line text-[12.5px] leading-relaxed text-zinc-700 dark:text-zinc-300">{c.cuerpo}</p>
      <div className="mt-auto flex flex-wrap gap-1.5">
        <button type="button" onClick={aprobar} disabled={aprobando} className="btn btn-primary btn-sm">
          {aprobando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Aprobar
        </button>
        <button type="button" onClick={() => onAbrir(c)} className="btn btn-ghost btn-sm border-transparent">
          <Edit2 className="h-3.5 w-3.5" /> Editar
        </button>
        <button type="button" onClick={descartar} className="btn btn-ghost btn-sm border-transparent">
          <Archive className="h-3.5 w-3.5" /> Descartar
        </button>
      </div>
    </li>
  )
}

function Seccion({ titulo, detalle, accion, children }: { titulo: string; detalle?: string; accion?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-zinc-900 dark:text-white">{titulo}</h2>
          {detalle && <p className="text-[11.5px] text-zinc-500">{detalle}</p>}
        </div>
        {accion}
      </div>
      {children}
    </section>
  )
}

// ── Programar todas ─────────────────────────────────────────────────────────

function ProgramarTodas({ listas }: { listas: Contenido[] }) {
  const qc = useQueryClient()
  const [trabajando, setTrabajando] = useState(false)
  const programar = async () => {
    setTrabajando(true)
    try {
      const ocupados = await ocupadosDesde(hoyAR())
      // Primero las que tienen fecha sugerida más cercana; las sin fecha, al final.
      const orden = [...listas].sort((a, b) => (a.publicar_el ?? '9999').localeCompare(b.publicar_el ?? '9999'))
      const plan = orden.map((c) => {
        const set = ocupados[tipoDe(c)]
        const { dia, hora } = diaPara(c, set)
        set.add(esHistoria(c) ? `${dia} ${hora}` : dia)
        return { c, dia, hora }
      })
      const ultimo = plan.reduce((m, p) => (p.dia > m ? p.dia : m), plan[0]?.dia ?? hoyAR())
      if (!(await confirmar({ titulo: `¿Programar ${plan.length} piezas?`, descripcion: `Una del feed y dos historias por día, hasta el ${formatDate(ultimo)}.`, confirmar: 'Programar', variante: 'warning' }))) return
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = createClient() as any
      let ok = 0
      for (const p of plan) {
        const { error } = await db.from('contenidos').update({ estado: 'aprobado', publicar_el: p.dia, publicar_hora: p.hora, instagram_error: null }).eq('id', p.c.id)
        if (!error) ok++
      }
      toast.success(`Programadas ${ok} de ${plan.length}. Se publican solas, cada una en su día.`)
      qc.invalidateQueries({ queryKey: ['contenidos'] })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo programar')
    } finally {
      setTrabajando(false)
    }
  }
  return (
    <button type="button" onClick={programar} disabled={trabajando} className="btn btn-primary btn-sm">
      {trabajando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarCheck className="h-3.5 w-3.5" />} Programar todas
    </button>
  )
}

// ── La pestaña ──────────────────────────────────────────────────────────────

export function ParaRevisar({ contenidos, onAbrir }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void }) {
  const { listas, linkedin, armando, conError } = useMemo(() => {
    const vivos = contenidos.filter((c) => c.estado !== 'archivado' && c.estado !== 'publicado' && !c.instagram_media_id)
    return {
      listas: vivos.filter((c) => c.categoria === 'instagram' && c.reel_estado === 'listo' && (c.estado === 'borrador' || c.estado === 'en_revision')),
      linkedin: vivos.filter((c) => c.categoria === 'linkedin' && c.estado === 'en_revision')
        .sort((a, b) => (a.publicar_el ?? '9999').localeCompare(b.publicar_el ?? '9999')),
      armando: vivos.filter((c) => c.reel_estado === 'procesando'),
      conError: vivos.filter((c) => c.reel_estado === 'error' || !!c.instagram_error),
    }
  }, [contenidos])

  const nada = !listas.length && !linkedin.length && !armando.length && !conError.length
  return (
    <div className="space-y-6">
      <SemanaVistazo contenidos={contenidos} />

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
        <Seccion
          titulo={`Listas para revisar (${listas.length})`}
          detalle="Miralas y programalas de a una, o todas juntas: cada una va a su día libre y se publica sola."
          accion={listas.length > 1 ? <ProgramarTodas listas={listas} /> : undefined}
        >
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {listas.map((c) => <Tarjeta key={c.id} c={c} onAbrir={onAbrir} />)}
          </ul>
        </Seccion>
      )}

      {linkedin.length > 0 && (
        <Seccion titulo={`LinkedIn para aprobar (${linkedin.length})`} detalle="Los mismos que te llegan por Telegram. Aprobado, sale a las 9:00 de su día.">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {linkedin.map((c) => <TarjetaLinkedin key={c.id} c={c} onAbrir={onAbrir} />)}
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
