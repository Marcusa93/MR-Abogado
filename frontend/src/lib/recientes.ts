// Lo último que se abrió en este dispositivo (expedientes, clientes, consultas), para el buscador: al tocar la lupa,
// antes de escribir, aparecen arriba. Queda en el navegador a nombre del usuario y se borra al cerrar sesión.
import { useEffect } from 'react'
import { useAuthStore } from '@/stores/auth-store'

export type TipoReciente = 'expediente' | 'cliente' | 'consulta'
export type Reciente = { tipo: TipoReciente; id: string; titulo: string; detalle?: string; t: number }

const MAX = 8
const PREFIJO = 'recientes:'

const clave = (userId: string) => `${PREFIJO}${userId}`

export function leerRecientes(userId: string | undefined): Reciente[] {
  if (!userId) return []
  try {
    const v = JSON.parse(localStorage.getItem(clave(userId)) ?? '[]')
    return Array.isArray(v) ? (v as Reciente[]) : []
  } catch {
    return []
  }
}

export function registrarReciente(userId: string, r: Omit<Reciente, 't'>) {
  try {
    const lista = leerRecientes(userId).filter((x) => !(x.tipo === r.tipo && x.id === r.id))
    lista.unshift({ ...r, t: Date.now() })
    localStorage.setItem(clave(userId), JSON.stringify(lista.slice(0, MAX)))
  } catch { /* sin almacenamiento: no se recuerda */ }
}

export function borrarRecientes() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIJO)) localStorage.removeItem(k)
  } catch { /* nada */ }
}

/** En la ficha: cuando hay título, la anota como abierta recién. */
export function useRegistrarReciente(tipo: TipoReciente, id: string | undefined, titulo: string | null | undefined, detalle?: string | null) {
  const userId = useAuthStore((s) => s.user?.id)
  useEffect(() => {
    if (!userId || !id || !titulo?.trim()) return
    registrarReciente(userId, { tipo, id, titulo: titulo.trim(), detalle: detalle?.trim() || undefined })
  }, [userId, tipo, id, titulo, detalle])
}
