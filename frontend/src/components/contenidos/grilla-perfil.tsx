import { useMemo } from 'react'
import { Clapperboard, GalleryHorizontal, Image as ImageIcon } from 'lucide-react'
import { rutaReelEnStorage, useReelFirmado, type Contenido } from '@/hooks/use-contenidos'
import { formatDate } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Grilla del perfil: cómo va a quedar el feed de Instagram con lo programado arriba de lo publicado, de a tres por
// fila como en el celular (3:4). Sirve para ver si los colores y los formatos se repiten o combinan. Las historias no
// van al feed y no aparecen. Tocar una abre la pieza.
// ─────────────────────────────────────────────────────────────────────────────

const ICONO: Record<string, React.ComponentType<{ className?: string }>> = {
  reel: Clapperboard, carrusel: GalleryHorizontal, publicacion: ImageIcon,
}

function Miniatura({ c }: { c: Contenido }) {
  const imagen = c.imagen_url ?? c.imagenes?.[0] ?? null
  const rutaImg = rutaReelEnStorage(imagen)
  const rutaVideo = !imagen ? rutaReelEnStorage(c.video_url) : null
  const rutas = [rutaImg, rutaVideo].filter((r): r is string => !!r)
  const { data } = useReelFirmado(rutas)
  const src = rutaImg ? data?.[rutaImg] : imagen
  const video = rutaVideo ? data?.[rutaVideo] : null
  if (src) return <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
  if (video) return <video src={`${video}#t=1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
  return (
    <div className="flex h-full w-full items-center justify-center bg-zinc-100 p-2 text-center text-[10px] font-semibold text-zinc-500 dark:bg-white/[0.04]">
      {c.titulo}
    </div>
  )
}

export function GrillaPerfil({ contenidos, onAbrir }: { contenidos: Contenido[]; onAbrir: (c: Contenido) => void }) {
  const feed = useMemo(() => contenidos
    .filter((c) => c.categoria === 'instagram' && c.instagram_formato !== 'historia' && c.estado !== 'archivado'
      && (c.estado === 'publicado' || c.estado === 'aprobado' || !!c.instagram_media_id))
    // Lo más nuevo arriba, como en el perfil.
    .sort((a, b) => `${b.publicar_el ?? ''} ${b.publicar_hora ?? ''}`.localeCompare(`${a.publicar_el ?? ''} ${a.publicar_hora ?? ''}`))
    .slice(0, 30), [contenidos])
  const programadas = feed.filter((c) => c.estado !== 'publicado' && !c.instagram_media_id).length

  if (!feed.length) {
    return <p className="text-[13px] text-zinc-500">Todavía no hay piezas del feed programadas ni publicadas desde el sistema.</p>
  }
  return (
    <div className="space-y-3">
      <p className="text-[12px] text-zinc-600 dark:text-zinc-400">
        Así va a quedar el perfil: {programadas} {programadas === 1 ? 'programada' : 'programadas'} (con la fecha arriba) sobre lo
        ya publicado desde el sistema. Lo que se sube desde el celular no aparece.
      </p>
      <div className="mx-auto grid max-w-md grid-cols-3 gap-0.5 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200 dark:border-white/10 dark:bg-white/10">
        {feed.map((c) => {
          const programada = c.estado !== 'publicado' && !c.instagram_media_id
          const Icono = ICONO[c.instagram_formato ?? '']
          return (
            <button key={c.id} type="button" onClick={() => onAbrir(c)} title={c.titulo}
              className="group relative aspect-[3/4] overflow-hidden bg-white dark:bg-[var(--card)]">
              <Miniatura c={c} />
              {Icono && <Icono className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-white drop-shadow" />}
              {programada && (
                <span className={cn('absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 to-transparent px-1.5 pb-1 pt-4 text-left text-[10px] font-bold text-white')}>
                  {c.publicar_el ? formatDate(c.publicar_el) : 'Sin fecha'}
                </span>
              )}
              <span className="absolute inset-0 ring-inset ring-cyan-400 transition group-hover:ring-2" />
            </button>
          )
        })}
      </div>
    </div>
  )
}
