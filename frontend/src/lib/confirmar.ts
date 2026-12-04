// Confirmación con el cuadro propio de la app (en lugar de window.confirm, que en el iPhone sale como alerta de
// Safari con la dirección de la página). Se usa así:  if (!(await confirmar({ descripcion: '…' }))) return
// El cuadro vive en <ConfirmarHost /> (App.tsx). Para lo que se puede revertir, mejor avisoConDeshacer (toast-store).
import { create } from 'zustand'

export type OpcionesConfirmar = {
  titulo?: string
  descripcion: string
  /** Texto del botón que confirma (por defecto «Confirmar»). */
  confirmar?: string
  cancelar?: string
  /** 'danger' (rojo) para borrar o descartar; 'warning' para el resto. */
  variante?: 'danger' | 'warning'
}

type Pedido = OpcionesConfirmar & { resolver: (ok: boolean) => void }

export const useConfirmarStore = create<{ pedido: Pedido | null; set: (p: Pedido | null) => void }>()((set) => ({
  pedido: null,
  set: (pedido) => set({ pedido }),
}))

export function confirmar(opciones: OpcionesConfirmar): Promise<boolean> {
  const anterior = useConfirmarStore.getState().pedido
  anterior?.resolver(false)
  return new Promise((resolve) => {
    useConfirmarStore.getState().set({ ...opciones, resolver: resolve })
  })
}
