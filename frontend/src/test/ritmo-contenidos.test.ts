// @vitest-environment node
//
// Ritmo de Instagram (supabase/functions/_shared/ritmo-contenidos.ts): el primer día libre para una pieza y los
// textos de Telegram de la pieza programada sola y del aviso de día vacío.
import { describe, expect, it } from 'vitest'
import { primerDiaLibre, textoDiaVacio, textoPiezaProgramada } from '../../../supabase/functions/_shared/ritmo-contenidos'

describe('primerDiaLibre', () => {
  it('desde mañana, salteando los ocupados', () => {
    expect(primerDiaLibre(new Set(['2026-12-02', '2026-12-03']), '2026-12-01')).toBe('2026-12-04')
  })
  it('puede incluir el mismo día', () => {
    expect(primerDiaLibre(new Set(), '2026-12-01', true)).toBe('2026-12-01')
  })
})

describe('textos', () => {
  it('pieza programada sola', () => {
    expect(textoPiezaProgramada('reel', 'Despido sin causa', '2026-12-03', '19:00'))
      .toBe('Reel listo y programado para el jue 3/12 19:00: «Despido sin causa». Sale sola a esa hora. Si no querés que salga, tocá «No publicar».')
    expect(textoPiezaProgramada('carrusel', 'Aguinaldo', '2026-12-04', '12:00', ' (4 placas)'))
      .toContain('Carrusel listo (4 placas) y programado')
    expect(textoPiezaProgramada('publicacion', 'Feria', '2026-12-04', '12:00')).toContain('Publicación lista y programada')
  })
  it('día vacío, con y sin piezas listas', () => {
    expect(textoDiaVacio('2026-12-02', [])).toContain('no quedan piezas listas')
    const t = textoDiaVacio('2026-12-02', [{ id: 'x', titulo: 'Aguinaldo', formato: 'carrusel' }])
    expect(t).toContain('mié 2/12')
    expect(t).toContain('1. carrusel: «Aguinaldo»')
  })
})
