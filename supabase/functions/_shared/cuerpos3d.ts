// Cuerpos sólidos del Escenario 3D (05/12/2026, pedido de Marco: «que respete la corporalidad de los objetos»; en el
// capítulo de la heladera Martín atravesaba muebles). Funciones puras que usa validarMundo3d (escenas3d-core.ts):
//
//   - HUELLA: lo que ocupa en el piso cada mueble u objeto (ancho en x, profundidad en y, en metros, sin girar).
//   - Obstáculos: rectángulos girados con su "rot"; una persona (radio ~0,3 m) no puede quedar adentro.
//   - acomodarPersonas: nadie queda parado adentro de un mueble ni encimado con otro.
//   - camino: A* en una grilla del piso, esquivando muebles y personas, y después recortado a tramos rectos (como
//     camina una persona: va derecho hasta donde puede y dobla). Devuelve los puntos de paso.
//   - DISTANCIA_GESTO: proxémica de las charlas (Hall): conversación a 1 a 1,6 m; dar la mano o entregar algo, al
//     alcance del brazo (0,8 m).
//   - objetosDeLaVoz: lo que nombra la voz (la heladera, la cama, el auto) y tiene que verse.
//
// Sin APIs de Deno: lo testea vitest (frontend/src/test/cuerpos3d.test.ts).

/** Ancho (x) y profundidad (y) en el piso, en metros, con rot 0. Lo que no está acá no estorba (cuadros, papeles…). */
export const HUELLA: Record<string, [number, number]> = {
  mesa: [1.8, 0.9], escritorio: [1.6, 0.8], silla: [0.5, 0.5], banco: [2.6, 0.55], estrado: [4, 2], estante: [1.6, 0.45],
  columna: [0.5, 0.5], lampara: [0.35, 0.35], planta: [0.6, 0.6], impresora: [0.7, 0.7], archivero: [0.45, 0.6],
  sofa: [2, 0.95], pizarra: [0.8, 0.5], mostrador: [1.7, 0.9], balanza: [1, 1], caja: [0.6, 0.6],
  heladera: [0.75, 0.72], cocina: [0.62, 0.62], lavarropas: [0.62, 0.62], televisor: [1.4, 0.45], cama: [1.5, 2.1],
  sillon: [0.9, 0.9], auto: [1.9, 4.1], arbol: [1.2, 1.2], grua: [0.9, 0.9], cartel: [1.6, 0.3],
}
/** Muebles donde una persona sentada puede estar encima o pegada. */
const ASIENTOS = ['silla', 'banco', 'sofa', 'sillon', 'cama']
/** Radio de una persona más un margen para que no roce (los modelos tienen hombros anchos y la cabeza grande). */
export const RADIO_PERSONA = 0.32
/** Paso humano tranquilo, en metros por segundo. */
export const PASO = 1.3

export interface Obstaculo { x: number; y: number; ancho: number; prof: number; rot: number; tipo: string; id?: string }
export interface Limites { x: number; y: number }

export function obstaculo(tipo: string, x: number, y: number, rot = 0, escala = 1, extra?: { frente?: number; huella?: [number, number] }): Obstaculo | null {
  if (tipo === 'edificio') return { x, y, ancho: (extra?.frente ?? 8) * escala, prof: 8 * escala, rot, tipo }
  const h = extra?.huella ?? HUELLA[tipo]
  if (!h) return null
  return { x, y, ancho: h[0] * escala, prof: h[1] * escala, rot, tipo }
}

/** ¿El punto cae adentro del obstáculo agrandado en `margen`? */
export function dentro(o: Obstaculo, px: number, py: number, margen = 0): boolean {
  const t = (o.rot * Math.PI) / 180
  const dx = px - o.x, dy = py - o.y
  const lx = Math.cos(t) * dx + Math.sin(t) * dy
  const ly = -Math.sin(t) * dx + Math.cos(t) * dy
  return Math.abs(lx) <= o.ancho / 2 + margen && Math.abs(ly) <= o.prof / 2 + margen
}

export interface Mapa {
  obstaculos: Obstaculo[]
  lim: Limites
  /** Otras personas (radio de una persona alrededor de cada una). */
  personas?: [number, number][]
  /** Separación mínima entre personas (centro a centro). */
  separacion?: number
  /** Obstáculos que no cuentan (los asientos para quien está sentado). */
  ignorar?: (o: Obstaculo) => boolean
}

export function libre(m: Mapa, x: number, y: number, margen = RADIO_PERSONA): boolean {
  if (Math.abs(x) > m.lim.x - margen || Math.abs(y) > m.lim.y - margen) return false
  for (const o of m.obstaculos) if (!m.ignorar?.(o) && dentro(o, x, y, margen)) return false
  const sep = m.separacion ?? 0.8
  for (const p of m.personas ?? []) if (Math.hypot(p[0] - x, p[1] - y) < sep) return false
  return true
}

/** El punto libre más cercano (en espiral de a 10 cm, hasta 4 m). Si no hay, el mismo. */
export function puntoLibre(m: Mapa, x: number, y: number, margen = RADIO_PERSONA): [number, number] {
  const r2 = (v: number) => Math.round(v * 100) / 100
  if (libre(m, x, y, margen)) return [r2(x), r2(y)]
  for (let r = 0.1; r <= 4; r += 0.1) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 0.1))
    let mejor: [number, number] | null = null
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 2 * Math.PI
      const q: [number, number] = [x + r * Math.cos(a), y + r * Math.sin(a)]
      if (libre(m, q[0], q[1], margen)) { mejor = q; break }
    }
    if (mejor) return [r2(mejor[0]), r2(mejor[1])]
  }
  return [r2(x), r2(y)]
}

/** ¿Se puede ir en línea recta de a a b sin chocar? (muestras cada 8 cm) */
export function rectaLibre(m: Mapa, a: [number, number], b: [number, number], margen = RADIO_PERSONA): boolean {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1])
  const n = Math.max(1, Math.ceil(l / 0.08))
  for (let k = 1; k <= n; k++) {
    const t = k / n
    if (!libre(m, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, margen)) return false
  }
  return true
}

/**
 * El camino de `desde` a `hasta` esquivando todo: A* en una grilla (20 cm adentro, 50 cm afuera) y después tramos
 * rectos. Devuelve los puntos de paso sin el de partida (el último es el destino), o null si no hay camino.
 * El punto de partida puede estar pegado a un mueble (la persona estaba sentada al escritorio): sale igual.
 */
export function camino(m: Mapa, desde: [number, number], hasta: [number, number], paso = 0.2): [number, number][] | null {
  if (rectaLibre(m, desde, hasta)) return [hasta]
  const nx = Math.max(2, Math.floor((2 * m.lim.x) / paso)), ny = Math.max(2, Math.floor((2 * m.lim.y) / paso))
  const celda = (p: [number, number]) => [
    Math.min(nx - 1, Math.max(0, Math.round((p[0] + m.lim.x) / paso))), Math.min(ny - 1, Math.max(0, Math.round((p[1] + m.lim.y) / paso))),
  ]
  const centro = (i: number, j: number): [number, number] => [-m.lim.x + i * paso, -m.lim.y + j * paso]
  const [si, sj] = celda(desde), [gi, gj] = celda(hasta)
  const idx = (i: number, j: number) => j * nx + i
  const bloqueada = new Map<number, boolean>()
  const ocupada = (i: number, j: number) => {
    const k = idx(i, j)
    let v = bloqueada.get(k)
    if (v === undefined) { const c = centro(i, j); v = !libre(m, c[0], c[1]); bloqueada.set(k, v) }
    return v
  }
  const g = new Map<number, number>([[idx(si, sj), 0]])
  const de = new Map<number, number>()
  const abiertos = new Monticulo()
  abiertos.push([Math.hypot(gi - si, gj - sj), si, sj])
  const cerrados = new Set<number>()
  let llego = false
  let vueltas = 0
  while (abiertos.size && vueltas++ < 80000) {
    const [, i, j] = abiertos.pop()!
    const k0 = idx(i, j)
    if (cerrados.has(k0)) continue
    cerrados.add(k0)
    if (i === gi && j === gj) { llego = true; break }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = i + di, b = j + dj
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue
      // La salida del lugar de partida y la llegada al destino no se bloquean (puede estar pegado a un mueble).
      const cerca = Math.hypot(a - si, b - sj) <= 2.5 || (a === gi && b === gj)
      if (!cerca && ocupada(a, b)) continue
      if (di && dj && !cerca && (ocupada(i + di, j) || ocupada(i, j + dj))) continue // sin cortar esquinas
      const k = idx(a, b)
      const ng = (g.get(k0) ?? 0) + Math.hypot(di, dj)
      if (ng < (g.get(k) ?? Infinity)) {
        g.set(k, ng)
        de.set(k, k0)
        abiertos.push([ng + Math.hypot(gi - a, gj - b), a, b])
      }
    }
  }
  if (!llego) return null
  const celdas: [number, number][] = []
  for (let k: number | undefined = idx(gi, gj); k !== undefined; k = de.get(k)) celdas.unshift(centro(k % nx, Math.floor(k / nx)))
  celdas[0] = desde
  celdas[celdas.length - 1] = hasta
  // Tramos rectos: desde cada punto, el más lejano que se ve sin chocar.
  const out: [number, number][] = []
  let actual = desde
  let k = 0
  while (k < celdas.length - 1) {
    let lejos = k + 1
    for (let s = celdas.length - 1; s > k + 1; s--) if (rectaLibre(m, actual, celdas[s])) { lejos = s; break }
    actual = celdas[lejos]
    out.push([Math.round(actual[0] * 100) / 100, Math.round(actual[1] * 100) / 100])
    k = lejos
  }
  return out
}

/** Montículo binario de [prioridad, i, j] (el menor arriba). */
class Monticulo {
  private a: [number, number, number][] = []
  get size() { return this.a.length }
  push(x: [number, number, number]) {
    const a = this.a
    a.push(x)
    let k = a.length - 1
    while (k > 0) {
      const p = (k - 1) >> 1
      if (a[p][0] <= a[k][0]) break
      ;[a[p], a[k]] = [a[k], a[p]]
      k = p
    }
  }
  pop(): [number, number, number] | undefined {
    const a = this.a
    if (!a.length) return undefined
    const top = a[0]
    const ult = a.pop()!
    if (a.length) {
      a[0] = ult
      let k = 0
      for (;;) {
        const l = 2 * k + 1, r = l + 1
        let m = k
        if (l < a.length && a[l][0] < a[m][0]) m = l
        if (r < a.length && a[r][0] < a[m][0]) m = r
        if (m === k) break
        ;[a[m], a[k]] = [a[k], a[m]]
        k = m
      }
    }
    return top
  }
}

export function largoDe(desde: [number, number], ruta: [number, number][]): number {
  let l = 0, p = desde
  for (const q of ruta) { l += Math.hypot(q[0] - p[0], q[1] - p[1]); p = q }
  return l
}

/** Distancia de cada gesto dirigido a otro: [mínima, ideal, máxima] (proxémica: social y al alcance del brazo). */
export const DISTANCIA_GESTO: Record<string, [number, number, number]> = {
  dar_la_mano: [0.7, 0.85, 1.05], entregar: [0.7, 0.9, 1.15],
  hablar: [0.75, 1.25, 2.0], negar: [0.75, 1.25, 2.2], asentir: [0.75, 1.25, 2.2], senalar: [0.9, 1.4, 3.0],
  gritar: [0.9, 1.3, 2.6], celebrar: [0.9, 1.3, 3.0], pensar: [0.9, 1.3, 3.0], cabizbajo: [0.9, 1.3, 3.0],
  golpear_mesa: [0.9, 1.4, 3.0], firmar: [0.8, 1.2, 3.0],
}

/** Personas que asientan: el sentado puede estar en su silla; nadie más adentro de un mueble ni encimado con otro. */
export function acomodarPersonas(
  personas: { id?: string; tipo: string; x: number; y: number }[], obstaculos: Obstaculo[], lim: Limites,
): void {
  const puestas: [number, number][] = []
  for (const p of personas) {
    const sentada = p.tipo === 'persona_sentada'
    const m: Mapa = { obstaculos, lim, personas: puestas, separacion: 0.75, ignorar: sentada ? (o) => ASIENTOS.includes(o.tipo) || o.tipo === 'escritorio' || o.tipo === 'mesa' : undefined }
    // Al sentado se le perdona el escritorio o la mesa (está sentado a ella) pero se lo deja con el cuerpo afuera.
    const [x, y] = puntoLibre(m, p.x, p.y, sentada ? 0.2 : RADIO_PERSONA)
    p.x = x
    p.y = y
    puestas.push([x, y])
  }
}

/** Lo que nombra la voz y tiene que verse en el lugar (si el director no lo puso). */
export const OBJETOS_DE_LA_VOZ: [RegExp, string][] = [
  [/\bheladeras?\b/i, 'heladera'], [/\blavarropas\b/i, 'lavarropas'], [/\b(hornallas?|horno|anafe)\b/i, 'cocina'],
  [/\b(tele|televisor|televisi[oó]n|smart ?tv)\b/i, 'televisor'], [/\bcamas?\b/i, 'cama'], [/\bsill[oó]n\b/i, 'sillon'],
  [/\b(notebook|laptop|computadora port[aá]til)\b/i, 'notebook'],
  // Ni «auto» (en un texto jurídico, «los autos» es el expediente) ni «caja» (caja de ahorro, de jubilaciones).
]
export function objetosDeLaVoz(locuciones: string[]): string[] {
  const texto = locuciones.join(' ')
  return [...new Set(OBJETOS_DE_LA_VOZ.filter(([re]) => re.test(texto)).map(([, t]) => t))]
}

/**
 * Dónde poner un objeto que nombra la voz: contra la pared más cercana al protagonista si queda a menos de 2,5 m (de
 * frente al cuarto); si no, a un costado del protagonista, a la vista. Devuelve x, y y rot, o null si no entra.
 */
export function lugarParaObjeto(
  tipo: string, prota: [number, number], obstaculos: Obstaculo[], lim: Limites, personas: [number, number][], afuera = false,
  huellaPropia?: [number, number],
): { x: number; y: number; rot: number } | null {
  const h = huellaPropia ?? HUELLA[tipo] ?? [0.6, 0.6]
  const entra = (x: number, y: number, rot: number) => {
    const o = { x, y, ancho: h[0], prof: h[1], rot, tipo }
    const giro = Math.abs(Math.sin((rot * Math.PI) / 180)) > 0.5
    const [ax, ay] = giro ? [o.prof / 2, o.ancho / 2] : [o.ancho / 2, o.prof / 2]
    if (Math.abs(x) + ax > lim.x || Math.abs(y) + ay > lim.y) return false
    for (const ob of obstaculos) {
      const [bx, by] = Math.abs(Math.sin((ob.rot * Math.PI) / 180)) > 0.5 ? [ob.prof / 2, ob.ancho / 2] : [ob.ancho / 2, ob.prof / 2]
      if (Math.abs(ob.x - x) < ax + bx + 0.1 && Math.abs(ob.y - y) < ay + by + 0.1) return false
    }
    for (const p of personas) if (Math.abs(p[0] - x) < ax + 0.45 && Math.abs(p[1] - y) < ay + 0.45) return false
    return true
  }
  const cands: { x: number; y: number; rot: number; d: number }[] = []
  if (!afuera) {
    for (let s = -lim.x + h[0] / 2; s <= lim.x - h[0] / 2; s += 0.25) cands.push({ x: s, y: lim.y - h[1] / 2 - 0.05, rot: 0, d: 0 })
    for (let s = -lim.y + h[0] / 2; s <= lim.y - h[0] / 2; s += 0.25) {
      cands.push({ x: -lim.x + h[1] / 2 + 0.05, y: s, rot: 90, d: 0 })
      cands.push({ x: lim.x - h[1] / 2 - 0.05, y: s, rot: -90, d: 0 })
    }
  }
  for (const c of cands) c.d = Math.hypot(c.x - prota[0], c.y - prota[1])
  const pared = cands.filter((c) => c.d >= 1.0 && c.d <= 2.5 && entra(c.x, c.y, c.rot)).sort((a, b) => a.d - b.d)[0]
  if (pared) return { x: Math.round(pared.x * 100) / 100, y: Math.round(pared.y * 100) / 100, rot: pared.rot }
  // Al costado del protagonista, a la vista de la cámara (que está al sur).
  const lado = h[0] / 2 + 0.6
  for (const dx of [lado, -lado, lado + 0.5, -(lado + 0.5)]) {
    for (const dy of [0.3, 0.8, 0]) {
      const x = prota[0] + dx, y = prota[1] + dy
      if (entra(x, y, 0)) return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, rot: 0 }
    }
  }
  return null
}
