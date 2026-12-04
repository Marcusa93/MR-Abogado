// Motivo de descarte en un toque (contenido_propuestas / contenidos.motivo_descarte). Las propuestas siguientes leen
// los de los últimos 30 días (reels-fabrica, _shared/propuestas-core.ts) para no repetir lo que Marco no quiso.
// Los mismos motivos que los botones de Telegram (telegram-contenido-webhook, MOTIVOS_DESCARTE).
import { createClient } from '@/lib/supabase/client'
import { toast, useToastStore } from '@/stores/toast-store'

export type MotivoDescarte = 'tema' | 'texto' | 'imagen' | 'repetido' | 'momento' | 'otro'

export const MOTIVOS_DESCARTE: { valor: MotivoDescarte; label: string }[] = [
  { valor: 'tema', label: 'El tema' },
  { valor: 'texto', label: 'El texto' },
  { valor: 'imagen', label: 'La imagen' },
  { valor: 'repetido', label: 'Repetido' },
  { valor: 'momento', label: 'No es el momento' },
  { valor: 'otro', label: 'Otro' },
]

/** Después de descartar: un aviso con los motivos; tocar uno lo anota. Si no toca ninguno, queda sin motivo. */
export function pedirMotivoDescarte(tabla: 'contenido_propuestas' | 'contenidos', id: string, titulo = 'Descartada') {
  useToastStore.getState().addToast({
    type: 'info',
    title: titulo,
    description: '¿Qué no te gustó? Las próximas propuestas lo tienen en cuenta.',
    duration: 12000,
    opciones: MOTIVOS_DESCARTE.map((m) => ({
      label: m.label,
      onClick: () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        void (createClient().from as any)(tabla).update({ motivo_descarte: m.valor }).eq('id', id)
          .then(({ error }: { error: unknown }) => { if (error) toast.error('No se pudo anotar el motivo') })
      },
    })),
  })
}
