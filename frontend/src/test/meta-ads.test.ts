// Anuncios de Meta: montos en la unidad menor de la moneda y segmentación (supabase/functions/_shared/meta-ads.ts).
import { describe, expect, it } from 'vitest'
import { segmentacion, unidadMenor } from '../../../supabase/functions/_shared/meta-ads'

describe('meta-ads', () => {
  it('pasa pesos y dólares a centavos, y deja las monedas sin centavos como están', () => {
    expect(unidadMenor(3000, 'ARS')).toBe(300000)
    expect(unidadMenor(5.5, 'USD')).toBe(550)
    expect(unidadMenor(2000, 'CLP')).toBe(2000)
  })
  it('segmenta por provincia, o toda la Argentina si no se encontró', () => {
    const t = segmentacion({ geoKey: '123', edadMin: 25, edadMax: 65 })
    expect(t.geo_locations).toEqual({ regions: [{ key: '123' }] })
    expect(t.publisher_platforms).toEqual(['instagram'])
    expect(segmentacion({ geoKey: null, edadMin: 30, edadMax: 60 }).geo_locations).toEqual({ countries: ['AR'] })
  })
})
