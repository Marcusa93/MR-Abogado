// Palabras clave de Instagram (_shared/palabras-core.ts). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import { elegirPalabra, respuestaPalabra, type PalabraActiva } from '../../../supabase/functions/_shared/palabras-core.ts'

const base = { titulo: null, mensaje: null, url: null, guia: null, nota: null }
const activas: PalabraActiva[] = [
  { ...base, id: '1', clave: 'DIGITAL', tipo: 'guia', guia: { slug: 'guia-prueba-digital', titulo: 'Guía de prueba digital' } },
  { ...base, id: '2', clave: 'IA', tipo: 'nota', nota: { slug: 'ia-en-juicio', titulo: 'La IA en el juicio' } },
  { ...base, id: '3', clave: 'TURNO', tipo: 'link', url: 'https://www.marcorossi.com.ar/agendar', titulo: 'el link para reservar' },
  { ...base, id: '4', clave: 'HOLA', tipo: 'texto', mensaje: 'Gracias por escribir. Te respondemos hoy.' },
]

describe('elegirPalabra', () => {
  it('toma la palabra del comentario aunque venga en minúsculas o con más texto', () => {
    expect(elegirPalabra(activas, undefined, 'quiero la guía digital!!')?.id).toBe('1')
    expect(elegirPalabra(activas, undefined, 'IA')?.id).toBe('2')
    expect(elegirPalabra(activas, undefined, 'qué buena nota')).toBeNull()
    expect(elegirPalabra(activas, undefined, 'digitalizar')).toBeNull()
  })
  it('la palabra que manda ManyChat gana si está activa', () => {
    expect(elegirPalabra(activas, 'turno', 'DIGITAL')?.id).toBe('3')
    expect(elegirPalabra(activas, 'APAGADA', 'digital')?.id).toBe('1')
  })
})

describe('respuestaPalabra', () => {
  it('sin palabra no manda nada', () => {
    expect(respuestaPalabra(null)).toEqual({ encontrada: false, clave: null, titulo: null, link: '', mensaje: '' })
  })
  it('guía, nota y link con la marca de Instagram y la consulta gratis', () => {
    const g = respuestaPalabra(activas[0], 'Ana María')
    expect(g.mensaje.startsWith('¡Hola, Ana! Acá tenés la guía «Guía de prueba digital»')).toBe(true)
    expect(g.link).toContain('/guias/guia-prueba-digital?utm_source=instagram')
    expect(g.mensaje).toContain('la primera consulta es gratis y dura 20 minutos')
    expect(respuestaPalabra(activas[1]).link).toBe('https://www.marcorossi.com.ar/notas/ia-en-juicio?utm_source=instagram&utm_medium=dm&utm_campaign=palabra-ia')
    expect(respuestaPalabra(activas[2]).mensaje).toContain('«el link para reservar»')
  })
  it('el texto propio va tal cual', () => {
    const r = respuestaPalabra(activas[3], null)
    expect(r.mensaje).toBe('¡Hola! Gracias por escribir. Te respondemos hoy.')
    expect(r.link).toBe('https://www.marcorossi.com.ar/?utm_source=instagram&utm_medium=dm&utm_campaign=palabra-hola')
    expect(r.encontrada).toBe(true)
  })
})
