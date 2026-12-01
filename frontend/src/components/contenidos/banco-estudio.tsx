import { useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Film, Image as ImageIcon, Library, Loader2, RotateCw, Upload, X } from 'lucide-react'
import {
  BANCO_MAX_MB, urlBanco, useActualizarMedio, useBancoMedios, useReetiquetarMedio, useSubirBanco, type MedioBanco,
} from '@/hooks/use-banco'
import { ImagenFirmada } from '@/components/contenidos/reels'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Banco del estudio: videos y fotos propios (la oficina, Tribunales por fuera, manos firmando, el Código) que la
// fábrica usa de fondo antes que el stock, en las piezas, las escenas del video largo y las tomas de apoyo.
// Una IA mira cada archivo y lo etiqueta; si ve a alguien reconocible o un texto legible, no se usa hasta revisarlo.
// ─────────────────────────────────────────────────────────────────────────────

function Tarjeta({ m }: { m: MedioBanco }) {
  const actualizar = useActualizarMedio()
  const reetiquetar = useReetiquetarMedio()
  const procesando = m.estado === 'subiendo' || m.estado === 'etiquetando'
  const darDeBaja = () => actualizar.mutate({ id: m.id, deleted_at: new Date().toISOString() }, {
    onSuccess: () => toast.info('Quitado del banco'),
  })
  return (
    <li className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-white/[0.02]">
      <div className="relative aspect-[4/5] bg-zinc-100 dark:bg-white/[0.04]">
        {m.miniatura
          ? <ImagenFirmada src={urlBanco(m.miniatura)} className="h-full w-full object-cover" />
          : <div className="flex h-full items-center justify-center text-zinc-400">{procesando ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImageIcon className="h-5 w-5" />}</div>}
        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-white">
          {m.tipo === 'video' ? <Film className="h-3 w-3" /> : <ImageIcon className="h-3 w-3" />}
          {m.tipo === 'video' && m.duracion ? `${Math.round(m.duracion)} s` : m.tipo}
        </span>
        <button type="button" onClick={darDeBaja} aria-label="Quitar del banco"
          className="absolute right-1.5 top-1.5 rounded-full bg-black/60 p-1 text-white hover:bg-black/80">
          <X className="h-3 w-3" />
        </button>
      </div>
      <div className="space-y-1.5 p-2.5">
        {procesando && (
          <p className="flex items-center gap-1 text-[11px] text-zinc-500"><Loader2 className="h-3 w-3 animate-spin" />
            {m.estado === 'subiendo' ? 'Subiendo…' : 'La IA lo está mirando…'}</p>
        )}
        {m.estado === 'error' && (
          <div className="space-y-1">
            <p className="text-[11px] text-rose-600 dark:text-rose-300">{m.error ?? 'No se pudo etiquetar'}</p>
            <button type="button" onClick={() => reetiquetar.mutate(m.id)} disabled={reetiquetar.isPending}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-700 hover:underline dark:text-cyan-300">
              <RotateCw className="h-3 w-3" /> Reintentar
            </button>
          </div>
        )}
        {m.estado === 'listo' && (
          <>
            {m.descripcion && <p className="line-clamp-2 text-[11.5px] leading-snug text-zinc-700 dark:text-zinc-300">{m.descripcion}</p>}
            <div className="flex flex-wrap gap-1">
              {m.etiquetas.slice(0, 6).map((e) => (
                <span key={e} className="rounded bg-zinc-100 px-1.5 text-[10px] text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-400">{e}</span>
              ))}
            </div>
            {m.apto ? (
              <div className="flex items-center justify-between text-[10.5px] text-zinc-500">
                <span>{m.usos ? `Usado ${m.usos} ${m.usos === 1 ? 'vez' : 'veces'}` : 'Sin usar todavía'}</span>
                <button type="button" onClick={() => actualizar.mutate({ id: m.id, apto: false })} className="hover:underline">No usar</button>
              </div>
            ) : (
              <div className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-1.5">
                <p className="flex items-start gap-1 text-[10.5px] text-amber-800 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> No se usa: {m.motivo_no_apto ?? 'marcado para no usar'}
                </p>
                <button type="button" onClick={() => actualizar.mutate({ id: m.id, apto: true })}
                  className="text-[10.5px] font-semibold text-amber-900 hover:underline dark:text-amber-100">Usar igual</button>
              </div>
            )}
          </>
        )}
      </div>
    </li>
  )
}

export function BancoEstudioPanel({ abiertoInicial = false }: { abiertoInicial?: boolean }) {
  const { data: medios = [], isLoading } = useBancoMedios()
  const subir = useSubirBanco()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(abiertoInicial)
  const [avance, setAvance] = useState<string | null>(null)
  const listos = medios.filter((m) => m.estado === 'listo' && m.apto).length

  const elegir = (lista: FileList | null) => {
    const archivos = Array.from(lista ?? [])
    if (!archivos.length) return
    setOpen(true)
    setAvance(`Subiendo 0 de ${archivos.length}…`)
    subir.mutate({ archivos, onAvance: (h, t) => setAvance(`Subiendo ${h} de ${t}…`) }, {
      onSuccess: ({ hechos, errores }) => {
        if (hechos) toast.success(`${hechos} ${hechos === 1 ? 'archivo sumado' : 'archivos sumados'} al banco del estudio.`)
        if (errores.length) toast.error(`No se pudieron sumar: ${errores.join(' · ')}`)
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo subir'),
      onSettled: () => { setAvance(null); if (input.current) input.current.value = '' },
    })
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white/60 dark:border-white/10 dark:bg-white/[0.02]">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 text-left">
          {open ? <ChevronDown className="h-4 w-4 text-zinc-500" /> : <ChevronRight className="h-4 w-4 text-zinc-500" />}
          <Library className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
          <span className="text-sm font-bold text-zinc-900 dark:text-white">Banco del estudio</span>
          <span className="rounded-full bg-zinc-500/15 px-1.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300">{listos}</span>
        </button>
        <input ref={input} type="file" multiple accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp"
          className="hidden" onChange={(e) => elegir(e.target.files)} />
        <button type="button" onClick={() => input.current?.click()} disabled={subir.isPending} className="btn btn-secondary btn-sm ml-auto">
          {subir.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> {avance ?? 'Subiendo…'}</> : <><Upload className="h-3.5 w-3.5" /> Subir videos o fotos</>}
        </button>
      </div>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          <p className="text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
            La fábrica usa estos archivos de fondo antes que los bancos de stock. Grabá en vertical, de 5 a 15 segundos:
            la oficina, la fachada de Tribunales, pasillos, manos firmando, el Código, la ciudad. Sin caras de clientes,
            jueces ni contrapartes, y sin expedientes ni documentos que se puedan leer (la IA los marca y no se usan
            hasta que los revises). Hasta {BANCO_MAX_MB} MB por archivo.
          </p>
          {isLoading ? (
            <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando…</p>
          ) : medios.length === 0 ? (
            <p className="text-xs italic text-zinc-500">Todavía no hay nada. Subí los primeros videos o fotos del estudio.</p>
          ) : (
            <ul className={cn('grid gap-2.5', 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-6')}>
              {medios.map((m) => <Tarjeta key={m.id} m={m} />)}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
