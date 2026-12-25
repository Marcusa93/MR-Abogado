import { AlertTriangle, ArrowUpRight, Facebook, Loader2, Music2, RotateCw, Send, Youtube } from 'lucide-react'
import { useContenidoRedes, usePublicarEnRed, useRedesEstado, type PublicacionEnRed } from '@/hooks/use-redes'
import { toast } from '@/stores/toast-store'

// En el editor de un contenido de Instagram: cómo salió en las otras redes. Lo publicado en Instagram sale solo en la
// corrida siguiente de instagram-programados (redes activas en REDES_PUBLICAR_ACTIVO); los botones lo hacen en el
// momento. Facebook: la página, automático. TikTok y YouTube Shorts: automáticos por Upload-Post, solo videos. Si
// TikTok no está conectado, el video le llega a Marco por Telegram con el texto y el botón «Ya está en TikTok».

type Red = PublicacionEnRed['red']

const RED: Record<Red, { nombre: string; icono: React.ComponentType<{ className?: string }>; color: string; accion: string }> = {
  facebook: { nombre: 'Facebook', icono: Facebook, color: '#1877f2', accion: 'Publicar ahora' },
  tiktok: { nombre: 'TikTok', icono: Music2, color: '#111827', accion: 'Mandar por Telegram' },
  youtube: { nombre: 'YouTube', icono: Youtube, color: '#ff0000', accion: 'Subir ahora' },
}

function Fila({ red, fila, publicadoEnInstagram, contenidoId, tiktokConectado }: {
  tiktokConectado: boolean; red: Red; fila: PublicacionEnRed | undefined; publicadoEnInstagram: boolean; contenidoId: string
}) {
  const publicar = usePublicarEnRed()
  const { nombre, icono: Icono, color } = RED[red]
  const accion = red === 'tiktok' && tiktokConectado ? 'Subir ahora' : RED[red].accion
  const pedir = () => publicar.mutate({ contenidoId, red }, {
    onSuccess: (r) => toast.success(
      r.estado === 'publicado' ? `Publicado en ${nombre}.`
        : r.estado === 'pendiente' ? 'Te llegó por Telegram: subilo a TikTok y tocá «Ya está en TikTok».'
          : r.estado === 'omitido' ? `${nombre}: no se subió.` : `${nombre} lo está procesando; sale en unos minutos.`,
    ),
    onError: (e) => toast.error(e instanceof Error ? e.message : `No se pudo publicar en ${nombre}`),
  })
  const boton = (texto: string, IconoBoton: React.ComponentType<{ className?: string }>) => (
    <button type="button" onClick={pedir} disabled={publicar.isPending} className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: red === 'tiktok' ? undefined : color }}>
      {publicar.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <IconoBoton className="h-3 w-3" />} {texto}
    </button>
  )

  let cuerpo: React.ReactNode
  if (fila?.estado === 'publicado') {
    cuerpo = (
      <>
        <span className="text-zinc-700 dark:text-zinc-300">{red === 'tiktok' ? 'Subido a TikTok' : `Publicado en ${nombre}`}</span>
        {fila.url && (
          <a href={fila.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold hover:underline">
            Ver <ArrowUpRight className="h-3 w-3" />
          </a>
        )}
      </>
    )
  } else if (fila?.estado === 'procesando') {
    cuerpo = <span className="flex items-center gap-1 text-zinc-600 dark:text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" /> {nombre} está procesando el video</span>
  } else if (fila?.estado === 'pendiente' && red === 'youtube') {
    cuerpo = <span className="text-zinc-700 dark:text-zinc-300">En fila para YouTube: sale uno por día, a las 19:00.</span>
  } else if (fila?.estado === 'pendiente') {
    cuerpo = <><span className="text-zinc-700 dark:text-zinc-300">Te llegó por Telegram para subirlo a TikTok.</span>{boton(tiktokConectado ? 'Todavía no está: subirlo ahora' : 'Reenviar', Send)}</>
  } else if (fila?.estado === 'error' || fila?.estado === 'omitido') {
    cuerpo = (
      <>
        <span className="flex min-w-0 flex-1 items-start gap-1 text-rose-700 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {fila.error ?? `${nombre} no lo tomó.`}
        </span>
        {boton('Reintentar', RotateCw)}
      </>
    )
  } else if (publicadoEnInstagram) {
    cuerpo = <><span className="text-zinc-700 dark:text-zinc-300">Todavía no salió en {nombre}.</span>{boton(accion, Send)}</>
  } else {
    return null
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11.5px] dark:border-white/10">
      <span style={{ color }} className="dark:brightness-150"><Icono className="h-3.5 w-3.5" /></span>
      {cuerpo}
    </div>
  )
}

export function OtrasRedesDeContenido({ contenidoId, publicadoEnInstagram, esVideo }: {
  contenidoId: string; publicadoEnInstagram: boolean; esVideo: boolean
}) {
  const { data: redes = {} } = useRedesEstado()
  const { data: filas = [] } = useContenidoRedes(contenidoId)

  const disponibles: Red[] = []
  if (redes.facebook && !redes.facebook.vencida) disponibles.push('facebook')
  if (esVideo) disponibles.push('tiktok')
  if (esVideo && redes.youtube) disponibles.push('youtube')
  // Lo que ya tiene estado se muestra aunque la red se haya desconectado.
  for (const f of filas) if (!disponibles.includes(f.red)) disponibles.push(f.red)
  if (!disponibles.length) return null

  if (!publicadoEnInstagram && !filas.length) {
    return (
      <p className="text-[11.5px] text-zinc-600 dark:text-zinc-400">
        Cuando salga en Instagram, va también a {disponibles.map((r) => RED[r].nombre).join(', ').replace(/, ([^,]*)$/, ' y $1')}
        {disponibles.includes('tiktok') && !redes.tiktok ? ' (TikTok te llega por Telegram para subirlo)' : ''}.
      </p>
    )
  }
  return (
    <div className="space-y-1.5">
      {disponibles.map((red) => (
        <Fila key={red} red={red} tiktokConectado={!!redes.tiktok} fila={filas.find((f) => f.red === red)} publicadoEnInstagram={publicadoEnInstagram} contenidoId={contenidoId} />
      ))}
    </div>
  )
}
