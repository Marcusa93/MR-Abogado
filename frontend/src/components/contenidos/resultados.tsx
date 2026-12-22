import { useMemo, useState } from 'react'
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import {
  ArrowUpRight, Eye, Facebook, Heart, Info, Instagram, Linkedin, Loader2, MessageCircle, Music2, Trophy, Users, Youtube,
} from 'lucide-react'
import { useEmbudoConsultas, useRedesEstado, useResultados, useSeguidores, type RedSocial, type Resultado } from '@/hooks/use-redes'
import { ORIGEN_LABEL, type ConsultaOrigen } from '@/hooks/use-consultas'
import { connectInstagram, connectLinkedIn } from '@/hooks/use-social'
import { useAuth } from '@/hooks/use-auth'
import { urlBanco } from '@/hooks/use-banco'
import { ImagenFirmada } from '@/components/contenidos/reels'
import { EstadoSistema } from '@/components/contenidos/estado-sistema'
import { AnunciosPanel } from '@/components/contenidos/anuncios'
import { SellaTuPrueba } from '@/components/contenidos/sella-tu-prueba'
import { QueFunciona } from '@/components/contenidos/que-funciona'
import { OpinionesEstudio } from '@/components/contenidos/opiniones-estudio'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/utils/date-helpers'

// ─────────────────────────────────────────────────────────────────────────────
// Pestaña «Resultados» de Contenidos: qué redes están conectadas y cómo les va a las publicaciones. Los números los
// junta el control diario de redes a las 7:00 y a las 20:00 (cron redes-metricas → redes_resultados): incluye lo que
// se sube desde el celular, no solo lo que sale de MR System.
// ─────────────────────────────────────────────────────────────────────────────

const RANGOS = [7, 30, 60] as const
const TIPO: Record<string, string> = {
  reel: 'Reels', publicacion: 'Publicaciones', carrusel: 'Carruseles', historia: 'Historias', video: 'Videos',
}
const TIPO_UNO: Record<string, string> = {
  reel: 'Reel', publicacion: 'Publicación', carrusel: 'Carrusel', historia: 'Historia', video: 'Video',
}
const RED: Record<RedSocial, { nombre: string; icono: React.ComponentType<{ className?: string }>; color: string }> = {
  instagram: { nombre: 'Instagram', icono: Instagram, color: '#e1306c' },
  facebook: { nombre: 'Facebook', icono: Facebook, color: '#1877f2' },
  linkedin: { nombre: 'LinkedIn', icono: Linkedin, color: '#0a66c2' },
  tiktok: { nombre: 'TikTok', icono: Music2, color: '#111827' },
  youtube: { nombre: 'YouTube', icono: Youtube, color: '#ff0000' },
}

const fmt = (n: number | null | undefined) => (n == null ? '—' : new Intl.NumberFormat('es-AR').format(Math.round(n)))
const suma = (xs: Resultado[], k: keyof Resultado) => xs.reduce((a, x) => a + (typeof x[k] === 'number' ? (x[k] as number) : 0), 0)
const hayDato = (xs: Resultado[], k: keyof Resultado) => xs.some((x) => typeof x[k] === 'number')
const puntaje = (x: Resultado) => x.interacciones ?? ((x.me_gusta ?? 0) + (x.comentarios ?? 0))

function estiloDe(notas: string | null): string | null {
  const m = notas?.match(/Estilo de dibujo: ([^(\n]+)\(/)
  return m ? m[1].trim() : null
}

function Conexiones() {
  const { data: redes = {}, isLoading } = useRedesEstado()
  const { profile } = useAuth()
  const esDirector = profile?.rol === 'DIRECTOR'
  const conectarMeta = () => connectInstagram().catch((e) => toast.error(e instanceof Error ? e.message : 'No se pudo conectar'))
  const conectarLinkedIn = () => connectLinkedIn().catch((e) => toast.error(e instanceof Error ? e.message : 'No se pudo conectar LinkedIn'))

  const fila = (red: RedSocial, accion?: React.ReactNode, nota?: string) => {
    const r = redes[red]
    const { nombre, icono: Icono, color } = RED[red]
    const ok = !!r && !r.vencida
    return (
      <li key={red} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-white/10 dark:bg-white/[0.02]">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: color }}>
          <Icono className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-bold text-zinc-900 dark:text-white">{nombre}</span>
          <span className={cn('block truncate text-[11px]', ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-zinc-500')}>
            {nota ?? (ok ? (r?.account_name ? `${red === 'instagram' ? '@' : ''}${r.account_name}` : 'Conectada') : r?.vencida ? 'La conexión venció' : 'Sin conectar')}
          </span>
        </span>
        {accion}
      </li>
    )
  }

  if (isLoading) return <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando redes…</p>
  const fbOk = !!redes.facebook && !redes.facebook.vencida
  const liOk = !!redes.linkedin && !redes.linkedin.vencida
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
      {/* Reconectar también conectada: así se suman permisos nuevos de Meta (métricas) sin desconectar antes. */}
      {fila('instagram', esDirector
        ? <button type="button" onClick={conectarMeta} className="btn btn-ghost btn-sm shrink-0">{redes.instagram && !redes.instagram.vencida ? 'Reconectar' : 'Conectar'}</button>
        : undefined)}
      {fila('facebook', !fbOk && esDirector
        ? <button type="button" onClick={conectarMeta} className="btn btn-secondary btn-sm shrink-0">Conectar</button>
        : undefined)}
      {fila('linkedin', !liOk
        ? <button type="button" onClick={conectarLinkedIn} className="btn btn-secondary btn-sm shrink-0">{redes.linkedin ? 'Reconectar' : 'Conectar'}</button>
        : undefined)}
      {fila('tiktok', undefined, redes.tiktok ? undefined : 'A mano: el video llega por Telegram')}
      {fila('youtube', undefined, redes.youtube ? undefined : 'Falta conectar Upload-Post')}
    </ul>
  )
}

function Tarjeta({ icono: Icono, titulo, valor, detalle }: {
  icono: React.ComponentType<{ className?: string }>; titulo: string; valor: string; detalle?: string
}) {
  return (
    <div className="app-card p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
        <Icono className="h-3.5 w-3.5" /> {titulo}
      </p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-zinc-900 dark:text-white">{valor}</p>
      {detalle && <p className="text-[11px] text-zinc-500">{detalle}</p>}
    </div>
  )
}

function Comparacion({ titulo, grupos, conVistas }: { titulo: string; grupos: [string, Resultado[]][]; conVistas: boolean }) {
  if (grupos.length < 2) return null
  const filas = grupos
    .map(([nombre, xs]) => ({ nombre, n: xs.length, inter: suma(xs, 'interacciones') / xs.length || xs.reduce((a, x) => a + puntaje(x), 0) / xs.length, vistas: hayDato(xs, 'vistas') ? suma(xs, 'vistas') / xs.length : null }))
    .sort((a, b) => b.inter - a.inter)
  const max = Math.max(...filas.map((f) => f.inter), 1)
  return (
    <div className="app-card p-4">
      <h3 className="mb-3 text-sm font-bold text-zinc-900 dark:text-white">{titulo}</h3>
      <ul className="space-y-2">
        {filas.map((f, i) => (
          <li key={f.nombre} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                {i === 0 && <Trophy className="mr-1 inline h-3.5 w-3.5 text-amber-500" />}{f.nombre}
                <span className="ml-1 font-normal text-zinc-500">({f.n})</span>
              </span>
              <span className="tabular-nums text-zinc-600 dark:text-zinc-400">
                {fmt(f.inter)} interacciones{conVistas && f.vistas != null ? ` · ${fmt(f.vistas)} vistas` : ''} por publicación
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.06]">
              <div className="h-full rounded-full bg-cyan-500" style={{ width: `${(f.inter / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function agrupar(xs: Resultado[], clave: (x: Resultado) => string | null): [string, Resultado[]][] {
  const m = new Map<string, Resultado[]>()
  for (const x of xs) {
    const k = clave(x)
    if (!k) continue
    m.set(k, [...(m.get(k) ?? []), x])
  }
  return [...m.entries()]
}

/**
 * De la consulta al cobro, según cómo nos conocieron (consultas.origen): consultas, con turno, clientes y cuántas
 * pagaron. Es lo que dice si el contenido trae trabajo y no solo seguidores. La web completa el origen sola (utm y
 * referrer) y en las que se cargan a mano lo elige el equipo.
 */
function EmbudoPorOrigen({ dias }: { dias: number }) {
  const { data = [], isLoading } = useEmbudoConsultas(dias)
  const total = data.reduce((a, x) => a + x.consultas, 0)
  const sinDato = data.find((x) => x.origen == null)?.consultas ?? 0
  const filas = [...data.filter((x) => x.origen != null), ...data.filter((x) => x.origen == null)]
  const suma = (k: 'con_turno' | 'clientes' | 'pagaron' | 'cobrado_ars') => data.reduce((a, x) => a + x[k], 0)
  const pesos = (n: number) => (n ? `$ ${fmt(Math.round(n))}` : '—')
  const pct = (n: number, de: number) => (de ? ` (${Math.round((n / de) * 100)} %)` : '')
  return (
    <div className="app-card p-4">
      <h3 className="text-sm font-bold text-zinc-900 dark:text-white">De la consulta al cobro, según cómo nos conocieron</h3>
      <p className="mb-3 text-[11.5px] text-zinc-500">
        {isLoading
          ? 'Cargando…'
          : `${fmt(total)} consultas en ${dias} días · ${fmt(sinDato)} sin dato. Cliente: la consulta pasó a expediente o ya era cliente (mismo teléfono o mail). Pagó: tiene un ingreso en Caja desde la consulta.`}
      </p>
      {filas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-[12.5px]">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wide text-zinc-500">
                <th className="py-1 pr-2 font-semibold">Origen</th>
                <th className="px-2 py-1 text-right font-semibold">Consultas</th>
                <th className="px-2 py-1 text-right font-semibold">Con turno</th>
                <th className="px-2 py-1 text-right font-semibold">Clientes</th>
                <th className="px-2 py-1 text-right font-semibold">Pagaron</th>
                <th className="py-1 pl-2 text-right font-semibold">Cobrado</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {filas.map((x) => (
                <tr key={x.origen ?? 'sin'} className="border-t border-zinc-100 dark:border-white/5">
                  <td className={cn('py-1.5 pr-2', x.origen ? 'text-zinc-700 dark:text-zinc-300' : 'italic text-zinc-500')}>
                    {x.origen ? ORIGEN_LABEL[x.origen as ConsultaOrigen] ?? x.origen : 'Sin dato'}
                  </td>
                  <td className="px-2 py-1.5 text-right font-semibold text-zinc-900 dark:text-white">{x.consultas}</td>
                  <td className="px-2 py-1.5 text-right">{x.con_turno}</td>
                  <td className="px-2 py-1.5 text-right">{x.clientes}{pct(x.clientes, x.consultas)}</td>
                  <td className="px-2 py-1.5 text-right">{x.pagaron}</td>
                  <td className="py-1.5 pl-2 text-right">{pesos(x.cobrado_ars)}</td>
                </tr>
              ))}
              <tr className="border-t border-zinc-200 font-semibold text-zinc-900 dark:border-white/10 dark:text-white">
                <td className="py-1.5 pr-2">Total</td>
                <td className="px-2 py-1.5 text-right">{total}</td>
                <td className="px-2 py-1.5 text-right">{suma('con_turno')}</td>
                <td className="px-2 py-1.5 text-right">{suma('clientes')}{pct(suma('clientes'), total)}</td>
                <td className="px-2 py-1.5 text-right">{suma('pagaron')}</td>
                <td className="py-1.5 pl-2 text-right">{pesos(suma('cobrado_ars'))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function ResultadosPanel() {
  const [dias, setDias] = useState<(typeof RANGOS)[number]>(30)
  const { data: res = [], isLoading } = useResultados(dias)
  const { data: seg = [] } = useSeguidores(dias)

  const pubs = useMemo(() => res.filter((r) => r.tipo !== 'historia' || r.me_gusta != null || r.vistas != null), [res])
  const conVistas = hayDato(pubs, 'vistas')
  const sinInsights = pubs.some((p) => p.red === 'instagram') && !hayDato(pubs.filter((p) => p.red === 'instagram'), 'vistas')

  const seguidores = useMemo(() => {
    const porFecha = new Map<string, Record<string, number | string>>()
    for (const s of seg) {
      if (s.seguidores == null) continue
      const f = porFecha.get(s.fecha) ?? { fecha: s.fecha.slice(5).split('-').reverse().join('/') }
      f[RED[s.red]?.nombre ?? s.red] = s.seguidores
      porFecha.set(s.fecha, f)
    }
    return [...porFecha.values()]
  }, [seg])
  const ultimos = useMemo(() => {
    const out: Partial<Record<RedSocial, { hoy: number; antes: number }>> = {}
    for (const s of seg) {
      if (s.seguidores == null) continue
      const r = out[s.red]
      out[s.red] = { hoy: s.seguidores, antes: r?.antes ?? s.seguidores }
    }
    return out
  }, [seg])
  const totalSeg = Object.values(ultimos).reduce((a, x) => a + (x?.hoy ?? 0), 0)
  const deltaSeg = Object.values(ultimos).reduce((a, x) => a + ((x?.hoy ?? 0) - (x?.antes ?? 0)), 0)
  const redesConSeg = Object.keys(ultimos) as RedSocial[]

  const top = useMemo(() => [...pubs].sort((a, b) => (b.vistas ?? -1) - (a.vistas ?? -1) || puntaje(b) - puntaje(a)).slice(0, 8), [pubs])
  const porFormato = agrupar(pubs, (x) => TIPO[x.tipo ?? ''] ?? null)
  const porEstilo = agrupar(pubs, (x) => estiloDe(x.contenido_notas))
  const porOrigen = agrupar(pubs, (x) => (x.contenido_id ? 'Hechas en MR System' : 'Subidas desde el celular'))
  const porRed = agrupar(pubs, (x) => RED[x.red]?.nombre ?? null)

  return (
    <div className="space-y-5">
      <QueFunciona />
      <EstadoSistema />
      <Conexiones />
      <AnunciosPanel />

      {sinInsights && (
        <p className="flex items-start gap-2 rounded-xl border border-cyan-500/25 bg-cyan-500/[0.05] px-3 py-2 text-[12px] leading-relaxed text-cyan-900 dark:text-cyan-100">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Por ahora se ven me gusta y comentarios. Las vistas, el alcance y los guardados de Instagram aparecen cuando un
          director toque «Reconectar» en Instagram, con la configuración nueva de Meta que suma las métricas.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Período" className="segmented inline-flex">
          {RANGOS.map((d) => (
            <button key={d} role="tab" aria-selected={dias === d} aria-pressed={dias === d} onClick={() => setDias(d)} className="px-3 text-xs font-semibold">
              {d} días
            </button>
          ))}
        </div>
        <p className="text-[11px] text-zinc-500">Se actualiza a las 7:00 y a las 20:00. Incluye lo que se sube desde el celular.</p>
      </div>

      <EmbudoPorOrigen dias={dias} />
      <SellaTuPrueba dias={dias} />
      <OpinionesEstudio />

      {isLoading ? (
        <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando números…</p>
      ) : !pubs.length ? (
        <p className="rounded-xl border border-zinc-200 px-4 py-3 text-[13px] text-zinc-600 dark:border-white/10 dark:text-zinc-400">
          Todavía no hay publicaciones con números en estos {dias} días.{dias < 60 ? ' Probá con 60 días.' : ''}
        </p>
      ) : (
        <>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <Tarjeta icono={Users} titulo="Seguidores" valor={fmt(totalSeg || null)}
              detalle={redesConSeg.length ? `${deltaSeg >= 0 ? '+' : ''}${fmt(deltaSeg)} en el período · ${redesConSeg.map((r) => RED[r].nombre).join(' y ')}` : undefined} />
            <Tarjeta icono={ArrowUpRight} titulo="Publicaciones" valor={fmt(pubs.length)} detalle={porRed.map(([n, xs]) => `${xs.length} en ${n}`).join(' · ')} />
            <Tarjeta icono={Eye} titulo="Vistas" valor={conVistas ? fmt(suma(pubs, 'vistas')) : '—'} detalle={conVistas ? `Alcance: ${fmt(suma(pubs, 'alcance'))}` : 'Falta reconectar Meta'} />
            <Tarjeta icono={Heart} titulo="Me gusta" valor={fmt(suma(pubs, 'me_gusta'))} detalle={`${fmt(suma(pubs, 'me_gusta') / pubs.length)} por publicación`} />
            <Tarjeta icono={MessageCircle} titulo="Comentarios" valor={fmt(suma(pubs, 'comentarios'))}
              detalle={hayDato(pubs, 'guardados') ? `Guardados: ${fmt(suma(pubs, 'guardados'))}` : `Compartidos: ${fmt(suma(pubs, 'compartidos'))}`} />
          </div>

          {seguidores.length >= 2 && (
            <div className="app-card p-4">
              <h3 className="mb-2 text-sm font-bold text-zinc-900 dark:text-white">Seguidores</h3>
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={seguidores}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(113,113,122,0.25)" />
                  <XAxis dataKey="fecha" stroke="#71717a" fontSize={11} />
                  <YAxis stroke="#71717a" fontSize={11} allowDecimals={false} domain={['dataMin - 5', 'dataMax + 5']} />
                  <Tooltip contentStyle={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#e4e4e7' }} />
                  {redesConSeg.map((r) => <Line key={r} type="monotone" dataKey={RED[r].nombre} stroke={RED[r].color} strokeWidth={2} dot={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {seguidores.length < 2 && redesConSeg.length > 0 && (
            <p className="text-[11.5px] text-zinc-500">La curva de seguidores aparece a partir de la segunda medición.</p>
          )}

          <div className="grid gap-3 lg:grid-cols-2">
            <Comparacion titulo="Qué formato funciona mejor" grupos={porFormato} conVistas={conVistas} />
            <Comparacion titulo="Hechas en MR System o desde el celular" grupos={porOrigen} conVistas={conVistas} />
            <Comparacion titulo="Por estilo de dibujo" grupos={porEstilo} conVistas={conVistas} />
            <Comparacion titulo="Por red" grupos={porRed} conVistas={conVistas} />
          </div>

          <div className="app-card p-4">
            <h3 className="mb-3 text-sm font-bold text-zinc-900 dark:text-white">Las que mejor anduvieron</h3>
            <ul className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
              {top.map((x) => {
                const { icono: Icono, color } = RED[x.red] ?? RED.instagram
                return (
                  <li key={`${x.red}-${x.externo_id}`} className="flex items-center gap-3 py-2">
                    {miniaturaDe(x) ? (
                      <ImagenFirmada src={miniaturaDe(x)!} alt="" className="h-14 w-11 shrink-0 rounded-md object-cover" />
                    ) : <span className="h-14 w-11 shrink-0 rounded-md bg-zinc-100 dark:bg-white/[0.04]" />}
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                        <span style={{ color }}><Icono className="h-3 w-3" /></span>
                        {TIPO_UNO[x.tipo ?? ''] ?? x.tipo}
                        {x.publicado_at && <> · {formatDate(x.publicado_at.slice(0, 10))}</>}
                      </p>
                      <p className="line-clamp-1 text-[13px] font-semibold text-zinc-900 dark:text-white">
                        {x.contenido_titulo ?? x.texto?.split('\n')[0] ?? 'Sin texto'}
                      </p>
                      <p className="text-[11.5px] tabular-nums text-zinc-600 dark:text-zinc-400">
                        {x.vistas != null && <>{fmt(x.vistas)} vistas · </>}
                        {fmt(x.me_gusta)} me gusta · {fmt(x.comentarios)} comentarios
                        {x.guardados != null && <> · {fmt(x.guardados)} guardados</>}
                      </p>
                    </div>
                    {x.url && (
                      <a href={x.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm shrink-0 border-transparent" aria-label="Abrir la publicación">
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  )
}

export default ResultadosPanel

/**
 * La miniatura de una publicación: la guardada en el bucket (privado: ImagenFirmada la firma) o, en YouTube, la que
 * sirve YouTube para el video (no se guarda ninguna).
 */
export function miniaturaDe(x: { red: string; externo_id: string; miniatura: string | null; url?: string | null; portada?: string | null }): string | null {
  if (x.miniatura) return x.miniatura.startsWith('http') ? x.miniatura : urlBanco(x.miniatura)
  if (x.portada) return x.portada
  if (x.red === 'youtube') {
    // El id del video sale del link (externo_id es el de Upload-Post).
    const id = x.url?.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{6,20})/)?.[1]
    if (id) return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  }
  return null
}
