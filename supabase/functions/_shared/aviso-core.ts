// Formato único de los avisos de Contenidos (05/12/2026, pedido de Marco: «quiero que sea uniforme la manera en que
// todo se manda en Telegram o se notifica push o se identifica»).
//
//   PIEZA LISTA · Historia · #A1B2          ← tipo · formato · código corto (el mismo que muestra la tarjeta en la app)
//   «Primero, escuchamos tu caso completo»   ← título
//   Sale sola: dom 6/12 10:00                 ← estado, en una línea
//   (líneas de detalle, si hacen falta)
//   Costo: US$ 0,32                           ← si la pieza ya tiene costo registrado
//
// Botones, siempre en este orden: la acción principal, mover, sacar (No publicar / Descartar) y «Ver en Contenidos».
// Al tocar un botón, la respuesta es una sola línea: «Hecho · #A1B2 · Movida al lun 7/12 10:00».
// Sin emojis. Push (la app en el celular) solo para lo que espera el OK de Marco y para los errores.
//
// Sin APIs de Deno: lo testea vitest (frontend/src/test/aviso-core.test.ts). Lo que necesita la base está en avisos.ts.

export const TIPOS_AVISO = {
  propuesta: 'PROPUESTA',
  pieza: 'PIEZA LISTA',
  publicada: 'PUBLICADA',
  linkedin: 'LINKEDIN',
  guia: 'GUÍA',
  nota: 'NOTA WEB',
  guion: 'GUION',
  storyboard: 'STORYBOARD',
  anuncio: 'ANUNCIO',
  aviso: 'AVISO',
  informe: 'INFORME',
  error: 'ERROR',
} as const
export type TipoAviso = keyof typeof TIPOS_AVISO

const FORMATOS: Record<string, string> = {
  historia: 'Historia', reel: 'Reel', publicacion: 'Publicación', carrusel: 'Carrusel', escenas: 'Video',
  video: 'Video', serie3d: 'Capítulo 3D', escenario: 'Video 3D', post: 'Post', tiktok: 'TikTok',
}

/** Código corto de una pieza (#A1B2): las primeras cuatro letras de su id, en mayúscula. */
export function codigo(id?: string | null): string {
  const limpio = String(id ?? '').replace(/[^0-9a-zA-Z]/g, '')
  return limpio.length >= 4 ? `#${limpio.slice(0, 4).toUpperCase()}` : ''
}

export function usdAviso(n: number): string {
  const [ent, dec] = (Math.round(n * 100) / 100).toFixed(2).split('.')
  return `US$ ${ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`
}

/** Saca emojis y símbolos decorativos (los avisos van sin emojis). */
export function sinEmojis(t: string): string {
  return t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '').replace(/[ \t]{2,}/g, ' ')
    .replace(/^ +| +$/gm, '')
}

export interface Aviso {
  tipo: TipoAviso
  /** historia | reel | publicacion | carrusel | escenas | serie3d | post… (o un texto ya legible) */
  formato?: string | null
  id?: string | null
  titulo?: string | null
  /** El estado en una línea: «Espera tu OK», «Sale sola: dom 6/12 10:00», «Para programar»… */
  estado?: string | null
  lineas?: (string | null | undefined | false)[]
  costo?: number | null
}

export function formatoLegible(f?: string | null): string {
  if (!f) return ''
  return FORMATOS[f] ?? (f[0].toUpperCase() + f.slice(1))
}

export function cabecera(a: Pick<Aviso, 'tipo' | 'formato' | 'id'>): string {
  return [TIPOS_AVISO[a.tipo], formatoLegible(a.formato), codigo(a.id)].filter(Boolean).join(' · ')
}

/** El texto del aviso con el formato único. */
export function textoAviso(a: Aviso): string {
  const out = [cabecera(a)]
  if (a.titulo) out.push(`«${a.titulo.trim()}»`)
  if (a.estado) out.push(a.estado.trim())
  for (const l of a.lineas ?? []) if (l && String(l).trim()) out.push(String(l).trim())
  if (a.costo && a.costo > 0) out.push(`Costo: ${usdAviso(a.costo)}`)
  return sinEmojis(out.join('\n'))
}

/** La respuesta a un botón: una sola línea. */
export function textoHecho(id: string | null | undefined, texto: string): string {
  return sinEmojis(['Hecho', codigo(id), texto.trim()].filter(Boolean).join(' · '))
}

/** La respuesta a un botón que no se pudo hacer. */
export function textoNoSePudo(id: string | null | undefined, texto: string): string {
  return sinEmojis(['No se pudo', codigo(id), texto.trim()].filter(Boolean).join(' · '))
}

/** Link a la pieza en la app (Contenidos › Para revisar la abre resaltada). */
export function urlPieza(app: string, id?: string | null): string {
  return `${app.replace(/\/$/, '')}/contenidos?tab=revisar${id ? `&pieza=${encodeURIComponent(id)}` : ''}`
}

export interface BotonTg { text: string; callback_data?: string; url?: string }

export function botonVer(app: string, id?: string | null): BotonTg {
  return { text: 'Ver en Contenidos', url: urlPieza(app, id) }
}

/** Push: el título es la cabecera del aviso y el cuerpo, el título y el estado. */
export function pushDeAviso(a: Aviso, app: string): { title: string; body: string; url: string; tag: string } {
  return {
    title: cabecera(a),
    body: sinEmojis([a.titulo ? `«${a.titulo.trim()}»` : '', a.estado ?? ''].filter(Boolean).join(' · ')).slice(0, 180),
    url: urlPieza(app, a.id).replace(app.replace(/\/$/, ''), '') || '/contenidos',
    tag: `contenidos-${a.id ?? a.tipo}`,
  }
}

/** ¿Este aviso merece push? Solo lo que espera el OK de Marco y los errores. */
export function llevaPush(tipo: TipoAviso, esperaOk: boolean): boolean {
  return tipo === 'error' || esperaOk
}
