import { describe, expect, it } from 'vitest'
import { criterioDeCorrecciones, editarAMano, guionComoTexto, lineasGuion, pedidoDeCambio, reemplazosDe, versionCompleta } from '../../../supabase/functions/_shared/guion-video'

const guion = () => ({
  titulo: 'A Martín le llegó la heladera rota',
  escenas: [
    { locucion: 'Martín compró una heladera y le llegó rota.', prompt: 'a' },
    { locucion: 'Llama al comercio y nadie contesta.' },
    { locucion: 'Hacé el reclamo en Defensa del Consumidor.' },
  ],
  caption: 'Si te llegó algo roto, tenés derechos.',
  hashtags: '#consumidor',
  por_que: 'Que sepan que pueden reclamar por un producto fallado.',
})

describe('guion de video antes de producir', () => {
  it('el aviso muestra objetivo, frase central y cada escena numerada', () => {
    const l = lineasGuion(guion(), { frase_central: 'Lo roto se repara, se cambia o se devuelve.', version: 2 }).join('\n')
    expect(l).toContain('Objetivo: Que sepan')
    expect(l).toContain('Frase central: Lo roto')
    expect(l).toContain('1. Martín compró')
    expect(l).toContain('3. Hacé el reclamo')
    expect(l).toContain('versión 2')
  })
  it('lee reemplazos en sus tres formas', () => {
    expect(reemplazosDe('nadie contesta → no le contestan\ncambiá comercio por negocio\nsacá rota')).toEqual([
      { viejo: 'nadie contesta', nuevo: 'no le contestan' }, { viejo: 'comercio', nuevo: 'negocio' }, { viejo: 'rota', nuevo: '' },
    ])
    expect(reemplazosDe('y tranqui, si Defensa del Consumidor no funciona, iniciamos un juicio')).toEqual([])
  })
  it('aplica los reemplazos a mano y avisa lo que no encontró', () => {
    const r = editarAMano(guion(), 'nadie contesta → no le contestan\nlavarropas → secarropas')!
    expect(r.guion.escenas[1].locucion).toBe('Llama al comercio y no le contestan.')
    expect(r.noEncontrado).toEqual(['lavarropas'])
    expect(r.guion.escenas[0].prompt).toBe('a')
  })
  it('toma el texto entero de «Editar yo» y conserva lo demás de cada escena', () => {
    const texto = guionComoTexto(guion()).replace('Hacé el reclamo en Defensa del Consumidor.', 'Reclamá en Defensa del Consumidor y, si no alcanza, vamos por daños y perjuicios.')
    const g = versionCompleta(guion(), texto)!
    expect(g.escenas[2].locucion).toContain('daños y perjuicios')
    expect(g.escenas[0].prompt).toBe('a')
    expect(editarAMano(guion(), texto)!.resumen).toContain('tu versión')
  })
  it('un pedido libre no es edición a mano: va a la IA con el guion actual', () => {
    const pedido = 'Agregá que si Defensa del Consumidor no funciona, iniciamos un proceso de daños y perjuicios para recuperar la plata'
    expect(editarAMano(guion(), pedido)).toBeNull()
    expect(pedidoDeCambio(guion(), pedido)).toContain('daños y perjuicios')
    expect(pedidoDeCambio(guion(), pedido)).toContain('Llama al comercio')
  })
  it('las correcciones anteriores llegan al guionista como criterio, las nuevas primero y sin repetir', () => {
    const c = criterioDeCorrecciones([
      { titulo: 'La heladera', correcciones: [
        { texto: 'Si Defensa del Consumidor no funciona, iniciamos un juicio por daños y perjuicios', manual: false, at: '2026-12-06T10:00:00Z' },
        { texto: 'nadie contesta → no le contestan', manual: true, at: '2026-12-05T10:00:00Z' },
      ] },
      { titulo: 'El despido', correcciones: [{ texto: 'si defensa del consumidor no funciona, iniciamos un juicio por daños y perjuicios', manual: false, at: '2026-12-01T10:00:00Z' }] },
    ])
    expect(c).toContain('Criterio del estudio')
    expect(c.indexOf('daños')).toBeLessThan(c.indexOf('no le contestan'))
    expect(c.match(/daños y perjuicios/gi)).toHaveLength(1)
    expect(c).toContain('(lo cambió a mano)')
    expect(criterioDeCorrecciones([])).toBe('')
  })
  it('las indicaciones por parte («queda igual», «blabla») van a la IA, no se copian literal', () => {
    const marco = '1- el alquiler sube más de lo pactado\n2- le piden que firme. Martín duda… blabla\n3- queda igual, no quiere quedar mal'
    expect(editarAMano(guion(), marco)).toBeNull()
    expect(editarAMano(guion(), '1. Uno\n2. Dos')).toBeNull()
    expect(pedidoDeCambio(guion(), marco)).toContain('Nunca copies')
    expect(pedidoDeCambio(guion(), marco)).toContain('2. Llama al comercio')
  })
})
