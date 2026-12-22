// @vitest-environment node
// (WebCrypto de Node: en jsdom los Uint8Array son de otro realm y crypto.subtle los rechaza.)
//
// Lógica pura de la integración con Instagram (instagram-publish, instagram-programados,
// instagram-oauth-callback, instagram-webhook). Los módulos de supabase/functions/_shared
// que se importan acá no usan APIs de Deno.
import { describe, expect, it, vi } from 'vitest'
import {
  ahoraEnArgentina, armarCaption, contarHashtags, contarMenciones, elegirMedia, extracto, firmarState,
  firmaWebhookValida, hmacSha256Hex, IG_GRAPH, IG_GRAPH_VERSION, IgError, leerState, mensajeGraph,
  normalizarHashtags, palabrasClaveEn, coautoresDe, publicarEnInstagram, STATE_VIGENCIA_MS, sumarDias, tocaPublicar,
  urlAutorizacion, canjearCode, cuentasAsignadas, suscribirWebhooks,
} from '../../../supabase/functions/_shared/instagram.ts'
import {
  AUTORESPUESTA_DM, completar, ERROR_SIN_MEDIA, RESPUESTA_PUBLICA_COMENTARIO,
} from '../../../supabase/functions/_shared/instagram-textos.ts'

describe('armarCaption', () => {
  it('suma los hashtags al final, con # y sin repetidos', () => {
    expect(armarCaption('Texto del post', 'derecho, #Laboral tucuman #laboral')).toBe('Texto del post\n\n#derecho #Laboral #tucuman')
    expect(armarCaption('  Solo texto  ', null)).toBe('Solo texto')
    expect(armarCaption(null, '#a')).toBe('#a')
    expect(normalizarHashtags('  ')).toBe('')
  })

  it('rechaza más de 2200 caracteres contando los hashtags', () => {
    expect(armarCaption('x'.repeat(2200), null)).toHaveLength(2200)
    expect(() => armarCaption('x'.repeat(2195), '#abcdef')).toThrow(/2200/)
    // Los emojis cuentan como un carácter
    expect(armarCaption('😀'.repeat(2200), null)).toBeTruthy()
  })

  it('rechaza más de 30 hashtags, sumando los del texto', () => {
    const treinta = Array.from({ length: 30 }, (_, i) => `#h${i}`).join(' ')
    expect(contarHashtags(armarCaption('texto', treinta))).toBe(30)
    expect(() => armarCaption('Hola #extra', treinta)).toThrow(/31 hashtags/)
  })

  it('cuenta menciones sin confundirlas con mails', () => {
    expect(contarMenciones('Escribí a juan@mail.com o a @estudio y @otra.cuenta')).toBe(2)
    const menciones = Array.from({ length: 21 }, (_, i) => `@u${i}`).join(' ')
    expect(() => armarCaption(menciones, null)).toThrow(/menciones/)
  })
})

describe('elegirMedia', () => {
  it('video → reel; si no, imagen', () => {
    expect(elegirMedia({ video_url: 'https://x.com/v.mp4', imagen_url: 'https://x.com/i.jpg' })).toEqual({ tipo: 'REELS', url: 'https://x.com/v.mp4' })
    expect(elegirMedia({ imagen_url: 'https://x.com/i.jpeg?t=1' })).toEqual({ tipo: 'IMAGE', url: 'https://x.com/i.jpeg?t=1' })
    expect(elegirMedia({ imagen_url: 'https://x.com/sin-extension' }).tipo).toBe('IMAGE')
  })

  it('historia: el video (o la imagen) va como STORIES', () => {
    expect(elegirMedia({ video_url: 'https://x.com/v.mp4', imagen_url: 'https://x.com/i.jpg', instagram_formato: 'historia' }))
      .toEqual({ tipo: 'STORIES', url: 'https://x.com/v.mp4', esVideo: true })
    expect(elegirMedia({ imagen_url: 'https://x.com/i.jpg', instagram_formato: 'historia' }))
      .toEqual({ tipo: 'STORIES', url: 'https://x.com/i.jpg', esVideo: false })
    expect(() => elegirMedia({ instagram_formato: 'historia' })).toThrow(ERROR_SIN_MEDIA)
  })

  it('carrusel: las imágenes en orden; menos de 2 o más de 10, error claro', () => {
    const urls = ['https://s/piezas/a/placa-1.jpg', 'https://s/piezas/a/placa-2.jpg', 'https://s/piezas/a/placa-3.jpg']
    expect(elegirMedia({ imagen_url: urls[0], imagenes: urls, instagram_formato: 'carrusel' }))
      .toEqual({ tipo: 'CAROUSEL', url: urls[0], urls })
    expect(() => elegirMedia({ imagen_url: urls[0], imagenes: [urls[0]], instagram_formato: 'carrusel' })).toThrow(/al menos 2/)
    expect(() => elegirMedia({ imagenes: Array(11).fill(urls[0]), instagram_formato: 'carrusel' })).toThrow(/hasta 10/)
    expect(() => elegirMedia({ imagenes: [urls[0], 'https://s/x.png'], instagram_formato: 'carrusel' })).toThrow(/JPEG/)
  })

  it('reel y publicación siguen la regla general', () => {
    expect(elegirMedia({ video_url: 'https://x.com/v.mp4', imagen_url: 'https://x.com/i.jpg', instagram_formato: 'reel' }).tipo).toBe('REELS')
    expect(elegirMedia({ imagen_url: 'https://x.com/i.jpg', instagram_formato: 'publicacion' }).tipo).toBe('IMAGE')
  })

  it('sin imagen ni video da el error claro', () => {
    expect(() => elegirMedia({})).toThrow(ERROR_SIN_MEDIA)
    expect(() => elegirMedia({ imagen_url: '  ', video_url: null })).toThrow('Instagram necesita una imagen o un video')
  })

  it('rechaza imágenes que no son JPEG y links que no son https', () => {
    expect(() => elegirMedia({ imagen_url: 'https://x.com/i.PNG' })).toThrow(/JPEG/)
    expect(() => elegirMedia({ video_url: 'http://x.com/v.mp4' })).toThrow(/https/)
    expect(() => elegirMedia({ video_url: 'no es un link' })).toThrow(/no es válido/)
  })
})

describe('palabrasClaveEn', () => {
  it('encuentra palabras sin importar mayúsculas ni tildes', () => {
    expect(palabrasClaveEn('Hola, me DESPIDIERON ayer')).toEqual(['despidieron'])
    expect(palabrasClaveEn('consulta por mi jubilacion')).toEqual(['jubilación', 'consulta'])
    expect(palabrasClaveEn('Una sucesion y un divorcio')).toEqual(['sucesión', 'divorcio'])
    expect(palabrasClaveEn('¿Cuanto  cobran por un choque?')).toEqual(['cuánto cobran', 'choque'])
  })

  it('toma variantes que empiezan igual (plural, verbo)', () => {
    expect(palabrasClaveEn('Busco abogados laborales')).toEqual(['abogado'])
    expect(palabrasClaveEn('tuve accidentes')).toEqual(['accidente'])
    expect(palabrasClaveEn('quiero consultar')).toEqual(['consulta'])
  })

  it('ART solo como palabra entera; no encuentra palabras en medio de otras', () => {
    expect(palabrasClaveEn('La ART no me paga')).toEqual(['ART'])
    expect(palabrasClaveEn('la art rechazó el siniestro')).toEqual(['ART'])
    expect(palabrasClaveEn('Me encanta el arte y la parte del medio')).toEqual([])
    expect(palabrasClaveEn('Hermoso posteo, gracias')).toEqual([])
    expect(palabrasClaveEn('imprecisión')).toEqual([]) // "precio" dentro de otra palabra
  })

  it('vacío o sin texto', () => {
    expect(palabrasClaveEn(null)).toEqual([])
    expect(palabrasClaveEn('')).toEqual([])
  })
})

describe('firma del webhook', () => {
  it('HMAC-SHA256 con el vector de la RFC 4231 (caso 2)', async () => {
    expect(await hmacSha256Hex('Jefe', 'what do ya want for nothing?'))
      .toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843')
  })

  const cuerpo = '{"object":"instagram","entry":[{"id":"17841400000000000","messaging":[{"message":{"text":"Hola, me despidieron y quiero una consulta. ¿Cuánto cobran?"}}]}]}'
  const firma = 'sha256=30c0129826f26d422800603d51c32ae9b6c99cae03689c9726386a25e76862b4'

  it('acepta la firma correcta, como texto o como bytes', async () => {
    expect(await firmaWebhookValida(cuerpo, firma, 'secreto-de-prueba')).toBe(true)
    expect(await firmaWebhookValida(new TextEncoder().encode(cuerpo), firma.toUpperCase().replace('SHA256=', 'sha256='), 'secreto-de-prueba')).toBe(true)
  })

  it('rechaza cuerpo alterado, otro secreto, encabezado faltante o mal formado', async () => {
    expect(await firmaWebhookValida(cuerpo + ' ', firma, 'secreto-de-prueba')).toBe(false)
    expect(await firmaWebhookValida(cuerpo, firma, 'otro-secreto')).toBe(false)
    expect(await firmaWebhookValida(cuerpo, null, 'secreto-de-prueba')).toBe(false)
    expect(await firmaWebhookValida(cuerpo, firma.replace('sha256=', 'sha1='), 'secreto-de-prueba')).toBe(false)
    expect(await firmaWebhookValida(cuerpo, firma, '')).toBe(false)
  })
})

describe('state del OAuth', () => {
  it('devuelve el usuario si la firma vale y no venció', async () => {
    const t0 = 1_800_000_000_000
    const state = await firmarState('user-1', 'secreto', t0)
    expect(await leerState(state, 'secreto', t0 + 60_000)).toBe('user-1')
    expect(await leerState(state, 'secreto', t0 + STATE_VIGENCIA_MS + 1)).toBeNull()
    expect(await leerState(state, 'otro', t0)).toBeNull()
    expect(await leerState(state.replace(/^./, 'x'), 'secreto', t0)).toBeNull()
    expect(await leerState('', 'secreto', t0)).toBeNull()
    expect(await leerState('a.b.c', 'secreto', t0)).toBeNull()
  })

  it('el enlace de login es el diálogo de Facebook Login for Business con la configuración', () => {
    const u = new URL(urlAutorizacion({
      appId: '123', configId: 'cfg-9', redirectUri: 'https://x.supabase.co/functions/v1/instagram-oauth-callback', state: 'st',
    }))
    expect(u.origin + u.pathname).toBe('https://www.facebook.com/dialog/oauth')
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: '123', config_id: 'cfg-9', redirect_uri: 'https://x.supabase.co/functions/v1/instagram-oauth-callback',
      response_type: 'code', prompt: 'login', state: 'st',
    })
    expect(u.searchParams.has('scope')).toBe(false) // los permisos los fija la configuración
    expect(IG_GRAPH).toBe(`https://graph.facebook.com/${IG_GRAPH_VERSION}`)
  })

  it('canjea el code con la app de Meta y acepta tokens que no vencen', async () => {
    const fetchMock = vi.fn(async (url: URL | string) => {
      const u = new URL(String(url))
      expect(u.origin + u.pathname).toBe(`https://graph.facebook.com/${IG_GRAPH_VERSION}/oauth/access_token`)
      expect(u.searchParams.get('client_id')).toBe('app-1')
      expect(u.searchParams.get('client_secret')).toBe('sec')
      expect(u.searchParams.get('code')).toBe('abc')
      return new Response(JSON.stringify({ access_token: 'tok', token_type: 'bearer' }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      expect(await canjearCode({ appId: 'app-1', appSecret: 'sec', redirectUri: 'https://r', code: 'abc#_' }))
        .toEqual({ accessToken: 'tok', expiresIn: null })
      fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ access_token: 't2', expires_in: 5_184_000 }), { status: 200 }))
      expect(await canjearCode({ appId: 'app-1', appSecret: 'sec', redirectUri: 'https://r', code: 'abc' }))
        .toEqual({ accessToken: 't2', expiresIn: 5_184_000 })
      fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ error: { message: 'Invalid verification code', code: 100 } }), { status: 400 }))
      await expect(canjearCode({ appId: 'app-1', appSecret: 'sec', redirectUri: 'https://r', code: 'x' }))
        .rejects.toThrow('Instagram rechazó el código de autorización: Invalid verification code')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('lee las cuentas compartidas y suscribe la cuenta en graph.facebook.com', async () => {
    const llamadas: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      llamadas.push(`${init?.method ?? 'GET'} ${u.host}${u.pathname}${u.search}`)
      if (u.pathname.endsWith('/me/assigned_instagram_accounts')) {
        return new Response(JSON.stringify({ data: [{ id: '17841400000000001', username: 'estudio' }, { username: 'sin id' }] }), { status: 200 })
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 })
    }))
    try {
      expect(await cuentasAsignadas('tok')).toEqual([{ id: '17841400000000001', username: 'estudio' }])
      expect(await suscribirWebhooks('17841400000000001', 'tok')).toEqual({ success: true })
      expect(llamadas).toEqual([
        `GET graph.facebook.com/${IG_GRAPH_VERSION}/me/assigned_instagram_accounts?fields=id%2Cusername`,
        `POST graph.facebook.com/${IG_GRAPH_VERSION}/17841400000000001/subscribed_apps`,
      ])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('programación (hora de Argentina)', () => {
  // 30/11/2026 13:05 UTC = 10:05 en Argentina
  const ahora = new Date('2026-11-30T13:05:00Z')

  it('convierte a fecha y hora de Argentina', () => {
    expect(ahoraEnArgentina(ahora)).toEqual({ fecha: '2026-11-30', hora: '10:05' })
    expect(ahoraEnArgentina(new Date('2026-12-01T02:30:00Z'))).toEqual({ fecha: '2026-11-30', hora: '23:30' })
    expect(sumarDias('2026-12-01', -2)).toBe('2026-11-29')
  })

  it('sin hora publica desde las 10:00', () => {
    expect(tocaPublicar('2026-11-30', null, ahora)).toBe(true)
    expect(tocaPublicar('2026-11-30', null, new Date('2026-11-30T12:59:00Z'))).toBe(false)
  })

  it('respeta la hora cargada y las fechas pasadas o futuras', () => {
    expect(tocaPublicar('2026-11-30', '10:05:00', ahora)).toBe(true)
    expect(tocaPublicar('2026-11-30', '10:06', ahora)).toBe(false)
    expect(tocaPublicar('2026-11-29', '23:00', ahora)).toBe(true)
    expect(tocaPublicar('2026-12-01', '00:00', ahora)).toBe(false)
    expect(tocaPublicar(null, '09:00', ahora)).toBe(false)
  })
})

describe('textos', () => {
  it('la respuesta automática tiene lo pedido y entra en un mensaje directo (1000 bytes)', () => {
    expect(AUTORESPUESTA_DM).toContain('https://www.marcorossi.com.ar/agendar?utm_source=instagram&utm_medium=dm&utm_campaign=autorespuesta')
    expect(AUTORESPUESTA_DM).toContain('https://wa.me/5493813007791')
    expect(AUTORESPUESTA_DM).toMatch(/virtual y sin cargo/)
    expect(AUTORESPUESTA_DM).toMatch(/día hábil/)
    expect(new TextEncoder().encode(AUTORESPUESTA_DM).length).toBeLessThanOrEqual(1000)
    expect(RESPUESTA_PUBLICA_COMENTARIO).toBe('¡Te escribimos por privado! 📩')
  })

  it('completar y extracto', () => {
    expect(completar('Hola {usuario}, {nada}', { usuario: '@ana' })).toBe('Hola @ana, {nada}')
    expect(extracto('a\n  b')).toBe('a b')
    const largo = extracto('x'.repeat(300))
    expect(Array.from(largo)).toHaveLength(200)
    expect(largo.endsWith('…')).toBe(true)
  })
})

describe('errores de la Graph API', () => {
  it('token vencido y límite de publicaciones en castellano', () => {
    expect(mensajeGraph(400, { error: { code: 190, message: 'Error validating access token' } }, 'x').message).toMatch(/Reconectá Instagram/)
    expect(mensajeGraph(400, { error: { code: 9, error_subcode: 2207042 } }, 'x').message).toMatch(/límite/)
    expect(mensajeGraph(400, { error_type: 'OAuthException', code: 400, error_message: 'Invalid code' }, 'el código').message)
      .toBe('Instagram rechazó el código: Invalid code')
  })
})

describe('publicarEnInstagram', () => {
  function respuesta(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }

  it('imagen: crea el contenedor, publica y trae el permalink', async () => {
    const llamadas: string[] = []
    const fetchMock = vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      llamadas.push(`${init?.method ?? 'GET'} ${u.pathname}`)
      if (u.pathname.endsWith('/media')) {
        const form = new URLSearchParams(String(init?.body))
        expect(form.get('image_url')).toBe('https://firmado/i.jpg')
        expect(form.get('caption')).toBe('Hola\n\n#derecho')
        return respuesta({ id: 'cont-1' })
      }
      if (u.pathname.endsWith('/media_publish')) return respuesta({ id: 'media-1' })
      if (u.pathname.endsWith('/media-1')) return respuesta({ permalink: 'https://www.instagram.com/p/abc/' })
      return respuesta({ error: { message: 'inesperado' } }, 400)
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      const r = await publicarEnInstagram(
        { cuerpo: 'Hola', hashtags: 'derecho', imagen_url: 'https://storage/i.jpg' }, 'tok', 'ig-1',
        { resolverUrl: async () => 'https://firmado/i.jpg' },
      )
      expect(r).toEqual({ estado: 'publicado', mediaId: 'media-1', permalink: 'https://www.instagram.com/p/abc/' })
      expect(llamadas).toEqual([
        `POST /${IG_GRAPH_VERSION}/ig-1/media`, `POST /${IG_GRAPH_VERSION}/ig-1/media_publish`, `GET /${IG_GRAPH_VERSION}/media-1`,
      ])
      expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reel: si Instagram sigue procesando devuelve en_proceso', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      if (u.pathname.endsWith('/media')) {
        expect(new URLSearchParams(String(init?.body)).get('media_type')).toBe('REELS')
        return respuesta({ id: 'cont-2' })
      }
      if (u.pathname.endsWith('/cont-2')) return respuesta({ status_code: 'IN_PROGRESS' })
      return respuesta({ error: { message: 'inesperado' } }, 400)
    }))
    try {
      const r = await publicarEnInstagram({ video_url: 'https://x/v.mp4' }, 'tok', 'ig-1', { esperarMs: 0 })
      expect(r).toEqual({ estado: 'en_proceso', containerId: 'cont-2' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('coautores: solo en los reels que grabó Marco, limpios y hasta 3', () => {
    const reel = { video_url: 'https://x/v.mp4', reel_trabajo_id: 't1' }
    expect(coautoresDe(reel, '@Marquitorossi, marquitorossi, no vale')).toEqual(['marquitorossi'])
    expect(coautoresDe(reel, 'a,b,c,d')).toHaveLength(3)
    expect(coautoresDe(reel, undefined)).toEqual([])
    expect(coautoresDe({ video_url: 'https://x/v.mp4' }, 'marquitorossi')).toEqual([])
    expect(coautoresDe({ ...reel, instagram_formato: 'historia' }, 'marquitorossi')).toEqual([])
  })

  it('reel en colaboración: invita al coautor y, si Instagram lo rechaza, crea el reel sin él', async () => {
    const pedidos: (string | null)[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      if (u.pathname.endsWith('/media')) {
        const co = new URLSearchParams(String(init?.body)).get('collaborators')
        pedidos.push(co)
        return co ? respuesta({ error: { message: 'Invalid collaborator', code: 100 } }, 400) : respuesta({ id: 'cont-c' })
      }
      return respuesta({ status_code: 'IN_PROGRESS' })
    }))
    try {
      const r = await publicarEnInstagram({ video_url: 'https://x/v.mp4' }, 'tok', 'ig-1', { esperarMs: 0, coautores: ['marquitorossi'] })
      expect(r).toEqual({ estado: 'en_proceso', containerId: 'cont-c' })
      expect(pedidos).toEqual(['["marquitorossi"]', null])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('historia de video: STORIES, sin texto ni portada aunque haya cuerpo e imagen', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      if (u.pathname.endsWith('/media')) {
        const form = new URLSearchParams(String(init?.body))
        expect(form.get('media_type')).toBe('STORIES')
        expect(form.get('video_url')).toBe('https://s/historias/a.mp4')
        expect(form.get('caption')).toBeNull()
        expect(form.get('cover_url')).toBeNull()
        expect(form.get('share_to_feed')).toBeNull()
        return respuesta({ id: 'cont-h' })
      }
      if (u.pathname.endsWith('/cont-h')) return respuesta({ status_code: 'IN_PROGRESS' })
      return respuesta({ error: { message: 'inesperado' } }, 400)
    }))
    try {
      const r = await publicarEnInstagram(
        { video_url: 'https://s/historias/a.mp4', imagen_url: 'https://s/historias/a.jpg', cuerpo: 'Texto', instagram_formato: 'historia' },
        'tok', 'ig-1', { esperarMs: 0 },
      )
      expect(r).toEqual({ estado: 'en_proceso', containerId: 'cont-h' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('carrusel: un contenedor por placa, el del carrusel con los hijos en orden y el texto, y publica', async () => {
    const creados: Record<string, string | null>[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      if (u.pathname.endsWith('/ig-1/media')) {
        const form = Object.fromEntries(new URLSearchParams(String(init?.body)))
        creados.push(form)
        return respuesta({ id: form.media_type === 'CAROUSEL' ? 'cont-car' : `hijo-${creados.length}` })
      }
      if (u.pathname.endsWith('/media_publish')) {
        expect(new URLSearchParams(String(init?.body)).get('creation_id')).toBe('cont-car')
        return respuesta({ id: 'media-car' })
      }
      if (u.pathname.endsWith('/media-car')) return respuesta({ permalink: 'https://www.instagram.com/p/car/' })
      return respuesta({ error: { message: 'inesperado' } }, 400)
    }))
    try {
      const r = await publicarEnInstagram(
        {
          cuerpo: 'Texto', hashtags: '#Tucumán', instagram_formato: 'carrusel', imagen_url: 'https://s/p1.jpg',
          imagenes: ['https://s/p1.jpg', 'https://s/p2.jpg', 'https://s/p3.jpg'],
        },
        'tok', 'ig-1', { resolverUrl: async (x) => `firmado:${x}` },
      )
      expect(r).toEqual({ estado: 'publicado', mediaId: 'media-car', permalink: 'https://www.instagram.com/p/car/' })
      expect(creados.slice(0, 3)).toEqual([
        { image_url: 'firmado:https://s/p1.jpg', is_carousel_item: 'true' },
        { image_url: 'firmado:https://s/p2.jpg', is_carousel_item: 'true' },
        { image_url: 'firmado:https://s/p3.jpg', is_carousel_item: 'true' },
      ])
      expect(creados[3]).toEqual({ media_type: 'CAROUSEL', children: 'hijo-1,hijo-2,hijo-3', caption: 'Texto\n\n#Tucumán' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('carrusel que Instagram todavía no terminó: queda en_proceso con el contenedor del carrusel', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      if (u.pathname.endsWith('/ig-1/media')) {
        const form = new URLSearchParams(String(init?.body))
        return respuesta({ id: form.get('media_type') === 'CAROUSEL' ? 'cont-car' : 'hijo' })
      }
      if (u.pathname.endsWith('/media_publish')) return respuesta({ error: { message: 'no listo', code: 9007 } }, 400)
      if (u.pathname.endsWith('/cont-car')) return respuesta({ status_code: 'IN_PROGRESS' })
      return respuesta({ error: { message: 'inesperado' } }, 400)
    }))
    try {
      const r = await publicarEnInstagram(
        { cuerpo: 'Texto', instagram_formato: 'carrusel', imagenes: ['https://s/p1.jpg', 'https://s/p2.jpg'] },
        'tok', 'ig-1', { esperarMs: 0 },
      )
      expect(r).toEqual({ estado: 'en_proceso', containerId: 'cont-car' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reel con imagen JPEG: la manda firmada como portada (cover_url)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL | string, init?: RequestInit) => {
      const u = new URL(String(url))
      if (u.pathname.endsWith('/media')) {
        const form = new URLSearchParams(String(init?.body))
        expect(form.get('video_url')).toBe('firmado:https://s/reels/a.mp4')
        expect(form.get('cover_url')).toBe('firmado:https://s/reels/a.jpg')
        return respuesta({ id: 'cont-3' })
      }
      if (u.pathname.endsWith('/cont-3')) return respuesta({ status_code: 'IN_PROGRESS' })
      return respuesta({ error: { message: 'inesperado' } }, 400)
    }))
    try {
      const r = await publicarEnInstagram(
        { video_url: 'https://s/reels/a.mp4', imagen_url: 'https://s/reels/a.jpg' }, 'tok', 'ig-1',
        { esperarMs: 0, resolverUrl: async (x) => `firmado:${x}` },
      )
      expect(r).toEqual({ estado: 'en_proceso', containerId: 'cont-3' })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('sin media no llama a Instagram', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    try {
      await expect(publicarEnInstagram({ cuerpo: 'x' }, 'tok', 'ig-1')).rejects.toBeInstanceOf(IgError)
      expect(f).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
