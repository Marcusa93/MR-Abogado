import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Megaphone, Pause, Play, RefreshCw, Sparkles, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { usePuedeAdministrarCaja } from '@/hooks/use-caja'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/utils/date-helpers'

// ─────────────────────────────────────────────────────────────────────────────
// Anuncios de Instagram (Contenidos › Resultados, 05/12/2026). El sistema propone promocionar lo que mejor anduvo
// sin pagar (sábados, junto con el resto, o «Proponer ahora»); Marco aprueba una por una acá o por Telegram y recién
// ahí se crea el anuncio en su cuenta de Meta. Nunca se pasa del tope del mes. Todo pasa por instagram-publish
// ({ anuncio: {...} }, lógica en supabase/functions/_shared/anuncios.ts).
// ─────────────────────────────────────────────────────────────────────────────

interface Config {
  tope_mes: number; presupuesto_diario: number; dias: number; edad_min: number; edad_max: number
  objetivo: 'alcance' | 'interaccion' | 'consultas'; propuestas_semana: number; moneda: string; cuenta_nombre: string | null
  geo_nombre: string | null; verificado_at: string | null
  verificacion: { problemas?: string[] } | null
}
interface Anuncio {
  id: string; titulo: string | null; url: string | null; motivo: string | null; objetivo: string
  presupuesto_diario: number; dias: number; estado: string; error: string | null; inicio_at: string | null
  fin_at: string | null; gasto: number; alcance: number; interacciones: number; visitas_perfil: number
  clics: number; consultas: number; created_at: string
}

const ESTADO: Record<string, { texto: string; clase: string }> = {
  propuesto: { texto: 'Para aprobar', clase: 'bg-amber-500/15 text-amber-800 dark:text-amber-200' },
  creando: { texto: 'Creándose', clase: 'bg-sky-500/15 text-sky-800 dark:text-sky-200' },
  activo: { texto: 'Corriendo', clase: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200' },
  pausado: { texto: 'Pausado', clase: 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300' },
  terminado: { texto: 'Terminado', clase: 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400' },
  error: { texto: 'Con error', clase: 'bg-rose-500/15 text-rose-800 dark:text-rose-200' },
}

const plata = (n: number, moneda = 'ARS') => {
  const s = Math.round(Number(n) || 0).toLocaleString('es-AR')
  return moneda === 'ARS' ? `$ ${s}` : moneda === 'USD' ? `US$ ${s}` : `${s} ${moneda}`
}

function inicioMes() {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString()
}

async function llamar(anuncio: Record<string, unknown>) {
  const { data, error } = await createClient().functions.invoke('instagram-publish', { body: { anuncio } })
  if (error) {
    const ctx = (error as { context?: Response }).context
    if (ctx instanceof Response) {
      const b = await ctx.json().catch(() => null)
      if (b?.error) throw new Error(b.error)
    }
    throw new Error(error.message || 'No se pudo')
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error)
  return data as Record<string, unknown>
}

function useAnuncios() {
  return useQuery({
    queryKey: ['anuncios'],
    staleTime: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = createClient() as any
      const [cfg, lista] = await Promise.all([
        sb.from('anuncios_config').select('*').eq('id', 1).maybeSingle(),
        sb.from('anuncios').select('id, titulo, url, motivo, objetivo, presupuesto_diario, dias, estado, error, inicio_at, fin_at, gasto, alcance, interacciones, visitas_perfil, clics, consultas, created_at, aprobado_at')
          .neq('estado', 'descartado').order('created_at', { ascending: false }).limit(30),
      ])
      if (cfg.error) throw cfg.error
      if (lista.error) throw lista.error
      const filas = (lista.data ?? []) as (Anuncio & { aprobado_at: string | null })[]
      const desde = inicioMes()
      const gastado = filas.filter((a) => a.aprobado_at && a.aprobado_at >= desde).reduce((s, a) => s + Number(a.gasto || 0), 0)
      const comprometido = filas.filter((a) => a.estado === 'activo' || a.estado === 'creando')
        .reduce((s, a) => s + Math.max(Number(a.presupuesto_diario) * a.dias - Number(a.gasto || 0), 0), 0)
      return { config: cfg.data as Config | null, anuncios: filas as Anuncio[], gastado, comprometido }
    },
  })
}

function Configuracion({ config, puede }: { config: Config; puede: boolean }) {
  const qc = useQueryClient()
  const [f, setF] = useState(config)
  useEffect(() => setF(config), [config])
  const guardar = useMutation({
    mutationFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (createClient() as any).from('anuncios_config').update({
        tope_mes: Number(f.tope_mes) || 0, presupuesto_diario: Number(f.presupuesto_diario) || 0, dias: Number(f.dias) || 5,
        edad_min: Number(f.edad_min) || 25, edad_max: Number(f.edad_max) || 65, objetivo: f.objetivo,
        propuestas_semana: Number(f.propuestas_semana) || 0, updated_at: new Date().toISOString(),
      }).eq('id', 1)
      if (error) throw error
    },
    onSuccess: () => { toast.success('Guardado'); qc.invalidateQueries({ queryKey: ['anuncios'] }) },
    onError: (e: Error) => toast.error(e.message),
  })
  const campo = (k: keyof Config, etiqueta: string, ayuda?: string) => (
    <label className="block text-[11.5px] text-zinc-600 dark:text-zinc-400">
      {etiqueta}
      <input
        type="number" min={0} disabled={!puede} value={String(f[k] ?? '')}
        onChange={(e) => setF({ ...f, [k]: e.target.value as unknown as number })}
        className="mt-0.5 w-full rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-[13px] tabular-nums text-zinc-900 disabled:opacity-60 dark:border-white/15 dark:text-zinc-100"
      />
      {ayuda && <span className="text-[10.5px] text-zinc-500">{ayuda}</span>}
    </label>
  )
  return (
    <div className="grid gap-2 sm:grid-cols-4">
      {campo('tope_mes', `Tope del mes (${f.moneda})`, 'Cero: no se gasta nada')}
      {campo('presupuesto_diario', `Por día (${f.moneda})`)}
      {campo('dias', 'Días')}
      {campo('propuestas_semana', 'Propuestas por semana')}
      {campo('edad_min', 'Edad desde')}
      {campo('edad_max', 'Edad hasta')}
      <label className="block text-[11.5px] text-zinc-600 dark:text-zinc-400">
        Para qué
        <select
          disabled={!puede} value={f.objetivo}
          onChange={(e) => setF({ ...f, objetivo: e.target.value as Config['objetivo'] })}
          className="mt-0.5 w-full rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-[13px] disabled:opacity-60 dark:border-white/15"
        >
          <option value="alcance">Que la vea más gente</option>
          <option value="interaccion">Que más gente interactúe</option>
          <option value="consultas">Que me consulten</option>
        </select>
      </label>
      {f.objetivo === 'consultas' && (
        <p className="text-[11px] text-zinc-500 sm:col-span-4">
          El anuncio lleva un botón a «Contanos tu caso». Vale para las propuestas nuevas; las que ya están conservan su objetivo.
        </p>
      )}
      {puede && (
        <div className="flex items-end">
          <button onClick={() => guardar.mutate()} disabled={guardar.isPending} className="btn btn-sm btn-primary w-full">
            {guardar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Guardar'}
          </button>
        </div>
      )}
    </div>
  )
}

export function AnunciosPanel() {
  const qc = useQueryClient()
  const puede = usePuedeAdministrarCaja()
  const { data, isLoading } = useAnuncios()
  const accion = useMutation({
    mutationFn: (a: Record<string, unknown>) => llamar(a),
    onSuccess: (r, a) => {
      if (a.accion === 'verificar') {
        const p = (r.problemas as string[] | undefined) ?? []
        if (r.listo) toast.success('La cuenta de Meta Ads está lista')
        else toast.error(p[0] ?? 'Falta configurar la cuenta')
      } else if (a.accion === 'proponer') {
        toast.success(Number(r.propuestas) ? `${r.propuestas} propuesta(s) nuevas` : String(r.motivo ?? 'Nada para proponer'))
      } else toast.success('Listo')
      qc.invalidateQueries({ queryKey: ['anuncios'] })
    },
    onError: (e: Error) => { toast.error(e.message); qc.invalidateQueries({ queryKey: ['anuncios'] }) },
  })
  if (isLoading) return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>
  if (!data?.config) return null
  const { config, anuncios, gastado, comprometido } = data
  const problemas = config.verificacion?.problemas ?? []
  const listo = !!config.verificado_at && problemas.length === 0
  const queda = Math.max(config.tope_mes - gastado - comprometido, 0)
  const ocupado = (id: string) => accion.isPending && (accion.variables as { id?: string })?.id === id

  return (
    <section className="space-y-3 rounded-xl border border-zinc-200 p-4 dark:border-white/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold">
          <Megaphone className="h-4 w-4" /> Anuncios de Instagram
        </h3>
        <div className="flex gap-1.5">
          <button onClick={() => accion.mutate({ accion: 'verificar' })} disabled={accion.isPending} className="btn btn-sm btn-secondary">
            <RefreshCw className="h-3.5 w-3.5" /> Revisar la cuenta
          </button>
          <button onClick={() => accion.mutate({ accion: 'proponer', cantidad: 2 })} disabled={accion.isPending} className="btn btn-sm btn-secondary">
            <Sparkles className="h-3.5 w-3.5" /> Proponer ahora
          </button>
        </div>
      </div>

      <div className={cn('rounded-lg border px-3 py-2 text-[12.5px]', listo ? 'border-emerald-500/30 bg-emerald-500/[0.05]' : 'border-amber-500/30 bg-amber-500/[0.06]')}>
        {listo ? (
          <p className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Cuenta {config.cuenta_nombre ?? ''} lista{config.geo_nombre ? `, público en ${config.geo_nombre}` : ''}. Revisada el {formatDate(config.verificado_at!)}.</p>
        ) : (
          <>
            <p className="font-semibold">Falta terminar la cuenta de Meta Ads.</p>
            {(problemas.length ? problemas : ['Todavía no se revisó. Cuando esté creada y cargado el token, tocá «Revisar la cuenta».']).map((p) => (
              <p key={p} className="text-zinc-700 dark:text-zinc-300">· {p}</p>
            ))}
          </>
        )}
      </div>

      <div className="grid gap-2 text-[12.5px] sm:grid-cols-3">
        <div className="rounded-lg bg-zinc-500/[0.05] px-3 py-2">Gastado este mes<br /><b className="text-base tabular-nums">{plata(gastado, config.moneda)}</b></div>
        <div className="rounded-lg bg-zinc-500/[0.05] px-3 py-2">Por gastar de lo que corre<br /><b className="text-base tabular-nums">{plata(comprometido, config.moneda)}</b></div>
        <div className="rounded-lg bg-zinc-500/[0.05] px-3 py-2">Queda del tope<br /><b className="text-base tabular-nums">{config.tope_mes > 0 ? plata(queda, config.moneda) : 'Sin tope: no se gasta'}</b></div>
      </div>

      <Configuracion config={config} puede={puede} />
      {!puede && <p className="text-[11.5px] text-zinc-500">El tope y la aprobación de anuncios son de Marco.</p>}

      {anuncios.length === 0 ? (
        <p className="text-[12.5px] text-zinc-500">Todavía no hay propuestas. Los sábados llegan dos, con lo que mejor anduvo en las últimas tres semanas.</p>
      ) : (
        <ul className="divide-y divide-zinc-200 dark:divide-white/10">
          {anuncios.map((a) => {
            const e = ESTADO[a.estado] ?? { texto: a.estado, clase: '' }
            return (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold">
                    <span className={cn('rounded-full px-2 text-[10.5px] font-bold', e.clase)}>{e.texto}</span>
                    {a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="hover:underline">{a.titulo}</a> : a.titulo}
                  </p>
                  <p className="text-[11.5px] text-zinc-600 dark:text-zinc-400">
                    {plata(a.presupuesto_diario, config.moneda)} por día · {a.dias} días ({plata(a.presupuesto_diario * a.dias, config.moneda)}){a.objetivo === 'consultas' && ' · para que te consulten'}
                    {a.fin_at && ` · hasta el ${formatDate(a.fin_at)}`}
                  </p>
                  {a.estado === 'propuesto' && a.motivo && <p className="text-[11.5px] text-zinc-500">Por qué: {a.motivo}.</p>}
                  {['activo', 'pausado', 'terminado'].includes(a.estado) && (
                    <p className="text-[11.5px] tabular-nums text-zinc-700 dark:text-zinc-300">
                      Gastó {plata(a.gasto, config.moneda)} · llegó a {a.alcance.toLocaleString('es-AR')} cuentas · {a.objetivo === 'consultas'
                        ? `${a.clics} clics · ${a.consultas} consultas${a.consultas ? ` (${plata(a.gasto / a.consultas, config.moneda)} cada una)` : ''}`
                        : `${a.interacciones} interacciones`}
                      {a.visitas_perfil ? ` · ${a.visitas_perfil} visitas al perfil` : ''}
                    </p>
                  )}
                  {a.error && <p className="text-[11.5px] text-rose-700 dark:text-rose-300">{a.error}</p>}
                </div>
                <div className="flex shrink-0 gap-1.5">
                  {(a.estado === 'propuesto' || a.estado === 'error') && (
                    <>
                      {puede && (
                        <button onClick={() => accion.mutate({ accion: 'aprobar', id: a.id })} disabled={accion.isPending} className="btn btn-sm btn-primary">
                          {ocupado(a.id) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Promocionar'}
                        </button>
                      )}
                      <button onClick={() => accion.mutate({ accion: 'descartar', id: a.id })} disabled={accion.isPending} className="btn btn-sm btn-secondary" title="No promocionar">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  {puede && a.estado === 'activo' && (
                    <button onClick={() => accion.mutate({ accion: 'pausar', id: a.id })} disabled={accion.isPending} className="btn btn-sm btn-secondary">
                      <Pause className="h-3.5 w-3.5" /> Pausar
                    </button>
                  )}
                  {puede && a.estado === 'pausado' && (
                    <button onClick={() => accion.mutate({ accion: 'reanudar', id: a.id })} disabled={accion.isPending} className="btn btn-sm btn-secondary">
                      <Play className="h-3.5 w-3.5" /> Reanudar
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
