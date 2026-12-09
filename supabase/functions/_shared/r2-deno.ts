// Lado Deno de R2: lee los secretos y elige dónde va cada archivo. Lo puro está en r2.ts.
import { type ConfigR2, subidaR2, urlPublicaR2, vaAR2 } from './r2.ts'

/** `aunqueApagado`: para la prueba, que corre con R2_VIDEOS=no. */
export function configR2(aunqueApagado = false): ConfigR2 | null {
  if (!aunqueApagado && (Deno.env.get('R2_VIDEOS') ?? '').toLowerCase() === 'no') return null
  const c = {
    cuenta: Deno.env.get('R2_ACCOUNT_ID') ?? '',
    claveId: Deno.env.get('R2_ACCESS_KEY_ID') ?? '',
    secreto: Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '',
    bucket: Deno.env.get('R2_BUCKET') ?? '',
    publica: Deno.env.get('R2_PUBLIC_URL') ?? '',
  }
  return Object.values(c).every(Boolean) ? c : null
}

// deno-lint-ignore no-explicit-any
type Admin = any

/** URL firmada de subida (PUT): los .mp4 a R2 si está configurado; el resto, al bucket de Supabase. */
export async function subidaMedio(admin: Admin, bucket: string, ruta: string): Promise<string> {
  const c = configR2()
  if (c && vaAR2(ruta)) return await subidaR2(c, ruta)
  const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(ruta, { upsert: true })
  if (error || !data?.signedUrl) throw new Error(`no se pudo preparar la subida (${error?.message ?? 'sin link'})`)
  return data.signedUrl
}

/**
 * URL pública de lo que subió la fábrica. Un .mp4 está en R2 si R2 lo tiene (una pieza pedida antes de prender R2
 * pudo haber subido a Supabase); si no, la de Supabase de siempre.
 */
export async function urlMedio(supabaseUrl: string, bucket: string, ruta: string): Promise<string> {
  const c = configR2()
  if (c && vaAR2(ruta)) {
    const url = urlPublicaR2(c, ruta)
    const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) }).catch(() => null)
    if (r?.ok) return url
  }
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/${bucket}/${ruta}`
}
