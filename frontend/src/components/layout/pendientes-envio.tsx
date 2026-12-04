import { confirmar } from '@/lib/confirmar'
// Franja con lo cargado sin señal que espera enviarse (lib/cola-envios): cuántas cargas hay, «Enviar ahora» y,
// si el servidor rechazó alguna, el motivo con «Descartar».
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, CloudUpload, Loader2, Trash2 } from 'lucide-react'
import { descartarEnvio, pendientes, procesarCola, suscribirCola, type Envio } from '@/lib/cola-envios'
import { cn } from '@/lib/utils'

export function PendientesEnvio() {
  const queryClient = useQueryClient()
  const [lista, setLista] = useState<Envio[]>([])
  const [abierta, setAbierta] = useState(false)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    let vivo = true
    const leer = () => { void pendientes().then((l) => { if (vivo) setLista(l) }) }
    leer()
    const quitar = suscribirCola(leer)
    return () => { vivo = false; quitar() }
  }, [])

  if (!lista.length) return null
  const conError = lista.filter((e) => e.error).length

  const enviar = async () => {
    setEnviando(true)
    try { await procesarCola(queryClient, { manual: true }) } finally { setEnviando(false) }
  }

  return (
    <div className={cn('border-b px-4 py-1.5 text-xs', conError
      ? 'border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300'
      : 'border-cyan-500/20 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200')}>
      <div className="mx-auto flex max-w-[1440px] items-center gap-2">
        <CloudUpload className="h-3.5 w-3.5 shrink-0" />
        <button type="button" onClick={() => setAbierta((v) => !v)} className="flex min-w-0 flex-1 items-center gap-1 text-left font-semibold">
          <span className="truncate">
            {lista.length === 1 ? '1 carga pendiente de enviar' : `${lista.length} cargas pendientes de enviar`}
            {conError ? ` · ${conError} con problema` : ''}
          </span>
          <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', abierta && 'rotate-180')} />
        </button>
        <button type="button" onClick={enviar} disabled={enviando} className="shrink-0 rounded-md px-2 py-1 font-semibold underline-offset-2 hover:underline disabled:opacity-60">
          {enviando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Enviar ahora'}
        </button>
      </div>
      {abierta && (
        <ul className="mx-auto mt-1.5 max-w-[1440px] space-y-1 pb-1">
          {lista.map((e) => (
            <li key={e.id} className="flex items-start gap-2 rounded-md bg-white/40 px-2 py-1.5 dark:bg-black/20">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{e.etiqueta}</p>
                <p className="text-[11px] opacity-75">
                  Cargada {new Date(e.creado).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}
                  {e.error ? ` · No se pudo enviar: ${e.error}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { void confirmar({ titulo: `¿Descartar «${e.etiqueta}»?`, descripcion: 'No se va a enviar.', confirmar: 'Descartar' }).then((ok) => { if (ok) void descartarEnvio(e.id) }) }}
                aria-label="Descartar"
                className="shrink-0 rounded p-1 opacity-70 hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
