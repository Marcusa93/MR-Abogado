import { useState } from 'react'
import { Box, Clapperboard, ScrollText, Film, GalleryHorizontal, Image as ImageIcon, Loader2, Mic, PersonStanding, Smartphone, Sparkles, X, type LucideIcon } from 'lucide-react'
import { useHacerPieza, type FormatoPieza } from '@/hooks/use-contenidos'
import { toast } from '@/stores/toast-store'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────────────────────
// "Crear pieza": de un texto corto a una pieza de Instagram con la marca del estudio, en el formato que se elija:
// historia o reel (video 9:16, con voz si se quiere), publicación (placa 4:5), carrusel (portada, puntos y cierre) o
// video largo (reel de 45 a 90 s por escenas, con la voz de Marco, un fondo por escena y subtítulos).
// La IA escribe las placas y el texto de la publicación, Pixabay pone el fondo y la fábrica de contenidos de la
// VPS la arma. Edge function: reels-fabrica (action 'pieza').
// ─────────────────────────────────────────────────────────────────────────────

type FormatoDialogo = FormatoPieza | 'video'

const FORMATOS: { id: FormatoDialogo; nombre: string; icono: LucideIcon; detalle: string; listo: string }[] = [
  { id: 'historia', nombre: 'Historia', icono: Smartphone, detalle: 'Video vertical con la placa sobre un video de fondo. Sin texto de publicación.', listo: 'la está armando' },
  { id: 'reel', nombre: 'Reel', icono: Clapperboard, detalle: 'El mismo video vertical, con texto de publicación y hashtags.', listo: 'lo está armando' },
  { id: 'publicacion', nombre: 'Publicación', icono: ImageIcon, detalle: 'Una placa fija 4:5 para el feed, con texto de publicación y hashtags.', listo: 'la está armando' },
  { id: 'carrusel', nombre: 'Carrusel', icono: GalleryHorizontal, detalle: 'Portada, de 2 a 5 placas con un punto cada una y cierre. Con texto de publicación y hashtags.', listo: 'lo está armando' },
  { id: 'video', nombre: 'Video largo', icono: Film, detalle: 'Reel de 45 a 90 segundos con tu voz, por escenas: cada escena con su fondo (dibujo o foto del banco) y subtítulos. Con texto de publicación y hashtags.', listo: 'lo está armando (tarda unos minutos)' },
]

/** Estilos de dibujo del video largo (los mismos ids que supabase/functions/_shared/estilos-visuales.ts). */
const ESTILOS_DIBUJO: { id: string; nombre: string }[] = [
  { id: 'plano', nombre: 'Plano' },
  { id: 'acuarela', nombre: 'Acuarela' },
  { id: 'tresd', nombre: '3D animado' },
  { id: 'plastilina', nombre: 'Plastilina' },
  { id: 'comic', nombre: 'Cómic' },
  { id: 'retro', nombre: 'Retro 90' },
  { id: 'recortes', nombre: 'Collage' },
  { id: 'pizarra', nombre: 'Pizarra' },
  { id: 'isometrico', nombre: 'Isométrico' },
]

const EJEMPLOS: Record<FormatoDialogo, string[]> = {
  historia: [
    'Subí una historia diciendo que somos especialistas en jubilaciones y pensiones.',
    'Actualizamos honorarios profesionales: consulta verbal $ 400.000, consulta escrita $ 800.000.',
  ],
  reel: [
    'Si te despidieron, tenés 2 años para reclamar la indemnización (art. 256, Ley de Contrato de Trabajo).',
    'Somos especialistas en jubilaciones y pensiones: te acompañamos en todo el trámite.',
  ],
  publicacion: [
    'Actualizamos honorarios profesionales: consulta verbal $ 400.000, consulta escrita $ 800.000.',
    'Si te despidieron, tenés 2 años para reclamar la indemnización (art. 256, Ley de Contrato de Trabajo).',
  ],
  carrusel: [
    'Qué te corresponde si te despiden sin causa: indemnización de un sueldo por año trabajado (art. 245 LCT), preaviso de uno o dos meses según la antigüedad (art. 231) e integración del mes de despido (art. 233).',
  ],
  video: [
    'Qué hacer si te despiden sin causa: no firmes nada sin leerlo, pedí el certificado de trabajo y los recibos, revisá que te paguen la indemnización de un sueldo por año trabajado (art. 245 LCT), el preaviso (art. 231) y la integración del mes (art. 233). Si no te pagan, tenés dos años para reclamar (art. 256).',
  ],
}

export function HacerPiezaDialog({ onClose, formatoInicial = 'historia', estiloInicial = null, textoInicial = '' }: { onClose: () => void; formatoInicial?: FormatoDialogo; estiloInicial?: string | null; textoInicial?: string }) {
  const hacer = useHacerPieza()
  const [formato, setFormato] = useState<FormatoDialogo>(formatoInicial)
  const [texto, setTexto] = useState(textoInicial)
  const [conVoz, setConVoz] = useState(false)
  const [caption, setCaption] = useState('')
  // Sin elección explícita: foto o banco en las piezas cortas y «Variar» en el video largo.
  const [estiloElegido, setEstiloVisual] = useState<string | null>(estiloInicial)
  const estiloVisual = (estiloElegido === 'escenario' || estiloElegido === 'stickman' || estiloElegido === 'archivo') && formato !== 'video' ? 'foto' : estiloElegido ?? (formato === 'video' ? 'variar' : 'foto')
  const busy = hacer.isPending
  const elegido = FORMATOS.find((f) => f.id === formato) ?? FORMATOS[0]
  const esVideo = formato === 'historia' || formato === 'reel'
  // El video largo siempre lleva voz y la IA escribe su texto de publicación.
  const llevaCaption = formato !== 'historia' && formato !== 'video'
  const minimo = formato === 'video' ? 40 : 15

  const crear = () => {
    const t = texto.trim()
    if (t.length < minimo) { toast.error(formato === 'video' ? 'Para un video largo hace falta al menos un párrafo.' : 'Escribí al menos una frase con lo que querés decir.'); return }
    hacer.mutate({
      texto: t, formato, conVoz: esVideo && conVoz, caption: llevaCaption ? caption.trim() : undefined,
      estiloVisual,
    }, {
      onSuccess: (r) => {
        toast.success(`«${r.textos.titulo}»: la fábrica ${elegido.listo}. En un par de minutos te llega por Telegram y queda en Contenidos.`)
        onClose()
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : 'No se pudo crear la pieza'),
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 backdrop-blur-sm sm:items-center sm:p-4" onClick={busy ? undefined : onClose}>
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col rounded-3xl border border-zinc-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[var(--popover)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-white/[0.08]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[var(--brand-accent)]" />
            <h2 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-white">Crear pieza</h2>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="Cerrar" className="btn btn-ghost btn-icon border-transparent">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">Formato</p>
            <div role="radiogroup" aria-label="Formato" className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {FORMATOS.map((f) => {
                const Icono = f.icono
                const activo = f.id === formato
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={activo}
                    disabled={busy}
                    onClick={() => setFormato(f.id)}
                    className={cn(
                      'flex flex-col items-center gap-1 rounded-xl border px-1 py-2.5 text-[11px] font-bold transition-colors disabled:opacity-60',
                      activo
                        ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200'
                        : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.04]',
                    )}
                  >
                    <Icono className="h-4 w-4" />
                    {f.nombre}
                  </button>
                )
              })}
            </div>
            <p className="text-[12px] leading-relaxed text-zinc-600 dark:text-zinc-400">{elegido.detalle}</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pieza-texto" className="block text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
              Qué querés decir
            </label>
            <textarea
              id="pieza-texto"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={4}
              maxLength={2000}
              disabled={busy}
              className="field"
              placeholder={formato === 'carrusel'
                ? 'Un tema con varios puntos: cada uno va en una placa'
                : formato === 'video'
                  ? 'Un tema desarrollado: lo que querés explicar, con los datos. La IA lo divide en escenas.'
                  : 'Por ejemplo: actualizamos honorarios, consulta verbal $ 400.000 y escrita $ 800.000'}
            />
            <div className="flex flex-wrap gap-1.5">
              {EJEMPLOS[formato].map((e) => (
                <button
                  key={e}
                  type="button"
                  disabled={busy}
                  onClick={() => setTexto(e)}
                  className="rounded-full border border-zinc-200 px-2.5 py-1 text-left text-[11px] text-zinc-600 hover:bg-zinc-50 disabled:opacity-60 dark:border-white/10 dark:text-zinc-400 dark:hover:bg-white/[0.04]"
                >
                  {e.length > 48 ? `${e.slice(0, 46)}…` : e}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500">La IA usa solo lo que escribas: no agrega plazos, montos ni artículos.</p>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">Fondo y estilo de dibujo</p>
            <div role="radiogroup" aria-label="Fondo y estilo de dibujo" className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
              <button
                type="button" role="radio" aria-checked={estiloVisual === 'foto'} disabled={busy}
                onClick={() => setEstiloVisual('foto')}
                className={cn(
                  'flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-lg border-2 px-1 text-center text-[10px] font-bold transition',
                  estiloVisual === 'foto' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200' : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400',
                )}
              >
                <ImageIcon className="h-4 w-4" /> Foto o banco
              </button>
              <button
                type="button" role="radio" aria-checked={estiloVisual === 'variar'} disabled={busy}
                onClick={() => setEstiloVisual('variar')}
                className={cn(
                  'flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-lg border-2 px-1 text-center text-[10px] font-bold transition',
                  estiloVisual === 'variar' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200' : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400',
                )}
              >
                <Sparkles className="h-4 w-4" /> Variar
              </button>
              {formato === 'video' && (
                <button
                  type="button" role="radio" aria-checked={estiloVisual === 'escenario'} disabled={busy}
                  onClick={() => setEstiloVisual('escenario')}
                  title="Un mundo 3D low-poly hecho en Blender: la cámara lo recorre y los objetos hacen lo que dice la voz. Tarda unos 20 minutos."
                  className={cn(
                    'flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-lg border-2 px-1 text-center text-[10px] font-bold transition',
                    estiloVisual === 'escenario' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200' : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400',
                  )}
                >
                  <Box className="h-4 w-4" /> Escena 3D
                </button>
              )}
              {formato === 'video' && (
                <button
                  type="button" role="radio" aria-checked={estiloVisual === 'stickman'} disabled={busy}
                  onClick={() => setEstiloVisual('stickman')}
                  title="«¿Es legal si…?»: muñequitos de palito que plantean una duda cotidiana y terminan en «consultá a un abogado». Tarda unos 3 minutos."
                  className={cn(
                    'flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-lg border-2 px-1 text-center text-[10px] font-bold transition',
                    estiloVisual === 'stickman' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200' : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400',
                  )}
                >
                  <PersonStanding className="h-4 w-4" /> ¿Es legal?
                </button>
              )}
              {formato === 'video' && (
                <button
                  type="button" role="radio" aria-checked={estiloVisual === 'archivo'} disabled={busy}
                  onClick={() => setEstiloVisual('archivo')}
                  title="Archivo: collage de recortes antiguos para orígenes, etimologías, días de derechos y códigos, con una pregunta al final. Tarda unos 12 minutos."
                  className={cn(
                    'flex aspect-[9/16] flex-col items-center justify-center gap-1 rounded-lg border-2 px-1 text-center text-[10px] font-bold transition',
                    estiloVisual === 'archivo' ? 'border-cyan-500 bg-cyan-500/10 text-cyan-800 dark:text-cyan-200' : 'border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-400',
                  )}
                >
                  <ScrollText className="h-4 w-4" /> Archivo
                </button>
              )}
              {ESTILOS_DIBUJO.map((e) => (
                <button
                  key={e.id} type="button" role="radio" aria-checked={estiloVisual === e.id} disabled={busy}
                  onClick={() => setEstiloVisual(e.id)} title={e.nombre}
                  className={cn(
                    'relative aspect-[9/16] overflow-hidden rounded-lg border-2 transition',
                    estiloVisual === e.id ? 'border-cyan-500' : 'border-transparent opacity-80 hover:opacity-100',
                  )}
                >
                  <img src={`/estilos/${e.id}.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
                  <span className="absolute inset-x-0 bottom-0 bg-black/60 px-0.5 py-0.5 text-[9px] font-bold text-white">{e.nombre}</span>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500">
              {formato === 'video'
                ? 'Cada escena se dibuja en ese estilo y se anima. «Foto o banco» usa los videos del banco del estudio.'
                : 'El fondo se dibuja en ese estilo, sin costo. «Foto o banco» usa el banco del estudio o, si no hay, stock.'}
              {' '}«Variar» elige uno distinto de los últimos.
            </p>
          </div>

          {esVideo && (
            <label className={cn(
              'flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 transition-colors',
              conVoz ? 'border-cyan-500/40 bg-cyan-500/10' : 'border-zinc-200 hover:bg-zinc-50 dark:border-white/10 dark:hover:bg-white/[0.04]',
            )}>
              <input type="checkbox" checked={conVoz} onChange={(e) => setConVoz(e.target.checked)} disabled={busy} className="h-4 w-4 accent-cyan-600" />
              <Mic className={cn('h-4 w-4 shrink-0', conVoz ? 'text-cyan-700 dark:text-cyan-300' : 'text-zinc-500')} />
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-zinc-900 dark:text-white">Con voz</p>
                <p className="text-[11px] text-zinc-500">La lee tu voz clonada. El video dura lo que dure la locución.</p>
              </div>
            </label>
          )}

          {llevaCaption && (
            <div className="space-y-1.5">
              <label htmlFor="pieza-caption" className="block text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
                Texto de la publicación (opcional)
              </label>
              <textarea
                id="pieza-caption"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={3}
                maxLength={2000}
                disabled={busy}
                className="field"
                placeholder="Si lo dejás vacío, lo escribe la IA"
              />
              <p className="text-[11px] text-zinc-500">Lo escriban ustedes o la IA, se puede corregir en Contenidos antes de publicar.</p>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-200 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/[0.08] sm:pb-4">
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-ghost border-transparent">Cancelar</button>
          <button type="button" onClick={crear} disabled={busy || texto.trim().length < minimo} className="btn btn-primary">
            {busy
              ? <><Loader2 className="h-4 w-4 animate-spin" /> Escribiendo…</>
              : <><elegido.icono className="h-4 w-4" /> Crear {elegido.nombre.toLowerCase()}</>}
          </button>
        </div>
      </div>
    </div>
  )
}
