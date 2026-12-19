import { ListSkeleton } from '@/components/shared/loading-skeleton'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AuthGuard } from '@/components/auth/auth-guard'
import { DashboardLayout } from '@/components/layout/dashboard-layout'
import { ErrorBoundary } from '@/components/shared/error-boundary'

// Una sola pantalla de inicio para todos los roles (los bloques cambian según el rol).
function HomeRedirect() {
  return <Navigate to="/inicio" replace />
}

// Lazy load pages with automatic retry on chunk load failure (after deploys)
import { lazy, Suspense, type ComponentType } from 'react'

function lazyWithRetry(importFn: () => Promise<{ default: ComponentType<any> }>) {
  return lazy(() =>
    importFn().catch(() => {
      // Chunk probably changed after a new deploy — reload once
      const key = 'chunk_reload'
      const last = sessionStorage.getItem(key)
      if (!last || Date.now() - Number(last) > 10_000) {
        sessionStorage.setItem(key, String(Date.now()))
        window.location.reload()
      }
      // Return a no-op component so TS is happy (reload happens before render)
      return { default: (() => null) as unknown as ComponentType<any> }
    }),
  )
}

const LoginPage = lazyWithRetry(() => import('@/pages/login'))
const DashboardPage = lazyWithRetry(() => import('@/pages/dashboard'))
const ExpedientesPage = lazyWithRetry(() => import('@/pages/expedientes'))
const ExpedienteDetailPage = lazyWithRetry(() => import('@/pages/expediente-detail'))
const NuevoExpedientePage = lazyWithRetry(() => import('@/pages/nuevo-expediente'))
const ClientesPage = lazyWithRetry(() => import('@/pages/clientes'))
const ClienteDetailPage = lazyWithRetry(() => import('@/pages/cliente-detail'))
const ResolverClientesPage = lazyWithRetry(() => import('@/pages/resolver-clientes'))
const NuevoClientePage = lazyWithRetry(() => import('@/pages/nuevo-cliente'))
const KanbanPage = lazyWithRetry(() => import('@/pages/kanban'))
const TareasPage = lazyWithRetry(() => import('@/pages/tareas'))
const AgentesPage = lazyWithRetry(() => import('@/pages/agentes'))
const AgendaPage = lazyWithRetry(() => import('@/pages/agenda'))
const AgendaSecretariaPage = lazyWithRetry(() => import('@/pages/agenda-secretaria'))
const AlertasPage = lazyWithRetry(() => import('@/pages/alertas'))
const InformesPage = lazyWithRetry(() => import('@/pages/informes'))
const DireccionPage = lazyWithRetry(() => import('@/pages/direccion'))
const ConfiguracionPage = lazyWithRetry(() => import('@/pages/configuracion'))
const ActividadPage = lazyWithRetry(() => import('@/pages/actividad'))
const ImportarExcelPage = lazyWithRetry(() => import('@/pages/importar-excel'))
const ImportarSaePage = lazyWithRetry(() => import('@/pages/importar-sae'))
const EscritosPage = lazyWithRetry(() => import('@/pages/escritos'))
const NormativaPage = lazyWithRetry(() => import('@/pages/normativa'))
const NormativaDetailPage = lazyWithRetry(() => import('@/pages/normativa-detail'))
const JurisprudenciaPage = lazyWithRetry(() => import('@/pages/jurisprudencia'))
const JurisprudenciaDetailPage = lazyWithRetry(() => import('@/pages/jurisprudencia-detail'))
const AprendizajesPage = lazyWithRetry(() => import('@/pages/aprendizajes'))
const BuscarAudienciasPage = lazyWithRetry(() => import('@/pages/buscar-audiencias'))
const CajaPage = lazyWithRetry(() => import('@/pages/caja'))
const HoyPage = lazyWithRetry(() => import('@/pages/hoy'))
const ContenidosPage = lazyWithRetry(() => import('@/pages/contenidos'))
const ContactosProfesionalesPage = lazyWithRetry(() => import('@/pages/contactos-profesionales'))
const NotificacionesSaePage = lazyWithRetry(() => import('@/pages/notificaciones-sae'))
const NotificacionesPage = lazyWithRetry(() => import('@/pages/notificaciones'))
const ConsultasPage = lazyWithRetry(() => import('@/pages/consultas'))
const ConsultaDetallePage = lazyWithRetry(() => import('@/pages/consulta-detalle'))
// tablero redirige a tareas (misma página unificada)
const TableroPage = lazyWithRetry(() => import('@/pages/tareas'))
const CalculadoraPlazosPage = lazyWithRetry(() => import('@/pages/calculadora-plazos'))
const CalculadoraDanosPage = lazyWithRetry(() => import('@/pages/calculadora-danos'))
const CriterioPage = lazyWithRetry(() => import('@/pages/criterio'))
const MiTrabajoPage = lazyWithRetry(() => import('@/pages/mi-trabajo'))
const EditorialPage = lazyWithRetry(() => import('@/pages/editorial'))
const EditorialArticuloPage = lazyWithRetry(() => import('@/pages/editorial-articulo'))
const SubirDocumentacionPage = lazyWithRetry(() => import('@/pages/subir-documentacion'))
const CobrosPage = lazyWithRetry(() => import('@/pages/cobros'))
const PortalCobrosPage = lazyWithRetry(() => import('@/pages/portal-cobros'))
const AuthCallbackPage = lazyWithRetry(() => import('@/pages/auth-callback'))
const McpAutorizarPage = lazyWithRetry(() => import('@/pages/mcp-autorizar'))
const ForcePasswordChangePage = lazyWithRetry(() => import('@/pages/force-password-change'))
const NotFoundPage = lazyWithRetry(() => import('@/pages/not-found'))

// Mientras baja la pantalla: la silueta de una página (título y lista), no una rueda.
function PageLoader() {
  return (
    <div role="status" aria-label="Cargando" className="space-y-5">
      <div className="flex items-center gap-3 animate-pulse">
        <div className="h-7 w-44 rounded-lg bg-zinc-200/80 dark:bg-white/10" />
        <div className="ml-auto h-9 w-28 rounded-lg bg-zinc-200/60 dark:bg-white/5" />
      </div>
      <ListSkeleton items={6} />
    </div>
  )
}

function SuspenseWrapper({ children }: { children: React.ReactNode }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>{children}</Suspense>
    </ErrorBoundary>
  )
}

export const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <SuspenseWrapper>
        <LoginPage />
      </SuspenseWrapper>
    ),
  },
  {
    path: '/auth/callback',
    element: (
      <SuspenseWrapper>
        <AuthCallbackPage />
      </SuspenseWrapper>
    ),
  },
  {
    // Permiso del conector de Claude: maneja su propia sesión y vuelve después del login
    path: '/mcp/autorizar',
    element: (
      <SuspenseWrapper>
        <McpAutorizarPage />
      </SuspenseWrapper>
    ),
  },
  {
    // Pública: el cliente sube la documentación con el enlace del estudio
    path: '/subir/:token',
    element: (
      <SuspenseWrapper>
        <SubirDocumentacionPage />
      </SuspenseWrapper>
    ),
  },
  {
    // Pública: el cliente ve su cartera de cobranza (solo lectura) con el enlace del estudio
    path: '/portal/cobros/:token',
    element: (
      <SuspenseWrapper>
        <PortalCobrosPage />
      </SuspenseWrapper>
    ),
  },
  {
    path: '/cambiar-contrasena',
    element: (
      <SuspenseWrapper>
        <ForcePasswordChangePage />
      </SuspenseWrapper>
    ),
  },
  {
    path: '/',
    element: (
      <AuthGuard>
        <DashboardLayout />
      </AuthGuard>
    ),
    children: [
      { index: true, element: <HomeRedirect /> },
      { path: 'panel', element: <HomeRedirect /> },
      { path: 'dashboard', element: <SuspenseWrapper><DashboardPage /></SuspenseWrapper> },
      { path: 'expedientes', element: <SuspenseWrapper><ExpedientesPage /></SuspenseWrapper> },
      // FIX: rutas específicas ANTES de :id para que no capturen "nuevo" como ID
      { path: 'expedientes/nuevo', element: <SuspenseWrapper><NuevoExpedientePage /></SuspenseWrapper> },
      { path: 'expedientes/:id', element: <SuspenseWrapper><ExpedienteDetailPage /></SuspenseWrapper> },
      { path: 'clientes', element: <SuspenseWrapper><ClientesPage /></SuspenseWrapper> },
      { path: 'clientes/nuevo', element: <SuspenseWrapper><NuevoClientePage /></SuspenseWrapper> },
      { path: 'clientes/resolver', element: <SuspenseWrapper><ResolverClientesPage /></SuspenseWrapper> },
      { path: 'clientes/:id', element: <SuspenseWrapper><ClienteDetailPage /></SuspenseWrapper> },
      { path: 'kanban', element: <SuspenseWrapper><KanbanPage /></SuspenseWrapper> },
      { path: 'tareas', element: <SuspenseWrapper><TareasPage /></SuspenseWrapper> },
      { path: 'agentes', element: <SuspenseWrapper><AgentesPage /></SuspenseWrapper> },
      { path: 'agenda', element: <SuspenseWrapper><AgendaPage /></SuspenseWrapper> },
      { path: 'calculadora-plazos', element: <SuspenseWrapper><CalculadoraPlazosPage /></SuspenseWrapper> },
      { path: 'calculadora-danos', element: <SuspenseWrapper><CalculadoraDanosPage /></SuspenseWrapper> },
      { path: 'alertas', element: <SuspenseWrapper><AlertasPage /></SuspenseWrapper> },
      { path: 'informes', element: <SuspenseWrapper><InformesPage /></SuspenseWrapper> },
      { path: 'direccion', element: <SuspenseWrapper><DireccionPage /></SuspenseWrapper> },
      { path: 'actividad', element: <SuspenseWrapper><ActividadPage /></SuspenseWrapper> },
      { path: 'configuracion', element: <SuspenseWrapper><ConfiguracionPage /></SuspenseWrapper> },
      { path: 'importar', element: <SuspenseWrapper><ImportarExcelPage /></SuspenseWrapper> },
      { path: 'importar-sae', element: <SuspenseWrapper><ImportarSaePage /></SuspenseWrapper> },
      { path: 'escritos/:id?', element: <SuspenseWrapper><EscritosPage /></SuspenseWrapper> },
      { path: 'normativa', element: <SuspenseWrapper><NormativaPage /></SuspenseWrapper> },
      { path: 'normativa/:id', element: <SuspenseWrapper><NormativaDetailPage /></SuspenseWrapper> },
      { path: 'jurisprudencia', element: <SuspenseWrapper><JurisprudenciaPage /></SuspenseWrapper> },
      { path: 'jurisprudencia/:id', element: <SuspenseWrapper><JurisprudenciaDetailPage /></SuspenseWrapper> },
      { path: 'aprendizajes', element: <SuspenseWrapper><AprendizajesPage /></SuspenseWrapper> },
      { path: 'buscar-audiencias', element: <SuspenseWrapper><BuscarAudienciasPage /></SuspenseWrapper> },
      { path: 'caja', element: <SuspenseWrapper><CajaPage /></SuspenseWrapper> },
      { path: 'cobros', element: <SuspenseWrapper><CobrosPage /></SuspenseWrapper> },
      { path: 'editorial', element: <SuspenseWrapper><EditorialPage /></SuspenseWrapper> },
      { path: 'editorial/:id', element: <SuspenseWrapper><EditorialArticuloPage /></SuspenseWrapper> },
      { path: 'inicio', element: <SuspenseWrapper><HoyPage /></SuspenseWrapper> },
      { path: 'hoy', element: <Navigate to="/inicio" replace /> },
      { path: 'criterio', element: <SuspenseWrapper><CriterioPage /></SuspenseWrapper> },
      { path: 'mi-trabajo', element: <SuspenseWrapper><MiTrabajoPage /></SuspenseWrapper> },
      { path: 'contenidos', element: <SuspenseWrapper><ContenidosPage /></SuspenseWrapper> },
      { path: 'contactos-profesionales', element: <SuspenseWrapper><ContactosProfesionalesPage /></SuspenseWrapper> },
      { path: 'notificaciones-sae', element: <SuspenseWrapper><NotificacionesSaePage /></SuspenseWrapper> },
      { path: 'notificaciones', element: <SuspenseWrapper><NotificacionesPage /></SuspenseWrapper> },
      { path: 'consultas', element: <SuspenseWrapper><ConsultasPage /></SuspenseWrapper> },
      { path: 'consultas/:id', element: <SuspenseWrapper><ConsultaDetallePage /></SuspenseWrapper> },
      { path: 'tablero', element: <SuspenseWrapper><TableroPage /></SuspenseWrapper> },
      // Catch-all 404 para rutas no encontradas dentro del layout
      { path: '*', element: <SuspenseWrapper><NotFoundPage /></SuspenseWrapper> },
    ],
  },
])
