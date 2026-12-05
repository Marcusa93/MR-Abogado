import { describe, expect, it } from 'vitest'
import {
  ESCENA3D_SYSTEM, pedidoMovimiento, pedidoVestir, validarEscena3d, validarEscenas3d,
} from '../../../supabase/functions/_shared/escenas3d-core'

const base = {
  lugar: 'tribunal', ancho: 10, largo: 14, alto: 4.5, luz: 'interior',
  objetos: [{ tipo: 'estrado', x: 0, y: 5.5 }, { tipo: 'banco', x: -2, y: -1 }],
  camara: { desde: [0, -6, 1.6], hacia: [0, 6, 1.4], hasta: [0, -1, 1.6], hacia_final: [0, 6, 1.5], lente: 28 },
  movimiento: 'dolly_in', aspecto: 'walnut benches',
}

describe('validarEscena3d', () => {
  it('acepta una escena bien escrita', () => {
    const e = validarEscena3d(base)!
    expect(e.lugar).toBe('tribunal')
    expect(e.objetos).toHaveLength(2)
    expect(e.camara.hasta).toEqual([0, -1, 1.6])
  })

  it('descarta lugares y objetos desconocidos (nada de código)', () => {
    expect(validarEscena3d({ ...base, lugar: 'import os' })).toBeNull()
    const e = validarEscena3d({ ...base, objetos: [...base.objetos, { tipo: '__import__', x: 0, y: 0 }, { tipo: 'grua', x: 0, y: 0 }] })!
    expect(e.objetos.map((o) => o.tipo)).toEqual(['estrado', 'banco'])
  })

  it('acota posiciones y cámara al tamaño del lugar', () => {
    const e = validarEscena3d({ ...base, objetos: [{ tipo: 'mesa', x: 99, y: -99 }], camara: { ...base.camara, desde: [0, -50, 30] } })!
    expect(e.objetos[0].x).toBeLessThanOrEqual(4.7)
    expect(e.objetos[0].y).toBeGreaterThanOrEqual(-6.7)
    expect(e.camara.desde[1]).toBeGreaterThanOrEqual(-6.7)
    expect(e.camara.desde[2]).toBeLessThanOrEqual(4.2)
  })

  it('en paredes laterales x es la profundidad', () => {
    const e = validarEscena3d({ ...base, objetos: [{ tipo: 'ventana', pared: 'oeste', x: 6, y: 0 }] })!
    expect(e.objetos[0].pared).toBe('oeste')
    expect(e.objetos[0].x).toBe(6)
  })

  it('si la cámara no se mueve, le da un acercamiento', () => {
    const quieta = { ...base.camara, hasta: base.camara.desde, hacia_final: base.camara.hacia }
    const e = validarEscena3d({ ...base, camara: quieta })!
    expect(Math.abs(e.camara.hasta[1] - e.camara.desde[1])).toBeGreaterThan(1)
  })

  it('sin objetos no sirve', () => {
    expect(validarEscena3d({ ...base, objetos: [] })).toBeNull()
  })
})

describe('validarEscenas3d', () => {
  it('una por escena, en orden, y null donde no sirve', () => {
    const r = validarEscenas3d(JSON.stringify({ escenas: [base, { lugar: 'x' }] }), 3)!
    expect(r).toHaveLength(3)
    expect(r[0]?.lugar).toBe('tribunal')
    expect(r[1]).toBeNull()
    expect(r[2]).toBeNull()
  })
  it('JSON roto: null', () => {
    expect(validarEscenas3d('no', 2)).toBeNull()
  })
})

describe('pedidos', () => {
  it('vestir pide no mover nada y el final se ata al primero', () => {
    const e = validarEscena3d(base)!
    expect(pedidoVestir(e, 'cinematic')).toMatch(/same camera angle/)
    expect(pedidoVestir(e, 'cinematic', true)).toMatch(/second image/)
    expect(pedidoMovimiento(e, 'Un juicio')).toMatch(/dolly-in/)
    expect(ESCENA3D_SYSTEM).toMatch(/SOLO JSON/)
  })
})
