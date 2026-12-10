// Guías para descargar: «comentá DIGITAL y te la mando». Se piden acá o por el bot (/guia …); antes de escribir, la IA
// le hace a Marco unas preguntas (guia-entrevistas.tsx); después las redacta con su criterio y la normativa de la base,
// la fábrica dibuja las páginas con el diseño del estudio y llegan a Marco por Telegram.
// Publicadas, quedan en marcorossi.com.ar/guias y ManyChat manda el link a quien comenta la palabra clave.
import { useState } from 'react'
import { BookOpenText, ExternalLink, FileDown, Loader2, MessageCircle, PenLine, Send, Trash2, X } from 'lucide-react'
import { toast } from '@/stores/toast-store'
import { useAuth } from '@/hooks/use-auth'
import { type EstadoGuia, useGuiaIA, useGuias, urlGuia, webGuia, type WebGuia } from '@/hooks/use-guias'
import { cn } from '@/lib/utils'
import { EntrevistasGuia } from './guia-entrevistas'

const ESTADO: Record<EstadoGuia, { label: string; clase: string }> = {
  armando: { label: 'Armándose', clase: 'bg-amber-500/15 text-amber-800 dark:text-amber-300' },
  en_aprobacion: { label: 'Para revisar', clase: 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-300' },
  publicada: { label: 'Publicada', clase: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300' },
  descartada: { label: 'Descartada', clase: 'bg-zinc-500/15 text-zinc-600' },
  error: { label: 'Con problemas', clase: 'bg-red-500/15 text-red-700 dark:text-red-300' },
}

export function GuiasPanel() {
  const { data: guias = [], isLoading } = useGuias()
  const ia = useGuiaIA()
  const { profile } = useAuth()
  const esMarco = !!(profile as { editorial_aprueba?: boolean } | null)?.editorial_aprueba
  const [tema, setTema] = useState('')
  const [publico, setPublico] = useState<'clientes' | 'colegas'>('clientes')
  const [clave, setClave] = useState('')
  const [sinPreguntas, setSinPreguntas] = useState(false)

  const pedir = () => {
    if (tema.trim().length < 10) { toast.error('Contá de qué es la guía (al menos una frase)'); return }
    ia.mutate({ modo: 'guia_generar', tema: tema.trim(), publico, palabra_clave: clave.trim() || undefined, sin_preguntas: sinPreguntas }, {
      onSuccess: (r) => {
        toast.success(r.preguntas?.length
          ? `Te hice ${r.preguntas.length} preguntas: contestalas acá abajo o por Telegram y la escribo.`
          : 'La escribo. Te llega por Telegram para revisar en unos minutos.')
        setTema(''); setClave('')
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo'),
    })
  }

  const [corrigiendo, setCorrigiendo] = useState<string | null>(null)
  const [descartando, setDescartando] = useState<string | null>(null)
  const accion = (g: WebGuia, modo: 'guia_enviar' | 'guia_publicar' | 'guia_descartar' | 'guia_redibujar', ok: string, extra: Record<string, string> = {}) =>
    ia.mutate({ modo, guia_id: g.id, ...extra }, {
      onSuccess: () => toast.success(ok),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo'),
    })

  return (
    <div className="space-y-6">
      <section className="app-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <BookOpenText className="h-5 w-5 text-[var(--brand-accent)]" />
          <h2 className="text-sm font-bold">Nueva guía para descargar</h2>
        </div>
        <p className="mb-4 text-xs text-zinc-500">
          Corta, precisa y con ejemplos prácticos, jurídica o de legaltech. Antes de escribirla, la IA te hace unas preguntas
          para que salga con tu mirada; después la escribe con tus respuestas y la normativa cargada, se dibuja con el diseño
          del estudio y te llega por Telegram para aprobar. Publicada, queda en la web y su palabra se activa en «Palabras clave»:
          quien la comenta la recibe por privado.
        </p>
        <div className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
          <textarea
            value={tema} onChange={(e) => setTema(e.target.value)} rows={2} className="field"
            placeholder="De qué es: «cómo impugnar una pericia», «extraer con NotebookLM y procesar con Claude», «una calculadora de indemnizaciones con vibecoding»…"
          />
          <div className="segmented inline-flex h-fit">
            {(['clientes', 'colegas'] as const).map((p) => (
              <button key={p} onClick={() => setPublico(p)} aria-pressed={publico === p} className="px-3 text-xs font-semibold">
                Para {p}
              </button>
            ))}
          </div>
          <input
            value={clave} onChange={(e) => setClave(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15))}
            className="field h-fit w-40" placeholder="Palabra (opcional)" aria-label="Palabra clave"
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
          <label className="mr-auto inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            <input type="checkbox" checked={sinPreguntas} onChange={(e) => setSinPreguntas(e.target.checked)} />
            Sin preguntas: escribirla directo
          </label>
          <button onClick={pedir} disabled={ia.isPending} className="btn btn-primary">
            {ia.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpenText className="h-4 w-4" />} Armar la guía
          </button>
        </div>
      </section>

      <EntrevistasGuia />

      {isLoading ? (
        <p className="text-sm text-zinc-500">Cargando…</p>
      ) : guias.length === 0 ? (
        <p className="text-sm text-zinc-500">Todavía no hay guías. También podés pedirlas por el bot: /guia para colegas cómo impugnar una pericia, clave PERICIA</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {guias.map((g) => {
            const est = ESTADO[g.estado]
            const portada = g.imagenes[0] ? urlGuia(g.imagenes[0]) : null
            return (
              <article key={g.id} className="app-card overflow-hidden">
                <div className="aspect-[4/5] max-h-64 w-full overflow-hidden bg-[var(--brand-navy)]">
                  {portada
                    ? <img src={portada} alt={`Portada de ${g.titulo}`} className="h-full w-full object-cover object-top" loading="lazy" />
                    : <div className="flex h-full items-center justify-center text-xs text-white/70">{g.estado === 'armando' ? 'Dibujando las páginas…' : 'Sin páginas'}</div>}
                </div>
                <div className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', est.clase)}>{est.label}</span>
                    <span className="rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold tracking-wide">{g.palabra_clave}</span>
                    <span className="text-[11px] text-zinc-500">Para {g.publico}</span>
                    {g.pedidos > 0 && (
                      <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums text-zinc-600">
                        <MessageCircle className="h-3.5 w-3.5" /> {g.pedidos} {g.pedidos === 1 ? 'pedido' : 'pedidos'}
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-bold leading-snug">{g.titulo}</h3>
                  {g.estado === 'error' && g.error && <p className="text-xs text-red-600">{g.error}</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {g.estado === 'publicada' && (
                      <a href={webGuia(g.slug)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                        <ExternalLink className="h-3.5 w-3.5" /> En la web
                      </a>
                    )}
                    {g.pdf_path && (
                      <a href={urlGuia(g.pdf_path)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                        <FileDown className="h-3.5 w-3.5" /> PDF
                      </a>
                    )}
                    {g.estado === 'en_aprobacion' && (
                      <button onClick={() => accion(g, 'guia_enviar', 'Te la mandé por Telegram')} disabled={ia.isPending} className="btn btn-ghost btn-sm">
                        <Send className="h-3.5 w-3.5" /> A Telegram
                      </button>
                    )}
                    {g.estado === 'en_aprobacion' && esMarco && (
                      <button onClick={() => accion(g, 'guia_publicar', 'Publicada. El carrusel que la anuncia quedó en Para revisar.')} disabled={ia.isPending} className="btn btn-primary btn-sm">
                        Publicar
                      </button>
                    )}
                    {g.estado === 'error' && (
                      <button onClick={() => accion(g, 'guia_redibujar', 'Se vuelve a dibujar')} disabled={ia.isPending} className="btn btn-ghost btn-sm">
                        Reintentar
                      </button>
                    )}
                    {(g.estado === 'en_aprobacion' || (g.estado === 'publicada' && esMarco)) && (
                      <button onClick={() => { setCorrigiendo(corrigiendo === g.id ? null : g.id); setDescartando(null) }} aria-expanded={corrigiendo === g.id}
                        disabled={ia.isPending} className="btn btn-ghost btn-sm">
                        <PenLine className="h-3.5 w-3.5" /> Corregir
                      </button>
                    )}
                    {(g.estado !== 'publicada' || esMarco) && (
                      <button onClick={() => { setDescartando(descartando === g.id ? null : g.id); setCorrigiendo(null) }} aria-expanded={descartando === g.id}
                        disabled={ia.isPending} className="btn btn-ghost btn-sm text-red-600">
                        <Trash2 className="h-3.5 w-3.5" /> Descartar
                      </button>
                    )}
                  </div>
                  {corrigiendo === g.id && (
                    <CorregirGuia g={g} ocupado={ia.isPending} onCerrar={() => setCorrigiendo(null)}
                      onEnviar={(instrucciones) => ia.mutate({ modo: 'guia_corregir', guia_id: g.id, instrucciones }, {
                        onSuccess: () => { toast.success('La reescribo con tus cambios y la vuelvo a dibujar. Te llega por Telegram.'); setCorrigiendo(null) },
                        onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo corregir'),
                      })} />
                  )}
                  {descartando === g.id && (
                    <div className="space-y-2 rounded-xl border border-red-500/30 bg-red-500/[0.04] p-3">
                      <p className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-200">
                        {g.estado === 'publicada' ? 'Sale de la web. ' : ''}¿Por qué la descartás? Las próximas guías lo tienen en cuenta.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {MOTIVOS_GUIA.map((m) => (
                          <button key={m} type="button" disabled={ia.isPending}
                            onClick={() => { accion(g, 'guia_descartar', 'Descartada', { motivo: m }); setDescartando(null) }}
                            className="rounded-full border border-zinc-300 px-2.5 py-1 text-[12px] font-semibold text-zinc-800 hover:bg-zinc-100 dark:border-white/15 dark:text-zinc-100 dark:hover:bg-white/10">
                            {m}
                          </button>
                        ))}
                        <button type="button" onClick={() => setDescartando(null)} className="rounded-full px-2.5 py-1 text-[12px] text-zinc-500 hover:underline">Cancelar</button>
                      </div>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

const MOTIVOS_GUIA = ['El tema', 'El texto', 'Las imágenes', 'Repetida', 'No es el momento', 'Otro']

/**
 * Cómo se llama cada página dibujada de la guía. Las imágenes son: portada, las páginas que escribió la IA (`paginas`),
 * el cierre y la página del anuncio; `paginas` no trae portada, cierre ni anuncio.
 */
export function nombresDePaginas(paginas: { tipo: string; titulo?: string }[] | null | undefined, imagenes: number): string[] {
  const ps = paginas ?? []
  const total = Math.max(imagenes, ps.length + 1)
  return Array.from({ length: total }, (_, i) => {
    if (i === 0) return 'Portada'
    const p = ps[i - 1]
    if (p) return p.titulo ? `${i + 1}. ${p.titulo}` : `Página ${i + 1}`
    if (i === ps.length + 1) return 'Cierre'
    if (i === ps.length + 2) return 'Anuncio'
    return `Página ${i + 1}`
  })
}

/** Corregir la guía entera o una página: la IA la reescribe (guia_corregir) y se vuelve a dibujar. */
function CorregirGuia({ g, ocupado, onEnviar, onCerrar }: { g: WebGuia; ocupado: boolean; onEnviar: (instrucciones: string) => void; onCerrar: () => void }) {
  const [pagina, setPagina] = useState<number | null>(null)
  const [texto, setTexto] = useState('')
  const nombres = nombresDePaginas(g.paginas, g.imagenes.length)
  const enviar = () => {
    const t = texto.trim()
    if (t.length < 3) { toast.error('Contá qué cambiar'); return }
    onEnviar(pagina === null ? t
      : `Cambiá solo la página ${pagina + 1} («${nombres[pagina]}»); el resto queda igual. ${t}`)
  }
  return (
    <div className="space-y-2 rounded-xl border border-cyan-500/40 p-3">
      <div className="flex items-center justify-between">
        <p className="text-[12.5px] font-semibold text-zinc-800 dark:text-zinc-200">¿Qué cambio?</p>
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="rounded-lg p-1 hover:bg-zinc-100 dark:hover:bg-white/10"><X className="h-4 w-4" /></button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="radiogroup" aria-label="Qué parte">
        <button type="button" role="radio" aria-checked={pagina === null} onClick={() => setPagina(null)}
          className={cn('flex-none rounded-lg border px-2.5 py-1 text-[12px] font-semibold',
            pagina === null ? 'border-cyan-500 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200' : 'border-zinc-300 text-zinc-700 dark:border-white/15 dark:text-zinc-300')}>
          Toda la guía
        </button>
        {nombres.map((_, i) => (
          <button key={i} type="button" role="radio" aria-checked={pagina === i} onClick={() => setPagina(i)}
            title={nombres[i]}
            className={cn('w-16 flex-none overflow-hidden rounded-lg border text-left',
              pagina === i ? 'border-cyan-500 ring-2 ring-cyan-500/40' : 'border-zinc-300 dark:border-white/15')}>
            {g.imagenes[i] ? <img src={urlGuia(g.imagenes[i])} alt="" className="aspect-[4/5] w-full object-cover" loading="lazy" />
              : <span className="block aspect-[4/5] bg-zinc-200 dark:bg-white/10" />}
            <span className="block truncate px-1 py-0.5 text-[10px] text-zinc-600 dark:text-zinc-400">{nombres[i]}</span>
          </button>
        ))}
      </div>
      <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3}
        aria-label={pagina === null ? 'Qué cambiar en la guía' : `Qué cambiar en ${nombres[pagina]}`}
        placeholder={pagina === null ? 'Ej.: más corta, sumá un ejemplo de WhatsApp, sacá la comparativa…' : 'Ej.: el paso 2 dice mal el plazo; son 5 días hábiles'}
        className="w-full rounded-lg border border-zinc-300 bg-transparent px-2.5 py-2 text-[13px] dark:border-white/15" />
      <button type="button" onClick={enviar} disabled={ocupado} className="btn btn-primary btn-sm">
        {ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PenLine className="h-3.5 w-3.5" />}
        {pagina === null ? 'Reescribir la guía' : 'Reescribir esa página'}
      </button>
    </div>
  )
}
