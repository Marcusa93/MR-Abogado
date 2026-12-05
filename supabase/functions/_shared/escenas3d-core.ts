// Escenas 3D de guía (universo «Escenario», constitución audiovisual art. 4, fase 3): por cada escena del guion la IA
// describe un espacio en JSON (lugar, objetos conocidos, luz y un movimiento de cámara) y la VPS lo arma en Blender
// (vps/escenas-3d/construir.py), que saca el cuadro inicial y el final en gris. Después un modelo de imágenes los viste
// con el estilo y Veo anima entre los dos: el espacio, el encuadre y el recorrido quedan fijos y no los inventa la IA
// de video.
//
// La IA nunca escribe Python: solo este JSON, que acá se valida contra listas cerradas y se acota al tamaño del lugar.
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/escenas3d.test.ts.

export const LUGARES_3D = ['tribunal', 'oficina', 'biblioteca', 'sala', 'espera', 'galeria', 'obra'] as const
export type Lugar3d = typeof LUGARES_3D[number]

export const OBJETOS_3D = [
  'mesa', 'silla', 'banco', 'estrado', 'estante', 'cuadro', 'ventana', 'puerta', 'columna', 'papeles', 'lampara',
  'persona', 'grua', 'edificio', 'caja',
] as const
export type Objeto3dTipo = typeof OBJETOS_3D[number]

const EN_PARED: Objeto3dTipo[] = ['cuadro', 'ventana', 'puerta', 'estante']
const PAREDES = ['norte', 'oeste', 'este'] as const
const LUCES = ['dia', 'tarde', 'interior'] as const
export const MOVIMIENTOS = ['dolly_in', 'dolly_out', 'travelling', 'grua', 'paneo'] as const
export type Movimiento = typeof MOVIMIENTOS[number]

export interface Objeto3d {
  tipo: Objeto3dTipo
  x: number
  y: number
  rot?: number
  escala?: number
  pared?: typeof PAREDES[number]
  z?: number
  cantidad?: number
  pisos?: number
  frente?: number
}

export interface Escena3d {
  lugar: Lugar3d
  ancho: number
  largo: number
  alto: number
  luz: typeof LUCES[number]
  objetos: Objeto3d[]
  camara: { desde: number[]; hacia: number[]; hasta: number[]; hacia_final: number[]; lente: number }
  movimiento: Movimiento
  /** Cómo se ve vestida la escena (inglés, para el modelo de imágenes): materiales, colores, luz. Sin texto ni gente. */
  aspecto: string
  muestras?: number
}

/** Cuánto mide cada lugar si la IA no lo dice (ancho, largo, alto en metros). */
const MEDIDAS: Record<Lugar3d, [number, number, number]> = {
  tribunal: [10, 14, 4.5], oficina: [5, 6, 2.8], biblioteca: [8, 12, 4.2], sala: [6, 8, 3], espera: [7, 9, 3],
  galeria: [6, 16, 4], obra: [30, 40, 20],
}

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : def
}
const punto = (v: unknown, def: number[], lim: { x: number; y: number; zMin: number; zMax: number }) => {
  const a = Array.isArray(v) ? v : []
  return [num(a[0], def[0], -lim.x, lim.x), num(a[1], def[1], -lim.y, lim.y), num(a[2], def[2], lim.zMin, lim.zMax)]
}
const sinTexto = (s: string) => s.replace(/\s+/g, ' ').trim()

/**
 * Valida y acota una escena escrita por la IA. Lo que no está en las listas se descarta; los números se llevan al
 * tamaño del lugar; la cámara queda adentro del cuarto y con un recorrido que se note. Devuelve null si no sirve.
 */
export function validarEscena3d(crudo: unknown): Escena3d | null {
  if (!crudo || typeof crudo !== 'object') return null
  const e = crudo as Record<string, unknown>
  const lugar = (LUGARES_3D as readonly string[]).includes(String(e.lugar)) ? e.lugar as Lugar3d : null
  if (!lugar) return null
  const [anchoD, largoD, altoD] = MEDIDAS[lugar]
  const afuera = lugar === 'obra'
  const ancho = num(e.ancho, anchoD, 3, afuera ? 60 : 20)
  const largo = num(e.largo, largoD, 3, afuera ? 80 : 30)
  const alto = num(e.alto, altoD, 2.4, afuera ? 40 : 8)
  const limX = ancho / 2 - 0.3
  const limY = largo / 2 - 0.3

  const objetos: Objeto3d[] = []
  for (const o of Array.isArray(e.objetos) ? e.objetos.slice(0, 40) : []) {
    if (!o || typeof o !== 'object') continue
    const r = o as Record<string, unknown>
    if (!(OBJETOS_3D as readonly string[]).includes(String(r.tipo))) continue
    const tipo = r.tipo as Objeto3dTipo
    if ((tipo === 'grua' || tipo === 'edificio') && !afuera) continue
    const obj: Objeto3d = { tipo, x: num(r.x, 0, -limX, limX), y: num(r.y, 0, -limY, limY) }
    if (r.rot != null) obj.rot = num(r.rot, 0, -180, 180)
    if (r.escala != null) obj.escala = num(r.escala, 1, 0.5, 2)
    if (EN_PARED.includes(tipo) && (PAREDES as readonly string[]).includes(String(r.pared)) && !afuera) {
      obj.pared = r.pared as Objeto3d['pared']
      // En las paredes laterales, "x" es la posición en profundidad.
      if (obj.pared !== 'norte') obj.x = num(r.x, 0, -limY, limY)
    }
    if (r.z != null && (tipo === 'cuadro' || tipo === 'papeles' || tipo === 'lampara')) obj.z = num(r.z, 1, 0.3, alto - 0.3)
    if (tipo === 'papeles') obj.cantidad = num(r.cantidad, 3, 1, 8)
    if (tipo === 'edificio') { obj.pisos = num(r.pisos, 4, 1, 12); obj.frente = num(r.frente, 8, 4, 20) }
    objetos.push(obj)
  }
  if (!objetos.length) return null

  const c = (e.camara && typeof e.camara === 'object' ? e.camara : {}) as Record<string, unknown>
  const lim = { x: limX, y: limY, zMin: 0.4, zMax: afuera ? 30 : alto - 0.3 }
  const desde = punto(c.desde, [0, -largo / 2 + 1, 1.6], lim)
  const hacia = punto(c.hacia, [0, largo / 2, 1.4], { ...lim, x: ancho, y: largo, zMin: 0 })
  const hasta = punto(c.hasta, desde, lim)
  const haciaFinal = punto(c.hacia_final, hacia, { ...lim, x: ancho, y: largo, zMin: 0 })
  // Que el recorrido se note: si la cámara casi no se mueve ni gira, un acercamiento de un metro y medio.
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  if (dist(desde, hasta) < 0.3 && dist(hacia, haciaFinal) < 0.5) {
    const dir = [hacia[0] - desde[0], hacia[1] - desde[1], hacia[2] - desde[2]]
    const l = Math.hypot(...dir) || 1
    hasta.splice(0, 3, ...punto(desde.map((v, i) => v + (dir[i] / l) * 1.5), desde, lim))
  }
  const movimiento = (MOVIMIENTOS as readonly string[]).includes(String(e.movimiento)) ? e.movimiento as Movimiento : 'dolly_in'
  const aspecto = sinTexto(String(e.aspecto ?? '')).slice(0, 400)

  return {
    lugar, ancho, largo, alto,
    luz: (LUCES as readonly string[]).includes(String(e.luz)) ? e.luz as Escena3d['luz'] : (afuera ? 'tarde' : 'interior'),
    objetos,
    camara: { desde, hacia, hasta, hacia_final: haciaFinal, lente: num(c.lente, 28, 16, 85) },
    movimiento,
    aspecto: aspecto || 'warm natural light, realistic materials, wood and plaster',
  }
}

/** Valida la respuesta entera de la IA ({ escenas: [...] }): una escena 3D por escena del guion, en orden. */
export function validarEscenas3d(crudo: string | null, cantidad: number): (Escena3d | null)[] | null {
  if (!crudo) return null
  let j: unknown
  try { j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return null }
  const lista = Array.isArray(j) ? j : (j as { escenas?: unknown[] })?.escenas
  if (!Array.isArray(lista)) return null
  const salida = Array.from({ length: cantidad }, (_, i) => validarEscena3d(lista[i]))
  return salida.some(Boolean) ? salida : null
}

const MOVIMIENTO_EN: Record<Movimiento, string> = {
  dolly_in: 'a slow continuous dolly-in toward the subject',
  dolly_out: 'a slow continuous dolly-out revealing the space',
  travelling: 'a slow lateral tracking shot',
  grua: 'a slow crane move rising over the space',
  paneo: 'a slow pan across the space',
}

/** Para el modelo de imágenes: vestir el render gris sin mover nada. */
export function pedidoVestir(e: Escena3d, estilo: string, final = false): string {
  return [
    `Restyle this grey 3D blockout render into a finished frame: ${estilo}.`,
    `Scene: ${e.aspecto}.`,
    'Keep EXACTLY the same camera angle, perspective, lens, room layout and the position and size of every object.',
    'Simple grey boxes become the real objects they stand for (benches, desks, shelves with books, framed paintings, windows, doors).',
    'Grey mannequins become people seen from behind or far away, with no recognizable faces.',
    'No text, no letters, no logos, no watermarks.',
    final ? 'This is the last frame of the same shot as the second image: match its materials, colors and lighting exactly.' : '',
  ].filter(Boolean).join(' ')
}

/** Para Veo: el movimiento de cámara entre el primer y el último cuadro, sin cortes. */
export function pedidoMovimiento(e: Escena3d, escena: string): string {
  return `${escena.trim().slice(0, 300)}. Camera: ${MOVIMIENTO_EN[e.movimiento]}, smooth and steady, from the first frame to the last frame. ` +
    'Keep the same space, style, colors and lighting. Subtle ambient motion only (dust in the light, small movements of people in the background). ' +
    'No text, no letters, no scene cuts, no new objects.'
}

export const ESCENA3D_SYSTEM = `Sos director de fotografía. Para cada escena de un video corto de un estudio jurídico
describís un espacio 3D simple que después se arma en Blender y se filma con UN movimiento de cámara.

Coordenadas en metros: x de izquierda a derecha (0 al centro), y en profundidad (la pared del fondo, "norte", está en
y = largo/2; la entrada en y = -largo/2), z hacia arriba (0 es el piso). Las paredes laterales son "oeste" (x negativo) y
"este" (x positivo). Los objetos se apoyan solos en el piso; "rot" gira en grados sobre el eje vertical.

Lugares: tribunal, oficina, biblioteca, sala, espera, galeria, obra (exterior, con grua y edificio).
Objetos: mesa, silla, banco (largo, de tribunal o de espera), estrado, estante (con libros), cuadro, ventana, puerta
(los cuatro con "pared": norte | oeste | este; en la pared norte "x" es la posición a lo largo de la pared, en oeste y
este "x" es la posición en profundidad), columna, papeles (con "z" = altura de la mesa, 0.79), lampara (con "z"),
persona (maniquí sin cara: siempre lejos o de espaldas), grua, edificio (solo en obra, con "pisos" y "frente"), caja.

Cámara: "desde" y "hacia" (punto que mira) al empezar; "hasta" y "hacia_final" al terminar; "lente" en mm (24 a 35
para espacios, 50 para detalles). Altura de los ojos: 1.5 a 1.7. "movimiento": dolly_in | dolly_out | travelling |
grua | paneo. Uno solo por escena, que se note y que sea lento (de 1 a 4 metros de recorrido).
"aspecto": en inglés, materiales, colores y luz del lugar ya terminado (sin texto, sin gente en primer plano).

Reglas: de 6 a 20 objetos por escena, ordenados con sentido (bancos en filas mirando al estrado, estantes contra las
paredes); nada en el camino de la cámara; escenas distintas entre sí pero del mismo mundo (si dos escenas pasan en el
mismo lugar, mismas medidas y mismos objetos, otra cámara).

Respondé SOLO JSON: {"escenas":[{"lugar":"tribunal","ancho":10,"largo":14,"alto":4.5,"luz":"interior",
"objetos":[{"tipo":"estrado","x":0,"y":5.5},{"tipo":"banco","x":-2,"y":-1},{"tipo":"cuadro","pared":"norte","x":-3,"z":2.2}],
"camara":{"desde":[0,-6,1.6],"hacia":[0,6,1.4],"hasta":[0,-1,1.6],"hacia_final":[0,6,1.5],"lente":28},
"movimiento":"dolly_in","aspecto":"courtroom with dark walnut benches, cream plaster walls, warm afternoon light through tall windows"}]}
Una entrada por escena, en el mismo orden.`
