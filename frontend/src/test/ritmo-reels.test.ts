// @vitest-environment node
// Ritmo de los reels (07/12/2026, vps/fabrica-reels/ritmo.mjs): silencios fuera, tiempos corridos y karaoke.
import { describe, expect, it } from 'vitest'
// @ts-expect-error módulo .mjs de la VPS, sin tipos
import { agrupar, anchoMayus, luzCara, mapear, planDeCamara, remapearClip, tramosConVoz } from '../../../vps/fabrica-reels/ritmo.mjs'
// @ts-expect-error módulo .mjs de la VPS, sin tipos
import { ENTRADAS, lineaMascara } from '../../../vps/fabrica-reels/efectos.mjs'

describe('tramosConVoz y mapear', () => {
  const tramos = tramosConVoz([[2, 3], [5, 5.15], [8, null]], 10)
  it('saca los silencios largos con aire a cada lado y deja los cortos', () => {
    expect(tramos).toEqual([[0, 2.08], [2.92, 8.08]])
  })
  it('corre los tiempos al clip apretado', () => {
    expect(mapear(tramos, 1)).toBe(1)
    expect(mapear(tramos, 2.5)).toBe(2.08) // dentro del silencio: queda en el corte
    expect(mapear(tramos, 4)).toBe(3.16)
    expect(mapear(tramos, 9.5)).toBe(7.24)
  })
  it('remapea el pedido entero (fuente → clip que empieza en 0)', () => {
    const c = remapearClip({
      id: 'x', inicio: 10, fin: 20,
      subtitulos: [{ inicio: 14, fin: 15, texto: 'hola' }],
      efectos: { palabras: [{ inicio: 14, fin: 15, palabra: 'hola' }], recursos: [{ tipo: 'lista', inicio: 13, fin: 16, items: [{ texto: 'a', inicio: 14 }] }] },
    }, 10, tramos)
    expect(c.inicio).toBe(0)
    expect(c.fin).toBe(7.24)
    expect(c.subtitulos[0]).toMatchObject({ inicio: 3.16, fin: 4.16 })
    expect(c.efectos.recursos[0].items[0].inicio).toBe(3.16)
  })
})

describe('karaoke', () => {
  it('agrupa de a 3 como máximo y corta en signos y pausas', () => {
    const p = (texto: string, ini: number) => ({ texto, ini, fin: ini + 0.3 })
    const g = agrupar([p('¿Sabés', 0), p('cómo', 0.3), p('funciona', 0.6), p('la', 0.9), p('prueba?', 1.2), p('Bueno', 2.5)])
    expect(g.map((x: { texto: string }[]) => x.map((w) => w.texto).join(' '))).toEqual(['¿SABÉS CÓMO FUNCIONA', 'LA PRUEBA?', 'BUENO'])
  })
  it('mide como libass (10 M a 100 px = 611 px)', () => {
    expect(Math.round(anchoMayus('MMMMMMMMMM', 100))).toBe(611)
  })
})

describe('planDeCamara', () => {
  it('cambia de plano en los cortes y no hace zoom mientras está la palabra de atrás', () => {
    const plan = planDeCamara({
      duracion: 20, cortes: [1.2, 5, 5.5, 9], frases: [],
      palabras: [{ ini: 0.3, fin: 3, atras: true }, { ini: 12, fin: 14, atras: false }], etiquetas: [],
    })
    expect(plan.cambios).toEqual([5, 9])
    expect(plan.filtros).toContain('zoompan')
    expect(plan.filtros).toContain('between(it,0,5)*1')
  })
})

describe('color y entradas (07/12/2026, Marco: «no me saques el color»)', () => {
  it('la cámara no toca contraste, saturación ni balance', () => {
    const c = planDeCamara({ duracion: 20, cortes: [5, 10], palabras: [{ ini: 6, fin: 8, atras: false }] })
    expect(c.filtros).not.toMatch(/contrast|saturation|colorbalance/)
    expect(c.filtros).toContain('brightness') // el destello sigue
  })
  it('la luz de la cara mezcla una copia más clara con un óvalo', () => {
    const f = luzCara('vf', 'vl', 12.5)
    expect(f).toContain('[vf]split')
    expect(f).toContain('maskedmerge[vl]')
    expect(f).toContain('d=12.50')
  })
  it('cada entrada arma su animación de máscara', () => {
    const lineas = ENTRADAS.map((e: string) => lineaMascara('causa', e, 1010, 2))
    expect(new Set(lineas).size).toBe(ENTRADAS.length)
    expect(lineaMascara('causa', 'letras', 1010, 2).match(/\\alpha&HFF&/g)).toHaveLength(5)
    expect(lineaMascara('causa', 'caida', 1010, 2)).toContain('\\move(540,750,540,1010')
    expect(lineaMascara('causa', 'otra', 1010, 2)).toBe(lineaMascara('causa', 'golpe', 1010, 2))
  })
})

describe('afinado de cara (cara.mjs)', () => {
  it('usa el equilibrado por defecto, respeta el tope y se apaga con no', async () => {
    // @ts-expect-error módulo .mjs de la VPS, sin tipos
    const { fuerzaAfinado } = await import('../../../vps/fabrica-reels/cara.mjs')
    const antes = process.env.AFINAR_CARA
    delete process.env.AFINAR_CARA
    expect(fuerzaAfinado()).toBe(0.12)
    process.env.AFINAR_CARA = '0.5'
    expect(fuerzaAfinado()).toBe(0.2)
    process.env.AFINAR_CARA = 'no'
    expect(fuerzaAfinado()).toBe(0)
    if (antes === undefined) delete process.env.AFINAR_CARA
    else process.env.AFINAR_CARA = antes
  })
})
