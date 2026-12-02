import { useState } from 'react'
import {
  AlertTriangle, Check, ChevronDown, ChevronRight, Clapperboard, GalleryHorizontal, Image as ImageIcon, Loader2, Mic,
  Smartphone, Sparkles, X, type LucideIcon,
} from 'lucide-react'
import {
  useActualizarPropuesta, useAprobarLote, useHacerPropuesta, usePedirPropuestas, usePropuestasContenido,
  type FondoPropuesta, type PropuestaContenido,
} from '@/hooks/use-propuestas'
import type { FormatoPieza } from '@/hooks/use-contenidos'
import { ImagenFirmada } from '@/components/contenidos/reels'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// Propuestas de piezas de Instagram, como las de Editorial: el lote de la semana que viene llega solo los sábados (o
// con "Pedir propuestas"): una del feed y una historia por día, de lunes a domingo. Nada se arma hasta tocar "Hacer" o "Aprobar todas"; antes se
// puede corregir el texto, la fecha, la voz y el fondo. Lo confirmado se arma, se programa solo para su día y llega
// por Telegram antes de salir, con «No publicar».
// ─────────────────────────────────────────────────────────────────────────────

const FORMATO: Record<FormatoPieza, { nombre: string; icono: LucideIcon }> = {
  historia: { nombre: 'Historia', icono: Smartphone },
  reel: { nombre: 'Reel', icono: Clapperboard },
  publicacion: { nombre: 'Publicación', icono: ImageIcon },
  carrusel: { nombre: 'Carrusel', icono: GalleryHorizontal },
}

function Fondos({ fondos, elegido, onElegir, disabled }: {
  fondos: FondoPropuesta[]; elegido: string | null; onElegir: (f: FondoPropuesta) => void; disabled: boolean
}) {
  if (!fondos.length) return <p className="text-[11px] text-zinc-500">Sin fondos de stock: va el fondo de la marca.</p>
  const actual = fondos.find((f) => f.id === elegido) ?? fondos[0]
  return (
    <div className="space-y-1">
      <div className="flex gap-1.5">
        {fondos.map((f) => (
          <button
            key={`${f.tipo}-${f.id}`}
            type="button"
            disabled={disabled}
            onClick={() => onElegir(f)}
            title={f.etiquetas}
            aria-pressed={f.id === actual.id}
            className={cn(
              'relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border-2 transition',
              f.id === actual.id ? 'border-cyan-500' : 'border-transparent opacity-70 hover:opacity-100',
            )}
          >
            {f.proveedor === 'estudio'
              ? <ImagenFirmada src={f.miniatura} className="h-full w-full object-cover" />
              : <img src={f.miniatura} alt="" loading="lazy" className="h-full w-full object-cover" />}
            {f.tipo === 'video' && (
              <span className="absolute bottom-0.5 left-0.5 rounded bg-black/60 px-1 text-[8px] font-bold uppercase text-white">video</span>
            )}
          </button>
        ))}
      </div>
      <p className="text-[10px] text-zinc-500">
        {actual.proveedor === 'estudio'
          ? <>Fondo del banco del estudio{actual.pagina ? ` («${actual.pagina}»)` : ''}</>
          : <>Fondo de <a href={actual.pagina} target="_blank" rel="noreferrer" className="underline">{actual.autor} en Pixabay</a></>}
      </p>
    </div>
  )
}

function Tarjeta({ p }: { p: PropuestaContenido }) {
  const hacer = useHacerPropuesta()
  const actualizar = useActualizarPropuesta()
  const [material, setMaterial] = useState(p.material)
  const [fecha, setFecha] = useState(p.publicar_el ?? '')
  const [hora, setHora] = useState(p.publicar_hora?.slice(0, 5) ?? '')
  const [conVoz, setConVoz] = useState(p.con_voz)
  const [fondoId, setFondoId] = useState<string | null>(p.fondo?.id ?? p.fondos[0]?.id ?? null)
  const f = FORMATO[p.formato]
  const Icono = f.icono
  const enFabrica = p.estado === 'en_fabrica'
  const enCola = p.estado === 'en_cola'
  const busy = hacer.isPending || actualizar.isPending || enFabrica || enCola
  const esVideo = p.formato === 'historia' || p.formato === 'reel'

  const confirmar = () => {
    if (material.trim().length < 15) { toast.error('El texto de la propuesta es muy corto.'); return }
    hacer.mutate({
      propuesta_id: p.id, material: material.trim(), publicar_el: fecha || null, publicar_hora: hora || null,
      con_voz: esVideo && conVoz, fondo_id: fondoId,
    }, {
      onSuccess: (r) => toast.success(`«${r.textos?.titulo ?? p.titulo}» en la fábrica. Se programa sola para su día y te llega por Telegram antes de salir.`),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo hacer la propuesta'),
    })
  }
  // Lo que se corrige en la tarjeta se guarda al salir del campo: así «Aprobar todas» arma lo corregido.
  const guardar = (cambios: Parameters<typeof actualizar.mutate>[0]) => {
    if (p.estado !== 'propuesta') return
    actualizar.mutate(cambios, { onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo guardar el cambio') })
  }
  const descartar = () => actualizar.mutate({ id: p.id, estado: 'descartada' }, {
    onSuccess: () => toast.info('Propuesta descartada'),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo descartar'),
  })

  return (
    <li className={cn(
      'flex flex-col gap-3 rounded-2xl border bg-white p-4 dark:bg-white/[0.02]',
      p.estado === 'error' ? 'border-rose-500/30' : 'border-zinc-200 dark:border-white/10',
    )}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-bold text-cyan-800 dark:text-cyan-200">
          <Icono className="h-3.5 w-3.5" /> {f.nombre}
        </span>
        {enFabrica && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
            <Loader2 className="h-3 w-3 animate-spin" /> En la fábrica
          </span>
        )}
        {enCola && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
            <Check className="h-3 w-3" /> Aprobada, en cola
          </span>
        )}
        <div className="ml-auto flex gap-1.5">
          <input type="date" value={fecha} disabled={busy} onChange={(e) => setFecha(e.target.value)}
            onBlur={() => { if (fecha && fecha !== p.publicar_el) guardar({ id: p.id, publicar_el: fecha }) }}
            aria-label="Fecha de publicación" className="field h-8 w-[8.5rem] py-0 text-[12px]" />
          <input type="time" value={hora} disabled={busy} onChange={(e) => setHora(e.target.value)}
            onBlur={() => { if (hora && hora !== p.publicar_hora?.slice(0, 5)) guardar({ id: p.id, publicar_hora: hora }) }}
            aria-label="Hora de publicación (Argentina)" className="field h-8 w-[5.5rem] py-0 text-[12px]" />
        </div>
      </div>

      <h3 className="text-[15px] font-extrabold leading-snug text-zinc-900 dark:text-white">{p.titulo}</h3>

      <textarea
        value={material}
        onChange={(e) => setMaterial(e.target.value)}
        onBlur={() => { if (material.trim().length >= 15 && material.trim() !== p.material) guardar({ id: p.id, material: material.trim() }) }}
        disabled={busy}
        rows={4}
        maxLength={2000}
        aria-label="Qué va a decir la pieza"
        className="field text-[13px]"
      />

      {(p.por_que || p.fuente) && (
        <div className="space-y-0.5 text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
          {p.por_que && <p><span className="font-semibold">Por qué:</span> {p.por_que}</p>}
          {p.fuente && <p><span className="font-semibold">Fuente:</span> {p.fuente}</p>}
        </div>
      )}

      <Fondos fondos={p.fondos} elegido={fondoId} onElegir={(x) => { setFondoId(x.id); guardar({ id: p.id, fondo: x }) }} disabled={busy} />

      {esVideo && (
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={conVoz} disabled={busy} onChange={(e) => { setConVoz(e.target.checked); guardar({ id: p.id, con_voz: e.target.checked }) }} className="h-4 w-4 accent-cyan-600" />
          <Mic className="h-3.5 w-3.5" /> Con voz (Daniela)
        </label>
      )}

      {p.estado === 'error' && p.error && (
        <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/[0.06] px-2.5 py-1.5 text-[11.5px] text-rose-700 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {p.error}
        </p>
      )}

      {!enCola && <div className="mt-auto flex justify-end gap-2">
        {p.estado !== 'error' && (
          <button type="button" onClick={descartar} disabled={busy} className="btn btn-ghost btn-sm border-transparent">
            <X className="h-3.5 w-3.5" /> Descartar
          </button>
        )}
        <button type="button" onClick={confirmar} disabled={busy} className="btn btn-primary btn-sm">
          {hacer.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {p.estado === 'error' ? 'Reintentar' : 'Hacer'}
        </button>
      </div>}
    </li>
  )
}

export function PropuestasPanel() {
  const { data: propuestas = [], isLoading } = usePropuestasContenido()
  const pedir = usePedirPropuestas()
  const aprobar = useAprobarLote()
  const [open, setOpen] = useState(true)
  const pendientes = propuestas.filter((p) => p.estado === 'propuesta').length
  // El lote más nuevo con propuestas esperando: «Aprobar todas» confirma las que no se descartaron.
  const lote = propuestas.filter((p) => p.estado === 'propuesta').map((p) => p.lote).sort().pop() ?? null
  const delLote = lote ? propuestas.filter((p) => p.lote === lote && p.estado === 'propuesta').length : 0

  const aprobarTodas = () => {
    if (!lote) return
    aprobar.mutate(lote, {
      onSuccess: (r) => toast.success(`${r.en_cola} aprobadas. Se arman de a poco y cada una sale en su día; te llegan por Telegram antes de salir.`),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudieron aprobar'),
    })
  }

  const pedirAhora = () => pedir.mutate(undefined, {
    onSuccess: (r) => toast.success(`${r.propuestas} propuestas nuevas. También te llegan por Telegram.`),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudieron pedir propuestas'),
  })

  return (
    <section className="overflow-hidden rounded-2xl border border-cyan-500/25 bg-cyan-500/[0.03]">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 text-left">
          {open ? <ChevronDown className="h-4 w-4 text-cyan-700 dark:text-cyan-300" /> : <ChevronRight className="h-4 w-4 text-cyan-700 dark:text-cyan-300" />}
          <Sparkles className="h-4 w-4 text-cyan-700 dark:text-cyan-300" />
          <span className="text-sm font-bold text-zinc-900 dark:text-white">Propuestas para Instagram</span>
          {pendientes > 0 && (
            <span className="rounded-full bg-cyan-500/20 px-1.5 text-[10px] font-bold text-cyan-800 dark:text-cyan-200">{pendientes}</span>
          )}
        </button>
        {delLote > 1 && (
          <button type="button" onClick={aprobarTodas} disabled={aprobar.isPending} className="btn btn-primary btn-sm ml-auto">
            {aprobar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Aprobar todas ({delLote})
          </button>
        )}
        <button type="button" onClick={pedirAhora} disabled={pedir.isPending} className={cn('btn btn-secondary btn-sm', delLote > 1 ? '' : 'ml-auto')}>
          {pedir.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Pensando propuestas…</> : <><Sparkles className="h-3.5 w-3.5" /> Pedir propuestas</>}
        </button>
      </div>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          <p className="text-[11.5px] text-zinc-600 dark:text-zinc-400">
            El lote de la semana que viene llega solo los sábados, también por Telegram: una pieza del feed y una historia
            por día, de lunes a domingo.
            Nada se arma hasta que tocás «Hacer» o «Aprobar todas»; antes podés cambiar el texto, la fecha, la voz o el
            fondo. Lo que confirmás se programa solo para su día y te llega por Telegram antes de salir, por si querés sacarlo.
          </p>
          {isLoading ? (
            <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando…</p>
          ) : propuestas.length === 0 ? (
            <p className="text-xs italic text-zinc-500">No hay propuestas pendientes. Pedí un lote o esperá al sábado.</p>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {propuestas.map((p) => <Tarjeta key={p.id} p={p} />)}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
