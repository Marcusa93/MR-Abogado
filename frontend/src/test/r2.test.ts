import { describe, expect, it } from 'vitest'
import { subidaR2, urlFirmada, urlPublicaR2, vaAR2 } from '../../../supabase/functions/_shared/r2.ts'

describe('r2', () => {
  // Ejemplo oficial de AWS (Authenticating Requests: Using Query Parameters, SigV4).
  it('firma igual que el ejemplo de AWS', async () => {
    const url = await urlFirmada({
      metodo: 'GET', host: 'examplebucket.s3.amazonaws.com', ruta: '/test.txt', region: 'us-east-1',
      claveId: 'AKIAIOSFODNN7EXAMPLE', secreto: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      fecha: new Date('2013-05-24T00:00:00Z'), segundos: 86400,
    })
    // El ejemplo de AWS firma con el payload UNSIGNED-PAYLOAD: la firma esperada es la del documento.
    expect(url).toContain('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404')
  })

  it('solo los mp4 van a R2', () => {
    expect(vaAR2('piezas/x/video.mp4')).toBe(true)
    expect(vaAR2('piezas/x/portada.jpg')).toBe(false)
  })

  it('arma la subida y la URL pública', async () => {
    const c = { cuenta: 'abc', claveId: 'k', secreto: 's', bucket: 'videos', publica: 'https://pub-1.r2.dev/' }
    const u = await subidaR2(c, 'piezas/1/video.mp4', 60, new Date('2026-12-09T00:00:00Z'))
    expect(u.startsWith('https://abc.r2.cloudflarestorage.com/videos/piezas/1/video.mp4?')).toBe(true)
    expect(u).toContain('X-Amz-Credential=k%2F20261209%2Fauto%2Fs3%2Faws4_request')
    expect(urlPublicaR2(c, 'piezas/1/video.mp4')).toBe('https://pub-1.r2.dev/piezas/1/video.mp4')
  })
})
