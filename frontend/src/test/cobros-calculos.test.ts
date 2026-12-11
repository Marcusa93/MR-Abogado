import { describe, expect, it } from 'vitest'
import { antiguedadMora, calcularKpis, leerFecha, leerMonto, leerPlanilla, recuperoMensual, type DeudorSaldo } from '@/lib/cobros/calculos'

const deudor = (p: Partial<DeudorSaldo>): DeudorSaldo => ({
  id: Math.random().toString(), cartera_id: 'c', nombre: 'X', capital: 100, fecha_mora: '2026-01-01', estado: 'en_gestion',
  proxima_gestion: null, promesa_fecha: null, promesa_monto: null, interes: 10, pagado: 0, saldo: 110, ultimo_pago: null,
  gestiones: 0, ultima_gestion: null, dias_mora: 40, ...p,
})

describe('cobros', () => {
  it('lee montos argentinos', () => {
    expect(leerMonto('$ 120.000,50')).toBe(120000.5)
    expect(leerMonto('120.000')).toBe(120000)
    expect(leerMonto('85000')).toBe(85000)
    expect(leerMonto('1,234,567')).toBe(1234567)
    expect(leerMonto('')).toBeNull()
  })

  it('lee fechas', () => {
    expect(leerFecha('15/03/2026')).toBe('2026-03-15')
    expect(leerFecha('5-3-26')).toBe('2026-03-05')
    expect(leerFecha('2026-03-15')).toBe('2026-03-15')
  })

  it('lee una planilla con encabezado', () => {
    const { filas, errores } = leerPlanilla('Nombre\tDNI\tMonto\tFecha\tAlumno\nPérez Juan\t30111222\t$ 85.000\t01/03/2026\tSofía 3° A\nSin monto\t1\t\t\t')
    expect(filas).toHaveLength(1)
    expect(filas[0]).toMatchObject({ nombre: 'Pérez Juan', documento: '30111222', capital: 85000, fecha_mora: '2026-03-01', referencia: 'Sofía 3° A' })
    expect(errores).toHaveLength(1)
  })

  it('calcula el tablero', () => {
    const k = calcularKpis([
      deudor({ pagado: 50, saldo: 60, proxima_gestion: '2026-12-01' }),
      deudor({ estado: 'pagado', pagado: 110, saldo: 0 }),
      deudor({ estado: 'incobrable', saldo: 110 }),
      deudor({ estado: 'promesa', promesa_fecha: '2026-12-20', promesa_monto: 40, proxima_gestion: '2026-12-10' }),
    ], '2026-12-10')
    expect(k.recuperado).toBe(160)
    expect(k.activos).toBe(2)
    expect(k.paraHoy).toBe(2)
    expect(k.vencidas).toBe(1)
    expect(k.incobrables.cantidad).toBe(1)
    expect(k.promesas.monto).toBe(40)
    expect(Math.round(k.pctRecupero * 100)).toBe(36)
  })

  it('agrupa lo cobrado por mes', () => {
    const filas = recuperoMensual([{ deudor_id: 'a', fecha: '2026-11-03', monto: 10 }, { deudor_id: 'a', fecha: '2026-12-01', monto: 5 }, { deudor_id: 'a', fecha: '2025-01-01', monto: 1 }], 3, '2026-12-10')
    expect(filas.map((f) => f.cobrado)).toEqual([0, 10, 5])
    expect(filas[filas.length - 1]?.acumulado).toBe(16)
  })

  it('reparte la mora por antigüedad', () => {
    const filas = antiguedadMora([deudor({ dias_mora: 10 }), deudor({ dias_mora: 400 }), deudor({ estado: 'pagado', dias_mora: 10 })])
    expect(filas[0]?.cantidad).toBe(1)
    expect(filas[filas.length - 1]?.cantidad).toBe(1)
  })
})
