// Lógica pura de las edge functions de consultas web (ingesta-web,
// seguimiento-web, pedido-resena, estadisticas-web). Los módulos de
// supabase/functions/_shared que se importan acá no usan APIs de Deno.
import { describe, expect, it } from 'vitest'
import { describirOrigen, leerAtribucion, origenDeAtribucion } from '../../../supabase/functions/_shared/web-atribucion.ts'
import { secretoIgual } from '../../../supabase/functions/_shared/secreto.ts'
import {
  armarMail, LINK_AGENDAR, LINK_WHATSAPP, MAIL_PEDIDO_RESENA, MAIL_SEGUIMIENTO_WEB, nombrePropio,
} from '../../../supabase/functions/_shared/mails-clientes.ts'
import {
  emailValido, enHorarioDeEnvio, motivoSinResena, motivoSinSeguimiento, ventana,
} from '../../../supabase/functions/_shared/seguimiento-clientes.ts'

describe('leerAtribucion', () => {
  it('toma solo las claves conocidas y recorta a 120 caracteres', () => {
    const a = leerAtribucion({
      fuente: '  Google ', entrada: '/areas/laboral-y-art', boton: 'x'.repeat(300),
      utm_campaign: 'invierno', desconocida: 'no', email: 'persona@mail.com',
    })
    expect(a).toEqual({ fuente: 'Google', entrada: '/areas/laboral-y-art', boton: 'x'.repeat(120), utm_campaign: 'invierno' })
  })

  it('del referrer guarda solo el host y de la entrada saca query y hash', () => {
    const a = leerAtribucion({ referrer: 'https://www.Google.com/search?q=abogado', entrada: '/contacto?email=a@b.com#form' })
    expect(a).toEqual({ referrer: 'www.google.com', entrada: '/contacto' })
    expect(leerAtribucion({ entrada: 'https://www.marcorossi.com.ar/areas/penal?x=1' })).toEqual({ entrada: '/areas/penal' })
  })

  it('descarta lo que no es un objeto, los tipos raros y los referrers inválidos', () => {
    expect(leerAtribucion(null)).toBeNull()
    expect(leerAtribucion('Google')).toBeNull()
    expect(leerAtribucion(['Google'])).toBeNull()
    expect(leerAtribucion({ fuente: 3, referrer: 'no es <un> host', entrada: '' })).toBeNull()
    expect(leerAtribucion({ fuente: 'Goo\u0000gle\n' })).toEqual({ fuente: 'Goo gle' })
  })
})

describe('describirOrigen', () => {
  it('arma la línea de la nota', () => {
    expect(describirOrigen({ fuente: 'Google', entrada: '/areas/laboral-y-art' })).toBe('Llegó desde Google por /areas/laboral-y-art')
    expect(describirOrigen({ fuente: 'directo', entrada: '/' })).toBe('Llegó directo por /')
    expect(describirOrigen({ referrer: 'l.instagram.com' })).toBe('Llegó desde l.instagram.com')
    expect(describirOrigen({ entrada: '/agendar', boton: 'WhatsApp' })).toBe('Llegó por /agendar (botón: WhatsApp)')
    expect(describirOrigen({ fuente: 'Instagram', utm_campaign: 'art' })).toBe('Llegó desde Instagram (campaña: art)')
    expect(describirOrigen(null)).toBe('')
  })
})

describe('origenDeAtribucion', () => {
  it('traduce la fuente del sitio a «cómo nos conoció»', () => {
    expect(origenDeAtribucion({ fuente: 'Instagram', utm_medium: 'dm' })).toBe('instagram')
    expect(origenDeAtribucion({ fuente: 'Google' })).toBe('google')
    expect(origenDeAtribucion({ fuente: 'Bing' })).toBe('google')
    expect(origenDeAtribucion({ fuente: 'ChatGPT' })).toBe('ia')
    expect(origenDeAtribucion({ fuente: 'directo' })).toBe('sitio')
    expect(origenDeAtribucion({ utm_source: 'tiktok' })).toBe('tiktok')
  })
  it('no inventa: el mail del estudio o nada dan null', () => {
    expect(origenDeAtribucion({ fuente: 'Mail del estudio' })).toBeNull()
    expect(origenDeAtribucion(null)).toBeNull()
  })
})

describe('secretoIgual', () => {
  it('compara exacto y rechaza vacíos', () => {
    expect(secretoIgual('abc123', 'abc123')).toBe(true)
    expect(secretoIgual('abc124', 'abc123')).toBe(false)
    expect(secretoIgual('abc', 'abc123')).toBe(false)
    expect(secretoIgual(null, 'abc')).toBe(false)
    expect(secretoIgual('', '')).toBe(false)
  })
})

describe('mails a consultantes', () => {
  it('seguimiento: saludo con nombre, links de agenda y WhatsApp, HTML escapado', () => {
    const m = armarMail(MAIL_SEGUIMIENTO_WEB, { nombre: 'juan <b>' })
    expect(m.asunto).toBe('Recibimos tu mensaje')
    expect(m.texto.startsWith('Hola, Juan <b>:')).toBe(true)
    expect(m.texto).toContain(`Reservar la consulta: ${LINK_AGENDAR}`)
    expect(m.texto).toContain(`Escribir por WhatsApp: ${LINK_WHATSAPP}`)
    expect(m.html).toContain('Juan &lt;b&gt;')
    expect(m.html).not.toContain('<b>')
    expect(m.html).toContain('utm_campaign=seguimiento')
  })

  it('reseña: usa el enlace configurado y sin nombre saluda genérico', () => {
    const m = armarMail(MAIL_PEDIDO_RESENA, { nombre: 'Sin nombre', resenas: 'https://g.page/r/abc/review' })
    expect(m.texto.startsWith('Hola:')).toBe(true)
    expect(m.texto).toContain('Dejar una reseña: https://g.page/r/abc/review')
    expect(m.html).toContain('href="https://g.page/r/abc/review"')
  })

  it('reseña sin enlace válido: no sale el botón', () => {
    const m = armarMail(MAIL_PEDIDO_RESENA, { nombre: 'Ana', resenas: 'javascript:alert(1)' })
    expect(m.texto).not.toContain('Dejar una reseña')
    expect(m.html).not.toContain('javascript:')
  })

  it('nombrePropio respeta lo que ya viene con mayúsculas', () => {
    expect(nombrePropio('MARÍA JOSÉ')).toBe('María José')
    expect(nombrePropio('McDonald')).toBe('McDonald')
    expect(nombrePropio('  ')).toBe('')
  })
})

describe('reglas de envío', () => {
  const ahora = new Date('2026-11-29T15:00:00Z') // 12:00 en Argentina

  it('ventana y horario', () => {
    expect(ventana(ahora, 24, 72)).toEqual({ desde: '2026-11-26T15:00:00.000Z', hasta: '2026-11-28T15:00:00.000Z' })
    expect(enHorarioDeEnvio(ahora)).toBe(true)
    expect(enHorarioDeEnvio(new Date('2026-11-29T06:00:00Z'))).toBe(false) // 03:00 AR
    expect(enHorarioDeEnvio(new Date('2026-11-30T00:30:00Z'))).toBe(false) // 21:30 AR
  })

  it('emailValido', () => {
    expect(emailValido(' Ana@Mail.com ')).toBe('ana@mail.com')
    expect(emailValido('ana@mail')).toBe('')
    expect(emailValido(null)).toBe('')
  })

  it('seguimiento: no se manda si el estudio ya la contactó o hay otra consulta viva', () => {
    expect(motivoSinSeguimiento([], [], ahora)).toBeNull()
    expect(motivoSinSeguimiento([], ['nota'], ahora)).toBeNull()
    expect(motivoSinSeguimiento([], ['llamada'], ahora)).toBe('el estudio ya la contactó')
    expect(motivoSinSeguimiento([{ id: 'x', estado: 'en_proceso', fecha_turno: null }], [], ahora)).toBe('tiene otra consulta abierta')
    expect(motivoSinSeguimiento([{ id: 'x', estado: 'convertida', fecha_turno: null }], [], ahora)).toBe('ya es cliente')
    expect(motivoSinSeguimiento([{ id: 'x', estado: 'resuelta', fecha_turno: '2026-11-20T15:00:00Z' }], [], ahora)).toBe('tiene un turno')
    expect(motivoSinSeguimiento([{ id: 'x', estado: 'resuelta', fecha_turno: '2025-01-10T15:00:00Z' }], [], ahora)).toBeNull()
    expect(motivoSinSeguimiento([{ id: 'x', estado: 'descartada', fecha_turno: null }], [], ahora)).toBeNull()
  })

  it('reseña: una sola vez por persona', () => {
    expect(motivoSinResena([])).toBeNull()
    expect(motivoSinResena([{ id: 'x', estado: 'resuelta', fecha_turno: null, resena_pedida_at: null }])).toBeNull()
    expect(motivoSinResena([{ id: 'x', estado: 'resuelta', fecha_turno: null, resena_pedida_at: '2026-10-01T00:00:00Z' }]))
      .toBe('ya se le pidió por otra consulta')
  })
})
