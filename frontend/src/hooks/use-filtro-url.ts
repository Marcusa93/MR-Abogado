// Filtros que se recuerdan: como useState, pero el valor vive en la dirección (?param=…). Al entrar a un expediente y
// volver, la lista queda como estaba; el link se puede compartir con el filtro puesto, y recargar no lo pierde.
// Cambiar el filtro reemplaza la entrada del historial (no suma un «atrás» por cada letra).
// Si el valor es el inicial, el parámetro se saca, para que la dirección quede limpia.
import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

type SetValor<T> = (v: T | ((prev: T) => T)) => void

function leer<T>(crudo: string | null, inicial: T): T {
  if (crudo === null) return inicial
  if (typeof inicial === 'string') return crudo as T
  try {
    const v = JSON.parse(crudo)
    return (typeof v === typeof inicial ? v : inicial) as T
  } catch {
    return inicial
  }
}

const escribir = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))

export function useFiltroUrl<T>(param: string, inicial: T): [T, SetValor<T>] {
  const [params, setParams] = useSearchParams()
  const crudo = params.get(param)
  const inicialTxt = escribir(inicial)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const valor = useMemo(() => leer(crudo, inicial), [crudo, inicialTxt])

  const set = useCallback<SetValor<T>>((v) => {
    setParams((prev) => {
      const actual = leer(prev.get(param), inicial)
      const nuevo = typeof v === 'function' ? (v as (p: T) => T)(actual) : v
      const sig = new URLSearchParams(prev)
      const txt = escribir(nuevo)
      if (txt === inicialTxt || txt === '') sig.delete(param)
      else sig.set(param, txt)
      return sig
    }, { replace: true, preventScrollReset: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [param, inicialTxt, setParams])

  return [valor, set]
}
