// Historias de Instagram armadas por la fábrica de contenidos de la VPS (vps/fabrica-contenidos,
// plantilla vps/plantillas-video/historia-dato). La IA escribe los textos (y la locución, si va con voz)
// a partir de un material (un dato, un aviso del estudio, un pedido) y elige qué buscar en el banco de
// videos; la VPS arma el video y, con voz, la lee Daniela (Piper, es_AR, local en la VPS).

export const HISTORIAS_BUCKET = 'contenidos-media'
/** Cierres permitidos: el primero es el de siempre; el segundo, para historias de honorarios o precios. */
export const CIERRES = ['Consulta gratis · 20 min', 'Pedí tu turno'] as const
export const PLANTILLA_HISTORIA = 'historia-dato'

export function rutasHistoria(contenidoId: string): { video: string; portada: string } {
  return { video: `historias/${contenidoId}.mp4`, portada: `historias/${contenidoId}.jpg` }
}

export const HISTORIA_SYSTEM = `Sos el editor de historias de Instagram del Estudio Jurídico Marco Rossi (Tucumán, Argentina): derecho laboral, civil, familia, previsional y daños. Escribís para el público general, no para abogados.

A partir del material que te paso armás UNA historia corta: una placa con texto sobre un video de fondo y, si se pide, una voz que la lee. El material puede ser:
- un dato jurídico útil (un plazo, un derecho, un monto), o
- un aviso del estudio: en qué se especializa, honorarios, horarios, novedades. A veces viene como pedido ("subí una historia diciendo que…"): escribí la historia, no le contestes al pedido.

Devolvé SOLO un JSON con esta forma:
{
  "eyebrow": "área o rótulo, 1 a 3 palabras (ej. Derecho laboral, Previsional, Honorarios, El estudio)",
  "titulo": "pregunta o frase gancho, hasta 6 palabras (ej. ¿Te despidieron?)",
  "cuerpo": "el dato o el aviso en una frase de hasta 16 palabras; la cifra, plazo o palabra clave va entre [corchetes], una sola vez",
  "fuente": "norma y artículo, SOLO si están en el material (ej. Art. 256, Ley de Contrato de Trabajo); si no, cadena vacía",
  "cierre": "Consulta gratis · 20 min, salvo que la historia hable de honorarios, precios o costos de consultas: entonces Pedí tu turno",
  "locucion": "lo que dice la voz: 20 a 40 palabras, natural, como lo diría una persona del estudio; los números y montos en palabras (cuatrocientos mil pesos, diez días); termina invitando a consultar en marcorossi punto com punto ar",
  "busqueda": "2 a 4 palabras en español para buscar el video de fondo en un banco de stock: algo visual y neutro que acompañe el tema (oficina, documentos, ciudad, manos firmando, personas mayores, calculadora); sin personas reconocibles ni marcas",
  "por_que": "una línea para Marco: por qué sirve como historia"
}

Reglas:
- No inventes plazos, montos, artículos, leyes, especialidades ni datos que el material no diga. Si el material no alcanza para una historia concreta y correcta, devolvé {"error": "motivo breve"}.
- Voseo rioplatense (tenés, podés, consultá), claro y directo. Sin emojis, sin hashtags, sin signos de exclamación de más.
- Nada que identifique a un cliente ni a un caso concreto del estudio.`

export interface HistoriaTextos {
  eyebrow: string
  titulo: string
  cuerpo: string
  fuente: string
  /** Llamada a la acción del cierre: la consulta gratis, o el turno cuando se habla de honorarios. */
  cierre: typeof CIERRES[number]
  /** Texto para la voz (Piper, Daniela); vacío si la IA no lo escribió. */
  locucion: string
  busqueda: string
  por_que: string
}

const sinEmojis = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim()
const palabras = (s: string) => s.replace(/[[\]]/g, '').split(/\s+/).filter(Boolean).length

/** Valida y limpia lo que devolvió la IA. Devuelve los textos o el motivo por el que no sirve. */
export function validarHistoria(crudo: string | null): { ok: true; h: HistoriaTextos } | { ok: false; motivo: string } {
  if (!crudo) return { ok: false, motivo: 'La IA no respondió' }
  let j: Record<string, unknown>
  try {
    j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch {
    return { ok: false, motivo: 'La IA no devolvió JSON' }
  }
  if (typeof j.error === 'string' && j.error) return { ok: false, motivo: `La IA no encontró un dato concreto: ${j.error}` }
  const txt = (k: string, max: number) => sinEmojis(String(j[k] ?? '')).slice(0, max)
  const h: HistoriaTextos = {
    eyebrow: txt('eyebrow', 40),
    titulo: txt('titulo', 60),
    cuerpo: txt('cuerpo', 140),
    fuente: txt('fuente', 70),
    cierre: /turno/i.test(String(j.cierre ?? '')) ? CIERRES[1] : CIERRES[0],
    locucion: txt('locucion', 420).replace(/[[\]]/g, ''),
    busqueda: txt('busqueda', 60),
    por_que: txt('por_que', 300),
  }
  if (!h.titulo || !h.cuerpo) return { ok: false, motivo: 'Faltan el título o el dato' }
  if (palabras(h.titulo) > 8) return { ok: false, motivo: 'El título es demasiado largo para una historia' }
  if (palabras(h.cuerpo) > 20) return { ok: false, motivo: 'El dato es demasiado largo para una historia' }
  // Un solo resaltado y bien cerrado; si no, se saca.
  const marcas = h.cuerpo.match(/\[[^\]]+\]/g) ?? []
  if (marcas.length !== 1 || /\[[^\]]*$|^[^[]*\]/.test(h.cuerpo)) {
    const primero = marcas[0]
    h.cuerpo = h.cuerpo.replace(/[[\]]/g, '')
    if (primero) h.cuerpo = h.cuerpo.replace(primero.slice(1, -1), primero)
  }
  if (palabras(h.locucion) > 60) h.locucion = '' // demasiado larga para una historia: sin voz antes que cortada
  if (!h.eyebrow) h.eyebrow = 'Estudio Jurídico'
  if (!h.busqueda) h.busqueda = 'oficina documentos'
  return { ok: true, h }
}

/** Texto plano de la historia (para el borrador en Contenidos). */
export function textoHistoria(h: HistoriaTextos): string {
  return [h.titulo, h.cuerpo.replace(/[[\]]/g, ''), h.fuente].filter(Boolean).join('\n')
}

export interface PiezaAviso {
  id: string
  listo: boolean
  error: string | null
  segundos: number | null
}

/** Lee el aviso de la fábrica de contenidos ({ tipo: 'piezas', trabajo, estado, piezas }). */
export function leerAvisoPiezas(body: unknown): { trabajo: string; piezas: PiezaAviso[] } | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.tipo !== 'piezas' || typeof b.trabajo !== 'string' || !Array.isArray(b.piezas)) return null
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const piezas = (b.piezas as unknown[])
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && uuid.test(String((p as { id?: unknown }).id ?? '')))
    .map((p) => ({
      id: String(p.id),
      listo: p.estado === 'listo',
      error: p.estado === 'listo' ? null : String(p.error ?? 'error desconocido').slice(0, 300),
      segundos: Number.isFinite(Number(p.segundos)) ? Number(p.segundos) : null,
    }))
  return { trabajo: b.trabajo, piezas }
}
