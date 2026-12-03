import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * Abre un formulario cuando la dirección trae `?nueva=<valor>` (lo usa el botón «+» del celular) y saca el parámetro,
 * así volver atrás o recargar no lo abre de nuevo. Anda también si ya se estaba en la pantalla.
 */
export function useAbrirPorUrl(valores: Record<string, () => void>, param = 'nueva') {
  const [params, setParams] = useSearchParams()
  const valor = params.get(param)
  const ref = useRef(valores)
  ref.current = valores

  useEffect(() => {
    if (!valor) return
    const abrir = ref.current[valor]
    if (!abrir) return
    abrir()
    setParams((p) => { p.delete(param); return p }, { replace: true })
  }, [valor, param, setParams])
}
