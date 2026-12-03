// Desplazamiento del área principal (<main>, que es la que se desplaza, no la ventana):
// - useRestaurarScroll: cada pantalla nueva abre desde arriba y, al volver atrás, la lista queda donde estaba.
// - TirarParaActualizar: en pantallas táctiles, tirar hacia abajo desde arriba de todo vuelve a pedir los datos.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

const posiciones = new Map<string, number>()

export function useRestaurarScroll(ref: RefObject<HTMLElement | null>) {
  const location = useLocation()
  const tipo = useNavigationType()
  const keyRef = useRef(location.key)
  const rutaRef = useRef(location.pathname)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onScroll = () => { posiciones.set(keyRef.current, el.scrollTop) }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [ref])

  useLayoutEffect(() => {
    const el = ref.current
    const mismaRuta = rutaRef.current === location.pathname
    keyRef.current = location.key
    rutaRef.current = location.pathname
    if (!el) return

    if (tipo !== 'POP') {
      // Cambiar un filtro o una pestaña (misma pantalla) no mueve nada; otra pantalla abre desde arriba.
      if (mismaRuta) posiciones.set(location.key, el.scrollTop)
      else el.scrollTop = 0
      return
    }

    // Volver atrás: la lista puede tardar unos cuadros en tener su alto; se insiste hasta 1 s o hasta que se toque.
    const y = posiciones.get(location.key) ?? 0
    el.scrollTop = y
    if (!y) return
    let intentos = 0
    let raf = 0
    const probar = () => {
      el.scrollTop = y
      if (Math.abs(el.scrollTop - y) > 2 && intentos++ < 60) raf = requestAnimationFrame(probar)
    }
    raf = requestAnimationFrame(probar)
    const cortar = () => cancelAnimationFrame(raf)
    el.addEventListener('touchstart', cortar, { passive: true, once: true })
    el.addEventListener('wheel', cortar, { passive: true, once: true })
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('touchstart', cortar)
      el.removeEventListener('wheel', cortar)
    }
  }, [location.key]) // eslint-disable-line react-hooks/exhaustive-deps
}

const UMBRAL = 70
const MAXIMO = 110

/** ¿El dedo está sobre algo que se desplaza por su cuenta y no está arriba de todo (una lista dentro de un panel)? */
function dentroDeOtroScroll(target: EventTarget | null, main: HTMLElement): boolean {
  let n = target instanceof Element ? target : null
  while (n && n !== main) {
    if (n.scrollTop > 0) return true
    n = n.parentElement
  }
  return false
}

export function TirarParaActualizar({ mainRef, activo }: { mainRef: RefObject<HTMLElement | null>; activo: boolean }) {
  const queryClient = useQueryClient()
  const [dist, setDist] = useState(0)
  const [cargando, setCargando] = useState(false)

  useEffect(() => {
    const el = mainRef.current
    if (!el || !activo || !window.matchMedia('(pointer: coarse)').matches) return
    let inicio: number | null = null
    let d = 0
    let ocupado = false

    const start = (e: TouchEvent) => {
      inicio = null
      if (ocupado || e.touches.length !== 1 || el.scrollTop > 0 || dentroDeOtroScroll(e.target, el)) return
      inicio = e.touches[0]!.clientY
      d = 0
    }
    const move = (e: TouchEvent) => {
      if (inicio === null) return
      const dy = e.touches[0]!.clientY - inicio
      if (dy <= 0 || el.scrollTop > 0) {
        if (d) { d = 0; setDist(0) }
        return
      }
      d = Math.min(dy * 0.5, MAXIMO)
      setDist(d)
    }
    const end = async () => {
      if (inicio === null) return
      inicio = null
      if (d < UMBRAL) { d = 0; setDist(0); return }
      d = 0
      ocupado = true
      setDist(56)
      setCargando(true)
      try {
        await Promise.race([
          queryClient.refetchQueries({ type: 'active' }),
          new Promise((r) => setTimeout(r, 10_000)),
        ])
      } finally {
        ocupado = false
        setCargando(false)
        setDist(0)
      }
    }

    el.addEventListener('touchstart', start, { passive: true })
    el.addEventListener('touchmove', move, { passive: true })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => {
      el.removeEventListener('touchstart', start)
      el.removeEventListener('touchmove', move)
      el.removeEventListener('touchend', end)
      el.removeEventListener('touchcancel', end)
    }
  }, [mainRef, activo, queryClient])

  if (!dist && !cargando) return null
  const listo = dist >= UMBRAL || cargando
  return (
    <div
      className="pointer-events-none fixed left-1/2 z-40 -translate-x-1/2 lg:hidden"
      style={{ top: `calc(3.75rem + env(safe-area-inset-top, 0px) + ${Math.max(dist - 40, 4)}px)` }}
      aria-live="polite"
    >
      <div className={cn(
        'flex h-10 w-10 items-center justify-center rounded-full border shadow-lg transition-colors',
        listo
          ? 'border-[var(--brand-accent)]/50 bg-[var(--sidebar-bg)] text-[var(--brand-accent)]'
          : 'border-white/10 bg-[var(--sidebar-bg)] text-zinc-400',
      )}>
        <RefreshCw
          className={cn('h-5 w-5', cargando && 'animate-spin')}
          style={cargando ? undefined : { transform: `rotate(${dist * 3}deg)`, opacity: Math.min(dist / UMBRAL, 1) }}
        />
        <span className="sr-only">{cargando ? 'Actualizando' : listo ? 'Soltá para actualizar' : 'Tirá para actualizar'}</span>
      </div>
    </div>
  )
}
