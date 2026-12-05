import { describe, expect, it } from 'vitest'
import { corrimiento, lunesDe, revisarSemana, textoGrilla, type PiezaGrilla } from '../../../supabase/functions/_shared/grilla-feed'

// Semana del lunes 7/12/2026 al domingo 13/12/2026.
const L = '2026-12-07'
const semanaTipo = (): PiezaGrilla[] => [
  { id: 'a', fecha: '2026-12-07', formato: 'reel', titulo: 'Lunes' },
  { id: 'b', fecha: '2026-12-08', formato: 'reel', titulo: 'Cap 1', serie: 'martin' },
  { id: 'c', fecha: '2026-12-09', formato: 'carrusel', titulo: 'Miércoles' },
  { id: 'd', fecha: '2026-12-10', formato: 'reel', titulo: 'Grabado' },
  { id: 'e', fecha: '2026-12-11', formato: 'reel', titulo: 'Cap 2', serie: 'martin' },
  { id: 'f', fecha: '2026-12-12', formato: 'reel', titulo: 'Sábado' },
]

describe('grilla del feed', () => {
  it('lunesDe devuelve el lunes de la semana, también desde el domingo', () => {
    expect(lunesDe('2026-12-07')).toBe(L)
    expect(lunesDe('2026-12-10')).toBe(L)
    expect(lunesDe('2026-12-13')).toBe(L)
  })

  it('la semana tipo no tiene problemas', () => {
    expect(revisarSemana(L, semanaTipo())).toEqual([])
  })

  it('una pieza de más corre la grilla y se puede sacar la programada', () => {
    const p = [...semanaTipo(), { id: 'x', fecha: '2026-12-09', formato: 'publicacion', titulo: 'Extra' }]
    const r = revisarSemana(L, p)
    expect(r).toHaveLength(1)
    expect(r[0].tipo).toBe('sobra')
    expect(r[0].pieza?.id).toBe('x')
    expect(corrimiento(r)).toBe(1)
    expect(textoGrilla('t', r)).toContain('No publicar')
  })

  it('con dos piezas el martes se queda el capítulo y sobra la otra', () => {
    const p = [{ id: 'x', fecha: '2026-12-08', formato: 'reel', titulo: 'Otro' }, ...semanaTipo()]
    const r = revisarSemana(L, p)
    expect(r.map((x) => [x.tipo, x.pieza?.id])).toEqual([['sobra', 'x']])
  })

  it('lo subido desde el celular cuenta: sobra lo programado ese día, que todavía se frena', () => {
    const p = [...semanaTipo(), { fecha: '2026-12-10', formato: 'reel', titulo: 'Del celu', publicada: true, fuera: true }]
    const r = revisarSemana(L, p)
    expect(r.map((x) => x.pieza?.id)).toEqual(['d'])
    expect(textoGrilla('t', r)).toContain('No publicar')
  })

  it('si lo de más ya salió, explica cómo compensar', () => {
    const p = [...semanaTipo(), { fecha: '2026-12-13', formato: 'reel', titulo: 'Del celu', publicada: true, fuera: true }]
    const r = revisarSemana(L, p)
    expect(r.map((x) => x.tipo)).toEqual(['domingo'])
    expect(textoGrilla('t', r)).toContain('no se puede sacar')
  })

  it('domingo, día vacío y capítulo fuera de día', () => {
    const p = semanaTipo().filter((x) => x.id !== 'a' && x.id !== 'e')
    p.push({ id: 'z', fecha: '2026-12-13', formato: 'reel', titulo: 'Domingo' })
    p.push({ id: 'k', fecha: '2026-12-12', formato: 'reel', titulo: 'Cap fuera', serie: 'martin' })
    const tipos = revisarSemana(L, p).map((x) => x.tipo).sort()
    expect(tipos).toEqual(['domingo', 'falta', 'falta', 'sobra'].sort())
    // El sábado tiene dos: queda el que encaja (el no capítulo) y sobra el capítulo.
    const sab = revisarSemana(L, p).find((x) => x.tipo === 'sobra')
    expect(sab?.pieza?.id).toBe('k')
  })

  it('el viernes sin capítulo lo marca', () => {
    const p = semanaTipo().map((x) => (x.id === 'e' ? { ...x, serie: null } : x))
    expect(revisarSemana(L, p).map((x) => x.tipo)).toEqual(['sin_capitulo'])
  })

  it('una propuesta esperando el OK ocupa su día, pero lo programado gana', () => {
    const p = semanaTipo().filter((x) => x.id !== 'c')
    p.push({ fecha: '2026-12-09', formato: 'carrusel', titulo: 'Prop', propuesta: true })
    expect(revisarSemana(L, p)).toEqual([])
    p.push({ id: 'c', fecha: '2026-12-09', formato: 'carrusel', titulo: 'Miércoles' })
    const r = revisarSemana(L, p)
    expect(r).toHaveLength(1)
    expect(r[0].pieza?.propuesta).toBe(true)
    expect(textoGrilla('t', r)).toContain('(propuesta)')
  })
})
