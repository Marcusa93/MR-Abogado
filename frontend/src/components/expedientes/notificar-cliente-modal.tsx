import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Copy, Check, MessageCircle, Loader2, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { toast } from '@/stores/toast-store'
import { numeroWhatsApp } from '@/lib/utils/telefono'
import { useInformeCliente } from '@/hooks/use-agentes'

// ---------------------------------------------------------------------------
// Tipos de mensaje
// ---------------------------------------------------------------------------

type TipoMensaje = 'informe' | 'seguimiento' | 'estado' | 'audiencia' | 'documentacion' | 'personalizado'

const TIPOS: { id: TipoMensaje; label: string; descripcion: string }[] = [
  { id: 'informe',        label: 'Cómo va la causa (IA)',    descripcion: 'Lo redacta el agente con los últimos movimientos' },
  { id: 'seguimiento',    label: 'Seguimiento del caso',     descripcion: 'Estado general y novedades' },
  { id: 'estado',         label: 'Cambio de estado',         descripcion: 'Informar nueva etapa procesal' },
  { id: 'audiencia',      label: 'Próxima audiencia',        descripcion: 'Recordatorio de fecha y lugar' },
  { id: 'documentacion',  label: 'Documentación requerida',  descripcion: 'Solicitar documentos al cliente' },
  { id: 'personalizado',  label: 'Mensaje personalizado',    descripcion: 'Redactar libremente' },
]

// ---------------------------------------------------------------------------
// Generación de mensaje
// ---------------------------------------------------------------------------

function buildMensaje(
  tipo: TipoMensaje,
  clienteNombre: string,
  caratula: string,
  estadoInterno: string,
  tipoTramite?: string | null,
  fechaAudiencia?: string,
): string {
  const saludo = `Hola ${clienteNombre}! Nos comunicamos del Estudio Jurídico Marco Rossi`
  const tramite = tipoTramite ? ` de ${tipoTramite}` : ''
  const estado = estadoInterno.replace(/_/g, ' ').toLowerCase()

  switch (tipo) {
    case 'informe':
      return ''
    case 'seguimiento':
      return `${saludo} para darle seguimiento a su trámite${tramite}. El estado actual del expediente es: ${estado}. Ante cualquier novedad le estaremos informando. Quedamos a disposición.`

    case 'estado':
      return `${saludo} para informarle que su trámite${tramite} (${caratula}) ha avanzado a la etapa: *${estado}*. Por favor comuníquese con nosotros si tiene alguna consulta.`

    case 'audiencia':
      return `${saludo} para recordarle que tiene una audiencia próximamente en su causa ${caratula}${fechaAudiencia ? ` el día ${fechaAudiencia}` : ''}. Le pedimos que se comunique con nosotros para coordinar los detalles y asegurarse de concurrir con la documentación necesaria.`

    case 'documentacion':
      return `${saludo} para informarle que necesitamos documentación adicional para avanzar con su trámite${tramite}. Por favor comuníquese con nosotros a la brevedad para indicarle exactamente qué documentos se requieren.`

    case 'personalizado':
      return `${saludo}.`
  }
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface NotificarClienteModalProps {
  open: boolean
  onClose: () => void
  caratula: string
  estadoInterno: string
  tipoTramite?: string | null
  clienteNombre: string
  clienteTelefono: string
  clienteTelefonoAlt?: string | null
  /** Con el expediente, se ofrece el informe redactado por el agente (function `agentes`, action informe). */
  expedienteId?: string
}

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

export function NotificarClienteModal({
  open,
  onClose,
  caratula,
  estadoInterno,
  tipoTramite,
  clienteNombre,
  clienteTelefono,
  clienteTelefonoAlt,
  expedienteId,
}: NotificarClienteModalProps) {
  const [tipo, setTipo] = useState<TipoMensaje>(expedienteId ? 'informe' : 'seguimiento')
  const informe = useInformeCliente()
  const [mensaje, setMensaje] = useState('')
  const [telefonoSeleccionado, setTelefonoSeleccionado] = useState(clienteTelefono)
  const [copied, setCopied] = useState(false)
  const [advertencias, setAdvertencias] = useState<string[]>([])

  // Regenerar mensaje cuando cambia tipo
  useEffect(() => {
    if (!open) return
    if (tipo === 'informe') {
      if (!expedienteId) return
      setMensaje('')
      setAdvertencias([])
      informe.mutate(expedienteId, {
        onSuccess: (r) => { setMensaje(r.texto); setAdvertencias(r.advertencias ?? []) },
        onError: (e) => { toast.error(e instanceof Error ? e.message : 'No se pudo armar el informe'); setTipo('seguimiento') },
      })
      return
    }
    const msg = buildMensaje(tipo, clienteNombre, caratula, estadoInterno, tipoTramite)
    setMensaje(msg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo, open, clienteNombre, caratula, estadoInterno, tipoTramite, expedienteId])

  // Reset al abrir
  useEffect(() => {
    if (open) {
      setTipo(expedienteId ? 'informe' : 'seguimiento')
      setTelefonoSeleccionado(clienteTelefono)
      setCopied(false)
    }
  }, [open, clienteTelefono, expedienteId])

  function handleWhatsApp() {
    const numero = numeroWhatsApp(telefonoSeleccionado)
    const url = `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  function handleCopy() {
    navigator.clipboard.writeText(mensaje).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast.success('Mensaje copiado')
    })
  }

  if (!open) return null

  const phones = [clienteTelefono, clienteTelefonoAlt].filter(Boolean) as string[]

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50 dark:bg-black/70" onClick={onClose} />

      <div className="relative z-10 w-full max-w-lg app-card shadow-2xl">

        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-100 dark:border-white/10 px-5 py-4">
          <div>
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">Notificar al cliente</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{clienteNombre}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">

          {/* Tipo de mensaje */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
              Tipo de comunicación
            </label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {TIPOS.filter(t => t.id !== 'informe' || expedienteId).map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTipo(t.id)}
                  className={cn(
                    'rounded-lg border px-3 py-2 text-left transition-colors',
                    tipo === t.id
                      ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-700 dark:text-cyan-200'
                      : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-white/20 hover:bg-zinc-50 dark:hover:bg-white/5'
                  )}
                >
                  <p className="text-xs font-medium">{t.label}</p>
                  <p className="text-[10px] opacity-70 mt-0.5 hidden sm:block">{t.descripcion}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Mensaje */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
              Mensaje (editable)
            </label>
            {tipo === 'informe' && informe.isPending && (
              <p className="mb-2 flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> El agente está leyendo el expediente y redactando…</p>
            )}
            {tipo === 'informe' && !informe.isPending && mensaje && advertencias.length === 0 && (
              <p className="mb-2 flex items-center gap-1.5 text-xs text-zinc-500"><Sparkles className="h-3.5 w-3.5" /> Redactado por IA y cotejado con el expediente (fechas, montos, nombres y parte). Igual, leelo antes de mandarlo.</p>
            )}
            {tipo === 'informe' && !informe.isPending && advertencias.length > 0 && (
              <div className="mb-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="font-semibold">Revisá esto antes de mandarlo: el control encontró datos que no figuran en el expediente.</p>
                <ul className="mt-1 list-disc pl-4">{advertencias.map((a) => <li key={a}>{a}</li>)}</ul>
              </div>
            )}
            <textarea
              value={mensaje}
              onChange={e => setMensaje(e.target.value)}
              rows={tipo === 'informe' ? 10 : 5}
              className="field w-full placeholder-zinc-400 resize-none"
            />
          </div>

          {/* Selección de teléfono si hay más de uno */}
          {phones.length > 1 && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
                Enviar a
              </label>
              <div className="flex gap-2">
                {phones.map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setTelefonoSeleccionado(p)}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
                      telefonoSeleccionado === p
                        ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400'
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-zinc-100 dark:border-white/10 px-5 py-4">
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-white/5 px-3 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/10 transition-colors"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          <button
            type="button"
            onClick={handleWhatsApp}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400 transition-colors"
          >
            <MessageCircle className="h-4 w-4" />
            Abrir WhatsApp
          </button>
        </div>

      </div>
    </div>,
    document.body
  )
}
