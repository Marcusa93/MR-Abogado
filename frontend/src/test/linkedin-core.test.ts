// @vitest-environment node
//
// LinkedIn diario (supabase/functions/_shared/linkedin-core.ts): limpieza del texto (sin «¿» ni «¡», sin guiones
// largos ni hashtags en el cuerpo), lectura de la respuesta de la IA, turnos de publicación y formato de la API.
import { describe, expect, it } from 'vitest'
import {
  aLittleText, cuandoSale, hashtagsDeTexto, leerPost, limpiarHashtags, limpiarPost, pedidoLinkedin, pilarDelDia,
  turnoParaAprobar, vicios,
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
    expect(pilarDelDia('2026-12-07')).toBe('actualidad')
    expect(pilarDelDia('2026-12-01')).toBe('ia')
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
