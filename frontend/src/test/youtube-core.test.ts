import { describe, expect, it } from 'vitest'
import { descripcionShort, hashtagsDe, leerTextoYoutube, textoYoutubeBasico, tituloShort } from '../../../supabase/functions/_shared/youtube-core'

describe('texto de los Shorts de YouTube', () => {
  it('agrega #Shorts al título sin pasar los 100 caracteres', () => {
    expect(tituloShort('Me despidieron sin causa: ¿cuánto me corresponde?')).toBe('Me despidieron sin causa: ¿cuánto me corresponde? #Shorts')
    const largo = tituloShort('palabra '.repeat(30))
    expect(largo.length).toBeLessThanOrEqual(100)
    expect(largo.endsWith(' #Shorts')).toBe(true)
    expect(tituloShort('Algo #shorts')).toBe('Algo #Shorts')
  })

  it('arma la descripción con la consulta, las búsquedas y #Shorts primero', () => {
    const d = descripcionShort({ descripcion: 'Si te despiden sin causa te corresponde una indemnización.', busquedas: ['despido sin causa'], hashtags: ['DerechoLaboral', 'Shorts'] })
    expect(d).toContain('Primera consulta virtual sin cargo')
    expect(d).toContain('Si buscabas: despido sin causa')
    expect(d.endsWith('#Shorts #DerechoLaboral')).toBe(true)
  })

  it('valida lo que devuelve la IA y saca los emojis', () => {
    const t = leerTextoYoutube(JSON.stringify({
      titulo: 'Despido sin causa: ¿qué te corresponde? 😮', descripcion: 'Te explico qué cobrás si te despiden sin causa y qué hacer primero.',
      busquedas: ['despido sin causa cuanto me corresponde'], etiquetas: ['#despido', 'indemnización'],
    }), hashtagsDe('#Laboral #Tucuman'))
    expect(t?.titulo).toBe('Despido sin causa: ¿qué te corresponde? #Shorts')
    expect(t?.tags).toEqual(['shorts', 'despido', 'indemnización', 'Laboral', 'Tucuman'])
    expect(leerTextoYoutube('no es json', [])).toBeNull()
    expect(leerTextoYoutube(JSON.stringify({ titulo: 'corto', descripcion: 'x' }), [])).toBeNull()
  })

  it('sin IA usa el título de la pieza y el texto sin hashtags', () => {
    const t = textoYoutubeBasico({ titulo: 'Te despidieron sin causa', cuerpo: 'Esto te corresponde. #Laboral', hashtags: '#Laboral #Despido' })
    expect(t.titulo).toBe('Te despidieron sin causa #Shorts')
    expect(t.descripcion.startsWith('Esto te corresponde.')).toBe(true)
    expect(t.tags).toEqual(['shorts', 'Laboral', 'Despido'])
  })
})
