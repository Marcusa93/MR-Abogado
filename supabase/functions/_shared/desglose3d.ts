// Desglose de la historia para el Escenario 3D (05/12/2026, pedido de Marco: «siempre debe representarse las cosas que
// dice la historia y fabricarlas»; «compró una heladera, entra con la caja al departamento, la saca de la caja y ve que
// está rota. Un accidente. Lo que fuere debe estar representado»).
//
// Antes del director, una IA liviana lee el guion y lista, escena por escena, lo que TIENE que verse: los objetos que
// nombra o que la acción necesita, y las acciones físicas (quién hace qué con qué). El director lo recibe como
// obligatorio y validarMundo3d (escenas3d-core.ts) agrega lo que falte. Lo que no tiene modelo se fabrica con piezas
// simples (cajas, cilindros y esferas), siempre como lista cerrada de números: nunca código.
//
// Sin APIs de Deno: lo testea vitest (frontend/src/test/desglose3d.test.ts).

export const FORMAS_PIEZA = ['caja', 'cil', 'bola'] as const
/** Una pieza de un objeto fabricado: centro (x, y, z desde el piso) y medidas en metros; frente hacia -y. */
export interface Pieza3d { forma: typeof FORMAS_PIEZA[number]; x: number; y: number; z: number; an: number; pr: number; al: number; color: string }

/** Lo que una persona hace en la historia y tiene que verse (lista cerrada). */
export const ACCIONES_HISTORIA = [
  'entrar', 'llevar', 'abrir', 'desembalar', 'romper', 'caer', 'chocar', 'entregar', 'firmar', 'dar_la_mano', 'hablar',
  'gritar', 'mirar', 'celebrar',
] as const
export type AccionHistoria = typeof ACCIONES_HISTORIA[number]

export interface ObjetoHistoria {
  /** Un tipo de la lista del Escenario, o "libre" si no hay (se fabrica con "piezas"). */
  tipo: string
  /** Cómo lo llama la historia («la heladera», «el microondas»). */
  nombre: string
  /** Llega embalado: se ve en su caja hasta que lo sacan. */
  en_caja?: boolean
  /** Solo para "libre": cómo se arma. */
  piezas?: Pieza3d[]
}
export interface AccionDesglose { quien: string; accion: AccionHistoria; objeto?: string; a?: string }
export interface EscenaDesglose { objetos: ObjetoHistoria[]; acciones: AccionDesglose[] }

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : def
}
const nombreSeguro = (v: unknown) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]/g, '').trim().replace(/\s+/g, '_').slice(0, 20)

/** Piezas de un objeto fabricado: hasta 16, cada una de 2 cm a 3 m, a menos de 2 m del centro; colores de la lista. */
export function validarPiezas(crudo: unknown, colores: readonly string[]): Pieza3d[] {
  const out: Pieza3d[] = []
  for (const p of Array.isArray(crudo) ? crudo.slice(0, 16) : []) {
    if (!p || typeof p !== 'object') continue
    const r = p as Record<string, unknown>
    const forma = (FORMAS_PIEZA as readonly string[]).includes(String(r.forma)) ? r.forma as Pieza3d['forma'] : 'caja'
    const an = num(r.an, 0.3, 0.02, 3), pr = num(r.pr, 0.3, 0.02, 3), al = num(r.al, 0.3, 0.02, 3)
    out.push({
      forma, an, pr, al,
      x: num(r.x, 0, -2, 2), y: num(r.y, 0, -2, 2), z: num(r.z, al / 2, 0, 3.5),
      color: colores.includes(String(r.color)) ? String(r.color) : 'gris',
    })
  }
  return out
}

/** Lo que ocupa en el piso un objeto fabricado (ancho en x, profundidad en y). */
export function huellaPiezas(piezas: Pieza3d[]): [number, number] {
  if (!piezas.length) return [0.5, 0.5]
  const xs = piezas.flatMap((p) => [p.x - p.an / 2, p.x + p.an / 2]), ys = piezas.flatMap((p) => [p.y - p.pr / 2, p.y + p.pr / 2])
  return [Math.max(0.1, Math.max(...xs) - Math.min(...xs)), Math.max(0.1, Math.max(...ys) - Math.min(...ys))]
}
export function altoPiezas(piezas: Pieza3d[]): number {
  return piezas.length ? Math.max(...piezas.map((p) => p.z + p.al / 2)) : 0.5
}

/** Lee la respuesta de la IA: una entrada por escena (las que faltan quedan vacías). */
export function leerDesglose(crudo: string | null, escenas: number, tipos: readonly string[], colores: readonly string[]): EscenaDesglose[] | null {
  if (!crudo) return null
  let j: unknown
  try { j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, '')) } catch { return null }
  const lista = Array.isArray((j as { escenas?: unknown })?.escenas) ? (j as { escenas: unknown[] }).escenas : null
  if (!lista) return null
  const out: EscenaDesglose[] = []
  for (let i = 0; i < escenas; i++) {
    const e = (lista[i] && typeof lista[i] === 'object' ? lista[i] : {}) as Record<string, unknown>
    const objetos: ObjetoHistoria[] = []
    for (const o of Array.isArray(e.objetos) ? e.objetos.slice(0, 6) : []) {
      const r = (o ?? {}) as Record<string, unknown>
      const nombre = nombreSeguro(r.nombre ?? r.tipo)
      if (!nombre) continue
      const tipo = tipos.includes(String(r.tipo)) ? String(r.tipo) : 'libre'
      if (tipo === 'persona' || tipo === 'persona_sentada') continue
      const ob: ObjetoHistoria = { tipo, nombre }
      if (r.en_caja === true) ob.en_caja = true
      if (tipo === 'libre') {
        const piezas = validarPiezas(r.piezas, colores)
        if (!piezas.length) continue
        ob.piezas = piezas
      }
      objetos.push(ob)
    }
    const acciones: AccionDesglose[] = []
    for (const a of Array.isArray(e.acciones) ? e.acciones.slice(0, 6) : []) {
      const r = (a ?? {}) as Record<string, unknown>
      const accion = (ACCIONES_HISTORIA as readonly string[]).includes(String(r.accion)) ? r.accion as AccionHistoria : undefined
      const quien = nombreSeguro(r.quien) || 'protagonista'
      if (!accion) continue
      const x: AccionDesglose = { quien, accion }
      const objeto = nombreSeguro(r.objeto)
      if (objeto) x.objeto = objeto
      const otro = nombreSeguro(r.a)
      if (otro) x.a = otro
      acciones.push(x)
    }
    out.push({ objetos, acciones })
  }
  return out
}

/** El desglose como texto para el director: lo que cada toma tiene que mostrar sí o sí. */
export function textoDesglose(d: EscenaDesglose[]): string {
  return d.map((e, i) => {
    const obj = e.objetos.map((o) => `${o.nombre}${o.tipo !== o.nombre && o.tipo !== 'libre' ? ` (${o.tipo})` : ''}${o.tipo === 'libre' ? ' (libre, con las piezas del desglose)' : ''}${o.en_caja ? ' EN SU CAJA' : ''}`)
    const acc = e.acciones.map((a) => `${a.quien} ${a.accion}${a.objeto ? ` ${a.objeto}` : ''}${a.a ? ` → ${a.a}` : ''}`)
    return `Escena ${i + 1}: ${[obj.length ? `se ve ${obj.join(', ')}` : '', acc.length ? `pasa: ${acc.join('; ')}` : ''].filter(Boolean).join(' · ') || '—'}`
  }).join('\n')
}

export const DESGLOSE_SYSTEM = `Leés el guion de un video corto animado en 3D (una maqueta low-poly con personajes) y
listás, escena por escena, lo que TIENE que verse para que la historia se entienda sin sonido. Nada que el guion no
diga o no necesite: si dice «compró una heladera, entró con la caja al departamento, la sacó y vio que estaba rota»,
se ve la heladera en su caja, la persona entrando con la caja, la caja que se abre y la heladera rota. Si hay un
accidente, se ve el accidente (el choque de los autos, la caída de la persona).

Respondé SOLO JSON: {"escenas":[{"objetos":[...],"acciones":[...]}, ...]}, una entrada por escena, en orden.

"objetos" (hasta 6 por escena; solo cosas físicas que se ven y se pueden tocar, no personas, lugares ni ideas: «la consulta virtual», «la garantía» o «el comercio» no son objetos): { "tipo", "nombre", "en_caja"?: true, "piezas"? }.
- "tipo": uno de la lista que recibís si alguno sirve; si no, "libre".
- "nombre": cómo lo llama la historia, una o dos palabras («heladera», «microondas», «bicicleta»).
- "en_caja": true si llega embalado y lo sacan de la caja en la historia.
- "piezas" (solo con "libre", de 3 a 16): el objeto armado con formas simples, como un juguete de madera, a escala
  real en metros. Cada pieza: { "forma": caja | cil | bola, "x", "y", "z" (centro; z desde el piso), "an", "pr", "al"
  (ancho, profundidad y alto), "color" de la lista }. El frente mira hacia -y. Un microondas: una caja blanca de
  0,5 × 0,38 × 0,3 sobre la mesada, con una ventana negra adelante y una perilla gris. Que se reconozca.

"acciones" (hasta 6 por escena; las físicas que cuenta la voz): { "quien", "accion", "objeto"?, "a"? }.
- "quien": "protagonista", "abogado" o el rol de la persona («jefe», «vendedor», «chofer»).
- "accion": entrar (llega al lugar por la puerta) | llevar (lleva el objeto o su caja) | abrir (la heladera, la caja)
  | desembalar (lo saca de la caja) | romper (el objeto está roto o se rompe: echa humo, gotea, no anda) | caer (la
  persona o el objeto se cae) | chocar (un auto contra otro auto o contra una persona: "a") | entregar | firmar |
  dar_la_mano | hablar | gritar | mirar (mira el objeto) | celebrar.
- "objeto": el nombre del objeto de la acción; "a": a quién (otra persona u otro auto).
Un objeto roto se lista también en "objetos".`
