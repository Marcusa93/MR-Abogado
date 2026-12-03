// Palabras clave de Instagram: «comentá X y te lo mando». Cada palabra manda una guía, una nota de la web, un link o un
// texto propio, y se prende o se apaga cuando se quiere. ManyChat tiene una sola automatización que le pasa el comentario
// al sistema: acá se decide qué se responde, sin tocar ManyChat.
import { useState } from 'react'
import { Loader2, MessageSquareText, Pencil, Plus, Trash2, X } from 'lucide-react'
import { toast } from '@/stores/toast-store'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'
import {
  type PalabraClave, type TipoPalabra, useActivarPalabra, useBorrarPalabra, useGuardarPalabra, useOpcionesPalabra,
  useMetricasPalabras, usePalabrasClave, useUltimosPedidos,
} from '@/hooks/use-palabras-clave'

const TIPOS: { id: TipoPalabra; label: string }[] = [
  { id: 'guia', label: 'Una guía' },
  { id: 'nota', label: 'Una nota de la web' },
  { id: 'link', label: 'Un link' },
  { id: 'texto', label: 'Un texto' },
]

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)

function queManda(p: PalabraClave): string {
  if (p.tipo === 'guia') return `Guía: ${p.guia?.titulo ?? '(ya no está)'}${p.guia && p.guia.estado !== 'publicada' ? ' · sin publicar' : ''}`
  if (p.tipo === 'nota') return `Nota: ${p.nota?.titulo ?? '(ya no está)'}${p.nota && p.nota.estado !== 'publicada' ? ' · sin publicar' : ''}`
  if (p.tipo === 'link') return `Link: ${p.titulo || p.url}`
  return `Texto: ${p.mensaje ?? ''}`
}

export function PalabrasClavePanel() {
  const { data = [], isLoading } = usePalabrasClave()
  const { data: pedidos = [] } = useUltimosPedidos()
  const activar = useActivarPalabra()
  const borrar = useBorrarPalabra()
  const [editando, setEditando] = useState<PalabraClave | 'nueva' | null>(null)

  const cambiar = (p: PalabraClave) => activar.mutate({ id: p.id, activa: !p.activa }, {
    onSuccess: () => toast.success(p.activa ? `${p.clave} apagada` : `${p.clave} activa`),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo'),
  })

  return (
    <div className="space-y-6">
      <section className="app-card p-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquareText className="h-5 w-5 text-[var(--brand-accent)]" />
            <h2 className="text-sm font-bold">Palabras clave de Instagram</h2>
          </div>
          <button onClick={() => setEditando('nueva')} className="btn btn-primary btn-sm"><Plus className="h-3.5 w-3.5" /> Nueva palabra</button>
        </div>
        <ol className="mb-4 grid gap-2 text-xs text-zinc-600 dark:text-zinc-300 sm:grid-cols-3">
          <li className="rounded-lg bg-zinc-500/[0.06] p-2.5"><b>1. Comentan</b> una palabra en cualquier publicación o reel de Instagram.</li>
          <li className="rounded-lg bg-zinc-500/[0.06] p-2.5"><b>2. ManyChat</b> le pregunta al sistema qué contestar (una automatización por palabra del banco).</li>
          <li className="rounded-lg bg-zinc-500/[0.06] p-2.5"><b>3. Les llega por privado</b> lo que elegiste acá, solo si la palabra está activa. En el comentario no se contesta nada.</li>
        </ol>
        <p className="mb-4 text-[11px] text-zinc-500">
          Banco de palabras armado en ManyChat: GUIA, IA, DERECHO, PRUEBA, DIGITAL, PERICIA, DESPIDO, CONSULTA, TURNO, INFO.
          Una palabra fuera del banco necesita su automatización en ManyChat. Las guías publicadas suman su palabra solas.
        </p>
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin text-zinc-500" /> : data.length === 0 ? (
          <p className="text-sm text-zinc-500">Todavía no hay palabras. Sumá una o publicá una guía.</p>
        ) : (
          <ul className="divide-y divide-zinc-200 dark:divide-white/10">
            {data.map((p) => {
              const vencida = !!p.hasta && p.hasta < new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <button
                    onClick={() => cambiar(p)} disabled={activar.isPending} role="switch" aria-checked={p.activa}
                    className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', p.activa ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-700')}
                    title={p.activa ? 'Apagar' : 'Activar'}
                  >
                    <span className={cn('absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all', p.activa ? 'left-4' : 'left-0.5')} />
                  </button>
                  <span className={cn('rounded-md px-2 py-0.5 text-xs font-black tracking-wide', p.activa && !vencida ? 'bg-[var(--brand-accent)]/15' : 'bg-zinc-500/10 text-zinc-500')}>{p.clave}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-zinc-600 dark:text-zinc-300">{queManda(p)}</span>
                  {p.hasta && <span className={cn('text-[11px]', vencida ? 'text-red-600' : 'text-zinc-500')}>{vencida ? 'venció' : 'hasta'} {formatDate(p.hasta)}</span>}
                  <span className="text-[11px] tabular-nums text-zinc-500">{p.pedidos} {p.pedidos === 1 ? 'pedido' : 'pedidos'}</span>
                  <button onClick={() => setEditando(p)} className="rounded p-1 text-zinc-500 hover:text-cyan-600" title="Editar"><Pencil className="h-3.5 w-3.5" /></button>
                  <button
                    onClick={() => { if (confirm(`¿Borrar la palabra ${p.clave}?`)) borrar.mutate(p.id, { onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo') }) }}
                    className="rounded p-1 text-zinc-500 hover:text-red-600" title="Borrar"
                  ><Trash2 className="h-3.5 w-3.5" /></button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <MetricasPanel />

      <section className="app-card p-5">
        <h2 className="mb-1 text-sm font-bold">Últimos comentarios que llegaron</h2>
        <p className="mb-3 text-xs text-zinc-500">Lo que ManyChat le pasó al sistema. Sirve para ver qué escribe la gente.</p>
        {pedidos.length === 0 ? <p className="text-xs text-zinc-500">Todavía no llegó ninguno.</p> : (
          <ul className="space-y-1 text-xs">
            {pedidos.map((x) => (
              <li key={x.id} className="flex flex-wrap gap-2">
                <span className="tabular-nums text-zinc-500">{new Date(x.created_at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                {x.usuario && <span className="font-semibold">@{x.usuario}</span>}
                <span className="text-zinc-600 dark:text-zinc-300">palabra {x.clave === '?' ? 'sin identificar' : x.clave}</span>
                <span className={cn('rounded px-1.5 text-[10px] font-bold', x.palabra_id ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-zinc-500/10 text-zinc-500')}>
                  {x.palabra_id ? `respondió ${x.clave}` : 'sin respuesta'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editando && <PalabraDialog palabra={editando === 'nueva' ? null : editando} onClose={() => setEditando(null)} />}
    </div>
  )
}

function PalabraDialog({ palabra, onClose }: { palabra: PalabraClave | null; onClose: () => void }) {
  const guardar = useGuardarPalabra()
  const { data: opciones } = useOpcionesPalabra()
  const [clave, setClave] = useState(palabra?.clave ?? '')
  const [tipo, setTipo] = useState<TipoPalabra>(palabra?.tipo ?? 'guia')
  const [guiaId, setGuiaId] = useState(palabra?.guia_id ?? '')
  const [notaId, setNotaId] = useState(palabra?.nota_id ?? '')
  const [url, setUrl] = useState(palabra?.url ?? '')
  const [titulo, setTitulo] = useState(palabra?.titulo ?? '')
  const [mensaje, setMensaje] = useState(palabra?.mensaje ?? '')
  const [hasta, setHasta] = useState(palabra?.hasta ?? '')

  const ok = () => {
    if (clave.length < 2) { toast.error('La palabra va de 2 a 15 letras o números'); return }
    if (tipo === 'guia' && !guiaId) { toast.error('Elegí la guía'); return }
    if (tipo === 'nota' && !notaId) { toast.error('Elegí la nota'); return }
    if (tipo === 'link' && !/^https:\/\//.test(url.trim())) { toast.error('El link tiene que empezar con https://'); return }
    if (tipo === 'texto' && !mensaje.trim()) { toast.error('Escribí el texto que se manda'); return }
    guardar.mutate({
      id: palabra?.id, clave, tipo, guia_id: guiaId || null, nota_id: notaId || null, url: url.trim() || null,
      titulo: titulo.trim() || null, mensaje: mensaje.trim() || null, hasta: hasta || null, activa: palabra?.activa ?? true,
    }, {
      onSuccess: () => { toast.success(`${clave} guardada`); onClose() },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo guardar'),
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" onClick={onClose}>
      <div className="app-card w-full max-w-md p-5 shadow-2xl max-h-[90dvh] !overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold">{palabra ? `Editar ${palabra.clave}` : 'Nueva palabra clave'}</h3>
          <button onClick={onClose} className="rounded p-1 text-zinc-500" aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3">
          <label className="block text-xs font-semibold">Palabra que comentan
            <input value={clave} onChange={(e) => setClave(normalizar(e.target.value))} className="field mt-1 font-bold tracking-wide" placeholder="GUIA, IA, DERECHO, PRUEBA…" />
          </label>
          <div>
            <p className="mb-1 text-xs font-semibold">Qué se manda</p>
            <div className="segmented inline-flex flex-wrap">
              {TIPOS.map((t) => (
                <button key={t.id} onClick={() => setTipo(t.id)} aria-pressed={tipo === t.id} className="px-3 text-xs font-semibold">{t.label}</button>
              ))}
            </div>
          </div>
          {tipo === 'guia' && (
            <select value={guiaId} onChange={(e) => setGuiaId(e.target.value)} className="field">
              <option value="">{opciones?.guias.length ? 'Elegí la guía' : 'No hay guías publicadas'}</option>
              {opciones?.guias.map((g) => <option key={g.id} value={g.id}>{g.titulo}</option>)}
            </select>
          )}
          {tipo === 'nota' && (
            <select value={notaId} onChange={(e) => setNotaId(e.target.value)} className="field">
              <option value="">{opciones?.notas.length ? 'Elegí la nota' : 'No hay notas publicadas'}</option>
              {opciones?.notas.map((n) => <option key={n.id} value={n.id}>{n.titulo}</option>)}
            </select>
          )}
          {tipo === 'link' && (
            <>
              <input value={url} onChange={(e) => setUrl(e.target.value)} className="field" placeholder="https://www.marcorossi.com.ar/…" />
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} className="field" placeholder="Cómo se llama (opcional): «el calculador de indemnización»" />
            </>
          )}
          <label className="block text-xs font-semibold">{tipo === 'texto' ? 'El texto que se manda' : 'Texto propio (opcional; si no, va el de siempre con el link)'}
            <textarea value={mensaje} onChange={(e) => setMensaje(e.target.value)} rows={3} className="field mt-1" />
          </label>
          <label className="block text-xs font-semibold">Se apaga sola después del (opcional)
            <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="field mt-1" />
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="btn btn-ghost">Cancelar</button>
          <button onClick={ok} disabled={guardar.isPending} className="btn btn-primary">
            {guardar.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Guardar
          </button>
        </div>
      </div>
    </div>
  )
}

function MetricasPanel() {
  const { data: m, isLoading } = useMetricasPalabras(30)
  if (isLoading || !m) return null
  const max = Math.max(1, ...m.porDia.map((d) => d.n))
  const cifras = [
    { label: 'Comentarios que llegaron', valor: m.total },
    { label: 'Respondidos por privado', valor: m.respondidos },
    { label: 'Sin respuesta (palabra apagada)', valor: m.sinRespuesta },
    { label: 'Personas distintas', valor: m.personas },
  ]
  return (
    <section className="app-card p-5">
      <h2 className="mb-3 text-sm font-bold">Últimos 30 días</h2>
      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cifras.map((c) => (
          <div key={c.label} className="rounded-lg border border-zinc-200 px-3 py-2 dark:border-white/10">
            <p className="text-[11px] text-zinc-500">{c.label}</p>
            <p className="text-lg font-bold tabular-nums">{c.valor}</p>
          </div>
        ))}
      </div>
      <div className="mb-4 flex h-16 items-end gap-[3px]" aria-label="Comentarios por día">
        {m.porDia.map((d) => (
          <div key={d.dia} title={`${d.dia}: ${d.n}`} className="flex-1 rounded-t bg-[var(--brand-accent)]" style={{ height: `${Math.max(d.n ? 6 : 2, (d.n / max) * 100)}%`, opacity: d.n ? 1 : 0.25 }} />
        ))}
      </div>
      {m.porClave.length > 0 && (
        <ul className="space-y-1 text-xs">
          {m.porClave.map((c) => (
            <li key={c.clave} className="flex items-center gap-2">
              <span className="w-24 font-bold">{c.clave === '?' ? 'Sin palabra' : c.clave}</span>
              <span className="tabular-nums">{c.n} {c.n === 1 ? 'comentario' : 'comentarios'}</span>
              <span className="text-zinc-500">· {c.respondidos} respondidos</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
