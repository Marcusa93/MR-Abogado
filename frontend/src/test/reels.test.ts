// @vitest-environment node
//
// Lógica pura de "Hacer reels" (edge function reels-fabrica): validación de lo que devuelve la IA,
// subtítulos de cada clip y aviso de la fábrica. Los módulos de supabase/functions/_shared que se
// importan acá no usan APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  ajustarCaption, ajustarFin, ajustarInicio, ajustarTitulo, avisoAutorizado, CTA_CONSULTA, leerAviso, leerJsonClips,
  leerSegundos, mensajeReelsListos, mensajeUsuario, REELS_CAPTION_MAX, REELS_DURACION_MAX, REELS_MAX,
  REELS_TITULO_MAX, resultadosDelAviso, rutasReel, separarHashtagsFinales, subtitulosDelClip, tituloDelVideo,
  urlStorage, validarClips, type Segmento,
  ubicarApoyos,
} from '../../../supabase/functions/_shared/reels-core.ts'
import { limpiarSegmentos } from '../../../supabase/functions/_shared/transcripcion-video.ts'
import { portadaDelReel } from '../../../supabase/functions/_shared/instagram.ts'

/** Video de 10 minutos con una frase cada 5 s: [0-5], [5-10], … */
const SEGS: Segmento[] = Array.from({ length: 120 }, (_, i) => ({ inicio: i * 5, fin: i * 5 + 5, texto: `frase ${i}` }))
const DURACION = 600
const largo = (s: string) => Array.from(s).length

const clip = (extra: Record<string, unknown> = {}) => ({
  inicio: 10, fin: 50, titulo: '¿Te despidieron?', caption: 'Esto te puede pasar.', hashtags: '#laboral', por_que: 'Gancho fuerte.',
  ...extra,
})

describe('leerJsonClips', () => {
  it('lee {"clips": […]}, un array suelto y JSON con texto o markdown alrededor', () => {
    expect(leerJsonClips('{"clips":[{"inicio":1}]}')).toEqual([{ inicio: 1 }])
    expect(leerJsonClips('[{"inicio":1}]')).toEqual([{ inicio: 1 }])
    expect(leerJsonClips('```json\n{"clips":[{"inicio":2}]}\n```')).toEqual([{ inicio: 2 }])
    expect(leerJsonClips('Acá van: {"clips":[{"inicio":3}]} ¡Suerte!')).toEqual([{ inicio: 3 }])
  })

  it('devuelve null si no hay JSON o no trae clips', () => {
    expect(leerJsonClips(null)).toBeNull()
    expect(leerJsonClips('no sé')).toBeNull()
    expect(leerJsonClips('{"momentos":[]}')).toBeNull()
  })
})

describe('leerSegundos', () => {
  it('acepta números, strings y mm:ss', () => {
    expect(leerSegundos(12.5)).toBe(12.5)
    expect(leerSegundos('12,5')).toBe(12.5)
    expect(leerSegundos('1:05.5')).toBe(65.5)
    expect(leerSegundos('1:02:03')).toBe(3723)
    expect(leerSegundos('doce')).toBeNull()
    expect(leerSegundos(Number.NaN)).toBeNull()
  })
})

describe('ajuste a límites de frase', () => {
  it('un inicio a mitad de frase va al principio de la frase; un fin, al final', () => {
    expect(ajustarInicio(12.3, SEGS)).toBe(10)
    expect(ajustarFin(47.2, SEGS)).toBe(50)
    expect(ajustarInicio(10, SEGS)).toBe(10)
    expect(ajustarFin(50, SEGS)).toBe(50)
  })

  it('en un silencio entre frases va a la frase vecina si está cerca', () => {
    const conHueco: Segmento[] = [{ inicio: 0, fin: 4, texto: 'a' }, { inicio: 5, fin: 9, texto: 'b' }, { inicio: 20, fin: 25, texto: 'c' }]
    expect(ajustarInicio(4.5, conHueco)).toBe(5)
    expect(ajustarFin(10, conHueco)).toBe(9)
    expect(ajustarInicio(12, conHueco)).toBe(12) // la siguiente frase está lejos
  })
})

describe('validarClips', () => {
  it('acepta un momento válido, lo lleva a límites de frase y completa el cierre del caption', () => {
    const { clips, descartados } = validarClips([clip({ inicio: 12.3, fin: 47.2 })], { duracion: DURACION, segmentos: SEGS })
    expect(descartados).toEqual([])
    expect(clips).toHaveLength(1)
    expect(clips[0]).toMatchObject({ inicio: 10, fin: 50, titulo: '¿Te despidieron?', hashtags: '#laboral', por_que: 'Gancho fuerte.' })
    expect(clips[0].caption).toBe(`Esto te puede pasar.\n\n${CTA_CONSULTA}`)
  })

  it('acorta a 60 s terminando en un fin de frase', () => {
    const { clips } = validarClips([clip({ inicio: 100, fin: 190 })], { duracion: DURACION, segmentos: SEGS })
    expect(clips[0].inicio).toBe(100)
    expect(clips[0].fin).toBe(160)
    expect(clips[0].fin - clips[0].inicio).toBeLessThanOrEqual(REELS_DURACION_MAX)
  })

  it('recorta los tiempos al largo del video', () => {
    const { clips } = validarClips([clip({ inicio: -5, fin: 40 }), clip({ inicio: 560, fin: 640 })], { duracion: DURACION, segmentos: SEGS })
    expect(clips.map((c) => [c.inicio, c.fin])).toEqual([[0, 40], [560, 600]])
  })

  it('descarta tiempos inválidos, fuera del video, al revés, demasiado cortos y sin caption', () => {
    const { clips, descartados } = validarClips([
      clip({ inicio: 'x' }),
      clip({ inicio: 700, fin: 740 }),
      clip({ inicio: 50, fin: 20 }),
      clip({ inicio: 200, fin: 208 }),
      clip({ inicio: 300, fin: 340, caption: '   ' }),
      'no soy un clip',
    ], { duracion: DURACION, segmentos: SEGS })
    expect(clips).toEqual([])
    expect(descartados.map((d) => d.motivo)).toEqual([
      'tiempos inválidos', 'fuera del video', 'el fin es anterior al inicio', 'demasiado corto', 'sin caption', 'no es un objeto',
    ])
  })

  it('descarta los momentos que se superponen y se queda con un máximo de 5', () => {
    const crudos = [
      clip({ inicio: 0, fin: 40 }),
      clip({ inicio: 20, fin: 60 }), // se superpone con el primero
      ...[100, 160, 220, 280, 340, 400].map((i) => clip({ inicio: i, fin: i + 40 })),
    ]
    const { clips, descartados } = validarClips(crudos, { duracion: DURACION, segmentos: SEGS })
    expect(clips).toHaveLength(REELS_MAX)
    expect(clips.map((c) => c.inicio)).toEqual([0, 100, 160, 220, 280])
    expect(descartados.map((d) => d.motivo)).toEqual(['se superpone con otro momento', 'ya hay suficientes momentos', 'ya hay suficientes momentos'])
  })

  it('limita el título, saca los hashtags del caption y normaliza los hashtags', () => {
    const { clips } = validarClips([clip({
      titulo: '"Lo que nadie te cuenta sobre los despidos sin causa en Tucumán y por qué importa tanto" #laboral',
      caption: 'Primera línea.\n\n#despido #laboral',
      hashtags: ['DerechoLaboral', '#tucuman', 'laboral'],
    })], { duracion: DURACION, segmentos: SEGS })
    expect(largo(clips[0].titulo)).toBeLessThanOrEqual(REELS_TITULO_MAX)
    expect(clips[0].titulo).not.toMatch(/["#]/)
    expect(clips[0].caption).not.toContain('#despido')
    expect(clips[0].hashtags).toBe('#DerechoLaboral #tucuman #laboral #despido')
  })

  it('sin título usa la primera línea del caption', () => {
    const { clips } = validarClips([clip({ titulo: '', caption: '¿Sabías que el WhatsApp puede ser prueba?\n\nTe cuento.' })], { duracion: DURACION, segmentos: SEGS })
    expect(clips[0].titulo).toBe('¿Sabías que el WhatsApp puede ser prueba?')
  })
})

describe('ajustarCaption', () => {
  it('deja como está un caption que ya cierra con la consulta en el sitio', () => {
    const t = 'Gancho.\n\nDesarrollo.\n\nConsultanos de forma presencial o virtual en www.marcorossi.com.ar'
    expect(ajustarCaption(t)).toBe(t)
  })

  it('normaliza el link del sitio', () => {
    expect(ajustarCaption('Gancho.\n\nAgendá tu consulta en https://marcorossi.com.ar/'))
      .toBe('Gancho.\n\nAgendá tu consulta en www.marcorossi.com.ar')
  })

  it('acepta el cierre con la primera consulta virtual sin cargo', () => {
    const t = 'Gancho.\n\nPedí tu primera consulta, virtual y sin cargo, en www.marcorossi.com.ar'
    expect(ajustarCaption(t)).toBe(t)
  })

  it('reemplaza el cierre viejo de los 20 minutos', () => {
    expect(ajustarCaption('Gancho.\n\nConsulta virtual gratis de 20 minutos en www.marcorossi.com.ar'))
      .toBe(`Gancho.\n\n${CTA_CONSULTA}`)
  })

  it('reemplaza un cierre que promete algo gratis sin decir que es virtual', () => {
    expect(ajustarCaption('Gancho.\n\nConsulta gratis sin límite en www.marcorossi.com.ar'))
      .toBe(`Gancho.\n\n${CTA_CONSULTA}`)
  })

  it('agrega el cierre si falta', () => {
    expect(ajustarCaption('Gancho.')).toBe(`Gancho.\n\n${CTA_CONSULTA}`)
  })

  it('un caption largo se recorta a 600 caracteres y conserva el cierre', () => {
    const largoTexto = `${'Una oración con algo de contenido. '.repeat(40)}\n\nConsulta gratis en www.marcorossi.com.ar`
    const c = ajustarCaption(largoTexto)
    expect(largo(c)).toBeLessThanOrEqual(REELS_CAPTION_MAX)
    expect(c.endsWith(CTA_CONSULTA)).toBe(true)
    expect(c.match(/marcorossi\.com\.ar/g)).toHaveLength(1)
  })
})

describe('ajustarTitulo y separarHashtagsFinales', () => {
  it('saca comillas y hashtags del título', () => {
    expect(ajustarTitulo('«¿Te despidieron?» #laboral')).toBe('¿Te despidieron?')
  })

  it('separa las líneas finales de hashtags', () => {
    expect(separarHashtagsFinales('Texto\n\n#a #b\n#c')).toEqual({ cuerpo: 'Texto', hashtags: '#a #b #c' })
    expect(separarHashtagsFinales('Texto con #hashtag adentro')).toEqual({ cuerpo: 'Texto con #hashtag adentro', hashtags: '' })
  })
})

describe('subtitulosDelClip', () => {
  const segs: Segmento[] = [
    { inicio: 0, fin: 4, texto: 'antes del clip' },
    { inicio: 4, fin: 10, texto: 'uno dos tres cuatro cinco seis' },
    { inicio: 10, fin: 14, texto: '  dentro   del clip ' },
    { inicio: 14, fin: 16, texto: '' },
    { inicio: 16, fin: 22, texto: 'a b c d e f' },
    { inicio: 22, fin: 30, texto: 'después del clip' },
  ]

  it('toma las frases que caen en el clip, con los tiempos del video fuente', () => {
    expect(subtitulosDelClip(segs, 10, 22)).toEqual([
      { inicio: 10, fin: 14, texto: 'dentro del clip' },
      { inicio: 16, fin: 22, texto: 'a b c d e f' },
    ])
  })

  it('no toma la frase que termina justo donde empieza el clip ni la que empieza donde termina', () => {
    const r = subtitulosDelClip(segs, 4, 10)
    expect(r).toEqual([{ inicio: 4, fin: 10, texto: 'uno dos tres cuatro cinco seis' }])
  })

  it('una frase partida por el corte se queda con las palabras de adentro', () => {
    // [4-10] tiene 6 palabras, una por segundo: el clip arranca en 7 → "cuatro cinco seis"
    expect(subtitulosDelClip(segs, 7, 14)).toEqual([
      { inicio: 7, fin: 10, texto: 'cuatro cinco seis' },
      { inicio: 10, fin: 14, texto: 'dentro del clip' },
    ])
    // [16-22] con el clip terminando en 19 → "a b c"
    expect(subtitulosDelClip(segs, 10, 19)).toEqual([
      { inicio: 10, fin: 14, texto: 'dentro del clip' },
      { inicio: 16, fin: 19, texto: 'a b c' },
    ])
  })
})

describe('limpiarSegmentos (Whisper verbose_json)', () => {
  it('pasa a {inicio, fin, texto}, ordena y saca silencios y alucinaciones', () => {
    expect(limpiarSegmentos([
      { start: 5, end: 8, text: ' segunda ' },
      { start: 0, end: 4, text: 'primera' },
      { start: 8, end: 9, text: 'Gracias por ver' },
      { start: 9, end: 12, text: 'ruido', no_speech_prob: 0.9, avg_logprob: -1.2 },
      { start: 12, end: 12, text: 'sin duración' },
    ])).toEqual([
      { inicio: 0, fin: 4, texto: 'primera' },
      { inicio: 5, fin: 8, texto: 'segunda' },
    ])
  })
})

describe('pedido a la IA', () => {
  it('arma la transcripción con tiempos y avisa si se recortó', () => {
    const corto = mensajeUsuario({ titulo: 'Charla', duracion: DURACION, segmentos: SEGS.slice(0, 2), contexto: 'Despidos', maxChars: 10_000 })
    expect(corto.mensaje).toContain('Video: «Charla» (duración 10:00, 2 segmentos).')
    expect(corto.mensaje).toContain('Indicación de Marco para elegir: Despidos')
    expect(corto.mensaje).toContain('[0.0-5.0] frase 0\n[5.0-10.0] frase 1')
    expect(corto.hasta).toBe(DURACION)

    const recortado = mensajeUsuario({ titulo: 'Charla', duracion: DURACION, segmentos: SEGS, maxChars: 200 })
    expect(recortado.mensaje).toContain('La transcripción está recortada')
    expect(recortado.hasta).toBeLessThan(DURACION)
  })

  it('el título del video sale del nombre del archivo, sin el prefijo de la subida', () => {
    expect(tituloDelVideo('u1/0b6d3f7e-6a1c-4f1e-9a55-1c2d3e4f5a6b-charla_ia_y_derecho.mp4')).toBe('charla ia y derecho')
    expect(tituloDelVideo('u1/x.mp4', 'Clase UNT 2026.mov')).toBe('Clase UNT 2026')
  })
})

describe('aviso de la fábrica', () => {
  it('el secreto se compara completo; vacío o ausente no autoriza', () => {
    expect(avisoAutorizado('s3creto-largo', 's3creto-largo')).toBe(true)
    expect(avisoAutorizado('s3creto-larga', 's3creto-largo')).toBe(false)
    expect(avisoAutorizado('s3creto', 's3creto-largo')).toBe(false)
    expect(avisoAutorizado(null, 's3creto-largo')).toBe(false)
    expect(avisoAutorizado('', '')).toBe(false)
    expect(avisoAutorizado('algo', undefined)).toBe(false)
  })

  it('lee el aviso y arma el resultado por contenido', () => {
    const a = leerAviso({
      trabajo: 't-1', estado: 'listo',
      clips: [{ id: 'c1', estado: 'listo', duracion: 41.2 }, { id: 'c2', estado: 'error', error: 'ffmpeg salió con 1' }, { estado: 'listo' }],
    })
    expect(a).not.toBeNull()
    expect(a!.clips).toHaveLength(2)
    expect(resultadosDelAviso(a!, ['c1', 'c2', 'c3'])).toEqual([
      { id: 'c1', listo: true, error: null, duracion: 41.2 },
      { id: 'c2', listo: false, error: 'ffmpeg salió con 1', duracion: null },
      { id: 'c3', listo: false, error: 'La fábrica no terminó este clip.', duracion: null },
    ])
  })

  it('un error de todo el trabajo se aplica a los clips sin error propio', () => {
    const a = leerAviso({ trabajo: 't-2', estado: 'error', error: 'no pude bajar el video (403)', clips: [{ id: 'c1', estado: 'pendiente' }] })!
    expect(resultadosDelAviso(a, ['c1'])[0]).toEqual({ id: 'c1', listo: false, error: 'no pude bajar el video (403)', duracion: null })
  })

  it('rechaza avisos sin trabajo o sin clips', () => {
    expect(leerAviso(null)).toBeNull()
    expect(leerAviso({ clips: [] })).toBeNull()
    expect(leerAviso({ trabajo: 't', clips: 'x' })).toBeNull()
  })

  it('mensaje para Marco', () => {
    expect(mensajeReelsListos(3, 3, 'Charla')).toBe('🎬 Tus 3 reels de «Charla» están listos para revisar en Contenidos')
    expect(mensajeReelsListos(1, 1, 'Charla')).toBe('🎬 Tu reel de «Charla» está listo para revisar en Contenidos')
    expect(mensajeReelsListos(2, 3, 'Charla')).toContain('Uno no se pudo cortar')
    expect(mensajeReelsListos(0, 3, 'Charla')).toMatch(/^No se pudieron cortar/)
  })
})

describe('archivos del reel', () => {
  it('rutas y link con el formato que firma instagram-contenidos', () => {
    expect(rutasReel('abc')).toEqual({ video: 'reels/abc.mp4', portada: 'reels/abc.jpg' })
    expect(urlStorage('https://p.supabase.co/', 'contenidos-media', 'reels/abc.mp4'))
      .toBe('https://p.supabase.co/storage/v1/object/public/contenidos-media/reels/abc.mp4')
  })

  it('la portada del reel es la imagen JPEG del contenido con video', () => {
    expect(portadaDelReel({ video_url: 'https://x/v.mp4', imagen_url: 'https://x/p.jpg' })).toBe('https://x/p.jpg')
    expect(portadaDelReel({ video_url: 'https://x/v.mp4', imagen_url: 'https://x/p.png' })).toBeNull()
    expect(portadaDelReel({ video_url: null, imagen_url: 'https://x/p.jpg' })).toBeNull()
    expect(portadaDelReel({ video_url: 'https://x/v.mp4', imagen_url: 'http://x/p.jpg' })).toBeNull()
  })
})

describe('leerInserciones (tomas de apoyo)', () => {
  it('deja las que caen lejos del título y del cierre, recorta las largas y no superpone', async () => {
    const { leerInserciones } = await import('../../../supabase/functions/_shared/reels-core.ts')
    const r = leerInserciones([
      { inicio: 11, fin: 13, busqueda: 'título' },                 // antes de inicio+4 (14): afuera
      { inicio: 15, fin: 25, busqueda: 'recibo', busqueda_en: 'payslip' }, // se recorta a 4,5 s
      { inicio: 17, fin: 20, busqueda: 'choca' },                  // se superpone: afuera
      { inicio: 30, fin: 31, busqueda: 'corta' },                  // menos de 2 s: afuera
      { inicio: 40, fin: 44, busqueda: 'cierre' },                 // termina después de fin-3 (42): se recorta a 2 s
      { inicio: 33, fin: 36, busqueda: '', busqueda_en: '' },      // sin búsqueda: afuera
    ], 10, 45)
    expect(r).toEqual([
      { inicio: 15, fin: 19.5, busqueda: 'recibo', busqueda_en: 'payslip' },
      { inicio: 40, fin: 42, busqueda: 'cierre', busqueda_en: '' },
    ])
  })
})


// Efectos de edición (06/12/2026): palabra grande detrás o adelante y etiquetas con ícono.
import { leerEfectos } from '../../../supabase/functions/_shared/reels-core.ts'

describe('leerEfectos', () => {
  const segs = [
    { inicio: 10, fin: 13, texto: 'Si te despidieron sin causa,' },
    { inicio: 13, fin: 18, texto: 'tenés que mandar el telegrama dentro de los 30 días.' },
    { inicio: 18, fin: 25, texto: 'Guardá todos los recibos y los mensajes del celular.' },
    { inicio: 25, fin: 40, texto: 'Después, consultá con un abogado.' },
  ]
  it('acepta la palabra del gancho detrás y una adelante que se dice en ese momento', () => {
    const fx = leerEfectos({
      palabras: [
        { inicio: 10.2, fin: 12.8, arriba: 'te despidieron sin', palabra: 'causa', estilo: 'liquido', atras: true },
        { inicio: 15, fin: 17, arriba: 'mandar el', palabra: 'telegrama', estilo: 'papel', atras: true, entrada: 'barrido' },
      ],
      etiquetas: [{ inicio: 20, fin: 22.5, texto: 'Recibos', icono: 'documento' }],
    }, 10, 40, segs)
    expect(fx.palabras).toHaveLength(2)
    expect(fx.palabras[0]).toMatchObject({ palabra: 'causa', atras: true, estilo: 'liquido', arriba: 'te despidieron sin' })
    // Solo la primera puede ir detrás.
    expect(fx.palabras[1]).toMatchObject({ palabra: 'telegrama', atras: false, estilo: 'papel', entrada: 'barrido' })
    // Sin entrada pedida, la elige la fábrica.
    expect(fx.palabras[0].entrada).toBeUndefined()
    expect(fx.etiquetas).toEqual([{ inicio: 20, fin: 22.5, texto: 'Recibos', icono: 'documento' }])
  })
  it('descarta una palabra que Marco no dice en ese momento y un ícono fuera de la lista', () => {
    const fx = leerEfectos({
      palabras: [{ inicio: 10.2, fin: 12.5, palabra: 'indemnización', atras: true }],
      etiquetas: [{ inicio: 20, fin: 22, texto: 'Celular', icono: 'cohete' }],
    }, 10, 40, segs)
    expect(fx.palabras).toEqual([])
    expect(fx.etiquetas[0].icono).toBe('alerta')
  })
  it('no pone una palabra encima de una toma de apoyo ni dos muy juntas', () => {
    const fx = leerEfectos({
      palabras: [
        { inicio: 13.5, fin: 15, palabra: 'telegrama' },
        { inicio: 15.5, fin: 17, palabra: 'días' },
        { inicio: 20, fin: 22, palabra: 'recibos' },
      ],
    }, 10, 40, segs, [{ inicio: 19.5, fin: 23, busqueda: 'recibo', busqueda_en: 'receipt' }])
    expect(fx.palabras.map((p) => p.palabra)).toEqual(['telegrama'])
  })
  it('sin efectos, listas vacías', () => {
    expect(leerEfectos(undefined, 10, 40, segs)).toEqual({ palabras: [], etiquetas: [], recursos: [] })
  })
  it('mostaza y dorado (nombres viejos) salen en el azul del logo', () => {
    const fx = leerEfectos({ palabras: [
      { inicio: 15, fin: 17, palabra: 'telegrama', estilo: 'mostaza' },
      { inicio: 20, fin: 22, palabra: 'recibos', estilo: 'dorado' },
      { inicio: 25, fin: 27, palabra: 'abogado' },
    ] }, 10, 40, segs)
    expect(fx.palabras.map((p) => p.estilo)).toEqual(['azul', 'azul', 'azul'])
  })
  it('recursos: WhatsApp y documento solo cuando Marco los nombra; la lista con lo que dice', () => {
    const largos = [
      { inicio: 10, fin: 14, texto: 'Te cuento cómo se prueba un despido.' },
      { inicio: 14, fin: 18, texto: 'Primero, el telegrama que mandaste.' },
      { inicio: 18, fin: 24, texto: 'Después, los recibos, los testigos y los mensajes.' },
      { inicio: 24, fin: 29, texto: 'Si tu jefe te escribió por WhatsApp, guardalo.' },
      { inicio: 29, fin: 40, texto: 'Con eso ya tenés mucho para arrancar.' },
    ]
    const fx = leerEfectos({
      recursos: [
        { tipo: 'documento', inicio: 14.2, fin: 17.5, titulo: 'Telegrama laboral', sello: 'ENVIADO' },
        { tipo: 'lista', inicio: 18, fin: 23.5, titulo: 'Pruebas', items: [
          { texto: 'Recibos', inicio: 19 }, { texto: 'Testigos', inicio: 20.5 }, { texto: 'Mensajes', inicio: 22 }, { texto: 'Cámaras', inicio: 22.5 },
        ] },
        { tipo: 'whatsapp', inicio: 24.5, fin: 32, de: 'Tu jefe', mensajes: ['Mañana no vengas más'] },
        { tipo: 'camara', inicio: 30, fin: 33 },
        { tipo: 'cohete', inicio: 34, fin: 36 },
      ],
    }, 10, 40, largos)
    expect(fx.recursos.map((r) => r.tipo)).toEqual(['documento', 'lista', 'whatsapp'])
    expect(fx.recursos[0]).toMatchObject({ titulo: 'Telegrama laboral', sello: 'ENVIADO' })
    // «Cámaras» no se dice: queda afuera de la lista.
    expect(fx.recursos[1].items?.map((i) => i.texto)).toEqual(['Recibos', 'Testigos', 'Mensajes'])
    // Hasta 6 s.
    expect(fx.recursos[2]).toMatchObject({ de: 'Tu jefe', fin: 30.5 })
  })
  it('recursos: no en el título ni encima de una etiqueta', () => {
    const fx = leerEfectos({
      etiquetas: [{ inicio: 20, fin: 22.5, texto: 'Mensajes', icono: 'mensaje' }],
      recursos: [
        { tipo: 'documento', inicio: 11, fin: 13, titulo: 'Telegrama' },
        { tipo: 'whatsapp', inicio: 21, fin: 24, mensajes: ['Hola'] },
      ],
    }, 10, 40, segs)
    expect(fx.recursos).toEqual([])
  })
})

describe('ubicarApoyos (armado por tomas)', () => {
  it('usa primero las inserciones de la IA', () => {
    expect(ubicarApoyos([{ inicio: 10, fin: 13 }], 1, 0, 45)).toEqual([{ inicio: 10, fin: 13 }])
  })
  it('reparte las que faltan sin pisarse, lejos del título y del cierre', () => {
    const t = ubicarApoyos([], 3, 0, 45)
    expect(t).toHaveLength(3)
    for (const x of t) {
      expect(x.inicio).toBeGreaterThanOrEqual(4)
      expect(x.fin).toBeLessThanOrEqual(42)
      expect(x.fin - x.inicio).toBeCloseTo(3)
    }
    for (let i = 1; i < t.length; i++) expect(t[i].inicio).toBeGreaterThanOrEqual(t[i - 1].fin)
  })
  it('no pisa una palabra grande', () => {
    const t = ubicarApoyos([], 2, 0, 30, [{ inicio: 10, fin: 14 }])
    for (const x of t) expect(x.fin <= 9.5 || x.inicio >= 14.5).toBe(true)
  })
  it('sin lugar, no inventa', () => {
    expect(ubicarApoyos([], 2, 0, 8)).toEqual([])
  })
})
