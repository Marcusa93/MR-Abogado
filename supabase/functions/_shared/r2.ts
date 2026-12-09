// Videos en Cloudflare R2 (09/12/2026): el plan gratis de Supabase tiene 1 GB de Storage y los video.mp4 de las
// piezas lo llenaban. R2 da 10 GB gratis y no cobra la salida. Solo los .mp4 que fabrican las fábricas van a R2;
// portadas, placas, adjuntos y documentos siguen en Supabase.
//
// Secretos: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL (https://….r2.dev o un
// dominio propio). Si falta alguno, o con R2_VIDEOS=no, todo sigue en Supabase como antes.
//
// La firma es SigV4 por query string (presigned URL), con solo `host` firmado: la VPS sube con un PUT y sus encabezados
// (Content-Type, x-upsert) no rompen la firma. Sin Deno.* en lo puro: lo testea vitest.

const enc = new TextEncoder()

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function sha256(texto: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(texto)))
}

async function hmac(clave: ArrayBuffer | Uint8Array, texto: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', clave as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', k, enc.encode(texto))
}

/** Codifica como pide S3: todo salvo A-Z a-z 0-9 - _ . ~ (y la barra en la ruta). */
function codificar(s: string, barra = false): string {
  return [...enc.encode(s)].map((b) => {
    const c = String.fromCharCode(b)
    if (/[A-Za-z0-9\-_.~]/.test(c) || (barra && c === '/')) return c
    return '%' + b.toString(16).toUpperCase().padStart(2, '0')
  }).join('')
}

export interface Firma {
  metodo: 'GET' | 'PUT' | 'HEAD'
  host: string
  ruta: string // empieza con "/"
  region: string
  claveId: string
  secreto: string
  fecha: Date
  segundos: number
}

/** URL prefirmada SigV4 (servicio s3). */
export async function urlFirmada(f: Firma): Promise<string> {
  const iso = f.fecha.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '') // 20130524T000000Z
  const dia = iso.slice(0, 8)
  const alcance = `${dia}/${f.region}/s3/aws4_request`
  const q: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${f.claveId}/${alcance}`],
    ['X-Amz-Date', iso],
    ['X-Amz-Expires', String(f.segundos)],
    ['X-Amz-SignedHeaders', 'host'],
  ]
  const query = q.map(([k, v]) => [codificar(k), codificar(v)]).sort((a, b) => a[0] < b[0] ? -1 : 1)
    .map(([k, v]) => `${k}=${v}`).join('&')
  const ruta = codificar(f.ruta, true)
  const canonica = [f.metodo, ruta, query, `host:${f.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const aFirmar = ['AWS4-HMAC-SHA256', iso, alcance, await sha256(canonica)].join('\n')
  let k = await hmac(enc.encode('AWS4' + f.secreto), dia)
  k = await hmac(k, f.region)
  k = await hmac(k, 's3')
  k = await hmac(k, 'aws4_request')
  const firma = hex(await hmac(k, aFirmar))
  return `https://${f.host}${ruta}?${query}&X-Amz-Signature=${firma}`
}

export interface ConfigR2 {
  cuenta: string
  claveId: string
  secreto: string
  bucket: string
  publica: string
}

/** Solo los videos fabricados van a R2. */
export function vaAR2(ruta: string): boolean {
  return /\.mp4$/i.test(ruta)
}

export function urlPublicaR2(c: ConfigR2, ruta: string): string {
  return `${c.publica.replace(/\/$/, '')}/${codificar(ruta, true)}`
}

export function subidaR2(c: ConfigR2, ruta: string, segundos = 6 * 3600, fecha = new Date()): Promise<string> {
  return urlFirmada({
    metodo: 'PUT', host: `${c.cuenta}.r2.cloudflarestorage.com`, ruta: `/${c.bucket}/${ruta}`,
    region: 'auto', claveId: c.claveId, secreto: c.secreto, fecha, segundos,
  })
}

