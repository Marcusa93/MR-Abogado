import { describe, it, expect } from 'vitest'
import { numeroWhatsApp, enlaceLlamar } from '../telefono'

describe('numeroWhatsApp', () => {
  it('celular de Tucumán con 0 y 15', () => {
    expect(numeroWhatsApp('0381 15 412-3456')).toBe('5493814123456')
    expect(numeroWhatsApp('(0381) 154123456')).toBe('5493814123456')
  })
  it('ya en formato internacional', () => {
    expect(numeroWhatsApp('+54 9 381 412-3456')).toBe('5493814123456')
    expect(numeroWhatsApp('5493814123456')).toBe('5493814123456')
    expect(numeroWhatsApp('+54 381 4123456')).toBe('5493814123456')
  })
  it('sin característica', () => {
    expect(numeroWhatsApp('15 412-3456')).toBe('5493814123456')
    expect(numeroWhatsApp('4123456')).toBe('5493814123456')
  })
  it('otras características', () => {
    expect(numeroWhatsApp('011 15 2345-6789')).toBe('5491123456789')
    expect(numeroWhatsApp('3865 15 412345')).toBe('5493865412345')
    expect(numeroWhatsApp('3814123456')).toBe('5493814123456')
  })
  it('lo que no se entiende queda como estaba', () => {
    expect(numeroWhatsApp('+1 415 555 0100')).toBe('14155550100')
  })
})

describe('enlaceLlamar', () => {
  it('saca espacios y guiones', () => {
    expect(enlaceLlamar('0381 15 412-3456')).toBe('tel:0381154123456')
  })
})
