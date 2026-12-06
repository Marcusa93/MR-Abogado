// Capítulo en seis pasos, un tema por lote y sin relleno (06/12/2026), y los cuadros del capítulo que van al banco.
import { describe, expect, it } from 'vitest'
import {
  esRelleno, mismoTemaCorto, pasosDeCapitulo, PASOS_CAPITULO, reglaPasosCapitulo,
} from '../../../supabase/functions/_shared/propuestas-core.ts'
import { leerAvisoPiezas } from '../../../supabase/functions/_shared/historias-core.ts'

const SEIS = [
  '1- Martín alquila un departamento y la inmobiliaria le avisa por WhatsApp que el alquiler sube un 40%.',
  '2- El contrato dice otra cosa y le piden que firme un anexo.',
  '3- No sabe si tiene que pagar o si lo pueden echar.',
  '4- Va al estudio: le piden el contrato y los mensajes, y le dicen que no firme nada.',
  '5- La regla: el aumento es el que dice el contrato; conviene negociar por escrito.',
  '6- Si te pasa algo parecido a Martín, escribinos para la primera consulta.',
].join('\n')

describe('pasosDeCapitulo', () => {
  it('lee los seis pasos numerados en orden', () => {
    const p = pasosDeCapitulo(SEIS)
    expect(p).toHaveLength(6)
    expect(p?.[0]).toMatch(/^Martín alquila/)
  })
  it('acepta otros separadores', () => {
    expect(pasosDeCapitulo(SEIS.replace(/^(\d)- /gm, '$1) '))).toHaveLength(6)
    expect(pasosDeCapitulo(SEIS.replace(/^(\d)- /gm, '$1. '))).toHaveLength(6)
  })
  it('null con prosa o con menos de cinco pasos', () => {
    expect(pasosDeCapitulo('Martín compró una heladera que llegó rota. Va al estudio.')).toBeNull()
    expect(pasosDeCapitulo(SEIS.split('\n').slice(0, 4).join('\n'))).toBeNull()
  })
  it('no cuenta los números fuera de orden', () => {
    const salteado = SEIS.split('\n').filter((_, i) => i !== 1).join('\n')
    expect(pasosDeCapitulo(salteado)).toBeNull()
  })
  it('la regla lista los seis pasos', () => {
    expect(PASOS_CAPITULO).toHaveLength(6)
    expect(reglaPasosCapitulo().split('\n')).toHaveLength(6)
  })
})

describe('un tema por lote', () => {
  it('mismo tema con palabras contenidas', () => {
    expect(mismoTemaCorto('despido', 'despido sin causa')).toBe(true)
    expect(mismoTemaCorto('Mediación', 'mediacion prejudicial')).toBe(true)
  })
  it('temas distintos', () => {
    expect(mismoTemaCorto('despido', 'alquiler')).toBe(false)
    expect(mismoTemaCorto('', 'alquiler')).toBe(false)
  })
})

describe('esRelleno', () => {
  it('detecta el recordatorio sin nada concreto', () => {
    expect(esRelleno('Te recordamos que podés escribirnos por cualquier consulta.')).toBe(true)
    expect(esRelleno('Recordá que podés consultarnos.')).toBe(true)
  })
  it('no marca una pieza con contenido', () => {
    expect(esRelleno('Si te despiden sin causa te corresponde un sueldo por año trabajado (art. 245 LCT).')).toBe(false)
  })
})

describe('cuadros del capítulo en el aviso de la fábrica', () => {
  const id = '11111111-2222-3333-4444-555555555555'
  it('los lee y descarta rutas fuera del banco', () => {
    const a = leerAvisoPiezas({
      tipo: 'piezas', trabajo: 't1',
      piezas: [{
        id, estado: 'listo', cuadros: [
          { ruta: 'banco/aaa-bbb.jpg', miniatura: 'banco/aaa-bbb-mini.jpg', toma: 2 },
          { ruta: '../otra/cosa.jpg', miniatura: null, toma: 1 },
          { ruta: 'banco/ccc.jpg', miniatura: 'http://x', toma: 'tres' },
        ],
      }],
    })
    expect(a?.piezas[0].cuadros).toEqual([
      { ruta: 'banco/aaa-bbb.jpg', miniatura: 'banco/aaa-bbb-mini.jpg', toma: 2 },
      { ruta: 'banco/ccc.jpg', miniatura: null, toma: null },
    ])
  })
  it('sin cuadros, lista vacía', () => {
    expect(leerAvisoPiezas({ tipo: 'piezas', trabajo: 't', piezas: [{ id, estado: 'listo' }] })?.piezas[0].cuadros).toEqual([])
  })
})
