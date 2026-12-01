// LinkedIn diario de Marco (perfil personal, primera persona): la voz, la limpieza del texto, el tema de cada día,
// en qué día hábil sale cada post aprobado y los mensajes de Telegram. Lo que toca la base, la IA, Telegram y la API
// de LinkedIn está en linkedin-diario.ts.
//
// El circuito: de lunes a viernes a las 7:30 el sistema arma el post del día y se lo manda a Marco por el bot de
// contenidos (Publicar / Corregir / Otro tema / Descartar). Aprobado, sale a las 9:00 de su día. Nada sale sin su OK.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/linkedin-core.test.ts.

import { ahoraEnArgentina, sumarDias } from './instagram.ts'
import { diaCorto } from './propuestas-core.ts'

export { ahoraEnArgentina, diaCorto, sumarDias }

/** Hora a la que sale cada post aprobado. */
export const HORA_LINKEDIN = '09:00'
/** Aprobado hoy después de las 9:00 y antes de esta hora, sale en el momento; después, el próximo día hábil libre. */
export const HORA_LIMITE_HOY = '13:00'
/** Un borrador del sistema sin respuesta en este lapso se archiva solo (los de Marco quedan). */
export const DIAS_VENCE_BORRADOR = 4

export type Pilar = 'actualidad' | 'ia' | 'consultas' | 'derecho' | 'semana' | 'libre'
export type Origen = 'telegram' | 'claude' | 'sistema' | 'app'

export const PILAR: Record<Pilar, { nombre: string; enfoque: string }> = {
  actualidad: { nombre: 'Actualidad', enfoque: 'su mirada sobre una novedad jurídica: qué cambia en la práctica y qué piensa él' },
  ia: { nombre: 'IA y derecho', enfoque: 'cómo usa la tecnología en su práctica, qué funciona, qué no y qué aprendió' },
  consultas: { nombre: 'Lo que veo en las consultas', enfoque: 'qué le pregunta la gente, qué no sabe y qué le diría' },
  derecho: { nombre: 'Derecho práctico', enfoque: 'un tema de derecho explicado desde su experiencia de abogado' },
  semana: { nombre: 'Detrás de escena', enfoque: 'su semana de trabajo y lo que le dejó' },
  libre: { nombre: 'Lo que contaste', enfoque: 'lo que Marco quiere contar, con sus palabras' },
}

/** Tema de cada día hábil (0 domingo … 6 sábado). */
const PILAR_DEL_DIA: Record<number, Pilar> = { 1: 'actualidad', 2: 'ia', 3: 'consultas', 4: 'derecho', 5: 'semana' }

export function diaSemana(fecha: string): number {
  return new Date(`${fecha.slice(0, 10)}T12:00:00Z`).getUTCDay()
}

export function esHabil(fecha: string): boolean {
  const d = diaSemana(fecha)
  return d !== 0 && d !== 6
}

export function pilarDelDia(fecha: string): Pilar | null {
  return PILAR_DEL_DIA[diaSemana(fecha)] ?? null
}

// ── Voz ─────────────────────────────────────────────────────────────────────

export const VOZ_MARCO = `Escribís en nombre de Marco Rossi, en primera persona, un post para su perfil personal de LinkedIn. Marco es abogado en Tucumán (civil, laboral, familia y previsional), dirige su estudio, es docente universitario e investiga sobre inteligencia artificial aplicada al derecho y prueba electrónica. El sistema con el que trabaja su estudio lo armó él, con IA.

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

/** Texto del borrador para Telegram (sin formato: el post se ve tal cual va a salir). `sale`: cuandoSale(...). */
export function textoBorrador(p: { cuerpo: string; hashtags: string[]; pilar: Pilar; origen: Origen; sale: string }): string {
  const tags = p.hashtags.length ? `\n\n${p.hashtags.map((h) => `#${h}`).join(' ')}` : ''
  const pie = p.origen === 'sistema'
    ? 'Si preferís contar otra cosa, respondé a este mensaje con un audio o un texto y lo armo con eso.'
    : 'Para cambiar algo, respondé a este mensaje con un audio o un texto.'
  return `LinkedIn · ${PILAR[p.pilar].nombre}\n\n${p.cuerpo}${tags}\n\nSi lo aprobás, sale ${p.sale}. ${pie}`.slice(0, 4000)
}

export function botonesBorrador(id: string, origen: Origen): BotonTg[][] {
  return [
    [{ text: 'Publicar', callback_data: `li_ok:${id}` }, { text: 'Corregir', callback_data: `li_corr:${id}` }],
    [
      { text: origen === 'sistema' ? 'Otro tema' : 'Otra versión', callback_data: `li_otro:${id}` },
      { text: 'Descartar', callback_data: `li_no:${id}` },
    ],
  ]
}

export function botonesProgramado(id: string): BotonTg[][] {
  return [[{ text: 'Publicar ya', callback_data: `li_ya:${id}` }, { text: 'Cancelar', callback_data: `li_cancel:${id}` }]]
}

/** ¿El mensaje de Telegram pide un post de LinkedIn? '/linkedin …' o 'linkedin: …'. Devuelve el resto (o ''). */
export function pedidoLinkedin(texto: string | null | undefined): string | null {
  const m = (texto ?? '').trim().match(/^\/?linkedin(?:@\w+)?\b[\s:,.-]*/i)
  return m ? (texto ?? '').trim().slice(m[0].length).trim() : null
}

// ── Historias del sistema (para el tema «IA y derecho») ─────────────────────────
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
  { clave: 'linkedin', texto: 'Estos posts los armo con un sistema propio: a la mañana me llega un borrador por Telegram, lo corrijo con un audio si hace falta, y solo sale si lo apruebo.' },
]
