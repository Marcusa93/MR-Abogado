// Fila que se desliza con el dedo (solo en pantallas táctiles): hacia la izquierda hace una acción, hacia la derecha
// otra (ej. en Novedades: «Leída» y «Abrir expediente»). El desplazamiento vertical de la página sigue igual
// (touch-action: pan-y). Sin acciones, es un div común.
import { useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Accion = { label: string; icon?: ReactNode; onAccion: () => void; color?: string }

const UMBRAL = 90

export function Deslizable({ izquierda, derecha, children }: {
  /** Al deslizar hacia la izquierda (aparece a la derecha). */
  izquierda?: Accion
  /** Al deslizar hacia la derecha (aparece a la izquierda). */
  derecha?: Accion
  children: ReactNode
}) {
  const [dx, setDx] = useState(0)
  const [soltando, setSoltando] = useState(false)
  const inicio = useRef<{ x: number; y: number; eje: 'x' | 'y' | null } | null>(null)
  const movio = useRef(false)

  if (!izquierda && !derecha) return <>{children}</>

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return
    inicio.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, eje: null }
    movio.current = false
    setSoltando(false)
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const i = inicio.current
    if (!i) return
    const mx = e.touches[0]!.clientX - i.x
    const my = e.touches[0]!.clientY - i.y
    if (!i.eje) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return
      i.eje = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'
    }
    if (i.eje !== 'x') return
    movio.current = true
    let v = mx
    if (v < 0 && !izquierda) v = 0
    if (v > 0 && !derecha) v = 0
    setDx(Math.max(-140, Math.min(140, v)))
  }
  const onTouchEnd = () => {
    const i = inicio.current
    inicio.current = null
    if (!i || i.eje !== 'x') return
    setSoltando(true)
    if (dx <= -UMBRAL && izquierda) izquierda.onAccion()
    else if (dx >= UMBRAL && derecha) derecha.onAccion()
    setDx(0)
  }

  const activa = dx <= -UMBRAL ? izquierda : dx >= UMBRAL ? derecha : undefined
  const visible = dx < 0 ? izquierda : dx > 0 ? derecha : undefined

  return (
    <div className="relative overflow-hidden rounded-lg">
      {visible && (
        <div
          aria-hidden
          className={cn(
            'absolute inset-0 flex items-center px-5 text-[13px] font-bold transition-colors',
            dx < 0 ? 'justify-end' : 'justify-start',
            activa ? (visible.color ?? 'bg-cyan-500/25 text-cyan-200') : 'bg-white/[0.04] text-zinc-400',
          )}
        >
          <span className="flex items-center gap-2">{visible.icon}{visible.label}</span>
        </div>
      )}
      <div
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: 'pan-y' }}
        className={cn('relative bg-[var(--layout-bg)]', soltando && 'transition-transform duration-200')}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onClickCapture={(e) => { if (movio.current) { e.stopPropagation(); e.preventDefault(); movio.current = false } }}
      >
        {children}
      </div>
    </div>
  )
}
