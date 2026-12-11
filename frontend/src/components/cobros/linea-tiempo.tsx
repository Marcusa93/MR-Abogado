// Historia de gestiones: cada contacto, pago y cambio de estado, con quién lo hizo.

import { ArrowRightLeft, Bot, FileSignature, HandCoins, Footprints, Mail, MessageCircle, NotebookPen, Phone, Users, Wrench } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CANALES, fechaCorta, fechaHora, pesos, type Canal, type GestionCobro } from '@/lib/cobros/calculos'
import { ResultadoChip } from './ui'

export const ICONO_CANAL: Record<Canal, React.ComponentType<{ className?: string }>> = {
  whatsapp: MessageCircle,
  llamada: Phone,
  email: Mail,
  carta_documento: FileSignature,
  reunion: Users,
  visita: Footprints,
  tramite: Wrench,
  nota: NotebookPen,
  sistema: Bot,
}

const COLOR_CANAL: Partial<Record<Canal, string>> = {
  email: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400',
  whatsapp: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  llamada: 'bg-sky-500/12 text-sky-600 dark:text-sky-400',
  carta_documento: 'bg-violet-500/12 text-violet-600 dark:text-violet-400',
  sistema: 'bg-zinc-500/10 text-zinc-500',
}

export function LineaTiempo({ gestiones, mostrarDeudor = false, vacio = 'Todavía no hay gestiones registradas.', alElegirDeudor }: {
  gestiones: GestionCobro[]
  mostrarDeudor?: boolean
  vacio?: string
  alElegirDeudor?: (id: string) => void
}) {
  if (!gestiones.length) return <p className="py-8 text-center text-xs text-zinc-500">{vacio}</p>
  return (
    <ol className="relative space-y-1">
      {gestiones.map((g, i) => {
        const esPago = g.canal === 'sistema' && g.resultado === 'pago'
        const esEstado = g.canal === 'sistema' && !esPago
        const Icono = esPago ? HandCoins : esEstado ? ArrowRightLeft : ICONO_CANAL[g.canal] ?? NotebookPen
        const titulo = esPago ? 'Pago recibido' : esEstado ? 'Cambio de estado' : CANALES[g.canal]
        const color = esPago ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : COLOR_CANAL[g.canal]
        return (
          <li key={g.id} className="relative flex gap-3 pb-3">
            {i < gestiones.length - 1 && <span className="absolute left-[17px] top-9 bottom-0 w-px bg-zinc-200 dark:bg-white/10" aria-hidden />}
            <span className={cn('relative z-[1] flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', color ?? 'bg-[#577c8e]/12 text-[#577c8e] dark:text-[#66accc]')}>
              <Icono className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={cn('text-sm font-semibold', esPago ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-900 dark:text-zinc-100')}>{titulo}</span>
                {g.canal !== 'sistema' && <ResultadoChip resultado={g.resultado} />}
                {mostrarDeudor && g.deudor && (
                  alElegirDeudor && g.deudor_id
                    ? <button type="button" onClick={() => alElegirDeudor(g.deudor_id!)} className="dashboard-link text-xs">{g.deudor}</button>
                    : <span className="text-xs font-medium text-zinc-500">{g.deudor}</span>
                )}
                <span className="ml-auto text-[11px] tabular-nums text-zinc-400">{fechaHora(g.fecha)}</span>
              </div>
              {g.detalle && <p className="mt-0.5 whitespace-pre-line break-words text-[13px] leading-snug text-zinc-600 dark:text-zinc-300">{g.detalle}</p>}
              {(g.monto_prometido || g.proxima_fecha || g.autor) && (
                <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-zinc-500">
                  {g.monto_prometido ? <span>Promete {pesos(g.monto_prometido)}</span> : null}
                  {g.proxima_fecha ? <span>Próxima: {fechaCorta(g.proxima_fecha)}</span> : null}
                  {g.autor ? <span>{g.autor}</span> : null}
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
