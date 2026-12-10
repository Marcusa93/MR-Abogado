// Fondo de una propuesta de Instagram: las cuatro opciones que eligió el sistema, verlas en grande antes de decidir, y
// sumar una propia del banco del estudio o subida desde el celular (la galería). Lo que se suma entra al banco
// (banco_medios) y queda como fondo elegido de la propuesta; la fábrica lo usa igual que un fondo del banco.
import { useMemo, useRef, useState } from 'react'
import { Check, ImagePlus, Loader2, Maximize2, Trash2, Upload, X } from 'lucide-react'
import { useBancoMedios, useSubirBanco, urlBanco, type MedioBanco } from '@/hooks/use-banco'
import { rutaReelEnStorage, useReelFirmado } from '@/hooks/use-contenidos'
import type { FondoPropuesta } from '@/hooks/use-propuestas'
import { ImagenFirmada } from '@/components/contenidos/reels'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

/** Un medio del banco como fondo de propuesta (mismo formato que banco-propio.ts en las functions). */
export function fondoDeMedio(m: MedioBanco & { ancho?: number | null; alto?: number | null }): FondoPropuesta {
  return {
    proveedor: 'estudio', tipo: m.tipo === 'video' ? 'video' : 'foto', id: m.id, url: urlBanco(m.ruta),
    miniatura: m.miniatura ? urlBanco(m.miniatura) : urlBanco(m.ruta),
    pagina: m.nombre ?? '', autor: 'Banco del estudio', etiquetas: (m.etiquetas ?? []).join(', '),
    ...({ ancho: m.ancho ?? 1080, alto: m.alto ?? 1920, duracion: Number(m.duracion ?? 0) } as object),
  }
}

function MedioGrande({ f }: { f: FondoPropuesta }) {
  const ruta = f.proveedor === 'estudio' ? rutaReelEnStorage(f.url) : null
  const { data } = useReelFirmado(ruta ? [ruta] : [])
  const url = ruta ? data?.[ruta] : f.url
  if (f.tipo === 'video') {
    return url
      ? <video src={url} controls autoPlay muted loop playsInline className="max-h-[75vh] w-auto rounded-xl" />
      : <Loader2 className="h-6 w-6 animate-spin text-white" />
  }
  return f.proveedor === 'estudio'
    ? <ImagenFirmada src={f.url} className="max-h-[75vh] w-auto rounded-xl object-contain" />
    : <img src={f.vista ?? f.url} alt="" className="max-h-[75vh] w-auto rounded-xl object-contain" />
}

function VerFondo({ f, elegido, onElegir, onQuitar, onClose }: { f: FondoPropuesta; elegido: boolean; onElegir: () => void; onQuitar: () => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/85 p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="flex max-w-full flex-col items-center gap-3">
        <MedioGrande f={f} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          {!elegido && (
            <button type="button" onClick={() => { onElegir(); onClose() }} className="btn btn-primary btn-sm">
              <Check className="h-3.5 w-3.5" /> Usar este fondo
            </button>
          )}
          <button type="button" onClick={() => { onQuitar(); onClose() }} className="btn btn-sm bg-white/10 text-white hover:bg-rose-600">
            <Trash2 className="h-3.5 w-3.5" /> Quitar
          </button>
          <button type="button" onClick={onClose} className="btn btn-sm bg-white/10 text-white hover:bg-white/20">Cerrar</button>
        </div>
        <p className="max-w-md text-center text-[11px] text-white/70">
          {f.proveedor === 'estudio' ? `Banco del estudio${f.pagina ? ` · ${f.pagina}` : ''}` : `${f.autor} en Pixabay`}
        </p>
      </div>
    </div>
  )
}

function ElegirFondo({ aceptaVideo, onElegido, onClose }: { aceptaVideo: boolean; onElegido: (f: FondoPropuesta) => void; onClose: () => void }) {
  const { data: medios = [], isLoading } = useBancoMedios()
  const subir = useSubirBanco()
  const input = useRef<HTMLInputElement>(null)
  const [avance, setAvance] = useState<string | null>(null)
  const listos = useMemo(() => medios.filter((m) => m.estado === 'listo' && m.tipo !== 'musica' && (aceptaVideo || m.tipo === 'foto')), [medios, aceptaVideo])

  const subirArchivo = (archivo: File) => {
    setAvance('Subiendo…')
    const antes = new Set(medios.map((m) => m.id))
    subir.mutate({ archivos: [archivo], onAvance: () => setAvance('Preparando la miniatura…') }, {
      onSuccess: async ({ hechos, errores }) => {
        setAvance(null)
        if (!hechos) { toast.error(errores[0] ?? 'No se pudo subir'); return }
        // El medio nuevo: el que no estaba antes (la lista se refresca sola al terminar).
        const { createClient } = await import('@/lib/supabase/client')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data } = await (createClient() as any).from('banco_medios')
          .select('id, tipo, ruta, miniatura, nombre, descripcion, etiquetas, apto, motivo_no_apto, estado, error, duracion, usos, created_at, ancho, alto')
          .is('deleted_at', null).order('created_at', { ascending: false }).limit(5)
        const nuevo = ((data ?? []) as MedioBanco[]).find((m) => !antes.has(m.id))
        if (!nuevo) { toast.success('Subido al banco. Elegilo de la lista.'); return }
        onElegido(fondoDeMedio(nuevo))
        toast.success('Subido al banco y elegido como fondo')
        onClose()
      },
      onError: (e) => { setAvance(null); toast.error(e instanceof Error ? e.message : 'No se pudo subir') },
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" onClick={onClose}>
      <div className="app-card flex max-h-[85vh] w-full max-w-2xl flex-col p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">Elegir el fondo</h3>
          <button onClick={onClose} className="rounded p-1 text-zinc-500" aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input ref={input} type="file" accept={aceptaVideo ? 'image/*,video/*' : 'image/*'} className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) subirArchivo(f); e.target.value = '' }} />
          <button type="button" onClick={() => input.current?.click()} disabled={subir.isPending} className="btn btn-primary btn-sm">
            {subir.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Subir de mi galería
          </button>
          <span className="text-[11px] text-zinc-500">{avance ?? 'Lo que subís queda también en el banco del estudio.'}</span>
        </div>
        <p className="mb-2 text-xs font-semibold">Del banco del estudio{aceptaVideo ? '' : ' (fotos: esta pieza es una imagen)'}</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin text-zinc-500" /> : listos.length === 0 ? (
            <p className="text-xs text-zinc-500">El banco está vacío. Subí una foto o un video.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {listos.map((m) => (
                <button key={m.id} type="button" onClick={() => { onElegido(fondoDeMedio(m)); onClose() }}
                  className="group relative aspect-[9/16] overflow-hidden rounded-lg border border-zinc-200 dark:border-white/10" title={m.descripcion ?? m.nombre ?? ''}>
                  <ImagenFirmada src={urlBanco(m.miniatura ?? m.ruta)} className="h-full w-full object-cover transition group-hover:scale-105" />
                  {m.tipo === 'video' && <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[9px] font-bold uppercase text-white">video</span>}
                  {!m.apto && <span className="absolute right-1 top-1 rounded bg-amber-500/90 px-1 text-[9px] font-bold text-white" title={m.motivo_no_apto ?? ''}>revisar</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Las opciones de fondo de una propuesta, con ver en grande y sumar una propia. */
export function FondosPropuesta({ fondos, elegido, onElegir, onAgregar, onQuitar, disabled, aceptaVideo }: {
  fondos: FondoPropuesta[]; elegido: string | null; disabled: boolean; aceptaVideo: boolean
  onElegir: (f: FondoPropuesta) => void
  /** Saca una opción (si era la elegida, queda la siguiente o el fondo de la marca). */
  onQuitar: (f: FondoPropuesta) => void
  /** Un fondo propio (del banco o subido): se suma a las opciones y queda elegido. */
  onAgregar: (f: FondoPropuesta) => void
}) {
  const [viendo, setViendo] = useState<FondoPropuesta | null>(null)
  const [eligiendo, setEligiendo] = useState(false)
  const actual = fondos.find((f) => f.id === elegido) ?? fondos[0] ?? null
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1.5">
        {fondos.map((f) => (
          <div key={`${f.tipo}-${f.id}`} className="relative">
            <button
              type="button" disabled={disabled} onClick={() => (actual && f.id === actual.id ? setViendo(f) : onElegir(f))}
              title={f.id === actual?.id ? 'Ver en grande' : f.etiquetas}
              aria-pressed={f.id === actual?.id}
              className={cn('relative h-20 w-14 shrink-0 overflow-hidden rounded-lg border-2 transition',
                f.id === actual?.id ? 'border-cyan-500' : 'border-transparent opacity-70 hover:opacity-100')}
            >
              {f.proveedor === 'estudio'
                ? <ImagenFirmada src={f.miniatura} className="h-full w-full object-cover" />
                : <img src={f.miniatura} alt="" loading="lazy" className="h-full w-full object-cover" />}
              {f.tipo === 'video' && <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[8px] font-bold uppercase text-white">video</span>}
            </button>
            <button type="button" onClick={() => setViendo(f)} aria-label="Ver en grande"
              className="absolute right-0.5 top-0.5 rounded bg-black/60 p-0.5 text-white hover:bg-black/80">
              <Maximize2 className="h-3 w-3" />
            </button>
            <button type="button" disabled={disabled} onClick={() => onQuitar(f)} aria-label="Quitar este fondo" title="Quitar"
              className="absolute bottom-0.5 right-0.5 rounded bg-black/60 p-0.5 text-white hover:bg-rose-600">
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        <button type="button" disabled={disabled} onClick={() => setEligiendo(true)}
          className="flex h-20 w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border-2 border-dashed border-zinc-300 text-[9px] font-semibold text-zinc-500 hover:border-cyan-500 hover:text-cyan-600 dark:border-white/15">
          <ImagePlus className="h-4 w-4" /> Agregar
        </button>
      </div>
      <p className="text-[10px] text-zinc-500">
        {!actual ? 'Sin fondo: va el de la marca. Podés agregar uno.'
          : actual.proveedor === 'estudio'
            ? <>Fondo del banco del estudio{actual.pagina && !actual.pagina.includes(':') ? ` («${actual.pagina}»)` : ''} · tocalo para verlo en grande</>
            : <>Fondo de <a href={actual.pagina} target="_blank" rel="noreferrer" className="underline">{actual.autor} en Pixabay</a> · tocalo para verlo en grande</>}
      </p>
      {viendo && <VerFondo f={viendo} elegido={viendo.id === actual?.id} onElegir={() => onElegir(viendo)} onQuitar={() => onQuitar(viendo)} onClose={() => setViendo(null)} />}
      {eligiendo && <ElegirFondo aceptaVideo={aceptaVideo} onElegido={onAgregar} onClose={() => setEligiendo(false)} />}
    </div>
  )
}
