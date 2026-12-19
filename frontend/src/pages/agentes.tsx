// Bandeja de los agentes (19/12/2026): lo que la IA del estudio dejó para aprobar. Cada propuesta se aprueba o se
// descarta con un toque; los mensajes se pueden corregir y, al aprobarlos, se abre WhatsApp con el texto (no se
// mandan solos). Ver supabase/functions/agentes y la migración 20261219192708_agentes_bandeja.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bot, Check, ExternalLink, Loader2, MessageCircle, X } from 'lucide-react'
import { PageHeader } from '@/components/shared/page-header'
import { cn } from '@/lib/utils'
import { timeAgo } from '@/lib/utils/date-helpers'
import { toast } from '@/stores/toast-store'
import {
  useCorridasAgentes, usePropuestasAgentes, useResolverPropuesta, type AgenteNombre, type PropuestaAgente,
} from '@/hooks/use-agentes'

const AGENTES: { key: AgenteNombre; titulo: string; que: string }[] = [
  { key: 'guardia', titulo: 'Guardia procesal', que: 'Lee el casillero del SAE: los plazos claros ya son tareas; acá quedan los dudosos y lo urgente sin leer.' },
  { key: 'tareas', titulo: 'Ordenador de tareas', que: 'Cruza las tareas vencidas con lo que pasó en el SAE y propone cerrarlas, reprogramarlas o reasignarlas.' },
  { key: 'seguimiento', titulo: 'Seguimiento de consultas', que: 'Redacta el WhatsApp para retomar consultas presupuestadas, que esperan documentos o con fecha de seguimiento.' },
  { key: 'cobranza', titulo: 'Cobranza', que: 'Detecta honorarios y abonos vencidos y prepara un recordatorio cordial.' },
  { key: 'recepcion', titulo: 'Recepción web', que: 'Atiende en marcorossi.com.ar y deja la consulta cargada.' },
  { key: 'informe', titulo: 'Informe al cliente', que: 'Desde cada expediente: «Informe para el cliente».' },
]

const NOMBRE_AGENTE: Record<string, string> = Object.fromEntries(AGENTES.map((a) => [a.key, a.titulo]))

function Propuesta({ p }: { p: PropuestaAgente }) {
  const resolver = useResolverPropuesta()
  const [texto, setTexto] = useState(p.payload.texto ?? '')
  const esMensaje = p.tipo === 'mensaje'

  const decidir = (aprobar: boolean) => {
    // WhatsApp se abre en el mismo toque (después de esperar la respuesta, el navegador lo bloquea).
    if (aprobar && esMensaje && p.payload.telefono) {
      window.open(`https://wa.me/${p.payload.telefono}?text=${encodeURIComponent(texto.trim())}`, '_blank', 'noopener')
    }
    resolver.mutate({ id: p.id, aprobar, texto: esMensaje ? texto.trim() : undefined }, {
      onSuccess: (r) => toast.success(aprobar ? (r.resultado ?? 'Aprobada') : 'Descartada'),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo resolver'),
    })
  }

  const textoAprobar = esMensaje ? 'Aprobar y abrir WhatsApp'
    : p.tipo === 'cerrar_tarea' ? 'Sí, ya está hecha'
    : p.tipo === 'plazo' ? 'Crear la tarea'
    : p.tipo === 'aviso' ? 'Visto'
    : 'Aprobar'

  return (
    <div className={cn('app-card p-4', p.prioridad === 1 && 'border-l-4 border-l-red-500')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold tracking-tight text-zinc-900 dark:text-white">{p.titulo}</h3>
          {p.detalle && <p className="mt-1 whitespace-pre-line text-[12.5px] text-zinc-600 dark:text-zinc-300">{p.detalle}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-medium text-zinc-500 dark:text-zinc-400">
            <span>{timeAgo(p.created_at)}</span>
            {p.expediente_id && <Link to={`/expedientes/${p.expediente_id}`} className="dashboard-link inline-flex items-center gap-1 hover:underline"><ExternalLink className="h-3 w-3" /> Expediente</Link>}
            {p.consulta_id && <Link to={`/consultas/${p.consulta_id}`} className="dashboard-link inline-flex items-center gap-1 hover:underline"><ExternalLink className="h-3 w-3" /> Consulta</Link>}
            {p.cliente_id && <Link to={`/clientes/${p.cliente_id}`} className="dashboard-link inline-flex items-center gap-1 hover:underline"><ExternalLink className="h-3 w-3" /> Cliente</Link>}
          </div>
        </div>
      </div>
      {esMensaje && (
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={Math.min(8, Math.max(3, Math.ceil(texto.length / 70)))}
          className="mt-3 w-full rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-[13px] leading-relaxed text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          aria-label="Texto del mensaje"
        />
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={resolver.isPending || (esMensaje && (!texto.trim() || !p.payload.telefono))}
          onClick={() => decidir(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-2 text-[13px] font-semibold text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-white dark:text-zinc-900"
        >
          {resolver.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : esMensaje ? <MessageCircle className="h-4 w-4" /> : <Check className="h-4 w-4" />}
          {textoAprobar}
        </button>
        <button
          type="button"
          disabled={resolver.isPending}
          onClick={() => decidir(false)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-[13px] font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <X className="h-4 w-4" /> {p.tipo === 'aviso' ? 'Descartar' : 'No'}
        </button>
      </div>
    </div>
  )
}

function resumenCorrida(h: Record<string, unknown>): string {
  return Object.entries(h)
    .filter(([k, v]) => k !== 'detalle' && k !== 'por_persona' && typeof v === 'number' && v > 0)
    .map(([k, v]) => `${String(k).replace(/_/g, ' ')}: ${v}`)
    .join(' · ') || 'sin novedades'
}

export default function AgentesPage() {
  const { data: propuestas = [], isLoading } = usePropuestasAgentes()
  const { data: corridas = [] } = useCorridasAgentes()
  const resolver = useResolverPropuesta()

  const porAgente = useMemo(() => {
    const m = new Map<string, PropuestaAgente[]>()
    for (const p of propuestas) m.set(p.agente, [...(m.get(p.agente) ?? []), p])
    return m
  }, [propuestas])

  const aprobarGrupo = async (lista: PropuestaAgente[]) => {
    const sinMensajes = lista.filter((p) => p.tipo !== 'mensaje')
    for (const p of sinMensajes) {
      await resolver.mutateAsync({ id: p.id, aprobar: true }).catch(() => null)
    }
    toast.success(`${sinMensajes.length} aprobadas`)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="IA del estudio"
        title="Agentes"
        subtitle="Lo que la IA hizo sola y lo que dejó para que apruebes. Nada sale hacia afuera sin tu OK."
      />

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</div>
      ) : propuestas.length === 0 ? (
        <div className="app-card flex items-center gap-3 p-5 text-sm text-zinc-600 dark:text-zinc-300">
          <Bot className="h-5 w-5 shrink-0" /> No hay nada esperando tu aprobación. Los agentes avisan por Telegram cuando dejan algo.
        </div>
      ) : (
        AGENTES.filter((a) => porAgente.has(a.key)).map((a) => {
          const lista = porAgente.get(a.key)!
          const aprobables = lista.filter((p) => p.tipo !== 'mensaje').length
          return (
            <section key={a.key} className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-bold text-zinc-900 dark:text-white">{a.titulo} <span className="text-zinc-400">({lista.length})</span></h2>
                  <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400">{a.que}</p>
                </div>
                {aprobables > 1 && (
                  <button type="button" disabled={resolver.isPending} onClick={() => aprobarGrupo(lista)}
                    className="rounded-lg border border-zinc-200 px-3 py-1.5 text-[12.5px] font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
                    Aprobar las {aprobables}
                  </button>
                )}
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {lista.map((p) => <Propuesta key={p.id} p={p} />)}
              </div>
            </section>
          )
        })
      )}

      <section className="space-y-3">
        <h2 className="text-[15px] font-bold text-zinc-900 dark:text-white">Qué hace cada agente</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {AGENTES.map((a) => (
            <div key={a.key} className="app-card p-4">
              <p className="text-[13.5px] font-bold text-zinc-900 dark:text-white">{a.titulo}</p>
              <p className="mt-1 text-[12.5px] text-zinc-600 dark:text-zinc-300">{a.que}</p>
            </div>
          ))}
        </div>
      </section>

      {corridas.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[15px] font-bold text-zinc-900 dark:text-white">Últimas corridas</h2>
          <ul className="app-card divide-y divide-zinc-100 dark:divide-zinc-800">
            {corridas.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[12.5px]">
                <span className="font-semibold text-zinc-800 dark:text-zinc-100">{NOMBRE_AGENTE[c.agente] ?? c.agente}</span>
                <span className={cn('text-zinc-500 dark:text-zinc-400', c.error && 'text-red-600')}>
                  {c.error ? `Error: ${c.error}` : resumenCorrida(c.hecho)} · {timeAgo(c.inicio)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
