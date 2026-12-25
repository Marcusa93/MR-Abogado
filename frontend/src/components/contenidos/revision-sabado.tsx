import { agruparVersiones } from '@/components/contenidos/para-revisar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive, ArrowLeft, ArrowRight, BookOpenText, CalendarCheck, CheckCircle2, Edit2, ExternalLink, Keyboard, Linkedin, Loader2,
  PartyPopper, Sparkles, X,
} from 'lucide-react'
import { useUpdateContenido, type Contenido } from '@/hooks/use-contenidos'
import { usePropuestasContenido, type PropuestaContenido } from '@/hooks/use-propuestas'
import { useGuiaIA, useGuias, urlGuia, type WebGuia } from '@/hooks/use-guias'
import { TarjetaPropuesta, type AccionesPropuesta } from '@/components/contenidos/propuestas'
import { useGuionesVideo } from '@/components/contenidos/guiones-video'
import { MediaContenido } from '@/components/contenidos/reels'
import { EditarConIA } from '@/components/contenidos/editar-con-ia'
import { aprobarLinkedin, diaPara, hoyAR, ocupadosDesde, tipoDe } from '@/components/contenidos/para-revisar'
import { toast } from '@/stores/toast-store'
import { pedirMotivoDescarte } from '@/lib/contenidos/motivo-descarte'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Modo sábado: todo lo que espera el OK de Marco, de a una tarjeta y en orden: propuestas (feed e historias), piezas
// listas, posts de LinkedIn y guías. Aprobar, corregir (a mano o con IA), descartar o saltar, también con el teclado
// (A, D, flechas). Lo aprobado hace lo mismo que en el resto de la app: las propuestas van a la cola de la fábrica,
// las piezas a su día libre, LinkedIn a su día hábil y la guía se publica en la web.
// ─────────────────────────────────────────────────────────────────────────────

type Tipo = 'propuesta' | 'pieza' | 'linkedin' | 'guia'
type Item = { tipo: Tipo; id: string }
type Decision = 'aprobada' | 'descartada' | 'salteada'

const ETIQUETA: Record<Tipo, string> = { propuesta: 'Propuesta', pieza: 'Pieza lista', linkedin: 'LinkedIn', guia: 'Guía' }

const pendientesDe = (contenidos: Contenido[], propuestas: PropuestaContenido[], guias: WebGuia[]): Item[] => {
  const vivos = contenidos.filter((c) => c.estado !== 'archivado' && c.estado !== 'publicado' && !c.instagram_media_id)
  const porFecha = <T extends { publicar_el: string | null }>(a: T, b: T) => (a.publicar_el ?? '9999').localeCompare(b.publicar_el ?? '9999')
  return [
    ...propuestas.filter((p) => p.estado === 'propuesta')
      .sort((a, b) => Number(a.formato === 'historia') - Number(b.formato === 'historia') || porFecha(a, b)
        || (a.publicar_hora ?? '').localeCompare(b.publicar_hora ?? ''))
      .map((p) => ({ tipo: 'propuesta' as const, id: p.id })),
    // Una por pieza: de las versiones repetidas, solo la más nueva (las demás se archivan desde su tarjeta).
    ...agruparVersiones(vivos.filter((c) => c.categoria === 'instagram' && c.reel_estado === 'listo' && (c.estado === 'borrador' || c.estado === 'en_revision')))
      .map((g) => g.pieza).sort(porFecha).map((c) => ({ tipo: 'pieza' as const, id: c.id })),
    ...vivos.filter((c) => c.categoria === 'facebook' && c.estado === 'en_revision').sort(porFecha).map((c) => ({ tipo: 'pieza' as const, id: c.id })),
    ...vivos.filter((c) => c.categoria === 'linkedin' && c.estado === 'en_revision')
      .sort(porFecha).map((c) => ({ tipo: 'linkedin' as const, id: c.id })),
    ...guias.filter((g) => g.estado === 'en_aprobacion').map((g) => ({ tipo: 'guia' as const, id: g.id })),
  ]
}

/** El botón de entrada, arriba de «Para revisar»: cuántas decisiones esperan. */
export function EntradaModoSabado({ contenidos, onAbrir }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void }) {
  const { data: propuestas = [] } = usePropuestasContenido()
  const { data: guias = [] } = useGuias()
  const [abierto, setAbierto] = useState(false)
  const items = useMemo(() => pendientesDe(contenidos, propuestas, guias), [contenidos, propuestas, guias])
  const cuenta = (t: Tipo) => items.filter((i) => i.tipo === t).length
  const { data: guiones = [] } = useGuionesVideo()
  const nGuiones = guiones.filter((g) => g.estado === 'esperando').length
  const total = items.length + nGuiones
  const partes = [
    ...(nGuiones ? [`${nGuiones} ${nGuiones === 1 ? 'guion de video' : 'guiones de video'}`] : []),
    ...(['propuesta', 'pieza', 'linkedin', 'guia'] as Tipo[])
      .filter((t) => cuenta(t) > 0)
      .map((t) => `${cuenta(t)} ${t === 'propuesta' ? 'ideas' : t === 'pieza' ? 'piezas para programar' : t === 'linkedin' ? 'de LinkedIn' : 'guías'}`),
  ]

  return (
    <>
      <section className={cn('flex flex-wrap items-center gap-3 rounded-2xl border p-4',
        total ? 'border-cyan-500/30 bg-cyan-500/[0.05]' : 'border-emerald-500/25 bg-emerald-500/[0.05]')}>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-white">
            {total ? `${total} ${total === 1 ? 'cosa espera' : 'cosas esperan'} tu OK` : 'Estás al día'}
          </h2>
          <p className="text-[12px] text-zinc-600 dark:text-zinc-400">
            {total ? `${partes.join(', ')}.${items.length ? ' Revisalas de a una, con el teclado si querés.' : ''}` : 'Nada espera tu OK. Las propuestas nuevas llegan los sábados a la mañana.'}
          </p>
        </div>
        {items.length > 0 && (
          <button type="button" onClick={() => setAbierto(true)} className="btn btn-primary">
            <Sparkles className="h-4 w-4" /> Revisar de a una
          </button>
        )}
      </section>
      {abierto && (
        <ModoSabado inicial={items} contenidos={contenidos} propuestas={propuestas} guias={guias}
          onAbrir={onAbrir} onClose={() => setAbierto(false)} />
      )}
    </>
  )
}

function ModoSabado({ inicial, contenidos, propuestas, guias, onAbrir, onClose }: {
  inicial: Item[]
  contenidos: Contenido[]
  propuestas: PropuestaContenido[]
  guias: WebGuia[]
  onAbrir: (c: Contenido) => void
  onClose: () => void
}) {
  // La lista se congela al abrir: lo decidido no desaparece de golpe y se puede volver atrás.
  const [items] = useState(inicial)
  const [i, setI] = useState(0)
  const [decisiones, setDecisiones] = useState<Record<string, Decision>>({})
  const acciones = useRef<AccionesPropuesta | null>(null)

  const actual = items[i]
  const decididas = Object.values(decisiones).filter((d) => d !== 'salteada').length
  const faltan = items.length - decididas
  const terminado = i >= items.length

  const avanzar = () => setI((n) => Math.min(n + 1, items.length))
  const decidir = (id: string, d: Decision) => {
    setDecisiones((prev) => ({ ...prev, [id]: d }))
    avanzar()
  }
  const saltar = () => {
    if (actual && !decisiones[actual.id]) setDecisiones((prev) => ({ ...prev, [actual.id]: 'salteada' }))
    avanzar()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return }
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (document.querySelector('[data-dialogo-contenido]')) return
      const k = e.key.toLowerCase()
      if (k === 'arrowright' || k === 's') { e.preventDefault(); saltar() }
      else if (k === 'arrowleft') { e.preventDefault(); setI((n) => Math.max(n - 1, 0)) }
      else if (k === 'a') { e.preventDefault(); acciones.current?.aprobar() }
      else if (k === 'd') { e.preventDefault(); acciones.current?.descartar() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Cada tarjeta registra sus acciones al montarse; al cambiar de tarjeta se limpian.
  useEffect(() => { acciones.current = null }, [i])
  const registrar = (a: AccionesPropuesta) => { acciones.current = a }

  const resumen = {
    aprobadas: Object.values(decisiones).filter((d) => d === 'aprobada').length,
    descartadas: Object.values(decisiones).filter((d) => d === 'descartada').length,
    salteadas: items.length - decididas,
  }

  let tarjeta: React.ReactNode = null
  if (actual && decisiones[actual.id] && decisiones[actual.id] !== 'salteada') {
    tarjeta = <YaDecidida decision={decisiones[actual.id]} onSeguir={avanzar} />
  } else if (actual?.tipo === 'propuesta') {
    const p = propuestas.find((x) => x.id === actual.id)
    tarjeta = p && p.estado === 'propuesta'
      ? <ul><TarjetaPropuesta key={p.id} p={p} sabado registrar={registrar} onDecidida={(a) => decidir(p.id, a)} /></ul>
      : <YaDecidida decision="aprobada" fuera onSeguir={avanzar} />
  } else if (actual?.tipo === 'pieza' || actual?.tipo === 'linkedin') {
    const c = contenidos.find((x) => x.id === actual.id)
    tarjeta = c
      ? <TarjetaContenido key={c.id} c={c} registrar={registrar} onAbrir={onAbrir} onDecidida={(a) => decidir(c.id, a)} />
      : <YaDecidida decision="aprobada" fuera onSeguir={avanzar} />
  } else if (actual?.tipo === 'guia') {
    const g = guias.find((x) => x.id === actual.id)
    tarjeta = g && g.estado === 'en_aprobacion'
      ? <TarjetaGuia key={g.id} g={g} registrar={registrar} onDecidida={(a) => decidir(g.id, a)} />
      : <YaDecidida decision="aprobada" fuera onSeguir={avanzar} />
  }

  return (
    <div className="fixed inset-0 z-[45] flex flex-col bg-zinc-50/[0.98] backdrop-blur-sm dark:bg-[#0f141b]/[0.98]" role="dialog" aria-modal="true" aria-label="Revisión del sábado">
      <header className="border-b border-zinc-200 bg-white px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] dark:border-white/10 dark:bg-[var(--card)]">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-zinc-900 dark:text-white">
              {terminado ? 'Listo' : `${Math.min(i + 1, items.length)} de ${items.length}`}
              {actual && !terminado && <span className="ml-2 font-semibold text-cyan-700 dark:text-cyan-300">{ETIQUETA[actual.tipo]}</span>}
            </p>
            <p className="text-[11.5px] text-zinc-500">{faltan > 0 ? `Te ${faltan === 1 ? 'falta' : 'faltan'} ${faltan}` : 'Revisaste todo'}</p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm" aria-label="Cerrar la revisión">
            <X className="h-4 w-4" /> Cerrar
          </button>
        </div>
        <div className="mx-auto mt-2 flex max-w-3xl gap-0.5" aria-hidden>
          {items.map((it, n) => {
            const d = decisiones[it.id]
            return (
              <button key={it.id} type="button" tabIndex={-1} onClick={() => setI(n)} title={`${n + 1}: ${ETIQUETA[it.tipo]}`}
                className={cn('h-1.5 flex-1 rounded-full transition-colors',
                  d === 'aprobada' ? 'bg-emerald-500' : d === 'descartada' ? 'bg-zinc-400 dark:bg-zinc-600' : d === 'salteada' ? 'bg-amber-400' : 'bg-zinc-200 dark:bg-white/10',
                  n === i && 'ring-2 ring-cyan-500 ring-offset-1 ring-offset-white dark:ring-offset-[var(--card)]')} />
            )
          })}
        </div>
      </header>

      <main className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4 sm:py-5">
        <div className="mx-auto max-w-3xl">
          {terminado ? (
            <div className="app-card flex flex-col items-center gap-3 p-8 text-center">
              <PartyPopper className="h-8 w-8 text-[var(--brand-accent)]" />
              <h2 className="text-lg font-bold text-zinc-900 dark:text-white">Revisión terminada</h2>
              <p className="text-[13px] text-zinc-600 dark:text-zinc-300">
                {resumen.aprobadas} aprobadas · {resumen.descartadas} descartadas{resumen.salteadas > 0 ? ` · ${resumen.salteadas} para después` : ''}
              </p>
              <p className="max-w-md text-[12px] text-zinc-500">
                Las propuestas aprobadas se arman de a poco y cada una sale en su día; las piezas y los posts ya quedaron programados.
              </p>
              <div className="flex gap-2">
                {resumen.salteadas > 0 && (
                  <button type="button" onClick={() => setI(items.findIndex((it) => !decisiones[it.id] || decisiones[it.id] === 'salteada'))} className="btn btn-secondary btn-sm">
                    Ver las que salteé
                  </button>
                )}
                <button type="button" onClick={onClose} className="btn btn-primary btn-sm">Cerrar</button>
              </div>
            </div>
          ) : tarjeta}
        </div>
      </main>

      {!terminado && (
        <footer className="border-t border-zinc-200 bg-white px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] dark:border-white/10 dark:bg-[var(--card)] sm:px-4">
          <div className="mx-auto flex max-w-3xl items-center gap-2 sm:flex-wrap">
            <button type="button" onClick={() => setI((n) => Math.max(n - 1, 0))} disabled={i === 0} className="btn btn-ghost btn-sm" aria-label="Anterior">
              <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">Anterior</span>
            </button>
            <button type="button" onClick={saltar} className="btn btn-ghost btn-sm">
              Después <ArrowRight className="h-4 w-4" />
            </button>
            {/* En el celular, aprobar y descartar quedan a mano abajo (en la tarjeta están al final del texto). */}
            <div className="ml-auto flex gap-2 sm:hidden">
              <button type="button" onClick={() => acciones.current?.descartar()} className="btn btn-ghost btn-sm text-red-600">Descartar</button>
              <button type="button" onClick={() => acciones.current?.aprobar()} className="btn btn-primary btn-sm">Aprobar</button>
            </div>
            <p className="ml-auto hidden items-center gap-1.5 text-[11px] text-zinc-500 sm:flex">
              <Keyboard className="h-3.5 w-3.5" /> A aprobar · D descartar · → después · ← anterior · Esc cerrar
            </p>
          </div>
        </footer>
      )}
    </div>
  )
}

function YaDecidida({ decision, fuera = false, onSeguir }: { decision: Decision; fuera?: boolean; onSeguir: () => void }) {
  return (
    <div className="app-card flex flex-col items-center gap-3 p-8 text-center">
      <CheckCircle2 className="h-6 w-6 text-emerald-600" />
      <p className="text-[13px] text-zinc-700 dark:text-zinc-300">
        {fuera ? 'Esta ya se resolvió (desde Telegram o desde otra pantalla).' : decision === 'aprobada' ? 'Aprobada.' : 'Descartada.'}
      </p>
      <button type="button" onClick={onSeguir} className="btn btn-primary btn-sm">Siguiente <ArrowRight className="h-4 w-4" /></button>
    </div>
  )
}

/** Pieza lista o post de LinkedIn: el texto se corrige ahí mismo (a mano o con IA) y se guarda al aprobar. */
function TarjetaContenido({ c, registrar, onAbrir, onDecidida }: {
  c: Contenido
  registrar: (a: AccionesPropuesta) => void
  onAbrir: (c: Contenido) => void
  onDecidida: (a: 'aprobada' | 'descartada') => void
}) {
  const qc = useQueryClient()
  const actualizar = useUpdateContenido()
  const [cuerpo, setCuerpo] = useState(c.cuerpo ?? '')
  const [hashtags, setHashtags] = useState(c.hashtags ?? '')
  const [trabajando, setTrabajando] = useState(false)
  const esLinkedin = c.categoria === 'linkedin'
  const esFacebook = c.categoria === 'facebook'
  const cambiado = cuerpo !== (c.cuerpo ?? '') || hashtags !== (c.hashtags ?? '')

  const guardarTexto = async () => {
    if (!cambiado) return
    await actualizar.mutateAsync({ id: c.id, cuerpo, hashtags: hashtags || null })
  }
  const aprobar = async () => {
    if (trabajando) return
    setTrabajando(true)
    try {
      await guardarTexto()
      if (esLinkedin) {
        const r = await aprobarLinkedin(c.id)
        toast.success(`Aprobado: sale el ${r.fecha ? formatDate(r.fecha) : 'próximo día hábil'} a las ${r.hora ?? '09:00'}.`)
        qc.invalidateQueries({ queryKey: ['contenidos'] })
      } else if (esFacebook) {
        // Facebook diario: ya tiene su día y su hora.
        await actualizar.mutateAsync({ id: c.id, estado: 'aprobado' })
        toast.success(`Aprobada: sale en Facebook el ${c.publicar_el ? formatDate(c.publicar_el) : 'día que le toca'}.`)
      } else {
        const ocupados = await ocupadosDesde(hoyAR())
        const { dia, hora } = diaPara(c, ocupados[tipoDe(c)])
        await actualizar.mutateAsync({ id: c.id, estado: 'aprobado', publicar_el: dia, publicar_hora: hora, instagram_error: null })
        toast.success(`Programada para el ${formatDate(dia)} a las ${hora}. Se publica sola.`)
      }
      onDecidida('aprobada')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo aprobar')
    } finally {
      setTrabajando(false)
    }
  }
  const descartar = () => {
    if (trabajando) return
    actualizar.mutate({ id: c.id, estado: 'archivado' }, {
      onSuccess: () => { pedirMotivoDescarte('contenidos', c.id, 'Descartada: queda archivada'); onDecidida('descartada') },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo descartar'),
    })
  }
  useEffect(() => { registrar({ aprobar, descartar }) })

  return (
    <article className="app-card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold',
          esLinkedin ? 'border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-200' : 'border-pink-500/30 bg-pink-500/10 text-pink-800 dark:text-pink-200')}>
          {esLinkedin ? <><Linkedin className="h-3.5 w-3.5" /> LinkedIn</> : esFacebook ? 'Facebook' : (c.instagram_formato ?? 'Instagram')}
        </span>
        <span className="text-[11.5px] text-zinc-500">{c.publicar_el ? `Para el ${formatDate(c.publicar_el)}` : 'Va al primer día libre'}</span>
      </div>
      <h3 className="text-[16px] font-extrabold leading-snug text-zinc-900 dark:text-white">{c.titulo}</h3>
      {!esLinkedin && <MediaContenido c={c} grande />}
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">{esLinkedin ? 'Post' : 'Texto de la publicación'}</span>
        <textarea value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} rows={esLinkedin ? 12 : 6} disabled={trabajando} className="field text-[13px] leading-relaxed" />
      </label>
      {!esLinkedin && (
        <input value={hashtags} onChange={(e) => setHashtags(e.target.value)} disabled={trabajando} placeholder="#hashtags" aria-label="Hashtags" className="field text-[12px]" />
      )}
      <EditarConIA red={esLinkedin ? 'linkedin' : 'instagram'} cuerpo={cuerpo} hashtags={hashtags} contenidoId={c.id}
        onCambio={(nuevo, tags) => { setCuerpo(nuevo); if (tags) setHashtags(tags.join(' ')) }} />
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onClick={() => onAbrir(c)} className="btn btn-ghost btn-sm border-transparent">
          <Edit2 className="h-3.5 w-3.5" /> Abrir completa
        </button>
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={descartar} disabled={trabajando} className="btn btn-ghost btn-sm">
            <Archive className="h-3.5 w-3.5" /> Descartar
          </button>
          <button type="button" onClick={aprobar} disabled={trabajando} className="btn btn-primary btn-sm">
            {trabajando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : esLinkedin ? <CheckCircle2 className="h-3.5 w-3.5" /> : <CalendarCheck className="h-3.5 w-3.5" />}
            {cambiado ? 'Guardar y ' : ''}{esLinkedin ? 'aprobar' : 'programar'}
          </button>
        </span>
      </div>
    </article>
  )
}

function TarjetaGuia({ g, registrar, onDecidida }: {
  g: WebGuia
  registrar: (a: AccionesPropuesta) => void
  onDecidida: (a: 'aprobada' | 'descartada') => void
}) {
  const ia = useGuiaIA()
  const [pagina, setPagina] = useState(0)
  const publicar = () => {
    if (ia.isPending) return
    ia.mutate({ modo: 'guia_publicar', guia_id: g.id }, {
      onSuccess: () => { toast.success('Guía publicada en la web; su palabra clave queda activa.'); onDecidida('aprobada') },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo publicar'),
    })
  }
  const descartar = () => {
    if (ia.isPending) return
    ia.mutate({ modo: 'guia_descartar', guia_id: g.id }, {
      onSuccess: () => { toast.info('Guía descartada'); onDecidida('descartada') },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo descartar'),
    })
  }
  useEffect(() => { registrar({ aprobar: publicar, descartar }) })
  const img = g.imagenes[pagina]

  return (
    <article className="app-card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[11px] font-bold text-violet-800 dark:text-violet-200">
          <BookOpenText className="h-3.5 w-3.5" /> Guía · {g.palabra_clave}
        </span>
        <span className="text-[11.5px] text-zinc-500">Para {g.publico}</span>
      </div>
      <h3 className="text-[16px] font-extrabold leading-snug text-zinc-900 dark:text-white">{g.titulo}</h3>
      {g.bajada && <p className="text-[13px] text-zinc-600 dark:text-zinc-300">{g.bajada}</p>}
      {img && (
        <div className="space-y-2">
          <img src={urlGuia(img)} alt={`Página ${pagina + 1}`} className="mx-auto max-h-[60vh] rounded-xl border border-zinc-200 dark:border-white/10" />
          <div className="flex items-center justify-center gap-2 text-[12px] text-zinc-500">
            <button type="button" onClick={() => setPagina((n) => Math.max(0, n - 1))} disabled={pagina === 0} className="btn btn-ghost btn-sm" aria-label="Página anterior"><ArrowLeft className="h-3.5 w-3.5" /></button>
            Página {pagina + 1} de {g.imagenes.length}
            <button type="button" onClick={() => setPagina((n) => Math.min(g.imagenes.length - 1, n + 1))} disabled={pagina >= g.imagenes.length - 1} className="btn btn-ghost btn-sm" aria-label="Página siguiente"><ArrowRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {g.pdf_path && (
          <a href={urlGuia(g.pdf_path)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm border-transparent">
            <ExternalLink className="h-3.5 w-3.5" /> Ver el PDF
          </a>
        )}
        <span className="text-[11px] text-zinc-500">Para corregirla, respondé el mensaje de Telegram o usá Contenidos › Guías.</span>
        <span className="ml-auto flex gap-2">
          <button type="button" onClick={descartar} disabled={ia.isPending} className="btn btn-ghost btn-sm"><Archive className="h-3.5 w-3.5" /> Descartar</button>
          <button type="button" onClick={publicar} disabled={ia.isPending} className="btn btn-primary btn-sm">
            {ia.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Publicar
          </button>
        </span>
      </div>
    </article>
  )
}
