// Guiones para grabar y videos que llegan por el bot de contenidos (_shared/grabaciones.ts). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  contextoDeGuion, esVideoTelegram, MAX_MB_TELEGRAM, textoGuionParaGrabar, textoVideoGrande,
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

describe('textoGuionParaGrabar', () => {
  it('trae el gancho, lo que hay que decir y cómo mandarlo', () => {
    const t = textoGuionParaGrabar(guion, 1, 2, 'a1b2c3d4')
    expect(t.startsWith('GUION · #A1B2\n«Te despidieron: los primeros tres pasos»\nPara grabar · 1/2 · 45 s')).toBe(true)
    expect(t).toContain('Arrancá con: Si te despidieron hoy, no firmes nada todavía.')
    expect(t).toContain('Qué decir:\n1. No firmes nada que no entiendas.\n2. Pedí el telegrama por escrito.')
    expect(t).not.toContain('toma de documentos')
    expect(t).toContain('Cierre: Con eso ya tenés por dónde empezar. Consultanos en marcorossi.com.ar')
    expect(t).toContain('respondiendo a este mensaje')
  })
  it('no pasa el tope de Telegram y conserva el pie', () => {
    const largo = { ...guion, escenas: Array.from({ length: 80 }, (_, i) => ({ n: i, a_camara: 'x'.repeat(80), visual: '', texto_pantalla: '' })) }
    const t = textoGuionParaGrabar(largo)
    expect(t.length).toBeLessThanOrEqual(4000)
    expect(t).toContain('respondiendo a este mensaje')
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
