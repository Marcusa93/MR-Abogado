import { enlaceWhatsApp } from '@/lib/utils/telefono'

/**
 * Enlace oficial de Google que abre «Escribir una reseña» de la ficha del estudio (17/12/2026: el pedido va directo a
 * Google, en un solo paso; Google no deja publicar ni precargar reseñas desde otro sitio). Mismo enlace que la web.
 */
export const LINK_RESENA_GOOGLE = 'https://search.google.com/local/writereview?placeid=ChIJ2dvAAEBdIpQRqHjr6ixiOTY'

/**
 * Lo que va en el WhatsApp (19/12/2026): pasa por la web para contar el clic sin cookies (resumen semanal del vigía) y
 * abre «Escribir una reseña» de Google en el acto (marcorossi.com.ar/opinar con ?ir=google). Sigue siendo un solo paso.
 */
export const LINK_OPINION = 'https://marcorossi.com.ar/opinar?desde=consulta&ir=google'

export function mensajeOpinion(nombre?: string | null): string {
  const pila = (nombre ?? '').trim().split(/\s+/)[0]
  return `Hola${pila ? ` ${pila}` : ''}, gracias por consultarnos. Te pedimos un favor que nos ayuda mucho: contanos en Google cómo te fue con el estudio, `
    + `lleva un minuto. Si no sabés qué poner, alcanza con contar cómo te atendimos o qué fue lo que más te sirvió. `
    + `${LINK_OPINION}\nEstudio Jurídico Marco Rossi`
}

export function whatsappPedirOpinion(telefono: string, nombre?: string | null): string {
  return enlaceWhatsApp(telefono, mensajeOpinion(nombre))
}
