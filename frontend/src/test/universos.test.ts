// Biblias de universos (_shared/universos.ts) y manifiesto común (_shared/manifiesto.ts). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  continuidadImagen, esUniverso, ordenarPistas, reglasGuion, UNIVERSOS, universoDe, type PistaBanco,
} from '../../../supabase/functions/_shared/universos.ts'
import { manifiestoEscenas, manifiestoPieza } from '../../../supabase/functions/_shared/manifiesto.ts'

describe('universos', () => {
  it('elige por pedido o por tipo de pieza', () => {
    expect(universoDe('escenas')).toBe('explicativo')
    expect(universoDe('pieza')).toBe('institucional')
    expect(universoDe('escenas', 'escenario')).toBe('escenario')
    expect(universoDe('pieza', 'cualquiera')).toBe('institucional')
    expect(esUniverso('explicativo')).toBe(true)
  })
  it('las reglas del guion traen los personajes con su descripción fija', () => {
    const r = reglasGuion('explicativo')
    expect(r).toContain('Norma')
    expect(r).toContain(UNIVERSOS.explicativo.personajes[1].aspecto)
    expect(reglasGuion('escenario')).toContain('CONTALO COMO UNA HISTORIA')
  })
  it('la continuidad suma el aspecto del personaje nombrado y la paleta', () => {
    const p = continuidadImagen('explicativo', 'Norma at the kitchen table reading a letter')
    expect(p).toContain('round glasses')
    expect(p).toContain('#0a1929')
    const ya = continuidadImagen('explicativo', `${UNIVERSOS.explicativo.personajes[1].aspecto}, at a desk`)
    expect(ya.split('round glasses').length).toBe(2)
  })
  it('ordena la música por universo y por uso', () => {
    const pistas: PistaBanco[] = [
      { id: 'a', ruta: 'a', etiquetas: ['musica', 'institucional'], usos: 3, ultimo_uso: null },
      { id: 'b', ruta: 'b', etiquetas: ['musica', 'institucional'], usos: 1, ultimo_uso: null },
      { id: 'c', ruta: 'c', etiquetas: ['musica', 'lofi'], usos: 0, ultimo_uso: null },
      { id: 'd', ruta: 'd', etiquetas: ['musica'], usos: 0, ultimo_uso: null },
    ]
    expect(ordenarPistas(pistas, 'institucional').map((p) => p.id)).toEqual(['b', 'a'])
    expect(ordenarPistas(pistas, 'explicativo').map((p) => p.id)).toEqual(['c'])
  })
})

describe('manifiesto', () => {
  it('un plano por escena, con lo que se dice y la cámara del universo', () => {
    const m = manifiestoEscenas({
      titulo: 'El despido tiene plazo', caption: '', hashtags: '', por_que: '',
      escenas: [
        { locucion: 'Martín recibió el telegrama un lunes.', busqueda: 'telegrama', busqueda_en: 'telegram', prompt_imagen: 'Martín holding a letter', visual: 'ia' },
        { locucion: 'Tenés que responder por escrito.', busqueda: 'carta', busqueda_en: 'letter', prompt_imagen: 'a written reply', visual: 'stock' },
      ],
    }, { universo: 'explicativo', pista_id: 'p1', fondos: ['dibujo', 'banco'] })
    expect(m.planos).toHaveLength(2)
    expect(m.planos[0].se_lee).toBe('El despido tiene plazo')
    expect(m.planos[1].se_lee).toBe('')
    expect(m.planos[0].camara).toBe(UNIVERSOS.explicativo.camara)
    expect(m.planos[0].segundos).toBeGreaterThanOrEqual(2.5)
    expect(m.musica.pista_id).toBe('p1')
  })
  it('el carrusel lleva portada, un plano por punto y cierre, sin música', () => {
    const m = manifiestoPieza({
      formato: 'carrusel', eyebrow: 'Laboral', titulo: '3 papeles', cuerpo: 'que no firmes', fuente: 'Art. 1, LCT',
      cierre: 'Primera consulta virtual sin cargo', locucion: '', caption: '', hashtags: '',
      puntos: [{ titulo: 'Uno', texto: 'a' }, { titulo: 'Dos', texto: 'b' }], pregunta_cierre: 'Dudas', texto_cierre: '',
      busqueda: 'oficina', busqueda_en: 'office', prompt_imagen: '', por_que: '',
    } as never, { pista_id: 'x' })
    expect(m.planos.map((p) => p.n)).toEqual([1, 2, 3, 4])
    expect(m.musica.pista_id).toBeNull()
    expect(m.fuentes).toEqual(['Art. 1, LCT'])
  })
})
