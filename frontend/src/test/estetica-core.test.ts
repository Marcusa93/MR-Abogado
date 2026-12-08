// Control estético antes de publicar en el feed (07/12/2026, supabase/functions/_shared/estetica-core.ts).
import { describe, expect, it } from 'vitest'
import {
  imagenDeGrilla, leerRevisionEstetica, OFERTA_VIEJA, reglasEsteticas, textoFreno,
} from '../../../supabase/functions/_shared/estetica-core'

const S = 'https://x.supabase.co/storage/v1/object/public/contenidos-media/piezas/1'

describe('reglas fijas', () => {
  it('frena un reel del feed sin portada o con portada PNG', () => {
    expect(reglasEsteticas({ instagram_formato: 'reel', video_url: `${S}/v.mp4` })[0]).toMatchObject({ tipo: 'portada', grave: true })
    expect(reglasEsteticas({ instagram_formato: 'reel', video_url: `${S}/v.mp4`, imagen_url: `${S}/p.png` })[0]?.tipo).toBe('portada')
    expect(reglasEsteticas({ instagram_formato: 'reel', video_url: `${S}/v.mp4`, imagen_url: `${S}/p.jpg` })).toEqual([])
  })
  it('las historias no necesitan portada', () => {
    expect(reglasEsteticas({ instagram_formato: 'historia', video_url: `${S}/v.mp4` })).toEqual([])
  })
  it('frena la oferta vieja y deja pasar la nueva', () => {
    expect(OFERTA_VIEJA.test('Consulta gratis · 20 min')).toBe(true)
    expect(OFERTA_VIEJA.test('Primera consulta virtual sin cargo')).toBe(false)
    expect(reglasEsteticas({ instagram_formato: 'publicacion', imagen_url: `${S}/a.jpg`, cuerpo: 'Escribinos: 20 minutos sin cargo' })[0]?.tipo).toBe('oferta')
  })
})

describe('imagen de la grilla', () => {
  it('la portada del reel, la primera placa del carrusel, nada en historias', () => {
    expect(imagenDeGrilla({ video_url: 'v', imagen_url: 'p' })).toBe('p')
    expect(imagenDeGrilla({ instagram_formato: 'carrusel', imagenes: ['a', 'b'] })).toBe('a')
    expect(imagenDeGrilla({ instagram_formato: 'historia', imagen_url: 'p' })).toBeNull()
  })
})

describe('lectura de la IA', () => {
  it('toma los problemas válidos y descarta lo que no entiende', () => {
    const r = leerRevisionEstetica('```json\n{"problemas":[{"tipo":"colores","detalle":"La cifra está en dorado","grave":true},{"tipo":"otro","detalle":"x"}]}\n```')
    expect(r).toEqual([{ tipo: 'colores', detalle: 'La cifra está en dorado', grave: true }])
    expect(leerRevisionEstetica('{"problemas":[]}')).toEqual([])
    expect(leerRevisionEstetica('no sé')).toBeNull()
  })
  it('el mensaje del freno nombra solo lo grave', () => {
    const t = textoFreno([{ tipo: 'colores', detalle: 'Cifra dorada.', grave: true }, { tipo: 'logo', detalle: 'Logo chico.', grave: false }])
    expect(t).toContain('Cifra dorada.')
    expect(t).not.toContain('Logo chico.')
  })
})
