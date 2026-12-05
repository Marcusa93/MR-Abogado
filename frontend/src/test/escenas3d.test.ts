import { describe, expect, it } from 'vitest'
import {
  ESCENARIO_SYSTEM, camaraDePlano, etiquetaFiel, leerMundo3d, textoSeguro, validarMundo3d,
} from '../../../supabase/functions/_shared/escenas3d-core'

const locuciones = ['Te despidieron sin causa después de 5 años.', 'La ley te da una indemnización.']
const base = {
  lugar: 'calle', ancho: 40, largo: 60, cielo: 'celeste',
  objetos: [
    { tipo: 'calle', x: 0, y: 0, rot: 90 },
    { id: 'tribunales', tipo: 'edificio', x: 0, y: 9, pisos: 5, frente: 12, texto: 'Tribunales' },
    { id: 'martin', tipo: 'persona', x: -1.5, y: 4.6, color: 'azul' },
    { id: 'balanza', tipo: 'balanza', x: -4, y: 4.5 },
  ],
  tomas: [
    {
      camara: { desde: [0, -12, 3], hacia: [0, 8, 5], hasta: [0, -4, 2], hacia_final: [0, 6, 3], lente: 28 },
      acciones: [{ id: 'balanza', accion: 'inclinar', valor: 15, en: 1, dura: 1.2 }],
      etiquetas: [{ texto: '5 años', id: 'martin', en: 0.5 }],
    },
    { camara: { desde: [-6, 0, 1.7], hacia: [-2, 5, 1.4] }, etiquetas: [{ texto: 'US$ 4.000', id: 'martin' }] },
  ],
}

describe('validarMundo3d', () => {
  it('acepta un mundo bien escrito, con una toma por escena', () => {
    const m = validarMundo3d(base, locuciones)!
    expect(m.lugar).toBe('calle')
    expect(m.objetos).toHaveLength(4)
    expect(m.tomas).toHaveLength(2)
    expect(m.tomas[0].acciones[0].accion).toBe('inclinar')
  })

  it('descarta lo que no está en las listas (nada de código) y lo que no va en el lugar', () => {
    expect(validarMundo3d({ ...base, lugar: 'import os' }, locuciones)).toBeNull()
    const m = validarMundo3d({ ...base, objetos: [...base.objetos, { tipo: '__import__' }, { tipo: 'estrado' }, { tipo: 'persona', color: 'chartreuse' }] }, locuciones)!
    expect(m.objetos.map((o) => o.tipo)).toEqual(['calle', 'edificio', 'persona', 'balanza', 'persona'])
    expect(m.objetos[4].color).toBeUndefined()
  })

  it('las etiquetas no inventan cifras', () => {
    const m = validarMundo3d(base, locuciones)!
    expect(m.tomas[0].etiquetas.map((e) => e.texto)).toEqual(['5 años'])
    expect(m.tomas[1].etiquetas).toHaveLength(0) // US$ 4.000 no lo dice la voz
    expect(etiquetaFiel('1.500', 'cobrás 1500 pesos')).toBe(true)
  })

  it('acciones solo sobre objetos con id', () => {
    const tomas = [{ ...base.tomas[0], acciones: [{ id: 'nadie', accion: 'partir' }, { id: 'tribunales', accion: 'volar' }] }, base.tomas[1]]
    expect(validarMundo3d({ ...base, tomas }, locuciones)!.tomas[0].acciones).toHaveLength(0)
  })

  it('acota posiciones y cámara; si la cámara no se mueve, le da un acercamiento', () => {
    const adentro = {
      lugar: 'tribunal', objetos: [{ tipo: 'mesa', x: 99, y: -99 }, { tipo: 'ventana', pared: 'oeste', x: 6 }],
      tomas: [{ camara: { desde: [0, -50, 30], hacia: [0, 6, 1.4], hasta: [0, -50, 30], hacia_final: [0, 6, 1.4] } }],
    }
    const m = validarMundo3d(adentro, ['Hola.'])!
    expect(m.objetos[0].x).toBeLessThanOrEqual(4.7)
    expect(m.objetos[1].x).toBe(6)
    expect(m.tomas[0].camara.desde[2]).toBeLessThanOrEqual(4.2)
    expect(Math.abs(m.tomas[0].camara.hasta[1] - m.tomas[0].camara.desde[1])).toBeGreaterThan(1)
  })

  it('si no hay personas, suma un protagonista', () => {
    const m = validarMundo3d({ lugar: 'estudio', objetos: [{ tipo: 'mesa', x: 0, y: 2 }] }, ['Hola.'])!
    expect(m.objetos.filter((o) => o.tipo === 'persona')).toHaveLength(1)
    expect(validarMundo3d(base, locuciones)!.objetos.filter((o) => o.tipo === 'persona')).toHaveLength(1)
  })

  it('sin objetos no sirve; tomas que faltan van con la cámara por defecto', () => {
    expect(validarMundo3d({ ...base, objetos: [] }, locuciones)).toBeNull()
    expect(validarMundo3d({ ...base, tomas: [] }, locuciones)!.tomas).toHaveLength(2)
  })
})

describe('planos', () => {
  it('primer plano de frente: la cámara queda delante del personaje, a la altura de la cara', () => {
    const c = camaraDePlano({ x: 1, y: 5 }, 'primer_plano', 'frente', 'acercar')
    expect(c.hacia).toEqual([1, 5, 1.62])
    expect(c.desde[1]).toBeLessThan(5)
    expect(Math.abs(c.desde[0] - 1)).toBeLessThan(0.01)
    expect(c.lente).toBe(50)
    expect(Math.hypot(c.hasta[0] - 1, c.hasta[1] - 5)).toBeLessThan(Math.hypot(c.desde[0] - 1, c.desde[1] - 5))
  })
  it('la IA puede pedir planos y el mundo los convierte en coordenadas', () => {
    const tomas = [{ camara: { plano: 'medio', sujeto: 'martin', lado: 'izquierda', movimiento: 'lateral' } }, { camara: { plano: 'detalle', sujeto: 'balanza' } }]
    const m = validarMundo3d({ ...base, tomas }, locuciones)!
    expect(m.tomas[0].camara.hacia).toEqual([-1.5, 4.6, 1.3])
    expect(m.tomas[0].camara.lente).toBe(35)
    expect(m.tomas[1].camara.hacia[2]).toBe(0.95)
  })
})

describe('textos', () => {
  it('textoSeguro saca lo que parece código', () => {
    expect(textoSeguro('Mesa <b>de"; entradas')).toBe('Mesa bde entradas')
    expect(textoSeguro('x'.repeat(40))).toHaveLength(24)
  })
  it('leerMundo3d lee JSON y rechaza lo roto', () => {
    expect(leerMundo3d(JSON.stringify(base), locuciones)?.lugar).toBe('calle')
    expect(leerMundo3d('no', locuciones)).toBeNull()
    expect(ESCENARIO_SYSTEM).toMatch(/SOLO JSON/)
  })
})
