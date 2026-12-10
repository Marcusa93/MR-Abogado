// Auditoría independiente de las piezas (_shared/auditoria-core.ts). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  pideStoryboard,
  leerAuditoria, mensajeAuditoria, motivoBloqueo, pedidoCorreccion, resumenAuditoria, veredictoDe,
  type Observacion,
} from '../../../supabase/functions/_shared/auditoria-core.ts'

const obs = (gravedad: Observacion['gravedad']): Observacion => ({ gravedad, fragmento: 'frag', problema: `p ${gravedad}`, correccion: 'c' })

describe('veredictoDe', () => {
  it('sale de las gravedades', () => {
    expect(veredictoDe([])).toBe('aprobada')
    expect(veredictoDe([obs('leve'), obs('moderado')])).toBe('aprobada')
    expect(veredictoDe([obs('grave'), obs('leve')])).toBe('corregir')
    expect(veredictoDe([obs('grave'), obs('critico')])).toBe('bloqueada')
  })
})

describe('leerAuditoria', () => {
  it('lee el JSON aunque venga con texto alrededor y no cree el veredicto de la IA', () => {
    const a = leerAuditoria('Acá va:\n{"veredicto":"aprobada","frase_central":"El despido tiene plazo","afirmaciones":[{"texto":"Tenés 2 años","clase":"norma","respaldo":"inventado","fuente":""}],"observaciones":[{"gravedad":"critico","fragmento":"2 años","problema":"Plazo sin respaldo","correccion":"Sacarlo"},{"gravedad":"rarísimo","problema":"x"}]}')
    expect(a).not.toBeNull()
    expect(a!.veredicto).toBe('bloqueada')
    expect(a!.afirmaciones[0].respaldo).toBe('ninguno')
    expect(a!.observaciones).toHaveLength(1)
  })
  it('devuelve null si no sirve', () => {
    expect(leerAuditoria(null)).toBeNull()
    expect(leerAuditoria('sin json')).toBeNull()
    expect(leerAuditoria('{roto')).toBeNull()
  })
})

describe('textos para el redactor y para Marco', () => {
  const a = { veredicto: 'corregir' as const, frase_central: 'Idea', afirmaciones: [{ texto: 't', clase: 'norma' as const, respaldo: 'ninguno' as const, fuente: '' }], observaciones: [obs('grave'), obs('leve')] }
  it('la corrección pide solo críticos y graves', () => {
    const p = pedidoCorreccion(a)
    expect(p).toContain('p grave')
    expect(p).not.toContain('p leve')
    expect(pedidoCorreccion({ ...a, observaciones: [obs('leve')] })).toBe('')
  })
  it('el resumen cuenta lo que no tiene respaldo', () => {
    const r = resumenAuditoria(a, 1)
    expect(r).toContain('graves sin corregir')
    expect(r).toContain('1 afirmación de hecho o de norma sin respaldo')
    expect(resumenAuditoria(null, 0)).toContain('no se pudo hacer')
    expect(resumenAuditoria({ ...a, veredicto: 'aprobada', observaciones: [] }, 3)).toContain('después de 2 correcciones')
  })
  it('el motivo del bloqueo nombra el problema más grave', () => {
    expect(motivoBloqueo({ ...a, observaciones: [obs('grave'), obs('critico')] })).toContain('p critico')
  })
  it('el mensaje lleva pieza, material y normas', () => {
    const m = mensajeAuditoria({ formato: 'reel', titulo: 'T', textos: [{ donde: 'placa', texto: 'hola' }, { donde: 'vacío', texto: ' ' }] }, 'mat', '')
    expect(m).toContain('[placa]')
    expect(m).not.toContain('[vacío]')
    expect(m).toContain('(no se encontraron normas)')
  })
})

describe('pideStoryboard', () => {
  const obs = (gravedad: 'leve' | 'moderado' | 'grave') => ({ observaciones: [{ gravedad, fragmento: '', problema: 'x', correccion: '' }] })
  it('lo pedido a mano siempre lo pide', () => { expect(pideStoryboard(null, false)).toBe(true) })
  it('una idea aprobada limpia o con leves no lo pide', () => {
    expect(pideStoryboard({ observaciones: [] }, true)).toBe(false)
    expect(pideStoryboard(obs('leve'), true)).toBe(false)
  })
  it('con algo moderado o grave lo pide', () => {
    expect(pideStoryboard(obs('moderado'), true)).toBe(true)
    expect(pideStoryboard(obs('grave'), true)).toBe(true)
  })
})
