// Guías para descargar (desde 02/12/2026): «comentá DIGITAL y te la mando». Cortas, precisas y con ejemplos
// prácticos, con el diseño del estudio. Circuito:
//   1. web-notas modo 'guia_generar' (app, bot o Claude): la IA redacta la guía con la normativa de la base
//      (GUIA_SYSTEM) → web_guias, estado 'armando'.
//   2. La fábrica de la VPS (plantilla vps/plantillas-video/guia) dibuja cada página en 4:5 → bucket público
//      web-guias/<id>/ (pagina-N.jpg). Al avisar, web-notas arma el PDF y se la manda a Marco por el bot de
//      contenidos con Publicar / Corregir / Descartar (callbacks gu_*). Estado 'en_aprobacion'.
//   3. Publicada: aparece en marcorossi.com.ar/guias/<slug> (web-notas-publicas ?guias / ?guia=slug) y queda el
//      carrusel que la anuncia (portada, dos páginas y la de «Comentá CLAVE») para programar en Contenidos.
//   4. Al publicar, su palabra queda activa en palabras_clave (Contenidos › Palabras clave). ManyChat tiene una sola
//      automatización que le pasa a instagram-webhook lo que se comentó; responde palabras-core.ts.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/guias-core.test.ts y lo lee la plantilla.

export const PUBLICOS = ['clientes', 'colegas'] as const
export type Publico = typeof PUBLICOS[number]

export const SITIO_GUIAS = 'https://www.marcorossi.com.ar/guias'
export const BUCKET_GUIAS = 'web-guias'

/** Tipos de página del medio (la IA elige 5 a 7). Portada, cierre y anuncio los pone el sistema. */
export const TIPOS_MEDIO = ['problema', 'pasos', 'linea_tiempo', 'ejemplo', 'checklist', 'comparativa', 'modelo', 'normas'] as const
export type TipoMedio = typeof TIPOS_MEDIO[number]

export type PaginaGuia =
  | { tipo: 'portada'; titulo: string; bajada: string; para_quien: string; publico: Publico }
  | { tipo: 'problema'; titulo: string; texto: string; dato: { cifra: string; texto: string } | null }
  | { tipo: 'pasos'; titulo: string; pasos: { titulo: string; texto: string; plazo: string | null }[] }
  | { tipo: 'linea_tiempo'; titulo: string; hitos: { cuando: string; que: string }[] }
  | { tipo: 'ejemplo'; titulo: string; situacion: string; que_se_hizo: string; resultado: string }
  | { tipo: 'checklist'; titulo: string; items: { texto: string; bien: boolean }[] }
  | { tipo: 'comparativa'; titulo: string; columnas: [string, string]; filas: { aspecto: string; a: string; b: string }[] }
  | { tipo: 'modelo'; titulo: string; intro: string; texto: string }
  | { tipo: 'normas'; titulo: string; items: { norma: string; articulo: string | null; que_dice: string }[] }
  | { tipo: 'cierre'; titulo_guia: string }
  | { tipo: 'anuncio'; titulo_guia: string; clave: string }

export interface Guia {
  titulo: string
  slug: string
  bajada: string
  publico: Publico
  area: string | null
  palabra_clave: string
  para_quien: string
  paginas: PaginaGuia[] // solo el medio (sin portada, cierre ni anuncio)
  caption_anuncio: string
  prompt_imagen: string
  meta_title: string
  meta_description: string
  fuentes: { norma: string; articulo: string | null }[]
  dudas: string[]
}

// Áreas de la web (src/data/areas.ts de webabogado-produccion), las mismas que las notas.
export const AREAS_GUIA = ['laboral-y-art', 'civil-y-danos', 'penal', 'previsional', 'salud', 'empresas-y-sociedades', 'derecho-digital'] as const

// Topes de texto por campo: la plantilla está pensada para estos largos (una página 4:5 que se lee en el celular).
export const TOPES = {
  titulo: 70, bajada: 200, para_quien: 90, tituloPagina: 60, texto: 330, datoCifra: 14, datoTexto: 90,
  pasoTitulo: 40, pasoTexto: 150, plazo: 30, hitoCuando: 24, hitoQue: 110, ejemplo: 260, itemCheck: 95,
  columna: 22, aspecto: 26, celda: 70, intro: 140, modelo: 650, norma: 60, articulo: 20, queDice: 150,
  caption: 1000,
} as const

export const PAGINAS_MEDIO = { min: 5, max: 7 } as const

export function normalizarClave(s: unknown): string {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15)
}

export function claveValida(c: string): boolean {
  return /^[A-Z0-9]{3,15}$/.test(c)
}

export const slugGuia = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '') || 'guia'

/** La palabra clave suelta en un texto (un DM o un comentario): «DIGITAL», «digital!», «quiero la guía digital». */
export function claveEnTexto(texto: string, claves: string[]): string | null {
  const palabras = new Set(String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean))
  return claves.find((c) => palabras.has(c)) ?? null
}

/** Link de la guía con la marca de dónde vino (así la consulta que llegue queda atribuida). */
export function linkGuia(slug: string, medio: 'dm' | 'web' = 'dm'): string {
  return `${SITIO_GUIAS}/${slug}?utm_source=instagram&utm_medium=${medio}&utm_campaign=guia-${slug}`
}

/** El mensaje privado que manda ManyChat. */
export function mensajeGuia(g: { titulo: string; slug: string }, nombre?: string | null): string {
  const hola = nombre && /^[\p{L} '-]{2,30}$/u.test(nombre.trim()) ? `¡Hola, ${nombre.trim().split(' ')[0]}!` : '¡Hola!'
  return `${hola} Acá tenés la guía «${g.titulo}»:\n${linkGuia(g.slug)}\n\nAdentro está el PDF para descargar. Si querés ver tu caso, la primera consulta es virtual y sin cargo: te llevás un diagnóstico.`
}

/** Las páginas que se dibujan, en orden: portada, el medio, cierre y, aparte, la del anuncio en Instagram. */
export function paginasParaDibujar(g: Guia): PaginaGuia[] {
  return [
    { tipo: 'portada', titulo: g.titulo, bajada: g.bajada, para_quien: g.para_quien, publico: g.publico },
    ...g.paginas,
    { tipo: 'cierre', titulo_guia: g.titulo },
    { tipo: 'anuncio', titulo_guia: g.titulo, clave: g.palabra_clave },
  ]
}

/** Las páginas del carrusel que la anuncia: portada, las dos primeras del medio y la del anuncio (índices de paginasParaDibujar). */
export function indicesAnuncio(total: number): number[] {
  return [0, 1, 2, total - 1].filter((v, i, a) => v >= 0 && v < total && a.indexOf(v) === i)
}

// ── Instrucciones para la IA ────────────────────────────────────────────────

export const GUIA_SYSTEM = `Sos el redactor de las guías para descargar del Estudio Jurídico Marco Rossi (Tucumán, Argentina). Cada guía es corta, precisa y muy útil: alguien la abre en el celular, la entiende en tres minutos y sabe qué hacer, con ejemplos prácticos. Sale firmada por el Dr. Marco Rossi y él la revisa antes de publicarla.

TONO
- Disruptiva: con punto de vista propio. Decí lo que la mayoría hace mal y cómo hacerlo mejor, con una idea fuerte por página. Títulos que llamen la atención por lo que prometen de verdad, no por exagerar.
- Primera persona del estudio cuando cuenta experiencia («en el estudio lo hacemos así»). Sin fórmulas de bot ni frases hechas («no es X, es Y», «en la era de», «revolucionar»), sin «¡» ni exclamaciones.

PÚBLICO
- "clientes": personas sin formación jurídica. Tuteo, rioplatense, cero jerga (si usás un término técnico, lo explicás en la misma frase).
- "colegas": abogados litigantes y estudiantes avanzados. Técnico y directo, con el artículo exacto cuando está en las FUENTES, pensado para usar mañana en un expediente.

FORMA
- La guía tiene de ${PAGINAS_MEDIO.min} a ${PAGINAS_MEDIO.max} páginas de contenido (la portada y el cierre los pone el sistema). Cada página es una idea. Elegí los tipos que mejor muestren el tema:
  problema (qué pasa y por qué importa, con un dato si lo hay), pasos (de 3 a 6, en orden, con el plazo si corre uno), linea_tiempo (de 3 a 6 hitos con plazos), ejemplo (un caso práctico realista e inventado, sin nombres: situación, qué se hizo, cómo terminó), checklist (de 4 a 8 cosas: las que hay que hacer, bien = true, y los errores comunes, bien = false), comparativa (dos opciones lado a lado, de 3 a 5 filas), modelo (un texto para copiar: un escrito, un telegrama, un mail, un prompt o las instrucciones de un skill, con [corchetes] donde van los datos), normas (de 2 a 5 normas con su artículo y qué dice en una frase).
- Obligatorio: al menos una de pasos o linea_tiempo, un ejemplo, y normas si las FUENTES traen alguna que sirva.
- Frases cortas. Sin relleno, sin "es importante destacar", sin emojis. Cada texto entra en una página: respetá los largos máximos.

DOS CLASES DE TEMA
- Jurídico (un trámite, un derecho, un proceso): se apoya en las FUENTES; normas si traen alguna que sirva.
- Legaltech y práctica profesional (prompting jurídico, cómo crear un skill o un asistente útil, combinar herramientas, por ejemplo extraer con una y procesar con otra, armar con vibecoding herramientas simples como calculadoras de indemnizaciones o anonimizadores): se apoya en el CRITERIO DEL ESTUDIO y en lo que sabés de las herramientas. Acá la página "modelo" vale oro: el prompt, las instrucciones del skill o el pedido para la herramienta de vibecoding, listos para copiar. Los pasos son concretos (qué abrir, qué pegar, qué revisar). La página "normas" solo si hay una que importe de verdad (datos personales, secreto profesional, firma digital).
- En legaltech no inventes funciones, nombres de menús, precios ni planes de una herramienta: si no estás seguro de que exista así hoy, decilo en general y anotalo en "dudas". Siempre: qué verificar a mano, que no se cargan datos de clientes sin anonimizar ni en herramientas sin resguardo, y que la responsabilidad sigue siendo del abogado.

CRITERIO DEL ESTUDIO
- Si el pedido trae «CRITERIO DEL ESTUDIO», son las respuestas de Marco: su experiencia, su enfoque y cómo trabaja. Es lo más valioso de la guía: usalo entero, que se note su mirada, y tomá de ahí el ángulo, los ejemplos y los errores comunes.
- Lo que dice Marco puede ir como práctica o experiencia del estudio, nunca como si fuera una norma. Plazos o montos que él da podés usarlos; si contradicen las FUENTES, anotalo en "dudas".

PRECISIÓN (no se negocia)
- Solo citás normas y artículos que estén en las FUENTES. Si algo importante no está, explicalo en general sin número y anotalo en "dudas".
- Nada de plazos, montos ni porcentajes que no surjan de las FUENTES, del CRITERIO DEL ESTUDIO o del pedido: si hacen falta, anotalos en "dudas".
- Si la norma es de Tucumán, decilo; si es nacional, también.
- Nunca nombres personas, carátulas ni expedientes reales. Nada de garantías de resultado.
- Si el tema mezcla IA, la guía dice qué verificar a mano y que no se cargan datos de clientes en herramientas sin resguardo.

ANUNCIO
- "caption_anuncio": el texto de la publicación de Instagram que anuncia la guía (350 a ${TOPES.caption} caracteres): primera línea con gancho, dos o tres párrafos cortos con lo que trae la guía, y termina con «Comentá ${'${CLAVE}'} y te la mando por privado.» (la palabra clave en mayúsculas). Sin hashtags.
- "palabra_clave": una palabra en mayúsculas, sin tildes, de 3 a 15 letras, fácil de escribir y del tema (DIGITAL, PERICIA, DESPIDO).
- "prompt_imagen": en inglés, una ilustración simple y conceptual para la portada (objetos, escritorio, documentos, un teléfono), sin personas reconocibles, sin texto ni letras.

Devolvé SOLO un JSON válido, sin texto antes ni después:
{
  "titulo": "hasta ${TOPES.titulo} caracteres: «Guía para …» o una promesa concreta",
  "slug": "minusculas-con-guiones-sin-tildes",
  "bajada": "hasta ${TOPES.bajada} caracteres: qué vas a poder hacer con la guía",
  "para_quien": "hasta ${TOPES.para_quien} caracteres: a quién le sirve",
  "area": uno de ${AREAS_GUIA.map((a) => `"${a}"`).join(', ')} o null,
  "palabra_clave": "DIGITAL",
  "paginas": [
    { "tipo": "problema", "titulo": "…", "texto": "hasta ${TOPES.texto}", "dato": { "cifra": "hasta ${TOPES.datoCifra}", "texto": "hasta ${TOPES.datoTexto}" } o null },
    { "tipo": "pasos", "titulo": "…", "pasos": [{ "titulo": "hasta ${TOPES.pasoTitulo}", "texto": "hasta ${TOPES.pasoTexto}", "plazo": "hasta ${TOPES.plazo} o null" }] },
    { "tipo": "linea_tiempo", "titulo": "…", "hitos": [{ "cuando": "hasta ${TOPES.hitoCuando}", "que": "hasta ${TOPES.hitoQue}" }] },
    { "tipo": "ejemplo", "titulo": "…", "situacion": "hasta ${TOPES.ejemplo}", "que_se_hizo": "hasta ${TOPES.ejemplo}", "resultado": "hasta ${TOPES.ejemplo}" },
    { "tipo": "checklist", "titulo": "…", "items": [{ "texto": "hasta ${TOPES.itemCheck}", "bien": true }] },
    { "tipo": "comparativa", "titulo": "…", "columnas": ["hasta ${TOPES.columna}", "hasta ${TOPES.columna}"], "filas": [{ "aspecto": "hasta ${TOPES.aspecto}", "a": "hasta ${TOPES.celda}", "b": "hasta ${TOPES.celda}" }] },
    { "tipo": "modelo", "titulo": "…", "intro": "hasta ${TOPES.intro}", "texto": "hasta ${TOPES.modelo}" },
    { "tipo": "normas", "titulo": "…", "items": [{ "norma": "hasta ${TOPES.norma}", "articulo": "art. N o null", "que_dice": "hasta ${TOPES.queDice}" }] }
  ],
  "caption_anuncio": "…",
  "prompt_imagen": "…",
  "meta_title": "hasta 60 caracteres",
  "meta_description": "hasta 155 caracteres",
  "fuentes": [{ "norma": "nombre de la norma", "articulo": "art. N o null" }],
  "dudas": ["lo que Marco tiene que verificar antes de publicar"]
}
Los títulos de página van hasta ${TOPES.tituloPagina} caracteres. El ejemplo de "paginas" muestra los tipos posibles: usá solo los que sirvan, en el orden que mejor se lea.`

// ── Lectura de lo que devuelve la IA ────────────────────────────────────────

const t = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const tMultilinea = (v: unknown, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max)
const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[] : [])

function leerPagina(p: Record<string, unknown>): PaginaGuia | null {
  const titulo = t(p.titulo, TOPES.tituloPagina)
  if (!titulo) return null
  switch (p.tipo) {
    case 'problema': {
      const texto = t(p.texto, TOPES.texto)
      const d = p.dato && typeof p.dato === 'object' ? p.dato as Record<string, unknown> : null
      const dato = d && t(d.cifra, TOPES.datoCifra) && t(d.texto, TOPES.datoTexto) ? { cifra: t(d.cifra, TOPES.datoCifra), texto: t(d.texto, TOPES.datoTexto) } : null
      return texto ? { tipo: 'problema', titulo, texto, dato } : null
    }
    case 'pasos': {
      const pasos = lista(p.pasos).map((x) => ({ titulo: t(x.titulo, TOPES.pasoTitulo), texto: t(x.texto, TOPES.pasoTexto), plazo: t(x.plazo, TOPES.plazo) || null }))
        .filter((x) => x.titulo && x.texto).slice(0, 6)
      return pasos.length >= 3 ? { tipo: 'pasos', titulo, pasos } : null
    }
    case 'linea_tiempo': {
      const hitos = lista(p.hitos).map((x) => ({ cuando: t(x.cuando, TOPES.hitoCuando), que: t(x.que, TOPES.hitoQue) })).filter((x) => x.cuando && x.que).slice(0, 6)
      return hitos.length >= 3 ? { tipo: 'linea_tiempo', titulo, hitos } : null
    }
    case 'ejemplo': {
      const e = { situacion: t(p.situacion, TOPES.ejemplo), que_se_hizo: t(p.que_se_hizo, TOPES.ejemplo), resultado: t(p.resultado, TOPES.ejemplo) }
      return e.situacion && e.que_se_hizo && e.resultado ? { tipo: 'ejemplo', titulo, ...e } : null
    }
    case 'checklist': {
      const items = lista(p.items).map((x) => ({ texto: t(x.texto, TOPES.itemCheck), bien: x.bien !== false })).filter((x) => x.texto).slice(0, 8)
      return items.length >= 4 ? { tipo: 'checklist', titulo, items } : null
    }
    case 'comparativa': {
      const cols = Array.isArray(p.columnas) ? p.columnas.map((c) => t(c, TOPES.columna)) : []
      const filas = lista(p.filas).map((x) => ({ aspecto: t(x.aspecto, TOPES.aspecto), a: t(x.a, TOPES.celda), b: t(x.b, TOPES.celda) }))
        .filter((x) => x.aspecto && x.a && x.b).slice(0, 5)
      return cols.length === 2 && cols[0] && cols[1] && filas.length >= 3 ? { tipo: 'comparativa', titulo, columnas: [cols[0], cols[1]], filas } : null
    }
    case 'modelo': {
      const texto = tMultilinea(p.texto, TOPES.modelo)
      return texto ? { tipo: 'modelo', titulo, intro: t(p.intro, TOPES.intro), texto } : null
    }
    case 'normas': {
      const items = lista(p.items).map((x) => ({ norma: t(x.norma, TOPES.norma), articulo: t(x.articulo, TOPES.articulo) || null, que_dice: t(x.que_dice, TOPES.queDice) }))
        .filter((x) => x.norma && x.que_dice).slice(0, 5)
      return items.length >= 1 ? { tipo: 'normas', titulo, items } : null
    }
    default:
      return null
  }
}

export type LecturaGuia = { ok: true; guia: Guia } | { ok: false; error: string }

/** Valida y recorta la guía de la IA. `pedido` trae lo que fijó quien la pidió (público y palabra clave). */
export function leerGuia(j: unknown, pedido: { publico?: Publico; palabra_clave?: string; area?: string | null } = {}): LecturaGuia {
  if (!j || typeof j !== 'object') return { ok: false, error: 'La IA no devolvió la guía' }
  const g = j as Record<string, unknown>
  if (typeof g.error === 'string' && g.error.trim()) return { ok: false, error: t(g.error, 300) }
  const titulo = t(g.titulo, TOPES.titulo)
  if (!titulo) return { ok: false, error: 'La guía salió sin título' }
  const paginas = lista(g.paginas).map(leerPagina).filter((p): p is PaginaGuia => !!p).slice(0, PAGINAS_MEDIO.max)
  if (paginas.length < PAGINAS_MEDIO.min) return { ok: false, error: `La guía salió con ${paginas.length} páginas útiles (mínimo ${PAGINAS_MEDIO.min})` }
  if (!paginas.some((p) => p.tipo === 'pasos' || p.tipo === 'linea_tiempo')) return { ok: false, error: 'La guía no trae pasos ni plazos' }
  if (!paginas.some((p) => p.tipo === 'ejemplo')) return { ok: false, error: 'La guía no trae un ejemplo práctico' }
  const claveFija = normalizarClave(pedido.palabra_clave)
  const clave = claveValida(claveFija) ? claveFija : normalizarClave(g.palabra_clave)
  if (!claveValida(clave)) return { ok: false, error: 'La guía salió sin palabra clave' }
  const publico: Publico = pedido.publico && PUBLICOS.includes(pedido.publico) ? pedido.publico
    : PUBLICOS.includes(g.publico as Publico) ? g.publico as Publico : 'clientes'
  const area = AREAS_GUIA.includes(g.area as typeof AREAS_GUIA[number]) ? g.area as string : (pedido.area ?? null)
  // El cierre del anuncio siempre con la palabra clave que quedó.
  let caption = tMultilinea(g.caption_anuncio, TOPES.caption).replace(/\$\{CLAVE\}/g, clave)
  if (!new RegExp(`\\b${clave}\\b`).test(caption)) caption = `${caption}\n\nComentá ${clave} y te la mando por privado.`.trim()
  return {
    ok: true,
    guia: {
      titulo, slug: slugGuia(String(g.slug || titulo)), bajada: t(g.bajada, TOPES.bajada), publico, area,
      palabra_clave: clave, para_quien: t(g.para_quien, TOPES.para_quien), paginas,
      caption_anuncio: caption,
      prompt_imagen: t(g.prompt_imagen, 400) || 'simple flat illustration of legal documents on a desk, navy and light blue tones, no text',
      meta_title: t(g.meta_title || titulo, 70), meta_description: t(g.meta_description || g.bajada, 170),
      fuentes: lista(g.fuentes).map((f) => ({ norma: t(f.norma, 120), articulo: t(f.articulo, 30) || null })).filter((f) => f.norma).slice(0, 12),
      dudas: Array.isArray(g.dudas) ? g.dudas.map((d) => t(d, 300)).filter(Boolean).slice(0, 10) : [],
    },
  }
}

/** Resumen para Marco por Telegram (las páginas van como fotos aparte). */
export function textoGuiaParaRevisar(g: Pick<Guia, 'titulo' | 'bajada' | 'publico' | 'palabra_clave' | 'fuentes' | 'dudas'>, paginas: number, encabezado = 'Guía para revisar'): string {
  const lineas = [
    `${encabezado}: «${g.titulo}»`,
    g.bajada,
    `Para ${g.publico === 'colegas' ? 'colegas' : 'clientes'} · ${paginas} páginas · palabra clave ${g.palabra_clave}`,
    g.fuentes.length ? `Fuentes: ${g.fuentes.map((f) => `${f.norma}${f.articulo ? ` ${f.articulo}` : ''}`).join('; ')}` : 'Sin fuentes de la base del estudio.',
    g.dudas.length ? `Para verificar:\n• ${g.dudas.join('\n• ')}` : '',
    'Si la publicás, queda en marcorossi.com.ar/guias y te armo el carrusel que la anuncia. Para corregir, respondé a este mensaje con lo que hay que cambiar.',
  ]
  return lineas.filter(Boolean).join('\n\n').slice(0, 4000)
}

// ── Entrevista antes de escribir ────────────────────────────────────────────
// La IA lee el tema y la normativa que encontró y le hace a Marco de 3 a 5 preguntas. Sus respuestas van a la
// redacción como «CRITERIO DEL ESTUDIO» (tabla guia_entrevistas; web-notas modos guia_generar y guia_responder).

export const ENFOQUES = ['juridico', 'legaltech', 'mixto'] as const
export type Enfoque = typeof ENFOQUES[number]

export const PREGUNTAS_SYSTEM = `Vas a escribir una guía para descargar del Estudio Jurídico Marco Rossi (Tucumán, Argentina), firmada por el Dr. Marco Rossi. Antes de escribirla le hacés a Marco unas preguntas para que la guía tenga su mirada y no sea genérica. Marco es abogado litigante (civil, laboral, familia, previsional) y además hace contenido de legaltech: prompting jurídico, skills y asistentes, combinar herramientas (extraer con una, procesar con otra), herramientas simples hechas con vibecoding (calculadoras, anonimizadores). Quiere guías disruptivas, con punto de vista.

Primero decidí el enfoque del tema: "juridico" (un trámite, un derecho, un proceso), "legaltech" (herramientas, IA, prompting, automatización) o "mixto".

Después escribí de 3 a 5 preguntas que solo Marco puede contestar y que cambian la guía:
- Jurídico: el caso que más llega al estudio, cómo se trabaja de verdad en el foro de Tucumán, el error que más ve, qué plazos o montos maneja en la práctica, qué haría distinto que la mayoría.
- Legaltech: qué herramientas usa de verdad y para qué, su flujo paso a paso, el prompt o las instrucciones que le funcionan, qué salió mal y cómo lo resolvió, qué resultado concreto le dio (tiempo, errores evitados), qué opinión fuerte tiene que otros no dicen.
- Siempre: a quién le habla exactamente y qué tiene que poder hacer al terminar de leer.
Reglas: preguntas cortas (una idea cada una, hasta 160 caracteres), concretas, que se respondan en un audio; nada que ya responda el tema o las FUENTES; nada de pedir datos de clientes. Tuteo, español rioplatense.

Devolvé SOLO un JSON válido: { "enfoque": "juridico" | "legaltech" | "mixto", "preguntas": ["…", "…", "…"] }`

export type LecturaPreguntas = { ok: true; enfoque: Enfoque; preguntas: string[] } | { ok: false; error: string }

export function leerPreguntas(j: unknown): LecturaPreguntas {
  if (!j || typeof j !== 'object') return { ok: false, error: 'La IA no devolvió las preguntas' }
  const o = j as Record<string, unknown>
  const preguntas = (Array.isArray(o.preguntas) ? o.preguntas : []).map((p) => t(p, 220)).filter((p) => p.length >= 8).slice(0, 5)
  if (preguntas.length < 2) return { ok: false, error: 'La IA no devolvió las preguntas' }
  const enfoque: Enfoque = ENFOQUES.includes(o.enfoque as Enfoque) ? o.enfoque as Enfoque : 'juridico'
  return { ok: true, enfoque, preguntas }
}

/** El mensaje del bot con las preguntas. */
export function textoPreguntas(tema: string, preguntas: string[]): string {
  return [
    `Antes de escribir la guía sobre «${tema.slice(0, 200)}», unas preguntas para que salga con tu mirada:`,
    preguntas.map((p, i) => `${i + 1}. ${p}`).join('\n'),
    'Respondé a este mensaje con texto o audio, todas juntas y como te salga. Las que no quieras contestar, salteálas.',
  ].join('\n\n').slice(0, 4000)
}

/** El bloque que va a la redacción con lo que contestó Marco. */
export function bloqueCriterio(preguntas: string[], respuestas: string | null | undefined): string {
  const r = String(respuestas ?? '').trim()
  if (!r) return ''
  return `CRITERIO DEL ESTUDIO (lo que contestó Marco; usalo entero):\nPreguntas que se le hicieron:\n${preguntas.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n\nRespuestas:\n${r.slice(0, 8000)}`
}
