import { describe, expect, it } from 'vitest'
import { bloqueReparto, contarPorServicio, cuposDelLote, servicioDe } from '../../../supabase/functions/_shared/servicios-core.ts'
import { servicioDe as servicioDeApp } from '@/components/contenidos/lote-semana'

describe('reparto por área', () => {
  it('clasifica igual que el mapa de la app', () => {
    for (const t of ['Te despidieron sin causa', 'A Martín le llegó la heladera rota', 'Reajuste de la jubilación', 'Cuota alimentaria', '¿Un perfil falso te difama?', 'Cómo trabajamos']) {
      expect(servicioDe({ titulo: t })).toBe(servicioDeApp({ titulo: t }))
    }
  })
  it('lleva el lote hacia lo que falta', () => {
    const hecho = contarPorServicio([
      { titulo: 'Despido sin causa' }, { titulo: 'Accidente de trabajo' }, { titulo: 'Heladera rota' },
      { titulo: 'Choque' }, { titulo: 'Denuncia penal' }, { titulo: 'Citación fiscal' },
    ])
    const c = cuposDelLote(hecho, 5)
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(5)
    expect(c.previsional).toBeGreaterThanOrEqual(2)
    expect(c.familia).toBeGreaterThanOrEqual(1)
    expect(c.penal).toBe(0)
    expect(bloqueReparto(hecho, c)).toContain('REPARTO POR ÁREA')
  })
  it('sin historia, reparte según los pesos', () => {
    const c = cuposDelLote({ laboral: 0, civil: 0, previsional: 0, familia: 0, penal: 0, estudio: 0 }, 10)
    expect(c).toEqual({ laboral: 3, civil: 3, previsional: 2, familia: 2, penal: 0, estudio: 0 })
  })
})
