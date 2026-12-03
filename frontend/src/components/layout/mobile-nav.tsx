import { Link, useLocation } from 'react-router-dom'
import { Sun, Bell, FolderOpen, ClipboardList, CalendarDays, Menu } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useSidebarBadges } from '@/hooks/use-sidebar-badges'
import { useAuthStore } from '@/stores/auth-store'
import { useAvisosMas } from './menu-mas'

interface MobileNavProps {
  onOpenMenu: () => void
}

type Badge = 'agenda' | 'sae'
interface ItemBarra { href: string; label: string; icon: typeof Sun; badge?: Badge }

const NOVEDADES: ItemBarra = { href: '/notificaciones', label: 'Novedades', icon: Bell, badge: 'sae' }
const INICIO: ItemBarra = { href: '/inicio', label: 'Inicio', icon: Sun }
const FIJOS: ItemBarra[] = [
  { href: '/expedientes', label: 'Expedientes', icon: FolderOpen },
  { href: '/consultas', label: 'Consultas', icon: ClipboardList },
  { href: '/agenda', label: 'Agenda', icon: CalendarDays, badge: 'agenda' },
]

/** Primer lugar de la barra: Novedades del SAE (lo urgente del día); la secretaria conserva Inicio. Al inicio se
 *  vuelve siempre con el logo del encabezado. */
function itemsBarra(rol: string | undefined): ItemBarra[] {
  return [rol === 'SECRETARIA' ? INICIO : NOVEDADES, ...FIJOS]
}

export function hrefsBarra(rol: string | undefined): string[] {
  return itemsBarra(rol).map((i) => i.href)
}

/**
 * Barra inferior para el celular: las cuatro secciones de todos los días a un toque
 * y "Más" abre el panel con el resto (menu-mas.tsx). Solo se ve por debajo de lg (en escritorio está la barra lateral).
 * Marca el <body> con data-bottom-nav para que los botones flotantes (BogaBot, chat, toasts)
 * se corran hacia arriba (ver --bottom-nav-h en index.css).
 */
export function MobileNav({ onOpenMenu }: MobileNavProps) {
  const { pathname } = useLocation()
  const badges = useSidebarBadges()
  const rol = useAuthStore((s) => s.profile?.rol)
  const avisosMas = useAvisosMas()

  return (
    <nav
      data-bottom-nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--sidebar-border)] bg-[var(--sidebar-bg)]/95 backdrop-blur-md lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5">
        {itemsBarra(rol).map(({ href, label, icon: Icon, badge }) => {
          const active = pathname.startsWith(href)
          const count = badge === 'agenda' ? badges.turnosHoy : badge === 'sae' ? badges.saeNotifUnread : 0
          return (
            <Link
              key={href}
              to={href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center gap-1 text-[10.5px] font-semibold transition-colors',
                active ? 'text-white' : 'text-zinc-500 active:text-zinc-200',
              )}
            >
              {active && <span className="absolute inset-x-5 top-0 h-[3px] rounded-b-full bg-[var(--brand-accent)]" aria-hidden />}
              <span className="relative">
                <Icon className={cn('h-[22px] w-[22px]', active && 'text-[var(--brand-accent)]')} />
                {count > 0 && (
                  <span
                    className={cn(
                      'absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold tabular-nums',
                      badge === 'sae' ? 'bg-cyan-400 text-cyan-950' : 'bg-white text-[#1c2633]',
                    )}
                  >
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </span>
              {label}
            </Link>
          )
        })}
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label={avisosMas > 0 ? `Más secciones (${avisosMas} pendientes)` : 'Más secciones'}
          className="flex flex-col items-center justify-center gap-1 text-[10.5px] font-semibold text-zinc-500 active:text-zinc-200"
        >
          <span className="relative">
            <Menu className="h-[22px] w-[22px]" />
            {avisosMas > 0 && (
              <span className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-cyan-400 ring-2 ring-[var(--sidebar-bg)]" aria-hidden />
            )}
          </span>
          Más
        </button>
      </div>
    </nav>
  )
}
