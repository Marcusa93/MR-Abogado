// Guías para descargar (_shared/guias-core.ts). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  bloqueCriterio, claveEnTexto, claveValida, GUIA_SYSTEM, indicesAnuncio, leerGuia, leerPreguntas, linkGuia, mensajeGuia,
  normalizarClave, paginasParaDibujar, textoGuiaParaRevisar, textoPreguntas, TOPES,
} from '../../../supabase/functions/_shared/guias-core.ts'

const crudo = {
  titulo: 'Guía para incorporar documentos digitales a un juicio',
  slug: 'Guía documentos digitales',
  bajada: 'Cómo ofrecer chats, mails y capturas para que valgan como prueba.',
  para_quien: 'Abogados litigantes del fuero civil y laboral de Tucumán',
  area: 'derecho-digital',
  palabra_clave: 'digital',
  paginas: [
    { tipo: 'problema', titulo: 'La captura sola no alcanza', texto: 'Una captura se puede editar.', dato: { cifra: '3', texto: 'pasos para blindarla' } },
    { tipo: 'pasos', titulo: 'Cómo ofrecerla', pasos: [
      { titulo: 'Preservá', texto: 'Guardá el original en el dispositivo.', plazo: null },
      { titulo: 'Certificá', texto: 'Acta notarial o informe técnico.', plazo: 'antes de demandar' },
      { titulo: 'Ofrecé', texto: 'Con la demanda, como documental.', plazo: '' },
    ] },
    { tipo: 'ejemplo', titulo: 'Un caso', situacion: 'Despido por WhatsApp.', que_se_hizo: 'Se certificó el chat.', resultado: 'Se tuvo por auténtico.' },
    { tipo: 'checklist', titulo: 'Antes de presentar', items: [
      { texto: 'Guardar el teléfono', bien: true }, { texto: 'Hash del archivo', bien: true },
      { texto: 'Reenviar el chat', bien: false }, { texto: 'Solo imprimir la captura', bien: false },
    ] },
    { tipo: 'normas', titulo: 'Normas', items: [{ norma: 'CPCCT Tucumán', articulo: 'art. 1', que_dice: 'Ejemplo.' }] },
    { tipo: 'inventado', titulo: 'No va' },
  ],
  caption_anuncio: 'Gancho.\n\nTres pasos.',
  prompt_imagen: 'a phone and documents on a desk',
  fuentes: [{ norma: 'CPCCT Tucumán', articulo: 'art. 1' }],
  dudas: ['Verificar el artículo'],
}

describe('palabra clave', () => {
  it('se normaliza a mayúsculas sin tildes ni signos', () => {
    expect(normalizarClave('Pericia!')).toBe('PERICIA')
    expect(normalizarClave('indemnización')).toBe('INDEMNIZACION')
    expect(claveValida('DIGITAL')).toBe(true)
    expect(claveValida('AB')).toBe(false)
  })
  it('se encuentra suelta en un comentario o un mensaje', () => {
    expect(claveEnTexto('¡Quiero la guía digital, gracias!', ['PERICIA', 'DIGITAL'])).toBe('DIGITAL')
    expect(claveEnTexto('digitalizar', ['DIGITAL'])).toBeNull()
    expect(claveEnTexto('', ['DIGITAL'])).toBeNull()
  })
})

describe('mensaje de ManyChat', () => {
  it('trae el link con la marca de Instagram y la consulta gratis', () => {
    const m = mensajeGuia({ titulo: 'Guía X', slug: 'guia-x' }, 'Ana María')
    expect(m.startsWith('¡Hola, Ana!')).toBe(true)
    expect(m).toContain(linkGuia('guia-x'))
    expect(linkGuia('guia-x')).toBe('https://www.marcorossi.com.ar/guias/guia-x?utm_source=instagram&utm_medium=dm&utm_campaign=guia-guia-x')
    expect(m).toContain('la primera consulta es gratis y dura 20 minutos')
    expect(mensajeGuia({ titulo: 'G', slug: 'g' }, '<script>').startsWith('¡Hola!')).toBe(true)
  })
})

describe('leerGuia', () => {
  it('valida, recorta y descarta las páginas que no sirven', () => {
    const r = leerGuia(crudo)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.guia.paginas).toHaveLength(5)
    expect(r.guia.slug).toBe('guia-documentos-digitales')
    expect(r.guia.palabra_clave).toBe('DIGITAL')
    expect(r.guia.caption_anuncio).toContain('Comentá DIGITAL')
    const pasos = r.guia.paginas.find((p) => p.tipo === 'pasos')
    expect(pasos && pasos.tipo === 'pasos' && pasos.pasos[2].plazo).toBeNull()
  })
  it('la palabra clave y el público del pedido mandan', () => {
    const r = leerGuia(crudo, { palabra_clave: 'prueba', publico: 'colegas' })
    expect(r.ok && r.guia.palabra_clave).toBe('PRUEBA')
    expect(r.ok && r.guia.publico).toBe('colegas')
  })
  it('recorta los textos al largo de la plantilla', () => {
    const largo = { ...crudo, titulo: 'x'.repeat(300) }
    const r = leerGuia(largo)
    expect(r.ok && r.guia.titulo.length).toBe(TOPES.titulo)
  })
  it('rechaza una guía sin ejemplo, sin pasos o corta', () => {
    expect(leerGuia({ ...crudo, paginas: crudo.paginas.filter((p) => p.tipo !== 'ejemplo') }).ok).toBe(false)
    expect(leerGuia({ ...crudo, paginas: crudo.paginas.slice(2) }).ok).toBe(false)
    expect(leerGuia({ error: 'No hay normas sobre esto' })).toEqual({ ok: false, error: 'No hay normas sobre esto' })
  })
})

describe('páginas', () => {
  it('portada, medio, cierre y anuncio; el carrusel toma portada, dos y el anuncio', () => {
    const r = leerGuia(crudo)
    if (!r.ok) throw new Error(r.error)
    const ps = paginasParaDibujar(r.guia)
    expect(ps.map((p) => p.tipo)).toEqual(['portada', 'problema', 'pasos', 'ejemplo', 'checklist', 'normas', 'cierre', 'anuncio'])
    expect(indicesAnuncio(ps.length)).toEqual([0, 1, 2, 7])
    expect(textoGuiaParaRevisar(r.guia, 7).length).toBeLessThanOrEqual(4000)
    expect(textoGuiaParaRevisar(r.guia, 7)).toContain('palabra clave DIGITAL')
  })
})

describe('entrevista antes de escribir', () => {
  it('lee las preguntas, recorta a cinco y descarta las vacías', () => {
    const r = leerPreguntas({ enfoque: 'legaltech', preguntas: ['¿Qué herramientas usás de verdad?', '', 'ok', 'P3 larga suficiente', 'P4 larga suficiente', 'P5 larga suficiente', 'P6 larga suficiente'] })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.enfoque).toBe('legaltech')
      expect(r.preguntas).toHaveLength(5)
      expect(r.preguntas).not.toContain('ok')
    }
  })
  it('sin preguntas útiles falla y un enfoque raro queda en jurídico', () => {
    expect(leerPreguntas({ preguntas: ['una sola pregunta'] }).ok).toBe(false)
    const r = leerPreguntas({ enfoque: 'otro', preguntas: ['Primera pregunta', 'Segunda pregunta'] })
    expect(r.ok && r.enfoque).toBe('juridico')
  })
  it('el mensaje numera las preguntas y pide responder al mensaje', () => {
    const t = textoPreguntas('cómo combinar NotebookLM con Claude', ['Uno?', 'Dos?'])
    expect(t).toContain('1. Uno?')
    expect(t).toContain('2. Dos?')
    expect(t).toMatch(/Respondé a este mensaje/)
  })
  it('el criterio va solo si Marco contestó algo', () => {
    expect(bloqueCriterio(['P?'], '  ')).toBe('')
    expect(bloqueCriterio(['P?'], 'Uso Gemini para extraer')).toContain('CRITERIO DEL ESTUDIO')
  })
  it('las instrucciones contemplan legaltech y el criterio', () => {
    expect(GUIA_SYSTEM).toMatch(/Legaltech/)
    expect(GUIA_SYSTEM).toMatch(/CRITERIO DEL ESTUDIO/)
  })
})
