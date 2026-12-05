import { describe, expect, it } from 'vitest'
import {
  esCapituloMartin,
  direccionDeToma,
  ESCENARIO_SYSTEM, camaraDePlano, etiquetaFiel, leerMundo3d, textoSeguro, validarMundo3d,
  validarGrafico, accionConSentido, validarEscenario3d, numerosDichos,
} from '../../../supabase/functions/_shared/escenas3d-core'

const locuciones = ['Te despidieron sin causa después de 5 años.', 'La ley te da una indemnización.']
const base = {
  lugar: 'calle', ancho: 40, largo: 60, cielo: 'celeste',
  objetos: [
    { tipo: 'calle', x: 0, y: 0, rot: 90 },
    { id: 'tribunales', tipo: 'edificio', x: 0, y: 9, pisos: 5, frente: 12, texto: 'Tribunales' },
    { id: 'martin', tipo: 'persona', x: -1.5, y: 4.6, color: 'azul' },
    { id: 'balanza', tipo: 'balanza', x: -4, y: 4.5 },
  ],
  tomas: [
    {
      camara: { desde: [0, -12, 3], hacia: [0, 8, 5], hasta: [0, -4, 2], hacia_final: [0, 6, 3], lente: 28 },
      acciones: [{ id: 'balanza', accion: 'inclinar', valor: 15, en: 1, dura: 1.2 }],
      etiquetas: [{ texto: '5 años', id: 'martin', en: 0.5 }],
    },
    { camara: { desde: [-6, 0, 1.7], hacia: [-2, 5, 1.4] }, etiquetas: [{ texto: 'US$ 4.000', id: 'martin' }] },
  ],
}

describe('validarMundo3d', () => {
  it('acepta un mundo bien escrito, con una toma por escena', () => {
    const m = validarMundo3d(base, locuciones)!
    expect(m.lugar).toBe('calle')
    expect(m.objetos).toHaveLength(4)
    expect(m.tomas).toHaveLength(2)
    expect(m.tomas[0].acciones[0].accion).toBe('inclinar')
  })

  it('descarta lo que no está en las listas (nada de código) y lo que no va en el lugar', () => {
    expect(validarMundo3d({ ...base, lugar: 'import os' }, locuciones)).toBeNull()
    const m = validarMundo3d({ ...base, objetos: [...base.objetos, { tipo: '__import__' }, { tipo: 'estrado' }, { tipo: 'persona', color: 'chartreuse' }] }, locuciones)!
    expect(m.objetos.map((o) => o.tipo)).toEqual(['calle', 'edificio', 'persona', 'balanza', 'persona'])
    expect(m.objetos[4].color).toBeUndefined()
  })

  it('las etiquetas no inventan cifras', () => {
    const m = validarMundo3d(base, locuciones)!
    expect(m.tomas[0].etiquetas.map((e) => e.texto)).toEqual(['5 años'])
    expect(m.tomas[1].etiquetas).toHaveLength(0) // US$ 4.000 no lo dice la voz
    expect(etiquetaFiel('1.500', 'cobrás 1500 pesos')).toBe(true)
  })

  it('acciones solo sobre objetos con id', () => {
    const tomas = [{ ...base.tomas[0], acciones: [{ id: 'nadie', accion: 'partir' }, { id: 'tribunales', accion: 'volar' }] }, base.tomas[1]]
    expect(validarMundo3d({ ...base, tomas }, locuciones)!.tomas[0].acciones).toHaveLength(0)
  })

  it('acota posiciones y cámara; si la cámara no se mueve, le da un acercamiento', () => {
    const adentro = {
      lugar: 'tribunal', objetos: [{ tipo: 'mesa', x: 99, y: -99 }, { tipo: 'ventana', pared: 'oeste', x: 6 }],
      tomas: [{ camara: { desde: [0, -50, 30], hacia: [0, 6, 1.4], hasta: [0, -50, 30], hacia_final: [0, 6, 1.4] } }],
    }
    const m = validarMundo3d(adentro, ['Hola.'])!
    expect(m.objetos[0].x).toBeLessThanOrEqual(4.7)
    expect(m.objetos[1].x).toBe(6)
    expect(m.tomas[0].camara.desde[2]).toBeLessThanOrEqual(4.2)
    expect(Math.abs(m.tomas[0].camara.hasta[1] - m.tomas[0].camara.desde[1])).toBeGreaterThan(1)
  })

  it('si no hay personas, suma un protagonista', () => {
    const m = validarMundo3d({ lugar: 'estudio', objetos: [{ tipo: 'mesa', x: 0, y: 2 }] }, ['Hola.'])!
    expect(m.objetos.filter((o) => o.tipo === 'persona')).toHaveLength(1)
    expect(validarMundo3d(base, locuciones)!.objetos.filter((o) => o.tipo === 'persona')).toHaveLength(1)
  })

  it('sin objetos no sirve; tomas que faltan van con la cámara por defecto', () => {
    expect(validarMundo3d({ ...base, objetos: [] }, locuciones)).toBeNull()
    expect(validarMundo3d({ ...base, tomas: [] }, locuciones)!.tomas).toHaveLength(2)
  })
})

describe('planos', () => {
  it('primer plano de frente: la cámara queda delante del personaje, a la altura de la cara', () => {
    const c = camaraDePlano({ x: 1, y: 5 }, 'primer_plano', 'frente', 'acercar')
    expect(c.hacia).toEqual([1, 5, 1.45])
    expect(c.desde[1]).toBeLessThan(5)
    expect(Math.abs(c.desde[0] - 1)).toBeLessThan(0.01)
    expect(c.lente).toBe(40)
    expect(Math.hypot(c.hasta[0] - 1, c.hasta[1] - 5)).toBeLessThan(Math.hypot(c.desde[0] - 1, c.desde[1] - 5))
  })
  it('la IA puede pedir planos y el mundo los convierte en coordenadas', () => {
    const tomas = [{ camara: { plano: 'medio', sujeto: 'martin', lado: 'izquierda', movimiento: 'lateral' } }, { camara: { plano: 'detalle', sujeto: 'balanza' } }]
    const m = validarMundo3d({ ...base, tomas }, ['Uno.', 'Dos.', 'Tres.'])!
    expect(m.tomas[0].camara.hacia).toEqual([-1.5, 4.6, 1.3])
    expect(m.tomas[0].camara.lente).toBe(35)
    expect(m.tomas[1].camara.hacia[2]).toBe(1.3) // la balanza: a la altura de los platos y la cruz
  })
})

describe('dirección', () => {
  it('el video lo cuentan las personas: nunca dos tomas seguidas de objetos ni la primera', () => {
    const tomas = ['balanza', 'balanza', 'balanza', 'balanza', 'martin', 'balanza'].map((sujeto) => ({ camara: { plano: 'detalle', sujeto } }))
    const m = validarMundo3d({ ...base, tomas }, ['a.', 'b.', 'c.', 'd.', 'e.', 'f.'])!
    const deObjeto = m.tomas.map((t) => t.camara.hacia[0] === -4) // la balanza está en x = -4
    // Desde el 05/12/2026 ninguna toma queda solo sobre un objeto (se veían vacías).
    expect(deObjeto.filter(Boolean)).toHaveLength(0)
  })
})

describe('encuadre en interiores', () => {
  it('si de frente la cámara queda fuera del cuarto, busca otro lado o se acerca, pero siempre adentro', () => {
    const m = validarMundo3d({
      lugar: 'estudio',
      objetos: [{ id: 'ana', tipo: 'persona', x: 0, y: -3.2 }, { id: 'cuadro', tipo: 'cuadro', pared: 'oeste', x: 1 }],
      tomas: [{ camara: { plano: 'medio', sujeto: 'ana' } }, { camara: { plano: 'detalle', sujeto: 'cuadro' } }],
    }, ['Uno.', 'Dos.', 'Tres.'])!
    for (const t of m.tomas) {
      expect(Math.abs(t.camara.desde[0])).toBeLessThanOrEqual(2.7)
      expect(Math.abs(t.camara.desde[1])).toBeLessThanOrEqual(3.2)
    }
    // El detalle del cuadro pasa a la persona: ninguna toma queda solo sobre un objeto.
    expect(m.tomas[1].camara.hacia[1]).toBeCloseTo(-3.2, 0)
  })
})

describe('textos', () => {
  it('textoSeguro saca lo que parece código', () => {
    expect(textoSeguro('Mesa <b>de"; entradas')).toBe('Mesa bde entradas')
    expect(textoSeguro('x'.repeat(40))).toHaveLength(24)
  })
  it('leerMundo3d lee JSON y rechaza lo roto', () => {
    expect(leerMundo3d(JSON.stringify(base), locuciones)?.lugar).toBe('calle')
    expect(leerMundo3d('no', locuciones)).toBeNull()
    expect(ESCENARIO_SYSTEM).toMatch(/SOLO JSON/)
  })
})

describe('validarGrafico', () => {
  const voz = 'Te corresponde un mes de sueldo por cada año trabajado, según el artículo 245.'
  const fuentes = ['Ley 20.744 art. 245']
  it('deja titular, palabra destacada, cifra dicha y fuente de la lista', () => {
    expect(validarGrafico({ titular: 'Lo que te corresponde', destacar: 'corresponde', cifra: '245', detalle: 'el artículo', fuente: 'ley 20.744 art. 245' }, voz, fuentes))
      .toEqual({ titular: 'Lo que te corresponde', destacar: 'corresponde', cifra: '245', detalle: 'el artículo', fuente: 'Ley 20.744 art. 245' })
  })
  it('descarta cifras que la voz no dice y fuentes inventadas', () => {
    expect(validarGrafico({ titular: 'Despido', cifra: '30 días', fuente: 'Ley 99.999' }, voz, fuentes)).toEqual({ titular: 'Despido' })
    expect(validarGrafico({ cifra: '50%' }, voz, fuentes)).toBeNull()
  })
  it('la palabra destacada tiene que estar en el titular', () => {
    expect(validarGrafico({ titular: 'Despido sin causa', destacar: 'preaviso' }, voz)).toEqual({ titular: 'Despido sin causa' })
  })
})

describe('acciones con sentido', () => {
  it('descarta lo simbólico sin explicación', () => {
    expect(accionConSentido('partir', 'cartel_pared')).toBe(false)
    expect(accionConSentido('saltar', 'papeles')).toBe(false)
    expect(accionConSentido('inclinar', 'documento')).toBe(false)
    expect(accionConSentido('saltar', 'persona')).toBe(true)
    expect(accionConSentido('aparecer', 'moneda')).toBe(true)
    expect(accionConSentido('partir', 'caja')).toBe(true)
  })
})

describe('cámara que acompaña', () => {
  it('si el sujeto camina, la cámara termina mirándolo donde llega', () => {
    const tomas = [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [{ id: 'martin', accion: 'mover', hasta: [2, 4.6], en: 0, dura: 2 }] }]
    const m = validarMundo3d({ ...base, tomas }, ['Martín camina.'])!
    expect(m.tomas[0].camara.hacia_final[0]).toBeCloseTo(2, 1)
  })
})

describe('personajes sin encimarse', () => {
  it('quien camina hasta otro se frena a un metro', () => {
    const objetos = [{ id: 'laura', tipo: 'persona', x: 0, y: 0 }, { id: 'abogado', tipo: 'persona', x: 3, y: 0 }]
    const tomas = [{ camara: { plano: 'medio', sujeto: 'abogado' }, acciones: [{ id: 'abogado', accion: 'mover', hasta: [0, 0], en: 0, dura: 2 }] }]
    const m = validarMundo3d({ lugar: 'estudio', objetos, tomas }, ['El abogado se acerca.'])!
    const h = m.tomas[0].acciones[0].hasta!
    expect(Math.hypot(h[0], h[1])).toBeGreaterThanOrEqual(1)
  })
})

describe('gestos, cifras que se ven y cortes', () => {
  const objetos = [
    { id: 'jefe', tipo: 'persona', x: -0.8, y: 0, rot: 35 },
    { id: 'martin', tipo: 'persona', x: 0.8, y: 0, rot: -35 },
    { id: 'caja', tipo: 'caja', x: 1.5, y: 0.5 },
    { id: 'abogado', tipo: 'persona', x: 2, y: 2, color: 'rojo', pelo: 'rubio' },
  ]
  const voz = 'Un día tu jefe te dice que estás despedido y te tenés que ir con tus cosas.'
  it('el jefe grita, se gira hacia el empleado y el globo queda; un gesto en un objeto no', () => {
    const tomas = [{ camara: { plano: 'medio', sujeto: 'jefe' }, acciones: [
      { id: 'jefe', accion: 'gritar', a: 'martin', dice: '¡Estás despedido!', en: 0.4, dura: 2 },
      { id: 'caja', accion: 'gritar' },
    ] }]
    const m = validarMundo3d({ lugar: 'oficina', objetos, tomas }, [voz])!
    expect(m.tomas[0].acciones).toHaveLength(1)
    expect(m.tomas[0].acciones[0]).toMatchObject({ accion: 'gritar', a: 'martin', dice: '¡Estás despedido!' })
  })
  it('cortes: al que grita y a quien recibe el grito', () => {
    const tomas = [{ camara: { plano: 'general', sujeto: 'martin' }, acciones: [{ id: 'jefe', accion: 'gritar', a: 'martin', en: 1.5, dura: 2 }] }]
    const m = validarMundo3d({ lugar: 'oficina', objetos, tomas }, [voz])!
    const cortes = m.tomas[0].camara.cortes!
    expect(cortes.length).toBeGreaterThanOrEqual(1)
    expect(cortes[0].en).toBe(1.5)
    expect(cortes[0].hacia[0]).toBeCloseTo(-0.8, 1) // mira al jefe
  })
  it('llevar: solo una caja, documento o papeles, y dura lo que camina', () => {
    const tomas = [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [
      { id: 'martin', accion: 'mover', hasta: [0.8, -2], en: 1, dura: 2.5 },
      { id: 'martin', accion: 'llevar', objeto: 'caja', en: 0.5, dura: 1 },
    ] }]
    const m = validarMundo3d({ lugar: 'oficina', objetos, tomas }, [voz])!
    expect(m.tomas[0].acciones[0].accion).toBe('llevar') // los gestos primero
    expect(m.tomas[0].acciones[0].dura).toBeGreaterThanOrEqual(3)
  })
  it('el abogado del estudio es siempre el mismo', () => {
    const m = validarMundo3d({ lugar: 'oficina', objetos }, [voz])!
    expect(m.objetos.find((o) => o.id === 'abogado')).toMatchObject({ color: 'navy', pelo: 'rubio' })
  })
  it('Martín, el de la serie, se ve igual en todos los capítulos', () => {
    const conMartin = [{ id: 'martin', tipo: 'persona', x: 0, y: 0, color: 'rojo', pelo: 'gris', piel: 'oscura' }]
    const m = validarMundo3d({ lugar: 'oficina', objetos: conMartin }, [voz])!
    const martin = m.objetos.find((o) => o.id === 'martin')!
    expect(martin).toMatchObject({ color: 'celeste', pelo: 'castano' })
    expect(martin.piel).toBeUndefined()
    expect(esCapituloMartin(['Martín llega al estudio con el telegrama.'])).toBe(true)
    expect(esCapituloMartin(['Laura consulta por su despido.'])).toBe(false)
  })
  it('plata: la cifra y la cuenta con montos dichos en palabras', () => {
    const v1 = 'Si cobraba un millón de pesos por mes, seis años son seis millones.'
    expect(validarGrafico({ cifra: '$6.000.000', visual: 'plata', cuenta: ['$1.000.000 x 6 años'] }, v1))
      .toEqual({ cifra: '$6.000.000', visual: 'plata', cuenta: ['$1.000.000 x 6 años'] })
    const v2 = 'Más dos meses de preaviso: dos millones más. En total, ocho millones.'
    expect(validarGrafico({ cifra: '$8.000.000', visual: 'plata', cuenta: ['$6.000.000', '+ $1.000.000 x 2 meses'] }, v2, [], v1))
      .toEqual({ cifra: '$8.000.000', visual: 'plata', cuenta: ['$6.000.000', '+ $1.000.000 x 2 meses'] })
    // Un monto que nadie dijo no entra.
    expect(validarGrafico({ cifra: '$9.000.000', visual: 'plata' }, v2, [], v1)).toBeNull()
    expect(validarGrafico({ cifra: '$8.000.000', visual: 'plata', cuenta: ['$1.500.000 x 2'] }, v2, [], v1)).toEqual({ cifra: '$8.000.000', visual: 'plata' })
  })
  it('un 1 suelto no es una cifra', () => {
    expect(validarGrafico({ titular: 'Escribinos', cifra: '1 consulta' }, 'La primera consulta es virtual y sin cargo, una consulta.')).toEqual({ titular: 'Escribinos' })
  })
  it('lee números en palabras', () => {
    expect([...numerosDichos('treinta y cinco días, dos millones quinientos mil pesos y ciento veinte')])
      .toEqual(expect.arrayContaining(['35', '2500000', '120']))
  })
  it('billetes: tantos como dice la voz', () => {
    const v = 'Te corresponde un sueldo por cada año: con 5 años, 5 sueldos.'
    expect(validarGrafico({ cifra: '5 sueldos', visual: 'billetes', cantidad: 5 }, v)).toMatchObject({ visual: 'billetes', cantidad: 5 })
    expect(validarGrafico({ cifra: '5 sueldos', visual: 'billetes', cantidad: 9 }, v)).toEqual({ cifra: '5 sueldos' })
  })
})

describe('cámara despejada', () => {
  it('no queda metida en el escritorio ni con la balanza en el medio', () => {
    const objetos = [
      { id: 'escritorio', tipo: 'escritorio', x: 0, y: 3 }, { id: 'balanza', tipo: 'balanza', x: 0, y: 2.6, escala: 1.2 },
      { id: 'lampara', tipo: 'lampara', x: 0, y: 1 },
      { id: 'abogado', tipo: 'persona', x: 2.5, y: 1.2 }, { id: 'martin', tipo: 'persona', x: -1.5, y: 1.2 },
    ]
    const tomas = [{ camara: { plano: 'primer_plano', sujeto: 'abogado', lado: 'izquierda' }, acciones: [{ id: 'abogado', accion: 'hablar', a: 'martin', en: 0, dura: 2 }] }]
    const m = validarMundo3d({ lugar: 'estudio', ancho: 14, largo: 14, objetos, tomas }, ['El abogado le explica a Martín qué le corresponde por los años trabajados.'])!
    const camaras = [m.tomas[0].camara, ...(m.tomas[0].camara.cortes ?? [])]
    for (const c of camaras) for (const p of [c.desde, c.hasta]) expect(Math.hypot(p[0], p[1] - 3)).toBeGreaterThan(1.2)
  })
})

describe('validarEscenario3d', () => {
  const tres = ['Martín trabaja hace seis años en una fábrica.', 'Un lunes el jefe le grita que está despedido.', 'Martín va al estudio y el abogado le explica qué le corresponde.']
  const oficina = {
    lugar: 'oficina', objetos: [
      { id: 'pedro', tipo: 'persona', x: -0.8, y: 0, color: 'verde', pelo: 'rubio' },
      { id: 'jefe', tipo: 'persona', x: 0.8, y: 0, color: 'gris' },
      { tipo: 'escritorio', x: 0, y: 2 },
    ],
    tomas: [
      { camara: { plano: 'general', sujeto: 'pedro' } },
      { camara: { plano: 'medio', sujeto: 'jefe' }, acciones: [{ id: 'jefe', accion: 'gritar', a: 'pedro', en: 0.3, dura: 2 }] },
    ],
  }
  const estudio = {
    lugar: 'estudio', objetos: [
      { id: 'pedro', tipo: 'persona', x: -0.7, y: 0.5, color: 'rojo' },
      { id: 'abogado', tipo: 'persona', x: 0.7, y: 0.5 },
    ],
    tomas: [{ camara: { plano: 'medio', sujeto: 'abogado', con: 'pedro' } }],
  }
  it('reparte las escenas entre los lugares y junta las tomas en orden', () => {
    const m = validarEscenario3d({ partes: [oficina, estudio] }, tres)!
    expect(m.partes!.map((p) => p.lugar)).toEqual(['oficina', 'estudio'])
    expect(m.partes!.map((p) => p.tomas.length)).toEqual([2, 1])
    expect(m.tomas).toHaveLength(3)
    expect(m.lugar).toBe('oficina')
  })
  it('el protagonista mantiene la ropa del primer lugar', () => {
    const m = validarEscenario3d({ partes: [oficina, estudio] }, tres)!
    const enEstudio = m.partes![1].objetos.find((o) => o.id === 'pedro')!
    expect(enEstudio.color).toBe('verde')
    // Rubio es solo el abogado (como Marco): el resto pasa a castaño.
    expect(enEstudio.pelo).toBe('castano')
  })
  it('ajusta las tomas si no suman las escenas', () => {
    const m = validarEscenario3d({ partes: [oficina, { ...estudio, tomas: [...estudio.tomas, ...estudio.tomas] }] }, tres)!
    expect(m.tomas).toHaveLength(3)
    expect(m.partes!.reduce((n, p) => n + p.tomas.length, 0)).toBe(3)
  })
  it('un solo lugar sigue funcionando como antes', () => {
    const m = validarEscenario3d(oficina, tres.slice(0, 2))!
    expect(m.partes).toBeUndefined()
    expect(m.tomas).toHaveLength(2)
  })
  it('en una charla la cámara ve a los dos (plano de dos)', () => {
    const m = validarEscenario3d({ partes: [oficina, estudio] }, tres)!
    const c = m.partes![1].tomas[0].camara
    // La cámara mira al punto medio entre los dos y queda del lado de la entrada (sur).
    expect(Math.abs(c.hacia[0])).toBeLessThan(0.05)
    expect(c.desde[1]).toBeLessThan(0.5)
    const grito = m.partes![0].tomas[1].camara
    expect(Math.abs(grito.hacia[0])).toBeLessThan(0.05)
  })
})

describe('direccionDeToma (manifiesto, fase 2)', () => {
  it('saca intención, foco, emociones y miradas de los gestos', () => {
    const d = direccionDeToma({
      camara: { desde: [0, -3, 1.6], hacia: [0, 0, 1.4], hasta: [0, -3, 1.6], hacia_final: [0, 0, 1.4], lente: 35 },
      acciones: [
        { id: 'jefe', accion: 'gritar', a: 'martin', en: 0.3, dura: 2 },
        { id: 'martin', accion: 'cabizbajo', en: 1, dura: 2 },
      ],
      etiquetas: [],
    })
    expect(d.intencion).toBe('conflicto')
    expect(d.foco).toBe('jefe')
    expect(d.emociones).toEqual({ jefe: 'enojo', martin: 'abatimiento' })
    expect(d.miradas).toEqual([{ quien: 'jefe', a: 'martin' }])
    expect(d.recurso).toMatch(/^plano medio de dos/)
    expect(d.validadores).toContain('camara_libre')
  })
  it('sin acciones, la toma muestra el lugar', () => {
    const d = direccionDeToma({ camara: { desde: [0, 0, 0], hacia: [0, 1, 0], hasta: [0, 0, 0], hacia_final: [0, 1, 0], lente: 24 }, acciones: [], etiquetas: [] })
    expect(d.intencion).toBe('mostrar el lugar')
    expect(d.foco).toBeNull()
  })
})
