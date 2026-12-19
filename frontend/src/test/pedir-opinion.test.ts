import { describe, expect, it } from 'vitest'
import { mensajeOpinion, whatsappPedirOpinion, LINK_OPINION } from '@/lib/pedir-opinion'

describe('pedir opinión por WhatsApp', () => {
  it('saluda con el nombre de pila y lleva el link que cuenta el clic y abre la reseña de Google', () => {
    const m = mensajeOpinion('María Laura')
    expect(m.startsWith('Hola María,')).toBe(true)
    expect(m).toContain(LINK_OPINION)
    expect(LINK_OPINION).toContain('ir=google')
  })
  it('sin nombre no deja un espacio suelto', () => {
    expect(mensajeOpinion(null).startsWith('Hola,')).toBe(true)
  })
  it('arma el wa.me con el número argentino', () => {
    expect(whatsappPedirOpinion('381 5123456', 'Ana')).toMatch(/^https:\/\/wa\.me\/549381\d+\?text=/)
  })
})
