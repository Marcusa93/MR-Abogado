// @vitest-environment node
//
// Lógica pura de la página de Facebook y de las métricas (supabase/functions/_shared/redes-facebook.ts).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { elegirPagina, esVideoSinTerminar, leerInsights, publicarEnFacebook } from '../../../supabase/functions/_shared/redes-facebook'

const pag = (id: string, igId: string | null) => ({ id, nombre: `P${id}`, token: `t${id}`, igId })

describe('elegirPagina', () => {
  it('prefiere la página vinculada a la cuenta de Instagram', () => {
    expect(elegirPagina([pag('1', null), pag('2', 'ig')], 'ig')?.id).toBe('2')
  })
  it('si ninguna está vinculada, la primera; sin páginas, null', () => {
    expect(elegirPagina([pag('1', null), pag('2', 'otra')], 'ig')?.id).toBe('1')
    expect(elegirPagina([], 'ig')).toBeNull()
  })
})

describe('leerInsights', () => {
  it('toma total_value o el último valor de la serie', () => {
    expect(leerInsights({
      data: [
        { name: 'views', total_value: { value: 120 } },
        { name: 'reach', values: [{ value: 10 }, { value: 80 }] },
        { name: 'saved', values: [] },
      ],
    })).toEqual({ views: 120, reach: 80 })
  })
})

describe('esVideoSinTerminar', () => {
  it('reconoce los avisos de video en proceso', () => {
    expect(esVideoSinTerminar(new Error('Facebook rechazó el reel: Video is still processing'))).toBe(true)
    expect(esVideoSinTerminar(new Error('Facebook rechazó el reel: Invalid parameter'))).toBe(false)
  })
})

describe('publicarEnFacebook', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('una publicación con imagen va a /photos con el texto y devuelve el link del post', async () => {
    const llamadas: { url: string; body: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (u: URL | string, init?: RequestInit) => {
      llamadas.push({ url: String(u), body: String(init?.body ?? '') })
      return new Response(JSON.stringify({ id: '9', post_id: '111_9' }), { status: 200 })
    }))
    const r = await publicarEnFacebook('111', 'tok', {
      cuerpo: 'Hola', hashtags: '#derecho', imagen_url: 'https://x.supabase.co/a.jpg', instagram_formato: 'publicacion',
    }, { resolverUrl: async (u) => `${u}?firmado`, bajar: async () => new Uint8Array() })
    expect(r).toEqual({ estado: 'publicado', externoId: '111_9', url: 'https://www.facebook.com/111_9' })
    expect(llamadas[0].url).toContain('/111/photos')
    const form = new URLSearchParams(llamadas[0].body)
    expect(form.get('url')).toBe('https://x.supabase.co/a.jpg?firmado')
    expect(form.get('message')).toContain('#derecho')
  })

  it('un carrusel sube las fotos sin publicar y las junta en /feed', async () => {
    const urls: string[] = []
    let n = 0
    vi.stubGlobal('fetch', vi.fn(async (u: URL | string) => {
      urls.push(String(u))
      return new Response(JSON.stringify({ id: String(++n) }), { status: 200 })
    }))
    const r = await publicarEnFacebook('111', 'tok', {
      cuerpo: 'Texto', instagram_formato: 'carrusel', imagenes: ['https://x.co/1.jpg', 'https://x.co/2.jpg'],
    }, { resolverUrl: async (u) => u, bajar: async () => new Uint8Array() })
    expect(urls.filter((u) => u.includes('/photos'))).toHaveLength(2)
    expect(urls[2]).toContain('/111/feed')
    expect(r.estado).toBe('publicado')
  })
})
