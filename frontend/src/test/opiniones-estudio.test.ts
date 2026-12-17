import { describe, expect, it } from 'vitest'
import { leerOpinion, nombrePublico } from '../../../supabase/functions/_shared/opiniones-estudio'

describe('nombrePublico', () => {
  it('deja el nombre de pila y la inicial del apellido', () => {
    expect(nombrePublico('María Laura Gómez')).toBe('María Laura G.')
    expect(nombrePublico('  juan   pérez ')).toBe('Juan P.')
    expect(nombrePublico('ana')).toBe('Ana')
  })
})

describe('leerOpinion', () => {
  it('rechaza estrellas fuera de rango y nombre vacío', () => {
    expect(leerOpinion({ estrellas: 0, nombre: 'Ana' })).toBeTypeOf('string')
    expect(leerOpinion({ estrellas: 6, nombre: 'Ana' })).toBeTypeOf('string')
    expect(leerOpinion({ estrellas: 4, nombre: ' ' })).toBeTypeOf('string')
  })
  it('normaliza y no autoriza publicar por defecto', () => {
    const r = leerOpinion({ estrellas: '5', nombre: 'Ana Ruiz', texto: '  Muy claro.  ', origen: 'presencial' })
    expect(r).toEqual({ estrellas: 5, nombre: 'Ana Ruiz', texto: 'Muy claro.', contacto: null, autoriza_publicar: false, origen: 'presencial' })
  })
  it('un origen desconocido queda como web', () => {
    const r = leerOpinion({ estrellas: 3, nombre: 'Ana', origen: 'hack' })
    expect(typeof r === 'object' && r.origen).toBe('web')
  })
})
