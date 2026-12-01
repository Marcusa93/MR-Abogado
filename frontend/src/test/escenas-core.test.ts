// Video por escenas (reels-fabrica, action 'video'): validación del guion de la IA. Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  contarPalabras, ESCENAS_MAX, guionTexto, PALABRAS_MAX, validarGuionVideo, VIDEO_SYSTEM,
} from '../../../supabase/functions/_shared/escenas-core.ts'

const j = (o: unknown) => JSON.stringify(o)
const frase = (n: number, palabra = 'palabra') => Array.from({ length: n }, () => palabra).join(' ')
const escena = (n = 20, extra: Record<string, unknown> = {}) => ({
  locucion: frase(n), busqueda: 'oficina documentos', busqueda_en: 'office documents',
  prompt_imagen: 'a payslip on a kitchen table', visual: 'stock', ...extra,
})

describe('VIDEO_SYSTEM', () => {
  it('pide escenas con fondo y prohíbe inventar datos', () => {
    expect(VIDEO_SYSTEM).toContain('Usá SOLO lo que dice el material')
    expect(VIDEO_SYSTEM).toContain('"prompt_imagen"')
    expect(VIDEO_SYSTEM).toContain('"visual": "stock" | "ia"')
  })
})

describe('validarGuionVideo', () => {
  it('acepta un guion de 6 escenas', () => {
    const v = validarGuionVideo(j({
      titulo: '¿Te despidieron sin causa?', escenas: Array.from({ length: 6 }, (_, i) => escena(20, { visual: i === 2 ? 'ia' : 'stock' })),
      caption: 'Texto de la publicación con más de sesenta caracteres para que sirva tal cual.', hashtags: '#DerechoLaboral #Tucumán',
      por_que: 'Es la consulta más común',
    }))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.g.escenas).toHaveLength(6)
    expect(v.g.escenas[2].visual).toBe('ia')
    expect(v.g.hashtags).toBe('#DerechoLaboral #Tucumán')
    expect(guionTexto(v.g).split('\n')).toHaveLength(6)
  })

  it('descarta escenas vacías o demasiado largas y corrige el visual', () => {
    const v = validarGuionVideo(j({
      titulo: 'Título', escenas: [escena(2), escena(50), escena(25, { visual: 'otra cosa' }), escena(25), escena(25), escena(25)],
    }))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.g.escenas).toHaveLength(4)
    expect(v.g.escenas.every((e) => e.visual === 'stock')).toBe(true)
  })

  it('recorta escenas del medio si se pasa de largo, sin tocar la primera ni la última', () => {
    const escenas = Array.from({ length: ESCENAS_MAX }, (_, i) => escena(30, { locucion: `${i} ${frase(29)}` }))
    const v = validarGuionVideo(j({ titulo: 'Largo', escenas }))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    const total = v.g.escenas.reduce((s, e) => s + contarPalabras(e.locucion), 0)
    expect(total).toBeLessThanOrEqual(PALABRAS_MAX)
    expect(v.g.escenas[0].locucion.startsWith('0 ')).toBe(true)
    expect(v.g.escenas[v.g.escenas.length - 1].locucion.startsWith(`${ESCENAS_MAX - 1} `)).toBe(true)
  })

  it('pocas escenas o muy corto: sugiere un reel', () => {
    expect(validarGuionVideo(j({ titulo: 'x', escenas: [escena(), escena()] })))
      .toEqual({ ok: false, motivo: expect.stringContaining('probá con un reel corto') })
    expect(validarGuionVideo(j({ titulo: 'x', escenas: [escena(8), escena(8), escena(8), escena(8)] })))
      .toEqual({ ok: false, motivo: expect.stringContaining('demasiado corto') })
  })

  it('errores de la IA', () => {
    expect(validarGuionVideo(null)).toEqual({ ok: false, motivo: 'La IA no respondió' })
    expect(validarGuionVideo('no')).toEqual({ ok: false, motivo: 'La IA no devolvió JSON' })
  })
})
