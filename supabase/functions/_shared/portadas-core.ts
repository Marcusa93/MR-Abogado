// El orden visual del feed (24/12/2026, Marco: «quiero un feed ordenado»): las portadas se alternan, una con imagen y
// una azul plena, como un tablero. Con tres columnas alcanza con que nunca haya dos iguales seguidas, sin contar piezas
// por semana ni columnas: si un día falta algo, la siguiente cambia de cara. Puro: lo testea vitest.

export type Cara = 'imagen' | 'azul'
export interface PiezaCara {
  id: string
  /** La cara que le toca por lo que es: Martín y Marco, imagen; lo demás, azul. */
  natural: Cara
  /** La que tiene puesta hoy. */
  actual: Cara
  /** Tiene hecha la otra portada y todavía no salió. */
  puedeCambiar: boolean
}

export const otraCara = (c: Cara): Cara => (c === 'imagen' ? 'azul' : 'imagen')

/** La cara de una pieza sin dato guardado. */
export function caraNatural(p: { formato?: string | null; serie?: string | null; deMarco?: boolean }): Cara {
  return p.formato !== 'carrusel' && p.formato !== 'publicacion' && (p.serie === 'martin' || p.deMarco) ? 'imagen' : 'azul'
}

/**
 * La cara de cada pieza, de la más vieja a la más nueva, con la menor cantidad de iguales seguidas; a igualdad, la que
 * cambia menos piezas de su cara natural.
 */
export function elegirCaras(piezas: PiezaCara[]): Cara[] {
  const CARAS: Cara[] = ['imagen', 'azul']
  const costos: Record<Cara, number>[] = []
  const previas: Record<Cara, Cara>[] = []
  piezas.forEach((p, i) => {
    const costo = {} as Record<Cara, number>
    const previa = {} as Record<Cara, Cara>
    for (const c of CARAS) {
      const propio = !p.puedeCambiar && c !== p.actual ? Infinity : p.puedeCambiar && c !== p.natural ? 1 : 0
      if (i === 0) { costo[c] = propio; previa[c] = c; continue }
      const desde = (d: Cara) => costos[i - 1][d] + (d === c ? 100 : 0)
      const mejor = desde(otraCara(c)) <= desde(c) ? otraCara(c) : c
      costo[c] = desde(mejor) + propio
      previa[c] = mejor
    }
    costos.push(costo)
    previas.push(previa)
  })
  if (!piezas.length) return []
  const n = piezas.length - 1
  const out: Cara[] = new Array(piezas.length)
  out[n] = costos[n].imagen < costos[n].azul ? 'imagen' : 'azul'
  for (let i = n; i > 0; i--) out[i - 1] = previas[i][out[i]]
  return out
}
