// Visor de adjuntos para celular y tablet.
// iPhone, iPad y Android no muestran un PDF dentro de un <iframe> (queda en blanco o solo la
// primera página), así que en esos equipos dibujamos cada página con pdf.js en un <canvas>.
// Imágenes, audio y video se muestran con su elemento nativo.
import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { AlertCircle, ExternalLink, Loader2, Minus, Plus } from 'lucide-react'
import { cargarPdfjs } from '@/lib/utils/pdf-text'

/** true en iPhone, iPad (que se presenta como Mac) y Android. */
export function esEquipoTactil(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod|Android/i.test(ua)) return true
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1
}

type Contenido =
  | { tipo: 'cargando' }
  | { tipo: 'pdf'; pdf: PDFDocumentProxy; proporcion: number }
  | { tipo: 'imagen' }
  | { tipo: 'audio' }
  | { tipo: 'video' }
  | { tipo: 'otro' }
  | { tipo: 'error'; mensaje: string }

const ZOOMS = [1, 1.5, 2, 2.5]

export function VisorAdjuntoCelular({ url, nombre }: { url: string; nombre: string }) {
  const [contenido, setContenido] = useState<Contenido>({ tipo: 'cargando' })
  const [zoomIdx, setZoomIdx] = useState(0)
  const [ancho, setAncho] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Detecta qué es el archivo y, si es PDF, lo abre con pdf.js.
  useEffect(() => {
    let cancelado = false
    let pdfAbierto: PDFDocumentProxy | null = null
    setContenido({ tipo: 'cargando' })
    setZoomIdx(0)
    ;(async () => {
      try {
        const blob = await (await fetch(url)).blob()
        const cabecera = new Uint8Array(await blob.slice(0, 5).arrayBuffer())
        const esPdf = blob.type === 'application/pdf' || String.fromCharCode(...cabecera) === '%PDF-'
        if (!esPdf) {
          const t = blob.type
          const tipo = t.startsWith('image/') ? 'imagen' : t.startsWith('audio/') ? 'audio' : t.startsWith('video/') ? 'video' : 'otro'
          if (!cancelado) setContenido({ tipo })
          return
        }
        const pdfjs = await cargarPdfjs()
        const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
        pdfAbierto = pdf
        const primera = await pdf.getPage(1)
        const vp = primera.getViewport({ scale: 1 })
        if (cancelado) { void pdf.destroy(); return }
        setContenido({ tipo: 'pdf', pdf, proporcion: vp.height / vp.width })
      } catch (e) {
        if (!cancelado) setContenido({ tipo: 'error', mensaje: e instanceof Error ? e.message : 'No se pudo leer el documento' })
      }
    })()
    return () => {
      cancelado = true
      if (pdfAbierto) void pdfAbierto.destroy()
    }
  }, [url])

  // Ancho disponible para las páginas (se recalcula al girar el teléfono).
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const medir = () => setAncho(Math.max(0, el.clientWidth - 16))
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [contenido.tipo])

  const zoom = ZOOMS[zoomIdx]

  if (contenido.tipo === 'cargando') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="h-6 w-6 animate-spin" />
        <p className="text-sm">Preparando el documento…</p>
      </div>
    )
  }

  if (contenido.tipo === 'imagen') {
    return (
      <div className="h-full w-full overflow-auto p-2">
        <img src={url} alt={nombre} className="mx-auto max-w-full" />
      </div>
    )
  }

  if (contenido.tipo === 'audio') {
    return (
      <div className="flex h-full w-full items-center justify-center p-4">
        <audio src={url} controls className="w-full max-w-md" />
      </div>
    )
  }

  if (contenido.tipo === 'video') {
    return (
      <div className="flex h-full w-full items-center justify-center p-2">
        <video src={url} controls playsInline className="max-h-full max-w-full" />
      </div>
    )
  }

  if (contenido.tipo === 'otro' || contenido.tipo === 'error') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
        <AlertCircle className="h-6 w-6 text-zinc-400" />
        <p className="text-sm text-zinc-300">
          {contenido.tipo === 'error'
            ? 'No se pudo mostrar el documento acá.'
            : 'Este tipo de archivo no se puede mostrar acá.'}
        </p>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm font-medium text-sky-300"
        >
          <ExternalLink className="h-4 w-4" />
          Abrir el archivo
        </a>
      </div>
    )
  }

  const { pdf, proporcion } = contenido
  return (
    <div className="relative flex h-full w-full flex-col">
      <div ref={scrollRef} className="flex-1 overflow-auto overscroll-contain px-2 py-2" style={{ WebkitOverflowScrolling: 'touch' }}>
        {ancho > 0 && (
          <div className="flex flex-col items-center gap-2" style={{ width: Math.max(ancho * zoom, ancho), margin: '0 auto' }}>
            {Array.from({ length: pdf.numPages }, (_, i) => (
              <PaginaPdf
                key={i + 1}
                pdf={pdf}
                numero={i + 1}
                ancho={ancho * zoom}
                proporcionInicial={proporcion}
                raiz={scrollRef}
              />
            ))}
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/10 bg-[#0b1220] px-3 py-1.5 text-[11px] text-zinc-400">
        <span>{pdf.numPages} {pdf.numPages === 1 ? 'página' : 'páginas'}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoomIdx((z) => Math.max(0, z - 1))}
            disabled={zoomIdx === 0}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 disabled:opacity-30"
            aria-label="Achicar"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="w-11 text-center tabular-nums">{Math.round(zoom * 100)} %</span>
          <button
            type="button"
            onClick={() => setZoomIdx((z) => Math.min(ZOOMS.length - 1, z + 1))}
            disabled={zoomIdx === ZOOMS.length - 1}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 disabled:opacity-30"
            aria-label="Agrandar"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Una página. Se dibuja solo cuando está cerca de la pantalla y se libera cuando se aleja:
 * el iPhone tiene un tope de memoria para canvas y un expediente largo lo supera.
 */
function PaginaPdf({
  pdf,
  numero,
  ancho,
  proporcionInicial,
  raiz,
}: {
  pdf: PDFDocumentProxy
  numero: number
  ancho: number
  proporcionInicial: number
  raiz: React.RefObject<HTMLDivElement | null>
}) {
  const cajaRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [cerca, setCerca] = useState(numero <= 2)
  const [proporcion, setProporcion] = useState(proporcionInicial)
  const [dibujada, setDibujada] = useState(false)

  useEffect(() => {
    const el = cajaRef.current
    if (!el) return
    const io = new IntersectionObserver(
      ([entrada]) => setCerca(entrada.isIntersecting),
      { root: raiz.current, rootMargin: '1200px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [raiz])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (!cerca) {
      // Liberar la memoria del canvas mientras la página está lejos.
      canvas.width = 0
      canvas.height = 0
      setDibujada(false)
      return
    }
    let cancelado = false
    let tarea: RenderTask | null = null
    ;(async () => {
      try {
        const pagina = await pdf.getPage(numero)
        if (cancelado) return
        const base = pagina.getViewport({ scale: 1 })
        setProporcion(base.height / base.width)
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const viewport = pagina.getViewport({ scale: (ancho / base.width) * dpr })
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        tarea = pagina.render({ canvas, viewport })
        await tarea.promise
        if (!cancelado) setDibujada(true)
      } catch {
        // Render cancelado por cambio de zoom o al cerrar: no es un error.
      }
    })()
    return () => {
      cancelado = true
      tarea?.cancel()
    }
  }, [cerca, ancho, pdf, numero])

  return (
    <div
      ref={cajaRef}
      className="relative shrink-0 overflow-hidden rounded-sm bg-white shadow-md"
      style={{ width: ancho, height: ancho * proporcion }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" aria-label={`Página ${numero}`} />
      {!dibujada && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-zinc-300" />
        </div>
      )}
    </div>
  )
}
