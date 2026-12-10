import { describe, expect, it } from 'vitest'
import { leerAnonimo, materialDePieza, nombresDelCaso, restos, tapar } from '../../../supabase/functions/_shared/caso-anonimo.ts'

describe('caso anonimizado', () => {
  it('saca los nombres de la carátula pero no el objeto del juicio', () => {
    const n = nombresDelCaso('PEREZ JUAN CARLOS c/ GALENO ART S.A. s/ ACCIDENTE DE TRABAJO', 'Juan Carlos Pérez')
    expect(n).toContain('perez')
    expect(n).toContain('galeno')
    expect(n).not.toContain('accidente')
    expect(n).not.toContain('trabajo')
  })
  it('encuentra lo identificable y lo tapa', () => {
    const t = 'El señor Pérez, DNI 30.123.456, reclamó en el expte. 1234/22. Escribió a juan@mail.com. Aplica la Ley 24.557.'
    const r = restos(t, ['perez'])
    expect(r).toEqual(expect.arrayContaining(['nombre «perez»', 'un número de documento', 'un número de expediente', 'un mail']))
    const limpio = tapar(t, ['pérez'])
    expect(limpio).not.toMatch(/Pérez|30\.123\.456|juan@mail/)
    expect(limpio).toContain('Ley 24.557')
  })
  it('un texto limpio no tiene alertas', () => {
    expect(restos('Un trabajador sufrió un accidente y la aseguradora no le pagó. La Ley 24.557 obliga a cubrirlo.', ['perez'])).toEqual([])
  })
  it('lee la salida de la IA', () => {
    const c = leerAnonimo('```json\n{"material":"Un trabajador tuvo un accidente camino al trabajo y la aseguradora lo rechazó.","area":"Laboral","titulo":"Accidente in itinere","quitados":["nombres"]}\n```')
    expect(c?.area).toBe('laboral')
    expect(materialDePieza(c!, 'que sea un carrusel para trabajadores')).toContain('Lo que pide el Dr. Rossi')
    expect(leerAnonimo('nada')).toBeNull()
  })
})

describe('textoDelCaso', () => {
  it('suma el pedido de Marco', async () => {
    const { textoDelCaso } = await import('@/components/contenidos/desde-un-caso')
    expect(textoDelCaso('Un trabajador…', '')).not.toContain('Lo que pido')
    expect(textoDelCaso('Un trabajador…', 'carrusel')).toContain('Lo que pido para esta pieza: carrusel')
  })
})
