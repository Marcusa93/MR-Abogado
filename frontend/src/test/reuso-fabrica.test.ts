// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
// @ts-expect-error módulo .mjs de la VPS sin tipos
import { claveTomas, claveVoz, crearReuso, huella, mundoParaHuella } from '../../../vps/fabrica-contenidos/reuso.mjs'

const mundo = {
  lugar: 'sala', objetos: [{ tipo: 'mesa', x: 0, y: 0 }],
  tomas: [
    { segundos: 3.2, camara: { plano: 'medio' }, acciones: [], grafico: { titular: 'Seis meses', destacar: 'meses' }, historia: 'Martín abre la caja' },
    { segundos: 4.1, camara: { plano: 'general' }, acciones: [{ id: 'martin', accion: 'mover' }] },
  ],
}

describe('huellas', () => {
  it('no depende del orden de las claves', () => {
    expect(huella({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(huella({ b: [1, { d: 3, c: 2 }], a: 1 }))
  })

  it('la voz cambia con el texto o los ajustes, no con nada más', () => {
    const base = { proveedor: 'elevenlabs', voz: 'v', modelo: 'eleven_v4', ajustes: { stability: 0.35 }, texto: 'Hola' }
    expect(claveVoz(base)).toBe(claveVoz({ ...base, ajustes: { stability: 0.35 } }))
    expect(claveVoz(base)).not.toBe(claveVoz({ ...base, texto: 'Hola.' }))
    expect(claveVoz(base)).not.toBe(claveVoz({ ...base, ajustes: { stability: 0.4 } }))
  })

  it('las tomas no cambian por un gráfico o la historia, sí por el mundo, el script o el render', () => {
    const script = Buffer.from('print(1)')
    const variables = { MOTOR_3D: 'EEVEE' }
    const k = claveTomas({ mundo, script, variables })
    const otroGrafico = { ...mundo, tomas: [{ ...mundo.tomas[0], grafico: { titular: 'Otro' }, historia: 'x' }, mundo.tomas[1]] }
    expect(claveTomas({ mundo: otroGrafico, script, variables })).toBe(k)
    const otraDuracion = { ...mundo, tomas: [{ ...mundo.tomas[0], segundos: 3.5 }, mundo.tomas[1]] }
    expect(claveTomas({ mundo: otraDuracion, script, variables })).not.toBe(k)
    expect(claveTomas({ mundo, script: Buffer.from('print(2)'), variables })).not.toBe(k)
    expect(claveTomas({ mundo, script, variables: { ...variables, LUZ_3D: 'si' } })).not.toBe(k)
    expect(mundoParaHuella(mundo).tomas[0]).not.toHaveProperty('grafico')
  })
})

describe('guardar y traer', () => {
  const base = () => mkdtempSync(join(tmpdir(), 'reuso-'))

  it('voz: la trae si está y no hace nada si está apagado', () => {
    const b = base()
    const r = crearReuso(b, { activo: true })
    const wav = join(b, 'v.wav')
    writeFileSync(wav, 'audio')
    expect(r.traerVoz('abc', join(b, 'sal.wav'))).toBe(false)
    r.guardarVoz('abc', wav)
    expect(r.traerVoz('abc', join(b, 'sal.wav'))).toBe(true)
    expect(readFileSync(join(b, 'sal.wav'), 'utf8')).toBe('audio')
    expect(crearReuso(b, { activo: false }).traerVoz('abc', join(b, 'otra.wav'))).toBe(false)
  })

  it('tomas: solo las trae si están todas, con sus registros', () => {
    const b = base()
    const r = crearReuso(b, { activo: true })
    const hechas = join(b, 'modal-1')
    mkdirSync(hechas)
    writeFileSync(join(hechas, 'toma-1.mp4'), 'uno')
    writeFileSync(join(hechas, 'toma-1.log'), 'CONTROL_3D {}')
    writeFileSync(join(hechas, 'toma-2.mp4'), 'dos')
    r.guardarTomas('k', 2, hechas)
    expect(r.traerTomas('k', 3, join(b, 'x'))).toBe(false)
    expect(r.traerTomas('k', 2, join(b, 'y'))).toBe(true)
    expect(readFileSync(join(b, 'y', 'toma-2.mp4'), 'utf8')).toBe('dos')
    expect(existsSync(join(b, 'y', 'toma-1.log'))).toBe(true)
  })

  it('vencimiento: borra lo que no se usó en 60 días y usar renueva la fecha', () => {
    const b = base()
    let hoy = new Date('2026-12-08T12:00:00Z')
    const r = crearReuso(b, { activo: true, ahora: () => hoy })
    const wav = join(b, 'v.wav')
    writeFileSync(wav, 'a')
    r.guardarVoz('vieja', wav)
    r.guardarVoz('usada', wav)
    const hace70 = new Date('2026-09-29T12:00:00Z')
    utimesSync(join(b, 'voz', 'vieja.wav'), hace70, hace70)
    utimesSync(join(b, 'voz', 'usada.wav'), hace70, hace70)
    r.traerVoz('usada', join(b, 's.wav'))
    hoy = new Date('2026-12-09T12:00:00Z')
    expect(r.podar(60)).toBe(1)
    expect(existsSync(join(b, 'voz', 'vieja.wav'))).toBe(false)
    expect(existsSync(join(b, 'voz', 'usada.wav'))).toBe(true)
  })
})
