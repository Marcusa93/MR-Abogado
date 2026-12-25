import { LeyendaRedes, RedesPieza } from '@/components/contenidos/redes-pieza'
import { useRedesDePiezas, type PublicacionEnRed } from '@/hooks/use-redes'
import { confirmar } from '@/lib/confirmar'
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Archive, ArrowRight, CalendarCheck, CalendarRange, CheckCircle2, Edit2, Factory, Lightbulb, Loader2, Undo2 } from 'lucide-react'
import { useUpdateContenido, type Contenido } from '@/hooks/use-contenidos'
import { createClient } from '@/lib/supabase/client'
import { MediaContenido } from '@/components/contenidos/reels'
import { CodigoPieza, codigoPieza, CostoBadge, useCostosContenidos, usd, type CostoPieza } from '@/components/contenidos/costo-pieza'
import { usePropuestasContenido } from '@/hooks/use-propuestas'
import { toast } from '@/stores/toast-store'
import { pedirMotivoDescarte } from '@/lib/contenidos/motivo-descarte'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Piezas de las pestañas de Contenidos (06/12/2026, antes todo junto en «Para revisar»): Pendientes (lo que espera el
// OK: piezas para programar y LinkedIn), En marcha (lo que se fabrica y lo que falló) y Calendario › Próximos días (la
// semana de un vistazo y lo programado, con «No publicar»). Programar = Aprobado con su fecha; instagram-programados
// la publica. Una pieza del feed y una historia por día (lo mismo que diaSinChoque en las functions).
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

export function sumarDia(fecha: string, n = 1): string {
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
    { label: 'Facebook', corto: 'FB', celdas: fila((c) => c.categoria === 'facebook') },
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

function Tarjeta({ c, onAbrir, costo }: { c: Contenido; onAbrir: (c: Contenido) => void; costo?: CostoPieza }) {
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
    <li id={`pieza-${c.id}`} className="app-card flex flex-col p-3 scroll-mt-24">
      <MediaContenido c={c} grande />
      <div className="mb-1 flex items-center gap-1.5">
        {c.instagram_formato && (
          <span className="rounded-full border border-pink-500/30 bg-pink-500/10 px-2 text-[10.5px] font-semibold text-pink-700 dark:text-pink-300">
            {FORMATO[c.instagram_formato] ?? c.instagram_formato}
          </span>
        )}
        <span className="text-[11px] text-zinc-500">{fecha ? `Sugerida: ${formatDate(fecha)}` : 'Sin fecha'}</span>
        <CodigoPieza id={c.id} className="ml-auto" />
        <CostoBadge costo={costo} />
      </div>
      <h3 className="mb-2 line-clamp-2 text-[13.5px] font-bold leading-snug text-zinc-900 dark:text-white">{c.titulo}</h3>
      <div className="mt-auto flex flex-wrap gap-1.5">
        <button type="button" onClick={programar} disabled={actualizar.isPending} className="btn btn-primary btn-sm">
          {actualizar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarCheck className="h-3.5 w-3.5" />} Programar{fecha ? ` el ${formatDate(fecha)}` : ''}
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

function Seccion({ id, titulo, detalle, accion, children }: { id?: string; titulo: string; detalle?: string; accion?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 space-y-2">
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

/** Pone cada pieza lista en el primer hueco que le toca (una del feed y dos historias por día). */
export async function planDeHuecos(listas: Contenido[]) {
  const ocupados = await ocupadosDesde(hoyAR())
  const orden = [...listas].sort((a, b) => (a.publicar_el ?? '9999').localeCompare(b.publicar_el ?? '9999'))
  return orden.map((c) => {
    const set = ocupados[tipoDe(c)]
    const { dia, hora } = diaPara(c, set)
    set.add(esHistoria(c) ? `${dia} ${hora}` : dia)
    return { c, dia, hora }
  })
}

export async function programarPlan(plan: { c: Contenido; dia: string; hora: string }[]): Promise<number> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createClient() as any
  let ok = 0
  for (const p of plan) {
    const { error } = await db.from('contenidos').update({ estado: 'aprobado', publicar_el: p.dia, publicar_hora: p.hora, instagram_error: null }).eq('id', p.c.id)
    if (!error) ok++
  }
  return ok
}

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

// ── El circuito: dónde se aprueba y dónde se programa ─────────────────────────

/** En qué paso está cada cosa (la misma cuenta que usan el circuito y las secciones). */
export function pasosDe(contenidos: Contenido[]) {
  const hoy = hoyAR()
  const vivos = contenidos.filter((c) => c.estado !== 'archivado' && c.estado !== 'publicado' && !c.instagram_media_id)
  return {
    listas: vivos.filter((c) => c.categoria === 'instagram' && c.reel_estado === 'listo' && (c.estado === 'borrador' || c.estado === 'en_revision')),
    linkedin: vivos.filter((c) => c.categoria === 'linkedin' && c.estado === 'en_revision')
      .sort((a, b) => (a.publicar_el ?? '9999').localeCompare(b.publicar_el ?? '9999')),
    armando: vivos.filter((c) => c.reel_estado === 'procesando'),
    conError: vivos.filter((c) => c.reel_estado === 'error' || !!c.instagram_error),
    programados: vivos.filter((c) => c.estado === 'aprobado' && !!c.publicar_el && c.publicar_el.slice(0, 10) >= hoy
      && ['instagram', 'linkedin', 'facebook'].includes(c.categoria) && c.reel_estado !== 'procesando' && c.reel_estado !== 'error')
      .sort((a, b) => `${a.publicar_el}${a.publicar_hora ?? ''}`.localeCompare(`${b.publicar_el}${b.publicar_hora ?? ''}`)),
  }
}

/**
 * Arriba de «Para revisar»: los cuatro pasos por los que pasa una publicación, con cuántas hay en cada uno. Tocando
 * un paso se baja a su sección. Lo aprobado como idea se programa solo al terminar; lo hecho a mano se programa acá.
 */
export type PasoCircuito = 'ideas' | 'armando' | 'listas' | 'programado'

export function Circuito({ contenidos, onPaso }: { contenidos: Contenido[]; onPaso: (p: PasoCircuito) => void }) {
  const { data: propuestas = [] } = usePropuestasContenido()
  const p = useMemo(() => pasosDe(contenidos), [contenidos])
  const ideas = propuestas.filter((x) => x.estado === 'propuesta').length
  const enCola = propuestas.filter((x) => x.estado === 'en_cola').length
  const pasos = [
    { n: 1, id: 'ideas' as const, icono: Lightbulb, titulo: 'Aprobar ideas', cuenta: ideas, que: 'La IA propone; vos aprobás o descartás. Aprobar no publica: manda a fabricar.', alerta: ideas > 0 },
    { n: 2, id: 'armando' as const, icono: Factory, titulo: 'Se fabrica', cuenta: p.armando.length + enCola, que: 'La fábrica arma el video o la placa. Tarda de 5 a 20 minutos; no hay que hacer nada.', alerta: false },
    { n: 3, id: 'listas' as const, icono: CalendarCheck, titulo: 'Programar', cuenta: p.listas.length + p.linkedin.length, que: 'Lo terminado que todavía no tiene día. Programar le pone fecha y sale solo.', alerta: p.listas.length + p.linkedin.length > 0 },
    { n: 4, id: 'programado' as const, icono: CheckCircle2, titulo: 'Programado', cuenta: p.programados.length, que: 'Sale solo en su día y hora. Desde acá podés sacarlo o cambiarle el día.', alerta: false },
  ]
  return (
    <div>
      <p className="mb-3 text-[12px] text-zinc-600 dark:text-zinc-400">
        Las ideas que aprobás pasan solas del paso 1 al 4: cuando terminan de fabricarse quedan programadas y te llegan por
        Telegram con «No publicar». Lo que creás a mano termina en el paso 3 y lo programás vos.
      </p>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {pasos.map((x, i) => {
          const Icono = x.icono
          return (
            <li key={x.n} className="relative">
              <button type="button" onClick={() => onPaso(x.id)}
                className={cn('flex h-full w-full flex-col gap-1 rounded-xl border p-3 text-left transition-colors',
                  x.alerta ? 'border-cyan-500/40 bg-cyan-500/[0.07] hover:bg-cyan-500/[0.12]' : 'border-zinc-200 hover:bg-zinc-500/[0.05] dark:border-white/10')}>
                <span className="flex items-center gap-2">
                  <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
                    x.alerta ? 'bg-cyan-600 text-white' : 'bg-zinc-200 text-zinc-700 dark:bg-white/10 dark:text-zinc-200')}>{x.n}</span>
                  <Icono className="h-4 w-4 text-zinc-500" />
                  <span className="text-[13px] font-bold text-zinc-900 dark:text-white">{x.titulo}</span>
                  <span className={cn('ml-auto rounded-full px-2 text-[12px] font-bold tabular-nums',
                    x.alerta ? 'bg-cyan-500/20 text-cyan-800 dark:text-cyan-200' : 'text-zinc-500')}>{x.cuenta}</span>
                </span>
                <span className="text-[11.5px] leading-snug text-zinc-600 dark:text-zinc-400">{x.que}</span>
              </button>
              {i < pasos.length - 1 && <ArrowRight className="absolute -right-2.5 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-zinc-400 lg:block" />}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// ── Lo programado ───────────────────────────────────────────────────────────

function FilaProgramada({ c, costo, onAbrir, filas }: { c: Contenido; costo?: CostoPieza; onAbrir: (c: Contenido) => void; filas?: PublicacionEnRed[] }) {
  const actualizar = useUpdateContenido()
  const sacar = async () => {
    if (!(await confirmar({ titulo: '¿No publicar esta pieza?', descripcion: 'Vuelve a Pendientes para programarla otro día; no se borra.', confirmar: 'No publicar', variante: 'warning' }))) return
    actualizar.mutate({ id: c.id, estado: c.categoria === 'linkedin' || c.categoria === 'facebook' ? 'en_revision' : 'borrador' }, {
      onSuccess: () => toast.success('Sacada de la programación. Queda en Pendientes.'),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo sacar'),
    })
  }
  const tipo = c.categoria === 'linkedin' ? 'LinkedIn' : c.categoria === 'facebook' ? 'Facebook' : FORMATO[c.instagram_formato ?? ''] ?? 'Instagram'
  const d = new Date(`${c.publicar_el!.slice(0, 10)}T12:00:00Z`)
  return (
    <li id={`pieza-${c.id}`} className="flex scroll-mt-24 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-zinc-200 px-3 py-2 dark:border-white/10">
      <span className="w-24 shrink-0 text-[12px] font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
        {DIAS[d.getUTCDay()]} {d.getUTCDate()}/{d.getUTCMonth() + 1} {(c.publicar_hora ?? '').slice(0, 5)}
      </span>
      <span className={cn('rounded-full border px-2 text-[10.5px] font-semibold',
        c.categoria === 'linkedin' ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'border-pink-500/30 bg-pink-500/10 text-pink-700 dark:text-pink-300')}>{tipo}</span>
      <button type="button" onClick={() => onAbrir(c)} className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-zinc-900 hover:underline dark:text-white">{c.titulo}</button>
      <RedesPieza c={c} filas={filas} />
      <CodigoPieza id={c.id} />
      <CostoBadge costo={costo} />
      <button type="button" onClick={sacar} disabled={actualizar.isPending} className="btn btn-ghost btn-sm border-transparent">
        {actualizar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />} No publicar
      </button>
    </li>
  )
}

// ── Las pestañas ────────────────────────────────────────────────────────────

/** El motivo de una falla en palabras: el error de Instagram o el último párrafo de las notas que cuenta qué falló
 * (la fábrica lo agrega al final de notas_internas). */
export function motivoFalla(c: Pick<Contenido, 'instagram_error' | 'notas_internas'>): string {
  if (c.instagram_error) return c.instagram_error
  const parrafos = (c.notas_internas ?? '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)
  const falla = [...parrafos].reverse().find((x) => /no pudo|no se pudo|fall[óo]|error|se cort[óo]/i.test(x))
  return falla ? falla.replace(/^La fábrica no pudo armar (el|la|los|las) [^:]+:\s*/i, '').slice(0, 220) : 'La fábrica no pudo armarla.'
}

/** El texto con que se vuelve a pedir una pieza que falló: título y guion, sin las notas técnicas de la fábrica. */
export function textoParaRehacer(c: Pick<Contenido, 'titulo' | 'cuerpo' | 'notas_internas'>): string {
  const notas = (c.notas_internas ?? '').split(/\n\s*\n/).map((x) => x.trim())
    .filter((x) => x && !/^(Mundo 3D|La fábrica no pudo|No se pudo|Auditoría|Estilo de dibujo|Costo)/i.test(x))
  return [c.titulo, ...(notas.length ? notas : [c.cuerpo ?? ''])].filter(Boolean).join('\n\n').slice(0, 4000)
}

/** Clave de un título para reconocer versiones de la misma pieza («Te despidieron sin causa: ¿qué te corresponde?» y
 * «Te despidieron sin causa: qué te corresponde» son la misma). */
export function claveTitulo(t: string): string {
  return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Agrupa las piezas con el mismo título y formato: la más nueva queda adelante y las demás son versiones anteriores. */
export function agruparVersiones<T extends { id: string; titulo: string; instagram_formato?: string | null; created_at: string }>(piezas: T[]): { pieza: T; anteriores: T[] }[] {
  const grupos = new Map<string, T[]>()
  for (const p of piezas) {
    const k = `${p.instagram_formato ?? ''}|${claveTitulo(p.titulo)}`
    grupos.set(k, [...(grupos.get(k) ?? []), p])
  }
  return [...grupos.values()].map((g) => {
    const orden = [...g].sort((a, b) => b.created_at.localeCompare(a.created_at))
    return { pieza: orden[0], anteriores: orden.slice(1) }
  })
}

function VersionesAnteriores({ anteriores, onAbrir }: { anteriores: Contenido[]; onAbrir: (c: Contenido) => void }) {
  const [abierto, setAbierto] = useState(false)
  const actualizar = useUpdateContenido()
  const archivar = async () => {
    if (!(await confirmar({ titulo: `Archivar ${anteriores.length === 1 ? 'la versión anterior' : `las ${anteriores.length} versiones anteriores`}`,
      descripcion: 'Quedan en Biblioteca › Todo lo hecho, como archivadas. No se publican.', confirmar: 'Archivar', variante: 'warning' }))) return
    for (const c of anteriores) await actualizar.mutateAsync({ id: c.id, estado: 'archivado' })
    toast.success('Versiones anteriores archivadas.')
  }
  return (
    <div className="mt-1.5 text-[11.5px] text-zinc-500">
      <button type="button" onClick={() => setAbierto((v) => !v)} className="font-semibold hover:underline">
        {anteriores.length === 1 ? '1 versión anterior' : `${anteriores.length} versiones anteriores`} {abierto ? '▴' : '▾'}
      </button>
      {' · '}
      <button type="button" onClick={archivar} disabled={actualizar.isPending} className="font-semibold text-rose-700 hover:underline dark:text-rose-300">
        {actualizar.isPending ? 'Archivando…' : 'Archivarlas'}
      </button>
      {abierto && (
        <ul className="mt-1 space-y-0.5">
          {anteriores.map((c) => (
            <li key={c.id}><button type="button" onClick={() => onAbrir(c)} className="hover:underline">
              {new Date(c.created_at).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric' })} · {codigoPieza(c.id)}
            </button></li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Pendientes › lo terminado que espera día: piezas de Instagram para programar y posts de LinkedIn para aprobar. */
export function ParaProgramar({ contenidos, onAbrir }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void }) {
  const { listas, linkedin } = useMemo(() => pasosDe(contenidos), [contenidos])
  const grupos = useMemo(() => agruparVersiones(listas), [listas])
  const { data: costos = {} } = useCostosContenidos(listas.map((c) => c.id))
  const repetidas = listas.length - grupos.length
  return (
    <>
      {listas.length > 0 && (
        <Seccion id="paso-listas" titulo={`Piezas listas para programar (${grupos.length})`}
          detalle={`Terminadas y sin día. «Programar» les pone la fecha sugerida (o el primer día libre) y salen solas.${repetidas > 0 ? ` Se muestra la versión más nueva de cada una; hay ${repetidas} anteriores debajo de sus tarjetas.` : ''}`}
          accion={grupos.length > 1 ? <ProgramarTodas listas={grupos.map((g) => g.pieza)} /> : undefined}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {grupos.map(({ pieza: c, anteriores }) => (
              <ul key={c.id} className="flex flex-col">
                <Tarjeta c={c} onAbrir={onAbrir} costo={costos[c.id]} />
                {anteriores.length > 0 && <li className="list-none"><VersionesAnteriores anteriores={anteriores} onAbrir={onAbrir} /></li>}
              </ul>
            ))}
          </div>
        </Seccion>
      )}
      {linkedin.length > 0 && (
        <Seccion id="paso-linkedin" titulo={`LinkedIn para aprobar (${linkedin.length})`} detalle="Aprobado, sale a las 9:00 de su día.">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {linkedin.map((c) => <TarjetaLinkedin key={c.id} c={c} onAbrir={onAbrir} />)}
          </ul>
        </Seccion>
      )}
    </>
  )
}

/** En marcha › lo que falló (con el motivo) y lo que se está fabricando. Solo para mirar. */
export function EnMarcha({ contenidos, onAbrir, propuestas, onRehacer }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void; propuestas?: React.ReactNode; onRehacer?: (texto: string) => void }) {
  const { armando, conError } = useMemo(() => pasosDe(contenidos), [contenidos])
  const actualizar = useUpdateContenido()
  const archivar = async (c: Contenido) => {
    try { await actualizar.mutateAsync({ id: c.id, estado: 'archivado' }); toast.success(`«${c.titulo}» archivada`) }
    catch { toast.error('No se pudo archivar') }
  }
  const { data: costos = {} } = useCostosContenidos(armando.map((c) => c.id))
  return (
    <div className="space-y-6">
      {conError.length > 0 && (
        <Seccion titulo={`Con problemas (${conError.length})`} detalle="No se pudieron armar o publicar. Tocá una para ver el detalle y reintentar.">
          <ul className="space-y-1.5">
            {conError.map((c) => (
              <li key={c.id} id={`pieza-${c.id}`} className="scroll-mt-24">
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/[0.05]">
                  <button type="button" onClick={() => onAbrir(c)} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-rose-500/[0.09]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-300" />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-zinc-900 dark:text-white">{c.titulo} <CodigoPieza id={c.id} /></span>
                      <span className="line-clamp-2 text-[11.5px] text-rose-700 dark:text-rose-300">
                        {motivoFalla(c)}
                      </span>
                    </span>
                  </button>
                  <div className="flex flex-wrap gap-2 px-3 pb-2 pl-9">
                    {onRehacer && (
                      <button type="button" onClick={() => onRehacer(textoParaRehacer(c))}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-[11.5px] font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-white/15 dark:text-zinc-100 dark:hover:bg-white/10">
                        <Undo2 className="h-3 w-3" /> Hacer de nuevo
                      </button>
                    )}
                    <button type="button" disabled={actualizar.isPending} onClick={() => archivar(c)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/10">
                      <Archive className="h-3 w-3" /> Archivar
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      <Seccion id="paso-armando" titulo={`Fabricándose (${armando.length})`}
        detalle="Tarda de 5 a 20 minutos y no hay que hacer nada. Las ideas aprobadas quedan programadas solas; lo hecho a mano vuelve a Pendientes para ponerle día.">
        {armando.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {armando.map((c) => (
              <li key={c.id} id={`pieza-${c.id}`} className="inline-flex scroll-mt-24 items-center gap-1.5 rounded-full border border-zinc-200 px-3 py-1 text-[12px] text-zinc-600 dark:border-white/10 dark:text-zinc-300">
                <Loader2 className="h-3 w-3 animate-spin" /> {c.titulo} <CodigoPieza id={c.id} />
                {costos[c.id] && <span className="text-[10.5px] tabular-nums text-zinc-500">· {usd(costos[c.id].total)} hasta ahora</span>}
              </li>
            ))}
          </ul>
        ) : <p className="text-[12px] text-zinc-500">Nada fabricándose ahora.</p>}
      </Seccion>

      {propuestas && (
        <Seccion titulo="Ideas aprobadas" detalle="Esperan su turno en la fábrica (van de a dos) o se están armando. Si una falló, se puede reintentar.">
          {propuestas}
        </Seccion>
      )}
    </div>
  )
}

/** Calendario › Próximos días: la semana de un vistazo y lo programado, con «No publicar». */
export function ProximosDias({ contenidos, onAbrir }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void }) {
  const { programados } = useMemo(() => pasosDe(contenidos), [contenidos])
  const { data: costos = {} } = useCostosContenidos(programados.map((c) => c.id))
  const { data: redes = {} } = useRedesDePiezas(programados.map((c) => c.id))
  const gasto = programados.reduce((t, c) => t + (costos[c.id]?.total ?? 0), 0)
  return (
    <div className="space-y-4">
      <SemanaVistazo contenidos={contenidos} />
      <Seccion id="paso-programado" titulo={`Programado (${programados.length})`}
        detalle={`Sale solo en su día y hora.${gasto > 0 ? ` Costo de lo programado: ${usd(gasto)}.` : ''}`}>
        {programados.length > 0 ? (
          <ul className="space-y-1.5">
            {programados.map((c) => <FilaProgramada key={c.id} c={c} costo={costos[c.id]} onAbrir={onAbrir} filas={redes[c.id]} />)}
          </ul>
        ) : <p className="text-[12px] text-zinc-500">No hay nada programado desde hoy.</p>}
      </Seccion>
    </div>
  )
}

/** Lo que sale hoy y mañana y lo publicado hoy, con sus cuadritos por red (informe de flujos, 10/12/2026). */
export function piezasDeHoy(contenidos: Contenido[], hoy = hoyAR()) {
  const manana = sumarDia(hoy)
  const delDia = (c: Contenido, d: string) => (c.publicar_el ?? '').slice(0, 10) === d
  const orden = (a: Contenido, b: Contenido) => (a.publicar_hora ?? '10:00').localeCompare(b.publicar_hora ?? '10:00')
  const { programados, conError } = pasosDe(contenidos)
  const publicadasHoy = contenidos.filter((c) => c.categoria !== 'linkedin' && (c.publicado_at ?? '').slice(0, 10) === hoy)
  return {
    hoy: [...publicadasHoy, ...programados.filter((c) => delDia(c, hoy))].sort(orden),
    manana: programados.filter((c) => delDia(c, manana)).sort(orden),
    conError,
  }
}

function FilaHoy({ c, filas, onAbrir }: { c: Contenido; filas?: PublicacionEnRed[]; onAbrir: (c: Contenido) => void }) {
  const tipo = c.categoria === 'linkedin' ? 'LinkedIn' : c.categoria === 'facebook' ? 'Facebook' : FORMATO[c.instagram_formato ?? ''] ?? 'Publicación'
  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-1.5">
      <span className="w-11 shrink-0 text-[12px] font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">{(c.publicar_hora ?? '10:00').slice(0, 5)}</span>
      <button type="button" onClick={() => onAbrir(c)} className="min-w-0 flex-1 truncate text-left text-[13px] font-medium text-zinc-900 hover:underline dark:text-white">
        {c.titulo} <span className="font-normal text-zinc-500">· {tipo}</span>
      </button>
      <RedesPieza c={c} filas={filas} />
    </li>
  )
}

/** Arriba de Pendientes: qué sale hoy y mañana en cada red y qué necesita algo. */
export function HoyYManana({ contenidos, onAbrir, onVerProblemas }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void; onVerProblemas: () => void }) {
  const { hoy, manana, conError } = useMemo(() => piezasDeHoy(contenidos), [contenidos])
  const { data: redes = {} } = useRedesDePiezas([...hoy, ...manana].map((c) => c.id))
  const bloque = (titulo: string, lista: Contenido[], vacio: string) => (
    <div className="min-w-0">
      <h3 className="text-[12.5px] font-semibold text-zinc-500">{titulo}</h3>
      {lista.length ? (
        <ul className="divide-y divide-zinc-100 dark:divide-white/5">{lista.map((c) => <FilaHoy key={c.id} c={c} filas={redes[c.id]} onAbrir={onAbrir} />)}</ul>
      ) : <p className="py-1.5 text-[12.5px] text-amber-700 dark:text-amber-300">{vacio}</p>}
    </div>
  )
  return (
    <section className="app-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-zinc-900 dark:text-white">Hoy y mañana en las redes</h2>
        <LeyendaRedes />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {bloque('Hoy', hoy, 'Hoy no sale nada.')}
        {bloque('Mañana', manana, 'Mañana no hay nada programado.')}
      </div>
      {conError.length > 0 && (
        <button type="button" onClick={onVerProblemas}
          className="flex w-full items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-left text-[12.5px] text-rose-700 dark:text-rose-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1">{conError.length === 1 ? '1 pieza necesita algo' : `${conError.length} piezas necesitan algo`}: {conError.slice(0, 2).map((c) => `«${c.titulo}»`).join(', ')}{conError.length > 2 ? '…' : ''}</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </button>
      )}
    </section>
  )
}
