// Guiones para grabar y videos que llegan por el bot de contenidos (_shared/grabaciones.ts). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  contextoDeGuion, esVideoTelegram, faltanHablar, hojaDeRodaje, MAX_MB_TELEGRAM, MAX_TOMAS_EXPLICACION, numeroDeToma,
  segundosDe, segundosHoja, textoGuionParaGrabar, textoTomaRecibida, textoVideoGrande, tomaQueSigue,
} from '../../../supabase/functions/_shared/grabaciones.ts'

const guion = {
  tema: 'Despido', titulo: 'Te despidieron: los primeros tres pasos', duracion_estimada: '45 s',
  hooks: ['Si te despidieron hoy, no firmes nada todavía.', 'Otro gancho'],
  escenas: [
    { n: 1, a_camara: 'No firmes nada que no entiendas.', visual: '', texto_pantalla: '' },
    { n: 2, a_camara: 'Pedí el telegrama por escrito.', visual: '', texto_pantalla: '' },
    { n: 3, a_camara: '', visual: 'toma de documentos', texto_pantalla: '' },
  ],
  cierre: 'Con eso ya tenés por dónde empezar.', cta: 'Consultanos en marcorossi.com.ar', notas_edicion: '',
}

describe('hoja de rodaje', () => {
  it('parte el guion en tomas numeradas: gancho, explicación, cierre y apoyo al final', () => {
    const h = hojaDeRodaje(guion)
    expect(h.map((t) => `${t.n}:${t.tipo}`)).toEqual(['1:gancho', '2:explicacion', '3:explicacion', '4:cierre', '5:apoyo', '6:apoyo', '7:apoyo'])
    expect(h[0].dice).toBe('Si te despidieron hoy, no firmes nada todavía.')
    expect(h[0].como).toContain('tercio')
    // Las de apoyo son acciones fijas sin hablar (el visual del guion son notas de edición).
    expect(h[4].como).toMatch(/^Firmando un papel.*Sin hablar/)
    expect(h[3].dice).toBe('Con eso ya tenés por dónde empezar. Consultanos en marcorossi.com.ar')
    expect(segundosHoja(h)).toBe(h.slice(0, 4).reduce((a, t) => a + t.segundos, 0))
  })
  it('junta en la cuarta toma lo que sobra de explicación', () => {
    const muchas = { ...guion, escenas: Array.from({ length: 6 }, (_, i) => ({ n: i, a_camara: `Idea ${i + 1}.`, visual: '', texto_pantalla: '' })) }
    const ex = hojaDeRodaje(muchas).filter((t) => t.tipo === 'explicacion')
    expect(ex).toHaveLength(MAX_TOMAS_EXPLICACION)
    expect(ex[3].dice).toBe('Idea 4. Idea 5. Idea 6.')
  })
  it('estima los segundos por palabras', () => {
    expect(segundosDe('una dos')).toBe(3)
    expect(segundosDe(Array.from({ length: 25 }, () => 'palabra').join(' '))).toBe(11)
  })
})

describe('textoGuionParaGrabar', () => {
  it('trae la hoja con las tomas, quién graba y cómo mandarlo', () => {
    const t = textoGuionParaGrabar(guion, 1, 2, 'a1b2c3d4')
    expect(t.startsWith('GUION · #A1B2\n«Te despidieron: los primeros tres pasos»\nPara grabar · 1/2 · unos ')).toBe(true)
    expect(t).toContain('4 tomas + 3 de apoyo')
    expect(t).toContain('PARA QUIEN GRABA')
    expect(t).toMatch(/TOMA 1 · Gancho · \d+ s/)
    expect(t).toContain('Dice: «Pedí el telegrama por escrito.»')
    expect(t).toContain('TOMA 5 · Apoyo · 4 s · sin hablar')
    expect(t).toContain('Respondé a este mensaje')
  })
  it('no pasa el tope de Telegram y conserva cómo mandarlo', () => {
    const largo = { ...guion, escenas: Array.from({ length: 80 }, (_, i) => ({ n: i, a_camara: 'x'.repeat(80), visual: '', texto_pantalla: '' })) }
    const t = textoGuionParaGrabar(largo)
    expect(t.length).toBeLessThanOrEqual(4000)
    expect(t).toContain('CÓMO MANDARLO')
  })
})

describe('tomas recibidas', () => {
  const h = hojaDeRodaje(guion)
  it('lee el número escrito y si no, la primera que falta', () => {
    expect(numeroDeToma('toma 3')).toBe(3)
    expect(numeroDeToma(' 2 la buena')).toBe(2)
    expect(numeroDeToma('la buena')).toBeNull()
    expect(tomaQueSigue(h, [1, 2], null)?.n).toBe(3)
    expect(tomaQueSigue(h, [1, 2], 1)?.n).toBe(1)
    expect(tomaQueSigue(h, [1, 2, 3, 4, 5, 6, 7], null)).toBeNull()
  })
  it('avisa qué falta y cuándo se arma', () => {
    expect(textoTomaRecibida(h[1], h, [1, 2])).toBe('Recibí la toma 2 (explicación) · 2/7. Faltan: 3, 4 y las de apoyo 5, 6, 7.')
    expect(textoTomaRecibida(h[3], h, [1, 2, 3, 4])).toContain('Ya están las que hablan')
    expect(textoTomaRecibida(h[6], h, [1, 2, 3, 4, 5, 6, 7])).toContain('Están todas')
    expect(faltanHablar(h, [1, 3])).toEqual([2, 4])
  })
})

describe('videos por Telegram', () => {
  it('reconoce video, video redondo y archivo de video', () => {
    expect(esVideoTelegram({ video: {} })).toBe(true)
    expect(esVideoTelegram({ video_note: {} })).toBe(true)
    expect(esVideoTelegram({ document: { mime_type: 'video/quicktime' } })).toBe(true)
    expect(esVideoTelegram({ document: { mime_type: 'application/pdf' } })).toBe(false)
    expect(esVideoTelegram({})).toBe(false)
  })
  it('explica el tope de 20 MB', () => {
    expect(textoVideoGrande(48.6)).toContain(`49 MB y Telegram deja bajar hasta ${MAX_MB_TELEGRAM} MB`)
  })
  it('arma el contexto para cortar el video', () => {
    const c = contextoDeGuion(guion, 'que sea corto')
    expect(c).toContain('Guion grabado: «Te despidieron: los primeros tres pasos».')
    expect(c).toContain('Lo que dice: No firmes nada que no entiendas. Pedí el telegrama por escrito.')
    expect(c).toContain('Indicación de Marco: que sea corto')
    expect(contextoDeGuion(null)).toBe('')
  })
})
