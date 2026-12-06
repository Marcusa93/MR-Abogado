import { describe, expect, it } from 'vitest'
import { camaraCelular, ladoLibre, mensajeDeLaVoz, momentoDe, papelesALaMesa, VOZ_CELULAR, VOZ_PAPEL } from '../../../supabase/functions/_shared/momentos3d'
import { validarMundo3d } from '../../../supabase/functions/_shared/escenas3d-core'

const VOZ1 = 'Un viernes, a Martín le llegó un WhatsApp inesperado. La inmobiliaria le avisa que el alquiler sube más de lo pactado en su contrato.'
const VOZ2 = 'Para eso le piden que firme un papel de conformidad. Martín duda: no sabe si está obligado a firmar ni qué dice su contrato.'

describe('lo que nombra la voz se ve en su momento (capítulo del alquiler)', () => {
  it('ubica la palabra en el tiempo de la escena', () => {
    expect(momentoDe(VOZ1, VOZ_CELULAR, 8)).toBeGreaterThan(1.5)
    expect(momentoDe(VOZ1, VOZ_CELULAR, 8)).toBeLessThan(3.5)
    expect(momentoDe('Nada que ver', VOZ_PAPEL, 5)).toBeNull()
  })
  it('saca de la voz quién escribe y qué dice el mensaje', () => {
    expect(mensajeDeLaVoz(VOZ1)).toEqual({ de: 'Inmobiliaria', texto: 'El alquiler sube más de lo pactado en su contrato' })
    expect(mensajeDeLaVoz('Martín le dice que no.')).toBeNull()
  })
  it('la cámara del celular queda adelante de la persona, mirándola', () => {
    const c = camaraCelular([0, 0], 0) // mira a -y
    expect(c.desde[1]).toBeLessThan(-1)
    expect(c.hacia[2]).toBeLessThan(c.desde[2])
  })
  it('los papeles van a la mesa más cercana, sin altura inventada; los que alguien trae, no', () => {
    const objs: { tipo: string; id?: string; x: number; y: number; z?: number }[] = [
      { tipo: 'mesa', x: 0, y: 0.5 }, { tipo: 'documento', id: 'papel', x: 1.5, y: 0.5, z: 0.8 },
      { tipo: 'documento', id: 'enmesa', x: 0.3, y: 0.5, z: 0.8 }, { tipo: 'papeles', id: 'traidos', x: 3, y: -3, z: 1 },
    ]
    papelesALaMesa(objs, new Set(['traidos']))
    expect(objs[1]).toMatchObject({ x: 0.2, y: 0.4 })
    expect(objs[1].z).toBeUndefined()
    expect(objs[2].z).toBeUndefined()
    expect(objs[3]).toMatchObject({ x: 3, y: -3, z: 1 })
  })
  it('en el mundo: Martín mira el celular, la cámara se acerca, sale la notificación y el papel tiene su plano detalle', () => {
    const mundo = validarMundo3d({
      lugar: 'sala', ancho: 8, largo: 8, alto: 3,
      objetos: [
        { tipo: 'mesa', id: 'mesa', x: 0, y: 0.5 }, { tipo: 'silla', x: 0, y: -0.3 },
        { tipo: 'persona', id: 'martin', x: -1.5, y: -1 },
        { tipo: 'documento', id: 'papel_de_conformidad', x: 0.3, y: 0.5, z: 0.8 },
      ],
      tomas: [
        { camara: { plano: 'medio', sujeto: 'martin' }, acciones: [{ id: 'martin', accion: 'pensar', en: 1, dura: 4 }] },
        { camara: { plano: 'medio', sujeto: 'martin' }, acciones: [] },
      ],
    }, [VOZ1, VOZ2])!
    const [t1, t2] = mundo.tomas
    expect(t1.acciones.some((a) => a.id === 'martin' && a.accion === 'celular')).toBe(true)
    expect(t1.acciones.some((a) => a.accion === 'pensar')).toBe(false)
    expect(t1.grafico?.mensaje).toMatchObject({ de: 'Inmobiliaria' })
    expect((t1.camara.cortes ?? []).some((k) => k.lente === 30)).toBe(true)
    const papel = mundo.objetos.find((o) => o.id === 'papel_de_conformidad')!
    expect(papel.z).toBeUndefined()
    const detalle = (t2.camara.cortes ?? []).find((k) => k.lente === 40 && Math.abs(k.hacia[2] - 0.76) < 0.01)
    expect(detalle).toBeTruthy()
  })

  it('el plano del papel va del lado donde no hay nadie, o no va', () => {
    // Alguien parado al sur de la hoja: la cámara no va de ese lado.
    const lado = ladoLibre([0, 0], [[0, -0.8]])
    expect(lado).not.toBeNull()
    expect(Math.sin(lado!)).toBeGreaterThan(-0.5)
    // Rodeada de gente: sin plano detalle.
    expect(ladoLibre([0, 0], [[0, -0.6], [0, 0.6], [0.6, 0], [-0.6, 0]])).toBeNull()
  })

  it('la caminata que agrega el desglose no pisa la del director', () => {
    const mundo = validarMundo3d({
      lugar: 'sala', ancho: 8, largo: 8,
      objetos: [
        { tipo: 'mesa', id: 'mesa', x: 0.5, y: 0.5 },
        { tipo: 'papeles', id: 'papeles', x: 3, y: -3 },
        { tipo: 'persona', id: 'martin', x: -2.2, y: -0.9 },
      ],
      tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [{ id: 'martin', accion: 'mover', en: 0, dura: 3, hasta: [1.1, 1.3] }] }],
    }, [VOZ2], [], [{ objetos: [], acciones: [{ quien: 'martin', accion: 'mirar', objeto: 'papeles' }] }])!
    const movs = mundo.tomas[0].acciones.filter((a) => a.id === 'martin' && a.accion === 'mover').sort((a, b) => a.en - b.en)
    for (let k = 1; k < movs.length; k++) expect(movs[k].en).toBeGreaterThanOrEqual(movs[k - 1].en + movs[k - 1].dura - 0.05)
  })

  it('el celular de la historia no queda suelto en el cuarto: va en la mano', () => {
    const mundo = validarMundo3d({
      lugar: 'sala', ancho: 8, largo: 8,
      objetos: [{ tipo: 'mesa', id: 'mesa', x: 0.5, y: 0.5 }, { tipo: 'persona', id: 'martin', x: -2.2, y: -0.9 }],
      tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [] }],
    }, [VOZ1], [], [{ objetos: [{ nombre: 'celular', tipo: 'libre' }], acciones: [{ quien: 'martin', accion: 'mirar', objeto: 'celular' }] }])!
    expect(mundo.objetos.some((o) => /celular/.test(o.id ?? ''))).toBe(false)
    expect(mundo.tomas[0].acciones.some((a) => a.accion === 'celular')).toBe(true)
  })
})
