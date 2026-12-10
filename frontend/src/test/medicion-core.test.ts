import { describe, expect, it } from 'vitest'
import { lecciones, medibles, porSemana, puntaje, rendimientoPor, variacion, type PubMedida } from '../../../supabase/functions/_shared/medicion-core.ts'

const pub = (o: Partial<PubMedida>): PubMedida => ({
  red: 'instagram', tipo: 'reel', publicado_at: '2026-12-01T22:00:00Z', me_gusta: 10, comentarios: 0, compartidos: 0,
  guardados: 0, vistas: null, alcance: null, interacciones: null, mundo: 'reel', servicio: 'laboral', titulo: 't', ...o,
})

describe('medición', () => {
  it('guardar y compartir pesan más', () => {
    expect(puntaje(pub({ me_gusta: 10, guardados: 2, comentarios: 1 }))).toBe(18)
    expect(puntaje(pub({ me_gusta: null, comentarios: null, compartidos: null, guardados: null, interacciones: 7 }))).toBe(7)
  })
  it('no mide historias ni lo recién publicado', () => {
    const ps = [pub({}), pub({ tipo: 'historia' }), pub({ publicado_at: '2026-12-09T22:00:00Z' })]
    expect(medibles(ps, new Date('2026-12-10T12:00:00Z')).length).toBe(1)
  })
  it('compara cada mundo con lo normal y saca lecciones', () => {
    const ps = [
      pub({ mundo: 'martin', me_gusta: 40, servicio: 'civil', titulo: 'Heladera' }), pub({ mundo: 'martin', me_gusta: 30, servicio: 'civil' }),
      pub({ mundo: 'reel', me_gusta: 10 }), pub({ mundo: 'reel', me_gusta: 12 }),
      pub({ mundo: 'carrusel', me_gusta: 3, servicio: 'familia' }), pub({ mundo: 'carrusel', me_gusta: 2, servicio: 'familia' }),
    ]
    const m = rendimientoPor(ps, (p) => p.mundo)
    expect(m[0].clave).toBe('martin')
    expect(m[0].indice).toBeGreaterThan(2)
    const ls = lecciones(m, rendimientoPor(ps, (p) => p.servicio))
    expect(ls.join(' ')).toContain('Los casos de Martín')
    expect(ls.join(' ')).toContain('Carrusel')
  })
  it('arma las semanas con consultas por redes y seguidores', () => {
    const s = porSemana([pub({})], ['2026-12-02T10:00:00Z'], [{ fecha: '2026-12-06', seguidores: 1000 }], '2026-12-10', 3)
    expect(s.length).toBe(3)
    const semana = s.find((x) => x.lunes === '2026-11-30')!
    expect(semana.piezas).toBe(1)
    expect(semana.consultas_redes).toBe(1)
    expect(semana.seguidores).toBe(1000)
  })
  it('variación en texto', () => {
    expect(variacion(13, 10)).toBe('+30 %')
    expect(variacion(8, 10)).toBe('−20 %')
  })
})

describe('con un solo grupo medido', () => {
  it('igual dice si rinde más', () => {
    const ps = [pub({ mundo: 'marco', me_gusta: 40 }), pub({ mundo: 'marco', me_gusta: 30 }), pub({ mundo: 'reel', me_gusta: 5 }), pub({ mundo: 'carrusel', me_gusta: 4 }), pub({ mundo: 'publicacion', me_gusta: 6 })]
    const ls = lecciones(rendimientoPor(ps, (p) => p.mundo), [])
    expect(ls[0]).toContain('Marco a cámara')
  })
})
