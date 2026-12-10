// «Cómo nos conoció» (consultas.origen), obligatorio al cargar una consulta desde el 10/12/2026 (Marco: «hacé las
// dos»): es lo que permite cruzar el contenido con las consultas (Contenidos › Calendario y Resultados). Las de la
// web lo traen solo (ingesta-web, origen_web). Las cargadas antes sin dato muestran la pregunta en la ficha.
import { HelpCircle } from 'lucide-react'
import { ORIGEN_LABEL, useUpdateConsulta, type ConsultaOrigen } from '@/hooks/use-consultas'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

/** Primero las redes, que son lo que se quiere medir. */
export const ORDEN_ORIGEN: ConsultaOrigen[] = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'google', 'ia', 'sitio',
  'whatsapp', 'recomendacion', 'cliente', 'otro']

/** Elección en un toque. `falta` lo marca en ámbar cuando se quiso guardar sin elegir. */
export function OrigenChips({ value, onChange, falta, id }: {
  value: ConsultaOrigen | '' | null; onChange: (o: ConsultaOrigen) => void; falta?: boolean; id?: string
}) {
  return (
    <div id={id} role="radiogroup" aria-label="Cómo nos conoció" aria-invalid={falta || undefined}
      className={cn('flex flex-wrap gap-1.5 rounded-xl', falta && 'p-1.5 ring-2 ring-amber-500/60')}>
      {ORDEN_ORIGEN.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)}
          className={cn('rounded-full border px-2.5 py-1 text-[12.5px] font-semibold transition-colors',
            value === o
              ? 'border-cyan-500 bg-cyan-500 text-white'
              : 'border-zinc-300 text-zinc-700 hover:border-cyan-500/60 dark:border-white/15 dark:text-zinc-200')}>
          {ORIGEN_LABEL[o]}
        </button>
      ))}
    </div>
  )
}

/** En la ficha de una consulta sin dato: la pregunta con las opciones; un toque y queda guardado. */
export function PreguntaOrigen({ consultaId }: { consultaId: string }) {
  const update = useUpdateConsulta()
  return (
    <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/[0.07] p-3">
      <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-amber-900 dark:text-amber-200">
        <HelpCircle className="h-4 w-4" /> ¿Cómo nos conoció? Falta este dato
      </p>
      <OrigenChips value={null} onChange={(origen) => update.mutate({ id: consultaId, origen }, {
        onSuccess: () => toast.success(`Anotado: ${ORIGEN_LABEL[origen]}`),
        onError: () => toast.error('No se pudo guardar'),
      })} />
    </div>
  )
}
