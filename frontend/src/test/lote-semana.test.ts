import { describe, expect, it } from 'vitest'
import { diasDeLaSemana, servicioDe } from '@/components/contenidos/lote-semana'

describe('servicioDe', () => {
  it('lee la fuente primero', () => {
    expect(servicioDe({ fuente: 'Consultas: previsional', titulo: 'Martín y el trámite de su papá' })).toBe('previsional')
    expect(servicioDe({ fuente: 'Consultas: civil', titulo: 'Martín y la herencia de su abuela' })).toBe('civil')
  })
  it('sin fuente, el título', () => {
    expect(servicioDe({ titulo: 'Te despidieron sin causa: ¿qué te corresponde?' })).toBe('laboral')
    expect(servicioDe({ titulo: 'Martín y la cuota alimentaria de su hermana' })).toBe('familia')
    expect(servicioDe({ titulo: 'Martín y la citación de la fiscalía' })).toBe('penal')
    expect(servicioDe({ titulo: 'Cómo consultarnos esta semana' })).toBe('estudio')
  })
})

describe('diasDeLaSemana', () => {
  it('siete días desde mañana', () => {
    expect(diasDeLaSemana([], '2026-12-10')).toEqual(['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'])
  })
  it('se estira hasta la última propuesta, con tope de 14', () => {
    expect(diasDeLaSemana(['2026-12-19'], '2026-12-10').pop()).toBe('2026-12-19')
    expect(diasDeLaSemana(['2027-01-30'], '2026-12-10')).toHaveLength(14)
  })
})
