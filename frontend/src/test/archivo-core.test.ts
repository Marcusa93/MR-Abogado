// Universo Archivo (_shared/archivo-core.ts): lo que deja pasar del director y cómo arma el tablero la VPS
// (vps/fabrica-contenidos/archivo/motor.mjs). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import { leerArchivo, MAX_PIEZAS_ARCHIVO, resumenArchivo } from '../../../supabase/functions/_shared/archivo-core.ts'
import { reglasGuion, universoDe } from '../../../supabase/functions/_shared/universos.ts'
// @ts-expect-error módulo .mjs de la VPS, sin tipos
import { armarHtml, tiras } from '../../../vps/fabrica-contenidos/archivo/motor.mjs'

const locuciones = [
  '¿Sabías de dónde viene la palabra trabajo?',
  'Se suele decir que viene del latín tripalium, un instrumento de tres palos.',
  'Y el salario, según la historia más contada, viene de la sal.',
  'En 1974, la Ley de Contrato de Trabajo puso reglas para cobrar el sueldo.',
  '¿Tuviste problemas en tu trabajo? ¿Alguna vez no te pagaron el sueldo?',
  'Estudio Jurídico Marco Rossi. Primera consulta virtual sin cargo.',
]

const pieza = (prompt: string, forma = 'horizontal', tipo = 'grabado') => ({ prompt, forma, tipo })
const bueno = {
  tomas: [
    { grupo: 1, piezas: [pieza('workers in a 19th century field, antique engraving')], palabra: 'trabajo', destacar: ['trabajo'] },
    { grupo: 1, piezas: [pieza('three wooden stakes tied together', 'vertical', 'objeto')], palabra: 'TRIPALIUM', sello: 'MITO', anotacion: 'tres palos' },
    { grupo: 2, piezas: [pieza('roman soldiers carrying sacks of salt'), pieza('a heap of coarse salt', 'cuadrada', 'objeto')], palabra: 'salario', destacar: ['sal'] },
    { grupo: 3, piezas: [pieza('old argentine congress building', 'horizontal', 'lugar')], fecha: '1974', sello: 'LEY 20.744', destacar: ['sueldo'] },
    { grupo: 3, piezas: [pieza('should not appear')], destacar: ['sueldo'] },
    { grupo: 3, destacar: ['Marco Rossi'] },
  ],
}

describe('archivo-core', () => {
  it('lee el tablero: una toma por escena, las dos últimas son el final sin piezas', () => {
    const t = leerArchivo(JSON.stringify(bueno), locuciones)!
    expect(t.tomas).toHaveLength(6)
    expect(t.tomas[4].final).toBe(true)
    expect(t.tomas[4].piezas).toHaveLength(0)
    expect(t.tomas[5].final).toBe(true)
    expect(t.tomas[0].palabra).toBe('TRABAJO')
    expect(t.tomas[2].piezas).toHaveLength(2)
    expect(t.tomas[3].fecha).toBe('1974')
  })

  it('saca lo que la voz no dice: palabras grandes, fechas y destacados', () => {
    const otro = structuredClone(bueno) as typeof bueno & { tomas: Record<string, unknown>[] }
    otro.tomas[0].palabra = 'LABOR'
    otro.tomas[3].fecha = '1945'
    otro.tomas[2].destacar = ['oro']
    const t = leerArchivo(JSON.stringify(otro), locuciones)!
    expect(t.tomas[0].palabra).toBeUndefined()
    expect(t.tomas[3].fecha).toBeUndefined()
    expect(t.tomas[2].destacar).toEqual([])
  })

  it('un sello cada tres escenas como mucho', () => {
    const otro = structuredClone(bueno) as { tomas: Record<string, unknown>[] }
    otro.tomas[2].sello = 'SAL'
    const t = leerArchivo(JSON.stringify(otro), locuciones)!
    expect(t.tomas[1].sello).toBe('MITO')
    expect(t.tomas[2].sello).toBeUndefined()
  })

  it('rechaza tableros con pocos recortes o con otra cantidad de tomas, y topa los recortes', () => {
    const pocos = { tomas: bueno.tomas.map((x) => ({ ...x, piezas: [] })) }
    expect(leerArchivo(JSON.stringify(pocos), locuciones)).toBeNull()
    expect(leerArchivo(JSON.stringify({ tomas: bueno.tomas.slice(0, 5) }), locuciones)).toBeNull()
    expect(leerArchivo('no es json', locuciones)).toBeNull()
    const muchos = { tomas: bueno.tomas.map((x, i) => (i < 4 ? { ...x, piezas: [pieza('a b c d e f g h 1'), pieza('a b c d e f g h 2'), pieza('a b c d e f g h 3')] } : x)) }
    const t = leerArchivo(JSON.stringify(muchos), locuciones)!
    const total = t.tomas.reduce((n, x) => n + x.piezas.length, 0)
    expect(total).toBeLessThanOrEqual(MAX_PIEZAS_ARCHIVO)
    expect(t.tomas.every((x) => x.piezas.length <= 2)).toBe(true)
    expect(resumenArchivo(t)).toHaveLength(6)
  })

  it('el universo existe y le pide rigor al guionista', () => {
    expect(universoDe('escenas', 'archivo')).toBe('archivo')
    expect(reglasGuion('archivo')).toMatch(/se suele decir/)
  })
})

describe('motor del tablero (VPS)', () => {
  it('reparte la frase en tiras con sus tiempos y destaca la palabra clave', () => {
    const l = tiras('Y el salario, según la historia más contada, viene de la sal.', 2, 4, ['sal'])
    expect(l.length).toBeGreaterThan(1)
    expect(l[0][0]).toBe(2)
    expect(l[l.length - 1][1]).toBeCloseTo(6)
    expect(l.map((x: unknown[]) => x[2]).join(' ')).toContain('<span class="k">sal.</span>')
  })

  it('arma un HTML con una pieza por recorte y la duración pedida', () => {
    let t = 0
    const escenas = bueno.tomas.map((x, i) => {
      const e = { ...x, final: i >= 4, texto: locuciones[i], seg: 3, inicio: t, fin: t + 3.35,
        piezas: i >= 4 ? [] : (x.piezas ?? []).map((p, k) => ({ src: `r${i}-${k}.jpg`, forma: p.forma })) }
      t += 3.35
      return e
    })
    const html: string = armarHtml({ escenas, duracion: t })
    expect(html).toContain(`DUR=${t.toFixed(2)}`)
    expect(html.match(/class="cut"/g)).toHaveLength(5)
    expect(html).toContain('LEY 20.744')
    expect(html).not.toContain('<script>alert')
  })
})
