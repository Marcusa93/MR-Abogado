// Guiones para que Marco grabe con el celular (desde 02/12/2026): lo que más confianza da en un estudio es ver al
// abogado. Los sábados reels-fabrica (action 'guiones_semana', cron contenido-guiones) arma GUIONES_POR_SEMANA guiones
// con el material de la semana y se los manda por el bot de contenidos. Marco graba y responde al mensaje con el
// video: telegram-contenido-webhook lo baja, lo sube a contenidos-media y llama a reels-fabrica 'iniciar' (corta los
// reels con subtítulos, tomas del banco y el cierre con el logo). Cada reel le llega con Programar / Descartar.
// La relación mensaje → guion queda en contenido_telegram.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/grabaciones.test.ts.

import { cabecera } from './aviso-core.ts'

/** Lo que hace falta de un guion (Guion de guion-reel-core, que no se importa: trae Deno y el build del frontend lo lee). */
export interface GuionParaGrabar {
  titulo: string
  duracion_estimada: string
  hooks: string[]
  escenas: { a_camara: string }[]
  cierre: string
  cta: string
}

export const GUIONES_POR_SEMANA = 2
/** Telegram deja bajar archivos de hasta 20 MB por la API de bots. */
export const MAX_MB_TELEGRAM = 20
/** Un guion usado de una fuente no se repite en este lapso. */
export const DIAS_SIN_REPETIR_FUENTE = 60

/** Texto del guion para leer en el teléfono antes de grabar (Telegram corta en 4096 caracteres). */
export function textoGuionParaGrabar(g: GuionParaGrabar, i?: number, total?: number, id?: string | null): string {
  // Formato único (aviso-core.ts): GUION · #A1B2 / título / estado.
  const cab = [cabecera({ tipo: 'guion', id }), `«${g.titulo}»`, `Para grabar${i && total ? ` · ${i}/${total}` : ''}${g.duracion_estimada ? ` · ${g.duracion_estimada}` : ''}`].join('\n')
  const gancho = g.hooks[0] ? `Arrancá con: ${g.hooks[0]}` : ''
  const escenas = g.escenas
    .filter((e) => e.a_camara)
    .map((e, k) => `${k + 1}. ${e.a_camara}`)
    .join('\n')
  const cierre = [g.cierre, g.cta].filter(Boolean).join(' ')
  const pie = 'Grabalo en vertical, de 30 a 60 segundos, y mandame el video respondiendo a este mensaje: lo corto en reels con subtítulos y te los mando para programar.'
  const cuerpo = [cab, gancho, escenas ? `Qué decir:\n${escenas}` : '', cierre ? `Cierre: ${cierre}` : '', pie]
    .filter(Boolean).join('\n\n')
  return cuerpo.length <= 4000 ? cuerpo : `${cuerpo.slice(0, 3999 - pie.length - 3)}…\n\n${pie}`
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
