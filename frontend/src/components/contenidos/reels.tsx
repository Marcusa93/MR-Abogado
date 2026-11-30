import { useRef, useState } from 'react'
import { AlertTriangle, ExternalLink, Loader2, Scissors, Upload, Video, X } from 'lucide-react'
import { rutaReelEnStorage, useHacerReels, useReelFirmado, type Contenido } from '@/hooks/use-contenidos'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// "Hacer reels": de un video largo (charla, clase, vivo) a 3-5 borradores de Instagram
// con el reel ya cortado por la fábrica de la VPS. Edge function: reels-fabrica.
// ─────────────────────────────────────────────────────────────────────────────

/** Tope del compresor de audio de la VPS (vps/audio-compressor, MAX_INPUT_MB). */
const MAX_MB = 300
/** Si la fábrica no avisó en este tiempo, probablemente se perdió el aviso. */
const ESPERA_MAX_MS = 3 * 3600_000

export function HacerReelsDialog({ onClose }: { onClose: () => void }) {
  const hacer = useHacerReels()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [contexto, setContexto] = useState('')
  const [stage, setStage] = useState<string | null>(null)
  const busy = hacer.isPending

  const elegir = (f: File) => {
    if (f.size > MAX_MB * 1024 * 1024) {
      toast.error(`El video supera ${MAX_MB} MB. Exportalo más liviano (720p alcanza) o recortalo.`)
      return
    }
    setFile(f)
  }

  const iniciar = () => {
    if (!file) return
    hacer.mutate({ file, contexto: contexto.trim() || undefined, onStage: setStage }, {
      onSuccess: (r) => {
        setStage(null)
        const n = r.contenidos.length
        toast.success(`${n} ${n === 1 ? 'momento elegido' : 'momentos elegidos'}. La fábrica los está cortando: te aviso por Telegram cuando estén.`)
        onClose()
      },
      onError: (e) => { setStage(null); toast.error(e instanceof Error ? e.message : 'No se pudieron hacer los reels') },
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm sm:items-center sm:p-4" onClick={busy ? undefined : onClose}>
      <div className="w-full max-w-md rounded-3xl border border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[var(--popover)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Scissors className="h-5 w-5 text-[var(--brand-accent)]" />
            <h2 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-white">Hacer reels</h2>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="Cerrar" className="btn btn-ghost btn-icon border-transparent">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <p className="text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400">
            Subí una charla, una clase o un vivo. La IA lo transcribe, elige de 3 a 5 momentos de 30 a 60 segundos
            y la fábrica los corta en vertical, con subtítulos y el cierre de la consulta. Quedan como borradores de
            Instagram para revisar; te aviso por Telegram cuando estén.
          </p>

          <input
            ref={fileRef}
            type="file"
            accept="video/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) elegir(f); e.target.value = '' }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className={cn(
              'flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors disabled:opacity-60',
              file ? 'border-cyan-500/40 bg-cyan-500/10' : 'border-dashed border-zinc-300 hover:bg-zinc-50 dark:border-white/15 dark:hover:bg-white/[0.04]',
            )}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100 dark:bg-white/[0.06]">
              {file ? <Video className="h-4 w-4 text-cyan-700 dark:text-cyan-300" /> : <Upload className="h-4 w-4 text-zinc-500" />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-zinc-900 dark:text-white">{file ? file.name : 'Elegir video'}</p>
              <p className="text-[11px] text-zinc-500">
                {file ? `${(file.size / 1048576).toFixed(0)} MB` : `MP4 o MOV, hasta ${MAX_MB} MB`}
              </p>
            </div>
          </button>

          <div className="space-y-1.5">
            <label htmlFor="reels-contexto" className="block text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
              Indicación (opcional)
            </label>
            <textarea
              id="reels-contexto"
              value={contexto}
              onChange={(e) => setContexto(e.target.value)}
              rows={2}
              maxLength={500}
              disabled={busy}
              className="field"
              placeholder="Por ejemplo: priorizá lo de despidos y prueba de WhatsApp"
            />
          </div>

          {stage && (
            <div className="dashboard-panel-muted px-3 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> {stage}
              </div>
              <p className="mt-1 text-[11px] text-zinc-500">Puede tardar un par de minutos. No cierres la pestaña.</p>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-200 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/[0.08] sm:pb-4">
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-ghost border-transparent">Cancelar</button>
          <button type="button" onClick={iniciar} disabled={busy || !file} className="btn btn-primary">
            {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Procesando…</> : <><Scissors className="h-4 w-4" /> Hacer reels</>}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * Vista previa del medio de una tarjeta: el reel (procesando, con error o el video), o la imagen
 * como hasta ahora. Los reels de Storage se ven con link firmado (el bucket es privado).
 */
export function MediaContenido({ c, compacto = false }: { c: Contenido; compacto?: boolean }) {
  // Mismas medidas que tenía la imagen en cada vista; el reel, un poco más alto.
  const caja = compacto ? 'mb-2 h-36 rounded-lg' : 'mb-3 h-44 rounded-xl'
  const historia = c.instagram_formato === 'historia'
  if (c.reel_estado === 'procesando' && !c.video_url) {
    const demorado = Date.now() - new Date(c.created_at).getTime() > ESPERA_MAX_MS
    return (
      <div className={cn('flex flex-col items-center justify-center gap-1.5 border px-3 text-center', caja,
        demorado ? 'border-amber-500/30 bg-amber-500/10' : 'border-cyan-500/30 bg-cyan-500/10')}>
        {demorado
          ? <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-300" />
          : <Loader2 className="h-4 w-4 animate-spin text-cyan-700 dark:text-cyan-300" />}
        <p className={cn('text-[11px] font-semibold', demorado ? 'text-amber-800 dark:text-amber-200' : 'text-cyan-800 dark:text-cyan-200')}>
          {demorado
            ? `La fábrica no avisó. Revisá la VPS o volvé a hacer ${historia ? 'la historia' : 'los reels'}.`
            : historia ? 'Armando la historia…' : 'Procesando el reel…'}
        </p>
      </div>
    )
  }
  if (c.reel_estado === 'error' && !c.video_url) {
    return (
      <div className={cn('flex flex-col items-center justify-center gap-1.5 border border-rose-500/30 bg-rose-500/10 px-3 text-center', caja)}>
        <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-300" />
        <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
          {historia ? 'No se pudo armar la historia.' : 'No se pudo cortar el video.'} El motivo está en las notas.
        </p>
      </div>
    )
  }
  if (c.video_url) {
    if (!historia) return <VistaVideo url={c.video_url} portada={c.imagen_url} caja={caja} />
    return (
      <div className="relative">
        <span className="pointer-events-none absolute left-2 top-2 z-10 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white">
          Historia
        </span>
        <VistaVideo url={c.video_url} portada={c.imagen_url} caja={caja} />
      </div>
    )
  }
  if (c.imagen_url) {
    return <img src={c.imagen_url} alt="" className={compacto ? 'mb-2 h-24 w-full rounded-lg object-cover' : 'mb-3 h-32 w-full rounded-xl object-cover'} loading="lazy" />
  }
  return null
}

function VistaVideo({ url, portada, caja }: { url: string; portada: string | null; caja: string }) {
  const rutaVideo = rutaReelEnStorage(url)
  const rutaPortada = rutaReelEnStorage(portada)
  const rutas = [rutaVideo, rutaPortada].filter((r): r is string => !!r)
  const { data: firmados, isLoading, isError } = useReelFirmado(rutas)

  // Link externo (lo pegó alguien a mano): solo el enlace.
  if (!rutaVideo) {
    return (
      <a href={url} target="_blank" rel="noreferrer" onPointerDown={(e) => e.stopPropagation()}
        className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--brand-accent)] hover:underline">
        <Video className="h-3.5 w-3.5" /> Ver video <ExternalLink className="h-3 w-3" />
      </a>
    )
  }
  const src = firmados?.[rutaVideo]
  if (isLoading) return <div className={cn('w-full animate-pulse bg-zinc-200 dark:bg-white/[0.06]', caja)} />
  if (isError || !src) {
    return <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500"><Video className="h-3.5 w-3.5" /> Reel listo (no se pudo cargar la vista previa)</p>
  }
  return (
    // El tablero arrastra tarjetas: los controles del video no tienen que iniciar el arrastre.
    <video
      src={src}
      poster={rutaPortada ? firmados?.[rutaPortada] : undefined}
      controls
      playsInline
      preload="none"
      onPointerDown={(e) => e.stopPropagation()}
      className={cn('block w-full bg-black object-cover', caja)}
    />
  )
}
