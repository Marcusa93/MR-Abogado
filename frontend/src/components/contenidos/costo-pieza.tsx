import { useQuery } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'

// Costo de cada pieza (05/12/2026): reels-fabrica anota en llm_costos la pieza que generó cada gasto (textos y
// auditoría, dibujos, animaciones, voz de ElevenLabs y placa de video de Modal, esta última estimada). La RPC
// costos_contenidos suma por pieza. Las piezas hechas antes de esa fecha no tienen costo registrado.

export interface CostoPieza { total: number; detalle: Record<string, number> }

export function useCostosContenidos(ids: string[]) {
  const clave = [...new Set(ids)].sort()
  return useQuery({
    queryKey: ['costos-contenidos', clave],
    enabled: clave.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Record<string, CostoPieza>> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (createClient() as any).rpc('costos_contenidos', { ids: clave })
      if (error) throw error
      const out: Record<string, CostoPieza> = {}
      for (const r of (data ?? []) as { contenido_id: string; total_usd: number; detalle: Record<string, number> }[]) {
        out[r.contenido_id] = { total: Number(r.total_usd) || 0, detalle: r.detalle ?? {} }
      }
      return out
    },
  })
}

export function usd(n: number): string {
  return `US$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Lo que costó hacer la pieza, con el detalle al pasar el mouse (o al tocar, en el celular). */
export function CostoBadge({ costo, className }: { costo?: CostoPieza; className?: string }) {
  if (!costo || costo.total <= 0) return null
  const detalle = Object.entries(costo.detalle)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}: ${usd(v)}`)
    .join('\n')
  return (
    <span
      title={`Costo de esta pieza\n${detalle}${costo.detalle['Placa de video'] ? '\n(la placa de video es estimada)' : ''}`}
      className={cn('inline-flex items-center rounded-full border border-zinc-300/70 bg-zinc-500/[0.06] px-2 text-[10.5px] font-semibold tabular-nums text-zinc-600 dark:border-white/15 dark:text-zinc-300', className)}
    >
      {usd(costo.total)}
    </span>
  )
}

/**
 * Código corto de una pieza (#A1B2): el mismo que llega en los avisos de Telegram y en las push (formato único,
 * supabase/functions/_shared/aviso-core.ts), para reconocerla en cualquier lado.
 */
export function codigoPieza(id?: string | null): string {
  const limpio = String(id ?? '').replace(/[^0-9a-zA-Z]/g, '')
  return limpio.length >= 4 ? `#${limpio.slice(0, 4).toUpperCase()}` : ''
}

export function CodigoPieza({ id, className }: { id?: string | null; className?: string }) {
  const cod = codigoPieza(id)
  if (!cod) return null
  return (
    <span title="Código de la pieza: el mismo que llega por Telegram"
      className={cn('font-mono text-[10.5px] font-semibold tracking-tight text-zinc-500 dark:text-zinc-400', className)}>
      {cod}
    </span>
  )
}
