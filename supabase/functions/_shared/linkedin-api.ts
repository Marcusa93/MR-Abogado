// API de LinkedIn para publicar en el perfil personal (permiso w_member_social, token de 60 días sin renovación:
// hay que reconectar desde la app). Lo usan linkedin-publish (botón de la app y LinkedIn diario) y linkedin-diario.ts.
// Sin APIs de Deno (solo fetch).
//
// Versión: LinkedIn pide el encabezado LinkedIn-Version (AAAAMM) y da de baja las versiones de más de un año.
// La que va acá se probó con { action: 'probar' } de linkedin-publish (01/12/2026: 202412 ya no está activa).

export const LI_VERSION = '202611'
const POSTS_URL = 'https://api.linkedin.com/rest/posts'
const IMAGES_INIT_URL = 'https://api.linkedin.com/rest/images?action=initializeUpload'

export class LinkedinError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

function liHeaders(token: string, version = LI_VERSION): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'LinkedIn-Version': version,
    'X-Restli-Protocol-Version': '2.0.0',
  }
}

function errorLinkedin(status: number, cuerpo: string, accion: string): LinkedinError {
  if (status === 401) return new LinkedinError('La conexión con LinkedIn venció o fue revocada. Reconectala desde Contenidos › Resultados.', 401)
  if (status === 426 || /NONEXISTENT_VERSION|VERSION/i.test(cuerpo)) {
    return new LinkedinError(`LinkedIn no acepta la versión de la API (${LI_VERSION}). Hay que actualizarla en _shared/linkedin-api.ts.`, status)
  }
  return new LinkedinError(`LinkedIn rechazó ${accion} (${status}): ${cuerpo.slice(0, 200)}`, status)
}

/** Sube una imagen (URL accesible) y devuelve su URN para adjuntarla al post. */
export async function subirImagen(token: string, personId: string, imagenUrl: string): Promise<string> {
  const initRes = await fetch(IMAGES_INIT_URL, {
    method: 'POST',
    headers: liHeaders(token),
    body: JSON.stringify({ initializeUploadRequest: { owner: `urn:li:person:${personId}` } }),
  })
  if (!initRes.ok) throw errorLinkedin(initRes.status, await initRes.text(), 'el inicio de subida de la imagen')
  const initData = await initRes.json() as { value?: { uploadUrl?: string; image?: string } }
  const uploadUrl = initData.value?.uploadUrl
  const imageUrn = initData.value?.image
  if (!uploadUrl || !imageUrn) throw new LinkedinError('LinkedIn no devolvió dónde subir la imagen.', 502)

  const imgRes = await fetch(imagenUrl)
  if (!imgRes.ok) throw new LinkedinError(`No se pudo bajar la imagen (${imgRes.status}).`, 502)
  const upRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': imgRes.headers.get('Content-Type') ?? 'image/jpeg' },
    body: await imgRes.arrayBuffer(),
  })
  if (!upRes.ok) throw errorLinkedin(upRes.status, await upRes.text(), 'la subida de la imagen')
  return imageUrn
}

/** Publica en el perfil. `commentary` ya en little text (ver aLittleText de linkedin-core.ts). */
export async function publicarPost(
  token: string, personId: string, commentary: string, imagen?: string | string[] | null,
): Promise<{ postId: string | null; url: string | null }> {
  const urns = (Array.isArray(imagen) ? imagen : imagen ? [imagen] : []).filter(Boolean)
  const body: Record<string, unknown> = {
    author: `urn:li:person:${personId}`,
    commentary,
    visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  }
  // Una imagen va como media; dos o más, como multiImage (LinkedIn acepta hasta 20).
  if (urns.length === 1) body.content = { media: { id: urns[0] } }
  else if (urns.length > 1) body.content = { multiImage: { images: urns.slice(0, 20).map((id) => ({ id, altText: '' })) } }
  const res = await fetch(POSTS_URL, { method: 'POST', headers: liHeaders(token), body: JSON.stringify(body) })
  if (!res.ok) throw errorLinkedin(res.status, await res.text(), 'la publicación')
  const postId = res.headers.get('x-restli-id') ?? res.headers.get('x-linkedin-id')
  return { postId, url: postId ? `https://www.linkedin.com/feed/update/${postId}` : null }
}

/**
 * Prueba si LinkedIn acepta una versión de la API sin publicar nada: pide un lugar para subir una imagen (queda sin
 * usar y LinkedIn lo descarta). Devuelve el estado HTTP y el comienzo de la respuesta.
 */
export async function probarVersion(token: string, personId: string, version: string): Promise<{ version: string; status: number; detalle: string }> {
  const res = await fetch(IMAGES_INIT_URL, {
    method: 'POST',
    headers: liHeaders(token, version),
    body: JSON.stringify({ initializeUploadRequest: { owner: `urn:li:person:${personId}` } }),
  })
  const t = await res.text()
  return { version, status: res.status, detalle: res.ok ? 'ok' : t.slice(0, 160) }
}
