// Teléfonos argentinos para llamar y para WhatsApp desde el celular.
// WhatsApp pide el celular como 549 + característica + número, sin el 0 ni el 15: «0381 15 412-3456» → 5493814123456.
// Sin característica se toma la de Tucumán (381).

const CARACTERISTICA_LOCAL = '381'

/** Número para wa.me (solo dígitos). Si no se puede interpretar, devuelve los dígitos con el 0 inicial cambiado por 54. */
export function numeroWhatsApp(telefono: string): string {
  const original = telefono.replace(/\D/g, '')
  let d = original
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('54')) {
    d = d.slice(2)
    if (d.startsWith('9')) d = d.slice(1)
  }
  if (d.startsWith('0')) d = d.slice(1)

  // Número local sin característica (con o sin 15).
  if ((d.length === 8 || d.length === 9) && d.startsWith('15')) d = d.slice(2)
  if (d.length === 6 || d.length === 7) d = CARACTERISTICA_LOCAL + d

  // Característica de 2 a 4 cifras + 15 + número: se saca el 15 (primero la de 3 cifras, la de Tucumán).
  if (d.length === 12) {
    for (const k of [3, 4, 2]) {
      if (d.slice(k, k + 2) === '15') { d = d.slice(0, k) + d.slice(k + 2); break }
    }
  }

  if (d.length === 10) return `549${d}`
  return original.startsWith('0') ? `54${original.slice(1)}` : original
}

/** Enlace para llamar (tel:), con el número tal como está cargado, sin espacios ni guiones. */
export function enlaceLlamar(telefono: string): string {
  return `tel:${telefono.replace(/[^\d+]/g, '')}`
}

export function enlaceWhatsApp(telefono: string, texto?: string): string {
  const base = `https://wa.me/${numeroWhatsApp(telefono)}`
  return texto ? `${base}?text=${encodeURIComponent(texto)}` : base
}
