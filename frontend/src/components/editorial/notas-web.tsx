import { Fragment, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, ExternalLink, Eye, Loader2, Pencil, Send, Sparkles, Trash2, Undo2, X } from 'lucide-react'
import {
  useWebNotas, useGuardarNota, useNotasIA, ESTADO_NOTA_LABEL, AREAS_WEB, URL_NOTA_WEB,
  type WebNota, type EstadoNota,
} from '@/hooks/use-web-notas'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// Notas para marcorossi.com.ar/notas: la IA las redacta ancladas en la normativa del estudio,
// llegan a Marco por Telegram (Publicar / Corregir / Descartar) y se pueden editar acá.

const ESTADO_CLS: Record<EstadoNota, string> = {
  borrador: 'border-zinc-500/25 bg-zinc-500/10 text-zinc-400',
  en_aprobacion: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  publicada: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  descartada: 'border-zinc-500/25 bg-zinc-500/10 text-zinc-500 line-through',
}
const TAG = 'inline-flex shrink-0 items-center rounded-full border px-2 py-px text-[10.5px] font-semibold'
const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-AR')

/** Vista previa mínima del Markdown de las notas: subtítulos, listas, negrita y párrafos. */
function Markdown({ texto }: { texto: string }) {
  const inline = (t: string) => t.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>)
  const bloques = texto.split(/\n{2,}/)
  return (
    <div className="space-y-3 text-[14px] leading-relaxed text-zinc-300">
      {bloques.map((b, i) => {
        const lineas = b.split('\n')
        if (b.startsWith('### ')) return <h4 key={i} className="pt-1 text-[14px] font-bold text-white">{inline(b.slice(4))}</h4>
        if (b.startsWith('## ')) return <h3 key={i} className="pt-2 text-[16px] font-bold text-white">{inline(b.slice(3))}</h3>
        if (lineas.every((l) => /^\s*([-*]|\d+\.)\s+/.test(l))) {
          return <ul key={i} className="list-disc space-y-1 pl-5">{lineas.map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>)}</ul>
        }
        return <p key={i}>{inline(b)}</p>
      })}
    </div>
  )
}

function Editor({ nota, puedeAprobar, onClose }: { nota: WebNota; puedeAprobar: boolean; onClose: () => void }) {
  const guardar = useGuardarNota()
  const ia = useNotasIA()
  const [titulo, setTitulo] = useState(nota.titulo)
  const [bajada, setBajada] = useState(nota.bajada ?? '')
  const [cuerpo, setCuerpo] = useState(nota.cuerpo)
  const [area, setArea] = useState(nota.area ?? '')
  const [vista, setVista] = useState<'previa' | 'editar'>('previa')
  const [correccion, setCorreccion] = useState('')
  const publicada = nota.estado === 'publicada'
  const soloLectura = publicada && !puedeAprobar
  const cambios = titulo !== nota.titulo || bajada !== (nota.bajada ?? '') || cuerpo !== nota.cuerpo || area !== (nota.area ?? '')

  const accion = async (patch: Partial<WebNota>, ok: string) => {
    try { await guardar.mutateAsync({ id: nota.id, ...patch }); toast.success(ok) }
    catch (e) { toast.error(e instanceof Error ? e.message : 'No se pudo guardar') }
  }
  const datos = { titulo: titulo.trim(), bajada: bajada.trim() || null, cuerpo, area: area || null }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 px-3 py-6 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-3xl rounded-2xl border border-white/10 bg-[#10161d] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-white/5 px-5 py-3">
          <div className="flex items-center gap-2">
            <span className={cn(TAG, ESTADO_CLS[nota.estado])}>{ESTADO_NOTA_LABEL[nota.estado]}</span>
            {publicada && (
              <a href={URL_NOTA_WEB(nota.slug)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[12px] text-cyan-400 hover:underline">
                Ver en la web <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
          <button onClick={onClose} className="rounded p-1 text-zinc-500 hover:text-zinc-200"><X className="h-4 w-4" /></button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {nota.alertas.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2 text-[12.5px] text-amber-200">
              <p className="mb-1 flex items-center gap-1.5 font-semibold"><AlertTriangle className="h-3.5 w-3.5" /> Revisar antes de publicar</p>
              <ul className="list-disc space-y-0.5 pl-5">{nota.alertas.map((a, i) => <li key={i}>{a}</li>)}</ul>
            </div>
          )}

          <div className="segmented" role="group">
            {(['previa', 'editar'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)} className="px-3 text-xs font-semibold">
                {v === 'previa' ? <><Eye className="h-3.5 w-3.5" /> Vista previa</> : <><Pencil className="h-3.5 w-3.5" /> Editar</>}
              </button>
            ))}
          </div>

          {vista === 'previa' ? (
            <div>
              <h2 className="text-[22px] font-extrabold leading-tight tracking-tight text-white">{titulo}</h2>
              {bajada && <p className="mt-2 text-[15px] text-zinc-400">{bajada}</p>}
              <div className="mt-4"><Markdown texto={cuerpo} /></div>
              {nota.faqs.length > 0 && (
                <div className="mt-5 space-y-2 border-t border-white/5 pt-4">
                  <p className="eyebrow">Preguntas frecuentes</p>
                  {nota.faqs.map((f, i) => (
                    <div key={i}><p className="text-[13.5px] font-semibold text-zinc-100">{f.q}</p><p className="text-[13px] text-zinc-400">{f.a}</p></div>
                  ))}
                </div>
              )}
              {nota.fuentes.length > 0 && (
                <p className="mt-4 text-[12px] text-zinc-500">Fuentes: {nota.fuentes.map((f) => `${f.norma}${f.articulo ? ` ${f.articulo}` : ''}`).join(' · ')}</p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <input value={titulo} onChange={(e) => setTitulo(e.target.value)} disabled={soloLectura} className="field text-[15px] font-bold" />
              <textarea value={bajada} onChange={(e) => setBajada(e.target.value)} disabled={soloLectura} rows={2} className="field text-[13.5px]" placeholder="Bajada" />
              <select value={area} onChange={(e) => setArea(e.target.value)} disabled={soloLectura} className="field text-[13px]">
                <option value="">Sin área</option>
                {AREAS_WEB.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
              <textarea value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} disabled={soloLectura} rows={22} className="field font-mono text-[12.5px] leading-relaxed" />
              <p className="text-[11px] text-zinc-500">Formato: "## " para subtítulos, "- " para listas, **negrita**. Párrafos separados por una línea en blanco.</p>
            </div>
          )}

          {!soloLectura && nota.estado !== 'descartada' && (
            <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.02] p-3">
              <p className="text-[12px] font-semibold text-zinc-300">Pedir una corrección a la IA</p>
              <textarea value={correccion} onChange={(e) => setCorreccion(e.target.value)} rows={2} className="field text-[13px]"
                placeholder="Ej: más corta, sin tecnicismos, agregá qué pasa si el empleador no paga" />
              <button type="button" disabled={ia.isPending || correccion.trim().length < 3}
                onClick={() => ia.mutate({ modo: 'corregir', nota_id: nota.id, instrucciones: correccion.trim() }, {
                  onSuccess: () => { toast.success('Nota corregida', 'También te llegó por Telegram'); setCorreccion(''); onClose() },
                  onError: (e) => toast.error('No se pudo corregir', e instanceof Error ? e.message : undefined),
                })}
                className="btn btn-ghost btn-sm">
                {ia.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {ia.isPending ? 'Corrigiendo… (1 o 2 minutos)' : 'Corregir con IA'}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/5 px-5 py-3">
          {nota.estado !== 'descartada' && !publicada && (
            <button type="button" onClick={() => accion({ estado: 'descartada' }, 'Nota descartada').then(onClose)} className="btn btn-ghost btn-sm text-rose-300">
              <Trash2 className="h-3.5 w-3.5" /> Descartar
            </button>
          )}
          {nota.estado === 'descartada' && (
            <button type="button" onClick={() => accion({ estado: 'borrador' }, 'Nota recuperada')} className="btn btn-ghost btn-sm">
              <Undo2 className="h-3.5 w-3.5" /> Recuperar
            </button>
          )}
          {cambios && !soloLectura && (
            <button type="button" disabled={guardar.isPending} onClick={() => accion(datos, 'Cambios guardados')} className="btn btn-ghost btn-sm">
              Guardar cambios
            </button>
          )}
          {!publicada && nota.estado !== 'descartada' && (
            <button type="button" disabled={ia.isPending} onClick={() => ia.mutate({ modo: 'enviar', nota_id: nota.id }, {
              onSuccess: (r) => toast.success(r.enviada ? 'Te la mandé por Telegram' : 'No se pudo mandar por Telegram'),
              onError: (e) => toast.error('No se pudo mandar', e instanceof Error ? e.message : undefined),
            })} className="btn btn-ghost btn-sm">
              <Send className="h-3.5 w-3.5" /> Mandar a Telegram
            </button>
          )}
          {puedeAprobar && publicada && (
            <button type="button" onClick={() => accion({ estado: 'en_aprobacion' }, 'Nota despublicada')} className="btn btn-ghost btn-sm">
              <Undo2 className="h-3.5 w-3.5" /> Despublicar
            </button>
          )}
          {puedeAprobar && !publicada && nota.estado !== 'descartada' && (
            <button type="button" disabled={guardar.isPending} onClick={() => accion({ ...datos, estado: 'publicada' }, 'Publicada en la web').then(onClose)} className="btn btn-primary btn-sm">
              <CheckCircle2 className="h-3.5 w-3.5" /> Publicar
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function NotasWebPanel({ puedeAprobar, notaInicial }: { puedeAprobar: boolean; notaInicial?: string | null }) {
  const { data: notas = [], isLoading } = useWebNotas()
  const ia = useNotasIA()
  const [abierta, setAbierta] = useState<string | null>(notaInicial ?? null)
  const [tema, setTema] = useState('')
  const [verDescartadas, setVerDescartadas] = useState(false)
  useEffect(() => { if (notaInicial) setAbierta(notaInicial) }, [notaInicial])

  const orden: EstadoNota[] = ['en_aprobacion', 'borrador', 'publicada', 'descartada']
  const visibles = notas
    .filter((n) => verDescartadas || n.estado !== 'descartada')
    .sort((a, b) => orden.indexOf(a.estado) - orden.indexOf(b.estado) || b.updated_at.localeCompare(a.updated_at))
  const nota = notas.find((n) => n.id === abierta)

  const generar = () => ia.mutate({ modo: 'generar', ...(tema.trim().length >= 10 ? { tema: tema.trim() } : {}) }, {
    onSuccess: (r) => { toast.success(r.mensaje ?? `Nota lista: ${r.titulo ?? ''}`, r.enviada ? 'También te llegó por Telegram para aprobar' : undefined); setTema('') },
    onError: (e) => toast.error('No se pudo redactar', e instanceof Error ? e.message : undefined),
  })

  return (
    <div className="space-y-3">
      <div className="app-card space-y-2 p-4">
        <p className="text-[13px] text-zinc-400">
          Notas cortas para <span className="font-semibold text-zinc-200">marcorossi.com.ar/notas</span>, ancladas en la normativa del estudio. Te llegan por Telegram para publicar, corregir o descartar; nada sale sin tu aprobación.
          Dos por semana se redactan solas (lunes y jueves) si no hay otra esperando.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={tema} onChange={(e) => setTema(e.target.value)} className="field flex-1 text-[13px]"
            placeholder="Tema (opcional). Ej: qué hacer si la ART rechaza un accidente in itinere" />
          <button type="button" onClick={generar} disabled={ia.isPending} className="btn btn-primary">
            {ia.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {ia.isPending ? 'Redactando… (1 o 2 min)' : tema.trim().length >= 10 ? 'Redactar nota' : 'Redactar la próxima'}
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>
      ) : visibles.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center text-sm text-zinc-500">
          Todavía no hay notas. Redactá la primera o esperá la del lunes.
        </p>
      ) : visibles.map((n) => (
        <button key={n.id} type="button" onClick={() => setAbierta(n.id)} className="app-card block w-full px-4 py-3.5 text-left sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn(TAG, ESTADO_CLS[n.estado])}>{ESTADO_NOTA_LABEL[n.estado]}</span>
            {n.alertas.length > 0 && n.estado !== 'publicada' && (
              <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-400"><AlertTriangle className="h-3 w-3" /> {n.alertas.length} para revisar</span>
            )}
            {n.area && <span className="text-[11px] text-zinc-500">{AREAS_WEB.find((a) => a.value === n.area)?.label}</span>}
          </div>
          <p className="mt-1.5 text-[14px] font-bold leading-snug tracking-tight text-white">{n.titulo}</p>
          {n.bajada && <p className="mt-0.5 line-clamp-2 text-[13px] text-zinc-400">{n.bajada}</p>}
          <p className="mt-1 text-[11.5px] tabular-nums text-zinc-500">
            {n.estado === 'publicada' && n.publicada_at ? `Publicada el ${fecha(n.publicada_at)}` : `Actualizada el ${fecha(n.updated_at)}`}
          </p>
        </button>
      ))}
      {notas.some((n) => n.estado === 'descartada') && (
        <button type="button" onClick={() => setVerDescartadas(!verDescartadas)} className="text-[12px] text-zinc-500 hover:text-zinc-300">
          {verDescartadas ? 'Ocultar descartadas' : 'Ver descartadas'}
        </button>
      )}

      {nota && <Editor key={nota.id + nota.updated_at} nota={nota} puedeAprobar={puedeAprobar} onClose={() => setAbierta(null)} />}
    </div>
  )
}
