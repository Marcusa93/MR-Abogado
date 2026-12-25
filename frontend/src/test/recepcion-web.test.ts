import { describe, expect, it } from 'vitest'
import {
  codigoRecepcion, datosAviso, leerInicio, leerMensajes, lineasNota, textoDeSegmentos, tipoAudio,
} from '../../../supabase/functions/_shared/recepcion-web'

describe('recepción de la web', () => {
  it('pide nombre, WhatsApp con código de área y aceptación', () => {
    const ok = { nombre: '  Ana   Ruiz ', telefono: '0381 15 555-1234', acepta: true }
    expect(leerInicio(ok)).toEqual({ nombre: 'Ana Ruiz', telefono: '+5493815551234' })
    expect(leerInicio({ ...ok, nombre: '1' })).toBe('Escribí tu nombre.')
    expect(leerInicio({ ...ok, telefono: '5551234' })).toMatch(/código de área/)
    expect(leerInicio({ ...ok, acepta: 'true' })).toMatch(/aceptar/)
  })
  it('arma un código corto sin caracteres confusos', () => {
    expect(codigoRecepcion(new Uint8Array([0, 29, 30, 255, 8]))).toMatch(/^MR-[2-9A-HJKMNP-TV-Z]{5}$/)
  })
  it('acepta lo que graban los navegadores y nada más', () => {
    expect(tipoAudio('audio/webm;codecs=opus')).toEqual({ mime: 'audio/webm', ext: 'webm' })
    expect(tipoAudio('audio/mp4')?.ext).toBe('m4a')
    expect(tipoAudio('text/html')).toBeNull()
  })
  it('descarta lo que la transcripción inventa sobre silencio', () => {
    expect(textoDeSegmentos([{ text: ' Me despidieron ayer.' }, { text: 'Subtítulos realizados por Amara.org' }, { text: 'bla', no_speech_prob: 0.9, avg_logprob: -1 }])).toBe('Me despidieron ayer.')
  })
  it('la nota avisa que el número no está confirmado y si quedó a medias', () => {
    const r = { nombre: 'Ana', telefono: '+549381', codigo: 'MR-AAAAA', mensajes: leerMensajes([{ role: 'user', content: 'Me echaron' }, { role: 'x', content: 'no' }]), datos: {} }
    const nota = lineasNota(r, false).join('\n')
    expect(nota).toContain('sin confirmar; código MR-AAAAA')
    expect(nota).toContain('Se fue antes de terminar')
    expect(nota).toContain('Lo que contó: Me echaron')
  })
  it('el aviso de una a medias lleva lo que contó aunque la IA no haya respondido', () => {
    const r = { nombre: 'Ana', telefono: '+549381', mensajes: leerMensajes([{ role: 'user', content: 'Me echaron' }, { role: 'assistant', content: '¿Cuándo?' }]), datos: null }
    expect(datosAviso(r)).toEqual({ nombre: 'Ana', telefono: '+549381', area: '', urgente: false, resumen: '', dicho: 'Me echaron' })
    expect(datosAviso({ ...r, datos: { area: 'laboral', resumen: ' Despido ', urgente: true } })).toMatchObject({ area: 'laboral', resumen: 'Despido', urgente: true })
  })
})
