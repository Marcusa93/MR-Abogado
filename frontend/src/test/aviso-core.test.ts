import { describe, expect, it } from 'vitest'
import {
  cabecera, codigo, llevaPush, pushDeAviso, sinEmojis, textoAviso, textoHecho, urlPieza, usdAviso,
} from '../../../supabase/functions/_shared/aviso-core'

const ID = 'a1b2c3d4-0000-4000-8000-000000000000'

describe('formato único de los avisos', () => {
  it('código corto', () => {
    expect(codigo(ID)).toBe('#A1B2')
    expect(codigo(null)).toBe('')
  })

  it('aviso completo en el orden fijo', () => {
    expect(textoAviso({
      tipo: 'pieza', formato: 'historia', id: ID, titulo: 'Primero, escuchamos tu caso completo',
      estado: 'Sale sola: dom 6/12 10:00', costo: 0.317,
    })).toBe('PIEZA LISTA · Historia · #A1B2\n«Primero, escuchamos tu caso completo»\nSale sola: dom 6/12 10:00\nCosto: US$ 0,32')
  })

  it('sin costo ni formato', () => {
    expect(textoAviso({ tipo: 'aviso', estado: 'Mañana no hay nada del feed' })).toBe('AVISO\nMañana no hay nada del feed')
  })

  it('confirmación en una línea', () => {
    expect(textoHecho(ID, 'Movida al lun 7/12 10:00')).toBe('Hecho · #A1B2 · Movida al lun 7/12 10:00')
  })

  it('sin emojis', () => {
    expect(sinEmojis('🎙️ Recibí tu audio')).toBe('Recibí tu audio')
  })

  it('montos y links', () => {
    expect(usdAviso(1234.5)).toBe('US$ 1.234,50')
    expect(urlPieza('https://app.x/', ID)).toBe(`https://app.x/contenidos?tab=revisar&pieza=${ID}`)
  })

  it('push solo para lo que espera el OK y los errores', () => {
    expect(llevaPush('pieza', false)).toBe(false)
    expect(llevaPush('propuesta', true)).toBe(true)
    expect(llevaPush('error', false)).toBe(true)
    const p = pushDeAviso({ tipo: 'propuesta', formato: 'reel', id: ID, titulo: 'Despido', estado: 'Espera tu OK' }, 'https://app.x')
    expect(p.title).toBe(cabecera({ tipo: 'propuesta', formato: 'reel', id: ID }))
    expect(p.url).toBe(`/contenidos?tab=revisar&pieza=${ID}`)
  })
})
