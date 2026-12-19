import { useState, useEffect, useRef, type ReactNode } from 'react'
import { DatosPlazosDialog, debePreguntarDatosPlazos, etiquetaParte, type DatosPlazosExpediente } from '@/components/expedientes/datos-plazos'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useEscritoIntent } from '@/stores/escrito-intent-store'
import { EstadoBadge } from '@/components/shared/estado-badge'
import { PrioridadBadge } from '@/components/shared/prioridad-badge'
import { EmptyState } from '@/components/shared/empty-state'
import { DetailSkeleton } from '@/components/shared/loading-skeleton'
import { TimelineExpediente } from '@/components/expedientes/timeline-expediente'
import { Card } from '@/components/expedientes/detail-helpers'
import { CambiarEstadoDialog } from '@/components/expedientes/cambiar-estado-dialog'
import { EditarExpedienteDialog } from '@/components/expedientes/editar-expediente-dialog'
import { CrearSeguimientoDialog } from '@/components/expedientes/crear-seguimiento-dialog'
import { CrearTurnoDialog } from '@/components/expedientes/crear-turno-dialog'
import { CrearTareaDialog } from '@/components/expedientes/crear-tarea-dialog'
import { TabGeneral } from '@/components/expedientes/tab-general'
import { EtapaProcesalPanel } from '@/components/expedientes/etapa-procesal-panel'
import { TabTurnos } from '@/components/expedientes/tab-turnos'
import { TabTareas } from '@/components/expedientes/tab-tareas'
import { TabDocumentos } from '@/components/expedientes/tab-documentos'
import { TabActuaciones } from '@/components/expedientes/tab-actuaciones'
import { TabActuacionesClaves } from '@/components/expedientes/tab-actuaciones-claves'
import { TabEscritos } from '@/components/expedientes/tab-escritos'
import { TabNormativa } from '@/components/expedientes/tab-normativa'
import { TabJurisprudencia } from '@/components/expedientes/tab-jurisprudencia'
import { TabVisionIa } from '@/components/expedientes/tab-vision-ia'
import { DescargarExpedienteDialog } from '@/components/expedientes/descargar-expediente-dialog'
import ComentariosPanel from '@/components/expedientes/comentarios-panel'
import { ResumenExpediente } from '@/components/expedientes/resumen-expediente'
import { AhoraExpediente } from '@/components/expedientes/ahora-expediente'
import { fichaKeys } from '@/hooks/use-ficha'
import { useQueryClient } from '@tanstack/react-query'
import { TabCaja } from '@/components/expedientes/tab-caja'
import { usePuedeVerCajaExpediente } from '@/hooks/use-caja-pendientes'
import { TabProceso } from '@/components/expedientes/tab-proceso'
import { useTieneAccesoCaja } from '@/hooks/use-caja'
import { useExpediente, useExpedienteTimeline, useDeleteExpediente } from '@/hooks/use-expedientes'
import { useAuth } from '@/hooks/use-auth'
import { toast } from '@/stores/toast-store'
import { useAutoSaeSync } from '@/hooks/use-sae'
import { useRegistrarAcceso } from '@/hooks/use-audit-log'
import { FavoritoStar } from '@/components/expedientes/favorito-star'
import { DocumentacionRequerida } from '@/components/shared/documentacion-requerida'
import type { Tables } from '@/types/database.types'
import { Breadcrumb } from '@/components/shared/breadcrumb'
import { WhatsAppButtons } from '@/components/shared/whatsapp-button'
import type { WhatsAppContext } from '@/components/shared/whatsapp-button'
import { cn } from '@/lib/utils'
import {
  RefreshCw,
  Edit,
  Trash2,
  CalendarClock,
  Loader2,
  AlertCircle,
  Plus,
  Download,
  Database,
  PenLine,
  Wallet,
  MoreHorizontal,
  Send,
  Eye,
  EyeOff,
  LayoutDashboard,
  MessagesSquare,
} from 'lucide-react'
import { exportTramitePDF } from '@/lib/utils/export-tramite-pdf'
import { NovedadesPanel } from '@/components/expedientes/novedades-panel'
import { NotificarClienteModal } from '@/components/expedientes/notificar-cliente-modal'
import { useToggleSeguimientoActivo } from '@/hooks/use-expediente-seguimiento'
import { ExpedienteLm, ExpedienteLmCargando } from '@/components/expediente-lm/expediente-lm'
import { useRegistrarReciente } from '@/lib/recientes'

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

// Pestañas: todas con el acento del sitio (antes cada una tenía su color).
const TAB_ACTIVA = 'border-[var(--brand-navy)] text-[var(--brand-navy)] dark:border-[var(--brand-accent)] dark:text-white'
const TAB_BADGE = 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'

const TABS = [
  { id: 'resumen',    label: 'Resumen',               shortLabel: 'Resumen',   icon: LayoutDashboard, activeClasses: TAB_ACTIVA, badgeClasses: TAB_BADGE },
  { id: 'expediente', label: 'Expediente',            shortLabel: 'Expediente', icon: Database,       activeClasses: TAB_ACTIVA, badgeClasses: TAB_BADGE },
  { id: 'agenda',     label: 'Agenda y tareas',       shortLabel: 'Agenda',    icon: CalendarClock,   activeClasses: TAB_ACTIVA, badgeClasses: TAB_BADGE },
  { id: 'escritos',   label: 'Escritos y documentos', shortLabel: 'Escritos',  icon: PenLine,         activeClasses: TAB_ACTIVA, badgeClasses: TAB_BADGE },
  { id: 'caja',       label: 'Caja',                  shortLabel: 'Caja',      icon: Wallet,          activeClasses: TAB_ACTIVA, badgeClasses: TAB_BADGE },
] as const

// Pestañas anteriores (enlaces guardados, notificaciones, "Redactar respuesta") → pestaña y sub-pestaña nuevas.
const TAB_ANTERIOR: Record<string, { tab: TabId; sub?: string }> = {
  datos: { tab: 'expediente', sub: 'datos' },
  proceso: { tab: 'expediente', sub: 'proceso' },
  actuaciones: { tab: 'expediente', sub: 'actuaciones' },
  sae: { tab: 'expediente', sub: 'actuaciones' },
  claves: { tab: 'expediente', sub: 'claves' },
  'vision-ia': { tab: 'expediente', sub: 'vision-ia' },
  novedades: { tab: 'expediente', sub: 'novedades' },
  'audiencias-grabadas': { tab: 'agenda', sub: 'grabadas' },
  documentos: { tab: 'escritos', sub: 'documentos' },
  notas: { tab: 'escritos', sub: 'notas' },
}

function resolverTab(t: string | null | undefined): { tab: TabId; sub?: string } | null {
  if (!t) return null
  if (TAB_ANTERIOR[t]) return TAB_ANTERIOR[t]
  if (TABS.some((x) => x.id === t)) return { tab: t as TabId }
  return null
}

type TabId = (typeof TABS)[number]['id']

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function ExpedienteDetailPage() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const navigate = useNavigate()
  const params = new URLSearchParams(location.search)
  // El expediente abre siempre en la vista clásica (la del SAE). Expediente LM es una vista encima:
  // se entra con ?vista=lm (botón o enlace de una notificación, ?nid=) y "atrás" vuelve a la clásica.
  const elegida = params.get('vista') === 'lm' || (params.get('nid') && params.get('vista') !== 'clasica') ? 'lm' : 'clasica'
  const { data: expediente, isLoading, isError } = useExpediente(id!)
  const expReciente = expediente as { caratula?: string | null; numero?: string | null } | null | undefined
  useRegistrarReciente('expediente', id, expReciente?.caratula || expReciente?.numero, expReciente?.caratula ? expReciente.numero : null)

  const abrirLm = () => {
    const p = new URLSearchParams(location.search)
    p.delete('tab'); p.delete('mid')
    p.set('vista', 'lm')
    navigate({ search: `?${p.toString()}` }, { state: { desdeClasica: true } })
  }
  const volverAClasica = () => {
    // Si se entró a LM desde la clásica, "atrás" del navegador; si no (enlace directo), la clásica sin dejar LM en el historial
    if ((location.state as { desdeClasica?: boolean } | null)?.desdeClasica) navigate(-1)
    else navigate(`/expedientes/${id}`, { replace: true })
  }

  if (elegida === 'lm') {
    if (isLoading) return <ExpedienteLmCargando />
    if (!isError && expediente) return <ExpedienteLm key={id} expediente={expediente} onVistaClasica={volverAClasica} />
  }
  return <ExpedienteClasico onExpedienteLm={abrirLm} />
}

function ExpedienteClasico({ onExpedienteLm }: { onExpedienteLm: () => void }) {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { profile } = useAuth()
  const isAdmin = profile?.rol === 'ADMIN' || profile?.rol === 'DIRECTOR'
  const { data: tieneAccesoCaja } = useTieneAccesoCaja()
  const esDirector = profile?.rol === 'DIRECTOR'
  const { data: expediente, isLoading, isError } = useExpediente(id!)
  const tieneSae = !!(expediente as { numero_sae?: string | null } | null | undefined)?.numero_sae

  // En expedientes del SAE, las actuaciones van primero.
  // La caja la ven quienes tienen caja del estudio, dirección y los abogados del expediente.
  const { data: puedeVerCaja } = usePuedeVerCajaExpediente(id)
  const visibleTabs = TABS.filter((t) => t.id !== 'caja' || tieneAccesoCaja || puedeVerCaja)
  const { data: timeline, isLoading: timelineLoading } = useExpedienteTimeline(id!)
  const deleteExpediente = useDeleteExpediente()
  const queryClient = useQueryClient()

  // Registro de actividad: quién abrió el expediente
  useRegistrarAcceso('expedientes', id)

  // Actuaciones al día sin apretar "Sincronizar"
  useAutoSaeSync(
    id,
    (expediente as { numero_sae?: string | null } | null | undefined)?.numero_sae,
    (expediente as { ultima_sincronizacion_sae?: string | null } | null | undefined)?.ultima_sincronizacion_sae,
    (n) => {
      toast.info(`${n} ${n === 1 ? 'actuación nueva' : 'actuaciones nuevas'} desde el SAE`)
      // La ficha se revisa en segundo plano después de sincronizar: buscar la propuesta en un rato
      for (const ms of [20_000, 50_000]) setTimeout(() => queryClient.invalidateQueries({ queryKey: fichaKeys.propuestas(id!) }), ms)
    },
  )

  // Leer tab y movement highlight desde URL (?tab=actuaciones&mid=uuid)
  const searchParams = new URLSearchParams(location.search)
  const urlTab = searchParams.get('tab')
  const highlightMovementId = searchParams.get('mid') ?? undefined

  const inicial = resolverTab(urlTab)
  const [activeTab, setActiveTab] = useState<TabId>(inicial?.tab ?? 'resumen')
  const [subTabs, setSubTabs] = useState<Record<string, string>>(() => (inicial?.sub ? { [inicial.tab]: inicial.sub } : {}))
  const irA = (t: string, sub?: string) => {
    const r = resolverTab(t)
    if (!r) return
    setActiveTab(r.tab)
    const s2 = sub ?? r.sub
    if (s2) setSubTabs((prev) => ({ ...prev, [r.tab]: s2 }))
  }
  const setSub = (tab: TabId) => (sub: string) => setSubTabs((prev) => ({ ...prev, [tab]: sub }))

  const activeTabRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [activeTab])

  // Salto entre tabs pedido por "Redactar respuesta" (desde una actuación).
  const pendingTab = useEscritoIntent((s) => s.pendingTab)
  const clearPendingTab = useEscritoIntent((s) => s.clearPendingTab)
  useEffect(() => {
    if (pendingTab) {
      irA(pendingTab)
      clearPendingTab()
    }
  }, [pendingTab, clearPendingTab])

  const [estadoDialogOpen, setEstadoDialogOpen] = useState(false)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [moreActionsOpen, setMoreActionsOpen] = useState(false)
  const [caratulaCompleta, setCaratulaCompleta] = useState(false)
  const [seguimientoDialogOpen, setSeguimientoDialogOpen] = useState(false)
  const [turnoDialogOpen, setTurnoDialogOpen] = useState(false)
  const [tareaDialogOpen, setTareaDialogOpen] = useState(false)
  const [generatingPdf, setGeneratingPdf] = useState(false)
  const [descargarExpedienteOpen, setDescargarExpedienteOpen] = useState(false)
  const [notificarClienteOpen, setNotificarClienteOpen] = useState(false)
  // Datos para los plazos (parte que representamos, fuero): se preguntan una sola vez
  const [datosPlazosOpen, setDatosPlazosOpen] = useState(false)
  const datosPlazos = expediente as unknown as DatosPlazosExpediente | null | undefined
  useEffect(() => {
    if (debePreguntarDatosPlazos(datosPlazos) && profile?.rol !== 'CLIENTE') setDatosPlazosOpen(true)
  }, [datosPlazos?.id, datosPlazos?.datos_plazos_confirmados_at]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSeguimiento = useToggleSeguimientoActivo()

  // ---- Loading state ----
  if (isLoading) {
    return (
      <div className="space-y-6">
        <Breadcrumb items={[
          { label: 'Expedientes', href: '/expedientes' },
          { label: 'Cargando...' },
        ]} />
        <DetailSkeleton />
      </div>
    )
  }

  // ---- Error state ----
  if (isError || !expediente) {
    return (
      <div className="space-y-6">
        <Breadcrumb items={[
          { label: 'Expedientes', href: '/expedientes' },
          { label: 'Error' },
        ]} />
        <EmptyState
          icon={AlertCircle}
          title="Expediente no encontrado"
          description="El expediente que buscas no existe o no tienes permisos para verlo."
          actionLabel="Volver a expedientes"
          onAction={() => navigate('/expedientes')}
        />
      </div>
    )
  }

  // ---- Derived data ----
  const audiencias = (expediente.audiencias ?? []) as Tables<'audiencias'>[]
  const tareas = (expediente.tareas ?? []) as (Tables<'tareas'> & {
    asignado: Tables<'profiles'> | null
  })[]

  const tareasPendientes = tareas.filter((t) => t.estado === 'PENDIENTE' || t.estado === 'EN_PROGRESO').length

  return (
    <div className="space-y-6 animate-fade-in pb-24 sm:pb-6">
      {datosPlazosOpen && datosPlazos && <DatosPlazosDialog expediente={datosPlazos} onClose={() => setDatosPlazosOpen(false)} />}
      {/* Breadcrumb + Header */}
      <div>
        <div className="mb-3">
          <Breadcrumb items={[
            { label: 'Expedientes', href: '/expedientes' },
            { label: expediente.caratula || (expediente as any).numero || 'Detalle' },
          ]} />
        </div>

        <div className="flex flex-col gap-3">
          {/* Línea 1: carátula + badges */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-1.5">
                <FavoritoStar expedienteId={id!} size="md" className="-ml-1.5 shrink-0" />
                <h1
                  onClick={() => setCaratulaCompleta((v) => !v)}
                  title={caratulaCompleta ? undefined : 'Tocá para ver la carátula completa'}
                  className={cn('page-title cursor-pointer break-words text-lg font-bold leading-snug sm:cursor-auto sm:text-[1.3rem]', !caratulaCompleta && 'line-clamp-2')}
                >
                  {expediente.caratula || (expediente as any).numero}
                </h1>
              </div>
              <div className="mt-1 flex items-center gap-2 flex-wrap text-xs">
                <span className="font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">{(expediente as any).numero}</span>
                {(expediente as any).numero_sae && (
                  <span className="font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                    · SAE {(expediente as any).numero_sae}
                  </span>
                )}
              </div>
              <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                <EstadoBadge estado={expediente.estado_interno} />
                {(expediente as any).seguimiento_activo && (
                  <span className="tag-mono !text-amber-700 dark:!text-amber-300 sm:hidden">
                    <Eye className="h-3 w-3" /> en seguimiento
                  </span>
                )}
                <button type="button" onClick={() => setDatosPlazosOpen(true)} className="tag-mono hover:opacity-80"
                  title="Parte que representa el estudio y fuero: se usan para calcular los plazos">
                  {datosPlazos && etiquetaParte(datosPlazos)
                    ? <>{etiquetaParte(datosPlazos)}{!datosPlazos.datos_plazos_confirmados_at && <span className="text-amber-500"> · confirmar</span>}</>
                    : <span className="text-amber-500">¿actora o demandada?</span>}
                </button>
                {(expediente.prioridad === 'ALTA' || expediente.prioridad === 'URGENTE') && <PrioridadBadge prioridad={expediente.prioridad} />}
                {(expediente as any).estado_organismo && (
                  <span
                    className="tag-mono"
                    title={`Estado actual en el juzgado según SAE${(expediente as any).estado_organismo_desde ? ` · desde el ${new Date((expediente as any).estado_organismo_desde).toLocaleDateString('es-AR')}` : ''}`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" />
                    juzgado: {(expediente as any).estado_organismo}
                    {(expediente as any).estado_organismo_desde && (
                      <span className="font-normal opacity-80">
                        · desde {new Date((expediente as any).estado_organismo_desde).toLocaleDateString('es-AR')}
                      </span>
                    )}
                  </span>
                )}
              </div>
            </div>

            {/* Acciones */}
            <div className="flex items-center gap-1.5 sm:flex-wrap sm:flex-shrink-0">
              <button
                type="button"
                onClick={onExpedienteLm}
                title="Conversar con el proceso, con las fuentes al costado"
                className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg sm:flex-none bg-[var(--brand-navy)] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 dark:bg-[var(--brand-accent)]"
              >
                <MessagesSquare className="h-3.5 w-3.5" /> Expediente LM
              </button>
              {/* Toggle seguimiento activo */}
              {profile?.rol !== 'SECRETARIA' && (
                <button
                  onClick={() =>
                    toggleSeguimiento.mutate({
                      expedienteId: expediente.id,
                      activo: !(expediente as any).seguimiento_activo,
                    })
                  }
                  disabled={toggleSeguimiento.isPending}
                  title={
                    (expediente as any).seguimiento_activo
                      ? 'En seguimiento activo — recibís alertas diarias si no hay actividad. Hacé clic para desactivar.'
                      : 'Activar seguimiento — recibirás alertas si el expediente no tiene actividad en 48 hs.'
                  }
                  className={cn(
                    'btn btn-ghost max-sm:!hidden',
                    (expediente as any).seguimiento_activo && '!border-amber-500/50 !bg-amber-500/10 !text-amber-700 dark:!text-amber-300',
                  )}
                >
                  {toggleSeguimiento.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (expediente as any).seguimiento_activo ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {(expediente as any).seguimiento_activo ? 'En seguimiento' : 'Seguimiento'}
                  </span>
                </button>
              )}
              {(expediente.clientes as any)?.telefono && (
                <WhatsAppButtons
                  telefono={(expediente.clientes as any).telefono}
                  telefonoAlt={(expediente.clientes as any).telefono_alternativo}
                  clienteNombre={`${(expediente.clientes as any).nombre} ${(expediente.clientes as any).apellido}`}
                  context={{
                    tipo: expediente.estado_interno === 'FINALIZADO' ? 'resolucion' : 'seguimiento',
                    tipoTramite: (expediente.tipos_tramite as any)?.nombre,
                    estado: expediente.estado_interno.replace(/_/g, ' ').toLowerCase(),
                  } as WhatsAppContext}
                  variant="badge"
                />
              )}
              {/* Notificar cliente */}
              {(expediente.clientes as any)?.telefono && (
                <button
                  onClick={() => setNotificarClienteOpen(true)}
                  className="btn btn-ghost max-sm:!hidden"
                  title="Enviar mensaje al cliente"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Notificar</span>
                </button>
              )}
              {/* CTAs principales — siempre visibles */}
              <button
                onClick={() => setTareaDialogOpen(true)}
                className="btn btn-primary shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Tarea
              </button>
              <button
                onClick={() => setEstadoDialogOpen(true)}
                className="btn btn-ghost max-sm:!hidden"
                title="Cambiar estado"
                aria-label="Cambiar estado"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Estado</span>
              </button>
              <button
                onClick={() => setEditDialogOpen(true)}
                className="btn btn-ghost max-sm:!hidden"
              >
                <Edit className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Editar</span>
              </button>
              {/* "..." menú con acciones secundarias (descargas + eliminar) */}
              <div className="relative shrink-0">
                <button
                  onClick={() => setMoreActionsOpen(v => !v)}
                  className="btn btn-ghost btn-icon"
                  aria-label="Más acciones"
                  aria-expanded={moreActionsOpen}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
                {moreActionsOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMoreActionsOpen(false)} />
                    <div className="absolute right-0 top-full z-20 mt-1.5 w-60 overflow-hidden rounded-2xl border border-zinc-200 bg-white py-1 shadow-2xl dark:border-white/10 dark:bg-[var(--popover)]">
                      {/* En el celular, lo que no entra en la fila de arriba */}
                      <div className="sm:hidden">
                        <button onClick={() => { setMoreActionsOpen(false); setEstadoDialogOpen(true) }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06] dark:hover:text-white">
                          <RefreshCw className="h-4 w-4" /> Cambiar estado
                        </button>
                        <button onClick={() => { setMoreActionsOpen(false); setEditDialogOpen(true) }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06] dark:hover:text-white">
                          <Edit className="h-4 w-4" /> Editar datos
                        </button>
                        {profile?.rol !== 'SECRETARIA' && (
                          <button
                            onClick={() => {
                              setMoreActionsOpen(false)
                              toggleSeguimiento.mutate({ expedienteId: expediente.id, activo: !(expediente as any).seguimiento_activo })
                            }}
                            disabled={toggleSeguimiento.isPending}
                            className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06] dark:hover:text-white"
                          >
                            {(expediente as any).seguimiento_activo ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            {(expediente as any).seguimiento_activo ? 'Dejar de seguir' : 'Seguir (alertas sin actividad)'}
                          </button>
                        )}
                        {(expediente.clientes as any)?.telefono && (
                          <button onClick={() => { setMoreActionsOpen(false); setNotificarClienteOpen(true) }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06] dark:hover:text-white">
                            <Send className="h-4 w-4" /> Notificar al cliente
                          </button>
                        )}
                        <div className="border-t border-zinc-200 dark:border-white/10" />
                      </div>
                      <button
                        onClick={() => { setMoreActionsOpen(false); setTurnoDialogOpen(true) }}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06] dark:hover:text-white"
                      >
                        <CalendarClock className="h-4 w-4" />
                        Nueva audiencia
                      </button>
                      <div className="border-t border-zinc-200 dark:border-white/10" />
                      <button
                        onClick={async () => {
                          setMoreActionsOpen(false)
                          setGeneratingPdf(true)
                          try { await exportTramitePDF(expediente) } finally { setGeneratingPdf(false) }
                        }}
                        disabled={generatingPdf}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06] dark:hover:text-white disabled:opacity-50"
                      >
                        {generatingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                        Resumen PDF cliente
                      </button>
                      <button
                        onClick={() => { setMoreActionsOpen(false); setDescargarExpedienteOpen(true) }}
                        className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/[0.06] dark:hover:text-white"
                      >
                        <Download className="h-4 w-4" />
                        Expediente completo (PDF)
                      </button>
                      {isAdmin && (
                        <>
                          <div className="border-t border-zinc-200 dark:border-white/10" />
                          <button
                            onClick={() => { setMoreActionsOpen(false); setConfirmDelete(true) }}
                            className="w-full flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10"
                          >
                            <Trash2 className="h-4 w-4" />
                            Eliminar expediente
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {activeTab !== 'resumen' && <AhoraExpediente expediente={expediente} onIrA={irA} />}

      {/* Tabs */}
      <div className="relative border-b border-zinc-200 dark:border-white/10 sticky top-0 z-10 bg-[var(--layout-bg)]/95 backdrop-blur-sm -mx-4 px-4 sm:-mx-6 sm:px-6">
        <nav className="flex gap-0.5 overflow-x-auto -mb-px no-scrollbar scroll-smooth">
          {visibleTabs.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            let count: number | null = null
            if (tab.id === 'agenda') count = tareasPendientes

            return (
              <button
                key={tab.id}
                ref={isActive ? activeTabRef : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-[13px] font-semibold transition-colors sm:px-3',
                  isActive
                    ? tab.activeClasses
                    : 'border-transparent text-zinc-500 hover:border-zinc-400 hover:text-zinc-800 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:text-white'
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="sm:hidden">{tab.shortLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                {count != null && count > 0 && (
                  <span
                    className={cn(
                      'flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold',
                      isActive
                        ? tab.badgeClasses
                        : 'bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-300'
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>
        {/* Fade hint — only visible on mobile where tabs overflow */}
        <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[var(--layout-bg)]/95 to-transparent sm:hidden" />
      </div>

      {/* Tab Content */}
      <div className="mt-4">
        {activeTab === 'resumen' && <ResumenExpediente expediente={expediente} onIrA={irA} />}
        {activeTab === 'expediente' && (
          <SubTabs
            value={subTabs.expediente}
            onChange={setSub('expediente')}
            tabs={[
              {
                id: 'actuaciones',
                label: tieneSae ? 'Actuaciones del SAE' : 'Actuaciones',
                render: () => (
                  <TabActuaciones
                    expedienteId={id!}
                    numeroSae={(expediente as any).numero_sae ?? null}
                    ultimaSincronizacion={(expediente as any).ultima_sincronizacion_sae ?? null}
                    highlightMovementId={highlightMovementId}
                    onVerEscritos={() => irA('escritos', 'escritos')}
                  />
                ),
              },
              { id: 'claves', label: 'Actuaciones claves', render: () => <TabActuacionesClaves expedienteId={id!} /> },
              { id: 'proceso', label: 'Proceso', render: () => <TabProceso expedienteId={id!} expediente={expediente as any} /> },
              { id: 'vision-ia', label: 'Análisis IA', render: () => <TabVisionIa expedienteId={id!} /> },
              ...(esDirector
                ? [{ id: 'novedades', label: 'Novedades', render: () => <NovedadesPanel expedienteId={id!} onBriefNeeded={() => irA('vision-ia')} /> }]
                : []),
              {
                id: 'datos',
                label: 'Datos e historial',
                render: () => (
                  <div className="space-y-4">
                    <EtapaProcesalPanel expedienteId={id!} etapaActual={(expediente as any).etapa_procesal ?? null} />
                    <TabGeneral expediente={expediente as any} />
                    <Card title="Historial interno">
                      {timelineLoading ? (
                        <div className="flex items-center justify-center py-8">
                          <Loader2 className="h-5 w-5 animate-spin text-zinc-700 dark:text-zinc-300" />
                        </div>
                      ) : (
                        <TimelineExpediente events={timeline ?? []} />
                      )}
                    </Card>
                  </div>
                ),
              },
            ]}
          />
        )}
        {activeTab === 'agenda' && (
          <SubTabs
            value={subTabs.agenda}
            onChange={setSub('agenda')}
            tabs={[
              {
                id: 'agenda',
                label: 'Tareas y audiencias',
                render: () => (
                  <div className="space-y-4">
                    <TabTareas
                      tareas={tareas}
                      expedienteId={id!}
                      expedienteInfo={{
                        id: expediente.id,
                        numero: (expediente as any).numero,
                        caratula: expediente.caratula,
                        clientes: expediente.clientes
                          ? {
                              id: expediente.clientes.id,
                              nombre: expediente.clientes.nombre,
                              apellido: expediente.clientes.apellido,
                              dni: expediente.clientes.dni,
                              cuil: expediente.clientes.cuil,
                            }
                          : null,
                      }}
                    />
                    <TabTurnos audiencias={audiencias} expedienteId={id!} mode="agenda" />
                  </div>
                ),
              },
              { id: 'grabadas', label: 'Audiencias grabadas', render: () => <TabTurnos audiencias={audiencias} expedienteId={id!} mode="grabadas" /> },
            ]}
          />
        )}
        {activeTab === 'escritos' && (
          <SubTabs
            value={subTabs.escritos}
            onChange={setSub('escritos')}
            tabs={[
              { id: 'escritos', label: 'Escritos', render: () => <TabEscritos expedienteId={id!} /> },
              { id: 'notas', label: 'Notas', render: () => <ComentariosPanel expedienteId={id!} /> },
              {
                id: 'cliente',
                label: 'Documentación del cliente',
                render: () => (
                  <Card title="Documentación del cliente">
                    <DocumentacionRequerida
                      caso={{ expedienteId: id! }}
                      clienteNombre={(expediente as { clientes?: { nombre?: string | null } | null }).clientes?.nombre ?? null}
                      clienteTelefono={(expediente as { clientes?: { telefono?: string | null } | null }).clientes?.telefono ?? null}
                    />
                  </Card>
                ),
              },
              { id: 'documentos', label: 'Documentos', render: () => <TabDocumentos expedienteId={id!} /> },
              { id: 'normativa', label: 'Normativa', render: () => <TabNormativa expedienteId={id!} /> },
              { id: 'jurisprudencia', label: 'Jurisprudencia', render: () => <TabJurisprudencia expedienteId={id!} /> },
            ]}
          />
        )}
        {activeTab === 'caja' && <TabCaja expedienteId={id!} />}
      </div>

      {/* Change Estado Dialog */}
      <CambiarEstadoDialog
        expedienteId={id!}
        estadoActual={expediente.estado_interno}
        open={estadoDialogOpen}
        onClose={() => setEstadoDialogOpen(false)}
      />

      {/* Edit Expediente Dialog */}
      <EditarExpedienteDialog
        expediente={expediente}
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
      />

      <DescargarExpedienteDialog
        open={descargarExpedienteOpen}
        onClose={() => setDescargarExpedienteOpen(false)}
        expedienteId={id!}
        expedienteNumero={(expediente as any).numero}
      />

      {/* Quick Action Dialogs */}
      <CrearSeguimientoDialog
        open={seguimientoDialogOpen}
        onClose={() => setSeguimientoDialogOpen(false)}
        expedienteId={id!}
      />
      <CrearTurnoDialog
        open={turnoDialogOpen}
        onClose={() => setTurnoDialogOpen(false)}
        expedienteId={id!}
      />
      <CrearTareaDialog
        open={tareaDialogOpen}
        onClose={() => setTareaDialogOpen(false)}
        expedienteId={id!}
      />

      {/* Notificar cliente */}
      <NotificarClienteModal
        open={notificarClienteOpen}
        onClose={() => setNotificarClienteOpen(false)}
        caratula={expediente.caratula ?? (expediente as any).numero ?? ''}
        estadoInterno={expediente.estado_interno}
        tipoTramite={(expediente as any).tipos_tramite?.nombre}
        clienteNombre={`${(expediente.clientes as any)?.nombre ?? ''} ${(expediente.clientes as any)?.apellido ?? ''}`.trim()}
        clienteTelefono={(expediente.clientes as any)?.telefono ?? ''}
        clienteTelefonoAlt={(expediente.clientes as any)?.telefono_alternativo}
        expedienteId={id}
      />

      {/* Confirm Delete Dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[var(--card)] border border-white/10 p-6 shadow-xl animate-fade-in">
            <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Eliminar expediente</h3>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
              ¿Estás seguro de que querés eliminar el expediente <strong className="text-zinc-800 dark:text-zinc-200">{(expediente as any).numero}</strong>?
              Esta acción no se puede deshacer fácilmente.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-white/5"
              >
                Cancelar
              </button>
              <button
                onClick={async () => {
                  try {
                    await deleteExpediente.mutateAsync(expediente.id)
                    toast.success('Expediente eliminado')
                    navigate('/expedientes', { replace: true })
                  } catch {
                    toast.error('Error al eliminar expediente')
                    setConfirmDelete(false)
                  }
                }}
                disabled={deleteExpediente.isPending}
                className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleteExpediente.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-solapas (filtro segmentado) para agrupar tabs relacionadas
// ---------------------------------------------------------------------------

function SubTabs({ tabs, value, onChange }: {
  tabs: { id: string; label: string; render: () => ReactNode }[]
  value?: string
  onChange: (id: string) => void
}) {
  const active = tabs.find((t) => t.id === value) ?? tabs[0]
  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={cn(
              'shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
              active?.id === t.id
                ? 'border-[var(--brand-navy)] bg-[var(--brand-navy)] text-white dark:border-cyan-400/40 dark:bg-cyan-500/15 dark:text-cyan-200'
                : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:bg-white/5 dark:text-zinc-400 dark:hover:bg-white/10',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div>{active?.render()}</div>
    </div>
  )
}
