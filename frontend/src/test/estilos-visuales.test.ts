// Estilos de dibujo de los videos ilustrados (reels-fabrica action 'video'). Sin APIs de Deno.
import { describe, expect, it } from 'vitest'
import {
  elegirEstilo, ESTILO_VISUAL_DEFECTO, ESTILOS_VISUALES, IDS_ESTILOS,
} from '../../../supabase/functions/_shared/estilos-visuales.ts'

describe('estilos visuales', () => {
  it('cada estilo pide sin texto ni personas reales y dice cómo se mueve', () => {
    for (const id of IDS_ESTILOS) {
      expect(ESTILOS_VISUALES[id].imagen).toContain('no text')
      expect(ESTILOS_VISUALES[id].imagen).toContain('no real people')
      expect(ESTILOS_VISUALES[id].animacion.length).toBeGreaterThan(20)
    }
  })

  it('elige el pedido, el de siempre o uno distinto de los últimos', () => {
    expect(elegirEstilo('comic')).toBe('comic')
    expect(elegirEstilo('no existe')).toBe(ESTILO_VISUAL_DEFECTO)
    expect(elegirEstilo('variar', [])).toBe(IDS_ESTILOS[0])
    const v = elegirEstilo('variar', ['plano', 'recortes', 'acuarela', 'plastilina'])
    expect(['plano', 'recortes', 'acuarela', 'plastilina']).not.toContain(v)
  })

  it('las muestras de la app existen para cada estilo', async () => {
    const { existsSync } = await import('node:fs')
    for (const id of IDS_ESTILOS) expect(existsSync(`public/estilos/${id}.jpg`)).toBe(true)
  })
})
