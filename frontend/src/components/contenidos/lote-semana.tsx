import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Box, Check, ChevronDown, Clapperboard, Images, Linkedin, Loader2, PenSquare, Smartphone, Sparkles, X } from 'lucide-react'
import type { Contenido } from '@/hooks/use-contenidos'
import { usePropuestasContenido, type PropuestaContenido } from '@/hooks/use-propuestas'
import { createClient } from '@/lib/supabase/client'
import { confirmar } from '@/lib/confirmar'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'
import { TarjetaPropuesta } from '@/components/contenidos/propuestas'
import { agruparVersiones, aprobarLinkedin, hoyAR, pasosDe, planDeHuecos, programarPlan, sumarDia } from '@/components/contenidos/para-revisar'

// ─────────────────────────────────────────────────────────────────────────────
// La semana con un solo OK (10/12/2026, informe de flujos, maqueta 3; Marco: «que se valide menos y se publique más»).
// Muestra los próximos siete días como una tira: cada día con su pieza del feed (color del servicio), sus historias
// y su LinkedIn. Un botón aprueba todo junto: las ideas van a la fábrica, LinkedIn a su día y lo terminado sin día
// a su hueco. Lo que tiene una cita para revisar queda afuera y se ve en ámbar. Tocar una tarjeta abre su detalle.
// ─────────────────────────────────────────────────────────────────────────────

export type Servicio = 'laboral' | 'civil' | 'previsional' | 'familia' | 'penal' | 'estudio'

export const SERVICIOS: Record<Servicio, { nombre: string; barra: string; texto: string }> = {
  laboral: { nombre: 'Laboral', barra: 'bg-sky-500', texto: 'text-sky-700 dark:text-sky-300' },
  civil: { nombre: 'Civil', barra: 'bg-indigo-500', texto: 'text-indigo-700 dark:text-indigo-300' },
  previsional: { nombre: 'Previsional', barra: 'bg-teal-500', texto: 'text-teal-700 dark:text-teal-300' },
  familia: { nombre: 'Familia', barra: 'bg-violet-500', texto: 'text-violet-700 dark:text-violet-300' },
  penal: { nombre: 'Penal', barra: 'bg-slate-500', texto: 'text-slate-700 dark:text-slate-300' },
  estudio: { nombre: 'El estudio', barra: 'bg-cyan-500', texto: 'text-cyan-700 dark:text-cyan-300' },
}

const PALABRAS: [Servicio, RegExp][] = [
  ['previsional', /previsional|jubil|pensi[oó]n|anses|aportes|reajuste/i],
  ['laboral', /laboral|despid|indemniz|trabaj|empleador|\bart\b|sueldo|registr|aguinaldo|vacaciones/i],
  ['familia', /familia|alimentari|divorci|hij[oa]s|r[ée]gimen de comunicaci|tenencia|cuidado personal/i],
  ['penal', /penal|fiscal|denuncia|citaci[oó]n|delito|imputad/i],
  ['civil', /civil|choque|tr[áa]nsito|alquiler|inquilin|herencia|sucesi|consumidor|contrato|da[ñn]o|heladera|garant[ií]a/i],
  ['estudio', /consulta|el estudio|nosotros|c[oó]mo trabajamos/i],
]

/** De qué servicio del estudio habla una pieza: primero la fuente («Consultas: previsional»), después el texto. */
export function servicioDe(p: { fuente?: string | null; titulo?: string | null; material?: string | null }): Servicio {
  for (const texto of [p.fuente ?? '', p.titulo ?? '', (p.material ?? '').slice(0, 600)]) {
    const hit = PALABRAS.find(([, re]) => re.test(texto))
    if (hit) return hit[0]
  }
  return 'estudio'
}

const DIA_CORTO = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const diaDe = (f: string) => new Date(`${f}T12:00:00Z`).getUTCDay()

/** Cómo se llama cada formato en la tira, con su ícono. */
function formatoDe(p: { formato: string; serie?: string | null; mundo?: string | null }): { nombre: string; Icono: typeof Box } {
  if (p.serie === 'martin') return { nombre: 'Martín 3D', Icono: Box }
  if (p.mundo === 'eslegal') return { nombre: '¿Es legal?', Icono: Clapperboard }
  if (p.mundo === 'archivo') return { nombre: 'Archivo', Icono: Clapperboard }
  if (p.formato === 'carrusel') return { nombre: 'Carrusel', Icono: Images }
  if (p.formato === 'historia') return { nombre: 'Historia', Icono: Smartphone }
  if (p.formato === 'publicacion') return { nombre: 'Publicación', Icono: PenSquare }
  return { nombre: 'Reel', Icono: Clapperboard }
}

/** Los días que muestra la tira: desde mañana, siete días, o hasta el último día con algo propuesto. */
export function diasDeLaSemana(fechas: (string | null)[], hoy = hoyAR()): string[] {
  const desde = sumarDia(hoy)
  const ultimo = fechas.filter((f): f is string => !!f && f >= desde).sort().pop()
  const n = Math.min(14, Math.max(7, ultimo ? Math.round((Date.parse(ultimo) - Date.parse(desde)) / 86_400_000) + 1 : 7))
  return Array.from({ length: n }, (_, i) => sumarDia(desde, i))
}

/** Pantalla ancha (la tira en siete columnas): el detalle va abajo de la tira; en el celular, abajo del día. */
function useAncho(): boolean {
  const consulta = '(min-width: 1024px)'
  const [ancho, setAncho] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches)
  useEffect(() => {
    const m = window.matchMedia(consulta)
    const cambio = () => setAncho(m.matches)
    m.addEventListener('change', cambio)
    return () => m.removeEventListener('change', cambio)
  }, [])
  return ancho
}

export function LoteSemana({ contenidos }: { contenidos: Contenido[] }) {
  const ancho = useAncho()
  const qc = useQueryClient()
  const { data: propuestas = [] } = usePropuestasContenido()
  const [abierta, setAbierta] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState<string | null>(null)

  const esperando = propuestas.filter((p) => p.estado === 'propuesta')
  const conAviso = esperando.filter((p) => !!p.aviso_juridico)
  const limpias = esperando.filter((p) => !p.aviso_juridico)
  const { listas, linkedin } = useMemo(() => pasosDe(contenidos), [contenidos])
  const listasUnicas = useMemo(() => agruparVersiones(listas).map((g) => g.pieza), [listas])
  const programados = contenidos.filter((c) => c.estado === 'aprobado' && c.publicar_el && c.categoria === 'instagram')

  const dias = diasDeLaSemana([...esperando.map((p) => p.publicar_el), ...linkedin.map((c) => c.publicar_el)])
  const feed = limpias.filter((p) => p.formato !== 'historia').length + conAviso.filter((p) => p.formato !== 'historia').length
  const historias = esperando.length - feed
  const total = limpias.length + linkedin.length + listasUnicas.length

  if (!esperando.length && !linkedin.length && !listasUnicas.length) return null

  const aprobarSemana = async () => {
    const partes = [
      limpias.length ? `${limpias.length} ${limpias.length === 1 ? 'idea va' : 'ideas van'} a la fábrica y salen solas en su día` : '',
      linkedin.length ? `${linkedin.length} de LinkedIn ${linkedin.length === 1 ? 'sale' : 'salen'} a las 9:00 de su día` : '',
      listasUnicas.length ? `${listasUnicas.length} ${listasUnicas.length === 1 ? 'pieza lista va' : 'piezas listas van'} al primer hueco libre` : '',
      conAviso.length ? `${conAviso.length} con una cita para revisar ${conAviso.length === 1 ? 'queda' : 'quedan'} esperando` : '',
    ].filter(Boolean)
    if (!(await confirmar({
      titulo: `¿Aprobar la semana (${total})?`,
      descripcion: `${partes.join('. ')}. Podés frenar cualquiera con «No publicar» hasta el día anterior a las 18:00.`,
      confirmar: 'Aprobar la semana',
    }))) return
    let ok = 0
    let fallas = 0
    try {
      setTrabajando('Ideas a la fábrica…')
      const { data: u } = await createClient().auth.getUser()
      const ahora = new Date().toISOString()
      for (const p of limpias) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (createClient().from as any)('contenido_propuestas')
          .update({ estado: 'en_cola', decidido_por: u.user?.id ?? null, decidido_at: ahora, updated_at: ahora, error: null })
          .eq('id', p.id).eq('estado', 'propuesta')
        if (error) fallas++; else ok++
      }
      setTrabajando('LinkedIn…')
      for (const c of linkedin) {
        try { await aprobarLinkedin(c.id); ok++ } catch { fallas++ }
      }
      if (listasUnicas.length) {
        setTrabajando('Piezas listas a sus huecos…')
        const plan = await planDeHuecos(listasUnicas)
        const n = await programarPlan(plan)
        ok += n
        fallas += plan.length - n
      }
      if (fallas) toast.error(`Aprobadas ${ok}; ${fallas} no se pudieron. Probá de nuevo con esas.`)
      else toast.success(`Semana aprobada: ${ok}. Se fabrica y sale sola; te aviso por Telegram si algo falla.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo aprobar la semana')
    } finally {
      setTrabajando(null)
      qc.invalidateQueries({ queryKey: ['contenido-propuestas'] })
      qc.invalidateQueries({ queryKey: ['contenidos'] })
    }
  }

  const propAbierta = esperando.find((p) => p.id === abierta) ?? null
  const detalle = propAbierta ? (
        <div className="rounded-xl border border-cyan-500/40 p-2">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-200">Detalle</span>
            <button type="button" onClick={() => setAbierta(null)} aria-label="Cerrar el detalle" className="rounded-lg p-1 hover:bg-zinc-100 dark:hover:bg-white/10">
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul><TarjetaPropuesta key={propAbierta.id} p={propAbierta} sabado onDecidida={() => setAbierta(null)} /></ul>
        </div>
  ) : null

  return (
    <section aria-labelledby="lote-semana-titulo" className="app-card space-y-4 p-4">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="lote-semana-titulo" className="flex items-center gap-2 text-base font-bold text-zinc-900 dark:text-white">
            <Sparkles className="h-5 w-5 text-[var(--brand-accent)]" aria-hidden /> La semana que viene
          </h2>
          <p className="mt-0.5 text-[13px] text-zinc-600 dark:text-zinc-400">
            Un solo OK para todo. Tocá una tarjeta para cambiarla o sacarla; lo demás se fabrica y sale solo.
          </p>
          <ol className="mt-2 flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-zinc-600 dark:text-zinc-300" aria-label="Cómo sigue">
            {['Tu OK', 'Se fabrica', 'Sale sola en su día', 'Podés frenarla hasta las 18:00 del día anterior'].map((t, i) => (
              <li key={t} className="flex items-center gap-1.5">
                {i > 0 && <span aria-hidden className="text-zinc-400">→</span>}
                <span className="rounded-full border border-zinc-200 px-2 py-0.5 dark:border-white/10">{t}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-col items-end gap-1">
          <button type="button" onClick={aprobarSemana} disabled={!!trabajando || total === 0}
            className="btn btn-primary min-h-11 px-4 text-sm font-bold">
            {trabajando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
            {trabajando ?? `Aprobar la semana (${total})`}
          </button>
          <span className="text-[11.5px] text-zinc-500">
            {[feed && `${feed} del feed`, historias && `${historias} historias`, linkedin.length && `${linkedin.length} LinkedIn`,
              listasUnicas.length && `${listasUnicas.length} listas sin día`].filter(Boolean).join(' · ')}
          </span>
        </div>
      </header>

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px]" aria-label="Colores por servicio">
        {(Object.keys(SERVICIOS) as Servicio[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
            <span aria-hidden className={cn('h-2.5 w-2.5 rounded-full', SERVICIOS[s].barra)} /> {SERVICIOS[s].nombre}
          </span>
        ))}
      </div>

      {conAviso.length > 0 && (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12.5px] text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {conAviso.length === 1 ? 'Una idea tiene' : `${conAviso.length} ideas tienen`} una cita para revisar: no entra en el OK de la semana. Tocala para verla.
        </p>
      )}

      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-7" aria-label="Días de la semana">
        {dias.map((dia) => {
          const delDia = esperando.filter((p) => p.publicar_el === dia)
          const feedDia = delDia.filter((p) => p.formato !== 'historia')
          const histDia = delDia.filter((p) => p.formato === 'historia')
          const liDia = linkedin.filter((c) => c.publicar_el === dia)
          const yaDia = programados.filter((c) => c.publicar_el === dia)
          const domingo = diaDe(dia) === 0
          const vacio = !delDia.length && !liDia.length && !yaDia.length
          return (
            <li key={dia} className={cn('flex flex-col gap-1.5 rounded-xl border p-2 lg:min-h-28', vacio && 'py-1.5',
              vacio ? 'border-dashed border-zinc-300 dark:border-white/15' : 'border-zinc-200 dark:border-white/10')}>
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] font-bold text-zinc-900 dark:text-white">{DIA_CORTO[diaDe(dia)]} {Number(dia.slice(8))}</span>
                {vacio && <span className="text-[11px] text-zinc-500">{domingo ? 'sin feed' : 'libre'}</span>}
              </div>
              {feedDia.map((p) => <TarjetaDia key={p.id} p={p} activa={abierta === p.id} onToggle={() => setAbierta(abierta === p.id ? null : p.id)} />)}
              {yaDia.filter((c) => c.instagram_formato !== 'historia').map((c) => (
                <span key={c.id} className="truncate rounded-lg bg-zinc-100 px-2 py-1 text-[11.5px] text-zinc-600 dark:bg-white/5 dark:text-zinc-400" title={c.titulo}>
                  Ya programado: {c.titulo}
                </span>
              ))}
              {histDia.length > 0 && (
                <div className="flex flex-wrap gap-1" aria-label="Historias">
                  {histDia.map((p) => (
                    <button key={p.id} type="button" onClick={() => setAbierta(abierta === p.id ? null : p.id)} aria-expanded={abierta === p.id}
                      title={p.titulo}
                      className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-cyan-500',
                        p.aviso_juridico ? 'border-amber-500/60 text-amber-800 dark:text-amber-200' : 'border-zinc-300 text-zinc-700 dark:border-white/15 dark:text-zinc-300')}>
                      <Smartphone className="h-3 w-3" aria-hidden /> Historia {(p.publicar_hora ?? '').slice(0, 5)}
                    </button>
                  ))}
                </div>
              )}
              {liDia.map((c) => (
                <span key={c.id} className="flex items-center gap-1 truncate text-[11.5px] text-zinc-600 dark:text-zinc-400" title={c.titulo}>
                  <Linkedin className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{c.titulo}</span>
                </span>
              ))}
              {!ancho && propAbierta?.publicar_el === dia && detalle}
            </li>
          )
        })}
      </ol>

      {listasUnicas.length > 0 && (
        <div className="rounded-xl bg-zinc-50 px-3 py-2 dark:bg-white/[0.03]">
          <p className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-200">
            Listas, sin día ({listasUnicas.length}): con el OK van al primer hueco libre
          </p>
          <p className="mt-0.5 line-clamp-2 text-[12px] text-zinc-600 dark:text-zinc-400">{listasUnicas.map((c) => c.titulo).join(' · ')}</p>
        </div>
      )}

      {(ancho || !dias.includes(propAbierta?.publicar_el ?? '')) && detalle}
    </section>
  )
}

function TarjetaDia({ p, activa, onToggle }: { p: PropuestaContenido; activa: boolean; onToggle: () => void }) {
  const s = SERVICIOS[servicioDe(p)]
  const f = formatoDe(p)
  return (
    <button type="button" onClick={onToggle} aria-expanded={activa}
      className={cn('flex w-full overflow-hidden rounded-lg border text-left transition focus-visible:outline-2 focus-visible:outline-cyan-500',
        activa ? 'border-cyan-500 bg-cyan-500/[0.06]' : p.aviso_juridico ? 'border-amber-500/60' : 'border-zinc-200 hover:border-zinc-400 dark:border-white/10 dark:hover:border-white/30')}>
      <span aria-hidden className={cn('w-1.5 shrink-0', s.barra)} />
      <span className="min-w-0 flex-1 px-2 py-1.5">
        <span className={cn('block text-[10.5px] font-bold uppercase tracking-wide', s.texto)}>{s.nombre}</span>
        <span className="line-clamp-3 text-[12.5px] font-semibold leading-snug text-zinc-900 dark:text-white">{p.titulo}</span>
        <span className="mt-0.5 flex items-center gap-1 text-[11px] text-zinc-500">
          <f.Icono className="h-3 w-3" aria-hidden /> {f.nombre}
          {p.aviso_juridico && <span className="ml-1 font-semibold text-amber-700 dark:text-amber-300">· cita a revisar</span>}
        </span>
      </span>
      <ChevronDown aria-hidden className={cn('m-1.5 h-3.5 w-3.5 shrink-0 text-zinc-400 transition', activa && 'rotate-180')} />
    </button>
  )
}

// ── Mapa de servicios (etapa 3 del informe) ─────────────────────────────────
/** La parte del mes que le toca a cada servicio (estrategia del 10/12/2026: más clientes en lo que más consulta trae). */
export const PESO_SERVICIO: Record<Servicio, number> = { laboral: 30, civil: 30, previsional: 20, familia: 15, penal: 0, estudio: 5 }

/** Cuántas piezas del feed hubo de cada servicio entre `desde` y `hasta` (publicadas o programadas). */
export function repartoPorServicio(
  piezas: { titulo: string; cuerpo?: string | null; publicar_el?: string | null; publicado_at?: string | null; estado?: string; instagram_formato?: string | null; categoria?: string }[],
  desde: string, hasta: string,
): Record<Servicio, number> {
  const r: Record<Servicio, number> = { laboral: 0, civil: 0, previsional: 0, familia: 0, penal: 0, estudio: 0 }
  for (const c of piezas) {
    if (c.categoria !== 'instagram' || c.instagram_formato === 'historia') continue
    if (c.estado !== 'publicado' && c.estado !== 'aprobado') continue
    const dia = c.publicar_el ?? c.publicado_at?.slice(0, 10) ?? null
    if (!dia || dia < desde || dia > hasta) continue
    r[servicioDe({ titulo: c.titulo, material: c.cuerpo })]++
  }
  return r
}

/** El área de una consulta (`tipo_asunto`, `areas_derecho`) o de una causa (`fuero`) como servicio del estudio. */
export function servicioDeArea(area: string | null | undefined): Servicio | null {
  const a = (area ?? '').toLowerCase()
  if (a.startsWith('laboral')) return 'laboral'
  if (a === 'civil' || a === 'documentos_locaciones' || a === 'mediacion') return 'civil'
  if (a === 'previsional' || a === 'administrativo') return 'previsional'
  if (a === 'familia') return 'familia'
  if (a === 'penal') return 'penal'
  return null
}

const ORIGEN_REDES = ['instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'redes']
const CAUSAS_ACTIVAS = ['PARA_INICIAR', 'INICIADO', 'APELACION', 'SENTENCIA']

export interface Cruce { consultas: number; deRedes: number; causas: number }

/** Cuenta consultas de los últimos 90 días (y cuántas vinieron por redes) y causas activas por servicio. */
export function cruceDeServicios(
  consultas: { tipo_asunto: string | null; areas_derecho: string[] | null; origen: string | null }[],
  causas: { fuero: string | null; estado_interno: string | null }[],
): Record<Servicio, Cruce> {
  const r = Object.fromEntries((Object.keys(SERVICIOS) as Servicio[]).map((s) => [s, { consultas: 0, deRedes: 0, causas: 0 }])) as Record<Servicio, Cruce>
  for (const c of consultas) {
    const s = servicioDeArea(c.tipo_asunto) ?? servicioDeArea(c.areas_derecho?.[0])
    if (!s) continue
    r[s].consultas++
    if (ORIGEN_REDES.includes((c.origen ?? '').toLowerCase())) r[s].deRedes++
  }
  for (const e of causas) {
    const s = servicioDeArea(e.fuero)
    if (s && CAUSAS_ACTIVAS.includes(e.estado_interno ?? '')) r[s].causas++
  }
  return r
}

function useCruceServicios() {
  return useQuery({
    queryKey: ['contenidos-cruce-servicios'],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const db = createClient()
      const desde = new Date(Date.now() - 90 * 86_400_000).toISOString()
      const [c, e] = await Promise.all([
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (db.from as any)('consultas').select('tipo_asunto, areas_derecho, origen').gte('created_at', desde).limit(2000),
        db.from('expedientes').select('fuero, estado_interno').is('deleted_at', null).limit(5000),
      ])
      return cruceDeServicios(
        (c.data ?? []) as unknown as { tipo_asunto: string | null; areas_derecho: string[] | null; origen: string | null }[],
        (e.data ?? []) as unknown as { fuero: string | null; estado_interno: string | null }[],
      )
    },
  })
}

export function MapaServicios({ contenidos }: { contenidos: Contenido[] }) {
  const hoy = hoyAR()
  const desde = sumarDia(hoy, -30)
  const hasta = sumarDia(hoy, 14)
  const r = repartoPorServicio(contenidos, desde, hasta)
  const total = Object.values(r).reduce((a, b) => a + b, 0)
  const servicios = (Object.keys(SERVICIOS) as Servicio[]).filter((s) => PESO_SERVICIO[s] > 0 || r[s] > 0)
  const cruce = useCruceServicios().data
  return (
    <section aria-labelledby="mapa-servicios" className="app-card p-4">
      <h2 id="mapa-servicios" className="text-sm font-bold text-zinc-900 dark:text-white">Qué servicios se están mostrando</h2>
      <p className="mt-0.5 text-[12px] text-zinc-600 dark:text-zinc-400">
        Feed publicado y programado del último mes y las próximas dos semanas ({total} piezas). La raya marca la parte que le toca a cada servicio.
        {cruce ? ' Abajo de cada barra: las consultas de los últimos 90 días y las causas en trámite de esa área.' : ''}
      </p>
      <ul className="mt-3 space-y-2.5">
        {servicios.map((s) => {
          const pct = total ? Math.round((r[s] / total) * 100) : 0
          const meta = PESO_SERVICIO[s]
          const falta = meta - pct >= 10
          return (
            <li key={s}>
              <div className="flex items-baseline justify-between text-[12.5px]">
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">{SERVICIOS[s].nombre}</span>
                <span className={cn('tabular-nums', falta ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-zinc-500')}>
                  {r[s]} · {pct} %{meta ? ` de ${meta} %` : ''}{falta ? ' · falta' : ''}
                </span>
              </div>
              <div className="relative mt-1 h-2.5 rounded-full bg-zinc-200 dark:bg-white/10" role="img"
                aria-label={`${SERVICIOS[s].nombre}: ${pct} por ciento, objetivo ${meta} por ciento`}>
                <div className={cn('h-full rounded-full', SERVICIOS[s].barra)} style={{ width: `${Math.min(100, pct)}%` }} />
                {meta > 0 && <span aria-hidden className="absolute -top-0.5 h-3.5 w-0.5 bg-zinc-900 dark:bg-white" style={{ left: `${meta}%` }} />}
              </div>
              {cruce && s !== 'estudio' && (
                <p className="mt-1 text-[11.5px] tabular-nums text-zinc-500">
                  {cruce[s].consultas} {cruce[s].consultas === 1 ? 'consulta' : 'consultas'}
                  {cruce[s].deRedes > 0 ? ` (${cruce[s].deRedes} por redes)` : ''} · {cruce[s].causas} {cruce[s].causas === 1 ? 'causa' : 'causas'} en trámite
                  {cruce[s].consultas >= 5 && pct < meta ? ' · la gente pregunta por esto: conviene mostrarlo más' : ''}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
