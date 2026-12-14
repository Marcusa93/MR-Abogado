import { useEffect, useState } from 'react'
import { BotonCompartir } from '@/components/shared/boton-compartir'
import { VisorAdjuntoCelular, esEquipoTactil } from '@/components/shared/visor-adjunto-celular'
import { X, Download, ExternalLink, Loader2, AlertCircle, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
  fileName: string
  isLoading: boolean
  error?: string | null
  objectUrl?: string | null
  // Multi-file navigation
  totalFiles?: number
  currentIndex?: number
  onPrev?: () => void
  onNext?: () => void
  // AI analysis from this PDF
  onAnalyzeWithAI?: () => void
  isAnalyzing?: boolean
}

export function SaePdfViewerDialog({
  open,
  onClose,
  fileName,
  isLoading,
  error,
  objectUrl,
  totalFiles = 1,
  currentIndex = 0,
  onPrev,
  onNext,
  onAnalyzeWithAI,
  isAnalyzing = false,
}: Props) {
  const hasMultiple = totalFiles > 1
  const canGoPrev = hasMultiple && currentIndex > 0 && Boolean(onPrev)
  const canGoNext = hasMultiple && currentIndex < totalFiles - 1 && Boolean(onNext)
  // En celular y tablet el <iframe> deja el PDF en blanco: ahí se usa el visor propio.
  const [visorPropio] = useState(esEquipoTactil)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && canGoPrev) { e.preventDefault(); onPrev?.() }
      if (e.key === 'ArrowRight' && canGoNext) { e.preventDefault(); onNext?.() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, canGoPrev, canGoNext, onPrev, onNext])

  if (!open) return null

  return (
    // z-[55]: por encima del botón flotante del asistente (z-50), por debajo de los avisos (z-60).
    <div className="fixed inset-0 z-[55] flex items-stretch justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="flex h-[100dvh] w-full max-w-5xl flex-col overflow-hidden bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl dark:bg-[var(--card)] sm:h-[90vh] sm:rounded-xl sm:border sm:border-white/10 sm:pt-0 sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* En celular: nombre y cerrar arriba, acciones en una segunda línea. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-white/10 px-3 py-2.5 sm:flex-nowrap sm:px-4 sm:py-3">
          <div className="order-1 min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{fileName}</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {hasMultiple ? `Documento ${currentIndex + 1} de ${totalFiles}` : 'Documento SAE'}
            </p>
          </div>

          <div className="order-3 flex w-full items-center gap-1 sm:order-2 sm:ml-3 sm:w-auto sm:shrink-0 sm:gap-1.5">
            {hasMultiple && (
              <div className="flex items-center gap-0.5 mr-1 border-r border-white/10 pr-2">
                <button
                  onClick={onPrev}
                  disabled={!canGoPrev}
                  className="rounded-lg p-2 sm:p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                  title="Documento anterior (←)"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={onNext}
                  disabled={!canGoNext}
                  className="rounded-lg p-2 sm:p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                  title="Documento siguiente (→)"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
            {objectUrl && (
              <>
                {onAnalyzeWithAI && (
                  <button
                    onClick={onAnalyzeWithAI}
                    disabled={isAnalyzing}
                    className="mr-auto inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-medium text-cyan-300 transition-colors hover:bg-cyan-500/20 disabled:opacity-50 sm:mr-1 sm:py-1"
                    title="Extrae el texto del PDF y lo analiza con IA (resumen, plazos, partes, acción sugerida)"
                  >
                    {isAnalyzing ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    {isAnalyzing ? 'Analizando…' : 'Analizar con IA'}
                  </button>
                )}
                <a
                  href={objectUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg p-2 text-zinc-400 hover:bg-white/5 hover:text-zinc-100 sm:p-1.5"
                  title="Abrir en nueva pestaña"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
                <BotonCompartir
                  clave={objectUrl}
                  nombre={fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`}
                  obtener={async () => objectUrl}
                  className="p-2 text-zinc-400 hover:text-zinc-100 dark:text-zinc-400 sm:p-1.5 [&_svg]:h-4 [&_svg]:w-4"
                />
                <a
                  href={objectUrl}
                  download={fileName}
                  className="rounded-lg p-2 text-zinc-400 hover:bg-white/5 hover:text-zinc-100 sm:p-1.5"
                  title="Descargar"
                >
                  <Download className="h-4 w-4" />
                </a>
              </>
            )}
          </div>
          <button
            onClick={onClose}
            className="order-2 -mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/5 hover:text-zinc-100 sm:order-3 sm:mr-0 sm:h-auto sm:w-auto sm:p-1.5"
            title="Cerrar (Esc)"
          >
            <X className="h-5 w-5 sm:h-4 sm:w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center bg-[#0b1220]">
          {isLoading ? (
            <div className="flex flex-col items-center gap-3 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin" />
              <p className="text-sm">Descargando documento desde SAE…</p>
            </div>
          ) : error ? (
            <div className="flex max-w-md flex-col items-center gap-3 px-6 text-center">
              <AlertCircle className="h-6 w-6 text-red-400" />
              <p className="text-sm text-red-300">{error}</p>
            </div>
          ) : objectUrl && visorPropio ? (
            <VisorAdjuntoCelular key={objectUrl} url={objectUrl} nombre={fileName} />
          ) : objectUrl ? (
            <iframe
              key={objectUrl}
              src={objectUrl}
              title={fileName}
              className="h-full w-full bg-white"
            />
          ) : null}
        </div>

        {hasMultiple && (
          <div className="border-t border-white/10 px-4 py-2 text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
            <span className="hidden sm:inline">Usá ← → para navegar entre documentos</span>
            <span className="sm:hidden">Usá las flechas de arriba para pasar de documento</span>
            <span>{currentIndex + 1} / {totalFiles}</span>
          </div>
        )}
      </div>
    </div>
  )
}
