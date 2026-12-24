// Lógica pura de "Hacer reels" (edge function reels-fabrica): el pedido a la IA para elegir
// los momentos de un video largo, la validación de lo que devuelve, los subtítulos de cada
// clip y la lectura del aviso de la fábrica de reels de la VPS (vps/fabrica-reels).
//
// Sin APIs de Deno ni imports de esm.sh: lo testea vitest desde frontend/src/test/reels.test.ts.

import { normalizarHashtags } from './instagram.ts'
import { secretoIgual } from './secreto.ts'

export const REELS_BUCKET = 'contenidos-media'
/** Lo que se le pide a la IA. */
export const REELS_DURACION_MIN = 30
export const REELS_DURACION_MAX = 60
/** Armado por tomas: el reel es el guion entero, que puede pasar el minuto (Instagram acepta hasta 3). */
export const REELS_DURACION_MAX_TOMAS = 120
/** Por debajo de esto un momento se descarta (entre esto y el mínimo se acepta). */
export const REELS_DURACION_DESCARTE = 15
export const REELS_MAX = 5
export const REELS_TITULO_MAX = 60
export const REELS_CAPTION_MAX = 600
export const REELS_HASHTAGS_MAX = 10
/** Superposición tolerada entre dos momentos (segundos). */
const SUPERPOSICION_MAX = 3
/** Distancia máxima para llevar un corte que cae entre frases al borde de la frase vecina. */
const AJUSTE_MAX = 2
const EPS = 0.05

export const SITIO = 'www.marcorossi.com.ar'
/** Cierre del caption (05/12/2026, Marco: la primera consulta es virtual y sin cargo, y se lleva un diagnóstico). */
export const CTA_CONSULTA = `Si te pasa algo parecido, la primera consulta es virtual y sin cargo: llevate un diagnóstico de tu caso. Reservala en ${SITIO}`

export interface Segmento {
  inicio: number
  fin: number
  texto: string
}

/** Toma de apoyo: unos segundos de video de stock encima del video de Marco (su voz sigue). Tiempos del video fuente. */
export interface InsercionClip {
  inicio: number
  fin: number
  busqueda: string
  busqueda_en: string
}

export interface ClipElegido {
  inicio: number
  fin: number
  titulo: string
  caption: string
  hashtags: string
  por_que: string
  inserciones: InsercionClip[]
  efectos: EfectosClip
}

/**
 * Efectos de edición (06/12/2026, vps/fabrica-reels/efectos.mjs; cómo grabar para cada uno en
 * docs/contenidos/guia-grabacion.md). Tiempos del video fuente.
 */
// Colores del estudio (07/12/2026, Marco: «no uses la letra naranja», «tiene que ser azul como nuestro logo»):
// 'mostaza' y 'dorado' quedaron como nombres viejos y salen 'azul'.
export const ESTILOS_PALABRA = ['liquido', 'azul', 'cielo', 'papel', 'navy'] as const
/** Cómo entra la palabra grande (la fábrica alterna si no viene). */
export const ENTRADAS_PALABRA = ['golpe', 'desenfoque', 'letras', 'caida', 'barrido'] as const
export const ICONOS_ETIQUETA = ['ley', 'documento', 'plazo', 'fecha', 'plata', 'casa', 'trabajo', 'familia', 'salud', 'celular', 'mensaje', 'alerta', 'auto'] as const
export interface PalabraGrande {
  inicio: number
  fin: number
  palabra: string
  arriba: string
  estilo: (typeof ESTILOS_PALABRA)[number]
  /** Detrás de Marco (recorte de su figura). Solo la primera, en el gancho. */
  atras: boolean
  entrada?: (typeof ENTRADAS_PALABRA)[number]
}
export interface EtiquetaClip {
  inicio: number
  fin: number
  texto: string
  icono: (typeof ICONOS_ETIQUETA)[number]
}
/**
 * Recursos temáticos (07/12/2026, vps/fabrica-reels/recursos.mjs; Marco: «si nombro WhatsApp, que salgan cosas de
 * WhatsApp; si nombro un documento, que aparezca»). Van arriba del cuadro, sin pisar etiquetas ni tomas de apoyo.
 */
export const TIPOS_RECURSO = ['whatsapp', 'documento', 'lista', 'camara'] as const
export interface RecursoClip {
  tipo: (typeof TIPOS_RECURSO)[number]
  inicio: number
  fin: number
  /** whatsapp: quién escribe (un rol, nunca un nombre: «Testigo», «Inmobiliaria», «Tu jefe»). */
  de?: string
  /** whatsapp: 1 o 2 mensajes cortos. */
  mensajes?: string[]
  /** documento: el título de la hoja; lista: el título arriba. */
  titulo?: string
  /** documento: el sello (una palabra). */
  sello?: string
  /** lista: de 2 a 5 ítems, cada uno cuando Marco lo dice. */
  items?: { texto: string; inicio: number }[]
}
export interface EfectosClip {
  palabras: PalabraGrande[]
  etiquetas: EtiquetaClip[]
  recursos: RecursoClip[]
}
/** Lo que tiene que decir Marco para que vaya cada recurso (normalizado, sin tildes). */
const DISPARA_RECURSO: Record<Exclude<RecursoClip['tipo'], 'lista'>, string[]> = {
  whatsapp: ['whatsapp', 'wasap', 'guasap', 'mensaje', 'mensajes', 'chat', 'chats', 'audio', 'audios'],
  documento: ['documento', 'documentos', 'documentacion', 'contrato', 'contratos', 'recibo', 'recibos', 'telegrama',
    'carta', 'escrito', 'acta', 'papel', 'papeles', 'factura', 'facturas', 'certificado', 'informe', 'informes',
    'poder', 'testamento', 'escritura', 'instrumento', 'instrumentos', 'sentencia', 'demanda', 'boleto', 'pagare',
    'cheque', 'ley', 'decreto', 'resolucion', 'notificacion', 'cedula'],
  camara: ['camara', 'camaras', 'video', 'videos', 'grabacion', 'grabaciones', 'filmacion', 'grabo', 'grabaste', 'filmo', 'foto', 'fotos'],
}

/** Tomas de apoyo por clip: hasta 3, de 2 a 4,5 s, lejos del título (4 s) y del cierre (3 s). */
export const INSERCIONES_MAX = 3
export const INSERCION_MIN = 2
export const INSERCION_MAX = 4.5

export interface Descartado {
  indice: number
  motivo: string
}

// ── Utilidades ──────────────────────────────────────────────────────────────

const largo = (s: string) => Array.from(s).length
const redondear = (n: number) => Math.round(n * 10) / 10

/** 12.4, "12.4", "0:12.4", "1:02:03" → segundos. */
export function leerSegundos(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  const t = v.trim().replace(',', '.')
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  const m = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/)
  if (!m) return null
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

/** 754.2 → "12:34"; con horas, "1:02:03". */
export function mmss(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

function recortar(texto: string, max: number, conPuntos = true): string {
  const chars = Array.from(texto)
  if (chars.length <= max) return texto
  const corte = chars.slice(0, max - (conPuntos ? 1 : 0)).join('')
  // Preferir el final de una oración; si queda muy corto, el último espacio.
  const fin = Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('! '), corte.lastIndexOf('? '), corte.lastIndexOf('.\n'))
  if (fin >= corte.length * 0.6) return corte.slice(0, fin + 1).trim()
  const esp = corte.lastIndexOf(' ')
  const base = (esp >= corte.length * 0.5 ? corte.slice(0, esp) : corte).replace(/[\s,;:.\-–—]+$/u, '')
  return conPuntos ? `${base}…` : base
}

/** Nombre legible del video: el que eligió quien lo subió o el del archivo, sin el prefijo de la subida. */
export function tituloDelVideo(path: string, nombre?: string | null): string {
  const archivo = nombre?.trim() || path.split('/').pop() || ''
  const t = archivo
    .replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i, '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return recortar(t || 'video', 120)
}

// ── Pedido a la IA ──────────────────────────────────────────────────────────

export const REELS_SYSTEM = `Sos el editor de Reels de Marco Rossi, abogado del Estudio Jurídico MR (Tucumán, Argentina): derecho laboral, civil, familia y previsional, especialista en IA aplicada al derecho y prueba electrónica. Te paso la transcripción con tiempos de un video largo donde habla Marco (una charla, una clase, un vivo). Elegís los mejores momentos para cortarlos como Reels verticales de Instagram y escribís el texto de cada uno con su voz.

CÓMO ELEGIR LOS MOMENTOS
- Entre 3 y 5 momentos, del mejor al menos bueno. Si el video es corto y no hay tantos que se sostengan solos, devolvé menos (mínimo 1). Nunca inventes un momento.
- Cada momento es una idea completa que se entiende sola, sin haber visto el resto del video: no depende de "como dije antes" ni queda cortado a mitad de un razonamiento.
- Los primeros 3 segundos tienen que enganchar: una pregunta, una afirmación fuerte, un dato que sorprende o una situación que quien mira reconoce. Si el gancho está unos segundos después, empezá el corte ahí.
- Duración: entre ${REELS_DURACION_MIN} y ${REELS_DURACION_MAX} segundos.
- Cortá en límites de frase: "inicio" es el tiempo de inicio de un segmento y "fin" el tiempo de fin de un segmento (los números entre corchetes, en segundos). Nunca cortes a mitad de un segmento.
- Los momentos no se superponen.
- Descartá los momentos donde se nombra a un cliente u otra persona particular, o se dan datos que permitan identificar un caso (nombres, empresas, fechas y lugares precisos, números de expediente, montos de un caso).
- Descartá los momentos que prometen un resultado ("vas a ganar", "te van a pagar sí o sí") o hablan de honorarios o de cuánto cuesta un juicio.

TÍTULO (va sobre el video los primeros 4 segundos)
- Hasta ${REELS_TITULO_MAX} caracteres. Un gancho corto: una pregunta o una afirmación que dé ganas de quedarse. Sin emojis, sin hashtags, sin comillas.

CAPTION (el texto del post en Instagram)
- La voz de Marco: primera persona del singular, coloquial rioplatense con voseo ("vos", "tenés", "podés", "fijate"), cálida y directa, con ironía suave cuando suma. Nada corporativo ni de manual. Nunca "Hola, soy Marco" ni "Hoy les vengo a hablar de".
- Primera línea con gancho (es lo que se ve antes del "ver más"). Párrafos cortos con saltos de línea. Emojis con moderación, solo si suman tono.
- Contá lo que se dice en el clip y por qué le importa a quien lo mira. No inventes datos, cifras ni casos que la transcripción no diga.
- Sin nombres de clientes ni datos de casos, sin prometer resultados, sin hablar de honorarios.
- Hasta ${REELS_CAPTION_MAX} caracteres contando el cierre.
- Termina SIEMPRE invitando a la primera consulta en ${SITIO}: es virtual y sin cargo, y quien consulta se lleva un diagnóstico de su caso (no digas cuánto dura). Por ejemplo: "${CTA_CONSULTA}". No prometas nada más sin costo (el caso, el seguimiento, un escrito) ni otra duración.
- Los hashtags NO van en el caption.

EFECTOS DE EDICIÓN (efectos)
- Usá muchos recursos: el reel tiene que tener algo pasando cada 4 a 6 segundos (una palabra grande, una etiqueta o un
  recurso), sin amontonarlos. Todo en los azules del logo del estudio. Cada efecto lleva su sonido (la fábrica lo pone:
  golpe, soplido, pop, notificación de WhatsApp, obturador de cámara, papel, sello y caja registradora con la plata).
- "palabras": de 2 a 4 palabras grandes por momento. Cada una es UNA palabra que Marco dice en ese instante (tal cual,
  la más fuerte de la idea, como "causa", "telegrama" o "plazo"; nunca un conector ni un artículo), en minúsculas y hasta 14 letras; "arriba"
  son las 1 a 4 palabras que dice justo antes (tal cual, opcional). Tiempos: los del segmento donde la dice.
  · La primera va en el gancho (empieza en el inicio del momento o hasta 1,5 s después), dura de 1,5 a 3,5 s, con
    "atras": true (se ve detrás de Marco) y "estilo": "liquido".
  · Las otras, "atras": false, de 1,2 a 2,5 s, separadas por al menos 4 s, nunca durante una toma de apoyo ni en los
    últimos 3 s. "estilo": "azul" (el del logo, lo normal), "cielo" (celeste: algo positivo o una salida), "papel" (un
    documento o una norma) o "navy" (algo serio).
  · "entrada" (opcional), cómo aparece: "golpe" (crece y rebota: una advertencia), "desenfoque" (se enfoca: algo que se
    aclara), "letras" (se enciende letra por letra: un nombre o un término), "caida" (cae y se aplasta: un problema o
    una pérdida) o "barrido" (se descubre de izquierda a derecha: un paso o una solución). Que no se repita seguida.
- "etiquetas": de 1 a 5. Cuando nombra algo concreto (un plazo, un documento, una ley, plata, una casa, el trabajo, la
  familia, la salud, el celular, un mensaje, un auto), una píldora con ícono: "texto" de 1 a 3 palabras (hasta 22
  caracteres, con la cifra si la dice: "30 días"), "icono" uno de: ley, documento, plazo, fecha, plata, casa, trabajo,
  familia, salud, celular, mensaje, alerta, auto. De 1,5 a 3 s, sin pisar las palabras grandes. Cuando nombra plata
  (un sueldo, una indemnización, una deuda, un monto), siempre una etiqueta con "icono": "plata": suena la caja.
- "recursos": de 0 a 4, cada vez que Marco nombra una de estas cosas (es lo que más impacto hace: no lo dejes pasar).
  Van arriba del cuadro, duran 1,5 s o más, nunca en los primeros 4 s ni en los últimos 2, sin pisar etiquetas ni
  tomas de apoyo (pueden convivir con una palabra grande de adelante).
  · {"tipo":"whatsapp","inicio","fin","de","mensajes"}: cuando dice WhatsApp, un mensaje, un chat o un audio. Hasta 6 s.
    "de": quién escribe, un rol y nunca un nombre ("Testigo", "Inmobiliaria", "Tu jefe", "Cliente"). "mensajes": 1 o 2,
    de hasta 60 caracteres, como los escribiría esa persona y con lo que cuenta Marco (sin inventar hechos, montos,
    nombres ni fechas).
  · {"tipo":"documento","inicio","fin","titulo","sello"}: cuando nombra un documento concreto (contrato, recibo,
    telegrama, acta, informe, sentencia, escrito). Hasta 4,5 s. "titulo": cómo se llama (hasta 40 caracteres);
    "sello": una palabra opcional ("PRUEBA", "FIRMADO", "VENCIDO", "RECIBIDO").
  · {"tipo":"lista","inicio","fin","titulo","items":[{"texto","inicio"}]}: cuando enumera tres o más cosas seguidas.
    Hasta 9 s. Cada ítem (1 a 3 palabras, hasta 22 caracteres) con el segundo en que lo dice; de 2 a 5 ítems; "titulo"
    corto opcional ("Medios de prueba").
  · {"tipo":"camara","inicio","fin"}: cuando habla de una cámara, un video, una grabación o una foto. Hasta 4,5 s.

TOMAS DE APOYO (inserciones)
- Para cada momento, de 0 a ${INSERCIONES_MAX} tomas de apoyo: unos segundos de video de stock que tapan la imagen de Marco mientras su voz sigue. Van donde menciona algo concreto y visual (documentos, un contrato, un recibo, la oficina, un calendario, un celular, la ciudad), nunca mientras hace el punto principal mirando a cámara.
- Cada una dura entre ${INSERCION_MIN} y ${INSERCION_MAX} segundos, empieza al menos 4 segundos después del inicio del momento y termina al menos 3 segundos antes del fin. No se superponen.
- "busqueda": 1 a 3 palabras en español, concretas, que existan como etiquetas de videos de stock; "busqueda_en": lo mismo en inglés. Nada abstracto, sin personas reconocibles ni marcas.
- Si no hay nada concreto que mostrar, devolvé [].

HASHTAGS
- Entre 5 y ${REELS_HASHTAGS_MAX}, mezcla de temáticos (#DerechoLaboral, #PruebaElectronica…) y de alcance local (#Tucuman, #AbogadoTucuman).

POR QUÉ
- Una o dos frases para Marco: por qué elegiste ese momento y qué lo hace funcionar.

Devolvé SOLO un JSON válido, sin markdown, con esta forma exacta:
{"clips":[{"inicio":12.4,"fin":51.8,"titulo":"…","caption":"…","hashtags":"#… #…","por_que":"…","inserciones":[{"inicio":20.5,"fin":24.0,"busqueda":"recibo de sueldo","busqueda_en":"payslip"}],"efectos":{"palabras":[{"inicio":12.4,"fin":14.9,"arriba":"te despidieron sin","palabra":"causa","estilo":"liquido","atras":true,"entrada":"caida"}],"etiquetas":[{"inicio":30.2,"fin":32.6,"texto":"30 días","icono":"plazo"}],"recursos":[{"tipo":"whatsapp","inicio":36.0,"fin":40.5,"de":"Tu jefe","mensajes":["Mañana no vengas más"]},{"tipo":"documento","inicio":42.1,"fin":45.8,"titulo":"Telegrama laboral","sello":"ENVIADO"}]}}]}`

/**
 * Transcripción con tiempos para el pedido, una línea por segmento: "[12.4-18.9] texto".
 * Si no entra en maxChars se corta (recortada = true) y `hasta` es el último segundo incluido.
 */
export function transcripcionParaPrompt(segmentos: Segmento[], maxChars: number): { texto: string; recortada: boolean; hasta: number } {
  const lineas: string[] = []
  let total = 0
  let hasta = 0
  for (const s of segmentos) {
    const linea = `[${s.inicio.toFixed(1)}-${s.fin.toFixed(1)}] ${s.texto.replace(/\s+/g, ' ').trim()}`
    if (total + linea.length + 1 > maxChars) return { texto: lineas.join('\n'), recortada: true, hasta }
    lineas.push(linea)
    total += linea.length + 1
    hasta = s.fin
  }
  return { texto: lineas.join('\n'), recortada: false, hasta }
}

export function mensajeUsuario(p: {
  titulo: string
  duracion: number
  segmentos: Segmento[]
  contexto?: string | null
  maxChars: number
}): { mensaje: string; hasta: number } {
  const t = transcripcionParaPrompt(p.segmentos, p.maxChars)
  const contexto = p.contexto?.trim()
  const encabezado = [`Video: «${p.titulo}» (duración ${mmss(p.duracion)}, ${p.segmentos.length} segmentos).`]
  if (contexto) encabezado.push(`Indicación de Marco para elegir: ${contexto.slice(0, 500)}`)
  if (t.recortada) encabezado.push(`La transcripción está recortada: elegí solo hasta el segundo ${t.hasta.toFixed(1)}.`)
  const mensaje = `${encabezado.join('\n')}\n\nTranscripción con tiempos (segundos):\n${t.texto}`
  return { mensaje, hasta: t.recortada ? t.hasta : p.duracion }
}

// ── Validación de lo que devuelve la IA ─────────────────────────────────────

/** Lee {"clips":[…]} o un array suelto, aunque venga entre ```json … ``` o con texto alrededor. */
export function leerJsonClips(texto: string | null | undefined): unknown[] | null {
  if (!texto) return null
  const limpio = texto.replace(/```(?:json)?/gi, '').trim()
  const candidatos = [limpio]
  const i = limpio.search(/[[{]/)
  if (i > 0) candidatos.push(limpio.slice(i))
  for (const c of candidatos) {
    for (const fin of [c.length, c.lastIndexOf('}') + 1, c.lastIndexOf(']') + 1]) {
      if (fin <= 0) continue
      try {
        const j = JSON.parse(c.slice(0, fin)) as unknown
        if (Array.isArray(j)) return j
        const clips = (j as { clips?: unknown })?.clips
        if (Array.isArray(clips)) return clips
      } catch { /* probar el siguiente */ }
    }
  }
  return null
}

/** Inicio que cae a mitad de frase → inicio de esa frase; entre frases → la frase siguiente, si está cerca. */
export function ajustarInicio(t: number, segmentos: Segmento[]): number {
  const dentro = segmentos.find((s) => s.inicio - EPS <= t && t < s.fin - EPS)
  if (dentro) return dentro.inicio
  const siguiente = segmentos.find((s) => s.inicio >= t)
  return siguiente && siguiente.inicio - t <= AJUSTE_MAX ? siguiente.inicio : t
}

/** Fin que cae a mitad de frase → fin de esa frase; entre frases → la frase anterior, si está cerca. */
export function ajustarFin(t: number, segmentos: Segmento[]): number {
  const dentro = segmentos.find((s) => s.inicio + EPS < t && t <= s.fin + EPS)
  if (dentro) return dentro.fin
  const anterior = [...segmentos].reverse().find((s) => s.fin <= t)
  return anterior && t - anterior.fin <= AJUSTE_MAX ? anterior.fin : t
}

/** Si pasa del máximo, termina en el último fin de frase que entra (o en el máximo justo). */
function acortar(inicio: number, fin: number, segmentos: Segmento[], max = REELS_DURACION_MAX): number {
  if (fin - inicio <= max + EPS) return fin
  const tope = inicio + max
  const finDeFrase = segmentos
    .filter((s) => s.fin > inicio + REELS_DURACION_MIN && s.fin <= tope + EPS)
    .map((s) => s.fin)
    .pop()
  return finDeFrase ?? tope
}

/** Saca las líneas finales que son solo hashtags (los hashtags van en su campo). */
export function separarHashtagsFinales(texto: string): { cuerpo: string; hashtags: string } {
  const lineas = texto.split('\n')
  const tags: string[] = []
  while (lineas.length && /^\s*(#[\p{L}\p{N}_]+[\s,]*)+$/u.test(lineas[lineas.length - 1])) tags.unshift(lineas.pop()!.trim())
  while (lineas.length && !lineas[lineas.length - 1].trim()) lineas.pop()
  return { cuerpo: lineas.join('\n'), hashtags: tags.join(' ') }
}

const RE_SITIO = /(?:https?:\/\/)?(?:www\.)?marcorossi\.com\.ar\/?/gi

/** Caption de hasta REELS_CAPTION_MAX caracteres que termina invitando a la consulta en el sitio. */
export function ajustarCaption(texto: string): string {
  let t = texto.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  t = t.replace(RE_SITIO, SITIO)
  const parrafos = t ? t.split(/\n{2,}/) : []
  const ultimo = parrafos[parrafos.length - 1] ?? ''
  // La primera consulta sin cargo es virtual: un cierre que promete algo gratis sin decir que es virtual (o que habla
  // de minutos, lo de antes) se reemplaza.
  const prometeGratis = /gratis|gratuit|sin costo|sin cargo/i.test(ultimo)
  const cierraBien = ultimo.includes(SITIO) && /consult/i.test(ultimo) && (!prometeGratis || (/virtual/i.test(ultimo) && !/\bmin(uto)?s?\b/i.test(ultimo)))
  if (cierraBien && largo(t) <= REELS_CAPTION_MAX) return t

  // Se saca el cierre que haya (párrafos finales con el sitio) y se pone el del estudio.
  while (parrafos.length && parrafos[parrafos.length - 1].includes(SITIO)) parrafos.pop()
  const disponible = REELS_CAPTION_MAX - largo(CTA_CONSULTA) - 2
  const cuerpo = recortar(parrafos.join('\n\n').trim(), disponible)
  return cuerpo ? `${cuerpo}\n\n${CTA_CONSULTA}` : CTA_CONSULTA
}

export function ajustarTitulo(texto: string): string {
  const t = texto
    .replace(/[#][\p{L}\p{N}_]+/gu, '')
    .replace(/^["'«“\s]+|["'»”\s]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  return recortar(t, REELS_TITULO_MAX, false)
}

function leerHashtags(crudo: string): string {
  return normalizarHashtags(crudo).split(' ').filter(Boolean).slice(0, REELS_HASHTAGS_MAX).join(' ')
}

const texto = (v: unknown) => (typeof v === 'string' ? v : '')

/**
 * Valida y ajusta los momentos que eligió la IA:
 * - tiempos dentro del video (o de la parte transcripta) y llevados a límites de frase;
 * - más de REELS_DURACION_MAX se acorta; menos de REELS_DURACION_DESCARTE se descarta;
 * - sin superposiciones; hasta REELS_MAX, en el orden que dio la IA;
 * - título, caption (con el cierre de la consulta) y hashtags dentro de sus límites.
 */
export function validarClips(
  crudos: unknown[],
  op: { duracion: number; segmentos: Segmento[]; maxDuracion?: number },
): { clips: ClipElegido[]; descartados: Descartado[] } {
  const clips: ClipElegido[] = []
  const descartados: Descartado[] = []
  const segs = [...op.segmentos].sort((a, b) => a.inicio - b.inicio)
  const duracion = op.duracion

  crudos.slice(0, 12).forEach((raw, indice) => {
    const descartar = (motivo: string) => descartados.push({ indice, motivo })
    if (clips.length >= REELS_MAX) return descartar('ya hay suficientes momentos')
    if (!raw || typeof raw !== 'object') return descartar('no es un objeto')
    const r = raw as Record<string, unknown>

    const ini0 = leerSegundos(r.inicio)
    const fin0 = leerSegundos(r.fin)
    if (ini0 == null || fin0 == null) return descartar('tiempos inválidos')
    if (fin0 <= ini0) return descartar('el fin es anterior al inicio')
    if (ini0 >= duracion - REELS_DURACION_DESCARTE) return descartar('fuera del video')

    let inicio = Math.max(0, ajustarInicio(Math.max(0, ini0), segs))
    let fin = Math.min(duracion, ajustarFin(Math.min(duracion, fin0), segs))
    fin = Math.min(duracion, acortar(inicio, fin, segs, op.maxDuracion))
    inicio = redondear(inicio)
    fin = redondear(fin)
    if (fin - inicio < REELS_DURACION_DESCARTE) return descartar('demasiado corto')

    const choca = clips.find((c) => Math.min(c.fin, fin) - Math.max(c.inicio, inicio) > SUPERPOSICION_MAX)
    if (choca) return descartar('se superpone con otro momento')

    const sep = separarHashtagsFinales(texto(r.caption).trim())
    if (!sep.cuerpo.trim()) return descartar('sin caption')
    const caption = ajustarCaption(sep.cuerpo)
    const tagsIa = Array.isArray(r.hashtags) ? r.hashtags.map(String).join(' ') : texto(r.hashtags)
    const hashtags = leerHashtags(`${tagsIa} ${sep.hashtags}`)
    const titulo = ajustarTitulo(texto(r.titulo)) || ajustarTitulo(caption.split('\n')[0])
    const inserciones = leerInserciones(r.inserciones, inicio, fin)

    clips.push({
      inicio, fin, titulo, caption, hashtags, por_que: recortar(texto(r.por_que).trim(), 500),
      inserciones,
      efectos: leerEfectos(r.efectos, inicio, fin, segs, inserciones),
    })
  })

  return { clips, descartados }
}

/** Tomas de apoyo válidas dentro del clip: lejos del título y del cierre, de 2 a 4,5 s, sin superponerse. */
export function leerInserciones(crudas: unknown, inicio: number, fin: number): InsercionClip[] {
  const salida: InsercionClip[] = []
  const desde = inicio + 4
  const hasta = fin - 3
  for (const c of Array.isArray(crudas) ? crudas : []) {
    if (!c || typeof c !== 'object') continue
    const o = c as Record<string, unknown>
    const ini = leerSegundos(o.inicio)
    let f = leerSegundos(o.fin)
    if (ini == null || f == null || ini < desde || ini >= hasta) continue
    f = Math.min(f, ini + INSERCION_MAX, hasta)
    if (f - ini < INSERCION_MIN) continue
    if (salida.some((x) => Math.min(x.fin, f!) - Math.max(x.inicio, ini) > 0)) continue
    const busqueda = texto(o.busqueda).trim().slice(0, 60)
    const busquedaEn = texto(o.busqueda_en).trim().slice(0, 60)
    if (!busqueda && !busquedaEn) continue
    salida.push({ inicio: redondear(ini), fin: redondear(f), busqueda, busqueda_en: busquedaEn })
    if (salida.length === INSERCIONES_MAX) break
  }
  return salida.sort((a, b) => a.inicio - b.inicio)
}

const normalizar = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ% ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Lo que dice Marco entre dos segundos (los segmentos que se tocan con la ventana, con medio segundo de margen). */
function dichoEntre(segs: Segmento[], a: number, b: number): string {
  return normalizar(segs.filter((s) => s.fin > a - 0.5 && s.inicio < b + 0.5).map((s) => s.texto).join(' '))
}

/**
 * Efectos válidos del clip: palabras que Marco dice en ese momento (si no la dice, no va), una sola detrás y en el
 * gancho, sin pisarse ni pisar las tomas de apoyo; etiquetas con ícono de la lista cerrada.
 */
export function leerEfectos(crudos: unknown, inicio: number, fin: number, segs: Segmento[], inserciones: InsercionClip[] = []): EfectosClip {
  const o = crudos && typeof crudos === 'object' ? crudos as Record<string, unknown> : {}
  const ocupado = (a: number, b: number, lista: { inicio: number; fin: number }[]) =>
    lista.some((x) => Math.min(x.fin, b) - Math.max(x.inicio, a) > 0.05)
  const palabras: PalabraGrande[] = []
  for (const c of Array.isArray(o.palabras) ? o.palabras : []) {
    if (!c || typeof c !== 'object') continue
    const p = c as Record<string, unknown>
    const ini = leerSegundos(p.inicio)
    let f = leerSegundos(p.fin)
    const palabra = normalizar(texto(p.palabra)).split(' ')[0] ?? ''
    if (ini == null || f == null || !palabra || palabra.length > 16) continue
    if (ini < inicio - 0.2 || ini > fin - 3.5) continue
    const primera = palabras.length === 0
    const atras = primera && p.atras === true && ini <= inicio + 1.5
    f = Math.min(f, ini + (atras ? 3.5 : 2.5), fin - 3)
    if (f - ini < (atras ? 1.2 : 1)) continue
    if (ocupado(ini, f, inserciones) || palabras.some((x) => Math.abs(x.inicio - ini) < 4 || ocupado(ini, f, [x]))) continue
    if (!dichoEntre(segs, ini, f).split(' ').includes(palabra)) continue
    const arribaCrudo = normalizar(texto(p.arriba)).split(' ').filter(Boolean).slice(-4).join(' ')
    const arriba = arribaCrudo && dichoEntre(segs, ini - 3, f).includes(arribaCrudo) ? texto(p.arriba).trim().toLowerCase().split(/\s+/).slice(-4).join(' ').slice(0, 32) : ''
    const crudo = texto(p.estilo)
    const estiloPedido = (crudo === 'mostaza' || crudo === 'dorado' ? 'azul' : crudo) as PalabraGrande['estilo']
    const estilo = (ESTILOS_PALABRA as readonly string[]).includes(estiloPedido) ? estiloPedido : atras ? 'liquido' : 'azul'
    // La palabra tal como la escribió la IA (con tildes), si coincide con lo dicho.
    const escrita = texto(p.palabra).trim().toLowerCase().split(/\s+/)[0]
    const entradaPedida = texto(p.entrada) as NonNullable<PalabraGrande['entrada']>
    const entrada = (ENTRADAS_PALABRA as readonly string[]).includes(entradaPedida) ? { entrada: entradaPedida } : {}
    palabras.push({ inicio: redondear(ini), fin: redondear(f), palabra: normalizar(escrita) === palabra ? escrita : palabra, arriba, estilo, atras, ...entrada })
    if (palabras.length === 4) break
  }
  const etiquetas: EtiquetaClip[] = []
  for (const c of Array.isArray(o.etiquetas) ? o.etiquetas : []) {
    if (!c || typeof c !== 'object') continue
    const e = c as Record<string, unknown>
    const ini = leerSegundos(e.inicio)
    let f = leerSegundos(e.fin)
    const textoE = texto(e.texto).replace(/\s+/g, ' ').trim().slice(0, 22)
    if (ini == null || f == null || !textoE || ini < inicio + 1 || ini > fin - 3) continue
    f = Math.min(f, ini + 3, fin - 2)
    if (f - ini < 1.2) continue
    if (ocupado(ini, f, palabras) || ocupado(ini, f, etiquetas)) continue
    const iconoPedido = texto(e.icono) as EtiquetaClip['icono']
    const icono = (ICONOS_ETIQUETA as readonly string[]).includes(iconoPedido) ? iconoPedido : 'alerta'
    etiquetas.push({ inicio: redondear(ini), fin: redondear(f), texto: textoE, icono })
    if (etiquetas.length === 5) break
  }
  const recursos = leerRecursos(o.recursos, inicio, fin, segs, [...etiquetas, ...inserciones, ...palabras.filter((x) => x.atras)])
  return { palabras, etiquetas, recursos }
}

/**
 * Recursos válidos: hasta 4, lejos del título (4 s) y del final (2 s), sin pisarse con lo ocupado. Cada uno va solo si
 * Marco nombra eso en ese momento (WhatsApp o un mensaje, un documento, una cámara o un video); la lista, si dice
 * cada ítem cerca de su tiempo.
 */
export function leerRecursos(crudos: unknown, inicio: number, fin: number, segs: Segmento[], ocupado: { inicio: number; fin: number }[] = []): RecursoClip[] {
  const recursos: RecursoClip[] = []
  const choca = (a: number, b: number) => [...ocupado, ...recursos].some((x) => Math.min(x.fin, b) - Math.max(x.inicio, a) > 0.05)
  const limpio = (v: unknown, max: number) => texto(v).replace(/[<>{}\\"]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
  const tope = { whatsapp: 6, documento: 4.5, lista: 9, camara: 4.5 }
  for (const c of Array.isArray(crudos) ? crudos : []) {
    if (!c || typeof c !== 'object') continue
    const r = c as Record<string, unknown>
    const tipo = texto(r.tipo) as RecursoClip['tipo']
    if (!(TIPOS_RECURSO as readonly string[]).includes(tipo)) continue
    const ini = leerSegundos(r.inicio)
    let f = leerSegundos(r.fin)
    if (ini == null || f == null || ini < inicio + 4 || ini > fin - 3.5) continue
    f = Math.min(f, ini + tope[tipo], fin - 2)
    if (f - ini < 1.5 || choca(ini, f)) continue
    const rec: RecursoClip = { tipo, inicio: redondear(ini), fin: redondear(f) }
    if (tipo === 'lista') {
      const items = (Array.isArray(r.items) ? r.items : [])
        .map((x) => (x && typeof x === 'object' ? x as Record<string, unknown> : {}))
        .map((x) => ({ texto: limpio(x.texto, 22), inicio: leerSegundos(x.inicio) }))
        .filter((x): x is { texto: string; inicio: number } => !!x.texto && x.inicio != null && x.inicio >= ini - 0.3 && x.inicio < f - 0.5)
        .filter((x) => {
          const dicho = dichoEntre(segs, x.inicio - 1, x.inicio + 2).split(' ')
          return normalizar(x.texto).split(' ').some((w) => w.length > 3 && dicho.some((d) => d.startsWith(w.slice(0, Math.max(4, w.length - 2)))))
        })
        .sort((a, b) => a.inicio - b.inicio)
        .slice(0, 5)
        .map((x) => ({ texto: x.texto, inicio: redondear(Math.max(ini, x.inicio)) }))
      if (items.length < 2) continue
      rec.items = items
      const titulo = limpio(r.titulo, 28)
      if (titulo) rec.titulo = titulo
    } else {
      const dicho = dichoEntre(segs, ini - 1.5, f).split(' ')
      if (!DISPARA_RECURSO[tipo].some((w) => dicho.includes(w))) continue
      if (tipo === 'whatsapp') {
        const mensajes = (Array.isArray(r.mensajes) ? r.mensajes : [r.mensaje]).map((m) => limpio(m, 90)).filter(Boolean).slice(0, 2)
        if (!mensajes.length) continue
        rec.mensajes = mensajes
        rec.de = limpio(r.de, 26) || 'WhatsApp'
      } else if (tipo === 'documento') {
        rec.titulo = limpio(r.titulo, 48) || 'Documento'
        const sello = limpio(r.sello, 12)
        if (sello) rec.sello = sello
      }
    }
    recursos.push(rec)
    if (recursos.length === 4) break
  }
  return recursos.sort((a, b) => a.inicio - b.inicio)
}

// ── Subtítulos ──────────────────────────────────────────────────────────────

/**
 * Segmentos de Whisper que caen en el clip, con tiempos del video fuente (como los pide la fábrica).
 * Un segmento que queda partido por el corte se recorta a las palabras que caen adentro
 * (el tiempo se reparte parejo entre palabras, como hace la fábrica al trocear).
 */
export function subtitulosDelClip(segmentos: Segmento[], inicio: number, fin: number): Segmento[] {
  const salida: Segmento[] = []
  for (const s of segmentos) {
    const textoSeg = s.texto.replace(/\s+/g, ' ').trim()
    if (!textoSeg || s.fin <= inicio + EPS || s.inicio >= fin - EPS) continue
    if (s.inicio >= inicio - EPS && s.fin <= fin + EPS) {
      salida.push({ inicio: s.inicio, fin: s.fin, texto: textoSeg })
      continue
    }
    const palabras = textoSeg.split(' ')
    const porPalabra = (s.fin - s.inicio) / palabras.length
    const adentro = palabras.filter((_, i) => {
      const medio = s.inicio + (i + 0.5) * porPalabra
      return medio >= inicio && medio <= fin
    })
    if (!adentro.length) continue
    salida.push({ inicio: Math.max(s.inicio, inicio), fin: Math.min(s.fin, fin), texto: adentro.join(' ') })
  }
  return salida
}

// ── Storage ─────────────────────────────────────────────────────────────────

export function rutasReel(contenidoId: string): { video: string; portada: string; portada_b: string } {
  return { video: `reels/${contenidoId}.mp4`, portada: `reels/${contenidoId}.jpg`, portada_b: `reels/${contenidoId}-b.jpg` }
}

/**
 * Link de un archivo de Storage con el mismo formato que getPublicUrl (el que guarda la app en
 * imagen_url). El bucket es privado: resolverUrlStorage (instagram-contenidos.ts) lo firma al publicar.
 */
export function urlStorage(supabaseUrl: string, bucket: string, ruta: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/${ruta}`
}

// ── Aviso de la fábrica ─────────────────────────────────────────────────────

export interface ClipAviso {
  id: string
  estado: string
  error: string | null
  duracion: number | null
}

export interface AvisoFabrica {
  trabajo: string
  estado: string
  error: string | null
  clips: ClipAviso[]
}

/** El aviso viene de la fábrica si trae el secreto compartido (comparación en tiempo constante). */
export function avisoAutorizado(recibido: string | null | undefined, secreto: string | null | undefined): boolean {
  return secretoIgual(recibido, secreto ?? '')
}

export function leerAviso(body: unknown): AvisoFabrica | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (typeof b.trabajo !== 'string' || !b.trabajo || !Array.isArray(b.clips)) return null
  const clips = (b.clips as unknown[])
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object' && typeof (c as { id?: unknown }).id === 'string')
    .map((c) => ({
      id: String(c.id),
      estado: typeof c.estado === 'string' ? c.estado : 'error',
      error: typeof c.error === 'string' && c.error ? c.error.slice(0, 500) : null,
      duracion: typeof c.duracion === 'number' && Number.isFinite(c.duracion) ? c.duracion : null,
    }))
  return {
    trabajo: b.trabajo,
    estado: typeof b.estado === 'string' ? b.estado : 'error',
    error: typeof b.error === 'string' && b.error ? b.error.slice(0, 500) : null,
    clips,
  }
}

export interface ResultadoClip {
  id: string
  listo: boolean
  error: string | null
  duracion: number | null
}

/** Qué pasó con cada contenido del trabajo (los que la fábrica no menciona, con error). */
export function resultadosDelAviso(aviso: AvisoFabrica, contenidoIds: string[]): ResultadoClip[] {
  return contenidoIds.map((id) => {
    const c = aviso.clips.find((x) => x.id === id)
    if (c?.estado === 'listo') return { id, listo: true, error: null, duracion: c.duracion }
    return { id, listo: false, error: c?.error ?? aviso.error ?? 'La fábrica no terminó este clip.', duracion: null }
  })
}

export function mensajeReelsListos(listos: number, total: number, titulo: string): string {
  const fallidos = total - listos
  if (!listos) return `No se pudieron cortar los reels de «${titulo}». El error quedó en las notas de los borradores, en Contenidos.`
  const base = listos === 1
    ? `🎬 Tu reel de «${titulo}» está listo para revisar en Contenidos`
    : `🎬 Tus ${listos} reels de «${titulo}» están listos para revisar en Contenidos`
  if (!fallidos) return base
  return `${base}\n(${fallidos === 1 ? 'Uno no se pudo cortar' : `${fallidos} no se pudieron cortar`}: el error quedó en las notas del borrador.)`
}

// ── Invitaciones del feed (05/12/2026, semana tipo) ────────────────────────
// Antes del cierre de la consulta: los capítulos de «Los casos de Martín» invitan a seguir la cuenta y los carruseles
// a guardarlos y mandarlos (lo que más premia Instagram). Con una palabra clave del feed activa (CASO), invitan a
// comentarla: ManyChat responde por privado.

export type TipoInvitacion = 'serie' | 'carrusel'

export function lineasInvitacion(tipo: TipoInvitacion, palabra?: string | null): string[] {
  const comentar = palabra ? `¿Te pasó algo parecido? Comentá ${palabra.toUpperCase()} y te escribo por privado.` : ''
  return tipo === 'serie'
    ? ['Martín vuelve con otro caso cada martes y sábado: seguí la cuenta para no perderte el próximo.', comentar].filter(Boolean)
    : ['Guardalo para tenerlo a mano y mandáselo a quien le sirva.', comentar].filter(Boolean)
}

export function sumarInvitacion(caption: string, tipo: TipoInvitacion, palabra?: string | null): string {
  const lineas = lineasInvitacion(tipo, palabra).filter((l) => !caption.includes(l.slice(0, 30)))
  if (!lineas.length) return caption
  const parrafos = caption.trim().split(/\n{2,}/)
  const cierre = parrafos.length > 1 && parrafos[parrafos.length - 1].includes(SITIO) ? parrafos.pop()! : null
  const cuerpo = [...parrafos, lineas.join('\n'), ...(cierre ? [cierre] : [])].join('\n\n')
  // Tope de Instagram: 2200 caracteres (queda margen para los hashtags).
  return cuerpo.length <= 2000 ? cuerpo : caption
}

/**
 * Reel armado por tomas (06/12/2026): dónde van las tomas de apoyo que grabó Marco. Primero donde la IA puso
 * inserciones (ya validadas); las que sobran, repartidas en los huecos del clip (4 s después del inicio, 3 s antes del
 * fin), 3 s cada una, sin pisar otra toma ni una palabra grande. Devuelve como mucho `cantidad` tramos, en orden.
 */
export function ubicarApoyos(
  inserciones: { inicio: number; fin: number }[],
  cantidad: number,
  inicio: number,
  fin: number,
  ocupado: { inicio: number; fin: number }[] = [],
): { inicio: number; fin: number }[] {
  const DURA = 3
  const salida = inserciones.slice(0, Math.max(0, cantidad)).map((i) => ({ inicio: i.inicio, fin: i.fin }))
  const desde = inicio + 4
  const hasta = fin - 3
  const libre = (a: number, b: number) =>
    [...salida, ...ocupado].every((o) => b + 0.5 <= o.inicio || a >= o.fin + 0.5)
  const faltan = cantidad - salida.length
  for (let k = 0; k < faltan; k++) {
    // Candidatos repartidos parejo en el tramo; el primero libre.
    const pasos = 12
    for (let j = 0; j <= pasos; j++) {
      const orden = (k + 1) / (faltan + 1)
      const centro = desde + (hasta - desde) * ((orden + (j % 2 ? -1 : 1) * Math.ceil(j / 2) / pasos + 1) % 1)
      const a = redondear(Math.max(desde, Math.min(centro - DURA / 2, hasta - DURA)))
      const b = redondear(a + DURA)
      if (b - a >= DURA - 0.01 && a >= desde && b <= hasta && libre(a, b)) { salida.push({ inicio: a, fin: b }); break }
    }
  }
  return salida.sort((x, y) => x.inicio - y.inicio)
}
