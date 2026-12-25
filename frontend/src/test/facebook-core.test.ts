import { describe, expect, it } from 'vitest'
import { diasFacebook, leerFacebook, mensajeFacebook, planDelDia, problemasFacebook, SEMANA_FB } from '../../../supabase/functions/_shared/facebook-core.ts'

const cuerpo = 'Si te despidieron y te pasan un papel para firmar, no tenés que firmarlo en el momento.\n\nPodés pedir una copia, llevártela y leerla con calma. Lo que firmás después puede usarse para decir que estuviste de acuerdo.\n\nGuardá también los mensajes y los recibos de sueldo. La primera consulta virtual es sin cargo, por mensaje o en marcorossi.com.ar.'
const post = (c = cuerpo) => ({ titulo: 't', cuerpo: c, placa: { eyebrow: 'Laboral', titulo: 'No firmes apurado', cuerpo: 'x' } })

describe('Facebook diario', () => {
  it('cubre los siete días, sin huecos entre una semana y la otra', () => {
    expect(Object.keys(SEMANA_FB)).toHaveLength(7)
    expect(diasFacebook('2026-12-24')).toEqual(['2026-12-25', '2026-12-26', '2026-12-27'])
    expect(diasFacebook('2026-12-26')).toHaveLength(8)
    expect(diasFacebook('2026-12-26').slice(-1)[0]).toBe('2027-01-03')
    expect(diasFacebook('2026-12-27').slice(-1)[0]).toBe('2027-01-03')
  })
  it('las áreas alternan de una semana a la otra', () => {
    expect(planDelDia('2026-12-28')).toMatchObject({ tipo: 'pregunta', area: 'laboral' })
    expect(planDelDia('2026-12-31').area).not.toBe(planDelDia('2027-01-07').area)
  })
  it('en las fiestas no habla de despidos ni divorcios', () => {
    expect(planDelDia('2026-12-25')).toMatchObject({ area: 'civil', nota: expect.stringContaining('Navidad') })
    expect(planDelDia('2026-12-26').nota).toBeUndefined()
  })
  it('nunca repite el área dos días seguidos', () => {
    let dia = new Date('2027-01-04T12:00:00Z')
    let antes = ''
    for (let i = 0; i < 40; i++) {
      const { area } = planDelDia(dia.toISOString().slice(0, 10))
      expect(area).not.toBe(antes)
      antes = area
      dia = new Date(dia.getTime() + 86_400_000)
    }
  })
  it('lee y limpia la respuesta', () => {
    const p = leerFacebook(`algo {"titulo":"T","cuerpo":"¿Sabías esto? **Sí**.","placa":{"eyebrow":"A","titulo":"B","cuerpo":"C"}} fin`)
    expect(p?.cuerpo).toBe('Sabías esto? Sí.')
    expect(leerFacebook('nada')).toBeNull()
    expect(leerFacebook('{"cuerpo":"x"}')).toBeNull()
  })
  it('acepta un texto correcto y frena lo que no va', () => {
    expect(problemasFacebook(post(), 'pregunta')).toEqual([])
    expect(problemasFacebook(post(`${cuerpo} Etiquetá a un amigo.`), 'pregunta')).toHaveLength(1)
    expect(problemasFacebook(post(`${cuerpo} Vas a cobrar todo.`), 'pregunta')).toHaveLength(1)
    expect(problemasFacebook(post(), 'charla')).toContain('falta la pregunta para conversar')
    expect(problemasFacebook(post('Muy corto.'), 'pregunta')).toHaveLength(1)
  })
  it('no ofrece el servicio en las que invitan a pasar el texto', () => {
    const base = { tipo: 'lista' as const, area: 'x', material: 'm', recientes: [] }
    expect(mensajeFacebook({ ...base, compartir: true })).not.toContain('sin cargo')
    expect(mensajeFacebook({ ...base, compartir: false })).toContain('sin cargo')
  })
})
