import { useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Film, Image as ImageIcon, Library, Loader2, Music, Pause, Play, RotateCw, Upload, X } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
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

/** Universos de la constitución audiovisual (supabase/functions/_shared/universos.ts): la fábrica elige la música por estas etiquetas. */
const UNIVERSOS_MUSICA: { id: string; nombre: string }[] = [
  { id: 'institucional', nombre: 'Institucional' },
  { id: 'explicativo', nombre: 'Explicativo' },
  { id: 'escenario', nombre: 'Escenario 3D' },
  { id: 'stickman', nombre: 'Stickman ¿Es legal?' },
  { id: 'archivo', nombre: 'Archivo (collage)' },
]

/** Pista de música: se escucha acá y se marca para qué universos va. */
function TarjetaMusica({ m }: { m: MedioBanco }) {
  const actualizar = useActualizarMedio()
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null)
  const [sonando, setSonando] = useState(false)
  const tocar = async () => {
    if (audio) { if (sonando) audio.pause(); else void audio.play(); return }
    const { data } = await createClient().storage.from('contenidos-media').createSignedUrl(m.ruta, 3600)
    if (!data?.signedUrl) { toast.error('No se pudo abrir la pista'); return }
    const a = new Audio(data.signedUrl)
    a.onplay = () => setSonando(true)
    a.onpause = () => setSonando(false)
    a.onended = () => setSonando(false)
    setAudio(a)
    void a.play()
  }
  const alternar = (u: string) => {
    const tiene = m.etiquetas.includes(u)
    const otros = UNIVERSOS_MUSICA.filter((x) => x.id !== u && m.etiquetas.includes(x.id))
    if (tiene && !otros.length) { toast.info('Tiene que ir al menos en un universo; si no sirve, quitala del banco.'); return }
    actualizar.mutate({ id: m.id, etiquetas: tiene ? m.etiquetas.filter((e) => e !== u) : [...m.etiquetas, u] })
  }
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-zinc-200 bg-white p-2.5 dark:border-white/10 dark:bg-white/[0.02]">
      <div className="flex items-center gap-2">
        <button type="button" onClick={tocar} disabled={m.estado !== 'listo'} aria-label={sonando ? 'Pausar' : 'Escuchar'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-600 text-white hover:bg-cyan-700 disabled:opacity-50">
          {m.estado !== 'listo' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : sonando ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-[10px] font-bold uppercase text-zinc-500"><Music className="h-3 w-3" /> música</span>
          <span className="block truncate text-[12px] font-semibold text-zinc-800 dark:text-zinc-200">{m.nombre ?? 'Pista'}</span>
        </span>
        <button type="button" onClick={() => { audio?.pause(); actualizar.mutate({ id: m.id, deleted_at: new Date().toISOString() }, { onSuccess: () => toast.info('Quitada del banco') }) }}
          aria-label="Quitar del banco" className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/10">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {m.estado === 'error' && <p className="text-[11px] text-rose-600 dark:text-rose-300">{m.error ?? 'No se pudo procesar'}</p>}
      {m.estado === 'listo' && (
        <div className="flex flex-wrap gap-1">
          {UNIVERSOS_MUSICA.map((u) => (
            <button key={u.id} type="button" onClick={() => alternar(u.id)}
              className={cn('rounded-full border px-2 py-0.5 text-[10.5px] font-semibold',
                m.etiquetas.includes(u.id)
                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200'
                  : 'border-zinc-200 text-zinc-500 dark:border-white/10')}>
              {u.nombre}
            </button>
          ))}
          <span className="ml-auto self-center text-[10px] text-zinc-500">{m.usos ? `${m.usos} ${m.usos === 1 ? 'uso' : 'usos'}` : 'sin usar'}</span>
        </div>
      )}
    </li>
  )
}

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
  const imagenes = medios.filter((m) => m.tipo !== 'musica')
  const musica = medios.filter((m) => m.tipo === 'musica')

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
        <input ref={input} type="file" multiple accept="video/mp4,video/quicktime,video/webm,image/jpeg,image/png,image/webp,audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/ogg,.mp3,.m4a,.wav"
          className="hidden" onChange={(e) => elegir(e.target.files)} />
        <button type="button" onClick={() => input.current?.click()} disabled={subir.isPending} className="btn btn-secondary btn-sm ml-auto">
          {subir.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> {avance ?? 'Subiendo…'}</> : <><Upload className="h-3.5 w-3.5" /> Subir videos, fotos o música</>}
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
              {imagenes.map((m) => <Tarjeta key={m.id} m={m} />)}
            </ul>
          )}
          <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-white/10">
            <p className="flex items-center gap-1.5 text-[12px] font-bold text-zinc-800 dark:text-zinc-200"><Music className="h-3.5 w-3.5" /> Música</p>
            <p className="text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
              Va de fondo en historias, reels y videos, más baja cuando habla la voz. Solo pistas con licencia para redes
              (bibliotecas libres de derechos o compradas). Marcá en qué universo suena cada una: Institucional (placas y
              historias), Explicativo (videos dibujados) o Escenario 3D. Si el nombre del archivo dice el universo, queda marcado solo.
            </p>
            {musica.length === 0
              ? <p className="text-xs italic text-zinc-500">Sin música todavía: las piezas salen solo con la voz.</p>
              : <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{musica.map((m) => <TarjetaMusica key={m.id} m={m} />)}</ul>}
          </div>
        </div>
      )}
    </section>
  )
}
