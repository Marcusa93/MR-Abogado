import { enlaceWhatsApp } from '@/lib/utils/telefono'

// Pedido de opinión por WhatsApp a quien consultó (17/12/2026, Marco: «que sea intenso en que nos dejen su opinión»).
// Lleva a marcorossi.com.ar/opinar, que al terminar ofrece publicarla también en Google. Se pide a todos por igual,
// sin filtrar por cómo les fue: las reglas de Google prohíben pedirla solo a los conformes.

export const LINK_OPINAR_CONSULTA = 'https://www.marcorossi.com.ar/opinar?desde=consulta'

export function mensajeOpinion(nombre?: string | null): string {
  const pila = (nombre ?? '').trim().split(/\s+/)[0]
  return `Hola${pila ? ` ${pila}` : ''}, gracias por consultarnos. Te pedimos un favor que nos ayuda mucho: contanos cómo te fue con el estudio, `
    + `lleva un minuto. ${LINK_OPINAR_CONSULTA}\nEstudio Jurídico Marco Rossi`
}

export function whatsappPedirOpinion(telefono: string, nombre?: string | null): string {
  return enlaceWhatsApp(telefono, mensajeOpinion(nombre))
}
