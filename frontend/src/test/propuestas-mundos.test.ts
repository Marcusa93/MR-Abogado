import { describe, expect, it } from 'vitest'
import { planLote, propuestasSystem, validarPropuestas } from '../../../supabase/functions/_shared/propuestas-core.ts'
import { mundosDeDias } from '../../../supabase/functions/_shared/mundos-core.ts'

const dias = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']

describe('propuestas con mundos', () => {
  it('el acento va con su mundo y el día de Marco no se propone', () => {
    const plan = planLote(dias, new Set(), new Set(), 'feed', mundosDeDias(dias))
    expect(plan.feed.map((x) => x.fecha)).not.toContain('2026-12-17')
    expect(plan.feed.filter((x) => x.mundo).length).toBe(1)
    expect(propuestasSystem(['reel', 'reel', 'carrusel', 'reel', 'reel'], 2, plan.feed.flatMap((x) => x.mundo ? [x.mundo] : []))).toMatch(/«(Archivo|¿Es legal si…\?)»/)
  })
  it('ubica la propuesta del mundo en su día', () => {
    const plan = planLote(dias, new Set(), new Set(), 'feed', mundosDeDias(dias))
    const m = plan.feed.find((x) => x.mundo)!
    const pasos = '1- ¿Es legal si te revisan la mochila en el súper?\n2- A Laura le pidieron abrir la mochila al salir.\n3- Duda si tiene que aceptar y qué pasa si no.\n4- Depende: el súper puede pedirlo pero no obligarla.\n5- Si te pasa, consultá a un abogado antes de firmar nada.\n6- En el estudio te orientamos en una consulta.'
    const crudo = JSON.stringify({ propuestas: [
      { formato: m.mundo, titulo: 'Revisión de mochila en el súper', tema: 'súper', material: pasos, fuente: 'Servicio del estudio', con_voz: true, publicar_hora: '19:00' },
      { formato: 'reel', titulo: 'Aguinaldo: cuándo se cobra', tema: 'aguinaldo', material: 'El aguinaldo se cobra en dos cuotas y conviene revisar el recibo.', fuente: 'Consultas: laboral', publicar_hora: '19:00' },
    ] })
    const v = validarPropuestas(crudo, '2026-12-12', plan)
    expect(v.ok).toBe(true)
    if (v.ok) {
      const p = v.propuestas.find((x) => x.mundo)!
      expect(p.publicar_el).toBe(m.fecha)
      expect(p.formato).toBe('reel')
      expect(p.con_voz).toBe(true)
    }
  })
})

describe('respaldo de los días de Marco', () => {
  it('con respaldo, de lunes a sábado no queda ningún día vacío', () => {
    const semana = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']
    const mundos = mundosDeDias(semana, { marco: { n: 9, indice: 3.35 } })
    expect(planLote(semana, new Set(), new Set(), 'feed', mundos, true).feed.map((x) => x.fecha)).toEqual(semana.slice(0, 6))
    expect(planLote(semana, new Set(), new Set(), 'feed', mundos).feed).toHaveLength(4)
  })
})
