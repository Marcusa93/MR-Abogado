import { AlertTriangle, ArrowUpRight, Facebook, Loader2, RotateCw, Send } from 'lucide-react'
import { useContenidoRedes, usePublicarEnRed, useRedesEstado } from '@/hooks/use-redes'
import { toast } from '@/stores/toast-store'

// En el editor de un contenido de Instagram: cómo salió en las otras redes conectadas (por ahora, la página de
// Facebook). Lo publicado en Instagram sale solo en Facebook en la corrida siguiente de instagram-programados
// (con REDES_PUBLICAR_ACTIVO); el botón lo publica o lo reintenta en el momento.

export function OtrasRedesDeContenido({ contenidoId, publicadoEnInstagram }: { contenidoId: string; publicadoEnInstagram: boolean }) {
  const { data: redes = {} } = useRedesEstado()
  const { data: filas = [] } = useContenidoRedes(contenidoId)
  const publicar = usePublicarEnRed()
  if (!redes.facebook || redes.facebook.vencida) return null

  const f = filas.find((x) => x.red === 'facebook')
  const pedir = () => publicar.mutate({ contenidoId, red: 'facebook' }, {
    onSuccess: (r) => toast.success(r.estado === 'publicado' ? 'Publicado en Facebook.' : 'Facebook está procesando el video; sale en unos minutos.'),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo publicar en Facebook'),
  })

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#1877f2]/25 bg-[#1877f2]/[0.04] px-2.5 py-1.5 text-[11.5px]">
      <Facebook className="h-3.5 w-3.5 text-[#1877f2]" />
      {f?.estado === 'publicado' ? (
        <>
          <span className="text-zinc-700 dark:text-zinc-300">Publicado en Facebook</span>
          {f.url && (
            <a href={f.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold text-[#1877f2] hover:underline">
              Ver <ArrowUpRight className="h-3 w-3" />
            </a>
          )}
        </>
      ) : f?.estado === 'procesando' ? (
        <span className="flex items-center gap-1 text-zinc-600 dark:text-zinc-400"><Loader2 className="h-3 w-3 animate-spin" /> Facebook está procesando el video</span>
      ) : f?.estado === 'error' ? (
        <>
          <span className="flex min-w-0 flex-1 items-start gap-1 text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {f.error ?? 'Facebook lo rechazó.'}
          </span>
          <button type="button" onClick={pedir} disabled={publicar.isPending} className="inline-flex items-center gap-1 font-semibold text-[#1877f2] hover:underline">
            {publicar.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCw className="h-3 w-3" />} Reintentar
          </button>
        </>
      ) : publicadoEnInstagram ? (
        <>
          <span className="text-zinc-700 dark:text-zinc-300">Todavía no salió en Facebook ({redes.facebook.account_name ?? 'la página'}).</span>
          <button type="button" onClick={pedir} disabled={publicar.isPending} className="inline-flex items-center gap-1 font-semibold text-[#1877f2] hover:underline">
            {publicar.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />} Publicar ahora
          </button>
        </>
      ) : (
        <span className="text-zinc-700 dark:text-zinc-300">Cuando salga en Instagram, se publica también en Facebook ({redes.facebook.account_name ?? 'la página'}).</span>
      )}
    </div>
  )
}
