// Piezas de Instagram desde un texto (reels-fabrica, actions 'pieza' e 'historia'): textos de la IA por formato,
// placas del carrusel y aviso de la fábrica de contenidos de la VPS. Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  CIERRES, escribirPieza, INTENTOS_PIEZA, leerAvisoPiezas, limpiarHashtags, normalizarResalto, piezaSystem, placasDe, rutasPieza, textoPlaca,
  validarPieza,
} from '../../../supabase/functions/_shared/historias-core.ts'

const j = (o: unknown) => JSON.stringify(o)

describe('piezaSystem', () => {
  it('cada formato pide sus campos', () => {
    expect(piezaSystem('historia')).toContain('"locucion"')
    expect(piezaSystem('historia')).not.toContain('"caption"')
    expect(piezaSystem('reel')).toContain('"locucion"')
    expect(piezaSystem('reel')).toContain('"caption"')
    expect(piezaSystem('publicacion')).toContain('"caption"')
    expect(piezaSystem('publicacion')).not.toContain('"locucion"')
    expect(piezaSystem('carrusel')).toContain('"puntos"')
    expect(piezaSystem('carrusel')).toContain('No inventes')
  })
})

describe('validarPieza', () => {
  const base = {
    eyebrow: 'Derecho laboral', titulo: '¿Te despidieron?', cuerpo: 'Tenés [2 años] para reclamar.', fuente: '',
    cierre: CIERRES[0], busqueda: 'oficina', por_que: 'sirve',
  }

  it('historia: sin texto de publicación ni hashtags', () => {
    const v = validarPieza('historia', j({ ...base, locucion: 'Si te despidieron, tenés dos años.', caption: 'no va', hashtags: '#x' }))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.h.caption).toBe('')
    expect(v.h.hashtags).toBe('')
    expect(v.h.locucion).toBe('Si te despidieron, tenés dos años.')
  })

  it('publicación: texto de varias líneas sin emojis, hashtags limpios, sin locución', () => {
    const caption = '¿Te despidieron? 😮\n\n\n\nTenés dos años para reclamar.   Consultanos.\n\nEscribinos por mensaje o entrá a marcorossi.com.ar.'
    const v = validarPieza('publicacion', j({ ...base, caption, hashtags: 'DerechoLaboral, #Tucumán #tucumán ##Abogados!', locucion: 'no va' }))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.h.caption).toBe('¿Te despidieron?\n\nTenés dos años para reclamar. Consultanos.\n\nEscribinos por mensaje o entrá a marcorossi.com.ar.')
    expect(v.h.hashtags).toBe('#DerechoLaboral #Tucumán #Abogados')
    expect(v.h.locucion).toBe('')
  })

  it('sin texto de publicación que sirva, va el de la placa', () => {
    const v = validarPieza('reel', j({ ...base, caption: 'corto' }))
    expect(v.ok && v.h.caption).toBe('¿Te despidieron?\nTenés 2 años para reclamar.')
  })

  it('honorarios: cierre con turno', () => {
    const v = validarPieza('publicacion', j({ ...base, cierre: 'Pedí tu turno' }))
    expect(v.ok && v.h.cierre).toBe(CIERRES[1])
  })

  it('carrusel: portada, puntos válidos (hasta 5) y cierre', () => {
    const puntos = [
      { titulo: 'Indemnización', texto: 'Un sueldo por año: [art. 245].' },
      { titulo: '', texto: 'sin título: no va' },
      { titulo: 'Preaviso', texto: 'Uno o dos [meses] de sueldo.' },
      ...Array.from({ length: 5 }, (_, i) => ({ titulo: `Punto ${i}`, texto: 'Texto [x].' })),
    ]
    const v = validarPieza('carrusel', j({
      eyebrow: 'Derecho laboral', titulo: '¿Te despidieron sin causa?', bajada: 'Esto te corresponde [por ley].', puntos,
      fuente: 'Ley de Contrato de Trabajo', pregunta_cierre: '¿Te pasó algo así?', texto_cierre: 'Contanos tu caso.',
      cierre: CIERRES[0], caption: 'Texto de la publicación con más de sesenta caracteres para que sirva.', hashtags: '#Tucumán',
      busqueda: 'oficina', por_que: 'sirve',
    }))
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.h.puntos).toHaveLength(5)
    expect(v.h.puntos[1].titulo).toBe('Preaviso')
    const placas = placasDe(v.h)
    expect(placas.map((p) => p.tipo)).toEqual(['portada', 'punto', 'punto', 'punto', 'punto', 'punto', 'cierre'])
    expect(placas[0]).toEqual({ tipo: 'portada', titulo: '¿Te despidieron sin causa?', cuerpo: 'Esto te corresponde [por ley].' })
    expect(placas[5].fuente).toBe('Ley de Contrato de Trabajo') // la norma, en el último punto
    expect(placas[1].fuente).toBe('')
    expect(placas[6]).toEqual({ tipo: 'cierre', titulo: '¿Te pasó algo así?', cuerpo: 'Contanos tu caso.', cierre: CIERRES[0] })
    expect(textoPlaca(v.h)).toContain('1. Indemnización: Un sueldo por año: art. 245.')
  })

  it('carrusel con menos de dos puntos: sugiere una publicación', () => {
    const v = validarPieza('carrusel', j({ titulo: 'Algo', bajada: '', puntos: [{ titulo: 'Uno', texto: 'Solo uno.' }] }))
    expect(v).toEqual({ ok: false, motivo: expect.stringContaining('probá con una publicación') })
  })

  it('publicación: una sola placa', () => {
    const v = validarPieza('publicacion', j(base))
    expect(v.ok && placasDe(v.h)).toEqual([
      { tipo: 'publicacion', titulo: '¿Te despidieron?', cuerpo: 'Tenés [2 años] para reclamar.', fuente: '', cierre: CIERRES[0] },
    ])
  })

  it('errores de la IA', () => {
    expect(validarPieza('historia', null)).toEqual({ ok: false, motivo: 'La IA no respondió' })
    expect(validarPieza('historia', 'no es json')).toEqual({ ok: false, motivo: 'La IA no devolvió JSON' })
    expect(validarPieza('historia', j({ error: 'no hay dato' }))).toEqual({ ok: false, motivo: 'La IA no encontró un dato concreto: no hay dato', definitivo: true })
  })
})

describe('auxiliares', () => {
  it('normalizarResalto deja uno solo y bien cerrado', () => {
    expect(normalizarResalto('Tenés [2 años] para reclamar.')).toBe('Tenés [2 años] para reclamar.')
    expect(normalizarResalto('Tenés [2 años] y [10 días].')).toBe('Tenés [2 años] y 10 días.')
    expect(normalizarResalto('Tenés [2 años para reclamar.')).toBe('Tenés 2 años para reclamar.')
    expect(normalizarResalto('Sin resaltado.')).toBe('Sin resaltado.')
  })

  it('limpiarHashtags: hasta 10, sin repetir', () => {
    expect(limpiarHashtags(Array.from({ length: 12 }, (_, i) => `#h${i}`).join(' ')).split(' ')).toHaveLength(10)
    expect(limpiarHashtags('')).toBe('')
  })

  it('rutas de la pieza', () => {
    const r = rutasPieza('abc')
    expect(r.video).toBe('piezas/abc/video.mp4')
    expect(r.placa(3)).toBe('piezas/abc/placa-3.jpg')
  })

  it('aviso de la fábrica con la cantidad de placas', () => {
    const id = '5efc6b45-0000-4000-8000-000000000000'
    expect(leerAvisoPiezas({ tipo: 'piezas', trabajo: 't', piezas: [{ id, estado: 'listo', segundos: 20, placas: 6 }, { id: 'x' }] }))
      .toEqual({ trabajo: 't', piezas: [{ id, listo: true, error: null, segundos: 20, placas: 6, voz: null, gpu: null, cuadros: [], paginas: null }] })
    expect(leerAvisoPiezas({ tipo: 'clips' })).toBeNull()
  })

  it('aviso con los segundos de placa de Modal (costo del Escenario)', () => {
    const id = '11111111-2222-3333-4444-555555555555'
    expect(leerAvisoPiezas({ tipo: 'piezas', trabajo: 't', piezas: [{ id, estado: 'listo', gpu: { proveedor: 'modal', tomas: 8, segundos: 1970.4 } }] })?.piezas[0].gpu)
      .toEqual({ tomas: 8, segundos: 1970.4 })
    expect(leerAvisoPiezas({ tipo: 'piezas', trabajo: 't', piezas: [{ id, estado: 'listo', gpu: { segundos: 0 } }] })?.piezas[0].gpu).toBeNull()
  })

  it('aviso con la voz de Marco (costo de ElevenLabs)', () => {
    const id = '5efc6b45-0000-4000-8000-000000000000'
    const voz = { de: 'marco', proveedor: 'elevenlabs', modelo: 'eleven_v4', caracteres: 812 }
    expect(leerAvisoPiezas({ tipo: 'piezas', trabajo: 't', piezas: [{ id, estado: 'listo', voz }] })?.piezas[0].voz)
      .toEqual({ proveedor: 'elevenlabs', modelo: 'eleven_v4', caracteres: 812 })
  })
})

describe('la placa nunca sale cortada y se reintenta', () => {
  const bien = { titulo: 'Si te despidieron, juntá esto', cuerpo: 'Telegrama, recibos y todo lo que pruebe el [despido].' }
  const larga = { ...bien, cuerpo: Array(24).fill('dato').join(' ') }

  it('rechaza lo que antes cortaba a la mitad de una palabra', () => {
    const cuerpo = 'Según tu caso, pueden corresponderte varios rubros: preaviso, integración y remuneración del mes, aguinaldo, vacaciones y rubros del convenio.'
    expect(cuerpo.length).toBeGreaterThan(140)
    expect(validarPieza('historia', j({ ...bien, cuerpo })).ok).toBe(false)
    expect(validarPieza('historia', j({ ...bien, fuente: 'Art. 1, '.repeat(12) })).ok).toBe(false)
  })

  it('pide de nuevo diciendo qué falló y se queda con la que entra', async () => {
    const pedidos: string[] = []
    const v = await escribirPieza('historia', async (a) => { pedidos.push(a); return j(pedidos.length === 1 ? larga : bien) })
    expect(v.ok).toBe(true)
    expect(pedidos).toHaveLength(2)
    expect(pedidos[0]).toBe('')
    expect(pedidos[1]).toContain('El dato es demasiado largo')
  })

  it('corta: por intentos, por tiempo o si el material no alcanza', async () => {
    const cuenta = async (r: unknown, seguir?: () => boolean) => {
      let n = 0
      const v = await escribirPieza('historia', async () => { n++; return j(r) }, seguir)
      expect(v.ok).toBe(false)
      return n
    }
    expect(await cuenta(larga)).toBe(INTENTOS_PIEZA)
    expect(await cuenta(larga, () => false)).toBe(1)
    expect(await cuenta({ error: 'no hay dato' })).toBe(1)
  })
})
