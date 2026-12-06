import { describe, expect, it } from 'vitest'
import { huellaPiezas, leerDesglose, textoDesglose, validarPiezas } from '../../../supabase/functions/_shared/desglose3d'
import { COLORES_3D, leerMundo3d, OBJETOS_3D, posicionEn, racionarEtiquetas, validarEscenario3d, validarMundo3d } from '../../../supabase/functions/_shared/escenas3d-core'

import { DESGLOSE_HELADERA, LOC_HELADERA, MOTO } from './fixtures/historia-heladera'

describe('desglose', () => {
  it('lee objetos, cajas, piezas y acciones de la lista cerrada', () => {
    const d = leerDesglose(DESGLOSE_HELADERA, 4, OBJETOS_3D, COLORES_3D)!
    expect(d).toHaveLength(4)
    expect(d[0].objetos[0]).toMatchObject({ tipo: 'heladera', en_caja: true })
    expect(d[3].objetos[0].piezas).toHaveLength(3)
    expect(d[3].acciones[0]).toMatchObject({ quien: 'chofer', accion: 'chocar', objeto: 'auto', a: 'moto' })
    expect(textoDesglose(d)).toContain('EN SU CAJA')
  })
  it('descarta acciones inventadas y piezas fuera de escala', () => {
    const d = leerDesglose(JSON.stringify({ escenas: [{ acciones: [{ quien: 'x', accion: 'volar' }], objetos: [{ tipo: 'libre', nombre: 'cosa', piezas: [{ an: 90, color: 'fucsia' }] }] }] }), 1, OBJETOS_3D, COLORES_3D)!
    expect(d[0].acciones).toEqual([])
    expect(d[0].objetos[0].piezas![0]).toMatchObject({ an: 3, color: 'gris' })
    expect(validarPiezas('no', COLORES_3D)).toEqual([])
    expect(huellaPiezas(validarPiezas(MOTO, COLORES_3D))[1]).toBeCloseTo(1.8, 1)
  })
})

describe('la historia se ve', () => {
  const d = leerDesglose(DESGLOSE_HELADERA, 4, OBJETOS_3D, COLORES_3D)!
  const crudo = { partes: [
    { lugar: 'sala', objetos: [{ tipo: 'mesa', x: 0.5, y: 1 }, { id: 'martin', tipo: 'persona', x: 0, y: 0 }],
      tomas: [{ camara: { plano: 'general', sujeto: 'martin' } }, { camara: { plano: 'medio', sujeto: 'martin' } }, { camara: { plano: 'medio', sujeto: 'martin' } }] },
    { lugar: 'calle', objetos: [{ tipo: 'calle', x: 0, y: 0, rot: 90 }, { id: 'martin', tipo: 'persona', x: 3, y: 2 }, { id: 'auto', tipo: 'auto', x: -8, y: 0, rot: 90 }],
      tomas: [{ camara: { plano: 'general', sujeto: 'auto' } }] },
  ] }
  const m = validarEscenario3d(crudo, LOC_HELADERA, [], d)!
  const [casa, calle] = m.partes!
  it('la heladera llega en su caja a medida y Martín entra por la puerta con ella', () => {
    const caja = casa.objetos.find((o) => o.contiene === 'heladera')!
    expect(caja.medidas![2]).toBeGreaterThan(1.8)
    expect(casa.objetos.some((o) => o.tipo === 'puerta')).toBe(true)
    const t1 = casa.tomas[0].acciones
    expect(t1.some((a) => a.accion === 'mover' && a.id === 'martin')).toBe(true)
    expect(t1.some((a) => a.accion === 'llevar' && a.objeto === caja.id)).toBe(true)
  })
  it('la desembala, y la heladera rota echa humo mientras Martín niega', () => {
    expect(casa.tomas[1].acciones.some((a) => a.accion === 'desembalar' && a.objeto === 'heladera')).toBe(true)
    expect(casa.tomas[2].acciones.some((a) => a.accion === 'romper' && a.id === 'heladera')).toBe(true)
    expect(casa.tomas[2].acciones.some((a) => a.accion === 'negar' && a.a === 'heladera')).toBe(true)
  })
  it('la moto se fabrica con piezas y el auto la choca', () => {
    const moto = calle.objetos.find((o) => o.tipo === 'libre')!
    expect(moto.piezas).toHaveLength(3)
    const choque = calle.tomas[0].acciones.find((a) => a.accion === 'chocar')!
    expect(choque).toMatchObject({ id: 'auto', a: moto.id })
  })
})

describe('capítulo real de la heladera (06/12/2026)', () => {
  const d = leerDesglose(JSON.stringify({ escenas: [
    { objetos: [{ tipo: 'heladera', nombre: 'heladera', en_caja: true }], acciones: [{ quien: 'protagonista', accion: 'entrar', a: 'casa' }, { quien: 'protagonista', accion: 'llevar', objeto: 'heladera' }] },
    { objetos: [{ tipo: 'cartel', nombre: 'consulta virtual' }], acciones: [{ quien: 'protagonista', accion: 'hablar', a: 'publico' }] },
  ] }), 2, OBJETOS_3D, COLORES_3D)!
  const crudo = { lugar: 'sala', objetos: [
    { id: 'martin', tipo: 'persona', x: 0, y: 0 },
    { id: 'heladera', tipo: 'heladera', x: -3, y: 0.5 },
    { id: 'caja', tipo: 'caja', x: -3, y: 0.5, contiene: 'heladera' },
  ], tomas: [{ camara: { plano: 'general', sujeto: 'martin' } }] }
  const m = validarEscenario3d(crudo, ['Martín entra a su casa con la heladera.', 'Primera consulta virtual sin cargo.'], [], d)!
  it('la caja que pone el director también va a la medida de la heladera', () => {
    const caja = m.objetos.find((o) => o.contiene === 'heladera')!
    expect(caja.medidas![2]).toBeGreaterThan(1.8)
  })
  it('los lugares y el público no son personas, y la consulta virtual no es un cartel', () => {
    const ids = m.objetos.map((o) => o.id)
    expect(ids).not.toContain('casa')
    expect(ids).not.toContain('publico')
    expect(m.objetos.some((o) => o.tipo === 'cartel')).toBe(false)
  })
  it('la toma que la IA no dio sigue al protagonista, no queda con la cámara por defecto', () => {
    const cam = m.tomas[1].camara
    const [x, y] = [m.objetos.find((o) => o.id === 'martin')!.x, m.objetos.find((o) => o.id === 'martin')!.y]
    expect(Math.hypot(cam.desde[0] - x, cam.desde[1] - y)).toBeLessThan(6)
  })
})

describe('fallas del capítulo v3 (06/12/2026)', () => {
  const locs = ['Martín abre la caja: la heladera está rota.', 'Martín llama al comercio y nadie le contesta.']
  it('el abogado no está en la casa de Martín y la cámara va a quien actúa', () => {
    const m = validarMundo3d({ lugar: 'sala', objetos: [
      { id: 'martin', tipo: 'persona', x: 0, y: 0 }, { id: 'abogado', tipo: 'persona', x: 2, y: 1 },
      { id: 'heladera', tipo: 'heladera', x: -2, y: 1 },
    ], tomas: [
      { camara: { plano: 'medio', sujeto: 'heladera' }, acciones: [{ id: 'martin', accion: 'pensar', a: 'heladera', en: 0.5 }] },
      { camara: { plano: 'medio', sujeto: 'abogado' }, acciones: [{ id: 'abogado', accion: 'hablar', a: 'martin', en: 0.5 }] },
    ] }, locs)!
    expect(m.objetos.some((o) => o.id === 'abogado')).toBe(false)
    expect(m.tomas.flatMap((t) => t.acciones).some((a) => a.id === 'abogado')).toBe(false)
    const cam = m.tomas[0].camara
    expect(Math.hypot(cam.hacia[0] - 0, cam.hacia[1] - 0)).toBeLessThan(1.2)
  })
  it('la cámara no sigue a alguien quieto mientras otro actúa', () => {
    const m = validarMundo3d({ lugar: 'estudio', objetos: [
      { id: 'martin', tipo: 'persona', x: 2, y: 0 }, { id: 'abogado', tipo: 'persona', x: -2, y: 0 },
    ], tomas: [{ camara: { plano: 'medio', sujeto: 'abogado' }, acciones: [{ id: 'martin', accion: 'negar', en: 0.4 }] }] }, ['Martín no lo puede creer.'])!
    expect(m.tomas[0].camara.hacia[0]).toBeGreaterThan(1)
  })
  it('una heladera no va en el estudio ni en Defensa del Consumidor', () => {
    for (const lugar of ['estudio', 'espera']) {
      const m = validarMundo3d({ lugar, objetos: [{ id: 'martin', tipo: 'persona', x: 0, y: 0 }, { id: 'heladera', tipo: 'heladera', x: 3, y: 2 }],
        tomas: [] }, ['Puede pedir que le cambien la heladera.'])!
      expect(m.objetos.some((o) => o.tipo === 'heladera')).toBe(false)
    }
  })
  it('la persona está donde camina en cada momento, y la caminata termina dentro de la toma', () => {
    const acc = [{ id: 'abogado', accion: 'mover' as const, en: 1, dura: 2, hasta: [4, 0], ruta: [[2, 0], [4, 0]] }]
    const ini = new Map([['abogado', [0, 0]]])
    expect(posicionEn('abogado', 0.5, acc, ini)).toEqual([0, 0])
    expect(posicionEn('abogado', 2, acc, ini)).toEqual([2, 0])
    expect(posicionEn('abogado', 9, acc, ini)).toEqual([4, 0])
    const m = validarMundo3d({ lugar: 'estudio', objetos: [{ id: 'abogado', tipo: 'persona', x: -4, y: -2 }],
      tomas: [{ camara: { plano: 'medio', sujeto: 'abogado' }, acciones: [{ id: 'abogado', accion: 'mover', hasta: [4, 2], en: 2.4, dura: 5 }] }] }, ['Corto.'])!
    const mov = m.tomas[0].acciones.find((a) => a.accion === 'mover')!
    expect(mov.en + mov.dura).toBeLessThanOrEqual(2.86)
  })
  it('quien camina va hacia la cámara (se le ve la cara) y no se corta mientras camina', () => {
    const larga = 'El abogado revisa el contrato, cruza el estudio hasta la biblioteca y busca la ley que protege a Martín en este caso de garantía.'
    const m = validarMundo3d({ lugar: 'estudio', objetos: [{ id: 'abogado', tipo: 'persona', x: -4, y: -2 }, { id: 'martin', tipo: 'persona', x: -3, y: -3 }],
      tomas: [{ camara: { plano: 'medio', sujeto: 'abogado' }, acciones: [{ id: 'abogado', accion: 'mover', hasta: [3, 2], en: 0.5, dura: 6 }] }] }, [larga])!
    const t = m.tomas[0], mv = t.acciones.find((a) => a.accion === 'mover')!
    const [x0, y0] = [-4, -2], [x1, y1] = mv.hasta!
    const ux = x1 - x0, uy = y1 - y0
    // La cámara queda adelante de la caminata (producto escalar positivo con la dirección), no atrás.
    expect((t.camara.desde[0] - x0) * ux + (t.camara.desde[1] - y0) * uy).toBeGreaterThan(0)
    expect(Math.hypot(t.camara.hacia_final[0] - x1, t.camara.hacia_final[1] - y1)).toBeLessThan(0.5)
    for (const c of t.camara.cortes ?? []) expect(c.en + 0.5 >= mv.en + mv.dura || c.en + 0.5 < mv.en).toBe(true)
  })
  it('en el mostrador, la cámara va del lado de quien llega, en alto, mirando a quien atiende', () => {
    const m = validarMundo3d({ lugar: 'oficina', objetos: [
      { id: 'martin', tipo: 'persona', x: 0, y: 0.7 }, { id: 'empleada', tipo: 'persona', x: 0, y: 3.2, rot: 180 },
      { id: 'mostrador', tipo: 'mostrador', x: 0, y: 2 },
    ], tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [{ id: 'martin', accion: 'entregar', a: 'empleada', en: 0.5 }] }] }, ['Martín entrega la denuncia.'])!
    const c = m.tomas[0].camara
    expect(c.desde[1]).toBeLessThan(0.7)
    expect(c.desde[2]).toBeGreaterThan(1.6)
    expect(c.hacia[1]).toBeGreaterThan(1.5)
  })
  it('etiquetas: solo lo que dice la voz, una por toma, nunca seguidas ni repetidas', () => {
    const m = validarMundo3d({ lugar: 'sala', objetos: [{ id: 'martin', tipo: 'persona', x: 0, y: 0 }], tomas: [
      { etiquetas: [{ texto: 'Reparación', en: 0.5 }, { texto: 'Cuotas', en: 1 }] },
      { etiquetas: [{ texto: 'Cuotas', en: 0.5 }] },
    ] }, ['Las cuotas siguen llegando.', 'Pide la reparación.'])!
    expect(m.tomas[0].etiquetas.map((e) => e.texto)).toEqual(['Cuotas'])
    expect(m.tomas[1].etiquetas).toEqual([])
    const tomas = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({ etiquetas: [{ texto: `T${k}` }] }))
    racionarEtiquetas(tomas)
    expect(tomas.filter((t) => t.etiquetas.length)).toHaveLength(3)
  })
  it('en un capítulo, el protagonista es Martín aunque el director lo llame de otra forma', () => {
    const m = leerMundo3d(JSON.stringify({ lugar: 'sala', objetos: [{ id: 'protagonista', tipo: 'persona', x: 0, y: 0, color: 'azul' }],
      tomas: [{ camara: { plano: 'medio', sujeto: 'protagonista' }, acciones: [{ id: 'protagonista', accion: 'negar', en: 0.5 }] }] }), ['Martín no lo puede creer.'])!
    const p = m.objetos.find((o) => o.tipo === 'persona')!
    expect(p.id).toBe('martin')
    expect(p.color).toBe('celeste')
    expect(m.tomas[0].acciones[0].id).toBe('martin')
  })
  it('mientras empuja la caja, la cámara lo acompaña de costado (no el plano de dos con la caja)', () => {
    const m = validarMundo3d({ lugar: 'sala', ancho: 10, largo: 8, objetos: [
      { id: 'martin', tipo: 'persona', x: -3, y: 2.5 }, { id: 'heladera', tipo: 'heladera', x: -2, y: 2.5 },
      { id: 'caja', tipo: 'caja', x: -2, y: 2.5, contiene: 'heladera' },
    ], tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [
      { id: 'martin', accion: 'llevar', objeto: 'caja', en: 0 }, { id: 'martin', accion: 'mover', hasta: [2, -1], en: 0.2, dura: 4 },
    ] }] }, ['Martín llega a su casa empujando la caja de la heladera nueva, muy contento.'])!
    const c = m.tomas[0].camara
    // La cámara queda a más de 2 m de la línea que recorre (de costado), no detrás ni delante pegada.
    const [ax, ay, bx, by] = [-3, 2.5, 2, -1]
    const dist = Math.abs((by - ay) * c.desde[0] - (bx - ax) * c.desde[1] + bx * ay - by * ax) / Math.hypot(by - ay, bx - ax)
    expect(dist).toBeGreaterThan(2)
  })
  describe('fallas de la v8 (06/12/2026)', () => {
    const sala = () => ({ lugar: 'sala', ancho: 9, largo: 8, objetos: [
      { id: 'sofa', tipo: 'sofa', x: -3, y: 2 }, { id: 'mesa', tipo: 'mesa', x: 2.5, y: 0.5 },
      { id: 'caja_heladera', tipo: 'caja', x: -1.6, y: 3.1, contiene: 'heladera' }, { id: 'heladera', tipo: 'heladera', x: -1.6, y: 3.1 },
      { id: 'martin', tipo: 'persona', x: -2.43, y: 3.39 },
    ] })
    const loc = ['Martín llega a su casa empujando la caja de la heladera, la abre y la saca.', 'Ahí lo ve: la heladera llegó rota.']
    it('contra la pared, la cámara de la caminata con la caja queda de costado y no en su camino', () => {
      const m = validarMundo3d({ ...sala(), tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [
        { id: 'martin', accion: 'llevar', objeto: 'caja_heladera', en: 0, dura: 6 },
        { id: 'martin', accion: 'mover', en: 0.3, dura: 3.2, hasta: [0.5, 0.8] },
        { id: 'caja_heladera', accion: 'desembalar', objeto: 'heladera', en: 4, dura: 2.5 },
        { id: 'heladera', accion: 'abrir', en: 0.2, dura: 1 },
      ] }] }, loc.slice(0, 1))!
      const t = m.tomas[0]
      const [ax, ay, bx, by] = [-2.43, 3.39, 0.5, 0.8]
      const dist = Math.abs((by - ay) * t.camara.desde[0] - (bx - ax) * t.camara.desde[1] + bx * ay - by * ax) / Math.hypot(by - ay, bx - ax)
      expect(dist).toBeGreaterThan(1.5)
      // La heladera no se abre adentro de la caja.
      const abre = t.acciones.find((a) => a.id === 'heladera' && a.accion === 'abrir')
      const des = t.acciones.find((a) => a.accion === 'desembalar')!
      expect(!abre || abre.en >= des.en + des.dura).toBe(true)
    })
    it('quien mira algo no se da vuelta, y el corte lo toma del lado hacia el que mira', () => {
      const m = validarMundo3d({ ...sala(), tomas: [
        { camara: { plano: 'medio', sujeto: 'martin' }, acciones: [{ id: 'martin', accion: 'mover', en: 0, dura: 3, hasta: [0.5, 0.8] }] },
        { camara: { plano: 'medio', sujeto: 'martin' }, acciones: [
          { id: 'martin', accion: 'pensar', a: 'heladera', en: 0.2, dura: 1.8 }, { id: 'martin', accion: 'girar', valor: 180, en: 0.2, dura: 0.8 },
          { id: 'martin', accion: 'cabizbajo', en: 2.2, dura: 3 },
        ] },
      ] }, ['Martín cruza el living hasta la mesa.', 'Ahí lo ve: la heladera llegó rota y no enfría para nada, una lástima.'])!
      expect(m.tomas[1].acciones.some((a) => a.accion === 'girar')).toBe(false)
    })
    it('en una caminata larga por la calle, la cámara lo acompaña en paralelo', () => {
      const m = validarMundo3d({ lugar: 'calle', ancho: 40, largo: 60, objetos: [{ id: 'martin', tipo: 'persona', x: -12, y: 3 }],
        tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [{ id: 'martin', accion: 'mover', en: 0.5, dura: 7, hasta: [8, 3] }] }] },
        ['Martín camina hasta la oficina de Defensa del Consumidor con la denuncia.'])!
      const c = m.tomas[0].camara
      expect(Math.hypot(c.desde[0] - -12, c.desde[1] - 3)).toBeLessThan(6)
      expect(Math.hypot(c.hasta[0] - 8, c.hasta[1] - 3)).toBeLessThan(6)
    })
    it('quien se acerca a hablar queda a distancia de charla aunque haya un escritorio, y dos caminatas en desorden terminan en la última', () => {
      const m = validarMundo3d({ lugar: 'estudio', ancho: 10, largo: 8, objetos: [
        { id: 'escritorio', tipo: 'escritorio', x: 0, y: 1.5 }, { id: 'abogado', tipo: 'persona', x: 0.6, y: 2.4 }, { id: 'martin', tipo: 'persona', x: -1.2, y: 0.6 },
      ], tomas: [
        { camara: { plano: 'medio', sujeto: 'abogado' }, acciones: [{ id: 'abogado', accion: 'mover', en: 0, dura: 3, hasta: [-0.7, 0.76] }, { id: 'abogado', accion: 'hablar', a: 'martin', en: 3.2, dura: 1.8 }] },
        { camara: { plano: 'medio', sujeto: 'martin' }, acciones: [
          { id: 'martin', accion: 'mover', en: 3, dura: 2, hasta: [-3, -2] }, { id: 'martin', accion: 'mover', en: 0.2, dura: 2, hasta: [-3.5, 2] },
        ] },
      ] }, ['El abogado se acerca y le explica todo a Martín con calma.', 'Martín da unas vueltas por el estudio pensando qué hacer.'])!
      const ab = m.tomas[0].acciones.filter((a) => a.id === 'abogado' && a.accion === 'mover').pop()!
      expect(Math.hypot(ab.hasta![0] - -1.2, ab.hasta![1] - 0.6)).toBeGreaterThan(0.7)
      const ult = m.tomas[1].acciones.filter((a) => a.id === 'martin' && a.accion === 'mover').pop()!
      expect(ult.en).toBeGreaterThan(1)
    })
    it('la cámara de la caminata no queda pegada a la gente que espera en el banco', () => {
      const m = validarMundo3d({ lugar: 'espera', ancho: 12, largo: 9, objetos: [
        { id: 'mostrador', tipo: 'mostrador', x: 0, y: 2.5 }, { tipo: 'banco', x: 3.5, y: -1 }, { tipo: 'persona_sentada', x: 3.5, y: -1 },
        { id: 'martin', tipo: 'persona', x: -5.3, y: -4 },
      ], tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [{ id: 'martin', accion: 'mover', en: 0, dura: 6, hasta: [0, 1.4] }] }] },
      ['Martín llega a la oficina de Defensa del Consumidor y va hasta el mostrador.'])!
      const c = m.tomas[0].camara
      for (const q of [c.desde, c.hasta]) expect(Math.hypot(q[0] - 3.5, q[1] - -1)).toBeGreaterThan(1)
    })
  })
  describe('control final de caras (06/12/2026)', () => {
    const angulo = (c: number[], p: number[], rot: number) => {
      const r = (rot * Math.PI) / 180, mira = Math.atan2(-Math.cos(r), Math.sin(r)), a = Math.atan2(c[1] - p[1], c[0] - p[0])
      return (Math.abs(Math.atan2(Math.sin(a - mira), Math.cos(a - mira))) * 180) / Math.PI
    }
    const corta = (c: number[], p: number[], o: number[], radio: number) => {
      for (let t = 0.15; t <= 0.86; t += 0.05) if (Math.hypot(c[0] + (p[0] - c[0]) * t - o[0], c[1] + (p[1] - c[1]) * t - o[1]) < radio) return true
      return false
    }
    it('ninguna cámara queda con la heladera entre ella y Martín', () => {
      const m = validarMundo3d({ lugar: 'sala', ancho: 9, largo: 8, objetos: [
        { id: 'heladera', tipo: 'heladera', x: 0, y: -1.3 }, { id: 'martin', tipo: 'persona', x: 0, y: 0 },
      ], tomas: [{ camara: { plano: 'medio', sujeto: 'martin', lado: 'frente' }, acciones: [{ id: 'martin', accion: 'cabizbajo', en: 0.3, dura: 3 }] }] },
      ['Martín mira la cuenta y no lo puede creer, otra vez la misma cuota de siempre.'])!
      for (const c of [m.tomas[0].camara, ...(m.tomas[0].camara.cortes ?? [])]) expect(corta(c.desde, [0, 0], [0, -1.3], 0.35)).toBe(false)
    })
    it('si mira la heladera, la cámara no queda a su espalda', () => {
      const m = validarMundo3d({ lugar: 'sala', ancho: 9, largo: 8, objetos: [
        { id: 'heladera', tipo: 'heladera', x: 0, y: 3.2 }, { id: 'martin', tipo: 'persona', x: 0, y: 1.6 },
      ], tomas: [{ camara: { plano: 'medio', sujeto: 'martin', lado: 'frente' }, acciones: [
        { id: 'martin', accion: 'pensar', a: 'heladera', en: 0.2, dura: 1.8 }, { id: 'martin', accion: 'negar', a: 'heladera', en: 2.2, dura: 2 },
      ] }] }, ['Martín mira la heladera rota y no entiende cómo puede ser, recién llegada a su casa.'])!
      const cortes = m.tomas[0].camara.cortes ?? []
      // Mira hacia +y (rot 180): los cortes lo toman desde adelante, a menos de 110° de su mirada.
      for (const c of cortes) expect(angulo(c.desde, [0, 1.6], 180)).toBeLessThanOrEqual(111)
    })
    it('con dos caminatas en una toma, la segunda tiene su corte y el gesto al llegar se ve de frente', () => {
      const m = validarMundo3d({ lugar: 'espera', ancho: 12, largo: 9, objetos: [
        { id: 'mostrador', tipo: 'mostrador', x: 2.5, y: 2.6 }, { id: 'empleado', tipo: 'persona', x: 2.5, y: 3.5, rot: 180 },
        { id: 'mesa', tipo: 'mesa', x: 0, y: 0.5 }, { id: 'reclamo', tipo: 'papeles', x: -0.6, y: 3.1 }, { id: 'martin', tipo: 'persona', x: -1.5, y: 3.1, rot: 180 },
      ], tomas: [{ camara: { plano: 'medio', sujeto: 'martin' }, acciones: [
        { id: 'martin', accion: 'mover', en: 0, dura: 3.6, hasta: [0, -0.3] }, { id: 'martin', accion: 'firmar', en: 3.7, dura: 1.4 },
        { id: 'martin', accion: 'mover', en: 5.2, dura: 2.7, hasta: [2.5, 1.6] }, { id: 'martin', accion: 'entregar', a: 'empleado', en: 8.2, dura: 2 },
      ] }] }, ['Primero, Martín escribe el reclamo, lo firma con calma y después va hasta el mostrador de la oficina para entregárselo en mano al empleado que lo atiende, que lo recibe y le pone el sello de entrada en la copia.'])!
      const t = m.tomas[0]
      const cortes = t.camara.cortes ?? []
      const segunda = t.acciones.filter((a) => a.accion === 'mover')[1]
      expect(cortes.some((k) => Math.abs(k.en - segunda.en) < 0.9)).toBe(true)
      const entrega = t.acciones.find((a) => a.accion === 'entregar')!
      const alGesto = [...cortes].reverse().find((k) => k.en <= entrega.en + 0.6)!
      // La cámara del gesto queda del lado del empleado (+y) o de costado, no detrás de Martín (y menor que la suya).
      expect(alGesto.desde[1]).toBeGreaterThan(segunda.hasta![1] - 0.5)
    })
  })
})