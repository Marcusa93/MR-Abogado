// @vitest-environment node
//
// Lectura de las respuestas de Upload-Post (supabase/functions/_shared/redes-uploadpost.ts): el formato exacto de
// estado y métricas de YouTube no está documentado en detalle, así que se busca tolerante.
import { describe, expect, it } from 'vitest'
import { buscar, formTiktok, leerEstado, parteYoutube, turnoYoutube } from '../../../supabase/functions/_shared/redes-uploadpost'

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

describe('TikTok por Upload-Post (22/12/2026)', () => {
  const cfg = { key: 'k', user: 'default' }
  it('publica directo, con el texto entero, y avisa si lo hizo la IA', () => {
    const f = formTiktok(cfg, { videoUrl: 'https://x/v.mp4', texto: 'a'.repeat(2300), hechoConIa: true })
    expect(f.getAll('platform[]')).toEqual(['tiktok'])
    expect(f.get('post_mode')).toBe('DIRECT_POST')
    expect(f.get('is_aigc')).toBe('true')
    expect(f.get('disable_inbox_fallback')).toBe('true')
    expect(String(f.get('title'))).toHaveLength(2200)
    expect(formTiktok(cfg, { videoUrl: 'v', texto: 't', hechoConIa: false }).get('is_aigc')).toBe('false')
  })
  it('lee el estado de TikTok, no el de otra red, y no inventa un link de YouTube', () => {
    const r = { status: 'completed', results: [
      { platform: 'youtube', success: false, message: 'x' }, { platform: 'tiktok', success: true, post_id: '7401234567890123456' }] }
    expect(leerEstado(r, 'tiktok')).toEqual({ estado: 'publicado', url: null, videoId: '7401234567890123456' })
    expect(leerEstado({ status: 'failed', results: [{ platform: 'tiktok', success: false, message: 'tope' }] }, 'tiktok'))
      .toEqual({ estado: 'error', error: 'TikTok no lo aceptó: tope' })
  })
})

it('el motivo de un error se busca en cualquiera de sus campos', () => {
  expect(leerEstado({ status: 'failed', results: [{ platform: 'youtube', success: false, error: 'quotaExceeded' }] }))
    .toEqual({ estado: 'error', error: 'YouTube no lo aceptó: quotaExceeded' })
})

describe('cupo diario de YouTube en Upload-Post (22/12/2026)', () => {
  const falla = (x: object) => leerEstado({ status: 'completed', results: [{ platform: 'youtube', success: false, error_code: 'youtube_project_daily_upload_limit', ...x }] })
  it('reprogramado no es un error; sin reprogramar, hay que mandarlo de nuevo', () => {
    expect(falla({ retry_at: '2026-12-23T08:44:39Z' })).toEqual({ estado: 'diferido', hasta: '2026-12-23T08:44:39Z' })
    expect(falla({ retry_after: 60000 })).toEqual({ estado: 'sin_cupo' })
  })
  it('se carga de 05:15 a 09:00 de Argentina y sale a las 19:00', () => {
    expect(turnoYoutube(new Date('2026-12-23T08:14:00Z')).abierto).toBe(false)
    expect(turnoYoutube(new Date('2026-12-23T08:15:00Z'))).toEqual({ abierto: true, publicarEl: '2026-12-23T22:00:00Z' })
    expect(turnoYoutube(new Date('2026-12-23T12:00:00Z')).abierto).toBe(false)
    expect(turnoYoutube(new Date('2026-12-22T23:00:00Z')).abierto).toBe(false)
  })
  it('un texto en lugar del link no se guarda como link', () => {
    expect(leerEstado({ status: 'completed', results: [{ platform: 'tiktok', success: true, post_url: 'Video sent to Inbox (No Public URL)' }] }, 'tiktok'))
      .toMatchObject({ estado: 'publicado', url: null })
  })
})
