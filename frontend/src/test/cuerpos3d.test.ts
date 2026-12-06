import { describe, expect, it } from 'vitest'
import {
  acomodarPersonas, camino, dentro, lugarParaObjeto, obstaculo, objetosDeLaVoz, puntoLibre, type Mapa, type Obstaculo,
} from '../../../supabase/functions/_shared/cuerpos3d'
import { validarMundo3d } from '../../../supabase/functions/_shared/escenas3d-core'

const lim = { x: 3.9, y: 3.9 }
const mesa = obstaculo('mesa', 0, 0)!

/** ¿Algún tramo de la ruta pasa por adentro de un mueble? Muestrea cada 5 cm. */
function cruza(desde: [number, number], ruta: number[][], obs: Obstaculo[]): boolean {
  let p = desde
  for (const q of ruta) {
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.05)
    for (let i = 0; i <= n; i++) {
      const x = p[0] + ((q[0] - p[0]) * i) / n, y = p[1] + ((q[1] - p[1]) * i) / n
      if (obs.some((o) => dentro(o, x, y, 0.1))) return true
    }
    p = q as [number, number]
  }
  return false
}

describe('cuerpos', () => {
  it('el camino rodea la mesa en vez de atravesarla', () => {
    const m: Mapa = { obstaculos: [mesa], lim }
    const r = camino(m, [-2, 0], [2, 0])!
    expect(r).not.toBeNull()
    expect(r.length).toBeGreaterThan(1)
    expect(cruza([-2, 0], r, [mesa])).toBe(false)
    expect(r[r.length - 1]).toEqual([2, 0])
  })
  it('sin nada en el medio va derecho', () => {
    expect(camino({ obstaculos: [], lim }, [-2, 0], [2, 1])).toEqual([[2, 1]])
  })
  it('un punto adentro de un mueble se corre afuera', () => {
    const [x, y] = puntoLibre({ obstaculos: [mesa], lim }, 0, 0)
    expect(dentro(mesa, x, y, 0.2)).toBe(false)
  })
  it('nadie queda parado adentro de la heladera ni encimado', () => {
    const heladera = obstaculo('heladera', 1, 3.5)!
    const gente = [{ id: 'martin', tipo: 'persona', x: 1, y: 3.5 }, { id: 'abogado', tipo: 'persona', x: 1.1, y: 3.4 }]
    acomodarPersonas(gente, [heladera], lim)
    for (const p of gente) expect(dentro(heladera, p.x, p.y, 0.25)).toBe(false)
    expect(Math.hypot(gente[0].x - gente[1].x, gente[0].y - gente[1].y)).toBeGreaterThan(0.7)
  })
  it('lo que nombra la voz, y no «los autos» del expediente', () => {
    expect(objetosDeLaVoz(['Martín compró una heladera que llegó fallada.'])).toEqual(['heladera'])
    expect(objetosDeLaVoz(['En los autos caratulados, la caja de ahorro…'])).toEqual([])
  })
  it('la heladera va contra una pared cerca del protagonista', () => {
    const l = lugarParaObjeto('heladera', [2, 2], [], lim, [[2, 2]])!
    expect(Math.hypot(l.x - 2, l.y - 2)).toBeLessThanOrEqual(2.5)
    expect(Math.max(Math.abs(l.x), Math.abs(l.y))).toBeGreaterThan(3)
  })
})

describe('director con cuerpos', () => {
  const locuciones = ['Martín compró una heladera y a la semana dejó de enfriar.', 'El abogado le explica qué puede reclamar.']
  it('agrega la heladera que nombra la voz', () => {
    const m = validarMundo3d({
      lugar: 'sala', ancho: 8, largo: 8,
      objetos: [{ id: 'martin', tipo: 'persona', x: 0, y: 1 }],
      tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [] }, { camara: { plano: 'medio', sujeto: 'martin' }, acciones: [] }],
    }, locuciones)!
    expect(m.objetos.some((o) => o.tipo === 'heladera')).toBe(true)
  })
  it('quien camina rodea la mesa y llega a paso de persona', () => {
    const m = validarMundo3d({
      lugar: 'estudio', ancho: 8, largo: 8,
      objetos: [{ id: 'mesa', tipo: 'mesa', x: 0, y: 0 }, { id: 'martin', tipo: 'persona', x: -2.5, y: 0 }, { id: 'abogado', tipo: 'persona', x: 2.5, y: -2.5 }],
      tomas: [{ camara: { plano: 'general' }, acciones: [{ id: 'martin', accion: 'mover', hasta: [2.5, 0], en: 0, dura: 1 }] }],
    }, ['Martín cruza el estudio para hablar con el abogado sobre lo que le pasó con su trabajo.'])!
    const mover = m.tomas[0].acciones.find((a) => a.accion === 'mover')!
    const ruta = mover.ruta ?? [mover.hasta!]
    expect(cruza([-2.5, 0], ruta, [obstaculo('mesa', 0, 0)!])).toBe(false)
    expect(mover.dura).toBeGreaterThan(2.5)
  })
  it('para darle la mano, primero se acerca', () => {
    const m = validarMundo3d({
      lugar: 'estudio', ancho: 10, largo: 10,
      objetos: [{ id: 'martin', tipo: 'persona', x: -3, y: 0 }, { id: 'abogado', tipo: 'persona', x: 2, y: 0 }],
      tomas: [{ camara: { plano: 'medio', sujeto: 'abogado' }, acciones: [{ id: 'abogado', accion: 'dar_la_mano', a: 'martin', en: 0.5, dura: 1.5 }] }],
    }, ['El abogado lo recibe, le da la mano y le pregunta qué pasó con la heladera que compró.'])!
    const acc = m.tomas[0].acciones
    const mover = acc.find((a) => a.accion === 'mover' && a.id === 'abogado')!
    const mano = acc.find((a) => a.accion === 'dar_la_mano')!
    expect(mover).toBeTruthy()
    expect(Math.hypot(mover.hasta![0] + 3, mover.hasta![1])).toBeLessThan(1.1)
    expect(mano.en).toBeGreaterThanOrEqual(mover.en + mover.dura - 0.01)
  })
})
