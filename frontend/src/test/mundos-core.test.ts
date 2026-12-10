import { describe, expect, it } from 'vitest'
import { acentoDeLaSemana, mundoDe, mundosDeLaSemana, mundosDeDias, numeroSemana, videosDeMarco } from '../../../supabase/functions/_shared/mundos-core.ts'

describe('mundos de la semana', () => {
  it('un solo acento de color por semana, alternado', () => {
    const a = mundosDeLaSemana('2026-12-14')
    const b = mundosDeLaSemana('2026-12-21')
    expect(a.acento).not.toBe(b.acento)
    for (const s of [a, b]) {
      const colores = Object.values(s.dias).filter((m) => m === 'eslegal' || m === 'archivo')
      expect(colores.length).toBe(1)
      expect(s.dias['2026-12-15'] ?? s.dias['2026-12-22']).toBe('martin')
    }
    expect(a.dias['2026-12-17']).toBe('marco')
  })
  it('nunca el mismo mundo dos días seguidos', () => {
    for (const lunes of ['2026-12-14', '2026-12-21', '2026-12-28']) {
      const d = Object.entries(mundosDeLaSemana(lunes, { marco: { n: 4, indice: 2 } }).dias).sort()
      for (let i = 1; i < d.length; i++) expect(d[i][1]).not.toBe(d[i - 1][1])
    }
  })
  it('el que rinde más se queda con dos de cada tres semanas', () => {
    const r = { eslegal: { n: 3, indice: 1.6 }, archivo: { n: 3, indice: 0.9 } }
    const ac = [0, 1, 2, 3, 4, 5].map((i) => acentoDeLaSemana(new Date(Date.UTC(2026, 11, 14 + 7 * i)).toISOString().slice(0, 10), r).acento)
    expect(ac.filter((x) => x === 'eslegal').length).toBe(4)
  })
  it('un mundo flojo se pausa', () => {
    const lunes = ['2026-12-14', '2026-12-21'].find((l) => numeroSemana(l) % 2 === 0)!
    expect(acentoDeLaSemana(lunes, { eslegal: { n: 3, indice: 0.3 } }).acento).toBe('archivo')
  })
  it('con su cara rindiendo, dos videos de Marco', () => {
    expect(videosDeMarco({ marco: { n: 2, indice: 1.5 } })).toBe(2)
    expect(videosDeMarco({})).toBe(1)
    for (const lunes of ['2026-12-14', '2026-12-21']) {
      const s = mundosDeLaSemana(lunes, { marco: { n: 2, indice: 1.5 } })
      expect(Object.values(s.dias).filter((m) => m === 'marco').length).toBe(2)
    }
  })
  it('reconoce el mundo de cada pieza', () => {
    expect(mundoDe({ instagram_formato: 'reel', reel_trabajo_id: 'x' })).toBe('marco')
    expect(mundoDe({ instagram_formato: 'reel', universo: 'escenario' })).toBe('martin')
    expect(mundoDe({ instagram_formato: 'reel', universo: 'stickman' })).toBe('eslegal')
    expect(mundoDe({ tipo: 'reel', sinContenido: true })).toBe('marco')
    expect(mundoDe({ instagram_formato: 'carrusel' })).toBe('carrusel')
  })
  it('cubre varias semanas', () => {
    expect(Object.keys(mundosDeDias(['2026-12-15', '2026-12-23'])).length).toBe(12)
  })
})
