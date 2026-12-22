import { lugarDeMarco } from '../../../supabase/functions/_shared/ritmo-contenidos.ts'
// @vitest-environment node
//
// Ritmo de Instagram (supabase/functions/_shared/ritmo-contenidos.ts): el primer día libre para una pieza y los
// textos de Telegram de la pieza programada sola y del aviso de día vacío.
import { describe, expect, it } from 'vitest'
import { primerDiaLibre, textoDiaVacio } from '../../../supabase/functions/_shared/ritmo-contenidos'

describe('primerDiaLibre', () => {
  it('desde mañana, salteando los ocupados', () => {
    expect(primerDiaLibre(new Set(['2026-12-02', '2026-12-03']), '2026-12-01')).toBe('2026-12-04')
  })
  it('puede incluir el mismo día', () => {
    expect(primerDiaLibre(new Set(), '2026-12-01', true)).toBe('2026-12-01')
  })
})

describe('textos', () => {
  it('día vacío, con y sin piezas listas', () => {
    expect(textoDiaVacio('2026-12-02', [])).toContain('No quedan piezas listas')
    expect(textoDiaVacio('2026-12-02', []).startsWith('AVISO\nMañana (mié 2/12) no hay nada del feed')).toBe(true)
    const t = textoDiaVacio('2026-12-02', [{ id: 'a1b2c3d4', titulo: 'Aguinaldo', formato: 'carrusel' }])
    expect(t).toContain('mié 2/12')
    expect(t).toContain('1. carrusel #A1B2: «Aguinaldo»')
  })
})

describe('primerTurnoLibre (historias: dos por día)', () => {
  it('toma el primer turno libre, mañana o tarde', async () => {
    const { primerTurnoLibre } = await import('../../../supabase/functions/_shared/ritmo-contenidos')
    expect(primerTurnoLibre(new Set(), '2026-12-07')).toEqual({ fecha: '2026-12-07', hora: '10:00' })
    expect(primerTurnoLibre(new Set(['2026-12-07 10:00']), '2026-12-07')).toEqual({ fecha: '2026-12-07', hora: '18:00' })
    expect(primerTurnoLibre(new Set(['2026-12-07 18:00']), '2026-12-07', '12:00')).toEqual({ fecha: '2026-12-08', hora: '10:00' })
    expect(primerTurnoLibre(new Set(), '2026-12-07', '10:00', true)).toEqual({ fecha: '2026-12-07', hora: '18:00' })
  })
})

describe('lugar del video de Marco', () => {
  // Martes 22/12/2026: miércoles carrusel, jueves respaldo, viernes capítulo, sábado respaldo.
  const p = (id: string, fecha: string, formato = 'reel', mas = {}) => ({ id, fecha, formato, deMarco: false, serie: false, publicada: false, ...mas })
  const semana = [p('c', '2026-12-23', 'carrusel'), p('j', '2026-12-24'), p('m', '2026-12-25', 'reel', { serie: true }), p('s', '2026-12-26')]
  it('ocupa el lugar del respaldo y lo corre al primer día libre', () => {
    expect(lugarDeMarco(semana, '2026-12-22')).toEqual({ fecha: '2026-12-24', mover: { id: 'j', fecha: '2026-12-28' } })
  })
  it('un día vacío se usa sin mover nada, y no pisa otro video suyo ni un capítulo', () => {
    expect(lugarDeMarco(semana.slice(1), '2026-12-22')).toEqual({ fecha: '2026-12-23', mover: null })
    const conMarco = semana.map((x) => x.id === 'j' ? { ...x, deMarco: true } : x)
    expect(lugarDeMarco(conMarco, '2026-12-22').fecha).toBe('2026-12-26')
  })
})
