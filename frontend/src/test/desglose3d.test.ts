import { describe, expect, it } from 'vitest'
import { huellaPiezas, leerDesglose, textoDesglose, validarPiezas } from '../../../supabase/functions/_shared/desglose3d'
import { COLORES_3D, OBJETOS_3D, validarEscenario3d } from '../../../supabase/functions/_shared/escenas3d-core'

import { DESGLOSE_HELADERA, LOC_HELADERA, MOTO } from './fixtures/historia-heladera'

describe('desglose', () => {
  it('lee objetos, cajas, piezas y acciones de la lista cerrada', () => {
    const d = leerDesglose(DESGLOSE_HELADERA, 4, OBJETOS_3D, COLORES_3D)!
    expect(d).toHaveLength(4)
    expect(d[0].objetos[0]).toMatchObject({ tipo: 'heladera', en_caja: true })
    expect(d[3].objetos[0].piezas).toHaveLength(3)
    expect(d[3].acciones[0]).toMatchObject({ quien: 'chofer', accion: 'chocar', objeto: 'auto', a: 'moto' })
    expect(textoDesglose(d)).toContain('EN SU CAJA')
  })
  it('descarta acciones inventadas y piezas fuera de escala', () => {
    const d = leerDesglose(JSON.stringify({ escenas: [{ acciones: [{ quien: 'x', accion: 'volar' }], objetos: [{ tipo: 'libre', nombre: 'cosa', piezas: [{ an: 90, color: 'fucsia' }] }] }] }), 1, OBJETOS_3D, COLORES_3D)!
    expect(d[0].acciones).toEqual([])
    expect(d[0].objetos[0].piezas![0]).toMatchObject({ an: 3, color: 'gris' })
    expect(validarPiezas('no', COLORES_3D)).toEqual([])
    expect(huellaPiezas(validarPiezas(MOTO, COLORES_3D))[1]).toBeCloseTo(1.8, 1)
  })
})

describe('la historia se ve', () => {
  const d = leerDesglose(DESGLOSE_HELADERA, 4, OBJETOS_3D, COLORES_3D)!
  const crudo = { partes: [
    { lugar: 'sala', objetos: [{ tipo: 'mesa', x: 0.5, y: 1 }, { id: 'martin', tipo: 'persona', x: 0, y: 0 }],
      tomas: [{ camara: { plano: 'general', sujeto: 'martin' } }, { camara: { plano: 'medio', sujeto: 'martin' } }, { camara: { plano: 'medio', sujeto: 'martin' } }] },
    { lugar: 'calle', objetos: [{ tipo: 'calle', x: 0, y: 0, rot: 90 }, { id: 'martin', tipo: 'persona', x: 3, y: 2 }, { id: 'auto', tipo: 'auto', x: -8, y: 0, rot: 90 }],
      tomas: [{ camara: { plano: 'general', sujeto: 'auto' } }] },
  ] }
  const m = validarEscenario3d(crudo, LOC_HELADERA, [], d)!
  const [casa, calle] = m.partes!
  it('la heladera llega en su caja a medida y Martín entra por la puerta con ella', () => {
    const caja = casa.objetos.find((o) => o.contiene === 'heladera')!
    expect(caja.medidas![2]).toBeGreaterThan(1.8)
    expect(casa.objetos.some((o) => o.tipo === 'puerta')).toBe(true)
    const t1 = casa.tomas[0].acciones
    expect(t1.some((a) => a.accion === 'mover' && a.id === 'martin')).toBe(true)
    expect(t1.some((a) => a.accion === 'llevar' && a.objeto === caja.id)).toBe(true)
  })
  it('la desembala, y la heladera rota echa humo mientras Martín niega', () => {
    expect(casa.tomas[1].acciones.some((a) => a.accion === 'desembalar' && a.objeto === 'heladera')).toBe(true)
    expect(casa.tomas[2].acciones.some((a) => a.accion === 'romper' && a.id === 'heladera')).toBe(true)
    expect(casa.tomas[2].acciones.some((a) => a.accion === 'negar' && a.a === 'heladera')).toBe(true)
  })
  it('la moto se fabrica con piezas y el auto la choca', () => {
    const moto = calle.objetos.find((o) => o.tipo === 'libre')!
    expect(moto.piezas).toHaveLength(3)
    const choque = calle.tomas[0].acciones.find((a) => a.accion === 'chocar')!
    expect(choque).toMatchObject({ id: 'auto', a: moto.id })
  })
})
