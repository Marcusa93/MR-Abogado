// Número sobre el ícono de la app instalada (como WhatsApp): las novedades del SAE sin leer, el mismo número que la
// barra de abajo. Se actualiza con esa consulta (cada minuto y al marcar una como leída); en 0, el ícono queda limpio.
// Navegadores sin la función (o la app abierta en una pestaña común): no hace nada.
import { useEffect } from 'react'
import { useSidebarBadges } from '@/hooks/use-sidebar-badges'

type ConNumero = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }

export function ponerNumeroEnIcono(n: number) {
  const nav = navigator as ConNumero
  if (!nav.setAppBadge) return
  const p = n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge?.()
  p?.catch(() => { /* sin permiso de avisos o no instalada: se ignora */ })
}

export function useNumeroEnIcono() {
  const { saeNotifUnread } = useSidebarBadges()
  useEffect(() => { ponerNumeroEnIcono(saeNotifUnread) }, [saeNotifUnread])
}
