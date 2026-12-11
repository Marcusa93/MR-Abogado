// Piezas chicas del módulo de cobros: ventana, etiqueta de estado, semáforo de agenda, campos.

import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ESTADOS, RESULTADOS, urgencia, fechaCorta, type EstadoDeudor, type Resultado } from '@/lib/cobros/calculos'

export function Ventana({ abierta, alCerrar, titulo, subtitulo, icono, children, ancho = 'max-w-lg' }: {
  abierta: boolean
  alCerrar: () => void
  titulo: string
  subtitulo?: string
  icono?: ReactNode
  children: ReactNode
  ancho?: string
}) {
  useEffect(() => {
    if (!abierta) return
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') alCerrar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [abierta, alCerrar])
  if (!abierta) return null
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-[#01101e]/55 backdrop-blur-[2px]" onClick={alCerrar} />
      <div className={cn('relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[var(--card)] sm:rounded-2xl sm:border', ancho)}>
        <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4 dark:border-white/[0.07]">
          <div className="flex min-w-0 items-center gap-3">
            {icono && <div className="dashboard-stat-orb flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">{icono}</div>}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-zinc-900 dark:text-zinc-100">{titulo}</h2>
              {subtitulo && <p className="truncate text-xs text-zinc-500">{subtitulo}</p>}
            </div>
          </div>
          <button type="button" onClick={alCerrar} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/10" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function Campo({ rotulo, ayuda, children, className }: { rotulo: string; ayuda?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-300">{rotulo}</span>
      {children}
      {ayuda && <span className="mt-1 block text-[11px] text-zinc-500">{ayuda}</span>}
    </label>
  )
}

export const claseCampo = 'field dashboard-input'

export function EstadoChip({ estado, className, sobreOscuro = false }: { estado: EstadoDeudor; className?: string; sobreOscuro?: boolean }) {
  const e = ESTADOS[estado]
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold',
      sobreOscuro ? 'border-[rgb(255_255_255/0.15)] bg-[rgb(255_255_255/0.1)] text-white' : e.chip, className)}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: e.color }} />
      {e.label}
    </span>
  )
}

export function ResultadoChip({ resultado }: { resultado: Resultado | null }) {
  if (!resultado) return null
  const r = RESULTADOS[resultado]
  const clase = { ok: 'dashboard-chip-success', mal: 'dashboard-chip-danger', aviso: 'dashboard-chip-warning', neutro: 'dashboard-chip-accent' }[r.tono]
  return <span className={cn('dashboard-chip', clase)}>{r.label}</span>
}

/** Próxima gestión con semáforo: rojo vencida, ámbar hoy. */
export function ProximaGestion({ fecha, className }: { fecha: string | null; className?: string }) {
  const u = urgencia(fecha)
  if (!u) return <span className={cn('text-xs text-zinc-400', className)}>—</span>
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold tabular-nums',
      u === 'vencida' ? 'text-rose-600 dark:text-rose-400' : u === 'hoy' ? 'text-amber-600 dark:text-amber-400' : 'text-zinc-600 dark:text-zinc-300', className)}>
      <span className={cn('h-2 w-2 rounded-full', u === 'vencida' ? 'bg-rose-500 animate-pulse' : u === 'hoy' ? 'bg-amber-500' : 'bg-zinc-300 dark:bg-zinc-600')} />
      {u === 'hoy' ? 'Hoy' : fechaCorta(fecha)}
    </span>
  )
}

/** Barra de mora: más larga y roja cuanto más vieja la deuda. */
export function BarraMora({ dias }: { dias: number }) {
  const pct = Math.min(100, (dias / 365) * 100)
  const color = dias > 365 ? 'bg-rose-500' : dias > 180 ? 'bg-orange-500' : dias > 90 ? 'bg-amber-500' : 'bg-emerald-500'
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10"><span className={cn('block h-full rounded-full', color)} style={{ width: `${Math.max(6, pct)}%` }} /></span>
      <span className="text-xs tabular-nums text-zinc-500">{dias} d</span>
    </span>
  )
}
