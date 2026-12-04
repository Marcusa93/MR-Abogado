import { useConfirmarStore } from '@/lib/confirmar'
import { ConfirmDialog } from './confirm-dialog'

/** El cuadro de confirmación de toda la app (ver lib/confirmar). */
export function ConfirmarHost() {
  const pedido = useConfirmarStore((s) => s.pedido)
  const set = useConfirmarStore((s) => s.set)
  if (!pedido) return null

  const responder = (ok: boolean) => {
    if (useConfirmarStore.getState().pedido !== pedido) return
    set(null)
    pedido.resolver(ok)
  }

  return (
    <ConfirmDialog
      open
      onClose={() => responder(false)}
      onConfirm={() => responder(true)}
      title={pedido.titulo ?? '¿Seguro?'}
      description={pedido.descripcion}
      confirmLabel={pedido.confirmar ?? 'Confirmar'}
      cancelLabel={pedido.cancelar ?? 'Cancelar'}
      variant={pedido.variante ?? 'danger'}
    />
  )
}
