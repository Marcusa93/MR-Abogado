import { useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useRegistrarAcceso } from '@/hooks/use-audit-log'
import { useTieneAccesoCaja } from '@/hooks/use-caja'
import { CuentaCorriente } from '@/components/caja/cuenta-corriente'
import { SituacionCliente } from '@/components/clientes/situacion-cliente'
import { GestionesCliente } from '@/components/cobros/gestiones-cliente'
import { ESTADO_CIVIL_LABELS, type EstadoCivil } from '@/types/enums'
import { Breadcrumb } from '@/components/shared/breadcrumb'
import { DetailSkeleton } from '@/components/shared/loading-skeleton'
import { EmptyState } from '@/components/shared/empty-state'
import { WhatsAppButtons } from '@/components/shared/whatsapp-button'
import { enlaceLlamar } from '@/lib/utils/telefono'
import { EditarClienteDialog } from '@/components/clientes/editar-cliente-dialog'
import { useCliente, useDeleteCliente } from '@/hooks/use-clientes'
import { useAuth } from '@/hooks/use-auth'
import { toast } from '@/stores/toast-store'
import { formatDate, daysAgo } from '@/lib/utils/date-helpers'
import { cn } from '@/lib/utils'
import {
  Edit,
  Trash2,
  User,
  Phone,
  Mail,
  MapPin,
  CreditCard,
  Calendar,
  Heart,
  Briefcase,
  AlertCircle,
  Loader2,
  Key,
  Eye,
  EyeOff,
  Building2,
  FolderOpen,
  StickyNote,
  Wallet,
  Activity,
} from 'lucide-react'
import { useRegistrarReciente } from '@/lib/recientes'

// ─── Helpers ──────────────────────────────────────────────────────────────

function InfoItem({
  icon: Icon, label, value, href,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: React.ReactNode
  /** tel: o mailto: — en el celular, un toque llama o abre el mail. */
  href?: string
}) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{label}</p>
        <p className="mt-0.5 text-sm text-zinc-900 dark:text-zinc-100 break-words">
          {href && value ? <a href={href} className="underline decoration-zinc-400/50 underline-offset-2 hover:text-[var(--brand-accent)]">{value}</a> : (value ?? '-')}
        </p>
      </div>
    </div>
  )
}

function MaskedInfoItem({
  icon: Icon, label, value,
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string | null | undefined
}) {
  const [visible, setVisible] = useState(false)
  if (!value) return null
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
      <div className="min-w-0 flex-1">
        <p className="text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{label}</p>
        <div className="mt-0.5 flex items-center gap-2">
          <p className="text-sm text-zinc-900 dark:text-zinc-100 font-mono tracking-widest break-all">
            {visible ? value : '••••••••'}
          </p>
          <button
            type="button"
            onClick={() => setVisible(v => !v)}
            className="shrink-0 rounded p-0.5 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
            title={visible ? 'Ocultar' : 'Mostrar'}
          >
            {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </div>
  )
}

function calcularEdad(fechaNacimiento: string | null): string {
  if (!fechaNacimiento) return '-'
  const dias = daysAgo(fechaNacimiento)
  if (dias === null) return '-'
  const years = Math.floor(dias / 365.25)
  return `${years} años`
}

// ─── Tab definitions ──────────────────────────────────────────────────────

const TABS = [
  { id: 'expedientes', label: 'Situación', icon: FolderOpen },
  { id: 'datos',       label: 'Datos',       icon: User },
  { id: 'contacto',    label: 'Contacto',    icon: Phone },
  { id: 'notas',       label: 'Notas',       icon: StickyNote },
  { id: 'gestiones',   label: 'Gestiones',   icon: Activity },
  { id: 'cuenta',      label: 'Cuenta corriente', icon: Wallet },
] as const
type TabId = (typeof TABS)[number]['id']

// ─── Page ─────────────────────────────────────────────────────────────────

export default function ClienteDetailPage() {
  const { id } = useParams<{ id: string }>()
  useRegistrarAcceso('clientes', id)
  const navigate = useNavigate()
  const { profile } = useAuth()
  const isAdmin = profile?.rol === 'ADMIN' || profile?.rol === 'DIRECTOR'
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    return TABS.some(x => x.id === t) ? (t as TabId) : 'expedientes'
  })
  const { data: tieneAccesoCaja } = useTieneAccesoCaja()
  const deleteCliente = useDeleteCliente()

  const { data: cliente, isLoading, isError } = useCliente(id)
  const cliReciente = cliente as { razon_social?: string | null; nombre?: string | null; apellido?: string | null; dni?: string | null } | null | undefined
  useRegistrarReciente('cliente', id, cliReciente?.razon_social || [cliReciente?.apellido, cliReciente?.nombre].filter(Boolean).join(', '), cliReciente?.dni ? `DNI ${cliReciente.dni}` : null)

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Breadcrumb items={[
          { label: 'Clientes', href: '/clientes' },
          { label: 'Cargando...' },
        ]} />
        <DetailSkeleton />
      </div>
    )
  }

  if (isError || !cliente) {
    return (
      <div className="space-y-6">
        <Breadcrumb items={[
          { label: 'Clientes', href: '/clientes' },
          { label: 'Error' },
        ]} />
        <EmptyState
          icon={AlertCircle}
          title="Cliente no encontrado"
          description="El cliente que buscas no existe o no tienes permisos para verlo."
          actionLabel="Volver a clientes"
          onAction={() => navigate('/clientes')}
        />
      </div>
    )
  }

  const expedientes = cliente.expedientes ?? []
  const expedientesActivos = expedientes.filter(e =>
    !['FINALIZADO', 'NO_VIABLE_RECHAZADO', 'PAUSADO'].includes(e.estado_interno),
  )
  const esPlaceholder = cliente.apellido === 'Importado SAE'

  const tabCounts: Partial<Record<TabId, number>> = {
    expedientes: expedientes.length,
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <Breadcrumb items={[
        { label: 'Clientes', href: '/clientes' },
        { label: `${cliente.apellido} ${cliente.nombre}` },
      ]} />

      {/* Banner placeholder */}
      {esPlaceholder && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-amber-500 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
              Este es un cliente placeholder importado desde SAE
            </p>
            <p className="text-xs text-amber-600/80 dark:text-amber-400/80 mt-0.5">
              Consolidalo con el cliente real para evitar duplicados.
            </p>
          </div>
          <button
            onClick={() => navigate('/clientes/resolver')}
            className="flex-shrink-0 text-sm font-medium text-amber-700 dark:text-amber-400 hover:underline"
          >
            Resolver →
          </button>
        </div>
      )}

      {/* Header compacto */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl border border-cyan-500/25 bg-cyan-500/10">
            <User className="h-6 w-6 text-cyan-600 dark:text-cyan-300" />
          </div>
          <div className="min-w-0">
            <h1 className="page-title truncate">
              {cliente.apellido}, {cliente.nombre}
            </h1>
            <div className="flex items-center gap-2 mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">
              <span className="text-xs font-semibold tabular-nums">{cliente.dni}</span>
              {cliente.cuil && <span className="text-xs font-semibold tabular-nums">· {cliente.cuil}</span>}
              <span className="text-xs">·</span>
              <span className="text-xs">
                {expedientesActivos.length} activo{expedientesActivos.length === 1 ? '' : 's'} de {expedientes.length}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setEditDialogOpen(true)}
            className="btn btn-ghost"
          >
            <Edit className="h-3.5 w-3.5" />
            Editar
          </button>
          {isAdmin && (
            <button
              onClick={() => setConfirmDelete(true)}
              className="btn border border-red-500/30 bg-red-500/5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Eliminar</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-zinc-200 dark:border-white/10 overflow-x-auto scrollbar-none">
        <nav className="flex gap-1 -mb-px min-w-max">
          {TABS.filter(tab => tab.id !== 'cuenta' || tieneAccesoCaja).map(tab => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            const count = tabCounts[tab.id]
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-[13px] font-semibold transition-colors',
                  isActive
                    ? 'border-[var(--brand-navy)] text-[var(--brand-navy)] dark:border-[var(--brand-accent)] dark:text-white'
                    : 'border-transparent text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white',
                )}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
                {count != null && count > 0 && (
                  <span className={cn(
                    'ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-white/10 dark:text-zinc-300',
                  )}>{count}</span>
                )}
              </button>
            )
          })}
        </nav>
      </div>

      {/* Tab content */}
      <div>
        {activeTab === 'expedientes' && (
          <SituacionCliente clienteId={cliente.id} expedientes={expedientes} tieneAccesoCaja={!!tieneAccesoCaja} />
        )}
        {activeTab === 'datos' && <DatosTab cliente={cliente} />}
        {activeTab === 'contacto' && <ContactoTab cliente={cliente} />}
        {activeTab === 'notas' && <NotasTab cliente={cliente} />}
        {activeTab === 'gestiones' && <GestionesCliente clienteId={cliente.id} />}
        {activeTab === 'cuenta' && tieneAccesoCaja && <CuentaCorriente clienteId={cliente.id} />}
      </div>

      <EditarClienteDialog
        cliente={cliente}
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
      />

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[var(--card)] border border-zinc-200 dark:border-white/10 p-6 shadow-xl animate-fade-in">
            <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Eliminar cliente</h3>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
              ¿Estás seguro de que querés eliminar a <strong>{cliente.apellido}, {cliente.nombre}</strong>?
              {expedientes.length > 0 && (
                <span className="block mt-1 text-amber-500">
                  Tiene {expedientes.length} expediente(s). Solo se puede eliminar si no tiene activos.
                </span>
              )}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-zinc-200 dark:border-white/10 px-4 py-2 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-white/5"
              >Cancelar</button>
              <button
                onClick={async () => {
                  try {
                    await deleteCliente.mutateAsync(cliente.id)
                    toast.success('Cliente eliminado')
                    navigate('/clientes', { replace: true })
                  } catch (err: any) {
                    const msg = err?.message?.includes('expedientes activos')
                      ? 'No se puede eliminar: tiene expedientes activos'
                      : 'Error al eliminar cliente'
                    toast.error(msg)
                    setConfirmDelete(false)
                  }
                }}
                disabled={deleteCliente.isPending}
                className="btn bg-red-600 text-white hover:bg-red-700"
              >
                {deleteCliente.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Tabs ─────────────────────────────────────────────────────────────────

function DatosTab({ cliente }: { cliente: any }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="app-card p-4 sm:p-5 space-y-3">
        <h3 className="eyebrow mb-2">
          Documentación
        </h3>
        <InfoItem icon={CreditCard} label="DNI" value={cliente.dni} />
        <InfoItem icon={CreditCard} label="CUIL" value={cliente.cuil} />
        <InfoItem
          icon={Calendar}
          label="Fecha de nacimiento"
          value={
            cliente.fecha_nacimiento
              ? `${formatDate(cliente.fecha_nacimiento)} (${calcularEdad(cliente.fecha_nacimiento)})`
              : null
          }
        />
        <InfoItem
          icon={Heart}
          label="Estado civil"
          value={cliente.estado_civil ? (ESTADO_CIVIL_LABELS[cliente.estado_civil as EstadoCivil] ?? cliente.estado_civil) : null}
        />
      </div>
      <div className="app-card p-4 sm:p-5 space-y-3">
        <h3 className="eyebrow mb-2">
          Profesional / Sanitario
        </h3>
        <InfoItem icon={Briefcase} label="Ocupación" value={cliente.ocupacion} />
        <InfoItem icon={Building2} label="Obra social" value={cliente.obra_social} />
      </div>
    </div>
  )
}

function ContactoTab({ cliente }: { cliente: any }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="app-card p-4 sm:p-5 space-y-3">
        <h3 className="eyebrow mb-2">
          Teléfonos y email
        </h3>
        <InfoItem icon={Phone} label="Teléfono" value={cliente.telefono} href={cliente.telefono ? enlaceLlamar(cliente.telefono) : undefined} />
        <InfoItem icon={Phone} label="Teléfono alternativo" value={cliente.telefono_alt} href={cliente.telefono_alt ? enlaceLlamar(cliente.telefono_alt) : undefined} />
        <InfoItem icon={Mail} label="Email" value={cliente.email} href={cliente.email ? `mailto:${cliente.email}` : undefined} />
        <WhatsAppButtons
          telefono={cliente.telefono}
          telefonoAlt={cliente.telefono_alt}
          clienteNombre={`${cliente.apellido} ${cliente.nombre}`}
          variant="full"
          className="pt-1"
        />
      </div>
      <div className="app-card p-4 sm:p-5 space-y-3">
        <h3 className="eyebrow mb-2">
          Domicilio
        </h3>
        <InfoItem icon={MapPin} label="Calle" value={cliente.domicilio} />
        <InfoItem
          icon={MapPin}
          label="Localidad / provincia"
          value={[cliente.localidad, cliente.provincia].filter(Boolean).join(', ') || null}
        />
      </div>
    </div>
  )
}

function NotasTab({ cliente }: { cliente: any }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="app-card p-4 sm:p-5">
        <h3 className="eyebrow mb-2">
          Notas
        </h3>
        {cliente.notas ? (
          <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
            {cliente.notas}
          </p>
        ) : (
          <p className="text-sm text-zinc-500 italic">Sin notas registradas.</p>
        )}
      </div>
      {cliente.clave_arca && (
        <div className="app-card p-4 sm:p-5 space-y-3">
          <h3 className="eyebrow mb-2">
            Claves de acceso
          </h3>
          <MaskedInfoItem icon={Key} label="Clave ARCA" value={cliente.clave_arca} />
        </div>
      )}
    </div>
  )
}
