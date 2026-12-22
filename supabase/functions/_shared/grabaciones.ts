// Guiones para que Marco grabe con el celular (desde 02/12/2026; por tomas desde 06/12/2026, ver hojaDeRodaje): lo que más confianza da en un estudio es ver al
// abogado. Los sábados reels-fabrica (action 'guiones_semana', cron contenido-guiones) arma GUIONES_POR_SEMANA guiones
// con el material de la semana y se los manda por el bot de contenidos. Marco graba y responde al mensaje con el
// video: telegram-contenido-webhook lo baja, lo sube a contenidos-media y llama a reels-fabrica 'iniciar' (corta los
// reels con subtítulos, tomas del banco y el cierre con el logo). Cada reel le llega con Programar / Descartar.
// La relación mensaje → guion queda en contenido_telegram.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/grabaciones.test.ts.

import { cabecera } from './aviso-core.ts'
import { comoSelfie } from './selfie-core.ts'

/** Lo que hace falta de un guion (Guion de guion-reel-core, que no se importa: trae Deno y el build del frontend lo lee). */
export interface GuionParaGrabar {
  titulo: string
  duracion_estimada: string
  hooks: string[]
  escenas: { a_camara: string; visual?: string }[]
  cierre: string
  cta: string
  /** 'selfie' (22/12/2026, selfie-core.ts): una sola toma hablada con sus palabras. Sin modo, la hoja por tomas de antes. */
  modo?: string
  lugar?: string
}

/** Tarjetas selfie por semana: para elegir las que salgan y grabarlas todas juntas. */
export const GUIONES_POR_SEMANA = 5
/** Telegram deja bajar archivos de hasta 20 MB por la API de bots. */
export const MAX_MB_TELEGRAM = 20
/** Un guion usado de una fuente no se repite en este lapso. */
export const DIAS_SIN_REPETIR_FUENTE = 60

// ── Hoja de rodaje (06/12/2026, pedido de Marco: «que diga el tiempo y me indique, así al que me grabe le doy todo») ──
// Cada guion llega partido en tomas cortas, numeradas, con lo que dice, el plano y los segundos. Se mandan en orden
// respondiendo al guion y la fábrica las une (sin los silencios del principio y el final de cada una) con la edición
// Impacto: la toma 1 lleva la palabra grande detrás, las de apoyo van encima de la voz. Guía: docs/contenidos/guia-grabacion.md

export type TipoToma = 'gancho' | 'explicacion' | 'cierre' | 'apoyo'
export interface TomaHoja {
  n: number
  tipo: TipoToma
  /** Lo que dice (vacío en las de apoyo). */
  dice: string
  segundos: number
  /** Cómo se graba: plano, movimiento, dónde mirar. */
  como: string
}

/** Un guion no lleva más tomas de explicación que estas (lo que sobra se suma a la última). */
export const MAX_TOMAS_EXPLICACION = 4
export const MAX_TOMAS_APOYO = 3
/** Una toma que pasa de esto, respondiendo a un guion sin tomas, es un video entero: se corta como siempre. */
export const SEGUNDOS_VIDEO_ENTERO = 40

const PALABRAS_POR_SEGUNDO = 2.5
export function segundosDe(texto: string): number {
  const palabras = texto.trim().split(/\s+/).filter(Boolean).length
  return Math.max(3, Math.ceil(palabras / PALABRAS_POR_SEGUNDO) + 1)
}

const APOYO_POR_DEFECTO = [
  'Firmando un papel en el escritorio: las manos y la cara de perfil.',
  'Sentado, leyendo un expediente o un documento.',
  'Caminando de perfil por el estudio, sin mirar a la cámara.',
]

/** Las tomas del guion, en el orden en que se mandan: gancho, explicación, cierre y, al final, las de apoyo. */
export function hojaDeRodaje(g: { hooks?: string[]; escenas?: { a_camara?: string; visual?: string }[]; cierre?: string; cta?: string; modo?: string; lugar?: string }): TomaHoja[] {
  if (g.modo === 'selfie') {
    const dice = [g.hooks?.[0], ...(g.escenas ?? []).map((e) => e.a_camara), g.cierre].map((x) => (x ?? '').trim()).filter(Boolean).join(' ')
    return dice ? [{ n: 1, tipo: 'explicacion', dice, segundos: segundosDe(dice), como: comoSelfie(g.lugar) }] : []
  }
  const tomas: TomaHoja[] = []
  const gancho = (g.hooks?.[0] ?? '').trim()
  if (gancho) {
    tomas.push({
      n: 0, tipo: 'gancho', dice: gancho, segundos: segundosDe(gancho),
      como: 'Plano medio (de la cintura para arriba), de frente. Caminá dos pasos hacia la cámara mientras lo decís. Arriba de la cabeza, un tercio del cuadro libre: ahí va la palabra grande detrás tuyo.',
    })
  }
  const frases = (g.escenas ?? []).map((e) => (e.a_camara ?? '').trim()).filter(Boolean)
  const grupos: string[] = []
  for (const f of frases) {
    if (grupos.length < MAX_TOMAS_EXPLICACION) grupos.push(f)
    else grupos[grupos.length - 1] = `${grupos[grupos.length - 1]} ${f}`
  }
  for (const f of grupos) {
    tomas.push({
      n: 0, tipo: 'explicacion', dice: f, segundos: segundosDe(f),
      como: 'Plano medio, de frente y quieto, mirando a la lente. Una sola idea; si te equivocás, grabala de nuevo entera.',
    })
  }
  const cierre = [g.cierre, g.cta].map((x) => (x ?? '').trim()).filter(Boolean).join(' ')
  if (cierre) {
    tomas.push({
      n: 0, tipo: 'cierre', dice: cierre, segundos: segundosDe(cierre),
      como: 'Más cerca (pecho y cara), mirando a la lente. Al terminar, quedate dos segundos quieto.',
    })
  }
  // Las de apoyo son siempre acciones que se filman sin hablar: el `visual` del guion son notas de edición
  // («cuenta con los dedos mientras habla», «texto en pantalla») y no sirven como indicación para quien graba.
  for (const a of APOYO_POR_DEFECTO.slice(0, MAX_TOMAS_APOYO)) {
    const txt = a.replace(/\.?$/, '.')
    tomas.push({ n: 0, tipo: 'apoyo', dice: '', segundos: 4, como: `${txt.charAt(0).toUpperCase()}${txt.slice(1)} Sin hablar, cámara quieta.` })
  }
  return tomas.map((t, i) => ({ ...t, n: i + 1 }))
}

const NOMBRE_TOMA: Record<TipoToma, string> = { gancho: 'Gancho', explicacion: 'Explicación', cierre: 'Cierre', apoyo: 'Apoyo' }
export const nombreToma = (t: TomaHoja) => `TOMA ${t.n} · ${NOMBRE_TOMA[t.tipo]} · ${t.segundos} s${t.tipo === 'apoyo' ? ' · sin hablar' : ''}`

export const PARA_QUIEN_GRABA = 'PARA QUIEN GRABA\nCelular vertical, 1080p a 30 cuadros, lente 1x (sin gran angular ni modo Cine). En trípode, a 1,5 o 2 m y a la altura de los ojos. Luz de frente (una ventana adelante, nunca atrás), micrófono corbatero y 3 m de fondo detrás. Cada toma por separado: grabá, cortá y pasá a la siguiente.'
export const COMO_MANDARLO = 'CÓMO MANDARLO\nRespondé a este mensaje con cada toma, una por mensaje y en orden. Mejor como archivo (sin comprimir), hasta 20 MB cada una. Si repetís una, escribí su número en el texto del video. Las de apoyo son opcionales. También sirve un solo video con todo seguido: lo corto como siempre.'

/** Segundos del reel: lo que se habla (las de apoyo van encima de la voz). */
export const segundosHoja = (tomas: TomaHoja[]) => tomas.filter((t) => t.tipo !== 'apoyo').reduce((a, t) => a + t.segundos, 0)

/** Texto del guion para leer en el teléfono antes de grabar: la hoja de rodaje (Telegram corta en 4096 caracteres). */
export function textoGuionParaGrabar(g: GuionParaGrabar, i?: number, total?: number, id?: string | null): string {
  if (g.modo === 'selfie') return textoTarjetaSelfie(g, i, total, id)
  const tomas = hojaDeRodaje(g)
  const habla = tomas.filter((t) => t.tipo !== 'apoyo').length
  const apoyo = tomas.length - habla
  const estado = `Para grabar${i && total ? ` · ${i}/${total}` : ''} · unos ${segundosHoja(tomas)} s · ${habla} tomas + ${apoyo} de apoyo`
  const cab = [cabecera({ tipo: 'guion', id }), `«${g.titulo}»`, estado].join('\n')
  const bloques = tomas.map((t) => [nombreToma(t), t.como, t.dice ? `Dice: «${t.dice}»` : ''].filter(Boolean).join('\n'))
  const armar = (b: string[]) => [cab, PARA_QUIEN_GRABA, ...b, COMO_MANDARLO].join('\n\n')
  let cuerpo = armar(bloques)
  // Si no entra, se acortan las indicaciones de cómo grabar (lo que dice no se toca).
  if (cuerpo.length > 4000) cuerpo = armar(tomas.map((t) => [nombreToma(t), t.dice ? `Dice: «${t.dice}»` : t.como].join('\n')))
  return cuerpo.length <= 4000 ? cuerpo : `${cuerpo.slice(0, 3996 - COMO_MANDARLO.length)}…\n\n${COMO_MANDARLO}`
}

/** Tarjeta selfie: entra en la pantalla del teléfono sin deslizar. */
function textoTarjetaSelfie(g: GuionParaGrabar, i?: number, total?: number, id?: string | null): string {
  const ideas = g.escenas.map((e) => e.a_camara.trim()).filter(Boolean)
  return [
    [cabecera({ tipo: 'guion', id }), `«${g.titulo}»`, `Para grabar${i && total ? ` · ${i}/${total}` : ''} · una sola toma, menos de un minuto`].join('\n'),
    comoSelfie(g.lugar),
    `EMPEZÁ CON ${g.hooks.length > 1 ? 'UNA DE ESTAS' : 'ESTO'}\n${g.hooks.map((h) => `· ${h.trim()}`).join('\n')}`,
    `CONTALO CON TUS PALABRAS\n${ideas.map((x) => `· ${x}`).join('\n')}`,
    g.cierre.trim() ? `TERMINÁ CON\n${g.cierre.trim()}` : '',
    'Si te trabás, seguí: los silencios se cortan solos. Respondé a este mensaje con el video, mandado como video (no como archivo).',
  ].filter(Boolean).join('\n\n').slice(0, 4000)
}

/** El número de toma escrito en el texto del video («2», «toma 2»), o null. */
export function numeroDeToma(texto: string | null | undefined): number | null {
  const m = /^\s*(?:toma\s*)?(\d{1,2})\b/i.exec(texto ?? '')
  return m ? Number(m[1]) : null
}

/** La toma que es este video: la del número escrito o la primera que falta. Null si ya están todas. */
export function tomaQueSigue(tomas: TomaHoja[], recibidas: number[], escrita: number | null): TomaHoja | null {
  if (escrita != null) return tomas.find((t) => t.n === escrita) ?? null
  return tomas.find((t) => !recibidas.includes(t.n)) ?? null
}

/** Faltan las que hablan (las de apoyo son opcionales). */
export const faltanHablar = (tomas: TomaHoja[], recibidas: number[]) =>
  tomas.filter((t) => t.tipo !== 'apoyo' && !recibidas.includes(t.n)).map((t) => t.n)

/** Respuesta a cada toma recibida. */
export function textoTomaRecibida(toma: TomaHoja, tomas: TomaHoja[], recibidas: number[]): string {
  if (tomas.length === 1) return 'Recibí el video: armo el reel y te lo mando para programar.'
  const faltan = tomas.filter((t) => !recibidas.includes(t.n))
  const habla = faltanHablar(tomas, recibidas)
  const linea = `Recibí la toma ${toma.n} (${NOMBRE_TOMA[toma.tipo].toLowerCase()}) · ${recibidas.length}/${tomas.length}.`
  if (!faltan.length) return `${linea} Están todas: armo el reel y te lo mando para programar.`
  if (!habla.length) return `${linea} Ya están las que hablan. Faltan las de apoyo ${faltan.map((t) => t.n).join(', ')} (opcionales): mandalas o tocá «Armar el reel».`
  return `${linea} Faltan: ${habla.join(', ')}${faltan.length > habla.length ? ` y las de apoyo ${faltan.filter((t) => t.tipo === 'apoyo').map((t) => t.n).join(', ')}` : ''}.`
}

/** Contexto para la IA que corta el video: lo que se quiso decir (ayuda a elegir los momentos y el título). */
export function contextoDeGuion(g: { titulo?: string; hooks?: string[]; escenas?: { a_camara?: string }[] } | null, caption = ''): string {
  const partes = [
    g?.titulo ? `Guion grabado: «${g.titulo}».` : '',
    g?.hooks?.[0] ? `Gancho: ${g.hooks[0]}` : '',
    g?.escenas?.length ? `Lo que dice: ${g.escenas.map((e) => e.a_camara ?? '').filter(Boolean).join(' ')}` : '',
    caption.trim() ? `Indicación de Marco: ${caption.trim()}` : '',
  ].filter(Boolean)
  return partes.join('\n').slice(0, 1500)
}

/** Aviso cuando el video no se puede bajar por Telegram. */
export function textoVideoGrande(mb: number): string {
  return `El video pesa ${Math.round(mb)} MB y Telegram deja bajar hasta ${MAX_MB_TELEGRAM} MB. Mandalo como video (no como archivo), así Telegram lo comprime, o subilo en Contenidos › Crear › «Desde algo que grabé».`
}

/** El mime de un video de Telegram (video, video_note o document con mime de video). */
export function esVideoTelegram(m: { video?: unknown; video_note?: unknown; document?: { mime_type?: string } }): boolean {
  return !!(m.video || m.video_note || (m.document?.mime_type ?? '').startsWith('video/'))
}
