// Registro de los informes de integridad que genera el hasheador de
// marcorossi.com.ar/herramientas (repo webabogado-produccion, api/informes.ts).
// Lo atiende ingesta-web (misma clave x-ingesta-secret, server-to-server).
// Con el registro, cualquiera verifica un informe online en
// marcorossi.com.ar/verificar?n=MR-… y un PDF falsificado con otra huella no
// aparece. Guarda solo número, huella SHA-256, tipo, fecha y los sellos de
// tiempo RFC 3161: nada de nombres de archivo, contenido ni datos personales.
//
// { tipo: 'informe_registrar', numero, sha256, tipo_informe, sellos: [{ servicio, hora, serie, politica, firmante, tsr }] }
//   → { ok: true } | 409 si el número ya existe
// { tipo: 'informe_consultar', numero }  → { ok, informe: { numero, sha256, tipo, creado, sellos } | null }
// { tipo: 'informe_consultar', sha256 }  → { ok, informes: [{ numero, tipo, creado }] } (hasta 20, más nuevos primero)
//
// La verificación criptográfica de los sellos la hace el servidor de la web
// con OpenSSL al mostrarlos; acá solo se guardan.

// deno-lint-ignore no-explicit-any
type Admin = any

const NUMERO = /^MR-\d{8}-[0-9A-Z]{8}$/
const SHA256 = /^[0-9a-f]{64}$/
// «web»: captura de una página web (el servidor de la web arma el .zip y calcula la huella).
const TIPOS = new Set(['archivo', 'texto', 'chat', 'web'])

export const TIPOS_INFORME = new Set(['informe_registrar', 'informe_consultar'])

interface Sello {
  servicio: string
  hora: string
  serie: string
  politica: string
  firmante: string
  tsr: string
}

const texto = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)

function leerSellos(valor: unknown): Sello[] | null {
  if (!Array.isArray(valor) || valor.length > 3) return null
  const sellos: Sello[] = []
  for (const s of valor) {
    const servicio = texto(s?.servicio, 40)
    const hora = texto(s?.hora, 40)
    const serie = texto(s?.serie, 120) ?? ''
    const politica = texto(s?.politica, 120) ?? ''
    const firmante = texto(s?.firmante, 200)
    const tsr = texto(s?.tsr, 24_000)
    if (!servicio || !hora || Number.isNaN(Date.parse(hora)) || !firmante || !tsr || !/^[A-Za-z0-9+/=]+$/.test(tsr)) {
      return null
    }
    sellos.push({ servicio, hora, serie, politica, firmante, tsr })
  }
  return sellos
}

export async function manejarInforme(
  admin: Admin,
  body: Record<string, unknown>,
): Promise<{ estado: number; cuerpo: unknown }> {
  if (body.tipo === 'informe_consultar') {
    const numero = String(body.numero ?? '').toUpperCase()
    const sha256 = String(body.sha256 ?? '').toLowerCase()
    if (NUMERO.test(numero)) {
      const { data, error } = await admin
        .from('informes_integridad')
        .select('numero, sha256, tipo, creado, sellos')
        .eq('numero', numero)
        .maybeSingle()
      if (error) return { estado: 500, cuerpo: { ok: false, error: 'No se pudo consultar' } }
      return { estado: 200, cuerpo: { ok: true, informe: data ?? null } }
    }
    if (SHA256.test(sha256)) {
      const { data, error } = await admin
        .from('informes_integridad')
        .select('numero, tipo, creado')
        .eq('sha256', sha256)
        .order('creado', { ascending: false })
        .limit(20)
      if (error) return { estado: 500, cuerpo: { ok: false, error: 'No se pudo consultar' } }
      return { estado: 200, cuerpo: { ok: true, informes: data ?? [] } }
    }
    return { estado: 400, cuerpo: { ok: false, error: 'Falta numero o sha256 válidos' } }
  }

  const numero = String(body.numero ?? '')
  const sha256 = String(body.sha256 ?? '')
  const tipo = String(body.tipo_informe ?? '')
  const sellos = leerSellos(body.sellos ?? [])
  if (!NUMERO.test(numero) || !SHA256.test(sha256) || !TIPOS.has(tipo) || !sellos) {
    return { estado: 400, cuerpo: { ok: false, error: 'Datos inválidos' } }
  }
  const { error } = await admin.from('informes_integridad').insert({ numero, sha256, tipo, sellos })
  if (error) {
    if (error.code === '23505') return { estado: 409, cuerpo: { ok: false, error: 'El número ya existe' } }
    console.error('[ingesta-web] informe:', error.message)
    return { estado: 500, cuerpo: { ok: false, error: 'No se pudo registrar' } }
  }
  console.log(`[ingesta-web] informe ${numero} registrado (${tipo}, ${sellos.length} sellos)`)
  return { estado: 200, cuerpo: { ok: true } }
}
