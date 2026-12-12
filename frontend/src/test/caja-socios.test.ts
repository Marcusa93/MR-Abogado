import { describe, it, expect, vi } from 'vitest'

// use-caja importa el cliente de Supabase; para las cuentas puras no hace falta.
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }))

import { calcularCuentaSocios, gastoFijoVigente, type Socio, type MovimientoSocio, type CambioMoneda } from '@/hooks/use-caja'

const socios: Socio[] = [
  { socio_id: 'marco', porcentaje: 50, activo: true, nombre: 'Marco' },
  { socio_id: 'facundo', porcentaje: 50, activo: true, nombre: 'Facundo' },
  { socio_id: 'viejo', porcentaje: 0, activo: false, nombre: 'Ex socio' },
]

function mov(socio_id: string, tipo: 'retiro' | 'aporte', monto: number, fecha = '2026-11-10', moneda: 'ARS' | 'USD' = 'ARS'): MovimientoSocio {
  return {
    id: `${socio_id}-${tipo}-${monto}-${fecha}`, socio_id, tipo, fecha, monto, moneda, descripcion: null,
    gasto_id: null, ingreso_id: null, gasto_origen_id: null, cargado_por: 'x', created_at: fecha,
  } as MovimientoSocio
}

function cambio(sentido: 'usd_a_ars' | 'ars_a_usd', usd: number, ars: number, fecha = '2026-11-15'): CambioMoneda {
  return { id: `c-${fecha}`, fecha, sentido, monto_usd: usd, monto_ars: ars, descripcion: null, ingreso_origen_id: null, gasto_origen_id: null, cargado_por: 'x', created_at: fecha } as CambioMoneda
}

describe('calcularCuentaSocios', () => {
  const ingresos = [
    { fecha: '2026-11-01', monto: 1_000_000, moneda: 'ARS' as const },
    { fecha: '2026-11-20', monto: '500000', moneda: 'ARS' as const }, // a veces llega como texto
    { fecha: '2026-11-05', monto: 300, moneda: 'USD' as const },
  ]
  const gastos = [{ fecha: '2026-11-03', monto: 400_000, moneda: 'ARS' as const }]

  it('reparte el resultado según el porcentaje y descuenta los retiros de cada socio', () => {
    const c = calcularCuentaSocios(socios, ingresos, gastos, [mov('marco', 'retiro', 200_000)], [])
    expect(c.resultado).toEqual({ ARS: 1_100_000, USD: 300 })
    expect(c.porSocio).toHaveLength(2) // el inactivo no cuenta
    const marco = c.porSocio.find((p) => p.socio.socio_id === 'marco')!
    const facundo = c.porSocio.find((p) => p.socio.socio_id === 'facundo')!
    expect(marco.ARS).toEqual({ parte: 550_000, retiros: 200_000, aportes: 0, saldo: 350_000 })
    expect(facundo.ARS.saldo).toBe(550_000)
    expect(marco.USD.parte).toBe(150)
  })

  it('los retiros no son gastos: no cambian el resultado, sí lo que queda en caja', () => {
    const sin = calcularCuentaSocios(socios, ingresos, gastos, [], [])
    const con = calcularCuentaSocios(socios, ingresos, gastos, [mov('marco', 'retiro', 300_000), mov('facundo', 'aporte', 50_000)], [])
    expect(con.resultado).toEqual(sin.resultado)
    expect(con.gastos).toEqual(sin.gastos)
    expect(con.enCaja.ARS).toBe(sin.enCaja.ARS - 300_000 + 50_000)
  })

  it('vender dólares mueve las monedas sin ser ingreso ni gasto', () => {
    const c = calcularCuentaSocios(socios, ingresos, gastos, [], [cambio('usd_a_ars', 100, 120_000)])
    expect(c.ingresos).toEqual({ ARS: 1_500_000, USD: 300 })
    expect(c.cambios).toEqual({ ARS: 120_000, USD: -100 })
    expect(c.resultado).toEqual({ ARS: 1_220_000, USD: 200 })
  })

  it('comprar dólares hace lo inverso', () => {
    const c = calcularCuentaSocios(socios, [], [], [], [cambio('ars_a_usd', 50, 60_000)])
    expect(c.cambios).toEqual({ ARS: -60_000, USD: 50 })
  })

  it('respeta el período: desde incluido, hasta excluido', () => {
    const c = calcularCuentaSocios(socios, ingresos, gastos, [mov('marco', 'retiro', 10, '2026-12-01')], [], '2026-11-03', '2026-11-20')
    expect(c.ingresos.ARS).toBe(0) // el del 1 queda antes y el del 20 es el límite excluido
    expect(c.gastos.ARS).toBe(400_000)
    expect(c.retiros.ARS).toBe(0)
  })
})

describe('gastoFijoVigente', () => {
  const g = { activo: true, fecha_inicio: '2026-03-15', fecha_fin: '2026-11-30' }
  it('cuenta desde el mes en que empieza', () => {
    expect(gastoFijoVigente(g, 2026, 2)).toBe(false)
    expect(gastoFijoVigente(g, 2026, 3)).toBe(true)
  })
  it('cuenta hasta el mes en que termina, inclusive', () => {
    expect(gastoFijoVigente(g, 2026, 11)).toBe(true)
    expect(gastoFijoVigente(g, 2026, 12)).toBe(false)
  })
  it('sin fecha de fin sigue vigente; inactivo no cuenta', () => {
    expect(gastoFijoVigente({ ...g, fecha_fin: null }, 2027, 1)).toBe(true)
    expect(gastoFijoVigente({ ...g, activo: false }, 2026, 5)).toBe(false)
  })
  it('diciembre cierra contra enero del año siguiente', () => {
    expect(gastoFijoVigente({ activo: true, fecha_inicio: '2026-12-31', fecha_fin: null }, 2026, 12)).toBe(true)
  })
})
