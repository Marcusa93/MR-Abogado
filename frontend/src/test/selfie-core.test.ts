// Tarjetas para grabar en selfie (_shared/selfie-core.ts) y su paso por la hoja de rodaje.
import { describe, expect, it } from 'vitest'
import { EJES_SELFIE, ejesDeLaSemana, leerTarjetas, pedidoSelfie, problemasGancho } from '../../../supabase/functions/_shared/selfie-core.ts'
import { faltanHablar, hojaDeRodaje, textoGuionParaGrabar, textoTomaRecibida } from '../../../supabase/functions/_shared/grabaciones.ts'

const tarjeta = { eje: 'ia', titulo: 'La IA inventa fallos', ganchos: ['¿La IA me citó un fallo que no existe.', 'Sabías que la IA inventa?', 'Firmar lo que escribió una máquina es firmar vos.'], ideas: ['Idea uno.', 'Idea dos.'], cierre: 'Cierre.', lugar: 'caminando' }
const guion = {
  titulo: 'La IA inventa fallos', duracion_estimada: '', hooks: ['La IA me citó un fallo que no existe.'],
  escenas: [{ a_camara: 'Idea uno.' }, { a_camara: 'Idea dos.' }], cierre: 'Cierre.', cta: '', modo: 'selfie', lugar: 'caminando',
}

describe('tarjetas selfie', () => {
  it('lee las que sirven, limpia los signos de apertura y corrige eje y lugar desconocidos', () => {
    const r = leerTarjetas({ tarjetas: [tarjeta, { ...tarjeta, ideas: ['una sola'] }, { ...tarjeta, eje: 'x', lugar: 'moto' }] }, 5)
    expect(r).toHaveLength(2)
    expect(r[0].ganchos).toEqual(['La IA me citó un fallo que no existe.', 'Firmar lo que escribió una máquina es firmar vos.'])
    expect(r[1]).toMatchObject({ eje: 'oficio', lugar: 'sentado' })
    expect(leerTarjetas(null, 5)).toEqual([])
  })
  it('frena preguntas, saludos, fórmulas y frases largas', () => {
    expect(problemasGancho('Podés ganar un juicio y no cobrar un peso.')).toEqual([])
    for (const g of ['Hola, soy Marco Rossi, abogado', 'Sabías que podés reclamar esto', 'Te pasó alguna vez esto?', 'Contá [una vez que perdiste]', 'Una frase '.repeat(10)]) {
      expect(problemasGancho(g).length).toBeGreaterThan(0)
    }
  })
  it('con cinco por semana entra un eje de cada uno; con menos, rotan', () => {
    expect(new Set(ejesDeLaSemana(5, 3).map((e) => e.id)).size).toBe(EJES_SELFIE.length)
    expect(ejesDeLaSemana(2, 0).map((e) => e.id)).not.toEqual(ejesDeLaSemana(2, 1).map((e) => e.id))
  })
  it('el pedido lleva los ejes y lo que no hay que repetir', () => {
    const p = pedidoSelfie({ ejes: ejesDeLaSemana(5, 0), temas: ['despidos'], mejores: [], repetidos: ['Mediación'] })
    expect(p).toContain('5 tarjetas')
    expect(p).toContain('«Mediación»')
    expect(p).not.toContain('mejor anduvo')
  })
  it('es una sola toma: con el primer video ya está completo', () => {
    const h = hojaDeRodaje(guion)
    expect(h).toHaveLength(1)
    expect(h[0].dice).toBe('La IA me citó un fallo que no existe. Idea uno. Idea dos. Cierre.')
    expect(faltanHablar(h, [1])).toEqual([])
    expect(textoTomaRecibida(h[0], h, [1])).toBe('Recibí el video: armo el reel y te lo mando para programar.')
  })
  it('el mensaje entra en una pantalla y no pide trípode', () => {
    const t = textoGuionParaGrabar(guion, 1, 5, 'a1b2c3d4')
    expect(t.split('\n').slice(0, 3)).toEqual(['GUION · #A1B2', '«La IA inventa fallos»', 'Para grabar · 1/5 · una sola toma, menos de un minuto'])
    expect(t).toContain('EMPEZÁ CON ESTO\n· La IA me citó un fallo que no existe.')
    expect(t).not.toMatch(/trípode|TOMA \d/)
    expect(t.length).toBeLessThan(800)
  })
})
