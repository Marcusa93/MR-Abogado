import { create } from 'zustand'

/**
 * Vista inmersiva: una pantalla (hoy, Expediente LM) pide todo el espacio.
 * El layout pliega la barra lateral, saca el padding y oculta lo que flota encima
 * (burbuja de Bogabot, aviso de instalar la app, tour automático). No se guarda:
 * dura mientras la pantalla está montada.
 */
interface VistaInmersivaState {
  activa: boolean
  setActiva: (activa: boolean) => void
}

export const useVistaInmersiva = create<VistaInmersivaState>()((set) => ({
  activa: false,
  setActiva: (activa) => set({ activa }),
}))
