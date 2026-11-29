import { describe, expect, it } from 'vitest'
import { calcularVencimiento, isHabilDay } from '@/lib/utils/judicial-calendar'

const d = (iso: string) => new Date(iso + 'T12:00:00Z')

describe('calendario judicial con días de la base', () => {
  const inhabiles = { fechas: new Set(['2026-11-02', '2026-11-09', '2026-11-23']), anios: new Set([2026]) }

  it('descuenta los días cargados (inhábil judicial y feriado por decreto)', () => {
    expect(isHabilDay(d('2026-11-02'), [], inhabiles)).toBe(false)
    expect(isHabilDay(d('2026-11-09'), [], inhabiles)).toBe(false)
  })

  it('para los años cubiertos no usa la lista fija (20/11 trasladado al 23/11 es hábil)', () => {
    expect(isHabilDay(d('2026-11-20'), [], inhabiles)).toBe(true)
    expect(isHabilDay(d('2026-11-20'), [])).toBe(false) // lista fija: lo contaba como feriado
  })

  it('el vencimiento salta los inhábiles cargados', () => {
    // Firma vie 30/10 → notificación mar 3/11 (lun 2/11 inhábil) → día 1 mié 4/11; 5 hábiles: 4,5,6,10,11
    expect(calcularVencimiento('2026-10-30', 5, true, [], inhabiles)?.vencimiento).toBe('2026-11-11')
  })
})

describe('plazo desde la notificación (depósito en el casillero)', () => {
  const inhabiles = { fechas: new Set(['2026-11-02', '2026-11-09', '2026-11-23']), anios: new Set([2026]) }

  it('el primer día es el hábil subsiguiente al depósito', () => {
    // Depósito vie 27/11 → día 1 lun 30/11; 5 hábiles: 30/11, 1, 2, 3, 4/12
    const r = calcularVencimiento('2026-11-27', 5, true, [], inhabiles, 'notificacion')
    expect(r?.primerDia).toBe('2026-11-30')
    expect(r?.vencimiento).toBe('2026-12-04')
  })

  it('desde la firma empieza un hábil después (para cuando no se conoce el depósito)', () => {
    expect(calcularVencimiento('2026-11-27', 5, true, [], inhabiles)?.vencimiento).toBe('2026-12-07')
  })

  it('salta un inhábil inmediato al depósito', () => {
    // Depósito vie 30/10 → lun 2/11 inhábil → día 1 mar 3/11; 3 hábiles: 3, 4, 5/11
    expect(calcularVencimiento('2026-10-30', 3, true, [], inhabiles, 'notificacion')?.vencimiento).toBe('2026-11-05')
  })

  it('depósito en día inhábil: notificado el primer hábil y el plazo empieza el siguiente (art. 199)', () => {
    // Depósito sáb 28/11 → notificado lun 30/11 → día 1 mar 1/12; 3 hábiles: 1, 2, 3/12
    const r = calcularVencimiento('2026-11-28', 3, true, [], inhabiles, 'notificacion')
    expect(r?.notificacion).toBe('2026-11-30')
    expect(r?.vencimiento).toBe('2026-12-03')
  })
})
