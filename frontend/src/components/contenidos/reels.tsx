import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Copy, Download, ExternalLink, Loader2, Maximize2, Scissors, Upload, Video, X } from 'lucide-react'
import { rutaReelEnStorage, useHacerReels, useReelFirmado, type Contenido } from '@/hooks/use-contenidos'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'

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

/** Cómo se nombra cada pieza que arma la fábrica de contenidos (instagram_formato). */
const PIEZA: Record<string, { el: string; Nombre: string }> = {
  historia: { el: 'la historia', Nombre: 'Historia' },
  reel: { el: 'el reel', Nombre: 'Reel' },
  publicacion: { el: 'la publicación', Nombre: 'Publicación' },
  carrusel: { el: 'el carrusel', Nombre: 'Carrusel' },
}

function Etiqueta({ texto }: { texto: string }) {
  return (
    <span className="pointer-events-none absolute left-2 top-2 z-10 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white">
      {texto}
    </span>
  )
}

/**
 * Vista previa del medio de una tarjeta: el reel o la pieza de la fábrica (procesando, con error, el video, la
 * placa o las placas del carrusel), o la imagen como hasta ahora. Lo de Storage se ve con link firmado (el bucket
 * es privado).
 */
export function MediaContenido({ c, compacto = false, grande = false }: { c: Contenido; compacto?: boolean; grande?: boolean }) {
  const [ampliada, setAmpliada] = useState(false)
  const vista = <MediaTarjeta c={c} compacto={compacto} grande={grande} />
  // Con algo para ver (video, placa o carrusel listos): botón para verlo entero antes de publicar.
  const hayMedio = !!(c.video_url || c.imagen_url || (c.imagenes?.length ?? 0) > 0) && c.reel_estado !== 'procesando'
  if (!hayMedio) return vista
  return (
    <div className="relative">
      {vista}
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); setAmpliada(true) }}
        className="absolute right-2 top-2 z-10 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur hover:bg-black/80"
        aria-label="Ver en grande"
      >
        <Maximize2 className="h-3.5 w-3.5" /> Ver
      </button>
      {ampliada && <VistaPrevia c={c} onClose={() => setAmpliada(false)} />}
    </div>
  )
}

/** Lo que se ve dentro de la tarjeta. */
function MediaTarjeta({ c, compacto, grande = false }: { c: Contenido; compacto: boolean; grande?: boolean }) {
  // Mismas medidas que tenía la imagen en cada vista; el reel, un poco más alto. Grande: para revisar antes de programar.
  const caja = grande ? 'mb-3 h-80 rounded-xl' : compacto ? 'mb-2 h-36 rounded-lg' : 'mb-3 h-44 rounded-xl'
  const pieza = c.instagram_formato ? PIEZA[c.instagram_formato] : undefined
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
            ? `La fábrica no avisó. Revisá la VPS o volvé a hacer ${pieza ? pieza.el : 'los reels'}.`
            : pieza ? `Armando ${pieza.el}…` : 'Procesando el reel…'}
        </p>
      </div>
    )
  }
  if (c.reel_estado === 'error' && !c.video_url && !c.imagen_url) {
    return (
      <div className={cn('flex flex-col items-center justify-center gap-1.5 border border-rose-500/30 bg-rose-500/10 px-3 text-center', caja)}>
        <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-300" />
        <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-200">
          {pieza ? `No se pudo armar ${pieza.el}.` : 'No se pudo cortar el video.'} El motivo está en las notas.
        </p>
      </div>
    )
  }
  if (c.instagram_formato === 'carrusel' && c.imagenes && c.imagenes.length > 1) {
    return (
      <div className="relative">
        <Etiqueta texto={`Carrusel · ${c.imagenes.length}`} />
        <TiraCarrusel urls={c.imagenes} alto={grande ? 'h-80' : compacto ? 'h-36' : 'h-44'} className={compacto ? 'mb-2' : 'mb-3'} />
      </div>
    )
  }
  if (c.video_url) {
    if (!pieza) return <><VistaVideo url={c.video_url} portada={c.imagen_url} caja={caja} /><AccionesDescarga c={c} /></>
    return (
      <div className="relative">
        <Etiqueta texto={pieza.Nombre} />
        <VistaVideo url={c.video_url} portada={c.imagen_url} caja={caja} entero />
        <AccionesDescarga c={c} />
      </div>
    )
  }
  if (c.imagen_url) {
    const img = <ImagenFirmada src={c.imagen_url} className={grande ? 'mb-3 h-80 w-full rounded-xl object-cover object-top' : compacto ? 'mb-2 h-24 w-full rounded-lg object-cover' : 'mb-3 h-32 w-full rounded-xl object-cover'} />
    if (!pieza) return img
    return <div className="relative"><Etiqueta texto={pieza.Nombre} />{img}</div>
  }
  return null
}

/** Imagen que puede estar en el Storage privado (se firma) o ser un link común (va tal cual). */
export function ImagenFirmada({ src, className, alt = '' }: { src: string; className?: string; alt?: string }) {
  const ruta = rutaReelEnStorage(src)
  const { data, isError } = useReelFirmado(ruta ? [ruta] : [])
  const url = ruta ? data?.[ruta] : src
  if (!url) {
    return isError
      ? <div className={cn('flex items-center justify-center bg-zinc-100 text-[11px] text-zinc-500 dark:bg-white/[0.04]', className)}>No se pudo cargar la imagen</div>
      : <div className={cn('animate-pulse bg-zinc-200 dark:bg-white/[0.06]', className)} />
  }
  return <img src={url} alt={alt} className={className} loading="lazy" />
}

/** Las placas de un carrusel en una tira que se desliza, en el orden en que se publican. */
export function TiraCarrusel({ urls, alto = 'h-44', className }: { urls: string[]; alto?: string; className?: string }) {
  const rutas = urls.map((u) => rutaReelEnStorage(u))
  const { data } = useReelFirmado(rutas.filter((r): r is string => !!r))
  return (
    // El tablero arrastra tarjetas: deslizar la tira no tiene que iniciar el arrastre.
    <div className={cn('flex snap-x gap-1.5 overflow-x-auto pb-1', className)} onPointerDown={(e) => e.stopPropagation()}>
      {urls.map((u, i) => {
        const r = rutas[i]
        const src = r ? data?.[r] : u
        return src
          ? <img key={`${i}-${u}`} src={src} alt={`Placa ${i + 1}`} loading="lazy" className={cn('aspect-[4/5] shrink-0 snap-start rounded-lg object-cover', alto)} />
          : <div key={`${i}-${u}`} className={cn('aspect-[4/5] shrink-0 animate-pulse rounded-lg bg-zinc-200 dark:bg-white/[0.06]', alto)} />
      })}
    </div>
  )
}

/** Nombre de archivo a partir del título: «A Martín le llegó…» → a-martin-le-llego….mp4 */
function nombreArchivo(titulo: string | null | undefined, ext: string, n?: number): string {
  const base = (titulo ?? 'pieza').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'pieza'
  return `${base}${n ? `-${n}` : ''}.${ext}`
}

/**
 * Descarga un archivo de la pieza (para subirlo a mano a TikTok u otra red): URL firmada con descarga forzada. Un link
 * externo se abre en otra pestaña.
 */
async function descargarMedio(url: string, nombre: string) {
  const ruta = rutaReelEnStorage(url)
  if (!ruta) { window.open(url, '_blank', 'noreferrer'); return }
  const { data, error } = await createClient().storage.from('contenidos-media').createSignedUrl(ruta, 600, { download: nombre })
  if (error || !data?.signedUrl) throw new Error('No se pudo preparar la descarga')
  const a = document.createElement('a')
  a.href = data.signedUrl
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** «Descargar» (el video, o las placas de un carrusel o la imagen) y «Copiar texto», para TikTok y otras redes. */
function AccionesDescarga({ c, oscuro = false }: { c: Contenido; oscuro?: boolean }) {
  const [bajando, setBajando] = useState(false)
  const archivos = c.video_url
    ? [{ url: c.video_url, nombre: nombreArchivo(c.titulo, 'mp4') }]
    : (c.instagram_formato === 'carrusel' && (c.imagenes?.length ?? 0) > 0 ? c.imagenes! : c.imagen_url ? [c.imagen_url] : [])
      .map((u, i, l) => ({ url: u, nombre: nombreArchivo(c.titulo, 'jpg', l.length > 1 ? i + 1 : undefined) }))
  const texto = [c.cuerpo?.trim(), c.hashtags?.trim()].filter(Boolean).join('\n\n')
  if (!archivos.length) return null
  const bajar = async () => {
    setBajando(true)
    try {
      for (const f of archivos) {
        await descargarMedio(f.url, f.nombre)
        if (archivos.length > 1) await new Promise((r) => setTimeout(r, 700))
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo descargar')
    } finally {
      setBajando(false)
    }
  }
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto || c.titulo); toast.success('Texto copiado') } catch { toast.error('No se pudo copiar') }
  }
  const boton = oscuro
    ? 'inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-white/25 disabled:opacity-60'
    : 'inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-accent)] hover:underline disabled:opacity-60'
  return (
    <div className={cn('flex flex-wrap items-center', oscuro ? 'justify-center gap-2' : 'mb-2 gap-3')} onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" onClick={bajar} disabled={bajando} className={boton}>
        {bajando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
        {c.video_url ? 'Descargar video' : archivos.length > 1 ? `Descargar ${archivos.length} placas` : 'Descargar imagen'}
      </button>
      {oscuro && (
        <button type="button" onClick={copiar} className={boton}>
          <Copy className="h-3.5 w-3.5" /> Copiar texto
        </button>
      )}
    </div>
  )
}

function VistaVideo({ url, portada, caja, entero = false }: { url: string; portada: string | null; caja: string; entero?: boolean }) {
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
      className={cn('block w-full bg-black', entero ? 'object-contain' : 'object-cover', caja)}
    />
  )
}

/**
 * La pieza en grande, como va a salir: el video entero, la placa o las placas del carrusel (se deslizan) y el
 * texto de la publicación con los hashtags. Para revisar todo antes de publicar.
 */
function VistaPrevia({ c, onClose }: { c: Contenido; onClose: () => void }) {
  const carrusel = c.instagram_formato === 'carrusel' && (c.imagenes?.length ?? 0) > 1 ? c.imagenes! : null
  const imagenes = carrusel ?? (c.video_url ? [] : c.imagen_url ? [c.imagen_url] : [])
  const rutaVideo = c.video_url ? rutaReelEnStorage(c.video_url) : null
  const rutaPortada = c.video_url && c.imagen_url ? rutaReelEnStorage(c.imagen_url) : null
  const rutasImg = imagenes.map((u) => rutaReelEnStorage(u))
  const rutas = [rutaVideo, rutaPortada, ...rutasImg].filter((r): r is string => !!r)
  const { data: firmados, isLoading } = useReelFirmado(rutas)
  const [actual, setActual] = useState(0)
  const historia = c.instagram_formato === 'historia'
  const pieza = c.instagram_formato ? PIEZA[c.instagram_formato] : undefined
  const texto = [c.cuerpo?.trim(), c.hashtags?.trim()].filter(Boolean).join('\n\n')

  const videoSrc = c.video_url ? (rutaVideo ? firmados?.[rutaVideo] : c.video_url) : null
  const srcImg = (i: number) => (rutasImg[i] ? firmados?.[rutasImg[i]!] : imagenes[i])

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-black/90 backdrop-blur-sm"
      // Los eventos de un portal suben igual por el árbol de React: que no lleguen a la tarjeta (abriría el editor).
      onClick={(e) => { e.stopPropagation(); onClose() }}
      onPointerDown={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label="Vista previa"
    >
      <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 text-white">
        <p className="text-sm font-bold">
          {pieza ? pieza.Nombre : c.video_url ? 'Reel' : 'Imagen'}
          {carrusel && <span className="ml-2 font-semibold text-white/70">{actual + 1} / {carrusel.length}</span>}
        </p>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full bg-white/10 p-2 hover:bg-white/20">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
        {isLoading && <div className="mt-10 flex items-center gap-2 text-sm text-white/70"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</div>}

        {videoSrc && (
          <video
            src={videoSrc}
            poster={rutaPortada ? firmados?.[rutaPortada] : undefined}
            controls
            autoPlay
            playsInline
            className="aspect-[9/16] max-h-[72dvh] w-auto max-w-full rounded-xl bg-black"
          />
        )}

        {!videoSrc && imagenes.length > 0 && (
          <div
            className="flex w-full max-w-md snap-x snap-mandatory overflow-x-auto rounded-xl"
            onScroll={(e) => {
              const el = e.currentTarget
              setActual(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))
            }}
          >
            {imagenes.map((u, i) => {
              const src = srcImg(i)
              return src
                ? <img key={`${i}-${u}`} src={src} alt={`Placa ${i + 1}`} className="aspect-[4/5] w-full shrink-0 snap-center object-contain" />
                : <div key={`${i}-${u}`} className="aspect-[4/5] w-full shrink-0 animate-pulse bg-white/10" />
            })}
          </div>
        )}
        {carrusel && (
          <div className="flex gap-1.5" aria-hidden>
            {carrusel.map((_, i) => <span key={i} className={cn('h-1.5 w-1.5 rounded-full', i === actual ? 'bg-white' : 'bg-white/35')} />)}
          </div>
        )}

        <AccionesDescarga c={c} oscuro />

        <div className="w-full max-w-md rounded-xl bg-white/[0.06] p-3 text-white">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-white/60">
            {historia ? 'Historia: se publica sin texto' : 'Texto de la publicación'}
          </p>
          {!historia && (texto
            ? <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-white/90">{texto}</p>
            : <p className="text-[13px] text-white/60">Sin texto. Agregalo con el lápiz antes de publicar.</p>)}
          {historia && c.cuerpo && <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-white/70">{c.cuerpo}</p>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
