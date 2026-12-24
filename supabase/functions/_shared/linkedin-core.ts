// LinkedIn diario de Marco (perfil personal, primera persona): la voz, la limpieza del texto, el tema de cada día,
// en qué día hábil sale cada post aprobado y los mensajes de Telegram. Lo que toca la base, la IA, Telegram y la API
// de LinkedIn está en linkedin-diario.ts.
//
// El circuito: de lunes a viernes a las 7:30 el sistema arma el post del día y se lo manda a Marco por el bot de
// contenidos (Publicar / Corregir / Otro tema / Descartar). Aprobado, sale a las 9:00 de su día. Nada sale sin su OK.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/linkedin-core.test.ts.

import { textoAviso } from './aviso-core.ts'
import { ahoraEnArgentina, sumarDias } from './instagram.ts'
import { diaCorto } from './propuestas-core.ts'

export { ahoraEnArgentina, diaCorto, sumarDias }

/** Hora a la que sale cada post aprobado. */
export const HORA_LINKEDIN = '09:00'
/** Aprobado hoy después de las 9:00 y antes de esta hora, sale en el momento; después, el próximo día hábil libre. */
export const HORA_LIMITE_HOY = '13:00'
/** Un borrador del sistema sin respuesta en este lapso se archiva solo (los de Marco quedan). */
export const DIAS_VENCE_BORRADOR = 4

/**
 * Temas de LinkedIn. Desde el 22/12/2026 (Marco: «para LinkedIn más lo vinculado con tecnología, IA, productividad,
 * gobiernos locales, mi trabajo con MR System, humanidad, superación, anécdotas cortas») la semana es de los cinco
 * propios; el derecho para el público general queda en Instagram. actualidad, consultas, derecho y semana siguen solo
 * por los posts viejos y como último recurso.
 */
export type Pilar = 'ia' | 'gobiernos' | 'sistema' | 'productividad' | 'humano' | 'actualidad' | 'consultas' | 'derecho' | 'semana' | 'libre'
export type Origen = 'telegram' | 'claude' | 'sistema' | 'app'

export const PILAR: Record<Pilar, { nombre: string; enfoque: string }> = {
  actualidad: { nombre: 'Actualidad', enfoque: 'su mirada sobre una novedad jurídica: qué cambia en la práctica y qué piensa él' },
ia: { nombre: 'IA y trabajo', enfoque: 'qué cambia la inteligencia artificial en el trabajo de un profesional, qué hace bien, qué hace mal y qué sigue siendo de la persona' },
  gobiernos: { nombre: 'IA en gobiernos locales', enfoque: 'cómo un municipio o una provincia puede usar la tecnología para atender mejor al vecino y qué cuidados exige. Sin partidos, sin nombrar gobiernos ni funcionarios, sin decir que un lugar concreto hace o no hace algo' },
  sistema: { nombre: 'Lo que construyo', enfoque: 'su trabajo desarrollando MR System, el sistema de su estudio: qué problema resolvía, qué decisión tomó y qué aprendió. Para que le sirva a quien quiera armar algo propio, sin venderlo' },
  productividad: { nombre: 'Productividad', enfoque: 'una forma concreta de trabajar mejor, con o sin tecnología: el tiempo, la atención, las tareas que se repiten, el equipo' },
  humano: { nombre: 'Humanidad', enfoque: 'la persona detrás del trabajo: superación, errores, enseñar, escuchar, el tiempo. Corto, de 60 a 130 palabras (vale este largo, no el general), íntimo y sin moraleja ni frases de motivación' },
  consultas: { nombre: 'Lo que veo en las consultas', enfoque: 'qué le pregunta la gente, qué no sabe y qué le diría' },
  derecho: { nombre: 'Derecho práctico', enfoque: 'su reflexión de abogado sobre un tema que el estudio publicó en Instagram: qué ve en la práctica, qué no sabe la gente, qué le diría a un colega' },
  semana: { nombre: 'Detrás de escena', enfoque: 'su semana de trabajo y lo que le dejó' },
  libre: { nombre: 'Lo que contaste', enfoque: 'lo que Marco quiere contar, con sus palabras' },
}

/** Tema de cada día hábil (0 domingo … 6 sábado), desde el 22/12/2026. */
const PILAR_DEL_DIA: Record<number, Pilar> = { 1: 'ia', 2: 'gobiernos', 3: 'sistema', 4: 'productividad', 5: 'humano' }

export function diaSemana(fecha: string): number {
  return new Date(`${fecha.slice(0, 10)}T12:00:00Z`).getUTCDay()
}

export function esHabil(fecha: string): boolean {
  const d = diaSemana(fecha)
  return d !== 0 && d !== 6
}

/**
 * Días hábiles del lote semanal (desde 01/12/2026 Marco revisa todo el fin de semana): desde el primer día hábil
 * después de hoy hasta ese viernes. El sábado o el domingo, de lunes a viernes de la semana que viene; un martes, de
 * miércoles a viernes.
 */
export function diasLoteLinkedin(hoy: string): string[] {
  let f = sumarDias(hoy, 1)
  while (!esHabil(f)) f = sumarDias(f, 1)
  const out: string[] = []
  while (esHabil(f)) { out.push(f); f = sumarDias(f, 1) }
  return out
}

/** Botón del final del lote: aprueba los borradores de esa semana que siguen esperando (li_semana:<AAAAMMDD>). */
export function botonAprobarSemana(primerDia: string, cantidad: number): BotonTg[][] {
  return [[{ text: `Aprobar ${cantidad === 1 ? 'el post' : `los ${cantidad}`}`, callback_data: `li_semana:${primerDia.replace(/-/g, '')}` }]]
}

export function pilarDelDia(fecha: string): Pilar | null {
  return PILAR_DEL_DIA[diaSemana(fecha)] ?? null
}

// ── Voz ─────────────────────────────────────────────────────────────────────

export const VOZ_MARCO = `Escribís en nombre de Marco Rossi, en primera persona, un post para su perfil personal de LinkedIn. Marco es abogado en Tucumán (civil, laboral, familia y previsional), dirige su estudio, es docente universitario e investiga sobre inteligencia artificial aplicada al derecho y prueba electrónica. El sistema con el que trabaja su estudio (MR System) lo armó él, con IA. En LinkedIn habla de tecnología, inteligencia artificial, productividad, gobiernos locales, lo que construye y lo humano del trabajo, para profesionales de cualquier rubro: el derecho aparece como el lugar desde donde mira, no como el tema.

Cómo escribe Marco:
- Como habla en una charla con colegas: frases enteras, prosa corrida y fluida, con ritmo natural. Cuenta algo que le pasó, que vio o que piensa, y lo lleva a una idea. Nada de tono de folleto, de manual ni de posteo automático.
- Primera persona del singular. Castellano rioplatense sin exagerar: voseo si le habla a alguien, sin lunfardo forzado ni muletillas.
- Párrafos de una a tres oraciones, separados por una línea en blanco. Oraciones de largo variado, unidas con conectores comunes (porque, pero, entonces, y ahí, por eso).
- Empieza por algo concreto: un hecho, una escena o una idea dicha de frente. Nunca con una pregunta.
- Termina con una idea propia, una conclusión o algo que deja pensando. No le pregunta al lector qué opina.
- Entre 120 y 230 palabras.

Nunca:
- Los signos de apertura ¿ y ¡. Si hace falta una pregunta, solo con el signo de cierre, y como mucho una en todo el post. Nada de exclamaciones.
- Listas, viñetas, numeraciones, emojis, negritas, títulos ni guiones largos (—).
- Fórmulas de posteo automático: «Te cuento algo», «Hoy quiero hablarles de», «En el mundo actual», «En un mundo donde», «No es X, es Y», «La clave está en», «Spoiler», «Reflexión:», «Dato:», «Hilo», «game changer», «disruptivo», «sin lugar a dudas», «cabe destacar», «en definitiva», «Y vos, qué opinás».
- Hashtags dentro del texto.
- Inventar: ni casos, ni anécdotas, ni cifras, ni fallos, ni números de artículo o de ley que no estén en el material. Si el material es de Marco, usá sus palabras y sus giros, y no le agregues experiencias que no contó. Podés sumar conocimiento general y seguro del derecho argentino, sin citas.
- Nada que permita reconocer a un cliente o un expediente: nombres, montos, fechas, juzgados, lugares o detalles únicos. Si el material los trae, generalizá.
- Prometer resultados, ofrecer servicios, pedir que lo contacten ni hablar del estudio como una marca. Si nombra el estudio, «en el estudio».

Respondé solo con JSON: {"titulo": "…", "cuerpo": "…", "hashtags": ["…"]}
- titulo: interno, para la lista de Contenidos, de 3 a 8 palabras.
- cuerpo: el post listo para publicar, con los párrafos separados por una línea en blanco.
- hashtags: de 0 a 3, sin el numeral ni espacios, relevantes (por ejemplo IA, DerechoLaboral, LegalTech).`

const NOMBRE_ORIGEN: Record<Origen, string> = {
  telegram: 'lo contó Marco por Telegram (son sus palabras)',
  claude: 'lo escribió Marco conversando con Claude',
  sistema: 'material del sistema del estudio',
  app: 'cargado en la app',
}

export interface MaterialPost {
  pilar: Pilar
  origen: Origen
  /** Para no repetir: 'nota:<id>', 'articulo:<id>', 'contenido:<id>', 'sistema:<clave>', 'consultas:<fecha>'… */
  fuente: string | null
  /** De dónde sale, en pocas palabras ('nota publicada en la web', 'una historia del sistema'…). */
  descripcion: string
  texto: string
}

export function mensajeRedactar(m: MaterialPost, recientes: string[] = []): string {
  const p = PILAR[m.pilar]
  return [
    `Tema: ${p.nombre} (${p.enfoque}).`,
    `Origen del material: ${NOMBRE_ORIGEN[m.origen]}${m.descripcion ? ` — ${m.descripcion}` : ''}.`,
    '',
    'Material:',
    '<<<',
    m.texto.slice(0, 7000),
    '>>>',
    ...(recientes.length
      ? ['', 'Posts recientes de Marco (no repitas el tema ni el comienzo):', ...recientes.slice(0, 10).map((r) => `- ${r}`)]
      : []),
  ].join('\n')
}

export function mensajeCorregir(actual: string, indicaciones: string, material: string | null): string {
  return [
    'Este es el post actual:',
    '<<<', actual, '>>>',
    '',
    'Marco pidió esto (puede ser un cambio puntual o material nuevo para rehacerlo):',
    '<<<', indicaciones.slice(0, 5000), '>>>',
    ...(material ? ['', 'Material original:', '<<<', material.slice(0, 5000), '>>>'] : []),
    '',
    'Reescribilo según lo que pidió. Si es un cambio puntual, cambiá solo eso y dejá el resto como está.',
  ].join('\n')
}

export function mensajeOtraVersion(actual: string, material: string): string {
  return [
    'Escribí una versión distinta del mismo material: otro comienzo y otro recorrido. Misma voz y mismas reglas.',
    '',
    'Versión anterior (no la repitas):',
    '<<<', actual, '>>>',
    '',
    'Material:',
    '<<<', material.slice(0, 7000), '>>>',
  ].join('\n')
}

// ── Limpieza ────────────────────────────────────────────────────────────────

/** Saca lo que delata un posteo automático: signos de apertura, signos repetidos, guiones largos, negritas, hashtags. */
export function limpiarPost(texto: string): string {
  let t = (texto ?? '').replace(/\r\n?/g, '\n')
  t = t.replace(/[¿¡]/g, '')
  t = t.replace(/([?!])[?!]+/g, '$1')
  t = t.replace(/\*\*|__/g, '')
  t = t.replace(/^[ \t]*[-•*·][ \t]+/gm, '')
  t = t.replace(/^[ \t]*[—–][ \t]*/gm, '')
  t = t.replace(/\s*[—–]\s*/g, ', ')
  t = t.replace(/,\s*([.,;:?!])/g, '$1')
  // Líneas que son solo hashtags (al final o sueltas): van aparte.
  t = t.split('\n').filter((l) => !/^\s*(#[\p{L}\p{N}_]+\s*)+$/u.test(l)).join('\n')
  t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ')
  // Mayúscula al principio de cada párrafo (al sacar el ¿ puede quedar «sabés…» sin cambio, pero por las dudas).
  t = t.split('\n').map((l) => l.replace(/^(\s*)(\p{Ll})/u, (_m, e: string, c: string) => e + c.toUpperCase())).join('\n')
  return t.trim()
}

/** Hashtags sin numeral, sin espacios ni signos, sin repetir; hasta `max` (3 en el LinkedIn diario). */
export function limpiarHashtags(h: unknown, max = 3): string[] {
  const lista = Array.isArray(h) ? h : typeof h === 'string' ? h.split(/[\s,]+/) : []
  const out: string[] = []
  for (const x of lista) {
    const v = String(x ?? '').replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '')
    if (v && !out.some((o) => o.toLowerCase() === v.toLowerCase())) out.push(v)
    if (out.length >= max) break
  }
  return out
}

export function contarPalabras(t: string): number {
  return (t.match(/[\p{L}\p{N}]+/gu) ?? []).length
}

/** Fórmulas de posteo automático que se cuelan aunque el prompt las prohíba. Si aparecen, se pide otra versión. */
export function vicios(cuerpo: string): string[] {
  const out: string[] = []
  const parrafos = cuerpo.split(/\n+/).map((p) => p.trim()).filter(Boolean)
  if (/\bno (es|era|son|fue)\b[^.?!\n]{1,90},\s*(es|era|son|fue)\b/i.test(cuerpo)) out.push('la estructura «no es X, es Y»')
  if (/\bno se trata de\b[^.?!\n]{1,90}\bsino\b/i.test(cuerpo)) out.push('«no se trata de X sino de Y»')
  if (parrafos[0]?.endsWith('?')) out.push('empezar con una pregunta')
  if (parrafos[parrafos.length - 1]?.endsWith('?')) out.push('terminar con una pregunta al lector')
  if ((cuerpo.match(/\?/g) ?? []).length > 1) out.push('más de una pregunta')
  if (/!/.test(cuerpo)) out.push('exclamaciones')
  if (/\b(te cuento|hoy quiero hablar|en el mundo actual|en un mundo donde|la clave está en|spoiler|sin lugar a dudas|cabe destacar)\b/i.test(cuerpo)) out.push('fórmulas de posteo automático')
  return out
}

export interface PostLinkedin {
  titulo: string
  cuerpo: string
  hashtags: string[]
}

/** Lee la respuesta de la IA (JSON, tolerante a texto alrededor) y la deja limpia. */
export function leerPost(raw: string | null | undefined): PostLinkedin | null {
  if (!raw) return null
  const ini = raw.indexOf('{'), fin = raw.lastIndexOf('}')
  if (ini < 0 || fin <= ini) return null
  let j: { titulo?: unknown; cuerpo?: unknown; hashtags?: unknown }
  try { j = JSON.parse(raw.slice(ini, fin + 1)) } catch { return null }
  const cuerpo = limpiarPost(String(j.cuerpo ?? ''))
  if (contarPalabras(cuerpo) < 40) return null
  const titulo = String(j.titulo ?? '').replace(/[¿¡"«»]/g, '').trim().slice(0, 120)
    || cuerpo.split('\n')[0].slice(0, 80)
  return { titulo, cuerpo, hashtags: limpiarHashtags(j.hashtags) }
}

// ── Texto para la API de LinkedIn ─────────────────────────────────────────────

/**
 * El campo `commentary` de la API de posts usa el «little text format»: estos caracteres son reservados y, sin
 * escapar, LinkedIn corta el texto o rechaza el post. Los hashtags van con su plantilla.
 */
export function aLittleText(cuerpo: string, hashtags: string[] = []): string {
  const esc = (s: string) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`)
  const tags = limpiarHashtags(hashtags, 30).map((h) => `{hashtag|\\#|${h}}`).join(' ')
  return [esc(cuerpo.trim()), tags].filter(Boolean).join('\n\n')
}

/** Hashtags guardados en contenidos.hashtags ('#IA #LegalTech') → lista. */
export function hashtagsDeTexto(h: string | null | undefined, max = 3): string[] {
  return limpiarHashtags((h ?? '').match(/#?[\p{L}\p{N}_]+/gu) ?? [], max)
}

// ── Corrección a mano ─────────────────────────────────────────────────────────
// Marco corrige detalles sin pasar por la IA: respondiendo al borrador con cambios literales («viejo → nuevo», uno
// por línea) o pegando el texto entero ya corregido (botón «Editar yo»). Lo demás va a la IA como pedido.

export interface CambioLiteral { de: string; a: string }

const COMILLAS = /^[«"“”'‘’]+|[»"“”'‘’]+$/g
const sinComillas = (t: string) => t.trim().replace(COMILLAS, '').trim()

/**
 * Lee cambios literales, uno por línea: «viejo» → «nuevo» (también -> o =>), cambiá/reemplazá viejo por nuevo,
 * poné/usá nuevo en vez de viejo, «viejo» por «nuevo», sacá/borrá/quitá «algo». Si alguna línea no es un cambio, no
 * es una lista de cambios (es un pedido para la IA) y devuelve null.
 */
export function leerCambios(texto: string): CambioLiteral[] | null {
  const lineas = (texto ?? '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean)
  if (!lineas.length) return null
  const out: CambioLiteral[] = []
  for (const l of lineas) {
    let m = l.match(/^(.+?)\s*(?:→|->|=>)\s*(.*)$/)
    if (m) { out.push({ de: sinComillas(m[1]), a: sinComillas(m[2]) }); continue }
    m = l.match(/^(?:cambi(?:á|a|ar)|reemplaz(?:á|a|ar))\s+(.+?)\s+por\s+(.+)$/i)
    if (m) { out.push({ de: sinComillas(m[1]), a: sinComillas(m[2]) }); continue }
    // «poné X en vez de Y»: lo nuevo va primero.
    m = l.match(/^(?:pon(?:é|e|er)|us(?:á|a|ar)|escrib(?:í|i|ir))\s+(.+?)\s+en vez de\s+(.+)$/i)
    if (m) { out.push({ de: sinComillas(m[2]), a: sinComillas(m[1]) }); continue }
    m = l.match(/^[«"“'‘](.+?)[»"”'’]\s+por\s+[«"“'‘](.*?)[»"”'’]\.?$/)
    if (m) { out.push({ de: m[1].trim(), a: m[2].trim() }); continue }
    m = l.match(/^(?:sac(?:á|a|ar)|borr(?:á|a|ar)|quit(?:á|a|ar))\s+(.+)$/i)
    if (m) { out.push({ de: sinComillas(m[1]), a: '' }); continue }
    return null
  }
  return out.every((c) => c.de.length > 0) ? out : null
}

/** Aplica los cambios: primero tal cual; si no aparece, sin distinguir mayúsculas. Devuelve lo que no encontró. */
export function aplicarCambios(cuerpo: string, cambios: CambioLiteral[]): { cuerpo: string; faltan: string[] } {
  let t = cuerpo
  const faltan: string[] = []
  for (const c of cambios) {
    if (t.includes(c.de)) { t = t.split(c.de).join(c.a); continue }
    const i = t.toLowerCase().indexOf(c.de.toLowerCase())
    if (i < 0) { faltan.push(c.de); continue }
    const re = new RegExp(c.de.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    t = t.replace(re, c.a)
  }
  // Al borrar algo pueden quedar espacios dobles o un espacio antes de la puntuación.
  t = t.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,;:!?])/g, '$1').replace(/[ \t]+\n/g, '\n')
  return { cuerpo: t.trim(), faltan }
}

/** ¿El texto que mandó es el post entero corregido? (largo parecido y casi las mismas palabras) */
export function esVersionCompleta(actual: string, nuevo: string): boolean {
  const n = (nuevo ?? '').trim()
  if (n.length < 200 || n.length < actual.length * 0.6) return false
  const palabras = (t: string) => new Set((t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []))
  const a = palabras(actual)
  const b = palabras(n)
  let comunes = 0
  for (const w of b) if (a.has(w)) comunes++
  return comunes / Math.max(1, Math.min(a.size, b.size)) >= 0.6
}

/**
 * La corrección a mano, si lo es: el texto entero (queda tal cual lo escribió; los hashtags sueltos del final pasan
 * a los hashtags) o cambios literales que aparecen todos en el post. Si no, null (va a la IA).
 */
export function correccionManual(actual: string, texto: string): { cuerpo: string; hashtags: string[] | null; resumen: string } | null {
  const t = (texto ?? '').replace(/\r\n?/g, '\n').trim()
  if (!t) return null
  if (esVersionCompleta(actual, t)) {
    const lineas = t.split('\n')
    const tags: string[] = []
    while (lineas.length && /^\s*(#[\p{L}\p{N}_]+\s*)+$/u.test(lineas[lineas.length - 1])) tags.unshift(...(lineas.pop() ?? '').trim().split(/\s+/))
    const cuerpo = lineas.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    return { cuerpo, hashtags: tags.length ? limpiarHashtags(tags) : null, resumen: 'Puse tu versión tal cual.' }
  }
  const cambios = leerCambios(t)
  if (!cambios) return null
  const r = aplicarCambios(actual, cambios)
  if (r.faltan.length) return null
  const n = cambios.length
  return { cuerpo: r.cuerpo, hashtags: null, resumen: `Hice ${n === 1 ? 'el cambio' : `los ${n} cambios`} tal cual.` }
}

// ── Turnos ──────────────────────────────────────────────────────────────────

export interface Turno {
  fecha: string
  hora: string
  /** true: el turno es ahora mismo (hoy, entre las 9:00 y las 13:00, con el día libre). */
  ya: boolean
}

/**
 * Día en que sale un post que se aprueba ahora. Un post por día hábil a las 9:00.
 * Hoy, si es hábil y está libre: a las 9:00 si todavía no llegó; ya mismo si es antes de las 13:00.
 * Si no, el próximo día hábil libre.
 */
export function turnoParaAprobar(hoy: string, horaAhora: string, ocupadas: Iterable<string>): Turno {
  const oc = new Set([...ocupadas].map((f) => f.slice(0, 10)))
  if (esHabil(hoy) && !oc.has(hoy)) {
    if (horaAhora < HORA_LINKEDIN) return { fecha: hoy, hora: HORA_LINKEDIN, ya: false }
    if (horaAhora < HORA_LIMITE_HOY) return { fecha: hoy, hora: horaAhora.slice(0, 5), ya: true }
  }
  for (let i = 1; i <= 60; i++) {
    const f = sumarDias(hoy, i)
    if (esHabil(f) && !oc.has(f)) return { fecha: f, hora: HORA_LINKEDIN, ya: false }
  }
  return { fecha: sumarDias(hoy, 1), hora: HORA_LINKEDIN, ya: false }
}

/** 'hoy a las 9:00', 'mañana mar 2/12 a las 9:00', 'jue 4/12 a las 9:00'. */
export function cuandoSale(t: { fecha: string; hora: string }, hoy: string): string {
  const hora = t.hora.slice(0, 5).replace(/^0/, '')
  if (t.fecha === hoy) return `hoy a las ${hora}`
  const dia = diaCorto(t.fecha)
  return t.fecha === sumarDias(hoy, 1) ? `mañana ${dia} a las ${hora}` : `el ${dia} a las ${hora}`
}

// ── Telegram ────────────────────────────────────────────────────────────────

export type BotonTg = { text: string; callback_data: string }

/**
 * Texto del borrador para Telegram, con el formato único de los avisos (LINKEDIN · tema · #código, título, estado) y
 * después el post tal cual va a salir. `sale`: cuandoSale(...).
 */
export function textoBorrador(p: { cuerpo: string; hashtags: string[]; pilar: Pilar; origen: Origen; sale: string; id?: string | null; titulo?: string | null }): string {
  const tags = p.hashtags.length ? `\n\n${p.hashtags.map((h) => `#${h}`).join(' ')}` : ''
  const pie = 'Para un detalle, respondé a este mensaje con el cambio («palabra vieja → palabra nueva», uno por línea) o tocá «Editar yo» y mandame el texto corregido: va tal cual. Para algo más grande, contame qué cambio con un audio o un texto.'
  const cab = textoAviso({ tipo: 'linkedin', formato: PILAR[p.pilar].nombre, id: p.id, titulo: p.titulo, estado: `Espera tu OK: si lo aprobás, sale ${p.sale}` })
  return `${cab}\n\n${p.cuerpo}${tags}\n\n${pie}`.slice(0, 4000)
}

export function botonesBorrador(id: string, origen: Origen): BotonTg[][] {
  return [
    [{ text: 'Publicar', callback_data: `li_ok:${id}` }, { text: 'Editar yo', callback_data: `li_edit:${id}` }],
    [
      { text: 'Corregir', callback_data: `li_corr:${id}` },
      { text: origen === 'sistema' ? 'Otro tema' : 'Otra versión', callback_data: `li_otro:${id}` },
    ],
    [{ text: 'Descartar', callback_data: `li_no:${id}` }],
  ]
}

export function botonesProgramado(id: string): BotonTg[][] {
  return [[{ text: 'Publicar ahora mismo', callback_data: `li_ya:${id}` }, { text: 'Cancelar', callback_data: `li_cancel:${id}` }]]
}

/** ¿El mensaje de Telegram pide un post de LinkedIn? '/linkedin …' o 'linkedin: …'. Devuelve el resto (o ''). */
export function pedidoLinkedin(texto: string | null | undefined): string | null {
  const m = (texto ?? '').trim().match(/^\/?linkedin(?:@\w+)?\b[\s:,.-]*/i)
  return m ? (texto ?? '').trim().slice(m[0].length).trim() : null
}

// ── Historias del sistema (para el tema «Lo que construyo») ─────────────────────────
// Hechos reales del sistema del estudio, contados por Marco. La IA los cuenta en primera persona sin agregar nada.

export const HISTORIAS_SISTEMA: { clave: string; texto: string }[] = [
  { clave: 'grabadora', texto: 'Las entrevistas con clientes las grabo desde el sistema del estudio: transcribe por tramos mientras hablamos y guarda el audio en el propio dispositivo hasta que la entrevista queda guardada, así no se pierde nada si se corta internet. Una vez la reescribimos de cero y durante unos días las entrevistas se grabaron sin texto. Desde entonces la regla es mejorar lo que funciona, no reescribirlo.' },
  { clave: 'sae', texto: 'El sistema del estudio revisa solo el casillero de notificaciones electrónicas del Poder Judicial de Tucumán y me avisa lo nuevo. Cada control queda registrado, así sé cuándo se miró y qué entró.' },
  { clave: 'conector', texto: 'Armé un conector para consultar expedientes, agenda y tareas del estudio desde Claude, también desde el celular. Cada persona ve solo sus expedientes, cada consulta queda registrada y desde ahí no se puede presentar, firmar ni borrar nada.' },
  { clave: 'topes-ia', texto: 'En el sistema del estudio toda llamada a la IA tiene un tope de tamaño y de cantidad por persona, y cada costo queda registrado por uso. Así sé cuánto me cuesta por mes cada cosa que hace la IA y no hay facturas sorpresa.' },
  { clave: 'segunda-opinion', texto: 'Para los escritos uso modelos de IA distintos según la tarea: el que mejor razona para los escritos de fondo, uno más rápido para los de trámite. Y para revisar antes de firmar, un modelo distinto del que redactó, como una segunda opinión. Igual el que firma soy yo.' },
  { clave: 'notas-normativa', texto: 'Las notas de la web del estudio las redacta la IA anclada en la normativa real: busca por número de ley y por significado en los textos cargados. Ninguna se publica sin que yo la lea y la apruebe.' },
  { clave: 'propuestas', texto: 'Las redes del estudio funcionan con propuestas: el sistema propone piezas con material real (notas publicadas, artículos, temas de las consultas) y nada se hace sin que alguien lo confirme.' },
  { clave: 'consultas-sin-datos', texto: 'Cuando el sistema usa las consultas del estudio para proponer temas, toma solo las áreas del derecho y cuántas hubo. Nunca datos de nadie.' },
  { clave: 'permisos', texto: 'En el sistema del estudio los permisos no dependen de la pantalla: viven en la base de datos. Cada persona del equipo ve solo los expedientes en los que trabaja, aunque alguien intente entrar por otro lado.' },
  { clave: 'telegram', texto: 'Muchas cosas del estudio las hago desde Telegram en el celular: mando un audio con una idea y vuelve armado el guion para un video.' },
  { clave: 'agentes', texto: 'El sistema del estudio tiene agentes de IA que miran las notificaciones y las tareas. Lo interno, que se puede deshacer, lo hacen solos, como cargar un vencimiento en la agenda del abogado que lleva la causa. Lo que sale hacia afuera queda como propuesta y alguien del equipo lo aprueba.' },
  { clave: 'control-textos', texto: 'Antes de mostrarme un texto escrito por la IA, el sistema lo revisa: si aparece una fecha, un monto, un teléfono o un mail que no estaba en los datos, o si promete un resultado, lo manda a rehacer una vez. Si vuelve a salir mal, no lo propone.' },
  { clave: 'respaldo', texto: 'La base del sistema del estudio se respalda sola todos los días en dos lugares, y un vigía revisa cada hora que todo funcione y me avisa por Telegram si algo falla. Un sistema que se rompe en silencio es peor que no tenerlo.' },
  { clave: 'linkedin', texto: 'Estos posts los armo con un sistema propio: a la mañana me llega un borrador por Telegram, lo corrijo con un audio si hace falta, y solo sale si lo apruebo.' },
]

// ── Ideas para los otros temas (22/12/2026) ─────────────────────────────────────
// Puntos de vista generales, sin experiencias de Marco: lo vivido lo cuenta él (PREGUNTAS_HUMANO). Una idea puede
// volver después de DIAS_REPETIR_IDEA.

export const DIAS_REPETIR_IDEA = 150

export const IDEAS_LINKEDIN: { pilar: Pilar; clave: string; texto: string }[] = [
  { pilar: 'ia', clave: 'seguridad-error', texto: 'La IA se equivoca con la misma seguridad con la que acierta. El trabajo del profesional se corre de escribir a revisar, y revisar bien exige saber más, no menos.' },
  { pilar: 'ia', clave: 'aprendices', texto: 'Si las tareas simples las hace la IA, hay que pensar cómo van a aprender los que recién empiezan, porque antes se aprendía haciendo justamente esas tareas.' },
  { pilar: 'ia', clave: 'contexto', texto: 'La diferencia entre una respuesta genérica y una útil suele estar en el contexto que uno le da a la IA: para quién es, qué ya se probó, qué no puede faltar. Pedir bien obliga a pensar bien.' },
  { pilar: 'ia', clave: 'examen', texto: 'Pedirle a la IA que te tome examen enseña más que pedirle un resumen: el resumen da la sensación de saber y la pregunta muestra lo que falta.' },
  { pilar: 'ia', clave: 'datos-ajenos', texto: 'Antes de pegar un documento en un chat de IA conviene sacarle los datos de las personas. Casi nunca hacen falta para la respuesta, y no son nuestros.' },
  { pilar: 'ia', clave: 'que-no-delegar', texto: 'Elegir qué no delegarle a la IA es una decisión profesional: la conversación difícil, la firma y el criterio final siguen siendo de una persona.' },
  { pilar: 'ia', clave: 'empezar-chico', texto: 'Para empezar con IA en un trabajo alcanza con una tarea que se repite todas las semanas, con un resultado fácil de controlar. Los proyectos enormes suelen morir antes de servirle a alguien.' },
  { pilar: 'gobiernos', clave: 'turno', texto: 'Para el vecino, innovar puede ser no tener que ir tres veces a la misma oficina. La tecnología pública se mide en viajes, filas y formularios que dejan de existir.' },
  { pilar: 'gobiernos', clave: 'primero-orden', texto: 'Poner IA sobre un trámite desordenado hace más rápido el desorden. Primero hay que mirar el trámite, sacar los pasos que sobran y ordenar los datos.' },
  { pilar: 'gobiernos', clave: 'explicar-decision', texto: 'Cuando un sistema interviene en una decisión que afecta a un vecino, alguien tiene que poder explicarla con palabras simples y revisarla. Esa responsabilidad no se puede pasar a un programa.' },
  { pilar: 'gobiernos', clave: 'empleados', texto: 'El que más sabe de un trámite es el empleado que lo atiende todos los días. Si la tecnología se diseña sin esa persona, falla en lo que nadie había escrito.' },
  { pilar: 'gobiernos', clave: 'nadie-afuera', texto: 'Digitalizar también puede dejar gente afuera: quien no tiene datos en el celular, quien no ve bien, quien no entiende la pantalla. Tiene que quedar siempre una puerta con una persona.' },
  { pilar: 'gobiernos', clave: 'ventaja-local', texto: 'Un gobierno local tiene una ventaja para probar tecnología: está cerca. Puede empezar con un trámite, medir en pocas semanas, corregir y recién después crecer.' },
  { pilar: 'gobiernos', clave: 'datos-vecino', texto: 'Los datos que un vecino entrega para un trámite son un préstamo. Saber para qué se usan, quién los ve y cuánto se guardan tendría que estar claro antes de sumar cualquier herramienta de IA.' },
  { pilar: 'productividad', clave: 'dos-veces', texto: 'Una tarea que se repite todas las semanas merece media hora para pensar cómo dejar de hacerla a mano. Cuesta arrancar porque hacerla parece siempre más rápido que mejorarla.' },
  { pilar: 'productividad', clave: 'interrupciones', texto: 'Una hora sin interrupciones rinde más que una mañana cortada por mensajes. Proteger esa hora es una decisión incómoda, porque alguien va a tener que esperar.' },
  { pilar: 'productividad', clave: 'anotar', texto: 'La cabeza sirve para pensar y es mala como agenda. Lo que se anota en un lugar confiable deja de dar vueltas a la noche.' },
  { pilar: 'productividad', clave: 'herramienta-equipo', texto: 'La mejor herramienta es la que el equipo usa un martes con apuro. Si hay que insistir para que la usen, el problema suele estar en la herramienta.' },
  { pilar: 'productividad', clave: 'decir-que-no', texto: 'Muchas veces la productividad es decir que no a tiempo: a una reunión, a un trabajo que no se puede hacer bien, a una función que nadie pidió.' },
  { pilar: 'productividad', clave: 'delegar', texto: 'Delegar bien lleva más tiempo la primera vez, porque hay que explicar el para qué. Con una IA pasa lo mismo que con una persona: si no se entiende el objetivo, vuelve algo que no sirve.' },
  { pilar: 'productividad', clave: 'tiempo-ganado', texto: 'Cuando la tecnología ahorra tiempo, ese tiempo se llena solo con más trabajo si nadie decide antes para qué era. Puede ser para escuchar mejor a alguien o para llegar temprano a casa.' },
  { pilar: 'humano', clave: 'escuchar', texto: 'La gente que llega con un problema necesita primero que alguien la escuche hasta el final. La solución entra mejor después.' },
  { pilar: 'humano', clave: 'no-saber', texto: 'Decir no sé, lo averiguo, da más confianza que una respuesta rápida. Cuesta más en los primeros años, cuando uno siente que tiene que demostrar.' },
  { pilar: 'humano', clave: 'tiempo-pesa', texto: 'El tiempo se puede contar en horas, pero también pesa: hay una hora que no deja nada y otra que se recuerda años.' },
  { pilar: 'humano', clave: 'empezar-de-nuevo', texto: 'Aprender algo nuevo de grande obliga a volver a ser el que no entiende. Es incómodo y también saca un peso de encima.' },
  { pilar: 'humano', clave: 'ensenar', texto: 'Al enseñar se descubre qué parte de lo que uno sabe entendió de verdad y qué parte solo repetía.' },
  { pilar: 'humano', clave: 'fin-de-anio', texto: 'A fin de año uno repasa lo que no llegó a hacer y le cuesta ver lo que sostuvo. Sostener también es un logro, aunque no tenga foto.' },
]

/** Lo que el sistema le pregunta a Marco para el post del viernes: su respuesta lo reescribe con algo vivido. */
export const PREGUNTAS_HUMANO: string[] = [
  'Contame algo que te haya dicho una persona este año y que todavía te acordás.',
  'Contame una vez que algo te salió mal y qué hiciste al día siguiente.',
  'Contame la primera cosa que programaste con IA: qué querías resolver y qué pasó.',
  'Contame algo que te enseñó un alumno.',
  'Contame un momento en que pensaste en dejar algo y seguiste.',
  'Contame cómo te preparaste para el concurso de juez y qué te dejó.',
  'Contame a quién le debés algo de lo que sabés hoy.',
  'Contame una noche en que te quedaste arreglando algo del sistema.',
]

/** La pregunta de un viernes: rota por semana. */
export function preguntaHumano(fecha: string): string {
  return PREGUNTAS_HUMANO[Math.floor(Date.parse(`${fecha.slice(0, 10)}T12:00:00Z`) / (7 * 86_400_000)) % PREGUNTAS_HUMANO.length]
}
