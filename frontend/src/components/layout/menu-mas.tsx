// «Más» del celular: un panel que sube desde abajo con las secciones que no están en la barra, en botones grandes y
// agrupadas (Trabajo, Estudio, Consulta). Reemplaza la barra lateral entera, que en el celular era una lista larga.
// En computadora sigue la barra lateral (sidebar.tsx); las dos leen las mismas secciones (useNavItemsVisibles).
import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LogOut, Settings, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { borrarCacheLocal } from '@/lib/cache-local'
import { createClient } from '@/lib/supabase/client'
import { useAuthStore } from '@/stores/auth-store'
import { displayRol } from '@/lib/utils/display-rol'
import { useSidebarBadges } from '@/hooks/use-sidebar-badges'
import { useNavItemsVisibles, type NavItem } from './sidebar'
import { PushToggle } from './push-toggle'
import { hrefsBarra } from './mobile-nav'

type Grupo = 'trabajo' | 'estudio' | 'consulta'

const GRUPO_DE: Record<string, Grupo> = {
  '/inicio': 'trabajo',
  '/notificaciones': 'trabajo',
  '/criterio': 'trabajo',
  '/clientes': 'trabajo',
  '/tareas': 'trabajo',
  '/agentes': 'trabajo',
  '/escritos': 'trabajo',
  '/mi-trabajo': 'trabajo',
  '/caja': 'estudio',
  '/direccion': 'estudio',
  '/contenidos': 'estudio',
  '/editorial': 'estudio',
  '/informes': 'estudio',
  '/contactos-profesionales': 'estudio',
  '/actividad': 'estudio',
  '/normativa': 'consulta',
  '/jurisprudencia': 'consulta',
  '/calculadora-plazos': 'consulta',
  '/calculadora-danos': 'consulta',
  '/buscar-audiencias': 'consulta',
  '/aprendizajes': 'consulta',
}

const GRUPOS: { key: Grupo; label: string }[] = [
  { key: 'trabajo', label: 'Trabajo' },
  { key: 'estudio', label: 'Estudio' },
  { key: 'consulta', label: 'Consulta' },
]

/** Lo que espera a Marco en Caja › Para validar (solo quien administra la caja). */
export function useCajaPorValidar(): number {
  const userId = useAuthStore((s) => s.user?.id)
  const { data = 0 } = useQuery({
    queryKey: ['sidebar-badges', 'caja-por-validar', userId],
    enabled: !!userId,
    staleTime: 60_000,
    refetchInterval: 300_000,
    queryFn: async () => {
      const supabase = createClient()
      const { data: admin } = await supabase.rpc('can_admin_caja' as never)
      if (!admin) return 0
      const { count, error } = await supabase
        .from('caja_pendientes' as never)
        .select('*', { count: 'exact', head: true })
        .eq('estado', 'pendiente')
        .is('deleted_at', null)
      if (error) return 0
      return count ?? 0
    },
  })
  return data
}

/** Avisos de lo que quedó dentro de «Más»: el punto sobre el botón. */
export function useAvisosMas(): number {
  const profile = useAuthStore((s) => s.profile)
  const badges = useSidebarBadges()
  const caja = useCajaPorValidar()
  const enBarra = hrefsBarra(profile?.rol)
  const novedades = enBarra.includes('/notificaciones') ? 0 : badges.saeNotifUnread
  return novedades + caja
}

export function MenuMas({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const profile = useAuthStore((s) => s.profile)
  const badges = useSidebarBadges()
  const caja = useCajaPorValidar()
  const items = useNavItemsVisibles()
  const enBarra = hrefsBarra(profile?.rol)

  // Se cierra al navegar y con Escape; mientras está abierto, la página de atrás no se desplaza.
  useEffect(() => { onClose() }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])

  if (!open) return null

  const contador = (item: NavItem): number => {
    if (item.href === '/notificaciones') return badges.saeNotifUnread
    if (item.href === '/caja') return caja
    if (item.href === '/agenda') return badges.turnosHoy
    if (item.href === '/agentes') return badges.agentesPendientes
    return 0
  }

  const resto = items.filter((i) => !enBarra.includes(i.href))
  const nombre = profile ? `${profile.nombre ?? ''} ${profile.apellido ?? ''}`.trim() : 'Usuario'

  async function salir() {
    const supabase = createClient()
    await borrarCacheLocal()
    await supabase.auth.signOut({ scope: 'local' })
    queryClient.clear()
    useAuthStore.getState().reset()
    navigate('/login', { replace: true })
  }

  return (
    <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Más secciones">
      <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={onClose} />
      <div
        className="absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-3xl border-t border-[var(--sidebar-border)] bg-[var(--sidebar-bg)] shadow-2xl animate-slide-up"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/20" aria-hidden />

        {/* Quién soy, avisos del dispositivo, configuración y salir */}
        <div className="flex items-center gap-2 border-b border-[var(--sidebar-border)] px-4 pb-3 pt-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-white">{nombre}</p>
            <p className="eyebrow mt-0.5 truncate">{displayRol(profile)}</p>
          </div>
          <PushToggle />
          <Link to="/configuracion" aria-label="Configuración" className="rounded-lg p-2 text-zinc-300 hover:bg-white/5">
            <Settings className="h-5 w-5" />
          </Link>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 text-zinc-300 hover:bg-white/5">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4">
          {GRUPOS.map(({ key, label }) => {
            const delGrupo = resto.filter((i) => (GRUPO_DE[i.href] ?? 'estudio') === key)
            if (!delGrupo.length) return null
            return (
              <section key={key}>
                <h2 className="mb-2 px-1 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">{label}</h2>
                <div className="grid grid-cols-3 gap-2">
                  {delGrupo.map((item) => {
                    const Icon = item.icon
                    const activo = pathname.startsWith(item.href)
                    const n = contador(item)
                    return (
                      <Link
                        key={item.href}
                        to={item.href}
                        aria-current={activo ? 'page' : undefined}
                        className={cn(
                          'relative flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-2xl border px-1.5 py-3 text-center text-[11.5px] font-semibold leading-tight transition-colors',
                          activo
                            ? 'border-[var(--brand-accent)]/50 bg-[rgb(102_172_204/0.13)] text-white'
                            : 'border-white/[0.06] bg-white/[0.03] text-zinc-300 active:bg-white/[0.08]',
                        )}
                      >
                        <Icon className={cn('h-6 w-6', activo ? 'text-[var(--brand-accent)]' : 'text-zinc-400')} />
                        {item.label}
                        {n > 0 && (
                          <span className="absolute right-1.5 top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-cyan-400 px-1 text-[10px] font-bold tabular-nums text-cyan-950">
                            {n > 99 ? '99+' : n}
                          </span>
                        )}
                      </Link>
                    )
                  })}
                </div>
              </section>
            )
          })}

          <button
            type="button"
            onClick={salir}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/[0.06] px-4 py-3 text-[13px] font-semibold text-red-400 active:bg-red-500/10"
          >
            <LogOut className="h-4 w-4" /> Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  )
}
