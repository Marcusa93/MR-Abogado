// Anuncios de Meta: montos en la unidad menor de la moneda y segmentación (supabase/functions/_shared/meta-ads.ts).
import { describe, expect, it } from 'vitest'
import { creativo, enlaceConsultas, segmentacion, unidadMenor } from '../../../supabase/functions/_shared/meta-ads'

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
  it('para consultas agrega el botón al sitio con la campaña del anuncio; los demás objetivos quedan sin botón', () => {
    const base = { nombre: 'Prueba', igUserId: '1', mediaId: '2' }
    const enlace = enlaceConsultas('abc-123')
    const u = new URL(enlace)
    expect(u.pathname).toBe('/contanos-tu-caso')
    expect(Object.fromEntries(u.searchParams)).toEqual({ utm_source: 'instagram', utm_medium: 'paid', utm_campaign: 'anuncio-abc-123' })
    expect(creativo({ ...base, objetivo: 'consultas', enlace })).toMatchObject({
      source_instagram_media_id: '2', call_to_action: { type: 'LEARN_MORE', value: { link: enlace } },
    })
    expect(creativo({ ...base, objetivo: 'alcance' })).not.toHaveProperty('call_to_action')
    expect(() => creativo({ ...base, objetivo: 'consultas' })).toThrow('Falta el enlace')
  })
})
