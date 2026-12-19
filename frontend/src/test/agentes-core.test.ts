import { describe, expect, it } from 'vitest'
import {
  consultaParaSeguir, diasEntre, leerJson, leerVeredictos, mensajeCobro, sumarHabiles, telefonoWhatsApp,
} from '../../../supabase/functions/_shared/agentes-core.ts'

describe('agentes-core', () => {
  it('suma días hábiles salteando fin de semana y feriados', () => {
    expect(sumarHabiles('2026-12-18', 1)).toBe('2026-12-21') // viernes → lunes
    expect(sumarHabiles('2026-12-18', 3, new Set(['2026-12-22']))).toBe('2026-12-24')
    expect(diasEntre('2026-12-01', '2026-12-19')).toBe(18)
  })

  it('lee JSON aunque venga con bloque de código', () => {
    expect(leerJson<{ a: number }>('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(leerJson('nada')).toBeNull()
  })

  it('filtra veredictos inválidos y acota los días', () => {
    const v = leerVeredictos('{"tareas":[{"id":"a","decision":"cerrar","motivo":"hecho"},{"id":"b","decision":"reprogramar","dias":90},{"id":"x","decision":"cerrar"},{"id":"a2","decision":"borrar"}]}', ['a', 'b', 'a2'])
    expect(v).toEqual([
      { id: 'a', decision: 'cerrar', motivo: 'hecho' },
      { id: 'b', decision: 'reprogramar', motivo: '', dias: 30 },
    ])
  })

  it('normaliza teléfonos argentinos para WhatsApp', () => {
    expect(telefonoWhatsApp('381 15 5123456')).toBe('5493815123456')
    expect(telefonoWhatsApp('+54 9 381 512-3456')).toBe('5493815123456')
    expect(telefonoWhatsApp('0381-155123456')).toBe('5493815123456')
    expect(telefonoWhatsApp('123')).toBeNull()
  })

  it('arma el recordatorio de cobro con nombre de pila', () => {
    const m = mensajeCobro('Juan Pérez', 150000, 0)
    expect(m).toMatch(/^Hola Juan,/)
    expect(m).toContain('150.000')
    expect(m).not.toContain('USD')
  })

  it('elige las consultas para seguir', () => {
    const base = { estado: 'presupuestada', seguimiento_el: null, estado_changed_at: '2026-12-10T10:00:00Z', recordatorio_enviado_at: null, telefono: '3815123456' }
    expect(consultaParaSeguir(base, '2026-12-19')).toBe(true)
    expect(consultaParaSeguir({ ...base, estado_changed_at: '2026-12-17T10:00:00Z' }, '2026-12-19')).toBe(false)
    expect(consultaParaSeguir({ ...base, recordatorio_enviado_at: '2026-12-15T10:00:00Z' }, '2026-12-19')).toBe(false)
    expect(consultaParaSeguir({ ...base, estado: 'pendiente', seguimiento_el: '2026-12-19' }, '2026-12-19')).toBe(true)
    expect(consultaParaSeguir({ ...base, telefono: null }, '2026-12-19')).toBe(false)
  })
})
