import { useEffect, useState } from 'react'
import { CodigoPieza } from '@/components/contenidos/costo-pieza'
import {
  AlertTriangle, Check, Clapperboard, GalleryHorizontal, Image as ImageIcon, Loader2, Mic,
  Smartphone, Sparkles, X, type LucideIcon,
} from 'lucide-react'
import {
  useActualizarPropuesta, useAprobarLote, useEncolarPropuesta, useHacerPropuesta, usePedirPropuestas, usePropuestasContenido,
  type FondoPropuesta, type PropuestaContenido,
} from '@/hooks/use-propuestas'
import type { FormatoPieza } from '@/hooks/use-contenidos'
import { FondosPropuesta } from '@/components/contenidos/fondos-propuesta'
import { EditarConIA } from '@/components/contenidos/editar-con-ia'
import { toast } from '@/stores/toast-store'
import { pedirMotivoDescarte } from '@/lib/contenidos/motivo-descarte'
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

/** Acciones de la tarjeta para el teclado del modo sábado. */
export type AccionesPropuesta = { aprobar: () => void; descartar: () => void }

function Tarjeta({ p }: { p: PropuestaContenido }) {
  return <TarjetaPropuesta p={p} />
}

/**
 * Una propuesta, editable. En el modo sábado (`sabado`), «Aprobar» la deja en la cola de la fábrica con lo corregido
 * (como «Aprobar todas») y avisa con `onDecidida` para pasar a la siguiente; `registrar` le da al teclado las acciones.
 */
export function TarjetaPropuesta({ p, sabado = false, onDecidida, registrar }: {
  p: PropuestaContenido
  sabado?: boolean
  onDecidida?: (accion: 'aprobada' | 'descartada') => void
  registrar?: (a: AccionesPropuesta) => void
}) {
  const hacer = useHacerPropuesta()
  const actualizar = useActualizarPropuesta()
  const encolar = useEncolarPropuesta()
  const [material, setMaterial] = useState(p.material)
  const [fecha, setFecha] = useState(p.publicar_el ?? '')
  const [hora, setHora] = useState(p.publicar_hora?.slice(0, 5) ?? '')
  const [conVoz, setConVoz] = useState(p.con_voz)
  const [fondoId, setFondoId] = useState<string | null>(p.fondo?.id ?? p.fondos[0]?.id ?? null)
  const f = FORMATO[p.formato]
  const Icono = f.icono
  const enFabrica = p.estado === 'en_fabrica'
  const enCola = p.estado === 'en_cola'
  const busy = hacer.isPending || actualizar.isPending || encolar.isPending || enFabrica || enCola
  const esSerie = p.serie === 'martin'
  const mundo = p.mundo === 'eslegal' ? '«¿Es legal si…?»' : p.mundo === 'archivo' ? '«Archivo»' : null
  const esVideo = p.formato === 'historia' || p.formato === 'reel'

  const confirmar = () => {
    if (material.trim().length < 15) { toast.error('El texto de la propuesta es muy corto.'); return }
    if (sabado && p.estado === 'propuesta') {
      const fondo = p.fondos.find((x) => x.id === fondoId) ?? p.fondo ?? null
      encolar.mutate({ id: p.id, material: material.trim(), publicar_el: fecha || null, publicar_hora: hora || null, con_voz: esSerie || (esVideo && conVoz), fondo }, {
        onSuccess: () => { toast.success(`«${p.titulo}» aprobada: se arma en la cola y sale en su ${p.formato === 'historia' ? 'turno' : 'día'}.`); onDecidida?.('aprobada') },
        onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo aprobar'),
      })
      return
    }
    hacer.mutate({
      propuesta_id: p.id, material: material.trim(), publicar_el: fecha || null, publicar_hora: hora || null,
      con_voz: esSerie || (esVideo && conVoz), fondo_id: fondoId,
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
    onSuccess: () => { pedirMotivoDescarte('contenido_propuestas', p.id, 'Propuesta descartada'); onDecidida?.('descartada') },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo descartar'),
  })

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { registrar?.({ aprobar: confirmar, descartar }) })

  return (
    <li id={`pieza-${p.id}`} className={cn(
      'flex scroll-mt-24 flex-col gap-3 rounded-2xl border bg-white p-4 dark:bg-white/[0.02]',
      p.estado === 'error' ? 'border-rose-500/30' : 'border-zinc-200 dark:border-white/10',
    )}>
      {p.aviso_juridico && p.estado === 'propuesta' && (
        <p className="flex items-start gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span><b>Cita a revisar.</b> {p.aviso_juridico}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-bold text-cyan-800 dark:text-cyan-200">
          <Icono className="h-3.5 w-3.5" /> {esSerie ? 'Capítulo 3D · Los casos de Martín' : mundo ? `Video ${mundo}` : f.nombre}
        </span>
        <CodigoPieza id={p.id} />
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
      {!busy && (
        <EditarConIA red="instagram" cuerpo={material} onCambio={(nuevo) => { setMaterial(nuevo); guardar({ id: p.id, material: nuevo.slice(0, 2000) }) }} />
      )}

      {(p.por_que || p.fuente) && (
        <div className="space-y-0.5 text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
          {p.por_que && <p><span className="font-semibold">Por qué:</span> {p.por_que}</p>}
          {p.fuente && <p><span className="font-semibold">Fuente:</span> {p.fuente}</p>}
        </div>
      )}

      {esSerie ? (
        <p className="text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
          Video del Escenario 3D con la voz de Marco: los lugares, las tomas y los gráficos los arma el director 3D.
        </p>
      ) : mundo ? (
        <p className="text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-400">
          Video {mundo} con la voz de Marco: {p.mundo === 'eslegal' ? 'muñequitos de palito, armados con los seis pasos.' : 'collage de época; el guion llega para tu OK antes de producirlo.'} La portada sale con el diseño del estudio.
        </p>
      ) : <FondosPropuesta
        fondos={p.fondos} elegido={fondoId} disabled={busy} aceptaVideo={esVideo || p.formato === 'publicacion' || p.formato === 'carrusel'}
        onElegir={(x) => { setFondoId(x.id); guardar({ id: p.id, fondo: x }) }}
        onAgregar={(x) => { setFondoId(x.id); guardar({ id: p.id, fondo: x, fondos: [x, ...p.fondos.filter((o) => o.id !== x.id)] }) }}
        onQuitar={(x) => {
          const quedan = p.fondos.filter((o) => o.id !== x.id)
          const sigue = fondoId === x.id ? (quedan[0] ?? null) : (quedan.find((o) => o.id === fondoId) ?? quedan[0] ?? null)
          setFondoId(sigue?.id ?? null)
          guardar({ id: p.id, fondos: quedan, fondo: sigue })
        }}
      />}

      {esVideo && !esSerie && !mundo && (
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-zinc-700 dark:text-zinc-300">
          <input type="checkbox" checked={conVoz} disabled={busy} onChange={(e) => { setConVoz(e.target.checked); guardar({ id: p.id, con_voz: e.target.checked }) }} className="h-4 w-4 accent-cyan-600" />
          <Mic className="h-3.5 w-3.5" /> Con tu voz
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
          {hacer.isPending || encolar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          {p.estado === 'error' ? 'Reintentar' : 'Aprobar y fabricar'}
        </button>
      </div>}
    </li>
  )
}

/** Un grupo del lote (feed o historias), con su «Aprobar todas» y su «Pedir». */
function GrupoPropuestas({ tipo, propuestas }: { tipo: 'feed' | 'historias'; propuestas: PropuestaContenido[] }) {
  const aprobar = useAprobarLote()
  const esperando = propuestas.filter((p) => p.estado === 'propuesta')
  // El lote más nuevo con propuestas esperando: «Aprobar todas» confirma las que no se descartaron.
  const lote = esperando.map((p) => p.lote).sort().pop() ?? null
  const delLote = lote ? esperando.filter((p) => p.lote === lote).length : 0
  const historias = tipo === 'historias'
  if (!esperando.length) return null

  const aprobarTodas = () => {
    if (!lote) return
    aprobar.mutate(lote, {
      onSuccess: (r) => toast.success(`${r.en_cola} aprobadas. Se arman de a poco y cada una sale en su ${historias ? 'turno' : 'día'}.`),
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudieron aprobar'),
    })
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-zinc-900 dark:text-white">
            {historias ? <Smartphone className="h-4 w-4" /> : <Clapperboard className="h-4 w-4" />}
            {historias ? 'Historias' : 'Feed'}
            <span className="rounded-full bg-cyan-500/20 px-1.5 text-[10px] font-bold text-cyan-800 dark:text-cyan-200">{esperando.length}</span>
          </h3>
          <p className="text-[11px] text-zinc-500">
            {historias
              ? 'Dos por día, a las 10:00 y a las 18:00. Solo Instagram (y Facebook cuando esté conectado).'
              : 'Una por día: reels, carruseles y publicaciones. Los videos salen también en TikTok y YouTube Shorts.'}
          </p>
        </div>
        {delLote > 1 && (
          <button type="button" onClick={aprobarTodas} disabled={aprobar.isPending} className="btn btn-primary btn-sm">
            {aprobar.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Aprobar {historias ? 'las' : 'todas'} ({delLote})
          </button>
        )}
      </div>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {esperando.map((p) => <Tarjeta key={p.id} p={p} />)}
      </ul>
    </div>
  )
}

/** Pedir un lote ahora (el del feed o el de historias), sin esperar al sábado. */
function PedirLote({ tipo }: { tipo: 'feed' | 'historias' }) {
  const pedir = usePedirPropuestas()
  const historias = tipo === 'historias'
  const pedirAhora = () => pedir.mutate(tipo, {
    onSuccess: (r) => toast.success(`${r.propuestas} ${historias ? 'historias' : 'propuestas'} nuevas: están en Pendientes y en Telegram.`),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudieron pedir'),
  })
  return (
    <button type="button" onClick={pedirAhora} disabled={pedir.isPending} className="btn btn-primary btn-sm">
      {pedir.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Pensando…</> : <><Sparkles className="h-3.5 w-3.5" /> {historias ? 'Historias de la semana' : 'Feed de la semana'}</>}
    </button>
  )
}

/** Pedir propuestas con indicaciones propias: días, horas, formatos y temas, en palabras de Marco. */
function PedirConIndicaciones() {
  const pedir = usePedirPropuestas()
  const [texto, setTexto] = useState('')
  const enviar = () => {
    if (texto.trim().length < 8) { toast.error('Contá para qué días y de qué'); return }
    pedir.mutate({ indicaciones: texto.trim() }, {
      onSuccess: (r) => {
        if (!r.propuestas) { toast.info(r.motivo ?? 'No salió ninguna propuesta'); return }
        toast.success(`${r.propuestas} propuestas nuevas${r.entendido ? ` (${r.entendido})` : ''}. Están en Pendientes y en Telegram.`)
        setTexto('')
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudieron pedir'),
    })
  }
  return (
    <div className="space-y-2 rounded-xl border border-zinc-200 bg-white/60 p-3 dark:border-white/10 dark:bg-white/[0.02]">
      <p className="text-[12px] font-bold text-zinc-900 dark:text-white">Pedir a medida</p>
      <textarea
        value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} disabled={pedir.isPending} className="field text-[13px]"
        placeholder="Para el 5, 6 y 7 de diciembre, a las 10 y a las 18, que hablen de despidos, aguinaldo y prueba digital. Que el del 7 sea un carrusel."
      />
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-zinc-500">También por Telegram: /propuestas … (o un audio que empiece con «propuestas»).</span>
        <button type="button" onClick={enviar} disabled={pedir.isPending || texto.trim().length < 8} className="btn btn-primary btn-sm ml-auto">
          {pedir.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Pensando…</> : <><Sparkles className="h-3.5 w-3.5" /> Armar propuestas</>}
        </button>
      </div>
    </div>
  )
}

/** Temporada de «Los casos de Martín»: varios capítulos de una vez, uno por cada martes y viernes libre. */
function PedirTemporada() {
  const pedir = usePedirPropuestas()
  const [cantidad, setCantidad] = useState(8)
  const [temas, setTemas] = useState('')
  const enviar = () => {
    pedir.mutate({ temporada: cantidad, temas: temas.trim() }, {
      onSuccess: (r) => {
        if (!r.propuestas) { toast.info(r.motivo ?? 'No salió ningún capítulo'); return }
        toast.success(`${r.propuestas} capítulos nuevos para aprobar. Están en Pendientes y en Telegram.`)
        setTemas('')
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudieron pedir'),
    })
  }
  return (
    <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.04] p-3">
      <p className="text-[12px] font-bold text-zinc-900 dark:text-white">Temporada de «Los casos de Martín»</p>
      <p className="text-[11.5px] text-zinc-600 dark:text-zinc-400">
        Propone varios capítulos de una vez, uno por cada martes y viernes libre. Los aprobás juntos, se fabrican de a dos
        y cada uno queda programado para su día. Salen también en YouTube Shorts (tienen prioridad en el cupo del mes).
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={cantidad} onChange={(e) => setCantidad(Number(e.target.value))} disabled={pedir.isPending} className="field w-auto text-[13px]">
          {[4, 8, 12].map((n) => <option key={n} value={n}>{n} capítulos ({n / 2} semanas)</option>)}
        </select>
        <input
          value={temas} onChange={(e) => setTemas(e.target.value)} disabled={pedir.isPending} className="field min-w-[200px] flex-1 text-[13px]"
          placeholder="Temas (opcional): despido, alquiler, herencia de su papá…"
        />
        <button type="button" onClick={enviar} disabled={pedir.isPending} className="btn btn-primary btn-sm">
          {pedir.isPending ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Pensando…</> : <><Sparkles className="h-3.5 w-3.5" /> Armar capítulos</>}
        </button>
      </div>
      <p className="text-[11px] text-zinc-500">También por Telegram: /temporada 8 (y los temas, si querés).</p>
    </div>
  )
}

/** Pendientes › las ideas que esperan el OK (aprobar no publica: manda a fabricar y se programa sola). */
export function PropuestasPanel() {
  const { data: propuestas = [] } = usePropuestasContenido()
  const esperando = propuestas.filter((p) => p.estado === 'propuesta')
  if (!esperando.length) return null
  return (
    <section id="paso-ideas" className="scroll-mt-20 space-y-5 rounded-2xl border border-cyan-500/25 bg-cyan-500/[0.03] p-4">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900 dark:text-white">
          <Sparkles className="h-4 w-4 text-cyan-700 dark:text-cyan-300" /> Ideas para Instagram ({esperando.length})
        </h2>
        <p className="text-[11.5px] text-zinc-600 dark:text-zinc-400">
          Antes de aprobar podés cambiar el texto, la fecha, la voz o el fondo. «Aprobar y fabricar» no publica: se arma y
          queda programada para su día (te llega por Telegram con «No publicar»).
        </p>
      </div>
      <GrupoPropuestas tipo="feed" propuestas={propuestas.filter((p) => p.formato !== 'historia')} />
      <GrupoPropuestas tipo="historias" propuestas={propuestas.filter((p) => p.formato === 'historia')} />
    </section>
  )
}

/** En marcha › las ideas aprobadas que esperan turno en la fábrica, las que se están armando y las que fallaron. */
export function PropuestasEnMarcha() {
  const { data: propuestas = [] } = usePropuestasContenido()
  const enMarcha = propuestas.filter((p) => p.estado !== 'propuesta')
  if (!enMarcha.length) return null
  return (
    <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {enMarcha.map((p) => <Tarjeta key={p.id} p={p} />)}
    </ul>
  )
}

/** Crear › pedir propuestas: el lote de la semana, a medida o una temporada de Martín. */
export function PedirPropuestas() {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <PedirLote tipo="feed" />
        <PedirLote tipo="historias" />
      </div>
      <details className="rounded-xl border border-zinc-200 px-3 py-2 dark:border-white/10">
        <summary className="cursor-pointer text-[12px] font-semibold text-zinc-700 dark:text-zinc-300">A medida o temporada de Martín</summary>
        <div className="mt-3 space-y-3">
          <PedirConIndicaciones />
          <PedirTemporada />
        </div>
      </details>
    </div>
  )
}
