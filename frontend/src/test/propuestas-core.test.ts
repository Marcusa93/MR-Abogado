// Propuestas de piezas de Instagram (reels-fabrica, action 'proponer') y orden de los fondos de stock.
// Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  diaCorto, MEZCLA_LOTE, propuestasMensaje, propuestasSystem, proximosHabiles, textoTelegramPropuesta, validarPropuestas,
} from '../../../supabase/functions/_shared/propuestas-core.ts'
import { claveFondo, ordenarFondos, type FondoStock } from '../../../supabase/functions/_shared/stock-orden.ts'

const j = (o: unknown) => JSON.stringify(o)
const HOY = '2026-12-03' // jueves

const base = {
  formato: 'carrusel', titulo: 'Qué te corresponde si te despiden',
  material: 'Indemnización de un sueldo por año trabajado (art. 245 LCT).\nPreaviso de uno o dos meses (art. 231).',
  por_que: 'Es la consulta laboral más frecuente', fuente: 'Artículo: Despido sin causa', con_voz: true,
  publicar_el: '2026-12-07', publicar_hora: '12:00', busqueda: 'oficina documentos', busqueda_en: 'office documents',
}

describe('fechas', () => {
  it('próximos días hábiles desde mañana', () => {
    expect(proximosHabiles(HOY, 4)).toEqual(['2026-12-04', '2026-12-07', '2026-12-08', '2026-12-09'])
  })
  it('día corto', () => {
    expect(diaCorto('2026-12-04', '10:00:00')).toBe('vie 4/12 10:00')
    expect(diaCorto(null)).toBe('sin fecha')
  })
})

describe('propuestasSystem y mensaje', () => {
  it('pide la mezcla del lote y prohíbe inventar datos', () => {
    const s = propuestasSystem()
    expect(s).toContain(`Proponés ${MEZCLA_LOTE.length} piezas`)
    expect(s).toContain('salen SOLO de los artículos aprobados')
    expect(s).toContain('"busqueda_en"')
  })
  it('el mensaje lleva las fuentes y lo reciente', () => {
    const m = propuestasMensaje({
      hoy: HOY, articulos: [{ titulo: 'Despido sin causa', texto: 'Indemnización art. 245' }], notas: [], ideas: [],
      temasConsultas: [{ tema: 'civil', n: 10 }], recientes: ['¿Te despidieron?'],
    })
    expect(m).toContain('1. Despido sin causa')
    expect(m).toContain('Notas publicadas en la web (fuente de datos): (ninguno)')
    expect(m).toContain('civil (10)')
    expect(m).toContain('- ¿Te despidieron?')
  })
})

describe('validarPropuestas', () => {
  it('acepta una propuesta válida (la voz solo en video)', () => {
    const v = validarPropuestas(j({ propuestas: [base] }), HOY)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.propuestas[0]).toMatchObject({ formato: 'carrusel', publicar_el: '2026-12-07', publicar_hora: '12:00', con_voz: false })
  })

  it('corrige fechas y horas fuera de rango y no repite el día', () => {
    const v = validarPropuestas(j({ propuestas: [
      { ...base, formato: 'reel', titulo: 'Uno', publicar_el: '2026-12-05', publicar_hora: '23:30' }, // sábado, hora tarde
      { ...base, formato: 'historia', titulo: 'Dos', publicar_el: '2026-12-04', publicar_hora: '10:00' },
      { ...base, formato: 'publicacion', titulo: 'Tres', publicar_el: '2026-12-04', publicar_hora: '12:00' }, // día repetido
      { ...base, formato: 'historia', titulo: 'Cuatro', publicar_el: '2027-01-30' }, // más de 7 días
    ] }), HOY)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    const [uno, dos, tres, cuatro] = v.propuestas
    expect(uno.publicar_el).toBe('2026-12-04')
    expect(uno.publicar_hora).toBe('19:00')
    expect(uno.con_voz).toBe(true)
    expect(dos.publicar_el).toBe('2026-12-07') // el 4 ya lo tomó la primera
    expect(tres.publicar_el).toBe('2026-12-08')
    expect(cuatro.publicar_el).toBe('2026-12-09')
  })

  it('descarta formatos desconocidos, material corto y títulos repetidos', () => {
    const v = validarPropuestas(j({ propuestas: [
      { ...base, formato: 'tiktok' },
      { ...base, titulo: 'Corto', material: 'muy poco' },
      base,
      { ...base, titulo: base.titulo.toUpperCase() },
    ] }), HOY)
    expect(v.ok && v.propuestas.map((p) => p.titulo)).toEqual([base.titulo])
  })

  it('errores de la IA', () => {
    expect(validarPropuestas(null, HOY)).toEqual({ ok: false, motivo: 'La IA no respondió' })
    expect(validarPropuestas('nada', HOY)).toEqual({ ok: false, motivo: 'La IA no devolvió JSON' })
    expect(validarPropuestas(j({ propuestas: [] }), HOY)).toEqual({ ok: false, motivo: 'La IA no devolvió propuestas que sirvan' })
  })

  it('texto para Telegram con formato, fecha y fuente', () => {
    const v = validarPropuestas(j({ propuestas: [{ ...base, formato: 'reel' }] }), HOY)
    if (!v.ok) throw new Error('no valida')
    const t = textoTelegramPropuesta(v.propuestas[0], 1, 5)
    expect(t.startsWith('Propuesta 1/5 · Reel con voz · lun 7/12 12:00')).toBe(true)
    expect(t).toContain('Fuente: Artículo: Despido sin causa')
    expect(t.length).toBeLessThanOrEqual(1000)
  })
})

describe('ordenarFondos', () => {
  const f = (id: string, etiquetas: string): FondoStock => ({
    proveedor: 'pixabay', tipo: 'foto', id, url: `https://pixabay.com/get/${id}.jpg`, ancho: 853, alto: 1280, duracion: 0,
    miniatura: '', etiquetas, autor: 'x', pagina: '',
  })
  it('primero lo no usado, después lo que más combina; sin repetidos', () => {
    const lista = [f('1', 'city, night'), f('2', 'office, documents, desk'), f('3', 'documents, paper'), f('2', 'office')]
    const usados = new Set([claveFondo(f('2', ''))])
    // 1 no coincide en nada y hay dos que sí: queda afuera; 2 ya se usó: va al final
    expect(ordenarFondos(lista, ['office documents'], usados).map((x) => x.id)).toEqual(['3', '2'])
    expect(ordenarFondos(lista, ['oficina documentos', 'office documents']).map((x) => x.id)).toEqual(['2', '3'])
    // Si casi nada coincide, no se descarta nada (salvo en modo estricto)
    expect(ordenarFondos([f('1', 'city'), f('2', 'office')], ['office']).map((x) => x.id)).toEqual(['2', '1'])
    expect(ordenarFondos([f('1', 'city'), f('2', 'office')], ['office'], new Set(), { estricto: true }).map((x) => x.id)).toEqual(['2'])
  })
  it('deja afuera personas, marcas y monedas extranjeras', () => {
    const lista = [f('1', 'business, man, laptop'), f('2', 'apple, macbook'), f('3', 'dollars, money'), f('4', 'documents, desk'), f('5', 'mujer, oficina')]
    expect(ordenarFondos(lista, ['documents office']).map((x) => x.id)).toEqual(['4'])
  })
})
