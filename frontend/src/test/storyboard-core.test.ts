import { describe, expect, it } from 'vitest'
import {
  ajustarAPlanosReales, cuadrosStoryboard, dialogoDelPlano, nombreDe, planosDeToma, segundosDeLocucion, tipoDePlano,
} from '../../../supabase/functions/_shared/storyboard-core.ts'

const cam = (lente: number, desde = [0, -3, 1.6], hasta = desde) => ({ desde, hacia: [0, 0, 1.4], hasta, hacia_final: [0, 0, 1.4], lente })
const toma = (cortes: number[] = [], acciones: unknown[] = [], historia?: string) => ({
  camara: { ...cam(24, [0, -6, 1.6], [0, -3, 1.6]), cortes: cortes.map((en) => ({ en, ...cam(45) })) },
  acciones, etiquetas: [], historia,
}) as never

describe('storyboard', () => {
  it('estima la duración por las palabras', () => {
    expect(segundosDeLocucion('uno dos tres cuatro cinco')).toBe(2.7)
    expect(segundosDeLocucion('')).toBe(2.5)
  })
  it('arma los planos con la regla de construir.py', () => {
    const p = planosDeToma(toma([0.5, 2, 2.4, 5.5]), 6)
    // 0.5 queda a menos de un segundo del inicio; 2.4 a menos de uno del anterior; 5.5 a menos de uno del final
    expect(p.map((x) => [x.plano, x.desde, x.hasta])).toEqual([[1, 0, 2], [2, 2, 6]])
  })
  it('nombra a los personajes y los planos', () => {
    expect(nombreDe('martin')).toBe('Martín')
    expect(nombreDe('abogado')).toBe('el abogado')
    expect(tipoDePlano(50)).toBe('Primer plano')
    expect(tipoDePlano(20)).toBe('Plano general')
  })
  it('reparte la locución entre los planos sin perder palabras', () => {
    const texto = 'Martín compró una heladera nueva en cuotas y al llegar a su casa la puerta estaba abollada'
    const a = dialogoDelPlano(texto, 0, 3, 7)
    const b = dialogoDelPlano(texto, 3, 7, 7)
    expect(`${a} ${b}`).toBe(texto)
  })
  it('cada cuadro trae acción, diálogo y audio', () => {
    const m = { lugar: 'sala', ancho: 6, largo: 8, alto: 3, objetos: [], tomas: [
      toma([3], [{ id: 'martin', accion: 'mover', en: 0.2, dura: 2 }, { id: 'martin', accion: 'abrir', en: 3.5, dura: 1, objeto: 'heladera' }], 'Martín llega con la caja'),
    ] } as never
    const c = cuadrosStoryboard(m, ['Martín compró una heladera nueva en cuotas y la puerta llegó abollada'], [7], 'Hogar tranquilo')
    expect(c).toHaveLength(2)
    expect(c[0].accion).toMatch(/^Plano general, la cámara se acerca\. Martín llega con la caja\. Martín camina\./)
    expect(c[1].accion).toMatch(/^Primer plano, cámara quieta\. Martín abre la heladera\./)
    expect(c[0].audio).toBe('Voz de Marco · música: Hogar tranquilo')
    expect(`${c[0].dialogo} ${c[1].dialogo}`).toBe('Martín compró una heladera nueva en cuotas y la puerta llegó abollada')
  })
  it('un plano que Blender descarta se suma al anterior', () => {
    const cuadros = [
      { escena: 1, plano: 1, desde: 0, hasta: 2, accion: 'a', dialogo: 'uno', audio: '' },
      { escena: 1, plano: 2, desde: 2, hasta: 4, accion: 'b', dialogo: 'dos', audio: '' },
    ]
    const r = ajustarAPlanosReales(cuadros, [{ toma: 1, plano: 1, desde: 0, hasta: 4 }])
    expect(r).toEqual([{ escena: 1, plano: 1, desde: 0, hasta: 4, accion: 'a', dialogo: 'uno dos', audio: '' }])
  })
})

describe('redacción de las cosas', () => {
  it('nombra los objetos con su artículo y la caja de lo que contiene', async () => {
    const { cosa } = await import('../../../supabase/functions/_shared/storyboard-core')
    expect(cosa('caja_heladera')).toBe('la caja de la heladera')
    expect(cosa('notebook')).toBe('el notebook')
    expect(cosa('factura')).toBe('la factura')
    expect(cosa('papeles')).toBe('los papeles')
  })
})
