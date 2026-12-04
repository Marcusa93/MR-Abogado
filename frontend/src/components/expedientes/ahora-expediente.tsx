// «Lo que importa ahora», arriba de las pestañas del expediente: lo próximo que vence, la próxima audiencia y las
// novedades del SAE sin leer, cada una con un toque para ir a su pestaña. En «Resumen» no aparece (ahí ya está todo
// eso en grande). Sin nada pendiente, no ocupa lugar.
import { AlertTriangle, CalendarClock, CheckSquare, Gavel } from 'lucide-react'
import { useSaeNotificacionesExpediente } from '@/hooks/use-sae-notificaciones'
import { cn } from '@/lib/utils'

/* eslint-disable @typescript-eslint/no-explicit-any */

const hoyISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })

function dias(f: string) {
  return Math.round((new Date(f.slice(0, 10) + 'T12:00:00').getTime() - new Date(hoyISO() + 'T12:00:00').getTime()) / 86_400_000)
}
function cuando(f: string) {
  const d = dias(f)
  if (d === 0) return 'hoy'
  if (d === 1) return 'mañana'
  if (d === -1) return 'venció ayer'
  if (d < 0) return `venció hace ${-d} días`
  if (d < 7) return new Date(f.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-AR', { weekday: 'long' })
  return new Date(f.slice(0, 10) + 'T12:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })
}

function Chip({ icon: Icon, tono, onClick, children }: {
  icon: typeof Gavel; tono: 'rojo' | 'ambar' | 'cian' | 'neutro'; onClick: () => void; children: React.ReactNode
}) {
  return (
    <button type="button" onClick={onClick} className={cn(
      'inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors',
      tono === 'rojo' && 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
      tono === 'ambar' && 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200',
      tono === 'cian' && 'border-cyan-500/30 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200',
      tono === 'neutro' && 'border-zinc-200 bg-white text-zinc-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-zinc-200',
    )}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{children}</span>
    </button>
  )
}

export function AhoraExpediente({ expediente, onIrA }: { expediente: any; onIrA: (tab: string, sub?: string) => void }) {
  const { data: novedades = [] } = useSaeNotificacionesExpediente(expediente.id)
  const hoy = hoyISO()

  const pendientes = ((expediente.tareas ?? []) as any[])
    .filter((t) => (t.estado === 'PENDIENTE' || t.estado === 'EN_PROGRESO') && t.fecha_vencimiento)
    .sort((a, b) => String(a.fecha_vencimiento).localeCompare(String(b.fecha_vencimiento)))
  const vencidas = pendientes.filter((t) => String(t.fecha_vencimiento).slice(0, 10) < hoy).length
  const proxima = pendientes.find((t) => String(t.fecha_vencimiento).slice(0, 10) >= hoy) ?? null
  const audiencia = ((expediente.audiencias ?? []) as any[])
    .filter((a) => a.estado !== 'CANCELADA' && a.fecha >= hoy)
    .sort((a, b) => (a.fecha + (a.hora ?? '')).localeCompare(b.fecha + (b.hora ?? '')))[0] ?? null

  if (!vencidas && !proxima && !audiencia && !novedades.length) return null

  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3 no-scrollbar sm:-mx-6 sm:flex-wrap sm:px-6" aria-label="Lo que importa ahora">
      {vencidas > 0 && (
        <Chip icon={AlertTriangle} tono="rojo" onClick={() => onIrA('agenda')}>
          {vencidas === 1 ? '1 tarea vencida' : `${vencidas} tareas vencidas`}
        </Chip>
      )}
      {proxima && (
        <Chip icon={CheckSquare} tono={dias(proxima.fecha_vencimiento) <= 2 ? 'ambar' : 'neutro'} onClick={() => onIrA('agenda')}>
          {proxima.es_plazo_judicial ? 'Plazo' : 'Vence'} {cuando(proxima.fecha_vencimiento)}: {proxima.titulo}
        </Chip>
      )}
      {audiencia && (
        <Chip icon={Gavel} tono={dias(audiencia.fecha) <= 2 ? 'ambar' : 'neutro'} onClick={() => onIrA('agenda')}>
          Audiencia {cuando(audiencia.fecha)}{audiencia.hora ? ` · ${String(audiencia.hora).slice(0, 5)}` : ''}
        </Chip>
      )}
      {novedades.length > 0 && (
        <Chip icon={CalendarClock} tono="cian" onClick={() => onIrA('resumen')}>
          {novedades.length === 1 ? '1 novedad del SAE sin leer' : `${novedades.length} novedades del SAE sin leer`}
        </Chip>
      )}
    </div>
  )
}
