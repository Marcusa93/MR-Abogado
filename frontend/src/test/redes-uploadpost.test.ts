// @vitest-environment node
//
// Lectura de las respuestas de Upload-Post (supabase/functions/_shared/redes-uploadpost.ts): el formato exacto de
// estado y métricas de YouTube no está documentado en detalle, así que se busca tolerante.
import { describe, expect, it } from 'vitest'
import { buscar, leerEstado, parteYoutube } from '../../../supabase/functions/_shared/redes-uploadpost'

describe('parteYoutube', () => {
  it('encuentra YouTube en results como lista, como objeto o en la raíz', () => {
    expect(parteYoutube({ results: [{ platform: 'tiktok' }, { platform: 'youtube', views: 3 }] })).toEqual({ platform: 'youtube', views: 3 })
    expect(parteYoutube({ youtube: { views: 5 } })).toEqual({ views: 5 })
    expect(parteYoutube({ views: 7 })).toEqual({ views: 7 })
  })
})

describe('buscar', () => {
  it('busca la clave en cualquier nivel y respeta el tipo', () => {
    expect(buscar({ a: { b: { views: 12 } } }, ['views'], 'number')).toBe(12)
    expect(buscar({ views: '12' }, ['views'], 'number')).toBeNull()
    expect(buscar({ x: [{ post_url: 'https://youtube.com/shorts/abc123' }] }, ['post_url'], 'string')).toBe('https://youtube.com/shorts/abc123')
  })
})

describe('leerEstado', () => {
  it('procesando mientras no termina', () => {
    expect(leerEstado({ status: 'in_progress', results: [{ platform: 'youtube', status: 'processing' }] })).toEqual({ estado: 'procesando' })
  })
  it('publicado con el link y el id del video', () => {
    expect(leerEstado({
      status: 'completed', results: [{ platform: 'youtube', status: 'completed', success: true, post_url: 'https://www.youtube.com/shorts/AbC123xyz' }],
    })).toEqual({ estado: 'publicado', url: 'https://www.youtube.com/shorts/AbC123xyz', videoId: 'AbC123xyz' })
  })
  it('error con el motivo', () => {
    const r = leerEstado({ status: 'failed', results: [{ platform: 'youtube', status: 'failed', success: false, message: 'quota' }] })
    expect(r).toEqual({ estado: 'error', error: 'YouTube no lo aceptó: quota' })
  })
})
