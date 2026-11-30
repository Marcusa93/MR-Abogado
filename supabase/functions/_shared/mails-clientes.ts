// ════════════════════════════════════════════════════════════════════════════
// TEXTOS DE LOS MAILS AUTOMÁTICOS A PERSONAS QUE CONSULTARON AL ESTUDIO
// ════════════════════════════════════════════════════════════════════════════
//
// Acá están, juntos, los textos que el sistema manda solo a consultantes.
// Para cambiar un texto alcanza con editar este archivo y volver a publicar la
// función que lo usa:
//   1. MAIL_SEGUIMIENTO_WEB → función seguimiento-web
//   2. MAIL_PEDIDO_RESENA   → función pedido-resena
//
// Reglas de estos textos: voseo, cálidos y cortos; sin asesoramiento jurídico
// ni promesas de resultado.
//
// {nombre} se reemplaza por el nombre de pila de la persona (si no hay nombre
// se usa el saludo sin nombre). Cada { boton, url } sale como botón en el mail
// y como "Texto: enlace" en la versión de texto plano.
//
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/web-clientes.test.ts.

export const REMITENTE = 'Estudio Marco Rossi <estudio@marcorossi.com.ar>'
export const RESPONDER_A = 'estudio@marcorossi.com.ar'

export const LINK_AGENDAR =
  'https://www.marcorossi.com.ar/agendar?utm_source=mr-system&utm_medium=email&utm_campaign=seguimiento'
export const LINK_WHATSAPP = 'https://wa.me/5493813007791'
/** Se reemplaza por el secret GOOGLE_RESENAS_URL. */
export const LINK_RESENAS = '{resenas}'

export type Bloque = string | { boton: string; url: string }

export interface PlantillaMail {
  asunto: string
  saludo: string
  saludoSinNombre: string
  cuerpo: Bloque[]
}

// ── 1. Seguimiento de mensajes del formulario web ───────────────────────────
// Se manda una sola vez, entre 24 y 72 h después del mensaje, si la consulta
// sigue pendiente y la persona no reservó turno.
export const MAIL_SEGUIMIENTO_WEB: PlantillaMail = {
  asunto: 'Recibimos tu mensaje',
  saludo: 'Hola, {nombre}:',
  saludoSinNombre: 'Hola:',
  cuerpo: [
    'Recibimos el mensaje que nos dejaste en nuestra web. Gracias por escribirnos.',
    'El próximo paso es una primera consulta de 20 minutos, sin costo, para conocer tu situación y ver juntos cómo seguir. Podés elegir el día y el horario que te queden mejor:',
    { boton: 'Reservar la consulta', url: LINK_AGENDAR },
    'Si preferís, también podés escribirnos por WhatsApp:',
    { boton: 'Escribir por WhatsApp', url: LINK_WHATSAPP },
    'Si ya lo resolviste, no hace falta que respondas.',
    'Saludos,\nEstudio Marco Rossi',
  ],
}

// ── 2. Pedido de reseña en Google ───────────────────────────────────────────
// Se manda una sola vez, entre 48 y 72 h después de la reunión, si la consulta
// avanzó (no quedó pendiente ni descartada). También con el botón "Pedir
// reseña" de la consulta (solo dirección).
export const MAIL_PEDIDO_RESENA: PlantillaMail = {
  asunto: 'Gracias por tu consulta',
  saludo: 'Hola, {nombre}:',
  saludoSinNombre: 'Hola:',
  cuerpo: [
    'Gracias por confiar en el estudio para tu consulta.',
    'Si tenés un minuto, nos ayudaría mucho que dejes una reseña en Google contando cómo te fue con nosotros. Tu opinión ayuda a que otras personas con un problema parecido encuentren dónde pedir ayuda.',
    { boton: 'Dejar una reseña', url: LINK_RESENAS },
    'Es totalmente opcional. Y si te quedó alguna duda, respondé este mail y te contestamos.',
    'Saludos,\nEstudio Marco Rossi',
  ],
}

// ════════════════════════════════════════════════════════════════════════════
// Armado (no hace falta tocarlo para cambiar los textos)
// ════════════════════════════════════════════════════════════════════════════

export interface MailArmado {
  asunto: string
  texto: string
  html: string
}

function escapar(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** "juan carlos" / "JUAN" → "Juan Carlos" / "Juan". Deja como está lo que ya viene con mayúsculas. */
export function nombrePropio(v: string | null | undefined): string {
  const s = (v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!s || /^sin nombre$/i.test(s)) return ''
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return s
  return s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_m, sep: string, l: string) => sep + l.toUpperCase())
}

export function armarMail(
  p: PlantillaMail,
  datos: { nombre?: string | null; resenas?: string },
): MailArmado {
  const nombre = nombrePropio(datos.nombre)
  const saludo = nombre ? p.saludo.replace('{nombre}', nombre) : p.saludoSinNombre
  const url = (u: string) => (u === LINK_RESENAS ? datos.resenas ?? '' : u)

  const bloques: Bloque[] = [saludo, ...p.cuerpo]
    .filter((b) => typeof b === 'string' || /^https:\/\//.test(url(b.url)))

  const texto = bloques
    .map((b) => (typeof b === 'string' ? b : `${b.boton}: ${url(b.url)}`))
    .join('\n\n')

  const P = 'margin:0 0 14px;font-size:15px;line-height:1.55;color:#1c2633'
  const BOTON =
    'display:inline-block;background:#0a1929;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:11px 18px;border-radius:8px'
  const cuerpoHtml = bloques
    .map((b) =>
      typeof b === 'string'
        ? `<p style="${P}">${escapar(b).replace(/\n/g, '<br>')}</p>`
        : `<p style="margin:4px 0 18px"><a href="${escapar(url(b.url))}" style="${BOTON}">${escapar(b.boton)}</a></p>`,
    )
    .join('\n')

  const html = `<!doctype html>
<html lang="es">
<body style="margin:0;padding:24px 12px;background:#f3f5f7;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px 24px">
${cuerpoHtml}
</div>
</body>
</html>`

  return { asunto: p.asunto, texto, html }
}
