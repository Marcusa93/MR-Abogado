// Si algo de la pantalla no se pudo cargar (después de los reintentos automáticos), una franja lo dice y ofrece
// «Reintentar», en lugar de dejar la lista vacía o la pantalla en blanco sin explicación. Vale para todas las
// pantallas: mira las consultas que la pantalla tiene abiertas y fallaron. Sin señal no aparece (ya lo dice la otra
// franja). Si había datos guardados, avisa que se ve lo último que se cargó.
import { useEffect, useState } from 'react'
import { useQueryClient, type Query } from '@tanstack/react-query'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'

// Una consulta puede marcarse con meta: { opcional: true } para que su falla no se avise.
const fallida = (q: Query) => q.state.status === 'error' && q.getObserversCount() > 0 && !(q.meta as { opcional?: boolean } | undefined)?.opcional

export function FallaDeCarga() {
  const qc = useQueryClient()
  const [fallas, setFallas] = useState<{ total: number; sinDatos: number }>({ total: 0, sinDatos: 0 })
  const [reintentando, setReintentando] = useState(false)

  useEffect(() => {
    const cache = qc.getQueryCache()
    let t: ReturnType<typeof setTimeout> | undefined
    const medir = () => {
      clearTimeout(t)
      // Un momento de espera: al cambiar de pantalla, las consultas viejas se desenganchan.
      t = setTimeout(() => {
        const qs = cache.getAll().filter(fallida)
        setFallas({ total: qs.length, sinDatos: qs.filter((q) => q.state.data === undefined).length })
      }, 400)
    }
    medir()
    const quitar = cache.subscribe(medir)
    return () => { clearTimeout(t); quitar() }
  }, [qc])

  if (!fallas.total || (typeof navigator !== 'undefined' && !navigator.onLine)) return null

  const reintentar = async () => {
    setReintentando(true)
    try {
      await qc.refetchQueries({ predicate: fallida })
    } finally {
      setReintentando(false)
    }
  }

  return (
    <div role="alert" className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-1.5 text-xs text-rose-700 dark:text-rose-300">
      <div className="mx-auto flex max-w-[1440px] items-center gap-2">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="min-w-0 flex-1">
          {fallas.sinDatos
            ? 'Parte de esta pantalla no se pudo cargar.'
            : 'No se pudo actualizar: ves lo último que se cargó.'}
        </span>
        <button type="button" onClick={reintentar} disabled={reintentando}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-semibold hover:underline disabled:opacity-60">
          {reintentando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Reintentar
        </button>
      </div>
    </div>
  )
}
