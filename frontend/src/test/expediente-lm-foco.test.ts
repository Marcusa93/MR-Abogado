import { describe, it, expect } from 'vitest'
import {
  FOCO_NINGUNA, FOCO_TODAS, cambiarFoco, contarIncluidas, estaIncluida, focoParaEnviar, leerFocoGuardado,
} from '@/lib/expediente-lm/foco'

const U = ['a', 'b', 'c', 'd']

describe('foco de fuentes', () => {
  it('arranca con todas y no manda nada al motor', () => {
    expect(contarIncluidas(FOCO_TODAS, U)).toBe(4)
    expect(focoParaEnviar(FOCO_TODAS, U)).toBeUndefined()
  })

  it('destildar una deja todas menos esa', () => {
    const f = cambiarFoco(FOCO_TODAS, ['b'], false, U)
    expect(f).toEqual({ modo: 'todas', ids: ['b'] })
    expect(estaIncluida(f, new Set(f.ids), 'b')).toBe(false)
    expect(estaIncluida(f, new Set(f.ids), 'a')).toBe(true)
    expect(contarIncluidas(f, U)).toBe(3)
  })

  it('destildar todas pasa a ninguna, y tildar dos deja solo esas', () => {
    const ninguna = cambiarFoco(FOCO_TODAS, U, false, U)
    expect(ninguna).toEqual(FOCO_NINGUNA)
    const dos = cambiarFoco(ninguna, ['a', 'c'], true, U)
    expect(dos).toEqual({ modo: 'solo', ids: ['a', 'c'] })
    expect(contarIncluidas(dos, U)).toBe(2)
    // Una fuente nueva que llega del SAE no entra sola en modo "solo".
    expect(contarIncluidas(dos, [...U, 'e'])).toBe(2)
  })

  it('tildar todas en modo solo vuelve a todas', () => {
    expect(cambiarFoco({ modo: 'solo', ids: ['a', 'b', 'c'] }, ['d'], true, U)).toEqual(FOCO_TODAS)
  })

  it('al motor solo viajan ids que existen', () => {
    expect(focoParaEnviar({ modo: 'solo', ids: ['a', 'zz'] }, U)).toEqual({ modo: 'solo', ids: ['a'] })
    expect(focoParaEnviar({ modo: 'todas', ids: ['zz'] }, U)).toBeUndefined()
  })

  it('lo guardado roto vuelve a todas', () => {
    expect(leerFocoGuardado(null)).toEqual(FOCO_TODAS)
    expect(leerFocoGuardado('{"modo":"x"}')).toEqual(FOCO_TODAS)
    expect(leerFocoGuardado('{"modo":"solo","ids":["a"]}')).toEqual({ modo: 'solo', ids: ['a'] })
  })
})
