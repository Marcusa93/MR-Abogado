import { FallaDeCarga } from './falla-de-carga'
import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Sidebar } from './sidebar'
import { Header } from './header'
import { MobileNav } from './mobile-nav'
import { MenuMas } from './menu-mas'
import { TirarParaActualizar, useRestaurarScroll } from './desplazamiento'
import { InvitacionAvisos } from './invitacion-avisos'
import { PendientesEnvio } from './pendientes-envio'
import { useAlertasRealtime, requestNotificationPermission } from '@/hooks/use-alertas'
import { useKeyboardShortcuts } from '@/hooks/use-keyboard-shortcuts'
import { useNumeroEnIcono } from '@/hooks/use-numero-en-icono'
import { useOnboardingStore } from '@/stores/onboarding-store'
import { useVistaInmersiva } from '@/stores/vista-inmersiva-store'
import { cn } from '@/lib/utils'
import { WifiOff } from 'lucide-react'

// Se cargan después de la primera pantalla: la app abre más rápido, sobre todo con datos móviles.
const BogaBotChat = lazy(() => import('@/components/chat/bogabot-chat').then((m) => ({ default: m.BogaBotChat })))
const OnboardingTour = lazy(() => import('@/components/shared/onboarding-tour').then((m) => ({ default: m.OnboardingTour })))
const InstallPwaPrompt = lazy(() => import('@/components/shared/install-pwa-prompt').then((m) => ({ default: m.InstallPwaPrompt })))
const CommandPalette = lazy(() => import('@/components/shared/command-palette').then((m) => ({ default: m.CommandPalette })))

/** Pantallas de entrada donde se invita a activar los avisos del teléfono. */
const RUTAS_INVITACION = new Set(['/', '/dashboard', '/hoy', '/notificaciones'])

export function DashboardLayout() {
  const realtimeStatus = useAlertasRealtime()
  useKeyboardShortcuts()
  useNumeroEnIcono()
  const [isCollapsed, setIsCollapsed] = useState(() => localStorage.getItem('sidebar-collapsed') === 'true')
  const [isMobileOpen, setIsMobileOpen] = useState(false)
  const cerrarMenu = useCallback(() => setIsMobileOpen(false), [])

  // Mientras se baja por la página, el botón flotante de BogaBot se corre para no tapar contenido (CSS en index.css,
  // body[data-scroll-abajo]); vuelve al subir o al quedarse quieto.
  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = mainRef.current
    if (!el) return
    let ultimo = el.scrollTop
    let quieto: ReturnType<typeof setTimeout> | undefined
    const onScroll = () => {
      const y = el.scrollTop
      if (y > ultimo + 6 && y > 80) document.body.dataset.scrollAbajo = '1'
      else if (y < ultimo - 6) delete document.body.dataset.scrollAbajo
      ultimo = y
      clearTimeout(quieto)
      quieto = setTimeout(() => { delete document.body.dataset.scrollAbajo }, 1200)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => { el.removeEventListener('scroll', onScroll); clearTimeout(quieto); delete document.body.dataset.scrollAbajo }
  }, [])
  useRestaurarScroll(mainRef)
  const { pathname } = useLocation()
  // Sin conexión se ve lo último guardado en el celular (lib/cache-local.ts); el aviso lo dice.
  const [sinConexion, setSinConexion] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine)
  useEffect(() => {
    const on = () => setSinConexion(false)
    const off = () => setSinConexion(true)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  const onboardingCompleted = useOnboardingStore((s) => s.completed)
  const openOnboarding = useOnboardingStore((s) => s.open)
  const inmersiva = useVistaInmersiva((s) => s.activa)
  // En la vista inmersiva la barra arranca plegada; abrirla no cambia la preferencia guardada.
  const [abiertaEnInmersiva, setAbiertaEnInmersiva] = useState(false)
  useEffect(() => { if (!inmersiva) setAbiertaEnInmersiva(false) }, [inmersiva])

  useEffect(() => {
    setIsMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    requestNotificationPermission()
  }, [])

  // Abrir tour automáticamente la primera vez que el usuario entra al CRM
  useEffect(() => {
    if (!onboardingCompleted && !inmersiva) {
      const timer = setTimeout(() => openOnboarding(), 600)
      return () => clearTimeout(timer)
    }
  }, [onboardingCompleted, openOnboarding, inmersiva])

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 1024) setIsMobileOpen(false)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--layout-bg)]">
      {/* «Más» del celular: panel con el resto de las secciones (la barra lateral queda para computadora) */}
      <MenuMas open={isMobileOpen} onClose={cerrarMenu} />

      {/* Sidebar */}
      <div
        className="fixed inset-y-0 left-0 z-50 -translate-x-full lg:relative lg:z-auto lg:translate-x-0"
      >
        <Sidebar
          isCollapsed={inmersiva ? !abiertaEnInmersiva && !isMobileOpen : isCollapsed}
          onToggle={() => {
            if (inmersiva) { setAbiertaEnInmersiva((v) => !v); return }
            const next = !isCollapsed
            setIsCollapsed(next)
            localStorage.setItem('sidebar-collapsed', String(next))
          }}
        />
      </div>

      {/* Main area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header />

        {sinConexion ? (
          <div className="flex items-center justify-center gap-2 bg-zinc-500/10 border-b border-zinc-500/20 px-4 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
            <WifiOff className="h-3.5 w-3.5" />
            Sin conexión: ves lo último que abriste; lo que cargues se envía al volver la señal
          </div>
        ) : realtimeStatus === 'disconnected' && (
          <div className="flex items-center justify-center gap-2 bg-amber-500/10 border-b border-amber-500/20 px-4 py-1.5 text-xs text-amber-600 dark:text-amber-400">
            <WifiOff className="h-3.5 w-3.5" />
            Las alertas en tiempo real pueden estar demoradas — reconectando...
          </div>
        )}

        <PendientesEnvio />
        <FallaDeCarga />

        <main ref={mainRef} className={cn(
          'dashboard-shell mesh-gradient-bg flex-1',
          inmersiva
            ? 'overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0'
            : 'overflow-y-auto p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8',
        )}>
          <div className={cn('animate-fade-in', inmersiva ? 'h-full' : 'mx-auto min-h-full max-w-[1440px]')}>
            {!inmersiva && RUTAS_INVITACION.has(pathname) && <InvitacionAvisos />}
            <Outlet />
          </div>
        </main>
      </div>

      <MobileNav onOpenMenu={() => setIsMobileOpen(true)} />
      <TirarParaActualizar mainRef={mainRef} activo={!inmersiva} />
      <Suspense fallback={null}>
        {!inmersiva && <BogaBotChat />}
        <OnboardingTour />
        {!inmersiva && <InstallPwaPrompt />}
        <CommandPalette />
      </Suspense>
    </div>
  )
}
