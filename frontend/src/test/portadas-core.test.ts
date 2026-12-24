import { describe, expect, it } from 'vitest'
import { type Cara, caraNatural, elegirCaras, type PiezaCara } from '../../../supabase/functions/_shared/portadas-core.ts'

const p = (natural: Cara, puedeCambiar = true, actual: Cara = natural): PiezaCara => ({ id: 'x', natural, actual, puedeCambiar })
const iguales = (c: Cara[]) => c.filter((x, i) => i && x === c[i - 1]).length

describe('portadas alternadas', () => {
  it('la semana tipo ya alterna y no toca nada', () => {
    const s = (['azul', 'imagen', 'azul', 'imagen', 'azul', 'imagen'] as Cara[]).map((c) => p(c))
    expect(elegirCaras([...s, ...s])).toEqual([...s, ...s].map((x) => x.natural))
  })
  it('si falta la pieza del jueves, una cambia de cara y no quedan dos iguales', () => {
    const c = elegirCaras([p('azul', false), p('imagen'), p('azul', false), p('azul'), p('imagen'), p('azul'), p('imagen')])
    expect(iguales(c)).toBe(0)
    expect(c[2]).toBe('azul')
  })
  it('lo publicado no cambia, aunque choque', () => {
    expect(elegirCaras([p('imagen', false), p('imagen', false), p('azul')])).toEqual(['imagen', 'imagen', 'azul'])
    expect(elegirCaras([p('imagen', false), p('imagen')])).toEqual(['imagen', 'azul'])
  })
  it('respeta la que ya tiene puesta una pieza sin segunda portada', () => {
    expect(elegirCaras([p('azul', false, 'imagen'), p('imagen')])).toEqual(['imagen', 'azul'])
    expect(elegirCaras([])).toEqual([])
  })
  it('cara natural', () => {
    expect(caraNatural({ formato: 'reel', serie: 'martin' })).toBe('imagen')
    expect(caraNatural({ formato: 'reel', deMarco: true })).toBe('imagen')
    expect(caraNatural({ formato: 'reel' })).toBe('azul')
    expect(caraNatural({ formato: 'carrusel', deMarco: true })).toBe('azul')
  })
})
