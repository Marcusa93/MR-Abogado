import { describe, expect, it } from 'vitest'
import { cuadritosDe } from '@/components/contenidos/redes-pieza'
import { agruparVersiones, claveTitulo, piezasDeHoy } from '@/components/contenidos/para-revisar'
import type { Contenido } from '@/hooks/use-contenidos'

const base = {
  categoria: 'instagram' as const, estado: 'borrador' as const, publicar_el: null, publicado_url: null,
  instagram_media_id: null, instagram_error: null, instagram_formato: 'reel' as const, video_url: 'v.mp4',
}

describe('cuadritosDe', () => {
  it('un reel publicado en Instagram muestra las cuatro redes y la que falta', () => {
    const q = cuadritosDe({ ...base, estado: 'publicado', instagram_media_id: '1', publicado_url: 'https://ig/p' },
      [{ red: 'youtube', estado: 'publicado', url: 'https://yt', error: null }, { red: 'tiktok', estado: 'pendiente', url: null, error: null }])
    expect(q.map((x) => [x.corto, x.estado])).toEqual([['IG', 'publicado'], ['FB', 'falta'], ['TT', 'pendiente'], ['YT', 'publicado']])
    expect(q[0].url).toBe('https://ig/p')
  })
  it('una historia no va a TikTok ni a YouTube', () => {
    expect(cuadritosDe({ ...base, instagram_formato: 'historia' }).map((x) => x.corto)).toEqual(['IG', 'FB'])
  })
  it('una publicación sin video tampoco', () => {
    expect(cuadritosDe({ ...base, instagram_formato: 'publicacion', video_url: null }).map((x) => x.corto)).toEqual(['IG', 'FB'])
  })
  it('programada en Instagram: las otras redes salen como programadas; las omitidas, tachadas', () => {
    const q = cuadritosDe({ ...base, estado: 'aprobado', publicar_el: '2026-12-11', redes_omitidas: ['tiktok'] })
    expect(q.map((x) => x.estado)).toEqual(['programado', 'programado', 'omitido', 'programado'])
  })
  it('el error de Instagram va al detalle', () => {
    const q = cuadritosDe({ ...base, instagram_error: 'Sin portada del estudio' })
    expect(q[0].estado).toBe('error')
    expect(q[0].detalle).toContain('Sin portada')
  })
  it('LinkedIn es un solo cuadrito', () => {
    expect(cuadritosDe({ ...base, categoria: 'linkedin', estado: 'aprobado', publicar_el: '2026-12-11' }))
      .toMatchObject([{ corto: 'IN', estado: 'programado' }])
  })
})

describe('agruparVersiones', () => {
  it('junta títulos iguales salvo signos y acentos, la más nueva adelante', () => {
    const p = (id: string, titulo: string, created_at: string, instagram_formato = 'reel') => ({ id, titulo, created_at, instagram_formato })
    const g = agruparVersiones([
      p('a', 'Te despidieron sin causa: qué te corresponde', '2026-12-05'),
      p('b', 'Te despidieron sin causa: ¿qué te corresponde?', '2026-12-07'),
      p('c', 'Te despidieron sin causa: ¿qué te corresponde?', '2026-12-06', 'carrusel'),
      p('d', '¿Pensás jubilarte? No esperes al final', '2026-12-01'),
    ])
    expect(g.map((x) => [x.pieza.id, x.anteriores.map((y) => y.id)])).toEqual([['b', ['a']], ['c', []], ['d', []]])
    expect(claveTitulo('¿Pensás jubilarte?')).toBe('pensas jubilarte')
  })
})

describe('piezasDeHoy', () => {
  it('separa hoy, mañana y lo que falló', () => {
    const c = (id: string, extra: Partial<Contenido>) => ({ ...base, id, titulo: id, created_at: '', updated_at: '', publicado_at: null, ...extra }) as unknown as Contenido
    const r = piezasDeHoy([
      c('prog-hoy', { estado: 'aprobado', publicar_el: '2026-12-10', publicar_hora: '18:00' }),
      c('pub-hoy', { estado: 'publicado', publicado_at: '2026-12-10T13:00:00Z', publicar_hora: '10:00' }),
      c('manana', { estado: 'aprobado', publicar_el: '2026-12-11' }),
      c('fallo', { reel_estado: 'error' }),
    ], '2026-12-10')
    expect(r.hoy.map((x) => x.id)).toEqual(['pub-hoy', 'prog-hoy'])
    expect(r.manana.map((x) => x.id)).toEqual(['manana'])
    expect(r.conError.map((x) => x.id)).toEqual(['fallo'])
  })
})

describe('motivoFalla', () => {
  it('toma el último párrafo que cuenta la falla', async () => {
    const { motivoFalla } = await import('@/components/contenidos/para-revisar')
    expect(motivoFalla({ instagram_error: null, notas_internas: 'Guion…\n\nMundo 3D: 8 tomas.\n\nLa fábrica no pudo armar el reel: Blender no sacó la toma 1 del lugar 1' }))
      .toBe('Blender no sacó la toma 1 del lugar 1')
    expect(motivoFalla({ instagram_error: 'Sin portada', notas_internas: 'x' })).toBe('Sin portada')
    expect(motivoFalla({ instagram_error: null, notas_internas: 'Guion sin problemas.' })).toBe('La fábrica no pudo armarla.')
  })
})

describe('motivoFalla sin falla escrita', () => {
  it('no confunde la auditoría aprobada con una falla', async () => {
    const { motivoFalla } = await import('@/components/contenidos/para-revisar')
    expect(motivoFalla({ instagram_error: null, notas_internas: 'Auditoría: aprobada. Idea central: x\n\nMundo 3D: 5 tomas.' })).toBe('La fábrica no pudo armarla.')
  })
})

describe('textoParaRehacer', () => {
  it('deja el título y el guion, sin las notas de la fábrica', async () => {
    const { textoParaRehacer } = await import('@/components/contenidos/para-revisar')
    const t = textoParaRehacer({ titulo: 'Despido', cuerpo: null, notas_internas: 'Auditoría: aprobada.\n\n1. Te despiden.\n2. Consultá.\n\nMundo 3D: 5 tomas.\n\nLa fábrica no pudo armar el reel: x' })
    expect(t).toBe('Despido\n\n1. Te despiden.\n2. Consultá.')
  })
})

describe('miniaturaDe', () => {
  it('firma las del bucket y usa la de YouTube', async () => {
    const { miniaturaDe } = await import('@/components/contenidos/resultados')
    const { rutaReelEnStorage } = await import('@/hooks/use-contenidos')
    const ig = miniaturaDe({ red: 'instagram', externo_id: '1', miniatura: 'redes/instagram/1.jpg' })!
    expect(rutaReelEnStorage(ig)).toBe('redes/instagram/1.jpg')
    expect(miniaturaDe({ red: 'youtube', externo_id: '4aa49e2c', miniatura: null, url: 'https://www.youtube.com/watch?v=abcDEF12345' })).toBe('https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg')
    expect(miniaturaDe({ red: 'tiktok', externo_id: 'x', miniatura: null })).toBeNull()
  })
})
