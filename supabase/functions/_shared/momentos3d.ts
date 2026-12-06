// Lo que nombra la voz se ve en su momento (06/12/2026, capítulo del alquiler; Marco: «no hace referencia al WhatsApp,
// mostrar un celular o algo; el papel siempre aparece parado gigante; tenés que aprender la relación de las cosas;
// marcar momentos»). Puro, sin Deno: lo testea vitest (frontend/src/test/momentos3d.test.ts).
//   - Un WhatsApp, un mensaje o el celular: quien lo recibe lo mira en la mano (gesto 'celular'), la cámara se acerca
//     y la fábrica muestra el mensaje como una notificación (quién escribe y qué dice, sacado de la voz).
//   - El papel, el contrato o la documentación: un plano detalle de la hoja sobre la mesa cuando se nombra.
//   - Los papeles van apoyados en una mesa, a tamaño real (nunca flotando ni parados).

export const VOZ_CELULAR = /\b(whats\s?app|wsp|mensajes?|mensajito|celular|tel[eé]fono|chat)\b/i
export const VOZ_PAPEL = /\b(papel(?:es)?|contrato|documento|documentaci[oó]n|nota|carta|recibos?|formulario|acuerdo)\b/i

/** Alto de la tapa de cada mueble donde se apoya un papel (lo mismo que ALTO_TAPA en construir.py). */
export const ALTO_TAPA: Record<string, number> = { mesa: 0.76, escritorio: 0.76, mostrador: 1.05 }

/** En qué segundo de la escena se dice lo que busca `re` (la voz va pareja: por la posición en el texto). */
export function momentoDe(locucion: string, re: RegExp, segs: number): number | null {
  const m = re.exec(locucion)
  if (!m || !locucion.length) return null
  return Math.round(((m.index / locucion.length) * segs) * 100) / 100
}

const MAYUS = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Quién escribe y qué dice el mensaje, sacado de la voz: «La inmobiliaria le avisa que el alquiler sube» →
 * { de: 'Inmobiliaria', texto: 'El alquiler sube' }. Null si la voz no lo cuenta (entonces solo se ve el celular).
 */
export function mensajeDeLaVoz(locucion: string): { de: string; texto: string } | null {
  const frases = locucion.split(/(?<=[.!?])\s+/)
  for (const f of frases) {
    const m = /(?:^|[,;:]\s*|\by\s+)(?:(?:el|la|los|las|su)\s+)?([a-záéíóúñ]+(?:\s+de\s+[a-záéíóúñ]+)?)\s+le\s+(?:avisa|avisó|escribe|escribió|manda|mandó|dice|dijo|pide|pidió|reclama|informa|informó)\s+(?:por\s+\S+\s+)?(?:que\s+)?([^.;!?]+)/i.exec(f)
    if (!m) continue
    const de = m[1].trim()
    if (/^(martín|martin|él|ella|alguien|nadie)$/i.test(de)) continue
    let texto = m[2].trim().replace(/\s+/g, ' ')
    if (texto.length > 70) texto = `${texto.slice(0, 67).replace(/\s+\S*$/, '')}…`
    if (texto.length < 6) continue
    return { de: MAYUS(de), texto: MAYUS(texto) }
  }
  return null
}

type P2 = [number, number]
export interface CamaraMomento { desde: number[]; hacia: number[]; hasta: number[]; hacia_final: number[]; lente: number }

/** Plano de quien mira el celular: de frente y un poco al costado, plano medio, con un acercamiento leve. */
export function camaraCelular(p: P2 | number[], rotGrados: number): CamaraMomento {
  const r = (rotGrados * Math.PI) / 180
  const fx = Math.sin(r), fy = -Math.cos(r) // hacia donde mira (el frente del personaje, como en construir.py)
  const dx = Math.cos(r), dy = Math.sin(r)
  const r2 = (v: number) => Math.round(v * 100) / 100
  // Plano medio (cabeza, manos y celular): a 1,3 m con lente 35 la cabeza grande del personaje se cortaba.
  const cam = (d: number) => [r2(p[0] + fx * d + dx * 0.5), r2(p[1] + fy * d + dy * 0.5), 1.4]
  const mira = [r2(p[0] + fx * 0.25), r2(p[1] + fy * 0.25), 1.2]
  return { desde: cam(2.3), hacia: mira, hasta: cam(1.95), hacia_final: mira, lente: 30 }
}

/** Plano detalle de un papel apoyado: desde arriba, a 60 cm, del lado `angulo` (radianes; -π/2 = desde -y). */
export function camaraDetalle(doc: number[], tapa: number, angulo = -Math.PI / 2): CamaraMomento {
  const r2 = (v: number) => Math.round(v * 100) / 100
  const mira = [r2(doc[0]), r2(doc[1]), r2(tapa)]
  const c = Math.cos(angulo), s = Math.sin(angulo)
  return {
    desde: [r2(doc[0] + c * 0.6 - s * 0.15), r2(doc[1] + s * 0.6 + c * 0.15), r2(tapa + 0.55)], hacia: mira,
    hasta: [r2(doc[0] + c * 0.45 - s * 0.1), r2(doc[1] + s * 0.45 + c * 0.1), r2(tapa + 0.45)], hacia_final: mira, lente: 40,
  }
}

/**
 * De qué lado mirar el papel para que nadie se meta entre la cámara y la hoja (en el capítulo del alquiler, la cabeza
 * de la empleada tapaba el plano): el de los cuatro lados cuya cámara queda más lejos de las personas. Null si todas
 * quedan a menos de 1,1 m de alguien (entonces no hay plano detalle).
 */
export function ladoLibre(doc: number[], personas: number[][]): number | null {
  let mejor: { ang: number; d: number } | null = null
  for (const ang of [-Math.PI / 2, 0, Math.PI, Math.PI / 2]) {
    const cx = doc[0] + Math.cos(ang) * 0.6, cy = doc[1] + Math.sin(ang) * 0.6
    const d = Math.min(Infinity, ...personas.map((p) => Math.hypot(p[0] - cx, p[1] - cy)))
    if (!mejor || d > mejor.d) mejor = { ang, d }
  }
  return mejor && mejor.d >= 1.1 ? mejor.ang : null
}

interface ObjetoPlano { tipo: string; id?: string; x: number; y: number; rot?: number; z?: number }

/** Mesa, escritorio o mostrador debajo del punto (como mueble_debajo en construir.py), o null. */
export function mesaDebajo(objetos: ObjetoPlano[], x: number, y: number): ObjetoPlano | null {
  return objetos.find((o) => ALTO_TAPA[o.tipo] != null && Math.abs(o.x - x) < 0.7 && Math.abs(o.y - y) < 0.45) ?? null
}

/**
 * Los papeles a su lugar: sobre la mesa donde están, o sobre la más cercana del cuarto (corridos 20 cm del centro para
 * no quedar debajo de una computadora). Sin altura inventada: la da la mesa. Los que alguien lleva desde el principio
 * (`llevados`) no se tocan. Devuelve cuántos movió.
 */
export function papelesALaMesa(objetos: ObjetoPlano[], llevados: Set<string> = new Set()): number {
  let movidos = 0
  const mesas = objetos.filter((o) => ALTO_TAPA[o.tipo] != null)
  for (const o of objetos) {
    if (o.tipo !== 'documento' && o.tipo !== 'papeles') continue
    if (o.id && llevados.has(o.id)) continue
    const debajo = mesaDebajo(objetos, o.x, o.y)
    if (debajo) {
      if (o.tipo === 'documento') delete o.z
      else o.z = ALTO_TAPA[debajo.tipo] + 0.01
      continue
    }
    const cerca = mesas.map((m) => ({ m, d: Math.hypot(m.x - o.x, m.y - o.y) })).sort((a, b) => a.d - b.d)[0]
    if (!cerca) { delete o.z; continue }
    o.x = Math.round((cerca.m.x + 0.2) * 100) / 100
    o.y = Math.round((cerca.m.y - 0.1) * 100) / 100
    if (o.tipo === 'documento') delete o.z
    else o.z = ALTO_TAPA[cerca.m.tipo] + 0.01
    movidos++
  }
  return movidos
}
