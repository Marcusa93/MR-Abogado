// Piezas de Instagram armadas por la fábrica de contenidos de la VPS (vps/fabrica-contenidos) desde un texto corto:
//   historia     video 9:16 (plantilla vps/plantillas-video/historia-dato), con o sin voz; sin texto de publicación
//   reel         el mismo video con las zonas seguras del reel, más el texto de la publicación y hashtags
//   publicacion  una placa fija 4:5 (plantilla vps/plantillas-video/placa) con texto y hashtags
//   carrusel     de 4 a 7 placas 4:5: portada, puntos numerados y cierre, con texto y hashtags
// La IA escribe los textos (y la locución, si va con voz) solo con lo que dice el material y elige qué buscar en
// el banco de videos; la VPS arma la pieza y, con voz, la lee Daniela (Piper, es_AR, local en la VPS).
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/historias-core.test.ts.

export const HISTORIAS_BUCKET = 'contenidos-media'
/** Cierres permitidos: el primero es el de siempre; el segundo, para piezas de honorarios o precios. */
/** Llamada del cierre (05/12/2026, Marco: la primera consulta es virtual y sin cargo, con un diagnóstico del caso). */
export const CIERRES = ['Primera consulta virtual sin cargo', 'Pedí tu turno'] as const
export const PLANTILLA_HISTORIA = 'historia-dato'
export const PLANTILLA_PLACA = 'placa'

export const FORMATOS = ['historia', 'reel', 'publicacion', 'carrusel'] as const
export type FormatoPieza = typeof FORMATOS[number]

export function esFormato(v: unknown): v is FormatoPieza {
  return typeof v === 'string' && (FORMATOS as readonly string[]).includes(v)
}
/** Historia y reel son videos; publicación y carrusel, imágenes fijas. */
export function esVideo(f: FormatoPieza): boolean {
  return f === 'historia' || f === 'reel'
}
/** Con voz solo los videos. Las historias no llevan texto de publicación. */
export function llevaCaption(f: FormatoPieza): boolean {
  return f !== 'historia'
}

export const NOMBRE_FORMATO: Record<FormatoPieza, { nombre: string; articulo: 'la' | 'el'; listo: string }> = {
  historia: { nombre: 'historia', articulo: 'la', listo: 'lista' },
  reel: { nombre: 'reel', articulo: 'el', listo: 'listo' },
  publicacion: { nombre: 'publicación', articulo: 'la', listo: 'lista' },
  carrusel: { nombre: 'carrusel', articulo: 'el', listo: 'listo' },
}

/** Todo lo de una pieza va en su carpeta: piezas/<contenido>/video.mp4, portada.jpg, placa-1.jpg… */
export function rutasPieza(contenidoId: string) {
  return {
    video: `piezas/${contenidoId}/video.mp4`,
    portada: `piezas/${contenidoId}/portada.jpg`,
    /** La otra cara (portadas-core.ts). */
    portada_b: `piezas/${contenidoId}/portada-b.jpg`,
    placa: (n: number) => `piezas/${contenidoId}/placa-${n}.jpg`,
  }
}

// ── Pedido a la IA ──────────────────────────────────────────────────────────

const BASE = `Sos el editor de Instagram del Estudio Jurídico Marco Rossi (Tucumán, Argentina): derecho laboral, civil, familia, previsional y daños. Escribís para el público general, no para abogados.

El material que te paso puede ser:
- un dato jurídico útil (un plazo, un derecho, un monto), o
- un aviso del estudio: en qué se especializa, honorarios, horarios, novedades. A veces viene como pedido ("subí una historia diciendo que…"): escribí la pieza, no le contestes al pedido.`

// La voz de los videos es la de Marco, bien tucumano (06/12/2026): un texto escrito como habla él saca más su tonada
// que uno de libro. Lo usan la locución de historias y reels y el guion de los videos por escenas.
export const TONADA_LOCUCION = 'La voz es la de Marco, tucumano: escribí lo que dice como lo diría él, coloquial y tucumano sin caricatura. Voseo, algún «mirá», «nomás» o «eh», el pretérito perfecto donde un tucumano lo usa («te han despedido», «ha salido la ley») y algún diminutivo («un ratito»). Uno o dos giros por texto, nunca en los datos legales.'

const REGLAS = `Reglas:
- No inventes plazos, montos, artículos, leyes, especialidades ni datos que el material no diga. Si el material no alcanza para una pieza concreta y correcta, devolvé {"error": "motivo breve"}.
- Voseo rioplatense (tenés, podés, consultá), claro y directo. Sin emojis, sin signos de exclamación de más.
- En la locución: ${TONADA_LOCUCION}
- Nada que identifique a un cliente ni a un caso concreto del estudio.
- El gancho (título, portada, primera línea) no abre con una pregunta por costumbre: preferí un dato, el error común, mito y realidad, una cantidad («3 cosas que…») o qué hacer primero. Si el material trae una línea «Arranque:», usala como gancho (podés acortarla) y no la repitas como texto.`

const CAMPOS = {
  eyebrow: '"eyebrow": "área o rótulo, 1 a 3 palabras (ej. Derecho laboral, Previsional, Honorarios, El estudio)"',
  titulo: '"titulo": "frase gancho, hasta 6 palabras (ej. El despido también tiene plazo); pregunta solo si el arranque lo es"',
  cuerpo: '"cuerpo": "el dato o el aviso en una frase de hasta 16 palabras; la cifra, plazo o palabra clave va entre [corchetes], una sola vez"',
  fuente: '"fuente": "norma y artículo, SOLO si están en el material (ej. Art. 256, Ley de Contrato de Trabajo); si no, cadena vacía"',
  cierre: '"cierre": "Primera consulta virtual sin cargo, salvo que la pieza hable de honorarios, precios o costos de consultas: entonces Pedí tu turno"',
  locucion: '"locucion": "lo que dice la voz: 20 a 40 palabras, natural, como lo diría Marco (ver la tonada en las reglas); los números y montos en palabras (cuatrocientos mil pesos, diez días); termina invitando a la primera consulta virtual sin cargo, con un diagnóstico del caso, en marcorossi punto com punto ar"',
  caption: '"caption": "el texto de la publicación: 350 a 1000 caracteres. La primera línea engancha (una frase corta y concreta; pregunta solo si el arranque lo es); después explicás el dato o el aviso en 2 o 3 párrafos cortos separados por una línea en blanco; termina invitando a la primera consulta, virtual y sin cargo, con un diagnóstico del caso (por mensaje o en marcorossi.com.ar). Sin hashtags adentro"',
  hashtags: '"hashtags": "5 a 8 hashtags en español separados por espacios, del tema y de Tucumán (ej. #DerechoLaboral #Tucumán #Abogados)"',
  busqueda: '"busqueda": "2 a 4 palabras en español para buscar el fondo en un banco de stock: algo visual y neutro que acompañe el tema (oficina, documentos, ciudad, manos firmando, personas mayores, calculadora); sin personas reconocibles ni marcas"',
  busqueda_en: '"busqueda_en": "la misma búsqueda en inglés, 2 a 4 palabras (ej. office documents, hands signing contract, elderly couple)"',
  prompt_imagen: '"prompt_imagen": "en inglés, una escena para dibujar de fondo que acompañe el tema: el lugar, los objetos y lo que pasa, con personajes simples (sin personas reales); sin texto ni números"',
  por_que: '"por_que": "una línea para Marco: por qué sirve esta pieza"',
}

const QUE_ES: Record<FormatoPieza, string> = {
  historia: 'Armás UNA historia de Instagram: una placa con texto sobre un video de fondo y, si se pide, una voz que la lee. Las historias no llevan texto de publicación.',
  reel: 'Armás UN reel corto: una placa con texto sobre un video de fondo y, si se pide, una voz que la lee; más el texto de la publicación que acompaña al reel.',
  publicacion: 'Armás UNA publicación de Instagram: una placa fija con texto, más el texto de la publicación.',
  carrusel: 'Armás UN carrusel de Instagram: una portada, de 2 a 5 placas numeradas con un punto cada una y una placa de cierre, más el texto de la publicación. Cada punto es una idea distinta que sale del material; si el material da para 2, son 2: no rellenes.',
}

function forma(f: FormatoPieza): string {
  const c = CAMPOS
  if (f === 'carrusel') {
    return [
      c.eyebrow,
      '"titulo": "título de la portada: frase gancho, hasta 7 palabras (ej. 3 papeles que no tenés que firmar)"',
      '"bajada": "bajada de la portada: hasta 14 palabras; puede llevar una palabra clave entre [corchetes]"',
      '"puntos": [{ "titulo": "hasta 5 palabras", "texto": "hasta 24 palabras; la cifra, plazo o palabra clave entre [corchetes], una sola vez" }]   (de 2 a 5)',
      c.fuente,
      '"pregunta_cierre": "pregunta o frase de la placa de cierre, hasta 6 palabras (ej. ¿Te pasó algo así?)"',
      '"texto_cierre": "hasta 14 palabras invitando a la primera consulta (virtual y sin cargo, con un diagnóstico del caso), sin inventar otras condiciones"',
      c.cierre, c.caption, c.hashtags, c.busqueda, c.busqueda_en, c.prompt_imagen, c.por_que,
    ].join(',\n  ')
  }
  const campos = [c.eyebrow, c.titulo, c.cuerpo, c.fuente, c.cierre]
  if (esVideo(f)) campos.push(c.locucion)
  if (llevaCaption(f)) campos.push(c.caption, c.hashtags)
  campos.push(c.busqueda, c.busqueda_en, c.prompt_imagen, c.por_que)
  return campos.join(',\n  ')
}

/** Instrucciones de sistema para un formato. */
export function piezaSystem(f: FormatoPieza): string {
  return `${BASE}\n\n${QUE_ES[f]}\n\nDevolvé SOLO un JSON con esta forma:\n{\n  ${forma(f)}\n}\n\n${REGLAS}`
}

/** La de siempre, para quien todavía la importe. */
export const HISTORIA_SYSTEM = piezaSystem('historia')

// ── Validación ──────────────────────────────────────────────────────────────

export interface PuntoCarrusel {
  titulo: string
  texto: string
}

export interface PiezaTextos {
  formato: FormatoPieza
  eyebrow: string
  /** Título de la placa (en el carrusel, el de la portada). */
  titulo: string
  /** Dato de la placa (en el carrusel, la bajada de la portada). */
  cuerpo: string
  fuente: string
  /** Llamada a la acción del cierre: la primera consulta virtual sin cargo, o el turno cuando se habla de honorarios. */
  cierre: typeof CIERRES[number]
  /** Texto para la voz (Piper, Daniela); vacío si no va o si la IA no lo escribió bien. */
  locucion: string
  /** Texto de la publicación (reel, publicación y carrusel). */
  caption: string
  /** Hashtags separados por espacios. */
  hashtags: string
  puntos: PuntoCarrusel[]
  pregunta_cierre: string
  texto_cierre: string
  busqueda: string
  /** La búsqueda del fondo en inglés (Pixabay tiene más material en inglés). */
  busqueda_en: string
  /** Escena en inglés para dibujar el fondo cuando se elige un estilo de dibujo. */
  prompt_imagen: string
  por_que: string
}

/** Compatibilidad: las historias de antes. */
export type HistoriaTextos = PiezaTextos

const sinEmojis = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim()
const palabras = (s: string) => s.replace(/[[\]]/g, '').split(/\s+/).filter(Boolean).length

/** Texto de varias líneas: sin emojis, líneas limpias y como mucho una línea en blanco seguida. */
function textoLargo(s: string, max: number): string {
  return s.replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '')
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, max).trim()
}

/** Un solo resaltado y bien cerrado; si hay más de uno, queda el primero; si está roto, se saca. */
export function normalizarResalto(s: string): string {
  const marcas = s.match(/\[[^\]]+\]/g) ?? []
  if (marcas.length === 1 && !/[[\]]/.test(s.replace(marcas[0], ''))) return s
  const limpio = s.replace(/[[\]]/g, '')
  const primero = marcas[0]
  return primero ? limpio.replace(primero.slice(1, -1), primero) : limpio
}

/** Hashtags limpios: con #, sin repetir, hasta 10. */
export function limpiarHashtags(s: string): string {
  const vistos = new Set<string>()
  const salida: string[] = []
  for (const t of s.split(/[\s,]+/)) {
    const h = t.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '')
    if (!h || vistos.has(h.toLowerCase())) continue
    vistos.add(h.toLowerCase())
    salida.push(`#${h}`)
    if (salida.length === 10) break
  }
  return salida.join(' ')
}

/** `definitivo`: el material no da para la pieza; pedirla de nuevo no cambia nada. */
export type ResultadoPieza = { ok: true; h: PiezaTextos } | { ok: false; motivo: string; definitivo?: boolean }

/** Valida y limpia lo que devolvió la IA para un formato. Devuelve los textos o el motivo por el que no sirve. */
export function validarPieza(formato: FormatoPieza, crudo: string | null): ResultadoPieza {
  if (!crudo) return { ok: false, motivo: 'La IA no respondió' }
  let j: Record<string, unknown>
  try {
    j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch {
    return { ok: false, motivo: 'La IA no devolvió JSON' }
  }
  if (typeof j.error === 'string' && j.error) return { ok: false, motivo: `La IA no encontró un dato concreto: ${j.error}`, definitivo: true }
  const entero = (k: string) => sinEmojis(String(j[k] ?? ''))
  const txt = (k: string, max: number) => entero(k).slice(0, max)
  const carrusel = formato === 'carrusel'

  const h: PiezaTextos = {
    formato,
    eyebrow: txt('eyebrow', 40),
    titulo: txt('titulo', 70),
    cuerpo: txt(carrusel ? 'bajada' : 'cuerpo', 140),
    fuente: txt('fuente', 80),
    cierre: /turno/i.test(String(j.cierre ?? '')) ? CIERRES[1] : CIERRES[0],
    locucion: esVideo(formato) ? txt('locucion', 420).replace(/[[\]]/g, '') : '',
    caption: llevaCaption(formato) ? textoLargo(String(j.caption ?? ''), 1800) : '',
    hashtags: llevaCaption(formato) ? limpiarHashtags(String(j.hashtags ?? '')) : '',
    puntos: [],
    pregunta_cierre: carrusel ? txt('pregunta_cierre', 60) : '',
    texto_cierre: carrusel ? txt('texto_cierre', 120) : '',
    busqueda: txt('busqueda', 60),
    busqueda_en: txt('busqueda_en', 60),
    prompt_imagen: txt('prompt_imagen', 400),
    por_que: txt('por_que', 300),
  }

  if (!h.titulo || (!h.cuerpo && !carrusel)) return { ok: false, motivo: 'Faltan el título o el dato' }
  // Lo que se lee en la placa nunca se corta (21/12/2026 salió una historia que terminaba en «rubros del conve»): si no
  // entra, la pieza no sirve y escribirPieza la pide más corta.
  const campoCuerpo = carrusel ? 'bajada' : 'cuerpo'
  if (entero('fuente').length > 80) return { ok: false, motivo: 'La fuente es demasiado larga para la placa' }
  if (entero('titulo').length > 70 || palabras(h.titulo) > (carrusel ? 9 : 8)) return { ok: false, motivo: 'El título es demasiado largo para la placa' }
  if (entero(campoCuerpo).length > 140 || palabras(h.cuerpo) > 20) return { ok: false, motivo: 'El dato es demasiado largo para la placa' }
  h.cuerpo = normalizarResalto(h.cuerpo)

  if (carrusel) {
    const crudos = Array.isArray(j.puntos) ? j.puntos : []
    for (const p of crudos) {
      if (!p || typeof p !== 'object') continue
      const o = p as Record<string, unknown>
      const titulo = sinEmojis(String(o.titulo ?? ''))
      const texto = normalizarResalto(sinEmojis(String(o.texto ?? '')))
      if (titulo.length > 60 || texto.length > 220 || !titulo || !texto || palabras(titulo) > 8 || palabras(texto) > 32) continue
      h.puntos.push({ titulo, texto })
      if (h.puntos.length === 5) break
    }
    if (h.puntos.length < 2) return { ok: false, motivo: 'El material no da para un carrusel (hacen falta al menos dos puntos): probá con una publicación.' }
    if (!h.pregunta_cierre || entero('pregunta_cierre').length > 60 || palabras(h.pregunta_cierre) > 9) h.pregunta_cierre = '¿Tenés dudas con tu caso?'
    if (entero('texto_cierre').length > 120 || palabras(h.texto_cierre) > 20) h.texto_cierre = ''
  }

  if (entero('locucion').length > 420 || palabras(h.locucion) > 60) h.locucion = '' // demasiado larga: sin voz antes que cortada
  if (llevaCaption(h.formato) && h.caption.length < 60) {
    // Sin texto de publicación que sirva: va el de la placa y el equipo lo completa en Contenidos.
    h.caption = textoPlaca(h)
  }
  if (!h.eyebrow) h.eyebrow = 'Estudio Jurídico'
  if (!h.busqueda) h.busqueda = 'oficina documentos'
  return { ok: true, h }
}

/** Cuántas veces se le pide a la IA una pieza que entre en la placa. */
export const INTENTOS_PIEZA = 3

/**
 * Pide la pieza y, si no pasa la validación (24/12/2026: un dato de más de 20 palabras tiraba la idea aprobada), la
 * vuelve a pedir diciendo qué falló y qué había escrito. `seguir` corta los reintentos cuando no queda tiempo.
 */
export async function escribirPieza(
  formato: FormatoPieza, pedir: (agregado: string) => Promise<string | null>, seguir: () => boolean = () => true,
): Promise<ResultadoPieza> {
  let agregado = ''
  for (let intento = 1; ; intento++) {
    const crudo = await pedir(agregado)
    const v = validarPieza(formato, crudo)
    if (v.ok || v.definitivo || intento >= INTENTOS_PIEZA || !seguir()) return v
    agregado = [
      `Tu versión anterior no sirvió: ${v.motivo}.`,
      crudo ? `Era esta:\n${crudo.slice(0, 5000)}` : '',
      'Escribila de nuevo completa, con la misma forma JSON. Límites de la placa: título hasta 6 palabras y 60 caracteres;'
        + ' dato o bajada en una sola frase entera de hasta 14 palabras y 110 caracteres; fuente hasta 70 caracteres;'
        + ' cada punto del carrusel, título de hasta 5 palabras y texto de hasta 22 palabras.'
        + ' Acortá sacando detalles, no condiciones ni excepciones que cambien lo que dice la norma, y no agregues datos.',
    ].filter(Boolean).join('\n\n')
  }
}

/** Compatibilidad: la validación de las historias de antes. */
export function validarHistoria(crudo: string | null) {
  return validarPieza('historia', crudo)
}

/** Texto plano de la placa (lo que se lee en la imagen). */
export function textoPlaca(h: PiezaTextos): string {
  const limpiar = (s: string) => s.replace(/[[\]]/g, '')
  if (h.formato === 'carrusel') {
    return [
      h.titulo, limpiar(h.cuerpo),
      ...h.puntos.map((p, i) => `${i + 1}. ${p.titulo}: ${limpiar(p.texto)}`),
      h.fuente,
    ].filter(Boolean).join('\n')
  }
  return [h.titulo, limpiar(h.cuerpo), h.fuente].filter(Boolean).join('\n')
}

/** Compatibilidad. */
export const textoHistoria = textoPlaca

/** Las placas del carrusel o de la publicación, en el orden en que se ven. */
export function placasDe(h: PiezaTextos): { tipo: 'publicacion' | 'portada' | 'punto' | 'cierre'; titulo: string; cuerpo: string; fuente?: string; cierre?: string }[] {
  if (h.formato === 'publicacion') {
    return [{ tipo: 'publicacion', titulo: h.titulo, cuerpo: h.cuerpo, fuente: h.fuente, cierre: h.cierre }]
  }
  if (h.formato !== 'carrusel') return []
  return [
    { tipo: 'portada', titulo: h.titulo, cuerpo: h.cuerpo },
    // La norma, si la hay, va en el último punto.
    ...h.puntos.map((p, i) => ({ tipo: 'punto' as const, titulo: p.titulo, cuerpo: p.texto, fuente: i === h.puntos.length - 1 ? h.fuente : '' })),
    { tipo: 'cierre', titulo: h.pregunta_cierre, cuerpo: h.texto_cierre, cierre: h.cierre },
  ]
}

// ── Aviso de la fábrica ─────────────────────────────────────────────────────

export interface PiezaAviso {
  id: string
  listo: boolean
  error: string | null
  segundos: number | null
  /** Cantidad de placas que salieron (publicación y carrusel). */
  placas: number | null
  /** Páginas del storyboard que subió la fábrica (pieza 'storyboard'). */
  paginas: number | null
  /** Quién leyó y cuánto (para el costo de ElevenLabs). */
  voz: { proveedor: string; modelo: string | null; caracteres: number } | null
  /** Segundos de placa de video en Modal (para el costo del Escenario). */
  gpu: { tomas: number; segundos: number } | null
  /** Cuadros del capítulo que la fábrica subió al banco (escenario): ruta, miniatura y número de toma. */
  cuadros: { ruta: string; miniatura: string | null; toma: number | null }[]
}

/** Lee el aviso de la fábrica de contenidos ({ tipo: 'piezas', trabajo, estado, piezas }). */
export function leerAvisoPiezas(body: unknown): { trabajo: string; piezas: PiezaAviso[] } | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.tipo !== 'piezas' || typeof b.trabajo !== 'string' || !Array.isArray(b.piezas)) return null
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const num = (v: unknown) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
  const piezas = (b.piezas as unknown[])
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && uuid.test(String((p as { id?: unknown }).id ?? '')))
    .map((p) => ({
      id: String(p.id),
      listo: p.estado === 'listo',
      error: p.estado === 'listo' ? null : String(p.error ?? 'error desconocido').slice(0, 300),
      segundos: num(p.segundos),
      placas: num(p.placas),
      paginas: num(p.paginas),
      voz: p.voz && typeof p.voz === 'object'
        ? {
          proveedor: String((p.voz as Record<string, unknown>).proveedor ?? ''),
          modelo: typeof (p.voz as Record<string, unknown>).modelo === 'string' ? String((p.voz as Record<string, unknown>).modelo) : null,
          caracteres: num((p.voz as Record<string, unknown>).caracteres) ?? 0,
        }
        : null,
      gpu: p.gpu && typeof p.gpu === 'object' && (num((p.gpu as Record<string, unknown>).segundos) ?? 0) > 0
        ? {
          tomas: Math.max(0, Math.min(200, num((p.gpu as Record<string, unknown>).tomas) ?? 0)),
          segundos: Math.min(100_000, num((p.gpu as Record<string, unknown>).segundos) ?? 0),
        }
        : null,
      cuadros: (Array.isArray(p.cuadros) ? (p.cuadros as unknown[]) : [])
        .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object' && /^banco\/[\w-]+\.jpg$/.test(String((c as { ruta?: unknown }).ruta ?? '')))
        .slice(0, 6)
        .map((c) => ({
          ruta: String(c.ruta),
          miniatura: /^banco\/[\w-]+\.jpg$/.test(String(c.miniatura ?? '')) ? String(c.miniatura) : null,
          toma: num(c.toma),
        })),
    }))
  return { trabajo: b.trabajo, piezas }
}
