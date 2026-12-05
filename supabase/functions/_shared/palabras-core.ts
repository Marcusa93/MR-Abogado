// Palabras clave de Instagram (desde 02/12/2026): qué se manda por privado cuando alguien comenta una palabra.
// Se manejan en Contenidos › Palabras clave (tabla palabras_clave): una guía, una nota de la web, un link o un texto
// propio. ManyChat tiene una sola automatización que le pasa a instagram-webhook lo que comentó la persona; acá se
// decide la respuesta. Sin palabra activa no se manda nada (respuesta con mensaje y link vacíos).
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/palabras-core.test.ts.

import { claveEnTexto, linkGuia, normalizarClave } from './guias-core.ts'

export type TipoPalabra = 'guia' | 'nota' | 'link' | 'texto'

export interface PalabraActiva {
  id: string
  clave: string
  tipo: TipoPalabra
  titulo: string | null
  mensaje: string | null
  url: string | null
  guia: { slug: string; titulo: string } | null
  nota: { slug: string; titulo: string } | null
}

export interface RespuestaPalabra {
  encontrada: boolean
  clave: string | null
  titulo: string | null
  link: string
  mensaje: string
}

const SITIO = 'https://www.marcorossi.com.ar'
const CONSULTA = 'Si querés ver tu caso, la primera consulta es virtual y sin cargo: te llevás un diagnóstico.'

export const SIN_RESPUESTA: RespuestaPalabra = { encontrada: false, clave: null, titulo: null, link: '', mensaje: '' }

/** La palabra que corresponde: la que manda ManyChat (si está activa) o la que aparece suelta en el comentario. */
export function elegirPalabra(activas: PalabraActiva[], clave?: unknown, texto?: unknown): PalabraActiva | null {
  const fija = normalizarClave(clave)
  const porClave = fija ? activas.find((p) => p.clave === fija) : undefined
  if (porClave) return porClave
  const enTexto = claveEnTexto(String(texto ?? ''), activas.map((p) => p.clave))
  return enTexto ? activas.find((p) => p.clave === enTexto) ?? null : null
}

function conUtm(url: string, clave: string): string {
  if (!url.startsWith(SITIO)) return url
  const u = new URL(url)
  u.searchParams.set('utm_source', 'instagram')
  u.searchParams.set('utm_medium', 'dm')
  u.searchParams.set('utm_campaign', `palabra-${clave.toLowerCase()}`)
  return u.toString()
}

export function linkPalabra(p: PalabraActiva): string {
  if (p.tipo === 'guia' && p.guia) return linkGuia(p.guia.slug)
  if (p.tipo === 'nota' && p.nota) return conUtm(`${SITIO}/notas/${p.nota.slug}`, p.clave)
  if (p.tipo === 'link' && p.url) return conUtm(p.url, p.clave)
  // Texto propio: el botón de ManyChat necesita un link siempre; va la web del estudio.
  if (p.tipo === 'texto') return conUtm(`${SITIO}/`, p.clave)
  return ''
}

function saludo(nombre?: string | null): string {
  return nombre && /^[\p{L} '-]{2,30}$/u.test(nombre.trim()) ? `¡Hola, ${nombre.trim().split(' ')[0]}!` : '¡Hola!'
}

/** El mensaje privado para esa palabra. Con texto propio, va ese texto (y el link abajo si hay). */
export function respuestaPalabra(p: PalabraActiva | null, nombre?: string | null): RespuestaPalabra {
  if (!p) return SIN_RESPUESTA
  const link = linkPalabra(p)
  const titulo = p.titulo || p.guia?.titulo || p.nota?.titulo || null
  if (!link) return SIN_RESPUESTA
  let cuerpo: string
  if (p.mensaje?.trim()) {
    cuerpo = `${saludo(nombre)} ${p.mensaje.trim()}${p.tipo !== 'texto' && !p.mensaje.includes(link) ? `\n${link}` : ''}`
  } else if (p.tipo === 'guia') {
    cuerpo = `${saludo(nombre)} Acá tenés la guía «${titulo}»:\n${link}\n\nAdentro está el PDF para descargar. ${CONSULTA}`
  } else if (p.tipo === 'nota') {
    cuerpo = `${saludo(nombre)} Acá tenés la nota «${titulo}»:\n${link}\n\n${CONSULTA}`
  } else {
    cuerpo = `${saludo(nombre)} Acá tenés ${titulo ? `«${titulo}»` : 'lo que pediste'}:\n${link}\n\n${CONSULTA}`
  }
  return { encontrada: true, clave: p.clave, titulo, link, mensaje: cuerpo.slice(0, 1000) }
}
