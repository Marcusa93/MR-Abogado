// Universo stickman (_shared/stickman-core.ts): lo que deja pasar del director y que las listas coincidan con lo
// que sabe dibujar la VPS (vps/fabrica-contenidos/stickman). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  CARAS_STICK, ELENCO_STICK, FONDOS_STICK, leerStickman, OBJETOS_STICK, POSES_STICK, resumenStick,
} from '../../../supabase/functions/_shared/stickman-core.ts'
import { reglasGuion, universoDe } from '../../../supabase/functions/_shared/universos.ts'

const locuciones = [
  '¿Es legal que el súper te cobre más que el precio de la góndola?',
  'Lucía ve el yogur a $1.000 en la góndola.',
  'En la caja le cobran $1.400.',
  'Depende de varias cosas.',
]

const bueno: { franja: { texto: string; destacado: string }; tomas: Record<string, unknown>[] } = {
  franja: { texto: '¿Es legal?', destacado: 'legal' },
  tomas: [
    { fondo: 'super', personas: [{ id: 'lucia', x: 'centro', cara: 'preocupado', pose: 'cintura' }], titulo: { texto: '¿ES LEGAL?', en: 0.1 } },
    { fondo: 'super', personas: [{ id: 'lucia', x: 'izq', cara: 'neutral', pose: 'sostiene' }],
      objetos: [{ tipo: 'producto', en_mano: 'lucia', texto: 'yogur' }, { tipo: 'precio', texto: '$1.000', x: 0.7, y: 0.4 }] },
    { fondo: 'caja', personas: [{ id: 'lucia', x: 'izq', cara: 'sorprendido', pose: 'cabeza' }, { id: 'cajera', x: 0.78, cara: 'canchero', pose: 'encoge' }],
      objetos: [{ tipo: 'pantalla', texto: '$1.400', x: 0.58, y: 0.47, delante: true }, { tipo: 'precio', texto: '$9.999' }],
      globo: { quien: 'cajera', texto: 'Es lo que marca' } },
    { fondo: 'liso', tenue: true, personas: [], objetos: [{ tipo: 'balanza', x: 0.5, y: 0.6 }] },
  ],
}

describe('stickman-core', () => {
  it('lee una pieza válida, una toma por escena', () => {
    const p = leerStickman(JSON.stringify(bueno), locuciones)!
    expect(p.tomas).toHaveLength(4)
    expect(p.franja).toEqual({ texto: '¿Es legal?', destacado: 'legal' })
    expect(p.tomas[1].objetos[0]).toMatchObject({ tipo: 'producto', en_mano: 'lucia', texto: 'yogur' })
    expect(p.tomas[2].globo?.quien).toBe('cajera')
  })
  it('saca las cifras que la voz no dice', () => {
    const p = leerStickman(JSON.stringify(bueno), locuciones)!
    expect(p.tomas[2].objetos.find((o) => o.tipo === 'pantalla')?.texto).toBe('$1.400')
    expect(p.tomas[2].objetos.find((o) => o.tipo === 'precio')?.texto).toBeUndefined()
  })
  it('lo que no está en las listas no pasa', () => {
    const raro = structuredClone(bueno)
    raro.tomas[0] = { fondo: 'nave_espacial', personas: [{ id: 'marco_rossi', cara: 'feliz' }, { id: 'norma', cara: 'feliz', pose: 'baila' }] }
    const p = leerStickman(JSON.stringify(raro), locuciones)!
    expect(p.tomas[0].fondo).toBe('liso')
    expect(p.tomas[0].personas).toEqual([{ id: 'norma', x: 'centro', cara: 'neutral', pose: 'parado' }])
  })
  it('Martín no está en el elenco del stickman (su universo está pendiente) ni hay barbas', () => {
    expect(ELENCO_STICK.martin).toBeUndefined()
    const malo = structuredClone(bueno)
    malo.tomas[0].personas = [{ id: 'martin', x: 'centro', cara: 'neutral', pose: 'parado' }]
    expect(leerStickman(JSON.stringify(malo), locuciones)!.tomas[0].personas).toEqual([])
  })
  it('sin una toma por escena, null', () => {
    expect(leerStickman(JSON.stringify({ tomas: bueno.tomas.slice(0, 3) }), locuciones)).toBeNull()
    expect(leerStickman('no es json', locuciones)).toBeNull()
  })
  it('las listas coinciden con las del dibujante', async () => {
    // @ts-expect-error módulo .mjs de la VPS sin tipos
    const dibujo = await import('../../../vps/fabrica-contenidos/stickman/dibujo.mjs')
    // @ts-expect-error módulo .mjs de la VPS sin tipos
    const escena = await import('../../../vps/fabrica-contenidos/stickman/escena.mjs')
    expect([...FONDOS_STICK].sort()).toEqual([...escena.LISTA_FONDOS].sort())
    expect([...OBJETOS_STICK].sort()).toEqual([...escena.LISTA_OBJETOS].sort())
    expect([...CARAS_STICK].sort()).toEqual([...dibujo.CARAS].sort())
    expect([...POSES_STICK].sort()).toEqual([...dibujo.POSES].sort())
    for (const id of Object.keys(ELENCO_STICK)) expect(dibujo.ELENCO[id], id).toBeDefined()
    for (const p of Object.values(dibujo.ELENCO) as { accesorios?: string[] }[]) expect(p.accesorios ?? []).not.toContain('barba')
  })
  it('el universo tiene su guion «¿Es legal si…?» y un resumen por toma', () => {
    expect(universoDe('escenas', 'stickman')).toBe('stickman')
    expect(reglasGuion('stickman')).toContain('consultá a un abogado')
    expect(resumenStick(leerStickman(JSON.stringify(bueno), locuciones)!)[1]).toContain('precio «$1.000»')
  })
})
