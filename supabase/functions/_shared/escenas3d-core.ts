// Mundo low-poly del universo «Escenario» (constitución audiovisual art. 4, fase 3): la IA describe UN lugar 3D para
// todo el video (objetos de bloques, personajes sin rasgos, carteles) y una toma por escena del guion, con su
// movimiento de cámara, acciones sobre los objetos (aparecer, subir, partir, inclinar…) y etiquetas. La VPS lo arma y
// lo renderiza entero en Blender (vps/escenas-3d/construir.py, pieza 'escenario'): sin IA de imagen ni de video, así
// que cada toma se parece a la anterior y no se inventa nada.
//
// La IA nunca escribe Python: solo este JSON, que acá se valida contra listas cerradas y se acota al tamaño del lugar.
// Las etiquetas solo pueden mostrar cifras que se dicen en esa escena.
// Sin APIs de Deno: lo testea vitest desde frontend/src/test/escenas3d.test.ts.

export const LUGARES_3D = ['tribunal', 'oficina', 'estudio', 'biblioteca', 'sala', 'espera', 'calle', 'obra'] as const
export type Lugar3d = typeof LUGARES_3D[number]
const AFUERA: Lugar3d[] = ['calle', 'obra']

const OBJETOS_ADENTRO = [
  'mesa', 'escritorio', 'silla', 'banco', 'estrado', 'estante', 'cuadro', 'ventana', 'puerta', 'cartel_pared', 'columna',
  'lampara', 'planta',
] as const
const OBJETOS_AFUERA = ['calle', 'edificio', 'grua', 'auto', 'arbol', 'cartel'] as const
const OBJETOS_TODOS = ['persona', 'persona_sentada', 'papeles', 'documento', 'balanza', 'moneda', 'martillo', 'caja'] as const
export const OBJETOS_3D = [...OBJETOS_ADENTRO, ...OBJETOS_AFUERA, ...OBJETOS_TODOS] as const
export type Objeto3dTipo = typeof OBJETOS_3D[number]

/** Los mismos nombres que COLORES en construir.py. */
export const COLORES_3D = [
  'navy', 'azul', 'celeste', 'mostaza', 'naranja', 'rojo', 'bordo', 'verde', 'oliva', 'gris', 'gris_claro', 'blanco',
  'crema', 'arena', 'madera', 'madera_oscura', 'negro', 'dorado', 'violeta', 'rosa',
] as const
export const ACCIONES_3D = ['aparecer', 'desaparecer', 'subir', 'bajar', 'mover', 'girar', 'saltar', 'inclinar', 'partir'] as const

export const PLANOS_3D = ['general', 'medio', 'primer_plano', 'detalle'] as const
export const LADOS_3D = ['frente', 'izquierda', 'derecha'] as const
export const MOVIMIENTOS_3D = ['acercar', 'alejar', 'lateral', 'subir', 'orbitar'] as const

/** Distancia, altura de la cámara, altura a la que mira y lente de cada plano (sujeto de 1,9 m). */
const PLANO: Record<typeof PLANOS_3D[number], { dist: number; alto: number; mira: number; lente: number }> = {
  general: { dist: 4.8, alto: 1.9, mira: 1.15, lente: 28 },
  medio: { dist: 3.1, alto: 1.45, mira: 1.3, lente: 35 },
  primer_plano: { dist: 2.4, alto: 1.6, mira: 1.5, lente: 50 },
  detalle: { dist: 1.5, alto: 1.25, mira: 0.95, lente: 50 },
}

/**
 * Cámara de un plano: se para frente al sujeto (o a 35° de un lado), a la distancia del plano, y hace un solo
 * movimiento. El frente de cada objeto mira a -y; con "rot" (grados) gira en el sentido de las agujas al revés.
 */
export function camaraDePlano(
  sujeto: { x: number; y: number; rot?: number; tipo?: string; z?: number; escala?: number },
  plano: typeof PLANOS_3D[number], lado: typeof LADOS_3D[number], mov: typeof MOVIMIENTOS_3D[number],
  factor = 1,
): Camara3d {
  const p = { ...PLANO[plano] }
  // Si no entra en el cuarto: más cerca y con un lente más abierto, para que el encuadre sea parecido.
  // Un objeto grande (balanza de escala 1,4) se toma de proporcionalmente más lejos.
  p.dist *= factor * Math.max(1, Math.min(2, sujeto.escala ?? 1))
  p.lente = Math.max(18, Math.round(p.lente * factor))
  if (sujeto.z != null) { p.mira = sujeto.z; p.alto = Math.max(p.alto, sujeto.z - 0.1) }
  if (sujeto.tipo === 'edificio') { p.dist *= 2.6; p.alto += 1.5; p.mira += 3 }
  if (sujeto.tipo === 'persona_sentada') { p.alto -= 0.35; p.mira -= 0.35 }
  const base = ((sujeto.rot ?? 0) * Math.PI) / 180 + (lado === 'izquierda' ? -0.6 : lado === 'derecha' ? 0.6 : 0)
  const punto = (ang: number, dist: number, alto: number) =>
    [sujeto.x + Math.sin(ang) * dist, sujeto.y - Math.cos(ang) * dist, alto]
  const mira = [sujeto.x, sujeto.y, p.mira]
  let a0 = base, a1 = base, d0 = p.dist, d1 = p.dist, h0 = p.alto, h1 = p.alto
  if (mov === 'acercar') { d0 = p.dist * 1.35; d1 = p.dist * 0.92 }
  else if (mov === 'alejar') { d0 = p.dist * 0.92; d1 = p.dist * 1.35 }
  else if (mov === 'lateral') { a0 = base - 0.22; a1 = base + 0.22 }
  else if (mov === 'orbitar') { a0 = base - 0.45; a1 = base + 0.45 }
  else if (mov === 'subir') { h1 = p.alto + 1.1 }
  return {
    desde: punto(a0, d0, h0), hacia: mira, hasta: punto(a1, d1, h1),
    hacia_final: [mira[0], mira[1], mira[2] + (mov === 'subir' ? 0.25 : 0)], lente: p.lente,
  }
}

/**
 * A qué altura mirar un objeto en un plano (el centro de lo que se ve, como lo arma construir.py): los papeles, las
 * monedas y el martillo van sobre la mesa (0,79 m), el documento es un cartel parado y la balanza crece con la escala.
 * Personas y edificios: sin altura (la pone el plano).
 */
export function alturaMira(o: { tipo: string; z?: number; escala?: number }): number | undefined {
  const e = o.escala ?? 1
  switch (o.tipo) {
    case 'papeles': case 'moneda': case 'martillo': return (o.z ?? 0.79) + 0.06
    case 'documento': return (o.z ?? 0) + 0.55 * e
    case 'balanza': return 1.3 * e // mide 1,9 m: platos a 0,9 y cruz a 1,65
    case 'caja': return 0.3 * e
    case 'lampara': return (o.z ?? 0.79) + 0.3
    case 'mesa': case 'escritorio': case 'estrado': return 0.85
    case 'silla': case 'banco': return 0.6
    case 'planta': return 0.6 * e
    case 'auto': return 1
    case 'arbol': return 2
    case 'cartel': return 2.2
    case 'grua': return 6
    default: return undefined
  }
}

/**
 * Acciones que tienen sentido para cada tipo de objeto (las demás se descartan: un calendario de pared que se parte o
 * un papel que salta no cuentan nada). Saltar es de personas (alegría), partir de edificios y cajas, inclinar de la
 * balanza; lo colgado en la pared no hace nada.
 */
export function accionConSentido(accion: typeof ACCIONES_3D[number], tipo: string): boolean {
  if (EN_PARED.includes(tipo) || tipo === 'calle') return false
  const persona = tipo === 'persona' || tipo === 'persona_sentada'
  switch (accion) {
    case 'saltar': return persona
    case 'partir': return tipo === 'edificio' || tipo === 'caja'
    case 'inclinar': return tipo === 'balanza'
    case 'girar': return persona || tipo === 'moneda'
    case 'mover': return persona || ['auto', 'caja', 'documento', 'papeles', 'moneda'].includes(tipo)
    default: return true
  }
}

const EN_PARED = ['cuadro', 'ventana', 'puerta', 'estante', 'cartel_pared']
const CON_TEXTO = ['cartel', 'cartel_pared', 'edificio']
const PAREDES = ['norte', 'oeste', 'este'] as const

export interface Objeto3d {
  id?: string
  tipo: Objeto3dTipo
  x: number
  y: number
  rot?: number
  escala?: number
  pared?: typeof PAREDES[number]
  z?: number
  color?: string
  texto?: string
  pisos?: number
  frente?: number
  largo?: number
  altura?: number
  cantidad?: number
  pelo?: 'oscuro' | 'gris' | 'castano' | 'rubio'
  piel?: 'clara' | 'oscura'
}

export interface Camara3d { desde: number[]; hacia: number[]; hasta: number[]; hacia_final: number[]; lente: number }
// (en el JSON de la IA, "camara" también puede ser { plano, sujeto, lado, movimiento }: ver camaraDePlano)
export interface Accion3d { id: string; accion: typeof ACCIONES_3D[number]; en: number; dura: number; valor?: number; hasta?: number[] }
export interface Etiqueta3d { texto: string; id?: string; pos?: number[]; en: number }
/**
 * Gráfico encima de la toma, como los videos explicativos profesionales: titular con una palabra destacada, cifra
 * grande con su aclaración y la fuente abajo. Las cifras salen de lo que dice la voz y la fuente, de las normas que
 * encontró el auditor (nunca inventadas).
 */
export interface Grafico3d { titular?: string; destacar?: string; cifra?: string; detalle?: string; fuente?: string }
export interface Toma3d { camara: Camara3d; acciones: Accion3d[]; etiquetas: Etiqueta3d[]; grafico?: Grafico3d; historia?: string }

export interface Mundo3d {
  lugar: Lugar3d
  ancho: number
  largo: number
  alto: number
  cielo?: string
  color?: string
  objetos: Objeto3d[]
  tomas: Toma3d[]
}

const MEDIDAS: Record<Lugar3d, [number, number, number]> = {
  tribunal: [10, 14, 4.5], oficina: [6, 7, 2.9], estudio: [6, 7, 2.9], biblioteca: [8, 12, 4.2], sala: [6, 8, 3],
  espera: [7, 9, 3], calle: [40, 60, 30], obra: [40, 60, 30],
}

const num = (v: unknown, def: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n * 100) / 100)) : def
}
const de = <T extends string>(lista: readonly T[], v: unknown): T | undefined =>
  (lista as readonly string[]).includes(String(v)) ? v as T : undefined

/** Textos de carteles y etiquetas: cortos, solo letras, números y signos comunes (nada que parezca código). */
export function textoSeguro(v: unknown, max = 24): string {
  return String(v ?? '').replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü0-9 .,:%$°/+-]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Las cifras de un texto, sin separadores (1.500 y 1500 son la misma). */
const cifras = (s: string) => (s.match(/\d[\d.,]*/g) ?? []).map((c) => c.replace(/[.,]/g, ''))

/** Una etiqueta solo puede mostrar cifras que se dicen en su escena (ninguna inventada). */
export function etiquetaFiel(texto: string, locucion: string): boolean {
  const dichas = new Set(cifras(locucion))
  return cifras(texto).every((c) => dichas.has(c))
}

/** Segundos aproximados de una escena (unas 2,4 palabras por segundo). */
export const segundosDe = (locucion: string) => Math.max(2.5, locucion.split(/\s+/).filter(Boolean).length / 2.4 + 0.35)

/**
 * Valida y acota el mundo escrito por la IA. `locuciones`: lo que dice cada escena, en orden (una toma por escena).
 * Lo que no está en las listas se descarta, los números se llevan al tamaño del lugar y la cámara queda adentro.
 * Devuelve null si no sirve (sin lugar o sin objetos).
 */
/** Valida el gráfico de una toma: cifras dichas por la voz y fuente solo de la lista. Null si no queda nada. */
export function validarGrafico(crudo: unknown, locucion: string, fuentes: string[] = []): Grafico3d | null {
  const r = (crudo ?? {}) as Record<string, unknown>
  if (!crudo || typeof crudo !== 'object') return null
  const g: Grafico3d = {}
  const titular = textoSeguro(r.titular, 42)
  if (titular && etiquetaFiel(titular, locucion)) {
    g.titular = titular
    const destacar = textoSeguro(r.destacar, 24)
    if (destacar && titular.toLowerCase().includes(destacar.toLowerCase())) g.destacar = destacar
  }
  const cifra = textoSeguro(r.cifra, 16)
  if (cifra && /\d/.test(cifra) && etiquetaFiel(cifra, locucion)) {
    g.cifra = cifra
    const detalle = textoSeguro(r.detalle, 34)
    if (detalle && etiquetaFiel(detalle, locucion)) g.detalle = detalle
  }
  const pedida = String(r.fuente ?? '').trim().toLowerCase()
  const fuente = pedida ? fuentes.find((f) => f.trim().toLowerCase() === pedida) : undefined
  if (fuente && (g.titular || g.cifra)) g.fuente = textoSeguro(fuente, 60)
  return g.titular || g.cifra ? g : null
}

export function validarMundo3d(crudo: unknown, locuciones: string[], fuentes: string[] = []): Mundo3d | null {
  if (!crudo || typeof crudo !== 'object') return null
  const m = crudo as Record<string, unknown>
  const lugar = de(LUGARES_3D, m.lugar)
  if (!lugar) return null
  const afuera = AFUERA.includes(lugar)
  const [anchoD, largoD, altoD] = MEDIDAS[lugar]
  const ancho = num(m.ancho, anchoD, 3, afuera ? 80 : 20)
  const largo = num(m.largo, largoD, 3, afuera ? 120 : 30)
  const alto = num(m.alto, altoD, 2.4, afuera ? 40 : 8)
  const limX = ancho / 2 - 0.3
  const limY = largo / 2 - 0.3
  const permitidos = new Set<string>([...OBJETOS_TODOS, ...(afuera ? OBJETOS_AFUERA : OBJETOS_ADENTRO)])

  const objetos: Objeto3d[] = []
  const ids = new Set<string>()
  for (const o of Array.isArray(m.objetos) ? m.objetos.slice(0, 60) : []) {
    if (!o || typeof o !== 'object') continue
    const r = o as Record<string, unknown>
    const tipo = de(OBJETOS_3D, r.tipo)
    if (!tipo || !permitidos.has(tipo)) continue
    const obj: Objeto3d = { tipo, x: num(r.x, 0, -limX, limX), y: num(r.y, 0, -limY, limY) }
    const id = String(r.id ?? '').toLowerCase()
    if (/^[a-z][a-z0-9_]{0,19}$/.test(id) && !ids.has(id)) { obj.id = id; ids.add(id) }
    if (r.rot != null) obj.rot = num(r.rot, 0, -180, 180)
    if (r.escala != null) obj.escala = num(r.escala, 1, 0.4, 3)
    const color = de(COLORES_3D, r.color)
    if (color) obj.color = color
    if (EN_PARED.includes(tipo) && !afuera) {
      const pared = de(PAREDES, r.pared) ?? 'norte'
      obj.pared = pared
      // En las paredes laterales, "x" es la posición en profundidad.
      obj.x = num(r.x, 0, pared === 'norte' ? -limX : -limY, pared === 'norte' ? limX : limY)
    }
    if (r.z != null && ['cuadro', 'papeles', 'lampara', 'documento', 'cartel_pared'].includes(tipo)) obj.z = num(r.z, 1, 0, alto - 0.3)
    if (CON_TEXTO.includes(tipo)) { const t = textoSeguro(r.texto); if (t) obj.texto = t }
    if (tipo === 'edificio') { obj.pisos = num(r.pisos, 4, 1, 12); obj.frente = num(r.frente, 8, 4, 20) }
    if (tipo === 'calle') obj.largo = num(r.largo, 60, 10, 120)
    if (tipo === 'grua') obj.altura = num(r.altura, 16, 8, 30)
    if (tipo === 'papeles') obj.cantidad = num(r.cantidad, 3, 1, 8)
    if (tipo === 'persona' || tipo === 'persona_sentada') {
      const pelo = de(['oscuro', 'gris', 'castano', 'rubio'] as const, r.pelo)
      if (pelo) obj.pelo = pelo
      if (r.piel === 'oscura') obj.piel = 'oscura'
    }
    objetos.push(obj)
  }
  if (!objetos.length) return null
  // Sin personas el mundo queda vacío: un protagonista frente a la cámara por defecto.
  if (!objetos.some((o) => o.tipo === 'persona' || o.tipo === 'persona_sentada')) {
    const id = ids.has('protagonista') ? undefined : 'protagonista'
    if (id) ids.add(id)
    objetos.push({ ...(id ? { id } : {}), tipo: 'persona', x: 0, y: num(-largo / 2 + 4, 0, -limY, limY), color: 'azul' })
  }

  const limCam = { x: afuera ? ancho / 2 : limX, y: afuera ? largo / 2 : limY, zMin: 0.4, zMax: afuera ? 40 : alto - 0.3 }
  const punto = (v: unknown, def: number[], lim: typeof limCam) => {
    const a = Array.isArray(v) ? v : []
    return [num(a[0], def[0], -lim.x, lim.x), num(a[1], def[1], -lim.y, lim.y), num(a[2], def[2], lim.zMin, lim.zMax)]
  }
  const limMira = { x: ancho, y: largo, zMin: 0, zMax: afuera ? 60 : alto }
  // Dónde está de verdad cada objeto (los de pared se cuelgan: "x" es la posición sobre la pared) y hacia dónde mira.
  const ubicar = (o: Objeto3d) => {
    if (!o.pared || afuera) return { x: o.x, y: o.y, rot: o.rot ?? 0, tipo: o.tipo, z: alturaMira(o), escala: o.escala }
    const z = o.z ?? (o.tipo === 'puerta' ? 1.1 : 1.5)
    if (o.pared === 'oeste') return { x: -ancho / 2 + 0.08, y: o.x, rot: 90, tipo: o.tipo, z }
    if (o.pared === 'este') return { x: ancho / 2 - 0.08, y: o.x, rot: -90, tipo: o.tipo, z }
    return { x: o.x, y: largo / 2 - 0.08, rot: 0, tipo: o.tipo, z }
  }
  const adentro = (q: number[]) => Math.abs(q[0]) <= limCam.x - 0.25 && Math.abs(q[1]) <= limCam.y - 0.25
  /** El plano pedido; si la cámara queda fuera del cuarto, prueba los otros lados y después la acerca. */
  const encuadrar = (o: Objeto3d, plano: typeof PLANOS_3D[number], lado: typeof LADOS_3D[number], mov: typeof MOVIMIENTOS_3D[number]) => {
    const suj = ubicar(o)
    // Un primer plano es de una cara: para un objeto es un detalle (si no, la cámara mira la pared de atrás).
    if (plano === 'primer_plano' && suj.z != null) plano = 'detalle'
    // Lo de la pared (carteles, cuadros, estantes) se ve entero: de cerca solo se leían letras cortadas.
    if (o.pared && (plano === 'detalle' || plano === 'primer_plano')) plano = 'medio'
    // La balanza mide 2 m de ancho: de cerca solo se veía el palo.
    if (o.tipo === 'balanza' && plano !== 'general') plano = 'medio'
    const lados = [lado, ...LADOS_3D.filter((l) => l !== lado)]
    for (const factor of [1, 0.8, 0.65, 0.5]) {
      for (const l of lados) {
        const cam = camaraDePlano(suj, plano, l, mov, factor)
        if (adentro(cam.desde) && adentro(cam.hasta)) return cam
      }
    }
    // Último recurso: desde el centro del cuarto hacia el sujeto.
    return { desde: [0, 0, 1.6], hacia: [suj.x, suj.y, suj.z ?? 1.3], hasta: [0, 0, 1.7], hacia_final: [suj.x, suj.y, suj.z ?? 1.3], lente: 28 }
  }
  const tipos = new Map(objetos.filter((o) => o.id).map((o) => [o.id as string, o.tipo as string]))
  // Dónde está cada personaje en cada momento (cambia cuando camina): nadie termina encimado con otro (se veían dos
  // caras en una, con cuatro ojos).
  const posiciones = new Map(objetos.filter((o) => o.id && (o.tipo === 'persona' || o.tipo === 'persona_sentada'))
    .map((o) => [o.id as string, [o.x, o.y]]))
  const destinoLibre = (id: string, crudo: unknown): [number, number] => {
    const h = Array.isArray(crudo) ? crudo : []
    const desde = posiciones.get(id) ?? [0, 0]
    let d: [number, number] = [num(h[0], desde[0], -limX, limX), num(h[1], desde[1], -limY, limY)]
    for (const [otro, q] of posiciones) {
      if (otro === id) continue
      let vx = d[0] - q[0], vy = d[1] - q[1]
      const l = Math.hypot(vx, vy)
      if (l >= 1) continue
      if (l < 0.05) { vx = desde[0] - q[0]; vy = desde[1] - q[1] }
      const n = Math.hypot(vx, vy) || 1
      d = [num(q[0] + (vx / n) * 1.1, d[0], -limX, limX), num(q[1] + (vy / n) * 1.1, d[1], -limY, limY)]
    }
    return d
  }
  const tomasCrudas = Array.isArray(m.tomas) ? m.tomas : []
  // Dirección: el video lo cuentan las personas. Hasta un tercio de las tomas sobre un objeto, nunca dos seguidas
  // ni la primera; el resto, planos de los personajes (como los explicativos profesionales).
  const personas = objetos.filter((o) => o.tipo === 'persona' || o.tipo === 'persona_sentada')
  const maxObjetos = Math.floor(locuciones.length / 3)
  let tomasObjeto = 0
  let objetoAntes = false
  const tomas: Toma3d[] = locuciones.map((locucion, i) => {
    const t = (tomasCrudas[i] && typeof tomasCrudas[i] === 'object' ? tomasCrudas[i] : {}) as Record<string, unknown>
    let c = (t.camara && typeof t.camara === 'object' ? t.camara : {}) as Record<string, unknown>
    // Planos: la IA elige qué se ve y el sistema calcula dónde va la cámara (más confiable que coordenadas sueltas).
    const plano = de(PLANOS_3D, c.plano)
    if (plano) {
      const idSujeto = String(c.sujeto ?? '').toLowerCase()
      let sujeto = objetos.find((o) => o.id === idSujeto && idSujeto) ?? personas[0]
      let planoFinal: typeof PLANOS_3D[number] = plano
      const esPersona = (o?: Objeto3d) => o?.tipo === 'persona' || o?.tipo === 'persona_sentada'
      if (sujeto && !esPersona(sujeto) && sujeto.tipo !== 'edificio' && personas.length &&
        (i === 0 || i === locuciones.length - 1 || objetoAntes || tomasObjeto >= maxObjetos)) {
        // Se cambia por un personaje: el protagonista o, para variar, el que lo acompaña.
        // El cierre es del protagonista (el remate de la historia), en plano medio.
        const ultima = i === locuciones.length - 1
        sujeto = personas[!ultima && i % 2 === 1 && personas[1] ? 1 : 0]
        planoFinal = i === 0 ? 'general' : ultima || i % 2 ? 'medio' : 'primer_plano'
      }
      const deObjeto = !!sujeto && !esPersona(sujeto) && sujeto.tipo !== 'edificio'
      if (deObjeto) tomasObjeto++
      objetoAntes = deObjeto
      if (sujeto) {
        c = { ...encuadrar(sujeto, planoFinal, de(LADOS_3D, c.lado) ?? 'frente', de(MOVIMIENTOS_3D, c.movimiento) ?? 'acercar') }
        // Si el sujeto camina en esta toma, la cámara lo acompaña hasta donde llega (si no, se iba del cuadro).
        const camina = (Array.isArray(t.acciones) ? t.acciones : []).map((a) => (a ?? {}) as Record<string, unknown>)
          .find((a) => a.accion === 'mover' && String(a.id ?? '').toLowerCase() === sujeto!.id && Array.isArray(a.hasta))
        if (camina && !sujeto.pared) {
          const ahora = posiciones.get(sujeto.id ?? '') ?? [sujeto.x, sujeto.y]
          const llega = sujeto.id && posiciones.has(sujeto.id) ? destinoLibre(sujeto.id, camina.hasta) : [num((camina.hasta as unknown[])[0], sujeto.x, -limX, limX), num((camina.hasta as unknown[])[1], sujeto.y, -limY, limY)]
          const dx = llega[0] - ahora[0]
          const dy = llega[1] - ahora[1]
          const final = (q: unknown) => { const v = q as number[]; return [v[0] + dx, v[1] + dy, v[2]] }
          c = { ...c, hasta: final(c.hasta), hacia_final: final(c.hacia_final) }
        }
      }
    }
    const desde = punto(c.desde, [0, -largo / 2 + 1, 1.6], limCam)
    const hacia = punto(c.hacia, [0, largo / 2, 1.4], limMira)
    const hasta = punto(c.hasta, desde, limCam)
    const haciaFinal = punto(c.hacia_final, hacia, limMira)
    // Que el recorrido se note: si la cámara casi no se mueve ni gira, un acercamiento de un metro y medio.
    const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    if (dist(desde, hasta) < 0.3 && dist(hacia, haciaFinal) < 0.5) {
      const dir = [hacia[0] - desde[0], hacia[1] - desde[1], hacia[2] - desde[2]]
      const l = Math.hypot(...dir) || 1
      hasta.splice(0, 3, ...punto(desde.map((v, k) => v + (dir[k] / l) * 1.5), desde, limCam))
    }
    const segs = segundosDe(locucion)
    const acciones: Accion3d[] = []
    for (const a of Array.isArray(t.acciones) ? t.acciones.slice(0, 8) : []) {
      const r = (a ?? {}) as Record<string, unknown>
      const accion = de(ACCIONES_3D, r.accion)
      const id = String(r.id ?? '').toLowerCase()
      if (!accion || !ids.has(id) || !accionConSentido(accion, tipos.get(id) ?? '')) continue
      const x: Accion3d = { id, accion, en: num(r.en, 0, 0, Math.max(0, segs - 0.8)), dura: num(r.dura, 1, 0.3, 3) }
      if (r.valor != null) x.valor = num(r.valor, 1, accion === 'girar' ? -720 : -60, accion === 'girar' ? 720 : 60)
      if (accion === 'mover') {
        if (posiciones.has(id)) {
          x.hasta = destinoLibre(id, r.hasta)
          posiciones.set(id, x.hasta)
        } else x.hasta = [num((r.hasta as unknown[])?.[0], 0, -limX, limX), num((r.hasta as unknown[])?.[1], 0, -limY, limY)]
      }
      acciones.push(x)
    }
    const etiquetas: Etiqueta3d[] = []
    for (const e of Array.isArray(t.etiquetas) ? t.etiquetas.slice(0, 4) : []) {
      const r = (e ?? {}) as Record<string, unknown>
      const texto = textoSeguro(r.texto, 26)
      if (!texto || !etiquetaFiel(texto, locucion) || etiquetas.length >= 2) continue
      const id = String(r.id ?? '').toLowerCase()
      const et: Etiqueta3d = { texto, en: num(r.en, 0.4, 0, Math.max(0, segs - 1)) }
      if (ids.has(id)) et.id = id
      else et.pos = punto(r.pos, [0, 0, 2], { ...limCam, zMin: 0.3 })
      etiquetas.push(et)
    }
    const toma: Toma3d = { camara: { desde, hacia, hasta, hacia_final: haciaFinal, lente: num(c.lente, 28, 16, 85) }, acciones, etiquetas }
    const grafico = validarGrafico(t.grafico, locucion, fuentes)
    if (grafico) toma.grafico = grafico
    const historia = String(t.historia ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
    if (historia) toma.historia = historia
    return toma
  })

  const mundo: Mundo3d = { lugar, ancho, largo, alto, objetos, tomas }
  const cielo = de(COLORES_3D, m.cielo)
  if (afuera && cielo) mundo.cielo = cielo
  const pared = de(COLORES_3D, m.color)
  if (!afuera && pared) mundo.color = pared
  return mundo
}

/** La respuesta entera de la IA (JSON con el mundo). */
export function leerMundo3d(crudo: string | null, locuciones: string[], fuentes: string[] = []): Mundo3d | null {
  if (!crudo) return null
  try {
    const j = JSON.parse(crudo.replace(/^```(?:json)?\s*|\s*```$/g, ''))
    return validarMundo3d((j as { mundo?: unknown })?.mundo ?? j, locuciones, fuentes)
  } catch {
    return null
  }
}

export const ESCENARIO_SYSTEM = `Sos director de animación. Para un video corto de un estudio jurídico armás UN mundo 3D
low-poly (bloques simples, colores planos, como una maqueta animada) donde pasa todo el video, y una toma por escena del
guion. El mundo es continuo: lo que cambia en una toma (algo que aparece, sube o se parte) queda así en las siguientes.
Cada toma tiene que MOSTRAR lo que dice la voz: objetos que hacen algo, no solo un lugar.

HISTORIA ANTES QUE NADA. Pensá el video como una escena de película con un elenco fijo: la persona del caso (el
protagonista: quien fue despedido, la clienta, el inquilino) y, si hace falta, quien la ayuda (el abogado) o la otra
parte (el empleador). Cada toma lleva "historia": una oración con lo que ve el público, que ilustra literalmente lo que
dice la voz en esa escena (ej. «El abogado le muestra a Laura el recibo de sueldo sobre el escritorio», «Laura cuenta
con los dedos y aparecen tres monedas», «El empleador le entrega a Martín una carta»). Después, las acciones y la
cámara hacen exactamente eso. Nada simbólico sin explicación: no hay cosas que se parten, saltan o giran porque sí.
Saltar es solo de una persona contenta (una buena noticia); partir, solo un edificio o una caja cuando la voz habla de
dividir; inclinar, solo la balanza cuando la voz habla de justicia o de equilibrio. Lo colgado en la pared no se mueve.
Lo que aparece (monedas, documento, papeles, caja) es lo que nombra la voz, al lado del personaje y a la vista.
La cámara mira a quien hace la acción de esa toma.

Coordenadas en metros: x de izquierda a derecha (0 al centro), y en profundidad (el fondo, "norte", está en y = largo/2;
la entrada en y = -largo/2), z hacia arriba (0 es el piso). Todo se apoya solo en el piso; "rot" gira en grados (0 = de
frente a la cámara que está en el sur).

Lugares: tribunal, oficina, estudio, biblioteca, sala, espera (adentro, con paredes norte, oeste y este) o calle, obra
(afuera, con cielo).
Objetos adentro: mesa, escritorio, silla, banco, estrado, estante, cuadro, ventana, puerta, cartel_pared (con "texto"),
columna, lampara, planta. Los de pared llevan "pared": norte | oeste | este; en la pared norte "x" es la posición a lo
largo; en oeste y este "x" es la posición en profundidad.
Objetos afuera: calle (rot 90 la pone de izquierda a derecha), edificio ("pisos", "frente" y un "texto" corto en el
cartel de la planta baja), grua, auto, arbol, cartel (con "texto").
En los dos: persona y persona_sentada (muñeco de bloques sin rasgos; "color" de la ropa, "pelo": oscuro | gris |
castano | rubio), papeles, documento, balanza, moneda, martillo, caja.
"color" de la lista: navy, azul, celeste, mostaza, naranja, rojo, bordo, verde, oliva, gris, gris_claro, blanco, crema,
arena, madera, madera_oscura, negro, dorado, violeta, rosa. "escala" de 0.4 a 3. Poné "id" (minúsculas, sin espacios) a
lo que actúa o lleva etiqueta.

Cada toma: "camara" como un plano de cine: { "plano": general | medio | primer_plano | detalle, "sujeto": id de lo que
se ve, "lado": frente | izquierda | derecha, "movimiento": acercar | alejar | lateral | subir | orbitar }. El sistema
calcula la cámara. Dirigí como un video profesional: la primera toma, plano general del lugar con el protagonista
(sujeto: el protagonista o el edificio principal); después, sobre todo planos medios y primeros planos del protagonista
y de quien habla con él, y detalles de los objetos que importan (la caja, el documento, la balanza, las monedas).
Nunca dos tomas seguidas con el mismo plano y el mismo lado. Los personajes miran a la cámara si "rot" es 0; para una
charla, ponelos frente a frente y cerca (1,2 a 1,8 m): el de la izquierda con rot 35, el de la derecha con rot -35.
"acciones" (hasta 8): { "id", "accion": aparecer | desaparecer | subir | bajar | mover (con "hasta": [x, y]) | girar |
saltar | inclinar (la balanza se inclina; "valor" en grados, + o -) | partir (un edificio o una caja se separa en partes),
"en": segundo de la toma en que empieza, "dura": segundos, "valor" opcional }. Lo que aparece en una toma tiene que
estar en "objetos" desde el principio (antes de aparecer no se ve).
"etiquetas" (hasta 2): { "texto" de hasta 26 letras, "en": segundo } (se muestran como carteles gráficos en pantalla,
cuando la voz lo dice). Solo palabras o cifras que dice la voz en esa escena, completas («Art. 245», «Preaviso: 1 mes»):
nada de números, nombres ni marcas que no estén en el guion.
"grafico" (en 3 a 5 tomas, las más importantes; es lo que da el aspecto profesional): { "titular": frase de hasta 42
letras que resume la escena, "destacar": la palabra clave del titular (va en color), "cifra": el número que importa,
de hasta 16 letras ("30 días", "1 mes por año", "50%"), "detalle": aclaración corta de la cifra, "fuente": una de las
fuentes recibidas, copiada igual, solo si la escena se apoya en ella }. Cifras solo si las dice la voz en esa escena.
La primera toma lleva titular (es el gancho). Sin fuentes recibidas, sin "fuente".

Reglas: de 10 a 40 objetos, ordenados con sentido (bancos en filas frente al estrado, estantes contra las paredes,
edificios en fila detrás de la vereda); nada tapando la cámara; textos de carteles cortos y genéricos (MESA DE ENTRADAS,
TRIBUNALES, ESTUDIO JURÍDICO), sin logos ni nombres de empresas o personas reales.
Personajes: siempre al menos un protagonista (persona con id, por ejemplo "trabajador" o "clienta") que aparece en
casi todas las tomas y hace lo que cuenta la voz (camina hacia alguien, se sienta, recibe algo); la cámara lo sigue. Sumá uno o dos
secundarios cuando la historia los pide (empleador, abogado, juez), siempre con la misma ropa de toma a toma.

Respondé SOLO JSON: {"lugar":"calle","ancho":40,"largo":60,"cielo":"celeste","objetos":[{"tipo":"calle","x":0,"y":0,
"rot":90},{"id":"tribunales","tipo":"edificio","x":0,"y":9,"pisos":5,"frente":12,"texto":"Tribunales"},{"id":"martin",
"tipo":"persona","x":-1.5,"y":4.6,"color":"azul"},{"id":"balanza","tipo":"balanza","x":-4,"y":4.5,"escala":1.4}],
"tomas":[{"historia":"Martín llega a Tribunales con su carta de despido","camara":{"plano":"general","sujeto":"martin","lado":"frente","movimiento":"acercar"},
"acciones":[{"id":"balanza","accion":"inclinar","valor":15,"en":1,"dura":1.2}],"etiquetas":[{"texto":"Tribunales",
"id":"tribunales","en":0.5}]}]}
Una toma con gráfico: {"camara":{...},"acciones":[],"etiquetas":[],"grafico":{"titular":"Te despidieron sin causa",
"destacar":"sin causa","cifra":"1 mes por año","detalle":"de indemnización","fuente":"Ley 20.744 art. 245"}}.
Una toma por escena, en el mismo orden.`
