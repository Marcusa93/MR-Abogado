import { describe, it, expect } from 'vitest'
import { estadoVital, preguntasSugeridas } from '@/lib/expediente-lm/estado-vital'

const hoy = new Date('2026-11-29T12:00:00Z')
const base = {
  estadoInterno: 'INICIADO', fechaCierre: null, tieneSae: true,
  ultimaSync: '2026-11-29T10:00:00Z', ultimaActuacion: '2026-11-20',
  tareas: [], audiencias: [], hoy,
}

describe('estadoVital', () => {
  it('concluido por estado o por fecha de cierre', () => {
    expect(estadoVital({ ...base, estadoInterno: 'FINALIZADO' }).estado).toBe('concluido')
    expect(estadoVital({ ...base, fechaCierre: '2026-05-02' })).toMatchObject({ estado: 'concluido', detalle: 'desde el 02/05/2026' })
  })

  it('en pausa', () => {
    expect(estadoVital({ ...base, estadoInterno: 'PAUSADO' }).estado).toBe('pausado')
  })

  it('con pendientes si hay tareas vencidas o de esta semana, o audiencias cercanas', () => {
    const vencida = estadoVital({ ...base, tareas: [{ estado: 'PENDIENTE', fecha_vencimiento: '2026-11-20' }] })
    expect(vencida.estado).toBe('con_pendientes')
    expect(vencida.detalle).toContain('1 tarea vencida')
    expect(estadoVital({ ...base, tareas: [{ estado: 'PENDIENTE', fecha_vencimiento: '2026-12-03' }] }).estado).toBe('con_pendientes')
    expect(estadoVital({ ...base, audiencias: [{ estado: 'PENDIENTE', fecha: '2026-12-10' }] }).estado).toBe('con_pendientes')
  })

  it('ignora tareas completadas, lejanas y audiencias canceladas', () => {
    expect(estadoVital({
      ...base,
      tareas: [{ estado: 'COMPLETADA', fecha_vencimiento: '2026-11-20' }, { estado: 'PENDIENTE', fecha_vencimiento: '2027-02-01' }],
      audiencias: [{ estado: 'CANCELADA', fecha: '2026-12-01' }],
    }).estado).toBe('en_tramite')
  })

  it('sin movimiento solo con datos frescos', () => {
    expect(estadoVital({ ...base, ultimaActuacion: '2026-08-01' }).estado).toBe('sin_movimiento')
    const viejo = estadoVital({ ...base, ultimaActuacion: '2026-08-01', ultimaSync: '2026-11-10T10:00:00Z' })
    expect(viejo.estado).toBe('en_tramite')
    expect(viejo.datosViejos).toBe(true)
  })

  it('sin SAE nunca marca datos viejos ni falta de movimiento', () => {
    const r = estadoVital({ ...base, tieneSae: false, ultimaSync: null, ultimaActuacion: '2025-01-01' })
    expect(r).toMatchObject({ estado: 'en_tramite', datosViejos: false })
  })
})

describe('preguntasSugeridas', () => {
  it('a lo sumo cuatro, adaptadas al estado', () => {
    expect(preguntasSugeridas('concluido', { notifSinLeer: 0, tareasAbiertas: 0, tienePrueba: false })[0]).toBe('¿Cómo terminó el proceso?')
    const activas = preguntasSugeridas('sin_movimiento', { notifSinLeer: 2, tareasAbiertas: 3, tienePrueba: true })
    expect(activas.length).toBe(4)
    expect(activas).toContain('¿Qué dice la última notificación?')
  })
})
