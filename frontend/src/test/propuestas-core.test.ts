// Propuestas de piezas de Instagram (reels-fabrica, action 'proponer') y orden de los fondos de stock.
// Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  describirMezcla, diaCorto, diasDelLote, esDiaSinFeed, MEZCLA_HISTORIAS, MEZCLA_LOTE, mezclaDePlan, planLote, turnoHistoria, propuestasMensaje, propuestasSystem,
  proximosDias, proximosHabiles, puntajeResultado, rankingResultados, type ResultadoPublicacion,
  bloqueReemplazos, faltanteDelPlan, numeroDeCapitulo, textoTelegramPropuesta, validarPropuestas,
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
  it('próximos días corridos desde mañana', () => {
    expect(proximosDias(HOY, 3)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06'])
  })
  it('el lote del fin de semana cubre la semana que viene; el pedido en la semana, de mañana al domingo', () => {
    const sab = diasDelLote('2026-12-05', true)
    expect([sab[0], sab[6], sab.length]).toEqual(['2026-12-07', '2026-12-13', 7]) // sábado → lunes a domingo
    expect(diasDelLote('2026-12-06', false)[0]).toBe('2026-12-07') // pedido un domingo: la semana que viene
    expect(diasDelLote('2026-12-01', false)).toEqual(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(diasDelLote('2026-12-01', true)[0]).toBe('2026-12-07') // el cron fuera del sábado: el lunes que viene
  })
  it('el plan saltea los días que ya tienen pieza o propuesta', () => {
    const dias = diasDelLote('2026-12-05', true)
    const plan = planLote(dias, new Set(['2026-12-07']), new Set(['2026-12-08 10:00']))
    // Semana tipo: el lunes (reel) ya tenía; el martes es un capítulo de la serie; el jueves (lo graba Marco) y el
    // domingo no llevan propuesta.
    expect(plan.feed[0]).toEqual({ fecha: '2026-12-08', formato: 'reel', serie: 'martin' })
    expect(planLote(dias).feed.map((x) => x.fecha)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-11', '2026-12-12'])
    expect(esDiaSinFeed('2026-12-13')).toBe(true)
    expect(esDiaSinFeed('2026-12-10')).toBe(false)
    expect(plan.historias).toEqual([]) // el lote del feed no lleva historias
    expect(mezclaDePlan(planLote(dias))).toEqual(MEZCLA_LOTE)
    const h = planLote(dias, new Set(['2026-12-07']), new Set(['2026-12-08 10:00']), 'historias')
    expect(h.feed).toEqual([])
    expect(h.historias).toHaveLength(13) // dos por día, menos el turno de la mañana del martes
    expect(h.historias.slice(0, 3)).toEqual([
      { fecha: '2026-12-07', hora: '10:00' }, { fecha: '2026-12-07', hora: '18:00' }, { fecha: '2026-12-08', hora: '18:00' },
    ])
    expect(mezclaDePlan(planLote(dias, undefined, undefined, 'historias'))).toEqual(MEZCLA_HISTORIAS)
    expect(turnoHistoria('09:30')).toBe('10:00')
    expect(turnoHistoria('17:00:00')).toBe('18:00')
  })
  it('día corto', () => {
    expect(diaCorto('2026-12-04', '10:00:00')).toBe('vie 4/12 10:00')
    expect(diaCorto(null)).toBe('sin fecha')
  })
})

describe('propuestasSystem y mensaje', () => {
  it('pide la mezcla del lote y prohíbe inventar datos', () => {
    const s = propuestasSystem()
    expect(MEZCLA_LOTE.length).toBe(5)
    expect(describirMezcla(MEZCLA_LOTE)).toBe('4 reels y 1 carrusel')
    expect(s).toContain(`Proponés ${MEZCLA_LOTE.length} piezas`)
    expect(s).toContain('4 reels y 1 carrusel')
    expect(propuestasSystem(MEZCLA_LOTE, 2)).toContain('2 capítulos de «Los casos de Martín» (formato "serie3d"), 1 carrusel y 2 reels')
    expect(describirMezcla(MEZCLA_HISTORIAS)).toBe('14 historias')
    expect(propuestasSystem(MEZCLA_HISTORIAS)).toContain('dos por día (una a la mañana y otra a la tarde)')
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

describe('resultados de Instagram en las propuestas', () => {
  const r = (tema: string, me_gusta: number, extra: Partial<ResultadoPublicacion> = {}): ResultadoPublicacion => ({
    tema, tipo: 'reel', vistas: null, alcance: null, me_gusta, comentarios: 0, guardados: null, compartidos: null, ...extra,
  })
  const rs = [r('¿Te deben plata?', 192), r('Te despidieron', 85), r('Mediación', 47), r('Celular robado', 23),
    r('Indemnización', 17), r('Historia del día', 500, { tipo: 'historia' })]

  it('ordena por me gusta sin métricas y por alcance, guardados y compartidos con ellas', () => {
    expect(puntajeResultado(r('a', 10, { comentarios: 2 }))).toBe(16)
    expect(puntajeResultado(r('a', 10, { alcance: 300, guardados: 4, compartidos: 1 }))).toBe(350)
  })
  it('deja afuera las historias y separa mejores y peores', () => {
    const { mejores, peores } = rankingResultados(rs)
    expect(mejores.map((x) => x.tema)).toEqual(['¿Te deben plata?', 'Te despidieron', 'Mediación'])
    expect(peores.map((x) => x.tema)).toEqual(['Celular robado', 'Indemnización'])
    expect(rankingResultados(rs.slice(0, 3)).mejores).toEqual([])
  })
  it('el mensaje lleva el bloque y el system la regla', () => {
    const m = propuestasMensaje({ hoy: HOY, articulos: [], notas: [], ideas: [], temasConsultas: [], recientes: [], resultados: rs })
    expect(m).toContain('Las que mejor anduvieron:\n- reel: «¿Te deben plata?» (192 me gusta)')
    expect(m).toContain('Las que peor anduvieron:')
    expect(m).not.toContain('Historia del día')
    expect(propuestasMensaje({ hoy: HOY, articulos: [], notas: [], ideas: [], temasConsultas: [], recientes: [] }))
      .not.toContain('Cómo les fue')
    expect(propuestasSystem()).toContain('inclinate por los temas y enfoques de las que mejor anduvieron')
  })
})

describe('validarPropuestas', () => {
  it('acepta una propuesta válida (la voz solo en video) y la pone mañana', () => {
    const v = validarPropuestas(j({ propuestas: [base] }), HOY)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.propuestas[0]).toMatchObject({ formato: 'carrusel', publicar_el: '2026-12-04', publicar_hora: '12:00', con_voz: false })
  })

  it('reparte la semana del feed: una por día, fines de semana incluidos; y dos historias por día en su lote', () => {
    const feed = ['serie3d', 'reel', 'serie3d', 'reel', 'carrusel', 'carrusel', 'publicacion']
      .map((formato, i) => ({ ...base, formato, titulo: `Feed ${i}`, publicar_hora: '23:30' }))
    const historias = Array.from({ length: 7 }, (_, i) => ({ ...base, formato: 'historia', titulo: `Historia ${i}`, publicar_hora: '09:30' }))
    const v = validarPropuestas(j({ propuestas: [...historias, ...feed, { ...base, formato: 'reel', titulo: 'De más' }] }), HOY)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    // Semana tipo desde el viernes 4: vie capítulo, sáb reel, (dom libre), lun reel, mar capítulo, mié carrusel.
    expect(v.propuestas).toHaveLength(5)
    expect(v.propuestas.some((p) => p.formato === 'historia')).toBe(false)
    const delFeed = v.propuestas.filter((p) => p.formato !== 'historia')
    expect(delFeed.map((p) => p.publicar_el)).toEqual(['2026-12-04', '2026-12-05', '2026-12-07', '2026-12-08', '2026-12-09'])
    expect(delFeed.map((p) => p.formato)).toEqual(['reel', 'reel', 'reel', 'reel', 'carrusel'])
    expect(delFeed.map((p) => p.serie)).toEqual(['martin', null, null, 'martin', null])
    expect(delFeed[0].con_voz).toBe(true)
    expect(delFeed[0].publicar_hora).toBe('19:00') // 23:30 está fuera de rango: la del reel
    expect(v.propuestas.some((p) => p.titulo === 'De más')).toBe(false)
    const planH = planLote(['2026-12-04', '2026-12-05'], undefined, undefined, 'historias')
    const vh = validarPropuestas(j({ propuestas: historias }), HOY, planH)
    expect(vh.ok).toBe(true)
    if (!vh.ok) return
    expect(vh.propuestas.map((p) => `${p.publicar_el} ${p.publicar_hora}`)).toEqual([
      '2026-12-04 10:00', '2026-12-04 18:00', '2026-12-05 10:00', '2026-12-05 18:00',
    ])
  })

  it('desde el lunes que viene si el lote es del sábado', () => {
    const dias = diasDelLote('2026-12-05', true)
    const v = validarPropuestas(j({ propuestas: [{ ...base, formato: 'reel', titulo: 'Uno' }] }), '2026-12-05', planLote(dias))
    expect(v.ok && v.propuestas[0].publicar_el).toBe('2026-12-07')
    const m = propuestasMensaje({ hoy: '2026-12-05', articulos: [], notas: [], ideas: [], temasConsultas: [], recientes: [] }, dias)
    expect(m).toContain('El lote cubre del lun 7/12 al dom 13/12.')
  })

  it('con otra mezcla usa lo que haya', () => {
    const v = validarPropuestas(j({ propuestas: [
      { ...base, formato: 'publicacion', titulo: 'Uno' }, { ...base, formato: 'publicacion', titulo: 'Dos' },
    ] }), HOY)
    expect(v.ok && v.propuestas.map((p) => p.publicar_el)).toEqual(['2026-12-04', '2026-12-05'])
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
    const t = textoTelegramPropuesta({ ...v.propuestas[0], id: 'a1b2c3d4-0000' }, 1, 5)
    expect(t.startsWith('PROPUESTA · Reel con voz · #A1B2\n«')).toBe(true)
    expect(t).toContain('Espera tu OK · 1/5 · para el vie 4/12 12:00')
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
  it('en el banco del estudio (curados) las personas sí van', () => {
    const lista = [f('1', 'business, man, laptop, office'), f('2', 'senior, documents, office')]
    expect(ordenarFondos(lista, ['office'], new Set(), { estricto: true, curados: true }).map((x) => x.id)).toEqual(['1', '2'])
  })
  it('deja afuera personas, marcas y monedas extranjeras', () => {
    const lista = [f('1', 'business, man, laptop'), f('2', 'apple, macbook'), f('3', 'dollars, money'), f('4', 'documents, desk'), f('5', 'mujer, oficina')]
    expect(ordenarFondos(lista, ['documents office']).map((x) => x.id)).toEqual(['4'])
  })
})

describe('propuestas a pedido', () => {
  it('lee el pedido: días, horas, formatos y temas; descarta fechas pasadas', async () => {
    const { leerPedido, planDePedido, resumenPedido, pedidoSystem } = await import('../../../supabase/functions/_shared/propuestas-core')
    expect(pedidoSystem('2026-12-02')).toContain('Hoy es mié 2/12')
    const p = leerPedido(JSON.stringify({
      piezas: [
        { fecha: '2026-12-05', hora: '10:00', formato: null },
        { fecha: '2026-12-05', hora: '18:00', formato: 'historia' },
        { fecha: '2026-12-06', hora: null, formato: 'carrusel' },
        { fecha: '2026-11-30', hora: '10:00', formato: 'reel' },
      ],
      temas: 'despido\nprueba digital',
    }), '2026-12-02')
    expect(p?.piezas).toHaveLength(3)
    const plan = planDePedido(p!)
    expect(plan.feed).toEqual([{ fecha: '2026-12-05', formato: 'reel', hora: '10:00' }, { fecha: '2026-12-06', formato: 'carrusel' }])
    expect(plan.historias).toEqual([{ fecha: '2026-12-05', hora: '18:00' }])
    expect(resumenPedido(p!)).toContain('3 piezas: sáb 5/12 10:00')
    expect(leerPedido('{"piezas": []}', '2026-12-02')).toBeNull()
  })
  it('la hora pedida manda sobre la que propone la IA', () => {
    const plan = { feed: [{ fecha: '2026-12-05', formato: 'reel' as const, hora: '08:30' }], historias: [] }
    const v = validarPropuestas(JSON.stringify({ propuestas: [{ ...base, formato: 'reel', titulo: 'Uno', publicar_hora: '19:00' }] }), '2026-12-02', plan)
    expect(v.ok && v.propuestas[0].publicar_hora).toBe('08:30')
  })
})

// Ganchos variados y temas que no se repiten (04/12/2026).
import { GANCHOS, mismoTema, validarPropuestas as validar2 } from '../../../supabase/functions/_shared/propuestas-core.ts'

describe('mismoTema', () => {
  it('reconoce el mismo tema con otras palabras', () => {
    expect(mismoTema('¿Te despidieron sin causa?', 'Despido sin causa: qué te deben')).toBe(true)
    expect(mismoTema('Aguinaldo de diciembre', 'Vacaciones: cuántos días')).toBe(false)
    expect(mismoTema('', 'algo')).toBe(false)
  })
})

describe('validarPropuestas con ganchos y temas a evitar', () => {
  const crudo = JSON.stringify({ propuestas: [
    { formato: 'reel', titulo: 'Despido sin causa y plazos', material: 'x'.repeat(60), gancho: 'error', arranque: 'El error que más plata cuesta' },
    { formato: 'carrusel', titulo: 'Aguinaldo: cómo se calcula', material: 'y'.repeat(60), gancho: 'inventado' },
  ] })
  it('saca lo que repite un tema reciente y lee el gancho', () => {
    const v = validar2(crudo, '2026-12-05', undefined, ['¿Te despidieron sin causa?'])
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.propuestas.map((p) => p.titulo)).toEqual(['Aguinaldo: cómo se calcula'])
    expect(v.propuestas[0].gancho).toBeNull()
  })
  it('sin temas a evitar quedan las dos, con su gancho', () => {
    const v = validar2(crudo, '2026-12-05')
    expect(v.ok && v.propuestas.find((p) => p.formato === 'reel')?.gancho).toBe('error')
    expect(Object.keys(GANCHOS)).toContain('pregunta')
  })
})

describe('días que quedan sin propuesta', () => {
  const plan = {
    feed: [{ fecha: '2026-12-23', formato: 'carrusel' as const }, { fecha: '2026-12-26', formato: 'reel' as const }],
    historias: [{ fecha: '2026-12-23', hora: '10:00' }, { fecha: '2026-12-23', hora: '18:00' }],
  }
  it('sin propuestas falta todo; completo no falta nada', () => {
    expect(faltanteDelPlan(plan, [])).toEqual(plan)
    const todas = [...plan.feed.map((x) => ({ formato: x.formato, publicar_el: x.fecha, publicar_hora: '12:00' })),
      ...plan.historias.map((x) => ({ formato: 'historia', publicar_el: x.fecha, publicar_hora: x.hora }))]
    expect(mezclaDePlan(faltanteDelPlan(plan, todas))).toEqual([])
  })
  it('la pieza filtrada por repetida deja su día en la lista y el reemplazo lo ocupa', () => {
    const feed = { feed: plan.feed, historias: [] }
    const reel = { ...base, formato: 'reel', titulo: 'Sin contrato firmado también hay derechos' }
    const v = validarPropuestas(j({ propuestas: [base, reel] }), HOY, feed, ['Qué te corresponde si te despiden'])
    if (!v.ok) throw new Error(v.motivo)
    const falta = faltanteDelPlan(feed, v.propuestas)
    expect(falta.feed).toHaveLength(1)
    const w = validarPropuestas(j({ propuestas: [{ ...base, titulo: 'Compraste algo y vino fallado' }] }), HOY, falta, [])
    if (!w.ok) throw new Error(w.motivo)
    expect(mezclaDePlan(faltanteDelPlan(feed, [...v.propuestas, ...w.propuestas]))).toEqual([])
  })
  it('el pedido de reemplazos nombra lo que no hay que repetir', () => {
    expect(bloqueReemplazos(['Despido sin causa'])).toContain('- Despido sin causa')
  })
})

describe('número de capítulo de Martín', () => {
  it('va por día de salida aunque la temporada se fabrique junta', () => {
    const filas = [['c', '2026-12-18'], ['a', '2026-12-08'], ['d', '2026-12-22'], ['b', '2026-12-11']]
      .map(([contenido_id, publicar_el]) => ({ contenido_id, publicar_el }))
    expect(['a', 'b', 'c', 'd'].map((x) => numeroDeCapitulo(filas, x))).toEqual([1, 2, 3, 4])
    expect(numeroDeCapitulo(filas, 'nuevo')).toBe(5)
  })
})
