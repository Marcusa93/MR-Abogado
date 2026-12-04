// Invitación a activar los avisos en el teléfono (notificaciones push): cada notificación del SAE, los plazos por
// vencer y las audiencias llegan aunque la app esté cerrada, y tocar el aviso abre el expediente.
// Aparece en el celular mientras el teléfono no esté suscripto; «Ahora no» la esconde 14 días.
// Activados, «Probar» manda un aviso de prueba a este mismo teléfono (send-push-notification solo deja mandarse a uno mismo).
import { useState } from 'react'
import { BellRing, Check, Loader2, Share, X } from 'lucide-react'
import { usePushNotifications } from '@/hooks/use-push-notifications'
import { createClient } from '@/lib/supabase/client'
import { toast } from '@/stores/toast-store'

const CLAVE = 'avisos-invitacion-cerrada'
const ESPERA_MS = 14 * 24 * 60 * 60 * 1000
const TACTIL = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

function cerradaHace(): boolean {
  const t = Number(localStorage.getItem(CLAVE) ?? 0)
  return Date.now() - t < ESPERA_MS
}

export async function probarAviso(): Promise<void> {
  const { data, error } = await createClient().functions.invoke('send-push-notification', {
    body: {
      payload: {
        title: 'Avisos activados',
        body: 'Así te van a llegar las notificaciones del SAE, los plazos y las audiencias.',
        url: '/notificaciones',
        tag: 'prueba',
      },
    },
  })
  if (error) throw error
  if (!(data as { sent?: number })?.sent) throw new Error('El teléfono no recibió el aviso. Desactivalos y volvé a activarlos.')
}

export function InvitacionAvisos() {
  const { capabilities, isSubscribed, isBusy, subscribe, error } = usePushNotifications()
  const [cerrada, setCerrada] = useState(cerradaHace)
  const [recienActivados, setRecienActivados] = useState(false)
  const [probando, setProbando] = useState(false)

  if (!TACTIL || cerrada) return null
  if (capabilities.isIOSNonSafari) return null
  if (isSubscribed && !recienActivados) return null
  if (!capabilities.supported && !capabilities.requiresInstall) return null

  const cerrar = () => {
    localStorage.setItem(CLAVE, String(Date.now()))
    setCerrada(true)
  }

  const activar = async () => {
    if (await subscribe()) setRecienActivados(true)
  }

  const probar = async () => {
    setProbando(true)
    try {
      await probarAviso()
      toast.success('Aviso enviado', 'Tiene que aparecer en unos segundos.')
    } catch (e) {
      toast.error('No llegó el aviso', e instanceof Error ? e.message : undefined)
    } finally {
      setProbando(false)
    }
  }

  return (
    <div className="mb-4 rounded-xl border border-[var(--brand-accent)]/30 bg-[var(--brand-accent)]/[0.07] p-3.5 lg:hidden">
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-accent)]" />
        <div className="min-w-0 flex-1">
          {recienActivados ? (
            <>
              <p className="text-sm font-bold text-zinc-900 dark:text-white">Avisos activados en este teléfono</p>
              <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-300">Probalo: te mandamos uno ahora.</p>
            </>
          ) : capabilities.requiresInstall ? (
            <>
              <p className="text-sm font-bold text-zinc-900 dark:text-white">Avisos en el teléfono</p>
              <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-300">
                En el iPhone llegan con la app instalada: tocá <Share className="inline h-3.5 w-3.5 align-[-2px]" /> Compartir
                y «Agregar a pantalla de inicio»; después abrila desde el ícono y activalos acá.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-bold text-zinc-900 dark:text-white">Activá los avisos en este teléfono</p>
              <p className="mt-0.5 text-[12.5px] text-zinc-600 dark:text-zinc-300">
                Te llega cada notificación del SAE, los plazos por vencer y las audiencias de mañana, aunque la app esté
                cerrada. Tocar el aviso abre el expediente.
              </p>
              {error && <p className="mt-1 text-[12px] text-red-600 dark:text-red-400">{error}</p>}
            </>
          )}
          <div className="mt-2.5 flex flex-wrap gap-2">
            {recienActivados ? (
              <>
                <button type="button" onClick={probar} disabled={probando} className="btn btn-primary btn-sm">
                  {probando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BellRing className="h-3.5 w-3.5" />} Probar
                </button>
                <button type="button" onClick={cerrar} className="btn btn-ghost btn-sm"><Check className="h-3.5 w-3.5" /> Listo</button>
              </>
            ) : !capabilities.requiresInstall ? (
              <>
                <button type="button" onClick={activar} disabled={isBusy} className="btn btn-primary btn-sm">
                  {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Activar avisos
                </button>
                <button type="button" onClick={cerrar} className="btn btn-ghost btn-sm">Ahora no</button>
              </>
            ) : null}
          </div>
        </div>
        {!recienActivados && (
          <button type="button" onClick={cerrar} aria-label="Cerrar" className="-m-1 rounded-lg p-1 text-zinc-500 hover:bg-white/5">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
}
