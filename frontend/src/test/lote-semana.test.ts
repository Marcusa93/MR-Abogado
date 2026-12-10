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

describe('repartoPorServicio', () => {
  it('cuenta solo el feed publicado o programado dentro del rango', async () => {
    const { repartoPorServicio } = await import('@/components/contenidos/lote-semana')
    const base = { categoria: 'instagram', estado: 'publicado', publicar_el: '2026-12-05' }
    const r = repartoPorServicio([
      { ...base, titulo: 'Te despidieron sin causa' },
      { ...base, titulo: 'Jubilación: qué papeles', estado: 'aprobado' },
      { ...base, titulo: 'Despido', instagram_formato: 'historia' },
      { ...base, titulo: 'Despido', estado: 'borrador' },
      { ...base, titulo: 'Despido', publicar_el: '2026-10-01' },
    ], '2026-11-10', '2026-12-24')
    expect(r.laboral).toBe(1)
    expect(r.previsional).toBe(1)
  })
})

describe('repartoPorServicio con lo publicado a mano', () => {
  it('usa la fecha de publicación si no tiene día programado', async () => {
    const { repartoPorServicio } = await import('@/components/contenidos/lote-semana')
    const r = repartoPorServicio([{ categoria: 'instagram', estado: 'publicado', publicar_el: null, publicado_at: '2026-12-01T15:00:00Z', titulo: 'Divorcio' }], '2026-11-10', '2026-12-24')
    expect(r.familia).toBe(1)
  })
})

describe('nombresDePaginas', () => {
  it('portada, páginas de la IA, cierre y anuncio', async () => {
    const { nombresDePaginas } = await import('@/components/contenidos/guias')
    expect(nombresDePaginas([{ tipo: 'problema', titulo: 'El problema' }, { tipo: 'pasos', titulo: 'Cómo' }], 5))
      .toEqual(['Portada', '2. El problema', '3. Cómo', 'Cierre', 'Anuncio'])
  })
})

describe('cruceDeServicios', () => {
  it('cuenta consultas, las de redes y causas activas por servicio', async () => {
    const { cruceDeServicios, servicioDeArea } = await import('@/components/contenidos/lote-semana')
    expect(servicioDeArea('laboral_trabajador')).toBe('laboral')
    expect(servicioDeArea('otro')).toBeNull()
    const r = cruceDeServicios(
      [{ tipo_asunto: 'civil', areas_derecho: null, origen: 'instagram' }, { tipo_asunto: null, areas_derecho: ['familia'], origen: null }],
      [{ fuero: 'laboral', estado_interno: 'INICIADO' }, { fuero: 'laboral', estado_interno: 'FINALIZADO' }],
    )
    expect(r.civil).toEqual({ consultas: 1, deRedes: 1, causas: 0 })
    expect(r.familia.consultas).toBe(1)
    expect(r.laboral.causas).toBe(1)
  })
})
