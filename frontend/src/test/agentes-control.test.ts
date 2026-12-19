import { describe, expect, it } from 'vitest'
import {
  controlarTexto, fechasEn, leerVeredictos, mensajeCobro, montosEn, nombreDePersona, plazoDudoso,
} from '../../../supabase/functions/_shared/agentes-core.ts'

describe('controles de los agentes', () => {
  it('solo acepta nombres de persona', () => {
    expect(nombreDePersona('MARÍA leonor')).toBe('María')
    expect(nombreDePersona('303/26')).toBe('')
    expect(nombreDePersona('')).toBe('')
    expect(mensajeCobro('303/26', 25000, 0).startsWith('Hola, cómo estás')).toBe(true)
  })

  it('lee fechas y montos escritos de varias formas', () => {
    expect(fechasEn('el 5 de marzo de 2026 y el 07/04').map((f) => [f.d, f.m])).toEqual([[7, 4], [5, 3]])
    expect(montosEn('debe $ 2.345.000 y USD 300').map((m) => m.valor)).toEqual([2345000, 300])
  })

  it('detecta fechas, montos y teléfonos inventados', () => {
    const fuente = 'Últimos movimientos:\n· 2026-12-10 Pase a sentencia\nVencido 275000.00'
    expect(controlarTexto('Hola Ana, el 10/12 pasó a sentencia.', { fuente, nombre: 'Ana' })).toEqual([])
    expect(controlarTexto('Hola Ana, el 15/12 pasó a sentencia.', { fuente, nombre: 'Ana' })[0]).toMatch(/15\/12/)
    expect(controlarTexto('Quedan $ 275.000 pendientes.', { fuente })).toEqual([])
    expect(controlarTexto('Quedan $ 300.000 pendientes.', { fuente })[0]).toMatch(/300\.000/)
    expect(controlarTexto('Llamá al 381 555-1234.', { fuente })[0]).toMatch(/teléfono/)
    expect(controlarTexto('Escribinos al +54 9 381 300-7791.', { fuente })).toEqual([]) // el del estudio
  })

  it('detecta el nombre cambiado, personal, promesas y la parte confundida', () => {
    expect(controlarTexto('Hola Juan, cómo estás.', { fuente: '', nombre: 'Ana' })[0]).toMatch(/Juan/)
    expect(controlarTexto('Hola Juan, cómo estás.', { fuente: '', nombre: '' })[0]).toMatch(/sin nombre/)
    expect(controlarTexto('Hola, cómo estás.', { fuente: '', nombre: '' })).toEqual([])
    expect(controlarTexto('Lo ve Facundo Castillo.', { fuente: '', prohibidos: ['Facundo Castillo'] })).toHaveLength(1)
    expect(controlarTexto('Vamos a ganar el juicio.', { fuente: '' })).toEqual(['Promete un resultado.'])
    expect(controlarTexto('La demanda en tu contra sigue.', { fuente: '', parte: 'actora' })[0]).toMatch(/actora/)
  })

  it('no carga sola un plazo con fecha rara', () => {
    expect(plazoDudoso('2026-12-23', '2026-12-19')).toBeNull()
    expect(plazoDudoso('2026-12-26', '2026-12-19')).toMatch(/fin de semana/)
    expect(plazoDudoso('2026-12-18', '2026-12-19')).toMatch(/pasó/)
    expect(plazoDudoso('2027-08-01', '2026-12-19')).toMatch(/120/)
    expect(plazoDudoso('2026-12-24', '2026-12-19', new Set(['2026-12-24']))).toMatch(/inhábil/)
  })

  it('guarda la evidencia de las tareas cerradas', () => {
    const v = leerVeredictos('{"tareas":[{"id":"a","decision":"cerrar","motivo":"x","evidencia":"2026-12-10"},{"id":"b","decision":"cerrar","motivo":"y","evidencia":"ayer"}]}', ['a', 'b'])
    expect(v[0].evidencia).toBe('2026-12-10')
    expect(v[1].evidencia).toBeUndefined()
  })
})
