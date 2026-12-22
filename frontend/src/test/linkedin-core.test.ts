// @vitest-environment node
//
// LinkedIn diario (supabase/functions/_shared/linkedin-core.ts): limpieza del texto (sin «¿» ni «¡», sin guiones
// largos ni hashtags en el cuerpo), lectura de la respuesta de la IA, turnos de publicación y formato de la API.
import { describe, expect, it } from 'vitest'
import {
  aLittleText, aplicarCambios, botonAprobarSemana, botonesBorrador, diasLoteLinkedin, correccionManual, cuandoSale, esVersionCompleta, hashtagsDeTexto, HISTORIAS_SISTEMA, IDEAS_LINKEDIN, preguntaHumano, PREGUNTAS_HUMANO,
  leerCambios, leerPost, limpiarHashtags, limpiarPost, pedidoLinkedin, pilarDelDia, turnoParaAprobar, vicios,
} from '../../../supabase/functions/_shared/linkedin-core'

describe('limpiarPost', () => {
  it('saca los signos de apertura y los repetidos', () => {
    expect(limpiarPost('¿Sabés qué me pasó ayer?? ¡Increíble!!')).toBe('Sabés qué me pasó ayer? Increíble!')
  })
  it('cambia guiones largos por coma y saca negritas y viñetas', () => {
    expect(limpiarPost('La IA ayuda — pero no firma.\n\n- **Punto** uno')).toBe('La IA ayuda, pero no firma.\n\nPunto uno')
  })
  it('saca las líneas que son solo hashtags y los saltos de más', () => {
    expect(limpiarPost('Texto.\n\n\n\nOtro párrafo.\n\n#IA #LegalTech')).toBe('Texto.\n\nOtro párrafo.')
  })
})

describe('limpiarHashtags', () => {
  it('deja hasta 3, sin numeral ni repetidos', () => {
    expect(limpiarHashtags(['#IA', 'ia', 'Derecho Laboral', 'LegalTech', 'Otro'])).toEqual(['IA', 'DerechoLaboral', 'LegalTech'])
  })
  it('lee los guardados en contenidos', () => {
    expect(hashtagsDeTexto('#IA #LegalTech')).toEqual(['IA', 'LegalTech'])
  })
})

describe('leerPost', () => {
  const cuerpo = Array.from({ length: 50 }, (_, i) => `palabra${i}`).join(' ')
  it('lee el JSON aunque venga con texto alrededor y lo limpia', () => {
    const p = leerPost(`Acá va:\n{"titulo":"¿Un tema?","cuerpo":"¿${cuerpo}?","hashtags":["#IA","Derecho"]}`)
    expect(p?.titulo).toBe('Un tema?')
    expect(p?.cuerpo.startsWith('Palabra0')).toBe(true)
    expect(p?.hashtags).toEqual(['IA', 'Derecho'])
  })
  it('rechaza un post demasiado corto o sin JSON', () => {
    expect(leerPost('{"titulo":"x","cuerpo":"muy corto"}')).toBeNull()
    expect(leerPost('sin json')).toBeNull()
  })
})

describe('turnoParaAprobar (2026-12-01 es martes)', () => {
  it('antes de las 9, hoy a las 9', () => {
    expect(turnoParaAprobar('2026-12-01', '07:40', [])).toEqual({ fecha: '2026-12-01', hora: '09:00', ya: false })
  })
  it('a la mañana con el día libre, en el momento', () => {
    expect(turnoParaAprobar('2026-12-01', '10:15', [])).toEqual({ fecha: '2026-12-01', hora: '10:15', ya: true })
  })
  it('a la tarde, el próximo día hábil', () => {
    expect(turnoParaAprobar('2026-12-01', '15:00', [])).toEqual({ fecha: '2026-12-02', hora: '09:00', ya: false })
  })
  it('saltea los días ocupados y el fin de semana', () => {
    expect(turnoParaAprobar('2026-12-03', '08:00', ['2026-12-03', '2026-12-04'])).toEqual({ fecha: '2026-12-07', hora: '09:00', ya: false })
  })
  it('un sábado, el lunes', () => {
    expect(turnoParaAprobar('2026-12-05', '10:00', [])).toEqual({ fecha: '2026-12-07', hora: '09:00', ya: false })
  })
})

describe('textos', () => {
  it('cuándo sale', () => {
    expect(cuandoSale({ fecha: '2026-12-01', hora: '09:00' }, '2026-12-01')).toBe('hoy a las 9:00')
    expect(cuandoSale({ fecha: '2026-12-02', hora: '09:00' }, '2026-12-01')).toBe('mañana mié 2/12 a las 9:00')
    expect(cuandoSale({ fecha: '2026-12-04', hora: '09:00' }, '2026-12-01')).toBe('el vie 4/12 a las 9:00')
  })
  it('tema de cada día hábil', () => {
    // Del lunes 7 al viernes 11: los cinco temas propios de LinkedIn, sin derecho (22/12/2026).
    expect(['07', '08', '09', '10', '11'].map((d) => pilarDelDia(`2026-12-${d}`)))
      .toEqual(['ia', 'gobiernos', 'sistema', 'productividad', 'humano'])
    expect(pilarDelDia('2026-12-05')).toBeNull()
  })
  it('pedido por Telegram', () => {
    expect(pedidoLinkedin('/linkedin hoy tuve audiencia')).toBe('hoy tuve audiencia')
    expect(pedidoLinkedin('LinkedIn: una idea')).toBe('una idea')
    expect(pedidoLinkedin('/linkedin')).toBe('')
    expect(pedidoLinkedin('un guion de reel')).toBeNull()
  })
})

describe('aLittleText', () => {
  it('escapa los caracteres reservados y arma los hashtags', () => {
    expect(aLittleText('Ley 20.744 (LCT) y art_245 #no', ['IA'])).toBe('Ley 20.744 \\(LCT\\) y art\\_245 \\#no\n\n{hashtag|\\#|IA}')
  })
})

describe('vicios', () => {
  it('detecta las fórmulas de posteo automático', () => {
    expect(vicios('En un estudio el sistema no es un experimento, es lo que sostiene el trabajo.')).toContain('la estructura «no es X, es Y»')
    expect(vicios('Sabés qué pasó?\n\nTexto.\n\nY vos qué opinás?')).toEqual(['empezar con una pregunta', 'terminar con una pregunta al lector', 'más de una pregunta'])
    expect(vicios('Qué bueno!')).toContain('exclamaciones')
  })
  it('deja pasar un post normal', () => {
    expect(vicios('Ayer en una audiencia pensé en esto.\n\nNo es fácil, pero se aprende.')).toEqual([])
  })
})

describe('corrección a mano', () => {
  const post = 'Ayer en una audiencia pensé en lo poco que se habla del preaviso.\n\nLa mayoria de la gente no sabe que se paga aparte de la indemnización, y es plata que le corresponde.\n\nPor eso insisto en preguntar siempre la fecha exacta del despido.'

  it('lee cambios literales en varias formas', () => {
    expect(leerCambios('mayoria → mayoría')).toEqual([{ de: 'mayoria', a: 'mayoría' }])
    expect(leerCambios('«Ayer» -> «El martes»\ncambiá plata por dinero')).toEqual([
      { de: 'Ayer', a: 'El martes' }, { de: 'plata', a: 'dinero' },
    ])
    expect(leerCambios('poné siempre en vez de nunca')).toEqual([{ de: 'nunca', a: 'siempre' }])
    expect(leerCambios('sacá «exacta»')).toEqual([{ de: 'exacta', a: '' }])
    expect(leerCambios('hacelo más corto y menos formal')).toBeNull()
    expect(leerCambios('mayoria → mayoría\nhacelo más corto')).toBeNull()
  })

  it('aplica los cambios y avisa lo que no encontró', () => {
    expect(aplicarCambios('La mayoria sabe.', [{ de: 'mayoria', a: 'mayoría' }])).toEqual({ cuerpo: 'La mayoría sabe.', faltan: [] })
    expect(aplicarCambios('Ayer fui.', [{ de: 'ayer', a: 'Hoy' }]).cuerpo).toBe('Hoy fui.')
    expect(aplicarCambios('La fecha exacta del despido.', [{ de: 'exacta', a: '' }]).cuerpo).toBe('La fecha del despido.')
    expect(aplicarCambios('Texto.', [{ de: 'nada', a: 'x' }]).faltan).toEqual(['nada'])
  })

  it('reconoce el texto entero corregido', () => {
    const corregido = post.replace('mayoria', 'mayoría').replace('Ayer', 'El martes')
    expect(esVersionCompleta(post, corregido)).toBe(true)
    expect(esVersionCompleta(post, 'Hacelo más corto.')).toBe(false)
    expect(esVersionCompleta(post, 'Otro texto que no tiene nada que ver con el anterior y habla de otra cosa distinta, de tecnología, de inteligencia artificial y de cómo cambió la forma de trabajar en los estudios jurídicos de todo el país en estos últimos años.')).toBe(false)
  })

  it('correccionManual: versión entera (con hashtags al final), cambios literales o null', () => {
    const v = correccionManual(post, `${post.replace('mayoria', 'mayoría')}\n\n#Laboral #Derecho`)
    expect(v?.cuerpo).toContain('La mayoría de la gente')
    expect(v?.cuerpo.endsWith('despido.')).toBe(true)
    expect(v?.hashtags).toEqual(['Laboral', 'Derecho'])
    expect(correccionManual(post, 'mayoria → mayoría')).toMatchObject({ resumen: 'Hice el cambio tal cual.', hashtags: null })
    expect(correccionManual(post, 'tono → registro')).toBeNull() // no está en el texto: va a la IA
    expect(correccionManual(post, 'hacelo más corto')).toBeNull()
  })

  it('el borrador tiene «Editar yo»', () => {
    expect(botonesBorrador('x', 'sistema').flat().map((b) => b.text)).toEqual(['Publicar', 'Editar yo', 'Corregir', 'Otro tema', 'Descartar'])
  })
})

describe('lote semanal', () => {
  it('el sábado y el domingo, de lunes a viernes de la semana que viene; en la semana, de mañana al viernes', () => {
    expect(diasLoteLinkedin('2026-12-05')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'])
    expect(diasLoteLinkedin('2026-12-06')[0]).toBe('2026-12-07')
    expect(diasLoteLinkedin('2026-12-01')).toEqual(['2026-12-02', '2026-12-03', '2026-12-04'])
    expect(diasLoteLinkedin('2026-12-04')[0]).toBe('2026-12-07') // viernes: la semana que viene
  })
  it('botón para aprobar la semana', () => {
    expect(botonAprobarSemana('2026-12-07', 5)).toEqual([[{ text: 'Aprobar los 5', callback_data: 'li_semana:20261207' }]])
  })
})

describe('ideas de LinkedIn', () => {
  it('cada tema tiene para más de un mes y ninguna clave se repite', () => {
    for (const p of ['ia', 'gobiernos', 'productividad', 'humano']) expect(IDEAS_LINKEDIN.filter((i) => i.pilar === p).length).toBeGreaterThanOrEqual(6)
    for (const l of [IDEAS_LINKEDIN, HISTORIAS_SISTEMA]) expect(new Set(l.map((i) => i.clave)).size).toBe(l.length)
  })
  it('la pregunta del viernes cambia cada semana', () => {
    expect(PREGUNTAS_HUMANO).toContain(preguntaHumano('2026-12-25'))
    expect(preguntaHumano('2026-12-25')).not.toBe(preguntaHumano('2027-01-01'))
  })
})
