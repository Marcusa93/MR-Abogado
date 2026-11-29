import { describe, it, expect } from 'vitest'
import { limpiarTextoSae, vistaPrevia } from '@/lib/expediente-lm/texto-sae'

describe('limpiarTextoSae', () => {
  it('saca el encabezado hasta el lugar y la fecha', () => {
    const t = 'PODER JUDICIAL DE TUCUMÁN CENTRO JUDICIAL CAPITAL Oficina de Gestión Asociada Civil y Comercial N° 1 ACTUACIONES N°: 1632/25 *H102316042388* H102316042388 JUICIO: GONZALEZ NOEL c/ BELO ARGENTINA S.A. Y OTROS s/ PROCESOS DE CONSUMO Juzgado Civil y Comercial Común X nom San Miguel de Tucumán, marzo de 2026. Se deja constancia que el día 18 de marzo de 2026 se realizó la Primera Audiencia.'
    expect(limpiarTextoSae(t)).toBe('Se deja constancia que el día 18 de marzo de 2026 se realizó la Primera Audiencia.')
  })

  it('acepta fecha con día y saca la firma del final', () => {
    const t = 'PODER JUDICIAL DE TUCUMÁN CENTRO JUDICIAL CAPITAL Oficina de Gestión Asociada del Trabajo N°3 ACTUACIONES N°: 1723/26 *H105036397536* H105036397536 JUICIO: ALMARAZ c/ PROVINCIA ART SA s/ AMPARO.-EXPTE. N°1723/26. Juzgado del Trabajo V nom San Miguel de Tucumán, 18 de septiembre de 2026 . A la presentación del letrado: 1) Se tiene por acompañada la movilidad. LIBRAR CEDULA . 2) Se tienen por acompañados los recaudos legales. 1723/26.MEOZ Juzgado del Trabajo V nom'
    expect(limpiarTextoSae(t)).toBe('A la presentación del letrado: 1) Se tiene por acompañada la movilidad. LIBRAR CEDULA . 2) Se tienen por acompañados los recaudos legales.')
  })

  it('sin lugar y fecha, saca al menos el prefijo institucional', () => {
    const t = 'PODER JUDICIAL DE TUCUMÁN CENTRO JUDICIAL CAPITAL Juzgado en lo Civil y Comercial Común VI ACTUACIONES N°: 147/22 *H102064118943* H102064118943 JUICIO: BOTTINI c/ FRAVEGA s/ SUMARISIMO NOTA: No se confecciona cédula por falta de bono.'
    expect(limpiarTextoSae(t)).toBe('JUICIO: BOTTINI c/ FRAVEGA s/ SUMARISIMO NOTA: No se confecciona cédula por falta de bono.')
  })

  it('deja intacto un texto sin encabezado', () => {
    expect(limpiarTextoSae('Se tiene presente.')).toBe('Se tiene presente.')
    expect(limpiarTextoSae(null)).toBe('')
  })
})

describe('vistaPrevia', () => {
  it('prefiere el resumen de la IA y corta largo', () => {
    expect(vistaPrevia('Resumen corto.', 'PODER JUDICIAL…')).toBe('Resumen corto.')
    expect(vistaPrevia(null, 'x'.repeat(400), 100).length).toBe(101)
  })
})
