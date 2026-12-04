import { create } from 'zustand'

export type ToastType = 'success' | 'error' | 'info' | 'warning'

export interface Toast {
  id: string
  type: ToastType
  title: string
  description?: string
  /** Botón dentro del aviso (ej. «Deshacer»). Tocarlo cierra el aviso. */
  action?: { label: string; onClick: () => void }
  /** Varias respuestas en un toque, debajo del texto (ej. el motivo de un descarte). Tocar una cierra el aviso. */
  opciones?: { label: string; onClick: () => void }[]
  /** Cuánto dura en pantalla, en milisegundos (por defecto 5000). */
  duration?: number
}

interface ToastState {
  toasts: Toast[]
  addToast: (toast: Omit<Toast, 'id'>) => string
  removeToast: (id: string) => void
}

let nextId = 0

export const useToastStore = create<ToastState>()((set) => ({
  toasts: [],

  addToast: (toast) => {
    const id = `toast-${++nextId}`
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }))

    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }))
    }, toast.duration ?? 5000)
    return id
  },

  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}))

// ---------------------------------------------------------------------------
// Shorthand helpers — usable outside React components
// ---------------------------------------------------------------------------

export const toast = {
  success: (title: string, description?: string) =>
    useToastStore.getState().addToast({ type: 'success', title, description }),

  error: (title: string, description?: string) =>
    useToastStore.getState().addToast({ type: 'error', title, description }),

  info: (title: string, description?: string) =>
    useToastStore.getState().addToast({ type: 'info', title, description }),

  warning: (title: string, description?: string) =>
    useToastStore.getState().addToast({ type: 'warning', title, description }),
}

/**
 * Hecho, con «Deshacer»: la acción ya se hizo; el aviso dura 8 segundos y, si lo tocan, corre `deshacer`.
 * Reemplaza al «¿Estás seguro?» en lo que se puede revertir.
 */
export function avisoConDeshacer(title: string, deshacer: () => Promise<unknown> | unknown, description?: string) {
  useToastStore.getState().addToast({
    type: 'success',
    title,
    description,
    duration: 8000,
    action: {
      label: 'Deshacer',
      onClick: () => {
        void Promise.resolve()
          .then(deshacer)
          .then(() => toast.info('Listo, quedó como estaba'))
          .catch((e) => toast.error('No se pudo deshacer', e instanceof Error ? e.message : undefined))
      },
    },
  })
}
