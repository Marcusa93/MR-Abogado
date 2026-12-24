// Lo que la gente busca en Google (preguntas-gente.ts), para elegir temas de las propuestas.
import { describe, expect, it } from 'vitest'
import { bloquePreguntas, limpiarBusquedas, preguntasDeLaGente, SEMILLAS, semillasDeSemana } from '../../../supabase/functions/_shared/preguntas-gente.ts'

describe('preguntas de la gente', () => {
  it('rota las semillas por semana, dos por área', () => {
    const a = semillasDeSemana('2026-12-24')
    expect(a).toHaveLength(Object.keys(SEMILLAS).length * 2)
    expect(new Set(a.map((x) => x.semilla)).size).toBe(a.length)
    expect(semillasDeSemana('2026-12-31')).not.toEqual(a)
  })

  it('saca las de otros países, las repetidas y la propia semilla', () => {
    expect(limpiarBusquedas('trabajo en negro puedo', [
      'trabajo en negro puedo', 'si trabajo en negro puedo hacer juicio', 'si trabajo en negro puedo hacer juicio argentina',
      'si trabajo en negro puedo hacer juicio colombia', 'me despidieron y tengo crédito infonavit', 7, 'corta',
    ])).toEqual(['si trabajo en negro puedo hacer juicio'])
    expect(limpiarBusquedas('x', null)).toEqual([])
  })

  it('si Google falla no rompe el lote', async () => {
    const roto = (async () => { throw new Error('sin red') }) as unknown as typeof fetch
    expect(await preguntasDeLaGente('2026-12-24', roto)).toEqual([])
    expect(bloquePreguntas([])).toBe('')
  })

  it('arma el bloque y avisa que no es fuente de derecho', async () => {
    const ok = (async () => new Response(JSON.stringify(['q', ['cuota alimentaria si el padre trabaja en negro']]))) as unknown as typeof fetch
    const b = bloquePreguntas(await preguntasDeLaGente('2026-12-24', ok))
    expect(b).toContain('«cuota alimentaria si el padre trabaja en negro»')
    expect(b).toContain('NO son fuente de derecho')
  })
})
