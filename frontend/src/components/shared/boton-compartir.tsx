// «Compartir» un archivo con el menú del teléfono (WhatsApp, mail, Drive…). Solo aparece donde el navegador sabe
// compartir archivos (celulares; en computadora queda «Descargar»).
// El iPhone exige que compartir salga del toque mismo: si bajar el archivo demoró y lo rechaza, el archivo queda listo
// y el segundo toque comparte al instante.
import { useState } from 'react'
import { Loader2, Share2 } from 'lucide-react'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

const listos = new Map<string, File>()

export function puedeCompartirArchivos(): boolean {
  try {
    return typeof navigator !== 'undefined' && !!navigator.canShare
      && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })
  } catch {
    return false
  }
}

export function BotonCompartir({ obtener, nombre, clave, className, conTexto = false }: {
  /** Devuelve el archivo (blob) o una dirección de donde bajarlo. */
  obtener: () => Promise<Blob | string>
  nombre: string
  /** Identifica el archivo para no bajarlo dos veces (ej. la ruta en el almacenamiento). */
  clave: string
  className?: string
  conTexto?: boolean
}) {
  const [bajando, setBajando] = useState(false)
  if (!puedeCompartirArchivos()) return null

  const compartir = async (file: File) => {
    try {
      await navigator.share({ files: [file], title: nombre })
      listos.delete(clave)
    } catch (err) {
      const n = (err as { name?: string })?.name
      if (n === 'AbortError') return
      if (n === 'NotAllowedError') {
        toast.success('Archivo listo', 'Tocá «Compartir» de nuevo para mandarlo.')
        return
      }
      toast.error('No se pudo compartir', err instanceof Error ? err.message : undefined)
    }
  }

  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const ya = listos.get(clave)
    if (ya) { void compartir(ya); return }
    setBajando(true)
    try {
      const origen = await obtener()
      const blob = typeof origen === 'string' ? await (await fetch(origen)).blob() : origen
      const file = new File([blob], nombre, { type: blob.type || 'application/octet-stream' })
      listos.set(clave, file)
      await compartir(file)
    } catch (err) {
      toast.error('No se pudo preparar el archivo', err instanceof Error ? err.message : undefined)
    } finally {
      setBajando(false)
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={bajando}
      title="Compartir"
      aria-label="Compartir"
      className={cn(conTexto ? 'btn btn-ghost btn-sm' : 'rounded-lg p-1.5 text-zinc-600 hover:bg-white/5 hover:text-cyan-400 dark:text-zinc-300', className)}
    >
      {bajando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
      {conTexto && 'Compartir'}
    </button>
  )
}
